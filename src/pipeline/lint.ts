import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { LintJsError } from "../error.ts";
import { interpretOxlintOutput } from "../lint-diagnostics/input/interpret.ts";
import { type LintOutputMode, renderFindings } from "../lint-diagnostics/output/compose.ts";
import type { Logger } from "../log.ts";
import { resolvePackageBin } from "../package/info.ts";
import { OXLINT_CONFIG, WEAK_TYPINGS_DOC } from "../package/paths.ts";
import { createTsgolintShimDir } from "../package/tsgolint-shim.ts";
import { runToolCapturingOutput } from "../system/subprocess.ts";

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

/**
 * Remove the UTF-8 BOM from every file oxlint would lint.
 *
 * oxlint's byte offsets include the 3-byte BOM, whereas tsgolint's do not, so `--fix` applies
 * type-aware fixes 3 bytes too early and corrupts BOM-prefixed files.
 * See U1 in docs/upstream-assumptions.md.
 */
async function stripBoms(
  oxlintBin: string,
  ignorePatterns: readonly string[],
  targets: readonly string[],
  cwd: string,
): Promise<void> {
  const { result, capturedStdout, capturedStderr } = await runToolCapturingOutput({
    name: "oxlint",
    bin: oxlintBin,
    args: ["-c", OXLINT_CONFIG, "--debug=files", ...toIgnoreFlags(ignorePatterns), ...targets],
    cwd,
  });
  if (result.status !== 0) {
    throw new LintJsError("oxlint failed to list files to lint.", {
      details: capturedStderr.trimEnd().split("\n"),
    });
  }
  for (const file of capturedStdout.split("\n")) {
    if (file === "") continue;
    const path = resolve(cwd, file);
    const content = readFileSync(path);
    if (content.subarray(0, UTF8_BOM.length).equals(UTF8_BOM)) {
      writeFileSync(path, content.subarray(UTF8_BOM.length));
    }
  }
}

function toIgnoreFlags(ignorePatterns: readonly string[]): string[] {
  return ignorePatterns.flatMap((pattern) => ["--ignore-pattern", pattern]);
}

/**
 * Build CLI args for oxlint. Always invokes `--format=json`;
 * the per-diagnostic stdout layout is selected downstream in {@link renderFindings}.
 *
 * @param config - Path to the oxlint config file.
 * @param ignorePatterns - Gitignore-style patterns.
 * @param targets - Positional paths to process.
 * @param check - Report only; do not apply auto-fix.
 */
function buildOxlintArgs(
  config: string,
  ignorePatterns: readonly string[],
  targets: readonly string[],
  check: boolean,
): string[] {
  return [
    "-c",
    config,
    "--format=json",
    ...(check ? [] : ["--fix"]),
    "--type-aware",
    "--type-check",
    ...toIgnoreFlags(ignorePatterns),
    ...targets,
  ];
}

interface LintPhaseOptions {
  check: boolean;
  outputMode: LintOutputMode;
  targets: readonly string[];
  ignorePatterns: readonly string[];
}

interface LintPhaseContext {
  cwd: string;
  logger: Logger;
}

/**
 * Outcome of a single oxlint invocation.
 *
 * - `ok`: oxlint exited 0 against a non-empty file set.
 * - `no-files`: no files matched the targets (oxlint ≥1.61's no-files signal). Exit-clean, but
 *   distinct from `ok` so callers can adjust trailing-fmt and summary behavior.
 * - `findings`: oxlint reported diagnostics that remain after `--fix` (or in `--check` mode).
 */
export type LintPhaseOutcome = { kind: "ok" } | { kind: "no-files" } | { kind: "findings" };

/**
 * Spawn oxlint and emit diagnostics plus auxiliary text through `ctx.logger`.
 *
 * Per-file diagnostics route to stdout in the layout selected by `outputMode`.
 * Location-less diagnostics, the weak-typings hint (when applicable), and the issue-count
 * summary all route to stderr so stdout stays a uniform per-line stream.
 *
 * @throws {LintJsError} on launch failure, signal-driven termination,
 *   or oxlint output-contract mismatch.
 */
export async function runLintPhase(
  opts: LintPhaseOptions,
  ctx: LintPhaseContext,
): Promise<LintPhaseOutcome> {
  const { check, outputMode, targets, ignorePatterns } = opts;
  const { cwd, logger } = ctx;

  const oxlintBin = resolvePackageBin("oxlint", "oxlint");
  if (!check) await stripBoms(oxlintBin, ignorePatterns, targets, cwd);

  // `OXLINT_TSGOLINT_PATH` takes precedence over the `node_modules/.bin` walk from cwd and over
  // `PATH`, so a project-local `oxlint-tsgolint` or `tsrs` cannot replace the bundled backend.
  // See U2 in docs/upstream-assumptions.md.
  const shim = createTsgolintShimDir();
  let result;
  let capturedStdout;
  let capturedStderr;
  try {
    const env = { ...process.env, OXLINT_TSGOLINT_PATH: shim.dir };
    ({ result, capturedStdout, capturedStderr } = await runToolCapturingOutput({
      name: "oxlint",
      bin: oxlintBin,
      args: buildOxlintArgs(OXLINT_CONFIG, ignorePatterns, targets, check),
      cwd,
      env,
    }));
  } finally {
    shim.cleanup();
  }

  logger.writeErr(capturedStderr);

  const outcome = interpretOxlintOutput(capturedStdout, cwd);

  switch (outcome.kind) {
    case "no-files":
      // Rewrite to stderr so stdout stays clean for downstream consumers.
      logger.writeErr("No files found to lint.\n");
      return { kind: "no-files" };

    case "contract-failure":
      // Route the raw payload through LintJsError.details so stdout stays reserved for diagnostics
      // and stderr stays reserved for wrapper notifications.
      throw new LintJsError("oxlint output contract mismatch.", {
        details: [outcome.reason, "--- raw stdout ---", ...outcome.rawStdout.trimEnd().split("\n")],
      });

    case "clean":
      // A non-zero exit on a clean payload means oxlint failed as a tool, not as a linter.
      // Surface it through LintJsError so the run is not reported as a successful lint.
      if (result.status !== 0) {
        throw new LintJsError("oxlint exited non-zero without producing diagnostics.", {
          details: [
            `exit status: ${result.status ?? "(none)"}`,
            "stderr above (if any) is the only signal from the tool.",
          ],
        });
      }
      return { kind: "ok" };

    case "findings": {
      const rendered = renderFindings(outcome.findings, {
        outputMode,
        check,
        weakTypingsDocPath: WEAK_TYPINGS_DOC,
      });
      if (rendered.projectBlock !== "") {
        logger.markBlankSeparator();
        logger.writeErr(rendered.projectBlock);
      }
      logger.writeOut(rendered.fileBlock);
      if (rendered.weakTypingsHint !== "") {
        logger.markBlankSeparator();
        logger.writeErr(rendered.weakTypingsHint);
      }
      logger.markBlankSeparator();
      logger.writeErr(`${rendered.summaryLine}\n`);
      return { kind: "findings" };
    }
  }
}

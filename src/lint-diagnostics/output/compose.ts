import type { FileFinding, Findings } from "../model/finding.ts";
import { renderStylish } from "./stylish.ts";
import { renderUnix } from "./unix.ts";

/**
 * Codes of the `no-unsafe-*` findings caused by `any` leaking in, which trigger the weak-typings
 * hint block. Other `no-unsafe-*` rules (e.g. `no-unsafe-enum-assignment`) involve no `any`, so the
 * hint's remedies do not apply to them. See C3 in docs/upstream-assumptions.md.
 */
const ANY_LEAK_CODES: ReadonlySet<string> = new Set([
  "typescript(no-unsafe-argument)",
  "typescript(no-unsafe-assignment)",
  "typescript(no-unsafe-call)",
  "typescript(no-unsafe-member-access)",
  "typescript(no-unsafe-return)",
  "typescript(no-unsafe-type-assertion)",
]);

/**
 * Per-finding line layout selector.
 *
 * - `stylish`: per-file grouped layout.
 * - `unix`: one self-contained `<filename>:<L>:<C>: <message> [<code>]` line per finding.
 */
export type LintOutputMode = "stylish" | "unix";

/**
 * Composed rendering of a `findings` lint run.
 *
 * Each block carries its own trailing `\n` when non-empty, or is empty when nothing applies.
 */
export interface RenderedLintOutput {
  /** Per-file diagnostics block; `""` when no file findings apply. */
  fileBlock: string;

  /** Project-level diagnostics block; `""` when none apply. */
  projectBlock: string;

  /** Weak-typings hint block; `""` when no `no-unsafe-*` finding is present. */
  weakTypingsHint: string;

  /** Summary line stating how many issues remain. No trailing `\n`. */
  summaryLine: string;
}

export interface RenderOptions {
  outputMode: LintOutputMode;

  /** Whether the run is `--check` (no auto-fix attempted); drops the "unfixed" qualifier. */
  check: boolean;

  /** Absolute path included in the weak-typings hint. */
  weakTypingsDocPath: string;
}

/** Precondition: `findings.file.length + findings.project.length > 0`. */
export function renderFindings(findings: Findings, options: RenderOptions): RenderedLintOutput {
  const blocks =
    options.outputMode === "stylish"
      ? renderStylish(findings.file, findings.project)
      : renderUnix(findings.file, findings.project);
  const weakTypingsHint = hasUnsafeFinding(findings.file)
    ? `${renderWeakTypingsHint(options.weakTypingsDocPath).join("\n")}\n`
    : "";
  const summaryLine = formatSummary(options.check, findings.file.length + findings.project.length);
  return {
    fileBlock: blocks.file,
    projectBlock: blocks.project,
    weakTypingsHint,
    summaryLine,
  };
}

function formatSummary(check: boolean, issueCount: number): string {
  const issueWord = issueCount === 1 ? "lint issue" : "lint issues";
  const qualifier = check ? "" : "unfixed ";
  return `${issueCount} ${qualifier}${issueWord}.`;
}

function renderWeakTypingsHint(docPath: string): string[] {
  return [
    "Hint on the `no-unsafe-*` diagnostics:",
    "- Remedies: `*.d.ts` augmentation, `unknown` + type predicates, or boundary module with typed wrappers.",
    "- Inline disable (`// oxlint-disable-next-line`) is not a fix; use only when explicitly permitted by the project maintainer.",
    `- See: ${docPath}`,
  ];
}

function hasUnsafeFinding(file: readonly FileFinding[]): boolean {
  return file.some((d) => d.code !== null && ANY_LEAK_CODES.has(d.code));
}

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";

import { resolvePackageBin } from "../../src/package/info.ts";
import { OXLINT_CONFIG } from "../../src/package/paths.ts";
import { createTsgolintShimDir } from "../../src/package/tsgolint-shim.ts";
import { makeTempDir } from "../fixture-helpers.ts";

// Each test runs the bundled tool without lint-js and asserts that an upstream behavior listed in
// docs/upstream-assumptions.md still holds. A failure means upstream changed: follow the entry.

const OXLINT = resolvePackageBin("oxlint", "oxlint");
const OXFMT = resolvePackageBin("oxfmt", "oxfmt");

function upstreamChanged(id: string): string {
  return `${id} no longer reproduces; follow ${id} in docs/upstream-assumptions.md.`;
}

function makeProject(t: test.TestContext, label: string, files: Record<string, string>): string {
  const dir = makeTempDir(`upstream-${label}`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

function listOxlintFiles(dir: string): string[] {
  const stdout = execFileSync(process.execPath, [OXLINT, "--debug=files", "."], {
    cwd: dir,
    encoding: "utf8",
  });
  return stdout.split("\n").filter((line) => line !== "");
}

function listOxfmtFiles(dir: string): string[] {
  const result = spawnSync(process.execPath, [OXFMT, "--list-different", "."], {
    cwd: dir,
    encoding: "utf8",
  });
  return result.stdout.split("\n").filter((line) => line !== "");
}

test("U1: oxlint --fix applies type-aware fixes at the wrong offset after a UTF-8 BOM", (t) => {
  const source = "const n: number = 1;\nexport const m = (n as number) + 1;\n";
  const dir = makeProject(t, "bom", {
    "package.json": `{ "type": "module" }\n`,
    "tsconfig.json": `{ "compilerOptions": { "strict": true, "module": "nodenext", "noEmit": true } }\n`,
    "plain.ts": source,
    "bom.ts": `\uFEFF${source}`,
  });
  const shim = createTsgolintShimDir();
  t.after(() => shim.cleanup());

  spawnSync(process.execPath, [OXLINT, "-c", OXLINT_CONFIG, "--type-aware", "--fix", "."], {
    cwd: dir,
    env: { ...process.env, OXLINT_TSGOLINT_PATH: shim.dir },
  });

  const plain = readFileSync(join(dir, "plain.ts"), "utf8");
  assert.notEqual(plain, source, "U1 is inconclusive: oxlint applied no fix.");
  assert.notEqual(
    readFileSync(join(dir, "bom.ts"), "utf8"),
    `\uFEFF${plain}`,
    upstreamChanged("U1"),
  );
});

test(
  "U2: oxlint runs the cwd's node_modules/.bin/tsgolint when OXLINT_TSGOLINT_PATH is unset",
  { skip: process.platform === "win32" && "the fake tsgolint is a POSIX shell script" },
  (t) => {
    const dir = makeProject(t, "tsgolint-lookup", {
      "package.json": `{ "type": "module" }\n`,
      "tsconfig.json": "{}\n",
      "a.ts": "export const a = 1;\n",
    });
    const marker = join(dir, "fake-tsgolint-ran");
    const fake = join(dir, "node_modules", ".bin", "tsgolint");
    mkdirSync(dirname(fake), { recursive: true });
    writeFileSync(fake, `#!/bin/sh\ntouch "${marker}"\nexit 1\n`);
    chmodSync(fake, 0o755);

    const env = { ...process.env };
    delete env.OXLINT_TSGOLINT_PATH;
    spawnSync(process.execPath, [OXLINT, "--type-aware", "."], { cwd: dir, env });

    assert.ok(existsSync(marker), upstreamChanged("U2"));
  },
);

test("U3: oxlint lints node_modules when no ignore file excludes it", (t) => {
  const dir = makeProject(t, "node-modules", {
    "a.js": "export const a = 1;\n",
    "node_modules/dep/b.js": "export const b = 1;\n",
  });

  assert.ok(listOxlintFiles(dir).includes("node_modules/dep/b.js"), upstreamChanged("U3"));
});

test("U4: oxlint and oxfmt descend into a nested git worktree", (t) => {
  const dir = makeProject(t, "worktree", {
    "a.js": "export const a = 1;\n",
    ".claude/worktrees/w/.git": "gitdir: /nonexistent\n",
    ".claude/worktrees/w/b.js": "export const b  = 1;\n",
  });
  execFileSync("git", ["init", "-q"], { cwd: dir });
  const nested = ".claude/worktrees/w/b.js";

  assert.ok(listOxlintFiles(dir).includes(nested), upstreamChanged("U4"));
  assert.ok(listOxfmtFiles(dir).includes(nested), upstreamChanged("U4"));
});

import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { makeTempDir } from "../fixture-helpers.ts";
import { runRecording } from "../recording-helpers.ts";

const BOM = "﻿";
const SOURCE = "const n: number = 1;\nexport const m = (n as number) + 1;\n";

function makeBomProject(): string {
  const dir = makeTempDir("bom");
  writeFileSync(join(dir, "package.json"), `{ "name": "bom", "type": "module" }\n`);
  writeFileSync(
    join(dir, "tsconfig.json"),
    `{ "compilerOptions": { "strict": true, "module": "nodenext", "noEmit": true } }\n`,
  );
  writeFileSync(join(dir, "index.ts"), BOM + SOURCE);
  mkdirSync(join(dir, "node_modules", "dep"), { recursive: true });
  writeFileSync(join(dir, "node_modules", "dep", "index.js"), `${BOM}export {};\n`);
  return dir;
}

test("fix run: strips the BOM from linted files so type-aware fixes land on the right bytes", async (t) => {
  const dir = makeBomProject();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const { exitCode } = await runRecording(dir, {
    mode: "full",
    check: false,
    outputMode: "stylish",
    targets: ["."],
  });

  assert.equal(exitCode, 0);
  assert.equal(
    readFileSync(join(dir, "index.ts"), "utf8"),
    "const n: number = 1;\nexport const m = n + 1;\n",
  );
  const skipped = readFileSync(join(dir, "node_modules", "dep", "index.js"), "utf8");
  assert.ok(skipped.startsWith(BOM), "files outside the lint set keep their BOM");
});

test("--check: leaves the BOM in place", async (t) => {
  const dir = makeBomProject();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  await runRecording(dir, {
    mode: "lint-only",
    check: true,
    outputMode: "stylish",
    targets: ["."],
  });

  assert.equal(readFileSync(join(dir, "index.ts"), "utf8"), BOM + SOURCE);
});

# Upstream assumptions

lint-js depends on behaviors of `oxlint`, `oxfmt`, `oxlint-tsgolint`, and the agent sandboxes it runs in.
This file lists each behavior that the code works around or relies on, and how to check it after a dependency update.

## Updating dependencies

1. Run `pnpm update` to move every dependency to the latest version in its caret range.
2. Run `pnpm test`. When a test fails because of an upstream change, follow the "When it changes" item of the entry that names the test.
3. Check the state of each upstream issue listed below, and search the release notes of `oxlint`, `oxfmt`, and `oxlint-tsgolint` for the behaviors listed below.
4. Check the `oxlint-tsgolint` floor as C4 describes. When `correctness` or `suspicious` gains an `any`-leak rule, add its code as C3 describes.
5. Commit the updated manifest and lockfile.

Users install the latest versions in the caret ranges, not the versions in the lockfile (see ADR 0001).
Step 1 ensures that each release is tested against the versions that users get.

## Workarounds

### U1: oxlint fixes BOM-prefixed files at the wrong offset

- Upstream: oxlint counts the 3-byte UTF-8 BOM in byte offsets, but tsgolint does not, so `--fix` applies type-aware fixes 3 bytes too early.
- Here: `stripBoms` in `src/pipeline/lint.ts`, and the BOM paragraph in `README.md`.
- Check: `test/upstream/canaries.test.ts`.
- Upstream issue: none filed.
- When it changes: remove `stripBoms`, `test/integration/bom.test.ts`, the README paragraph, the U1 test in `test/upstream/canaries.test.ts`, and this entry.

### U2: oxlint prefers the project's tsgolint

- Upstream: oxlint looks up `node_modules/.bin/tsgolint` from the current directory before `PATH`, unless `OXLINT_TSGOLINT_PATH` is set.
- Here: `createTsgolintShimDir` in `src/package/tsgolint-shim.ts`, and its use in `src/pipeline/lint.ts`.
- Check: `test/upstream/canaries.test.ts`.
- Upstream issue: none filed.
- When it changes: if oxlint resolves its own bundled tsgolint first, remove the shim. Keep it if oxlint still prefers some other copy.

### U3: oxlint lints node_modules

- Upstream: oxlint skips `node_modules` only when an `.eslintignore` excludes it. oxfmt skips it by default.
- Here: the `node_modules` pattern in `src/system/ignore.ts`.
- Check: `test/upstream/canaries.test.ts`.
- Upstream issue: none filed.
- When it changes: remove the pattern.

### U4: oxlint and oxfmt descend into nested worktrees

- Upstream: both tools walk into a nested git worktree, such as an agent worktree under `.claude/worktrees`. Git stops at the nested worktree, so projects rarely gitignore it.
- Here: the `/.claude/worktrees` pattern in `src/system/ignore.ts`, and the `--help` text in `src/cli/args.ts`.
- Check: `test/upstream/canaries.test.ts`.
- Upstream issue: none filed.
- When it changes: remove the pattern and the sentence in the `--help` text, if both tools stop at the worktree.

### U5: the Claude Code sandbox shadows root files with `/dev/null`

- Upstream: the sandbox bind-mounts `/dev/null` over paths at the project root: `.mcp.json`, `.claude`, and the names of `$HOME` dotfiles such as `.bashrc`, so oxfmt and oxlint fail to read them.
- Here: the sandbox detection in `src/system/ignore.ts`.
- Check: none in this repository. Run lint-js in the Claude Code sandbox.
- Upstream issue: none filed.
- When it changes: remove the detection.

### U6: the Codex sandbox loses output from nested Node.js children

- Upstream: when a nested Node.js child process writes through `process.stdout` or `process.stderr`, its captured output is lost.
- Here: the file-backed stdio in `runCommandCapturingOutput` in `src/system/subprocess.ts`.
- Check: none in this repository.
- Upstream issue: <https://github.com/openai/codex/issues/18473>.
- When it changes: after the issue is closed and the fix is released, switch back to pipes, which stream output instead of batching it.

## Contracts

### C1: oxlint JSON output

- Upstream: `--format=json` prints an object with `diagnostics` and `number_of_files`.
- Here: `src/lint-diagnostics/input/schema.ts`.
- Check: snapshot tests in `test/integration/`. At run time, a breach is reported as a contract failure.
- When it changes: adapt the schema.

### C2: `oxlint --debug=files`

- Upstream: `--debug=files` prints one linted path per line, relative to the current directory, and exits.
- Here: `stripBoms` in `src/pipeline/lint.ts`, which exists only for U1. When U1 is removed, remove this entry.
- Check: `test/integration/bom.test.ts`.
- When it changes: adapt the parsing, or find another way to list the files. This flag is for debugging, so it can change without notice.

### C3: diagnostic codes

- Upstream: oxlint labels a diagnostic with `<plugin>(<rule>)`, such as `typescript(no-unsafe-call)`.
- Here: `ANY_LEAK_CODES` in `src/lint-diagnostics/output/compose.ts`, which selects the `any`-leak findings that get the weak-typings hint.
- Check: `test/snapshots/unsafe-any-default.txt` covers the code format. New `any`-leak rules need a manual check of the oxlint release notes.
- When it changes: adapt the codes. When the `correctness` or `suspicious` category gains an `any`-leak rule, add its code.

### C4: oxlint-tsgolint versions

- Upstream: oxlint declares a peer range on `oxlint-tsgolint`, and an older `oxlint-tsgolint` panics on rule names it does not know. `oxlint-tsgolint` versions follow the TypeScript version it embeds.
- Here: the dependency ranges in `package.json`.
- Check: compare the peer range in oxlint's `package.json` with the `oxlint-tsgolint` floor in this package's `package.json`.
- When it changes: raise this package's floor to at least oxlint's peer minimum (see ADR 0001).

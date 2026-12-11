import { statSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Returns ignore patterns that apply regardless of project configuration.
 * See U3 to U5 in docs/upstream-assumptions.md.
 *
 * - `node_modules` (unanchored, any depth): oxlint does not skip it unless an `.eslintignore` is
 *   present. oxfmt already skips it by default, so the pattern is a no-op there.
 * - `/.claude/worktrees` (root-anchored): Claude Code puts agent worktrees here. Git stops at nested
 *   worktree boundaries, so projects rarely gitignore this directory. oxfmt / oxlint do descend
 *   into it and would format and fix the agents' checkouts, so it is skipped unconditionally.
 * - `/.mcp.json`, `/.claude` (root-anchored): Claude Code's sandbox bind-mounts these to `/dev/null`
 *   at the project root, causing oxfmt / oxlint to fail with `Failed to read` / `EROFS`. Detected
 *   via `$HOME` dotfiles shadowed as character devices at the project root: always shadowed inside
 *   the sandbox, never legitimate in a JS/TS project root.
 *
 * @param cwd - Project root.
 * @returns Gitignore-style patterns.
 */
export function getSystemIgnorePatterns(cwd: string): string[] {
  const patterns = ["node_modules", "/.claude/worktrees"];

  const claudeSandboxSentinels = [".bashrc", ".gitconfig"];
  const inClaudeSandbox = claudeSandboxSentinels.some((path) => {
    try {
      return statSync(resolve(cwd, path)).isCharacterDevice();
    } catch {
      return false;
    }
  });
  if (inClaudeSandbox) patterns.push("/.mcp.json", "/.claude");

  return patterns;
}

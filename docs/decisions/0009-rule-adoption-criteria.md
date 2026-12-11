---
date: 2026-12-11
---

# Adopt lint rules one by one, checked against real projects

## Context and Problem Statement

The shipped `cfg/oxlintrc.json` configuration cannot be changed per project.
LLM coding agents resolve lint findings in a loop.
A rule with false positives causes unnecessary work on every run.
A rule that an agent can silence teaches the agent to silence the rule.
Up to v0.2.0, the rules had no written criteria.

## Considered Options

- Enable whole categories (`pedantic`, `style`) and turn off the noisy rules.
- Keep `correctness` and `suspicious` as the base and add other rules one by one.

## Decision Outcome

Chosen option: **keep `correctness` and `suspicious` as the base and add other rules one by one**.
`correctness` and `suspicious` flag code that is wrong or most likely wrong, so they are enabled as whole categories, not rule by rule, and their new rules take effect on an oxlint update without review.

Adopt a rule when it meets any of the following criteria:

- It blocks a way to silence the type checker or the linter: `any`, `!`, unsafe assertions, `@ts-ignore`, blanket disable comments, or `void` on a promise.
- It catches an async or type error that `tsc` misses.
- It enforces a single standard idiom with an autofix or a concrete rationale.

Exclude or turn off a rule when a run on a corpus of real projects shows any of the following:

- Its findings mostly flag valid code.
- Its typical fix makes the code longer or harder to read.
- It requires project-specific options or overrides that a fixed global configuration cannot supply.

Rules based only on style preference stay out unless an autofix applies them with no manual effort.
For example, the restriction rules `no-null` and `no-default-export` stay out.

For test files (`**/*.test.*`), the configuration turns off only the type-safety rules that mocks and untyped access violate.

A category-based configuration, `pedantic` with 26 rules turned off, takes 115 lines.
The chosen configuration takes 97 lines.
Enabling `pedantic` also pulls in each new `pedantic` rule without review on a caret-range update (see ADR 0001).

### Consequences

- Good, because each rule entry in the configuration is a decision with a recorded reason.
- Good, because after an oxlint update, only new rules in `correctness` and `suspicious` take effect without review.
- Bad, because a useful new rule outside those categories needs a manual review before adoption.

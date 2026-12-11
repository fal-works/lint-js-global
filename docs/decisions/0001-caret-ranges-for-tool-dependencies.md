---
date: 2026-04-26
---

# Caret ranges for oxfmt/oxlint dependencies

## Context and Problem Statement

This wrapper is tightly coupled to `oxfmt`/`oxlint` output shapes and to `oxlint-tsgolint`'s sidecar contract, so an upstream release can break it.
Pin exactly, or use caret ranges?

## Considered Options

- Caret ranges
- Exact pins

## Decision Outcome

Chosen option: **caret ranges**, because for an experimental/personal wrapper, automatic uptake of upstream fixes and new rules outweighs the cost of occasional breakage.

## More Information

- `oxlint` declares a peer range on `oxlint-tsgolint` and raises its floor when a release enables new type-aware rules. An older `oxlint-tsgolint` panics on rule names it does not know, so when raising the `oxlint` floor, raise the `oxlint-tsgolint` floor to at least `oxlint`'s peer minimum.
- From 7.0.2000, `oxlint-tsgolint` versions follow the TypeScript it embeds (7.0.2 plus a three-digit patch counter). A caret range on it therefore also admits a later TypeScript minor, such as a 7.1.x release type-checking with TypeScript 7.1.

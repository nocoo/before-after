# before-after

Zero-dependency Before / After interactive HTML comparison skill and CLI (`nocoo/before-after`, MIT).
Docs: [SKILL](SKILL.md) · [README](README.md) · [DSL Reference](references/dsl.md) · [Craft Guide](references/craft.md) · [CHANGELOG](CHANGELOG.md)

## Commands & Pitfalls

- Build: `bun run build` bundles `src/cli.ts` to the committed zero-dependency `scripts/ba.mjs` (`--target=node --format=esm`); `bun run build:check` rebuilds and asserts `git diff --exit-code scripts/ba.mjs`.
- Static checks: `bun run check` (`bun fmt --check --no-script && bun lint --no-script --max-warnings=0 && bun check --no-script`). Always keep `--no-script` when invoking built-in Bun subcommands.
- Tests: `bun run test` / `bun run test:coverage` run the full unit + CLI E2E test suite with LCOV output (`coverage/lcov.info`).
- Hooks: enable once per clone with `git config core.hooksPath .githooks` (zero-dep `.githooks/pre-commit` & `.githooks/pre-push`).
- Keep `scripts/ba.mjs` synchronized with `src/` on every commit touching `src/`.

## Invariants

- Runtime zero-dependency: `src/` may only import Node built-ins (`node:*`) so `scripts/ba.mjs` executes cleanly under Node.js 20+ and Bun 1.5+ with no `npm install`.
- Safety: `src/validator.ts` must reject `<script>`, inline `on*=`, `javascript:`, `<iframe>`, `<object>`, and `<embed>` in `ui`/`html`/`svg` stages; `src/stages.ts` must escape all HTML text and embedded JSON (`\u003c`).
- Geometry: generated HTML must maintain 0px horizontal/vertical shift across decision, guide, detail, and theme transitions.
- Versioning & footer: `src/version.ts` owns `SKILL_NAME`, `SKILL_VERSION`, `REPO_URL`, and `LICENSE_NAME`; generated HTML footer colophon and exported Markdown headers must display skill name, version, GitHub link, and MIT license.
- Lockfile hygiene: `bun.lock` must contain zero internal registry URLs (`rg -c '", "https' bun.lock` == `0`).

## Quality Exceptions

Follows `system1-quality` ([quality-slots.yml](.github/workflows/quality-slots.yml); `quality / Z1: Gate` required on `main`).

- `L1 Unit`: >= 90% aggregate lines & functions across `src/**/*.ts` (excluding `src/__tests__/**`, `**/*.test.ts`, `**/*.d.ts`, and pure type module `src/types.ts`).
- `L3 Integration`: runs the built `scripts/ba.mjs` across both Node.js 26 and Bun 1.5 against `examples/basalt-showcase.md` and generated starter templates.
- `L2 Runtime`: `N/A` (non-Worker CLI); `L4 E2E`: `N/A` (single-file HTML output; browser verification runs in local/release QA); `P1 Package`: `N/A` (distributed as a GitHub Agent Skill repo).

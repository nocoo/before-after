# Before / After (`nocoo/before-after`)

[![CI](https://github.com/nocoo/before-after/actions/workflows/pipeline.yml/badge.svg)](https://github.com/nocoo/before-after/actions/workflows/pipeline.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A zero-dependency open-source **Agent Skill** and **CLI** that builds calm, matte, single-file interactive **Before / After** HTML review workbenches — engineered for design reviews, spacing & contrast audits, code refactors, copywriting revisions, and technical trade-off approvals.

## Highlights

- **Zero runtime dependencies**: Single compiled ESM CLI (`scripts/ba.mjs`) runs directly on Node.js 20+ or Bun 1.5+.
- **Live semantic decision states**:
  - **Adopt** highlights `After` (`Adopt`) and dims `Before` (`Replaced`).
  - **Keep** keeps `Before` crisp (`Keep`) and dims `After` (`Discarded`).
  - **Partial** illuminates both sides with an amber cue and highlights the note field.
  - **Defer** applies a calm blue hold.
- **Strict 0px layout shift**: Fixed segmented tracks and CSS Grid single-cell swaps guarantee buttons never jump horizontally or vertically across state changes.
- **2-layer progressive disclosure**: Layer 1 stays scannable (`#id`, AI verdict, 1-line `why`, side-by-side stage, 1-line Gain/Cost strip, fixed Decision Dock); Layer 2 expands on demand into a structured 2×2 breakdown (**Why Change** / **AI Verdict** / **Trade-off Gains & Costs** / **Changes & Files**).
- **6 stage renderers**: `ui`/`html` (with toggleable **Guides / Clean** overlay), `code`/`diff` (inline or extracted via `src=` + `lines=`), `image` (local screenshots auto-inlined as base64), `metrics`, `copy` (`==add==` / `~~del~~`), and `svg`.
- **Auto Light / Dark + Bilingual (`en` / `zh`)**: Follows `prefers-color-scheme` with a 3-segment `Auto / Light / Dark` switch and auto-detects English or Chinese UI strings.
- **Lossless single-item patching**: Every built HTML embeds its canonical JSON spec so `ba patch` updates, inserts, or deletes individual items in place.
- **One-click Markdown handoff**: Copies or downloads a structured `# Re:` checklist with decisions and inline notes to paste directly back to your agent or PR.

## Install as an Agent Skill

```bash
npx skills add nocoo/before-after
```

Or clone directly into your global skills directory:

```bash
git clone https://github.com/nocoo/before-after.git ~/.agents/skills/before-after
```

## Quick Start (CLI)

```bash
# 1. Generate a starter review spec
node scripts/ba.mjs init --out review.md

# 2. Validate all items and assets in one pass
node scripts/ba.mjs validate --in review.md

# 3. Build a standalone interactive HTML workbench and open it
node scripts/ba.mjs build --in review.md --out /tmp/review.html --open

# 4. Or pipe directly via stdin heredoc
node scripts/ba.mjs build --out /tmp/showcase.html < examples/basalt-showcase.md

# 5. Patch a single item in an already-built HTML file
node scripts/ba.mjs patch /tmp/review.html --id 01 --in updated-item.md
```

See [SKILL.md](SKILL.md), [references/dsl.md](references/dsl.md), and [references/craft.md](references/craft.md) for the complete declarative syntax and visual specimen primitives.

## Development & Quality Gates

This repository uses the native **Bun 1.5** toolchain and [`nocoo/base-ci`](https://github.com/nocoo/base-ci) quality slots (`S1`–`Z1`):

```bash
git config core.hooksPath .githooks
bun install
bun run check          # bun fmt --check + bun lint (--max-warnings=0) + bun check
bun run test:coverage  # L1 unit + CLI E2E suite (>= 90% lines & functions LCOV gate)
bun run build:check    # Rebuild scripts/ba.mjs and verify parity with committed artifact
```

## License

[MIT](LICENSE) © 2026 nocoo

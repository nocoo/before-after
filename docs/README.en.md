<h1 align="center">Before / After</h1>
<p align="center">A zero-runtime-dependency Agent Skill and CLI that turns comparisons into interactive, decision-ready single-file HTML.</p>
<p align="center"><a href="../README.md">简体中文</a></p>

[![CI](https://github.com/nocoo/before-after/actions/workflows/pipeline.yml/badge.svg)](https://github.com/nocoo/before-after/actions/workflows/pipeline.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](../LICENSE)

## What it does

`nocoo/before-after` is for agents and human reviewers: describe the current state (Before) and a proposal (After) in declarative Markdown or JSON, then generate an interactive single-file HTML review. It suits UI audits, spacing and contrast checks, code refactors, copy revisions and technical trade-offs. The generated page needs no external CSS or JavaScript; local screenshots are embedded as base64, while remote image URLs stay unchanged.

## Features

- Choose `Adopt` (use After), `Partial` (adopt selectively), `Keep` (retain Before) or `Defer` per item and add notes; panes highlight or dim immediately, and fixed decision controls avoid button shifts.
- The default view shows the item, AI verdict, short reason, side-by-side comparison and gains/costs; expanding details reveals root cause, AI reasoning, gain/cost lists and the change plan with files.
- Six stage categories: `ui` / `html`, `code` / `diff`, `image`, `metrics`, `copy` and `svg`. Measurement guides in `ui` / `html` / `svg` can toggle `Guides / Clean` (标线／纯净).
- `code` / `diff` supports inline code or local extraction via `src=` and `lines=` with line numbers; `diff` colors additions, deletions and hunk markers. `copy` uses `==text==` for highlights and `~~text~~` for strikethroughs; `metrics` supports `ok`, `bad`, `warn`, `info` or neutral tones.
- `Auto / Light / Dark` themes; the UI and exported checklist support English and Simplified Chinese, auto-detected from the title or explicitly set with `lang: en` or `lang: zh`.
- Search, category/verdict filters and an item index; pre-fill from AI recommendations or clear decisions and notes. Decisions, notes, expanded state and guide preferences use browser `localStorage` when available.
- Copy or download a structured Markdown checklist (`# Re: <title>`) with decisions and notes; both the footer and exported checklist display the tool name, version, repository link and MIT license.
- `validate` reports structure, unsafe-markup and local-asset issues in one pass; `patch` reads the embedded spec from generated HTML to replace, insert or delete items and update metadata, in place or to another file.

## Usage

### Installation

The CLI requires Node.js 20+ or Bun 1.5+. The bundled `scripts/ba.mjs` runs directly without installing npm dependencies; Bun and development dependencies are only needed to modify source or run repository checks.

Clone into the global Agent Skill directory:

```sh
git clone https://github.com/nocoo/before-after.git ~/.agents/skills/before-after
```

To run the CLI examples below from the repository root, clone into the current directory and enter it:

```sh
git clone https://github.com/nocoo/before-after.git
cd before-after
```

If already installed as an Agent Skill, replace `scripts/ba.mjs` below with the absolute `<skill-dir>/scripts/ba.mjs`; `bun` can also replace `node`.

### Quick start

Run from the repository root:

```sh
node scripts/ba.mjs init --out review.md
node scripts/ba.mjs validate --in review.md
node scripts/ba.mjs build --in review.md --out /tmp/review.html --open
node scripts/ba.mjs validate --in examples/basalt-showcase.md
node scripts/ba.mjs build --out /tmp/showcase.html < examples/basalt-showcase.md
```

`init` writes to stdout when `--out` is omitted; use `--lang zh` for a Chinese starter or `--format json` for JSON. `build` does not open a browser by default: pass `--open` explicitly, or `--no-open` in headless environments. Without `--out`, it writes `<id>.html` to the OS temporary directory.

### CLI commands

Brackets `[]` mark optional arguments; `|` separates mutually exclusive values.

```text
node scripts/ba.mjs build [--in <file>] [--out <html-file>] [--format auto|md|json] [--base-dir <dir>] [--restrict-base-dir] [--open|--no-open] [--json]
node scripts/ba.mjs validate [--in <file>] [--format auto|md|json] [--base-dir <dir>] [--restrict-base-dir] [--json]
node scripts/ba.mjs patch <html-file> [--in <patch-file>] [--id <item-id>] [--delete] [--out <html-file>] [--base-dir <dir>] [--restrict-base-dir] [--open|--no-open] [--json]
node scripts/ba.mjs init [--out <file>] [--lang en|zh] [--format md|json]
node scripts/ba.mjs version [--json]
node scripts/ba.mjs help
```

- `build`, `validate` and non-deletion `patch` read stdin when `--in` is omitted; `build` and `validate` auto-detect by default (input starting with `{` is JSON; otherwise it is Markdown).
- `--base-dir` defaults to the current working directory for relative code and local image paths; `--restrict-base-dir` rejects paths outside it. Images support `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg` and `.avif`; local files are limited to 5 MiB each. Remote `http(s)://` and `data:image/...;base64,` URLs are preserved.
- `patch` rewrites the input HTML by default; `--out` saves a separate copy. An existing `id` is replaced in full; a new `id` is appended. `--id` overrides the item ID of a single Markdown item or a single JSON object; deletion requires `--delete --id <item-id>`. At least one comparison item must remain; deleting the last one fails validation.
- `--json` provides machine-readable output for `build`, `validate`, `patch` and `version`; validation failures still return a nonzero exit code. `--help` / `-h` and `--version` / `-v` are also available.

This stdin example replaces starter item `01`; it keeps `group: ui` and does not change other items:

```sh
node scripts/ba.mjs patch /tmp/review.html --id 01 <<'EOF'
## 01 | Clarify copy
rec: should | Use an actionable message
group: ui
why: The old message does not say what to do.
:::before copy | Old
~~Please try again.~~
:::
:::after copy | New
==Enter a valid email address.==
:::
EOF
```

## Development

The repository uses the native Bun 1.5+ toolchain; `@types/node` is the only development dependency, and runtime source imports only Node built-ins. Run from the repository root:

```sh
git config core.hooksPath .githooks
bun install --frozen-lockfile
bun run build
bun run build:check
```

`bun run build` bundles `src/cli.ts` into the committed zero-dependency ESM `scripts/ba.mjs`; `bun run build:check` rebuilds and checks that the file matches Git. Keep the artifact synchronized when editing `src/`.

## Tests

```sh
bun run check
bun run test
bun run test:coverage
```

`bun run check` runs formatting, lint and type checks in sequence; `bun run test` runs Bun unit tests and E2E tests for the bundled CLI; `bun run test:coverage` also writes `coverage/lcov.info`. The repository gates aggregate source line and function coverage at 90% each, excluding tests, declarations and the pure type module; the CLI integration matrix checks both Node.js 26 and Bun 1.5. This does not replace manual browser verification.

## Stack

- TypeScript and Node.js built-ins: declarative parsing, validation, asset reading and patching; no third-party runtime packages.
- Bun 1.5: development, builds, formatting, lint, type checks and tests; bundles a Node-executable ESM file.
- Native HTML, CSS and JavaScript: single-file interaction, light/dark themes, side-by-side stages, filtering and Markdown export; no external frontend runtime.

## Documentation

- [Agent Skill workflow](../SKILL.md): applicability, workflow, decision semantics and reply handling.
- [DSL and CLI reference](../references/dsl.md): Markdown/JSON fields, stage syntax and complete commands.
- [Visual craft guide](../references/craft.md): matte visual primitives, guides and theme variables.
- [Basalt example](../examples/basalt-showcase.md): a ready-to-build five-item review.
- [Changelog](../CHANGELOG.md) · [Repository handbook](../AGENTS.md) · [CI workflow](../.github/workflows/pipeline.yml).

### Repository layout

| Path | Contents |
| --- | --- |
| [`src/cli.ts`](../src/cli.ts) | CLI arguments, subcommands, starter templates and entry point |
| [`src/`](../src/) | Parsing, validation, patching, stages, HTML template and unit tests |
| [`scripts/ba.mjs`](../scripts/ba.mjs) | Committed zero-dependency CLI artifact |
| [`references/`](../references/) | DSL and visual guides |
| [`examples/`](../examples/) | Runnable review example |

## License

[MIT](../LICENSE) © 2026 nocoo.

# Before / After DSL & CLI Reference

## CLI Commands

```bash
# Build HTML from stdin (heredoc) or file
node scripts/ba.mjs build [--in <spec.md|spec.json>] [--out <review.html>] \
  [--format auto|md|json] [--base-dir <dir>] [--restrict-base-dir] \
  [--open | --no-open] [--json]

# Validate without emitting HTML (reports all errors at once)
node scripts/ba.mjs validate [--in <spec.md|spec.json>] [--format auto|md|json] \
  [--base-dir <dir>] [--restrict-base-dir] [--json]

# Patch an existing built HTML in place (replace/insert/delete items or update meta)
node scripts/ba.mjs patch <review.html> [--in <patch.md|patch.json>] [--id <item-id>] \
  [--delete] [--out <next.html>] [--base-dir <dir>] [--open | --no-open] [--json]

# Emit a starter template (Markdown or JSON, English or Chinese)
node scripts/ba.mjs init [--out <starter.md>] [--lang en|zh] [--format md|json]

# Print version / help
node scripts/ba.mjs version [--json]
node scripts/ba.mjs help
```

## Frontmatter Fields (Markdown)

```yaml
---
id: slug-used-for-localStorage-and-downloads   # optional; auto-slugified from title
title: Review Title                            # required
subtitle: Short helper line in topbar          # optional
target: App v2.4                               # optional; shown in footer colophon
lang: en                                       # optional: "en" | "zh" (auto-detected if omitted)
principles:                                    # optional; renders collapsible context card
  - num: "01"
    title: Principle title
    body: One-sentence explanation.
groups:                                        # optional; auto-synthesized from items if omitted
  - id: spacing
    label: Spacing
---
```

## Item Block Fields

Each item starts with `## <id> | <Title>`:

```markdown
## 01 | Concise problem or change title
group: spacing
rec: must | Short AI recommendation summary
why: One-line summary shown in Layer 1 header.
why-detail: Root cause analysis shown inside Layer 2 drawer.
ai-reason: Why AI recommends this level (Layer 2 drawer).
gain-short: Short gain phrase shown in Layer 1 strip
cost-short: Short cost/risk phrase shown in Layer 1 strip
gains:
  - Concrete benefit 1
  - Concrete benefit 2
costs:
  - Concrete cost or migration note 1
changes: Exact implementation plan (Layer 2 drawer).
location: src/components/dialog.tsx
tags: 4px-scale, proximity
```

### Recommendation Levels (`rec:`)

| Level | Meaning | Pre-fill mapping (`Apply AI picks`) |
| --- | --- | --- |
| `must` | Strongly recommended fix | `Adopt` (`fix`) |
| `should` | Recommended improvement | `Adopt` (`fix`) |
| `partial` | Selective / hybrid change | `Partial` (`partial`) |
| `keep` | Recommend keeping current state | `Keep` (`skip`) |

## Stage Blocks (`:::before` / `:::after`)

### 1. `ui` / `html`
```markdown
:::before ui | 6px · 0px · 24px
<div class="v-card" style="padding:16px">...</div>
:::
```
Safety rules: `<script>`, inline `on*=`, `javascript:`, `<iframe>`, `<object>`, and `<embed>` are rejected by the validator.

### 2. `code` / `diff`
Inline code or extract directly from a workspace file with `src=` and `lines=`:
```markdown
:::before diff lang=ts | Uncached formatter
- const fmt = new Intl.NumberFormat("en-US");
+ // recreated per render
:::

:::after code src="src/format.ts" lines="1-12" | Cached module formatter
:::
```

### 3. `metrics`
One row per line: `Label | Value | Optional Delta | Optional Tone (ok|bad|warn|info|neutral)`
```markdown
:::before metrics | Cold visit waterfall
JS Requests | 124 files | High | bad
Transfer | 2.34 MB | Uncached | bad
:::

:::after metrics | Bundled + immutable cache
JS Requests | 8 files | -93% | ok
Transfer | 380 KB | immutable | ok
:::
```

### 4. `copy`
Highlight additions with `==text==` and removals with `~~text~~`:
```markdown
:::before copy | Generic error
~~Something went wrong. Please try again later.~~
:::

:::after copy | Actionable recovery
==Password must be at least 8 characters.== Include a number or symbol to continue.
:::
```

### 5. `image`
Local paths are resolved relative to `--base-dir` (default `cwd`) and embedded as base64 data URIs (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`, `.avif`, max 5 MB). `https://` and `data:image/...` URIs also work.
```markdown
:::before image src="shots/mobile-before.png" alt="Mobile header before fix" | 390px overflow
:::
```

### 6. `svg`
Inline theme-aware SVG diagrams using `var(--ba-*)` CSS tokens so they adapt automatically to Light and Dark mode.

## JSON Input Format

Pass `{ "meta": { ... }, "items": [ ... ] }` via `.json` file or stdin (auto-detected when input starts with `{`).
Run `node scripts/ba.mjs init --format json` to print a complete valid JSON example.

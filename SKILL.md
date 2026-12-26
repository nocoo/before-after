---
name: before-after
description: Build a standalone, zero-dependency interactive Before / After HTML review workbench so a human can visually compare proposed changes, inspect rationale and trade-offs on demand, decide per item (Adopt / Partial / Keep / Defer), and copy a structured Markdown reply back into chat. Use proactively whenever presenting design/UI audits, spacing or contrast fixes, refactoring diffs, copywriting revisions, performance trade-offs, or any multi-item proposal where side-by-side visual comparison beats a wall of text.
---

# Before / After (`nocoo/before-after`)

Turn any set of proposed changes into one calm, matte, self-contained HTML review workbench — auto Light/Dark, zero layout shift, live semantic decision feedback, progressive 2-layer disclosure, and one-click structured Markdown export.

The bundled CLI (`scripts/ba.mjs`) runs with **zero external dependencies** on Node.js 20+ or Bun 1.5+.

## When to Use

- **Use liberally** when comparing current vs proposed states across 2+ items (or 1 rich visual/structural change): UI/UX audits, spacing/geometry/contrast reviews, code/API refactors, copywriting rewrites, architecture/metric trade-offs, or screenshot regressions.
- **Skip** for trivial one-line edits, pure factual Q&A, or when the user explicitly asks for plain text only.

## Workflow (1 Command)

Author a declarative Markdown spec (or JSON) and pipe it to `scripts/ba.mjs build`:

```bash
node <skill-dir>/scripts/ba.mjs build --out /tmp/review.html --open <<'EOF'
---
id: ui-polish-review
title: UI Polish · Before / After Review
subtitle: Pick Adopt to highlight After and dim Before · Expand details on demand
target: Web App v2.4
lang: en
principles:
  - num: "01"
    title: 4px spacing scale
    body: Align container gaps to multiples of 4px with a single spacing owner.
groups:
  - id: spacing
    label: Spacing
  - id: contrast
    label: Contrast
---

## 01 | Dialog header collision and doubled footer gap
group: spacing
rec: must | Unify modal rhythm to 4px / 16px
why: Header collides with body while footer stacks up to 24px.
why-detail: DialogHeader used 6px gap, DialogContent lacked flex gap, and Footer added mt-8 on top of gap-16.
ai-reason: Fixing spacing at the primitive level cleans up every modal across the app in one edit.
gain-short: Uniform 4/16px modal rhythm
cost-short: Sweep legacy caller mt-4
gains:
  - Predictable vertical hierarchy with zero manual margins
  - Single spacing owner eliminates padding stacking
costs:
  - Remove manual mt-4 overrides on existing callers
changes: Set header gap to 4px and content gap to 16px; remove footer margin-top.
location: src/components/dialog.tsx
tags: 4px-scale, proximity

:::before ui | 6px · 0px · 24px
<div class="v-card" style="padding:16px">
  <div class="v-title">Edit workspace</div>
  <div class="v-gap-y bad" style="height:6px"><span>6px</span></div>
  <div class="v-muted">Update display name.</div>
  <div class="v-input">Studio</div>
  <div class="v-gap-y bad" style="height:24px"><span>24px</span></div>
</div>
:::

:::after ui | 4px · 16px · 16px
<div class="v-card" style="padding:16px">
  <div class="v-title">Edit workspace</div>
  <div class="v-gap-y ok" style="height:4px"><span>4px</span></div>
  <div class="v-muted">Update display name.</div>
  <div class="v-gap-y ok" style="height:16px"><span>16px</span></div>
  <div class="v-input">Studio</div>
  <div class="v-gap-y ok" style="height:16px"><span>16px</span></div>
</div>
:::
EOF
```

- Pass `--no-open` in headless/sandboxed environments and return the file path cleanly.
- If `lang` is omitted, the CLI auto-detects `zh` or `en` from the title and localizes all UI chrome, decision labels, and Markdown exports automatically.
- If `groups` is omitted, groups are synthesized from each item's `group:` field.

## Choosing the Right Stage Kind

Pick the stage kind that makes the difference visible in **1 second**:

| Stage kind | Syntax | Best for |
| --- | --- | --- |
| `ui` / `html` | `:::before ui \| caption` | Interactive-looking UI mockups with built-in matte classes (`v-card`, `v-gap-y`, `v-pad-tag`, `v-guide-pin`, `v-debug-ring`) and toggleable **Guides / Clean** mode |
| `code` / `diff` | `:::before diff src="path.ts" lines="10-28" \| caption` | Real code snippets (inlined or auto-extracted via `src=` + `lines=`) with line numbers and `+`/`-` diff tinting |
| `image` | `:::before image src="shots/old.png" alt="..." \| caption` | Real screenshots automatically inlined as base64 data URIs |
| `metrics` | `:::before metrics \| caption` | Tabular KPI rows (`Label \| Value \| Delta \| ok\|bad\|warn\|info`) |
| `copy` | `:::before copy \| caption` | Copywriting, prompts, or error text with `==highlight==` and `~~strike~~` |
| `svg` | `:::before svg \| caption` | Crisp theme-aware SVG architecture or layout diagrams |

## Progressive Disclosure & Decision Semantics

Keep cards serene by splitting information into two layers:

1. **Layer 1 (always visible)**: `#id`, AI verdict (`must` / `should` / `partial` / `keep`), category, title, 1-line `why:`, side-by-side Before/After stage, 1-line `gain-short:` / `cost-short:`, and the fixed 4-button decision dock.
2. **Layer 2 (collapsed by default behind `Details`)**: `why-detail:`, `ai-reason:`, `gains:` / `costs:` bullets, `changes:`, `location:`, and `tags:`.

Selecting a decision updates the stage immediately:
- **Adopt (`fix`)**: lights up `After` (`Adopt`) and dims `Before` (`Replaced`).
- **Keep (`skip`)**: keeps `Before` crisp (`Keep`) and dims `After` (`Discarded`).
- **Partial (`partial`)**: keeps both readable with an amber bar and highlights the note field.
- **Defer (`later`)**: calm blue hold on both panes.

## Iterating Without Rebuilding Everything

Every built HTML embeds its canonical JSON spec. Update or add a single item in place:

```bash
node <skill-dir>/scripts/ba.mjs patch /tmp/review.html --id 03 <<'EOF'
## 03 | Updated item title
...
EOF
```

Or delete an item:

```bash
node <skill-dir>/scripts/ba.mjs patch /tmp/review.html --id 03 --delete
```

## Validation & Recovery

`build` and `validate` report **all** structural, unsafe-markup, or missing-asset errors in one pass with `Correct example:` hints. Fix every reported item and re-run once.

## Handling the User's Reply

When the user pastes back the exported `# Re: <Title>` Markdown checklist:
- Execute items under **Adopt After / 确定改** directly.
- Follow the user's inline note for **Partial / 部分改** (ask only if ambiguous).
- Leave **Keep Before / 不改** untouched.
- Summarize or park **Deferred / 待定** items without mutating code.

## Reference Guides

- Full Markdown/JSON grammar, stage attributes, and CLI options: [references/dsl.md](references/dsl.md)
- Matte visual specimen primitives, spacing guides, and zero-shift craft: [references/craft.md](references/craft.md)

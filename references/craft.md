# Visual Craft Guide for Before / After Stages

The built HTML page uses a neutral L0–L3 matte palette inspired by architectural surfaces and Apple HIG restraint. Follow these patterns so your `ui` / `svg` mockups blend seamlessly in both Light and Dark mode.

## Built-in Matte Primitives

- `.v-card`: L2 elevated surface card (`max-width: 392px`, hairline border, crisp corner radius).
- `.v-island`: L1 recessed shell container (`max-width: 400px`).
- `.v-well`: Subtle recessed inset box for nested panels or secondary metadata.
- `.v-input`: Interactive input field box with SC 1.4.11 visible border.
- `.v-btn` / `.v-btn--primary`: Compact 28px matte secondary and primary buttons.
- `.v-title` / `.v-muted` / `.v-rule`: Harmonized 13.5px title, 12px muted text, and 1px hairline rule.
- `.v-force-dark` / `.v-force-light`: Force a specific theme surface inside a mockup when demonstrating theme-specific contrast defects (e.g., dark-mode error contrast or light-mode syntax highlighting).
- `.v-mobile-hdr` / `.v-mobile-ico`: Compact 312px mobile header frame.

## Toggleable Measurement Guides

Whenever a `ui` or `svg` stage includes any of the classes below (or any element with `data-ba-guide`), the CLI automatically enables the per-card and global **Guides / Clean** (`标线 / 纯净`) segmented control:

- `.v-gap-y.bad` / `.v-gap-y.ok` with `style="height:16px"` and inner `<span>16px</span>`: hatched vertical spacing ruler that turns completely transparent in Clean mode while preserving exact layout height (`0px` shift).
- `.v-pad-tag.bad` / `.v-pad-tag.ok`: positioned callout tag (`top` / `right` / `left`) that fades out cleanly in Clean mode. Avoid overlapping text descenders — anchor badges to right corners or padding gutters.
- `.v-guide-pin.bad` / `.v-guide-pin.ok`: inline status/ratio pin (e.g., `3.65:1 AA Fail` vs `6.31:1 AA Pass`).
- `.v-debug-ring.bad` / `.v-debug-ring.ok`: dashed container boundary ring.
- `.v-clip-line`: highlights clipped borders in overflow demos.

## Semantic Color Discipline

Use semantic CSS variables instead of hardcoded colors whenever possible so Light and Dark modes stay balanced:

- `var(--ba-bad)` / `var(--ba-bad-tint)`: Before defects, failures, removed lines.
- `var(--ba-ok)` / `var(--ba-ok-tint)`: After improvements, passing metrics, gains.
- `var(--ba-warn)` / `var(--ba-warn-tint)`: Costs, trade-offs, partial-adoption notes.
- `var(--ba-info)` / `var(--ba-info-tint)`: AI recommendations, neutral status cues.
- `var(--ba-fg)` / `var(--ba-fg-2)` / `var(--ba-fg-3)`: Primary, secondary, and tertiary text ink.

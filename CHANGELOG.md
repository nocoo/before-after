# Changelog

All notable changes to `nocoo/before-after` are documented in this file.

## [0.1.1] - 2026-12-26

### Added
- Bottom conclusion action bar (`#btnCopyBottom`, `#btnPreviewSheetBottom`, live summary pill) above the colophon so reviewers can copy structured Markdown right after deciding the last item.

### Changed
- Reduced extra bottom padding below the footer colophon (`80px` → `24px`) for tighter end-of-page rhythm.

## [0.1.0] - 2026-12-26

### Added
- Zero-dependency single-file CLI (`scripts/ba.mjs`) supporting `build`, `validate`, `patch`, `init`, `version`, and `help` on Node.js 20+ and Bun 1.5+.
- Declarative Markdown and JSON input parser with auto-detected locale (`zh` / `en`), auto-synthesized category groups, and all-errors-at-once validation with `Correct example:` hints.
- Six Before / After stage renderers: `ui`/`html` (with toggleable visual guides), `code`/`diff` (inline or file extraction via `src=` + `lines=`), `image` (base64 inlining), `metrics`, `copy` (`==add==` / `~~del~~`), and `svg`.
- Matte Basalt + Apple HIG HTML review template with auto Light/Dark themes, live semantic decision illumination/dimming, 2-layer progressive disclosure, optical SVG iconography, strict 0px layout shift geometry, one-click structured Markdown export, and open-source footer colophon (skill name, version, GitHub link, MIT license).
- Lossless single-item `patch` engine reading embedded canonical JSON from previously built HTML pages.
- Full `nocoo/base-ci` v2026.29 quality pipeline (`S1`–`Z1`) with Bun 1.5 native formatting, linting, typechecking, LCOV coverage gate, and Node/Bun CLI integration matrix.

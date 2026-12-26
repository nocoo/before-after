import { describe, expect, it } from "bun:test";
import {
	parseInput,
	parseJsonSpec,
	parseMarkdownItems,
	parseMarkdownSpec,
	slugify,
} from "../parser.js";

describe("parser", () => {
	describe("slugify", () => {
		it("slugifies ASCII titles and falls back for non-ASCII", () => {
			expect(slugify("Basalt v3.9 Review!")).toBe("basalt-v3-9-review");
			expect(slugify("中文标题")).toBe("before-after-review");
		});
	});

	describe("parseMarkdownSpec", () => {
		it("parses frontmatter, principles, groups, items, lists, and stage attributes", () => {
			const md = `---
# comment line
id: custom-review
title: "UI Audit"
subtitle: 'Compare calmly'
target: App v2.0
lang: en
tool: nocoo/before-after
version: v0.1.0
repo: https://github.com/nocoo/before-after
license: MIT
principles:
  - num: "01"
    title: 4px scale
    body: Keep gaps multiples of 4px.
  - title: Proximity
    body: Group related controls tightly.
groups:
  - id: spacing
    label: Spacing
  - id: perf
    label: Performance
---

## #01 | Modal header collision
group: spacing
rec: must | Unify to 4/16px
rec-label: Custom AI Label
why: Header collides with body.
why-detail: Detailed root cause here.
ai-reason: Primitive fix helps every modal.
gain-short: Uniform rhythm
cost-short: Sweep mt-4
gains:
  - Clean vertical hierarchy
  - Single spacing owner
costs:
  - Remove caller mt-4
changes: Set flex gap to 16px.
location: src/dialog.tsx
tags:
  - 4px
  - modal

:::before ui | 6px / 0px
<div class="v-card">
  ## not a heading
</div>
:::

:::after code src="src/dialog.tsx" lines="1-10" lang=tsx | 4px / 16px
:::
`;
			const spec = parseMarkdownSpec(md);
			expect(spec.meta.id).toBe("custom-review");
			expect(spec.meta.title).toBe("UI Audit");
			expect(spec.meta.subtitle).toBe("Compare calmly");
			expect(spec.meta.target).toBe("App v2.0");
			expect(spec.meta.lang).toBe("en");
			expect(spec.meta.principles).toHaveLength(2);
			expect(spec.meta.principles[1]?.num).toBe("02");
			expect(spec.meta.groups).toEqual([
				{ id: "spacing", label: "Spacing" },
				{ id: "perf", label: "Performance" },
			]);

			expect(spec.items).toHaveLength(1);
			const item = spec.items[0];
			expect(item?.id).toBe("01");
			expect(item?.title).toBe("Modal header collision");
			expect(item?.rec).toEqual({
				level: "must",
				label: "Custom AI Label",
				short: "Unify to 4/16px",
				reason: "Primitive fix helps every modal.",
			});
			expect(item?.whyDetail).toBe("Detailed root cause here.");
			expect(item?.tradeoff.gains).toEqual(["Clean vertical hierarchy", "Single spacing owner"]);
			expect(item?.tradeoff.costs).toEqual(["Remove caller mt-4"]);
			expect(item?.tags).toEqual(["4px", "modal"]);
			expect(item?.before.body).toContain("## not a heading");
			expect(item?.after).toEqual({
				kind: "code",
				caption: "4px / 16px",
				body: "",
				src: "src/dialog.tsx",
				lines: "1-10",
				lang: "tsx",
			});
		});

		it("auto-synthesizes groups, id, and fallback fields when omitted", () => {
			const md = `---
title: Quick Check
---

## 01 | Fix contrast
group: contrast
rec: keep
why: Looks fine as-is.
gain-short: Keep current contrast
cost-short: None
tags: a11y, dark-mode

:::before copy | Old
Old text
:::

:::after copy | New
New text
:::
`;
			const spec = parseMarkdownSpec(md);
			expect(spec.meta.id).toBe("quick-check");
			expect(spec.meta.groups).toEqual([{ id: "contrast", label: "Contrast" }]);
			expect(spec.items[0]?.whyDetail).toBe("Looks fine as-is.");
			expect(spec.items[0]?.tradeoff.gains).toEqual(["Keep current contrast"]);
			expect(spec.items[0]?.tradeoff.costs).toEqual(["None"]);
			expect(spec.items[0]?.tags).toEqual(["a11y", "dark-mode"]);
		});
	});

	describe("parseMarkdownItems", () => {
		it("parses standalone item snippets without frontmatter", () => {
			const items = parseMarkdownItems(`## 05 | Update button
rec-level: partial
rec-short: Keep border
why: Slightly noisy.
:::before image src="a.png" alt="Old button" | Before
:::
:::after image src="b.png" alt="New button" | After
:::`);
			expect(items).toHaveLength(1);
			expect(items[0]?.rec.level).toBe("partial");
			expect(items[0]?.before.alt).toBe("Old button");
			expect(items[0]?.after.src).toBe("b.png");
		});
	});

	describe("parseJsonSpec / parseInput", () => {
		it("auto-detects JSON and normalizes aliases", () => {
			const json = JSON.stringify({
				meta: {
					title: "JSON Review",
					targetVersion: "v1.2",
					principles: [{ title: "Clarity", body: "Be clear." }],
				},
				items: [
					{
						id: "01",
						group: "ux",
						title: "Improve copy",
						why: "Too vague.",
						rec: { level: "should", short: "Clarify message" },
						tradeoff: { gains: ["Clearer error"], costs: ["Update test"] },
						before: { kind: "copy", caption: "Old", body: "Error" },
						after: { kind: "copy", caption: "New", body: "Invalid email" },
					},
				],
			});

			const spec = parseInput(json, "auto");
			expect(spec.meta.id).toBe("json-review");
			expect(spec.meta.target).toBe("v1.2");
			expect(spec.meta.principles[0]?.num).toBe("01");
			expect(spec.meta.groups).toEqual([{ id: "ux", label: "Ux" }]);
			expect(spec.items[0]?.tradeoff.gainShort).toBe("Clearer error");
			expect(spec.items[0]?.whyDetail).toBe("Too vague.");
		});

		it("throws clear errors on empty or invalid JSON", () => {
			expect(() => parseInput("   ")).toThrow("Input is empty");
			expect(() => parseJsonSpec("{bad json")).toThrow("Invalid JSON input");
			expect(() => parseJsonSpec("[1, 2, 3]")).toThrow("must be an object");
		});
	});
});

import { describe, expect, it } from "bun:test";
import { parseInput } from "../parser.js";
import { applyPatch, extractSpecFromHtml, parsePatchInput } from "../patcher.js";
import { renderHtml } from "../template.js";

const SAMPLE_MD = `---
id: demo-review
title: Demo Review
lang: en
groups:
  - id: spacing
    label: Spacing
---

## 01 | First item
group: spacing
rec: must | Fix gap
why: Too tight.
:::before copy | Old
Before text
:::
:::after copy | New
After text
:::

## 02 | Second item
group: spacing
rec: keep | Keep current
why: Looks fine.
:::before copy | Old 2
Before 2
:::
:::after copy | New 2
After 2
:::
`;

describe("patcher", () => {
	describe("extractSpecFromHtml", () => {
		it("round-trips canonical spec embedded in rendered HTML", () => {
			const spec = parseInput(SAMPLE_MD);
			const html = renderHtml(spec);
			const extracted = extractSpecFromHtml(html);
			expect(extracted.meta.id).toBe("demo-review");
			expect(extracted.items).toHaveLength(2);
			expect(extracted.items[0]?.title).toBe("First item");
		});

		it("throws when ba-spec script is missing or invalid", () => {
			expect(() => extractSpecFromHtml("<html></html>")).toThrow("Could not find embedded");
			expect(() =>
				extractSpecFromHtml('<script id="ba-spec" type="application/json">{bad}</script>'),
			).toThrow("Failed to parse embedded spec JSON");
			expect(() =>
				extractSpecFromHtml('<script id="ba-spec" type="application/json">{"foo":1}</script>'),
			).toThrow("missing meta or items");
		});
	});

	describe("parsePatchInput", () => {
		it("parses Markdown item patch with optional id override", () => {
			const patch = parsePatchInput(
				`## 99 | Updated
group: contrast
rec: should | Boost contrast
why: Low ratio.
:::before copy | Old
A
:::
:::after copy | New
B
:::`,
				"01",
			);
			expect(patch.items).toHaveLength(1);
			expect(patch.items?.[0]?.id).toBe("01");
			expect(patch.items?.[0]?.title).toBe("Updated");
		});

		it("parses Markdown frontmatter + items patch", () => {
			const patch = parsePatchInput(`---
title: Renamed Review
subtitle: Updated subtitle
target: v2.0
lang: zh
principles:
  - num: "01"
    title: P1
    body: B1
groups:
  - id: ux
    label: UX
---

## 03 | New item
group: ux
rec: partial | Tweaked
why: Better flow.
:::before copy | Old
X
:::
:::after copy | New
Y
:::`);
			expect(patch.meta?.title).toBe("Renamed Review");
			expect(patch.meta?.lang).toBe("zh");
			expect(patch.items?.[0]?.id).toBe("03");
		});

		it("parses JSON payload (full patch and single-item object)", () => {
			const full = parsePatchInput(
				JSON.stringify({
					meta: { subtitle: "New sub" },
					deleteIds: ["02"],
					items: [
						{
							id: "03",
							group: "newgrp",
							title: "Added",
							why: "Needed.",
							rec: { level: "must", short: "Add" },
							before: { kind: "copy", caption: "B", body: "1" },
							after: { kind: "copy", caption: "A", body: "2" },
						},
					],
				}),
			);
			expect(full.meta?.subtitle).toBe("New sub");
			expect(full.deleteIds).toEqual(["02"]);
			expect(full.items?.[0]?.id).toBe("03");

			const single = parsePatchInput(
				JSON.stringify({
					id: "old-id",
					group: "spacing",
					title: "Single",
					why: "Because.",
					rec: { level: "keep", short: "Keep" },
					before: { kind: "copy", caption: "B", body: "1" },
					after: { kind: "copy", caption: "A", body: "2" },
				}),
				"01",
			);
			expect(single.items?.[0]?.id).toBe("01");
		});

		it("rejects empty, malformed JSON, array JSON, and heading-less Markdown", () => {
			expect(() => parsePatchInput("  ")).toThrow("empty");
			expect(() => parsePatchInput("{bad")).toThrow("Invalid JSON patch");
			expect(() => parsePatchInput("[1,2]")).toThrow("must be an object");
			expect(() => parsePatchInput("Just a paragraph without headings")).toThrow("at least one");
		});
	});

	describe("applyPatch", () => {
		it("replaces, inserts, deletes items, updates meta, and registers new groups", () => {
			const base = parseInput(SAMPLE_MD);
			const updated = applyPatch(base, {
				meta: { title: "Patched Review" },
				deleteIds: ["02"],
				items: [
					{
						...base.items[0],
						id: "01",
						title: "First item updated",
					} as (typeof base.items)[0],
					{
						...base.items[0],
						id: "03",
						group: "contrast",
						title: "Third item added",
					} as (typeof base.items)[0],
				],
			});

			expect(updated.meta.title).toBe("Patched Review");
			expect(updated.items.map((i) => i.id)).toEqual(["01", "03"]);
			expect(updated.items[0]?.title).toBe("First item updated");
			expect(updated.meta.groups.map((g) => g.id)).toEqual(["spacing", "contrast"]);
		});
	});
});

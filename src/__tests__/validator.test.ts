import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReviewSpec } from "../types.js";
import { formatValidationErrors, validateSpec } from "../validator.js";

function validSpec(): ReviewSpec {
	return {
		meta: {
			id: "review-1",
			title: "Valid Review",
			subtitle: "Subtitle",
			lang: "en",
			principles: [],
			groups: [{ id: "ui", label: "UI" }],
		},
		items: [
			{
				id: "01",
				group: "ui",
				tags: [],
				rec: { level: "must", short: "Fix it", reason: "Because it matters." },
				title: "Fix card padding",
				whyShort: "Padding doubles up.",
				whyDetail: "Padding doubles up.",
				tradeoff: { gainShort: "Cleaner", costShort: "Low", gains: ["Cleaner"], costs: ["Low"] },
				changes: "Remove extra p-4",
				location: "src/card.tsx",
				before: { kind: "ui", caption: "Before", body: '<div class="v-card">Old</div>' },
				after: { kind: "ui", caption: "After", body: '<div class="v-card">New</div>' },
			},
		],
	};
}

describe("validator", () => {
	let dir: string;

	beforeEach(() => {
		dir = join(tmpdir(), `ba-val-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		mkdirSync(dir, { recursive: true });
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("returns zero issues for a valid spec", () => {
		expect(validateSpec(validSpec())).toEqual([]);
	});

	it("collects all meta and empty-items errors in one pass", () => {
		const spec: ReviewSpec = {
			meta: {
				id: "bad id!",
				title: "",
				subtitle: "",
				lang: "fr" as "en",
				principles: [],
				groups: [
					{ id: "", label: "Empty" },
					{ id: "dup", label: "One" },
					{ id: "dup", label: "Two" },
				],
			},
			items: [],
		};
		const issues = validateSpec(spec);
		const fields = issues.map((i) => i.field);
		expect(fields).toContain("meta.title");
		expect(fields).toContain("meta.id");
		expect(fields).toContain("meta.lang");
		expect(fields).toContain("meta.groups[0].id");
		expect(fields).toContain("meta.groups[2].id");
		expect(fields).toContain("items");

		const formatted = formatValidationErrors(issues);
		expect(formatted).toContain(`Validation failed (${issues.length} issues):`);
		expect(formatted).toContain("Correct example:");
	});

	it("catches duplicate item ids, missing titles, invalid rec levels, and unknown groups", () => {
		const spec = validSpec();
		const second = structuredClone(spec.items[0]);
		if (!second) throw new Error("expected item");
		second.title = "";
		second.whyShort = "";
		second.group = "unknown";
		second.rec.level = "urgent" as "must";
		spec.items.push(second);

		const issues = validateSpec(spec);
		const fields = issues.map((i) => i.field);
		expect(fields).toContain("items[1].id");
		expect(fields).toContain("items[1].title");
		expect(fields).toContain("items[1].why");
		expect(fields).toContain("items[1].group");
		expect(fields).toContain("items[1].rec.level");
	});

	it("rejects unsafe HTML patterns inside ui/html/svg stages", () => {
		const spec = validSpec();
		const first = spec.items[0];
		if (!first) throw new Error("expected item");
		first.before.body =
			'<div onclick="alert(1)"><script>evil()</script><iframe src="javascript:1"></iframe></div>';
		first.after.kind = "bogus" as "ui";

		const issues = validateSpec(spec);
		expect(issues.some((i) => i.message.includes("<script>"))).toBe(true);
		expect(issues.some((i) => i.message.includes("event handlers"))).toBe(true);
		expect(issues.some((i) => i.message.includes("javascript:"))).toBe(true);
		expect(issues.some((i) => i.message.includes("Embedded active elements"))).toBe(true);
		expect(issues.some((i) => i.field === "items[0].after.kind")).toBe(true);
	});

	it("validates empty stages, invalid lines, missing assets, and unsupported image formats", () => {
		const spec = validSpec();
		const first = spec.items[0];
		if (!first) throw new Error("expected item");

		const badImg = join(dir, "not-an-image.txt");
		writeFileSync(badImg, "plain text");

		first.before = { kind: "code", caption: "Before", body: "", src: "missing.ts", lines: "20-10" };
		first.after = { kind: "image", caption: "After", body: "", src: "not-an-image.txt" };

		const issues = validateSpec(spec, { baseDir: dir, checkAssets: true });
		expect(issues.some((i) => i.field === "items[0].before.lines")).toBe(true);
		expect(
			issues.some((i) => i.field === "items[0].before.src" && i.message.includes("does not exist")),
		).toBe(true);
		expect(
			issues.some(
				(i) => i.field === "items[0].after.src" && i.message.includes("Unsupported image"),
			),
		).toBe(true);
	});

	it("enforces restrictBaseDir and allows remote/data images", () => {
		const spec = validSpec();
		const first = spec.items[0];
		if (!first) throw new Error("expected item");
		first.before = { kind: "image", caption: "Remote", body: "", src: "https://example.com/a.png" };
		first.after = { kind: "code", caption: "Escapes", body: "", src: "../secret.ts" };

		const issues = validateSpec(spec, { baseDir: dir, restrictBaseDir: true, checkAssets: true });
		expect(issues).toHaveLength(1);
		expect(issues[0]?.field).toBe("items[0].after.src");
		expect(formatValidationErrors(issues)).toContain("Validation failed (1 issue):");
	});

	it("flags stages with neither body nor src", () => {
		const spec = validSpec();
		const first = spec.items[0];
		if (!first) throw new Error("expected item");
		first.before = { kind: "image", caption: "Empty", body: "" };
		first.after = { kind: "copy", caption: "Empty", body: "   " };
		const issues = validateSpec(spec);
		expect(issues.map((i) => i.field)).toEqual(["items[0].before", "items[0].after"]);
	});
});

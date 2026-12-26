import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { escapeHtml, escapeJsonForHtml, renderStage } from "../stages.js";

describe("stages", () => {
	let dir: string;

	beforeEach(() => {
		dir = join(tmpdir(), `ba-stage-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		mkdirSync(dir, { recursive: true });
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("escapes HTML and embedded JSON safely", () => {
		expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
			"&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
		);
		const safe = escapeJsonForHtml('{"html":"</script>&\u2028\u2029"}');
		expect(safe).not.toContain("</script>");
		expect(safe).toContain("\\u003c/script\\u003e");
		expect(safe).toContain("\\u2028");
		expect(safe).toContain("\\u2029");
	});

	it("renders ui/html and detects measurement guides", () => {
		const withGuides = renderStage({
			kind: "ui",
			caption: "Spaced",
			body: '<div class="v-card"><div class="v-gap-y bad" style="height:6px"><span>6px</span></div></div>',
		});
		expect(withGuides.hasGuides).toBe(true);
		expect(withGuides.html).toContain("v-gap-y bad");

		const plain = renderStage({
			kind: "html",
			caption: "Clean",
			body: '<div class="v-card">Plain</div>',
		});
		expect(plain.hasGuides).toBe(false);

		const customGuide = renderStage({
			kind: "ui",
			caption: "Custom",
			body: "<div data-ba-guide>callout</div>",
		});
		expect(customGuide.hasGuides).toBe(true);
	});

	it("renders svg wrapped in responsive frame", () => {
		const res = renderStage({
			kind: "svg",
			caption: "Flow",
			body: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
		});
		expect(res.html).toContain('class="v-svg-frame"');
		expect(res.hasGuides).toBe(false);
	});

	it("renders code and diff stages with line numbers, syntax escaping, and src extraction", () => {
		const diffRes = renderStage({
			kind: "diff",
			caption: "Patch",
			lang: "ts",
			body: "@@ -1,2 +1,2 @@\n--- a.ts\n+++ b.ts\n-const a = 1 < 2;\n+const a = 2 > 1;",
		});
		expect(diffRes.html).toContain("is-hunk");
		expect(diffRes.html).toContain("is-del");
		expect(diffRes.html).toContain("is-add");
		expect(diffRes.html).toContain("1 &lt; 2");
		expect(diffRes.html).toContain('<span class="v-code-lang">ts</span>');

		writeFileSync(join(dir, "demo.ts"), "const x = 1;\nconst y = 2;\nconst z = 3;\n", "utf8");
		const srcRes = renderStage(
			{
				kind: "code",
				caption: "Slice",
				body: "",
				src: "demo.ts",
				lines: "2-3",
			},
			{ baseDir: dir },
		);
		expect(srcRes.html).toContain("demo.ts:2-3");
		expect(srcRes.html).toContain('<span class="v-code-ln">2</span>');
		expect(srcRes.html).toContain("const y = 2;");
		expect(srcRes.html).not.toContain("const x = 1;");
	});

	it("renders metrics stage with tones and deltas", () => {
		const res = renderStage({
			kind: "metrics",
			caption: "Perf",
			body: "Requests | 8 files | -93% | ok\nLCP | 2.8s | Slow | bad\nNotes | Plain",
		});
		expect(res.html).toContain("v-metrics");
		expect(res.html).toContain("is-ok");
		expect(res.html).toContain("is-bad");
		expect(res.html).toContain("-93%");
		expect(res.html).toContain("is-neutral");
	});

	it("renders copy stage with highlight and strikethrough markers", () => {
		const res = renderStage({
			kind: "copy",
			caption: "Error copy",
			body: "~~Old text~~ and ==new <safe> text==\n\nSecond paragraph.",
		});
		expect(res.html).toContain('<del class="v-copy-del">Old text</del>');
		expect(res.html).toContain('<mark class="v-copy-add">new &lt;safe&gt; text</mark>');
		expect(res.html).toContain("<p>Second paragraph.</p>");
	});

	it("renders image stage from local file or remote URL", () => {
		const imgPath = join(dir, "shot.png");
		writeFileSync(imgPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

		const localRes = renderStage(
			{ kind: "image", caption: "Before UI", alt: "Custom alt", src: "shot.png", body: "" },
			{ baseDir: dir },
		);
		expect(localRes.html).toContain('src="data:image/png;base64,iVBORw=="');
		expect(localRes.html).toContain('alt="Custom alt"');

		const remoteRes = renderStage({
			kind: "image",
			caption: "Remote",
			body: "https://example.com/pic.webp",
		});
		expect(remoteRes.html).toContain('src="https://example.com/pic.webp"');
	});
});

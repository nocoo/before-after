import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "../..");
const CLI_PATH = join(REPO_ROOT, "scripts/ba.mjs");
const SHOWCASE_PATH = join(REPO_ROOT, "examples/basalt-showcase.md");

function execCli(runtime: "node" | "bun", args: string[], input?: string, cwd = REPO_ROOT) {
	return spawnSync(runtime, [CLI_PATH, ...args], {
		cwd,
		input,
		encoding: "utf8",
	});
}

describe("e2e built scripts/ba.mjs", () => {
	let dir: string;

	beforeEach(() => {
		dir = join(tmpdir(), `ba-e2e-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		mkdirSync(dir, { recursive: true });
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	for (const runtime of ["node", "bun"] as const) {
		it(`runs validate, build, and patch end-to-end under ${runtime}`, () => {
			const ver = execCli(runtime, ["version"]);
			expect(ver.status).toBe(0);
			expect(ver.stdout).toContain("nocoo/before-after v0.1.0");
			expect(ver.stdout).toContain("https://github.com/nocoo/before-after");

			const val = execCli(runtime, ["validate", "--in", SHOWCASE_PATH]);
			expect(val.status).toBe(0);
			expect(val.stdout).toContain("(5 items)");

			const htmlOut = join(dir, `showcase-${runtime}.html`);
			const built = execCli(runtime, [
				"build",
				"--in",
				SHOWCASE_PATH,
				"--out",
				htmlOut,
				"--no-open",
			]);
			expect(built.status).toBe(0);
			expect(existsSync(htmlOut)).toBe(true);

			const html = readFileSync(htmlOut, "utf8");
			expect(html).toContain("nocoo/before-after");
			expect(html).toContain("v0.1.0");
			expect(html).toContain("https://github.com/nocoo/before-after");
			expect(html).toContain("MIT License");

			// Patch via stdin heredoc
			const patched = execCli(
				runtime,
				["patch", htmlOut, "--no-open"],
				`## 06 | Added via ${runtime} patch
group: copy
rec: should | Clarify CTA
why: CTA wording was passive.
:::before copy | Old
~~Submit~~
:::
:::after copy | New
==Save workspace==
:::`,
			);
			expect(patched.status).toBe(0);
			expect(patched.stdout).toContain("(6 items)");
			expect(readFileSync(htmlOut, "utf8")).toContain(`Added via ${runtime} patch`);
		});
	}

	it("inlines local image and extracts source file snippet via stdin heredoc", () => {
		writeFileSync(
			join(dir, "widget.ts"),
			"export const a = 1;\nexport const b = 2;\nexport const c = 3;\n",
		);
		writeFileSync(join(dir, "shot.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));

		const spec = `---
id: asset-check
title: Asset Inlining Check
lang: en
---

## 01 | Code slice + Screenshot
group: assets
rec: must | Verify asset inlining
why: Ensure local code and screenshots embed cleanly.
:::before code src="widget.ts" lines="2-3" | Lines 2-3
:::
:::after image src="shot.png" alt="Demo shot" | Embedded PNG
:::
`;
		const outHtml = join(dir, "assets.html");
		const res = execCli(
			"node",
			["build", "--base-dir", dir, "--out", outHtml, "--no-open"],
			spec,
			dir,
		);
		expect(res.status).toBe(0);
		const html = readFileSync(outHtml, "utf8");
		expect(html).toContain("export const b = 2;");
		expect(html).toContain("data:image/png;base64,");
		expect(html).toContain("Demo shot");
	});
});

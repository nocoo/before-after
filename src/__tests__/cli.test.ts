import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	buildStarterTemplate,
	createDefaultDeps,
	getHelpText,
	isDirectEntry,
	parseArgv,
	readStreamChunks,
	runCli,
} from "../cli.js";
import type { CliDeps } from "../cli.js";
import { parseInput } from "../parser.js";
import { validateSpec } from "../validator.js";

function createMockDeps(cwd: string, stdin = "") {
	const out: string[] = [];
	const err: string[] = [];
	const opened: string[] = [];
	const deps: CliDeps = {
		readStdin: async () => stdin,
		stdout: (s) => out.push(s),
		stderr: (s) => err.push(s),
		cwd: () => cwd,
		openBrowser: (p) => {
			opened.push(p);
			return true;
		},
	};
	return {
		deps,
		stdout: () => out.join(""),
		stderr: () => err.join(""),
		opened,
	};
}

describe("cli", () => {
	let dir: string;

	beforeEach(() => {
		dir = join(tmpdir(), `ba-cli-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		mkdirSync(dir, { recursive: true });
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	describe("parseArgv", () => {
		it("parses commands, flags, equals syntax, and shortcuts", () => {
			expect(parseArgv(["build", "--in", "a.md", "--out=b.html", "--open"])).toEqual({
				command: "build",
				positionals: [],
				flags: { in: "a.md", out: "b.html", open: true },
			});
			expect(parseArgv(["-v"]).command).toBe("version");
			expect(parseArgv(["--help"]).command).toBe("help");
			expect(parseArgv([]).command).toBe("help");
		});

		it("throws when a value flag is missing its argument", () => {
			expect(() => parseArgv(["build", "--out"])).toThrow("requires a value");
			expect(() => parseArgv(["build", "--in", "--open"])).toThrow("requires a value");
		});
	});

	describe("buildStarterTemplate", () => {
		it("emits valid starter specs across en/zh and md/json", () => {
			for (const lang of ["en", "zh"] as const) {
				for (const fmt of ["md", "json"] as const) {
					const raw = buildStarterTemplate(lang, fmt);
					const spec = parseInput(raw, fmt);
					expect(validateSpec(spec)).toEqual([]);
				}
			}
		});
	});

	describe("runCli", () => {
		it("handles help, version (text and --json), and unknown command", async () => {
			const h = createMockDeps(dir);
			expect(await runCli(["help"], h.deps)).toBe(0);
			expect(h.stdout()).toBe(getHelpText());

			const v = createMockDeps(dir);
			expect(await runCli(["version"], v.deps)).toBe(0);
			expect(v.stdout()).toContain("nocoo/before-after v0.1.0");

			const vj = createMockDeps(dir);
			expect(await runCli(["version", "--json"], vj.deps)).toBe(0);
			expect(JSON.parse(vj.stdout()).license).toBe("MIT");

			const u = createMockDeps(dir);
			expect(await runCli(["bogus"], u.deps)).toBe(1);
			expect(u.stderr()).toContain("Unknown command");

			const badFlag = createMockDeps(dir);
			expect(await runCli(["build", "--out"], badFlag.deps)).toBe(1);
			expect(badFlag.stderr()).toContain("requires a value");
		});

		it("handles init to stdout and to file", async () => {
			const s = createMockDeps(dir);
			expect(await runCli(["init", "--lang", "zh"], s.deps)).toBe(0);
			expect(s.stdout()).toContain("Before / After 审查示例");

			const f = createMockDeps(dir);
			expect(await runCli(["init", "--format", "json", "--out", "starter.json"], f.deps)).toBe(0);
			expect(existsSync(join(dir, "starter.json"))).toBe(true);
		});

		it("handles validate and build from stdin and file, including errors", async () => {
			const starter = buildStarterTemplate("en", "md");

			const valOk = createMockDeps(dir, starter);
			expect(await runCli(["validate", "--json"], valOk.deps)).toBe(0);
			expect(JSON.parse(valOk.stdout()).ok).toBe(true);

			const valPlain = createMockDeps(dir, starter);
			expect(await runCli(["validate"], valPlain.deps)).toBe(0);
			expect(valPlain.stdout()).toContain("Valid:");

			const valBad = createMockDeps(dir, "---\ntitle:\n---\n");
			expect(await runCli(["validate"], valBad.deps)).toBe(1);
			expect(valBad.stderr()).toContain("Validation failed");

			const valBadJson = createMockDeps(dir, "---\ntitle:\n---\n");
			expect(await runCli(["validate", "--json"], valBadJson.deps)).toBe(1);
			expect(JSON.parse(valBadJson.stdout()).ok).toBe(false);

			const parseBad = createMockDeps(dir, "{invalid");
			expect(await runCli(["validate"], parseBad.deps)).toBe(1);
			expect(parseBad.stderr()).toContain("Parse error");

			const missingIn = createMockDeps(dir);
			expect(await runCli(["validate", "--in", "nope.md"], missingIn.deps)).toBe(1);
			expect(missingIn.stderr()).toContain("Error reading input");

			// Build with --open and --json
			const buildRes = createMockDeps(dir, starter);
			expect(await runCli(["build", "--out", "out.html", "--open", "--json"], buildRes.deps)).toBe(
				0,
			);
			const meta = JSON.parse(buildRes.stdout());
			expect(meta.ok).toBe(true);
			expect(meta.opened).toBe(true);
			expect(buildRes.opened).toHaveLength(1);
			expect(existsSync(join(dir, "out.html"))).toBe(true);

			// Build with --open --no-open suppresses browser
			const buildNoOpen = createMockDeps(dir, starter);
			expect(
				await runCli(["build", "--out", "out2.html", "--open", "--no-open"], buildNoOpen.deps),
			).toBe(0);
			expect(buildNoOpen.opened).toHaveLength(0);
			expect(buildNoOpen.stdout()).toContain("Built ");

			// Build default out path (tmpdir)
			const buildDefault = createMockDeps(dir, starter);
			expect(await runCli(["build", "--json"], buildDefault.deps)).toBe(0);
			const defaultOut = JSON.parse(buildDefault.stdout()).out as string;
			expect(existsSync(defaultOut)).toBe(true);
			rmSync(defaultOut, { force: true });
		});

		it("handles patch update, insert, delete, and error paths", async () => {
			const starter = buildStarterTemplate("en", "md");
			const htmlPath = join(dir, "review.html");
			const buildRes = createMockDeps(dir, starter);
			expect(await runCli(["build", "--out", htmlPath], buildRes.deps)).toBe(0);

			// Add item 02 via stdin
			const addPatch = `## 02 | Added item
group: code
rec: should | Memoize selector
why: Recomputes every frame.
:::before copy | Old
Slow
:::
:::after copy | New
Fast
:::`;
			const addRes = createMockDeps(dir, addPatch);
			expect(await runCli(["patch", htmlPath, "--json"], addRes.deps)).toBe(0);
			expect(JSON.parse(addRes.stdout()).items).toBe(2);

			// Replace item 02 via file + --id override + --out new file
			const patchFile = join(dir, "p.md");
			writeFileSync(
				patchFile,
				`## temp | Replaced title
group: code
rec: keep | Keep current
why: Good enough.
:::before copy | Old
A
:::
:::after copy | New
B
:::`,
			);
			const out2 = join(dir, "review-v2.html");
			const repRes = createMockDeps(dir);
			expect(
				await runCli(
					["patch", htmlPath, "--in", patchFile, "--id", "02", "--out", out2, "--open"],
					repRes.deps,
				),
			).toBe(0);
			expect(repRes.opened).toEqual([out2]);
			expect(readFileSync(out2, "utf8")).toContain("Replaced title");

			// Delete item 02
			const delRes = createMockDeps(dir);
			expect(await runCli(["patch", out2, "--delete", "--id", "02"], delRes.deps)).toBe(0);
			expect(delRes.stdout()).toContain("(1 items)");

			// Error cases
			const noArg = createMockDeps(dir);
			expect(await runCli(["patch"], noArg.deps)).toBe(1);
			expect(noArg.stderr()).toContain("requires an existing HTML");

			const missingHtml = createMockDeps(dir);
			expect(
				await runCli(["patch", "missing.html", "--delete", "--id", "01"], missingHtml.deps),
			).toBe(1);
			expect(missingHtml.stderr()).toContain("Error loading HTML");

			const delNoId = createMockDeps(dir);
			expect(await runCli(["patch", out2, "--delete"], delNoId.deps)).toBe(1);
			expect(delNoId.stderr()).toContain("--delete requires --id");

			// Deleting the last remaining item triggers validation failure
			const delLast = createMockDeps(dir);
			expect(await runCli(["patch", out2, "--delete", "--id", "01", "--json"], delLast.deps)).toBe(
				1,
			);
			expect(JSON.parse(delLast.stdout()).ok).toBe(false);

			const delLastPlain = createMockDeps(dir);
			expect(await runCli(["patch", out2, "--delete", "--id", "01"], delLastPlain.deps)).toBe(1);
			expect(delLastPlain.stderr()).toContain("Validation failed");
		});

		it("exposes stream chunk reader, entry guard, and default deps helpers", async () => {
			async function* chunks() {
				yield "hello ";
				yield Buffer.from("world");
			}
			expect(await readStreamChunks(chunks())).toBe("hello world");
			expect(isDirectEntry(undefined)).toBe(false);
			expect(isDirectEntry("/nonexistent/other.js", "file:///nonexistent/self.js")).toBe(false);
			expect(isDirectEntry("/nonexistent/same.js", "file:///nonexistent/same.js")).toBe(true);
			const defaults = createDefaultDeps();
			expect(typeof defaults.cwd()).toBe("string");
			expect(typeof defaults.stdout).toBe("function");
			expect(typeof defaults.stderr).toBe("function");
			expect(typeof defaults.openBrowser).toBe("function");
		});
	});
});

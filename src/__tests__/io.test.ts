import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	MAX_IMAGE_BYTES,
	detectLangFromPath,
	getBrowserOpenCommand,
	getImageMime,
	openInBrowser,
	parseLineRange,
	readImageAsDataUri,
	readSnippet,
	readTextFile,
	resolveSafePath,
	writeTextFile,
} from "../io.js";

describe("io", () => {
	let dir: string;

	beforeEach(() => {
		dir = join(tmpdir(), `ba-io-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		mkdirSync(dir, { recursive: true });
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	describe("resolveSafePath", () => {
		it("resolves relative and absolute paths", () => {
			expect(resolveSafePath("a/b.txt", dir)).toBe(resolve(dir, "a/b.txt"));
			const abs = resolve(dir, "abs.txt");
			expect(resolveSafePath(abs, dir)).toBe(abs);
		});

		it("blocks path traversal when restrictBaseDir is true", () => {
			expect(resolveSafePath("nested/file.ts", dir, true)).toBe(resolve(dir, "nested/file.ts"));
			expect(() => resolveSafePath("../outside.ts", dir, true)).toThrow("escapes base directory");
		});
	});

	describe("readTextFile / writeTextFile", () => {
		it("creates parent directories and round-trips UTF-8 text", () => {
			const nested = join(dir, "deep/sub/hello.txt");
			writeTextFile(nested, "hello 世界\n");
			expect(readTextFile(nested)).toBe("hello 世界\n");
		});
	});

	describe("parseLineRange", () => {
		it("parses single line and range formats", () => {
			expect(parseLineRange("5")).toEqual({ start: 5, end: 5 });
			expect(parseLineRange("10-25")).toEqual({ start: 10, end: 25 });
			expect(parseLineRange("3 : 7")).toEqual({ start: 3, end: 7 });
		});

		it("rejects invalid ranges", () => {
			expect(parseLineRange("0")).toBeNull();
			expect(parseLineRange("10-5")).toBeNull();
			expect(parseLineRange("0-5")).toBeNull();
			expect(parseLineRange("abc")).toBeNull();
		});
	});

	describe("detectLangFromPath", () => {
		it("maps known extensions and falls back to text", () => {
			expect(detectLangFromPath("foo/bar.tsx")).toBe("tsx");
			expect(detectLangFromPath("foo/style.css")).toBe("css");
			expect(detectLangFromPath("foo/script.py")).toBe("python");
			expect(detectLangFromPath("foo/unknown.weird")).toBe("text");
		});
	});

	describe("readSnippet", () => {
		it("reads whole file and slices inclusive line ranges", () => {
			const file = join(dir, "sample.ts");
			writeFileSync(file, "line1\nline2\nline3\nline4\n", "utf8");

			expect(readSnippet("sample.ts", undefined, dir)).toEqual({
				code: "line1\nline2\nline3\nline4",
				startLine: 1,
				endLine: 4,
				lang: "ts",
			});

			expect(readSnippet("sample.ts", "2-3", dir)).toEqual({
				code: "line2\nline3",
				startLine: 2,
				endLine: 3,
				lang: "ts",
			});

			expect(readSnippet("sample.ts", "3-99", dir)).toEqual({
				code: "line3\nline4",
				startLine: 3,
				endLine: 4,
				lang: "ts",
			});
		});

		it("throws clear errors for missing files and bad ranges", () => {
			const file = join(dir, "short.ts");
			writeFileSync(file, "only one\n", "utf8");

			expect(() => readSnippet("missing.ts", undefined, dir)).toThrow("Source file not found");
			expect(() => readSnippet("short.ts", "5-2", dir)).toThrow("Invalid lines range");
			expect(() => readSnippet("short.ts", "10-12", dir)).toThrow("starts past end");
		});
	});

	describe("getImageMime / readImageAsDataUri", () => {
		it("recognizes supported image extensions", () => {
			expect(getImageMime("shot.png")).toBe("image/png");
			expect(getImageMime("shot.JPG")).toBe("image/jpeg");
			expect(getImageMime("shot.webp")).toBe("image/webp");
			expect(getImageMime("shot.svg")).toBe("image/svg+xml");
			expect(getImageMime("shot.avif")).toBe("image/avif");
			expect(getImageMime("doc.pdf")).toBeNull();
		});

		it("passes through data URIs and remote URLs", () => {
			const dataUri = "data:image/png;base64,iVBORw0KGgo=";
			expect(readImageAsDataUri(dataUri, dir)).toBe(dataUri);
			expect(readImageAsDataUri("https://example.com/a.png", dir)).toBe(
				"https://example.com/a.png",
			);
		});

		it("reads local image as base64 data URI", () => {
			const pngPath = join(dir, "pixel.png");
			const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
			writeFileSync(pngPath, bytes);
			expect(readImageAsDataUri("pixel.png", dir)).toBe(
				`data:image/png;base64,${bytes.toString("base64")}`,
			);
		});

		it("rejects missing, unsupported, and oversized images", () => {
			expect(() => readImageAsDataUri("nope.png", dir)).toThrow("Image file not found");

			const txtPath = join(dir, "notes.txt");
			writeFileSync(txtPath, "hello");
			expect(() => readImageAsDataUri("notes.txt", dir)).toThrow("Unsupported image format");

			const hugePath = join(dir, "huge.png");
			writeFileSync(hugePath, Buffer.alloc(MAX_IMAGE_BYTES + 1));
			expect(() => readImageAsDataUri("huge.png", dir)).toThrow("exceeds");
		});
	});

	describe("getBrowserOpenCommand / openInBrowser", () => {
		it("selects platform-specific launcher", () => {
			expect(getBrowserOpenCommand("/tmp/a.html", "darwin")).toEqual({
				command: "open",
				args: ["/tmp/a.html"],
			});
			expect(getBrowserOpenCommand("C:\\a.html", "win32")).toEqual({
				command: "cmd",
				args: ["/c", "start", "", "C:\\a.html"],
			});
			expect(getBrowserOpenCommand("/tmp/a.html", "linux")).toEqual({
				command: "xdg-open",
				args: ["/tmp/a.html"],
			});
		});

		it("invokes injected runner and calls unref", () => {
			let calledCmd = "";
			let calledArgs: string[] = [];
			let unrefCalled = false;
			const ok = openInBrowser("/tmp/out.html", "darwin", (cmd, args) => {
				calledCmd = cmd;
				calledArgs = args;
				return {
					unref: () => {
						unrefCalled = true;
					},
				};
			});
			expect(ok).toBe(true);
			expect(calledCmd).toBe("open");
			expect(calledArgs).toEqual(["/tmp/out.html"]);
			expect(unrefCalled).toBe(true);
		});

		it("returns false when runner throws", () => {
			const ok = openInBrowser("/tmp/out.html", "linux", () => {
				throw new Error("spawn failed");
			});
			expect(ok).toBe(false);
		});
	});
});

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, isAbsolute, relative, resolve } from "node:path";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const IMAGE_MIME: Record<string, string> = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif": "image/gif",
	".svg": "image/svg+xml",
	".avif": "image/avif",
};

const EXT_TO_LANG: Record<string, string> = {
	".ts": "ts",
	".tsx": "tsx",
	".js": "js",
	".jsx": "jsx",
	".mjs": "js",
	".cjs": "js",
	".css": "css",
	".scss": "scss",
	".html": "html",
	".json": "json",
	".yml": "yaml",
	".yaml": "yaml",
	".md": "md",
	".py": "python",
	".go": "go",
	".rs": "rust",
	".sh": "sh",
	".sql": "sql",
	".toml": "toml",
};

export interface SnippetResult {
	code: string;
	startLine: number;
	endLine: number;
	lang: string;
}

export interface SpawnRunner {
	(command: string, args: string[]): { unref?: () => void };
}

export function resolveSafePath(rawPath: string, baseDir: string, restrictBaseDir = false): string {
	const root = resolve(baseDir);
	const resolved = isAbsolute(rawPath) ? resolve(rawPath) : resolve(root, rawPath);
	if (restrictBaseDir) {
		const rel = relative(root, resolved);
		if (rel.startsWith("..") || isAbsolute(rel)) {
			throw new Error(`Path escapes base directory: ${rawPath}`);
		}
	}
	return resolved;
}

export function readTextFile(filePath: string): string {
	return readFileSync(filePath, "utf8");
}

export function writeTextFile(filePath: string, content: string): void {
	mkdirSync(dirname(filePath), { recursive: true });
	writeFileSync(filePath, content, "utf8");
}

export function parseLineRange(range: string): { start: number; end: number } | null {
	const trimmed = range.trim();
	const single = /^(\d+)$/.exec(trimmed);
	if (single) {
		const n = Number(single[1]);
		return n >= 1 ? { start: n, end: n } : null;
	}
	const pair = /^(\d+)\s*[-:]\s*(\d+)$/.exec(trimmed);
	if (!pair) return null;
	const start = Number(pair[1]);
	const end = Number(pair[2]);
	if (start < 1 || end < start) return null;
	return { start, end };
}

export function detectLangFromPath(filePath: string): string {
	const ext = extname(filePath).toLowerCase();
	return EXT_TO_LANG[ext] ?? "text";
}

export function readSnippet(
	srcPath: string,
	linesRange: string | undefined,
	baseDir: string,
	restrictBaseDir = false,
): SnippetResult {
	const resolved = resolveSafePath(srcPath, baseDir, restrictBaseDir);
	if (!existsSync(resolved)) {
		throw new Error(`Source file not found: ${srcPath}`);
	}
	const content = readFileSync(resolved, "utf8");
	const allLines = content.replace(/\r\n/g, "\n").split("\n");
	if (allLines.length > 0 && allLines[allLines.length - 1] === "") {
		allLines.pop();
	}

	const lang = detectLangFromPath(resolved);
	if (!linesRange) {
		return {
			code: allLines.join("\n"),
			startLine: 1,
			endLine: Math.max(1, allLines.length),
			lang,
		};
	}

	const parsed = parseLineRange(linesRange);
	if (!parsed) {
		throw new Error(`Invalid lines range "${linesRange}". Use "10-30" or "15".`);
	}
	if (parsed.start > allLines.length) {
		throw new Error(
			`Line range ${linesRange} starts past end of ${srcPath} (${allLines.length} lines).`,
		);
	}
	const clampedEnd = Math.min(parsed.end, allLines.length);
	return {
		code: allLines.slice(parsed.start - 1, clampedEnd).join("\n"),
		startLine: parsed.start,
		endLine: clampedEnd,
		lang,
	};
}

export function getImageMime(filePath: string): string | null {
	const ext = extname(filePath).toLowerCase();
	return IMAGE_MIME[ext] ?? null;
}

export function readImageAsDataUri(
	srcPath: string,
	baseDir: string,
	restrictBaseDir = false,
): string {
	const trimmed = srcPath.trim();
	if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(trimmed)) {
		return trimmed;
	}
	if (/^https?:\/\//i.test(trimmed)) {
		return trimmed;
	}
	const resolved = resolveSafePath(trimmed, baseDir, restrictBaseDir);
	if (!existsSync(resolved)) {
		throw new Error(`Image file not found: ${srcPath}`);
	}
	const mime = getImageMime(resolved);
	if (!mime) {
		throw new Error(
			`Unsupported image format for "${srcPath}". Supported: ${Object.keys(IMAGE_MIME).join(", ")}`,
		);
	}
	const size = statSync(resolved).size;
	if (size > MAX_IMAGE_BYTES) {
		throw new Error(
			`Image "${srcPath}" exceeds ${MAX_IMAGE_BYTES} bytes (${size} bytes). Resize or compress it first.`,
		);
	}
	const buf = readFileSync(resolved);
	return `data:${mime};base64,${buf.toString("base64")}`;
}

export function getBrowserOpenCommand(
	filePath: string,
	platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } {
	if (platform === "darwin") {
		return { command: "open", args: [filePath] };
	}
	if (platform === "win32") {
		return { command: "cmd", args: ["/c", "start", "", filePath] };
	}
	return { command: "xdg-open", args: [filePath] };
}

export function openInBrowser(
	filePath: string,
	platform: NodeJS.Platform = process.platform,
	runner?: SpawnRunner,
): boolean {
	const { command, args } = getBrowserOpenCommand(filePath, platform);
	try {
		const spawnFn: SpawnRunner =
			runner ?? ((cmd, cmdArgs) => spawn(cmd, cmdArgs, { detached: true, stdio: "ignore" }));
		const child = spawnFn(command, args);
		child.unref?.();
		return true;
	} catch {
		return false;
	}
}

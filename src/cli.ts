#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openInBrowser, readTextFile, writeTextFile } from "./io.js";
import { parseInput } from "./parser.js";
import { applyPatch, extractSpecFromHtml, parsePatchInput } from "./patcher.js";
import { renderHtml } from "./template.js";
import type { InputFormat, UiLocale } from "./types.js";
import { formatValidationErrors, validateSpec } from "./validator.js";
import { LICENSE_NAME, REPO_URL, SKILL_NAME, SKILL_VERSION_TAG } from "./version.js";

export interface CliDeps {
	readStdin: () => Promise<string>;
	stdout: (text: string) => void;
	stderr: (text: string) => void;
	cwd: () => string;
	openBrowser: (filePath: string) => boolean;
}

interface ParsedArgs {
	command: string;
	positionals: string[];
	flags: Record<string, string | boolean>;
}

const VALUE_FLAGS = new Set(["in", "out", "format", "base-dir", "id", "lang"]);

export function parseArgv(argv: string[]): ParsedArgs {
	const flags: Record<string, string | boolean> = {};
	const positionals: string[] = [];

	let i = 0;
	while (i < argv.length) {
		const token = argv[i] ?? "";
		if (token === "-v" || token === "--version") {
			flags.version = true;
			i++;
			continue;
		}
		if (token === "-h" || token === "--help") {
			flags.help = true;
			i++;
			continue;
		}
		if (token.startsWith("--")) {
			const eqIdx = token.indexOf("=");
			if (eqIdx > 2) {
				flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
				i++;
				continue;
			}
			const name = token.slice(2);
			if (VALUE_FLAGS.has(name)) {
				const next = argv[i + 1];
				if (next === undefined || next.startsWith("--")) {
					throw new Error(`Flag --${name} requires a value.`);
				}
				flags[name] = next;
				i += 2;
				continue;
			}
			flags[name] = true;
			i++;
			continue;
		}
		positionals.push(token);
		i++;
	}

	let command = positionals[0] ?? "";
	const rest = positionals.slice(1);
	if (flags.version && !command) command = "version";
	else if (flags.help || !command) command = "help";

	return { command, positionals: rest, flags };
}

export function buildStarterTemplate(lang: UiLocale = "en", format: "md" | "json" = "md"): string {
	if (format === "json") {
		const isZh = lang === "zh";
		return `${JSON.stringify(
			{
				meta: {
					id: "sample-review",
					title: isZh ? "Before / After 审查示例" : "Before / After Review Sample",
					subtitle: isZh
						? "选「改」亮起 After 并黯淡 Before · 详情按需展开"
						: "Select Adopt to highlight After and dim Before",
					target: "App v1.0",
					lang,
					principles: [
						{
							num: "01",
							title: isZh ? "单一职责间距" : "4px spacing scale",
							body: isZh
								? "容器留白按 4px 倍数递增，避免内外边距叠加。"
								: "Align container gaps to multiples of 4px with a single spacing owner.",
						},
					],
					groups: [
						{ id: "ui", label: isZh ? "界面与间距" : "UI & Spacing" },
						{ id: "code", label: isZh ? "代码与性能" : "Code & Perf" },
					],
				},
				items: [
					{
						id: "01",
						group: "ui",
						tags: ["4px-scale", "proximity"],
						rec: {
							level: "must",
							short: isZh ? "统一弹层内边距为 4px / 16px" : "Unify modal spacing to 4px / 16px",
							reason: isZh
								? "从原语层修复后全站所有弹层一次性受益。"
								: "Fixing the primitive aligns every modal across the app.",
						},
						title: isZh
							? "弹层标题与底部间距不统一"
							: "Modal header collision and doubled footer gap",
						whyShort: isZh
							? "标题贴边发紧，底部叠出 24px 空洞。"
							: "Header touches body while footer stacks to 24px.",
						whyDetail: isZh
							? "Header 使用 6px 非 4 倍数间距，Content 缺少 flex gap 导致贴边，Footer 额外 mt-8 叠加出 24px。"
							: "Header used 6px gap, Content lacked flex gap, and Footer added mt-8 on top of gap-16.",
						tradeoff: {
							gainShort: isZh ? "所有弹层节奏整齐" : "Consistent 4/16px modal rhythm",
							costShort: isZh ? "清理旧调用处 mt-4" : "Remove legacy caller mt-4",
							gains: [isZh ? "视觉重心一眼聚焦" : "Predictable hierarchy without manual margins"],
							costs: [
								isZh
									? "少量旧页面需删除手动外边距"
									: "Sweep existing callers for manual margin overrides",
							],
						},
						changes: isZh
							? "Header 改为 4px，Content 统一 16px flex gap。"
							: "Use 4px header gap and 16px content gap.",
						location: "src/components/dialog.tsx",
						before: {
							kind: "ui",
							caption: "6px · 0px · 24px",
							body: '<div class="v-card" style="padding:16px"><div class="v-title">Edit workspace</div><div class="v-gap-y bad" style="height:6px"><span>6px</span></div><div class="v-muted">Update display name.</div><div class="v-input">Studio</div><div class="v-gap-y bad" style="height:24px"><span>24px</span></div><div style="display:flex;justify-content:flex-end;gap:8px"><span class="v-btn">Cancel</span><span class="v-btn v-btn--primary">Save</span></div></div>',
						},
						after: {
							kind: "ui",
							caption: "4px · 16px · 16px",
							body: '<div class="v-card" style="padding:16px"><div class="v-title">Edit workspace</div><div class="v-gap-y ok" style="height:4px"><span>4px</span></div><div class="v-muted">Update display name.</div><div class="v-gap-y ok" style="height:16px"><span>16px</span></div><div class="v-input">Studio</div><div class="v-gap-y ok" style="height:16px"><span>16px</span></div><div style="display:flex;justify-content:flex-end;gap:8px"><span class="v-btn">Cancel</span><span class="v-btn v-btn--primary">Save</span></div></div>',
						},
					},
				],
			},
			null,
			2,
		)}\n`;
	}

	if (lang === "zh") {
		return `---
id: sample-review
title: Before / After 审查示例
subtitle: 选「改」亮起 After 并黯淡 Before · 详情按需展开
target: App v1.0
lang: zh
principles:
  - num: "01"
    title: 4px 间距阶梯
    body: 容器留白按 4px 倍数递增，避免内外边距叠加。
groups:
  - id: ui
    label: 界面与间距
  - id: code
    label: 代码与性能
---

## 01 | 弹层标题与底部间距不统一
group: ui
rec: must | 统一弹层内边距为 4px / 16px
why: 标题贴边发紧，底部叠出 24px 空洞。
why-detail: Header 使用 6px 非 4 倍数间距，Content 缺少 flex gap 导致贴边，Footer 额外 mt-8 叠加出 24px。
ai-reason: 从原语层修复后全站所有弹层一次性受益，零破坏性。
gain-short: 所有弹层节奏统一、零手动边距
cost-short: 清理旧调用处 mt-4
gains:
  - 标题↔副标 4px、区段统一 16px，视觉重心立即稳固
  - 单一组件拥有边界，下游无需手写 margin
costs:
  - 少量旧页面需删除手动 mt-4 避免双重留白
changes: Header 改为 4px，Content 统一 16px flex gap，移除 Footer 外加 mt-*。
location: src/components/dialog.tsx
tags: 4px-scale, proximity

:::before ui | 6px · 0px · 24px
<div class="v-card" style="padding:16px">
  <div class="v-title">Edit workspace</div>
  <div class="v-gap-y bad" style="height:6px"><span>6px</span></div>
  <div class="v-muted">Update display name.</div>
  <div class="v-input">Studio</div>
  <div class="v-gap-y bad" style="height:24px"><span>24px</span></div>
  <div style="display:flex;justify-content:flex-end;gap:8px"><span class="v-btn">Cancel</span><span class="v-btn v-btn--primary">Save</span></div>
</div>
:::

:::after ui | 4px · 16px · 16px
<div class="v-card" style="padding:16px">
  <div class="v-title">Edit workspace</div>
  <div class="v-gap-y ok" style="height:4px"><span>4px</span></div>
  <div class="v-muted">Update display name.</div>
  <div class="v-gap-y ok" style="height:16px"><span>16px</span></div>
  <div class="v-input">Studio</div>
  <div class="v-gap-y ok" style="height:16px"><span>16px</span></div>
  <div style="display:flex;justify-content:flex-end;gap:8px"><span class="v-btn">Cancel</span><span class="v-btn v-btn--primary">Save</span></div>
</div>
:::
`;
	}

	return `---
id: sample-review
title: Before / After Review Sample
subtitle: Select Adopt to highlight After and dim Before · Expand details on demand
target: App v1.0
lang: en
principles:
  - num: "01"
    title: 4px spacing scale
    body: Align container gaps to multiples of 4px with a single spacing owner.
groups:
  - id: ui
    label: UI & Spacing
  - id: code
    label: Code & Perf
---

## 01 | Modal header collision and doubled footer gap
group: ui
rec: must | Unify modal spacing to 4px / 16px
why: Header collides with body while footer stacks up to 24px.
why-detail: DialogHeader used 6px gap, DialogContent lacked flex gap, and Footer added mt-8 on top of gap-16.
ai-reason: Fixing spacing at the primitive level cleans up every modal across the app in one edit.
gain-short: Consistent 4/16px modal rhythm
cost-short: Sweep legacy caller mt-4
gains:
  - Predictable vertical hierarchy with zero manual margins
  - Single spacing owner eliminates padding stacking
costs:
  - Remove manual mt-4 overrides on existing callers
changes: Set header gap to 4px and content gap to 16px; remove footer margin-top.
location: src/components/dialog.tsx
tags: 4px-scale, proximity

:::before ui | 6px · 0px · 24px
<div class="v-card" style="padding:16px">
  <div class="v-title">Edit workspace</div>
  <div class="v-gap-y bad" style="height:6px"><span>6px</span></div>
  <div class="v-muted">Update display name.</div>
  <div class="v-input">Studio</div>
  <div class="v-gap-y bad" style="height:24px"><span>24px</span></div>
  <div style="display:flex;justify-content:flex-end;gap:8px"><span class="v-btn">Cancel</span><span class="v-btn v-btn--primary">Save</span></div>
</div>
:::

:::after ui | 4px · 16px · 16px
<div class="v-card" style="padding:16px">
  <div class="v-title">Edit workspace</div>
  <div class="v-gap-y ok" style="height:4px"><span>4px</span></div>
  <div class="v-muted">Update display name.</div>
  <div class="v-gap-y ok" style="height:16px"><span>16px</span></div>
  <div class="v-input">Studio</div>
  <div class="v-gap-y ok" style="height:16px"><span>16px</span></div>
  <div style="display:flex;justify-content:flex-end;gap:8px"><span class="v-btn">Cancel</span><span class="v-btn v-btn--primary">Save</span></div>
</div>
:::
`;
}

export function getHelpText(): string {
	return `${SKILL_NAME} ${SKILL_VERSION_TAG} (${LICENSE_NAME})
${REPO_URL}

Usage:
  ba build [--in <file>] [--out <html-file>] [--format auto|md|json] [--base-dir <dir>] [--open|--no-open] [--json]
  ba validate [--in <file>] [--format auto|md|json] [--base-dir <dir>] [--json]
  ba patch <html-file> [--in <patch-file>] [--id <item-id>] [--delete] [--out <html-file>] [--base-dir <dir>] [--open|--no-open] [--json]
  ba init [--out <file>] [--lang en|zh] [--format md|json]
  ba version
  ba help

Notes:
  - When --in is omitted for build/validate/patch, input is read from stdin (heredoc-friendly).
  - Supports ui, html, svg, code, diff, metrics, copy, and image stages.
  - Built HTML embeds canonical JSON so "ba patch" updates individual items losslessly.
`;
}

async function readInputSource(
	inFlag: string | boolean | undefined,
	deps: CliDeps,
): Promise<string> {
	if (typeof inFlag === "string" && inFlag.trim()) {
		const target = resolve(deps.cwd(), inFlag);
		return readTextFile(target);
	}
	return deps.readStdin();
}

export async function runCli(argv: string[], deps: CliDeps): Promise<number> {
	let parsed: ParsedArgs;
	try {
		parsed = parseArgv(argv);
	} catch (err) {
		deps.stderr(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
		return 1;
	}

	const { command, positionals, flags } = parsed;
	const jsonMode = flags.json === true;

	if (command === "help") {
		deps.stdout(getHelpText());
		return 0;
	}

	if (command === "version") {
		if (jsonMode) {
			deps.stdout(
				`${JSON.stringify({ name: SKILL_NAME, version: SKILL_VERSION_TAG, repo: REPO_URL, license: LICENSE_NAME })}\n`,
			);
		} else {
			deps.stdout(`${SKILL_NAME} ${SKILL_VERSION_TAG} (${LICENSE_NAME}) — ${REPO_URL}\n`);
		}
		return 0;
	}

	if (command === "init") {
		const lang = flags.lang === "zh" ? "zh" : "en";
		const fmt = flags.format === "json" ? "json" : "md";
		const content = buildStarterTemplate(lang, fmt);
		if (typeof flags.out === "string" && flags.out.trim()) {
			const outPath = resolve(deps.cwd(), flags.out);
			writeTextFile(outPath, content);
			deps.stdout(`Wrote starter template to ${outPath}\n`);
		} else {
			deps.stdout(content);
		}
		return 0;
	}

	if (command === "validate" || command === "build") {
		const format =
			flags.format === "md" || flags.format === "json" ? (flags.format as InputFormat) : "auto";
		const baseDir =
			typeof flags["base-dir"] === "string" ? resolve(deps.cwd(), flags["base-dir"]) : deps.cwd();
		const restrictBaseDir = flags["restrict-base-dir"] === true;

		let raw: string;
		try {
			raw = await readInputSource(flags.in, deps);
		} catch (err) {
			deps.stderr(`Error reading input: ${err instanceof Error ? err.message : String(err)}\n`);
			return 1;
		}

		let spec;
		try {
			spec = parseInput(raw, format);
		} catch (err) {
			deps.stderr(`Parse error: ${err instanceof Error ? err.message : String(err)}\n`);
			return 1;
		}

		const issues = validateSpec(spec, {
			baseDir,
			restrictBaseDir,
			checkAssets: true,
		});

		if (issues.length > 0) {
			if (jsonMode) {
				deps.stdout(`${JSON.stringify({ ok: false, issues }, null, 2)}\n`);
			} else {
				deps.stderr(`${formatValidationErrors(issues)}\n`);
			}
			return 1;
		}

		if (command === "validate") {
			if (jsonMode) {
				deps.stdout(
					`${JSON.stringify({ ok: true, id: spec.meta.id, items: spec.items.length })}\n`,
				);
			} else {
				deps.stdout(`Valid: "${spec.meta.title}" (${spec.items.length} items)\n`);
			}
			return 0;
		}

		const outPath =
			typeof flags.out === "string" && flags.out.trim()
				? resolve(deps.cwd(), flags.out)
				: join(tmpdir(), `${spec.meta.id}.html`);

		let html: string;
		try {
			html = renderHtml(spec, { baseDir, restrictBaseDir });
		} catch (err) {
			deps.stderr(`Render error: ${err instanceof Error ? err.message : String(err)}\n`);
			return 1;
		}

		writeTextFile(outPath, html);
		const shouldOpen = flags.open === true && flags["no-open"] !== true;
		const opened = shouldOpen ? deps.openBrowser(outPath) : false;

		if (jsonMode) {
			deps.stdout(
				`${JSON.stringify({ ok: true, out: outPath, id: spec.meta.id, items: spec.items.length, opened })}\n`,
			);
		} else {
			deps.stdout(`Built ${outPath} (${spec.items.length} items)\n`);
		}
		return 0;
	}

	if (command === "patch") {
		const targetArg = positionals[0];
		if (!targetArg) {
			deps.stderr(
				"Error: patch requires an existing HTML file path.\nUsage: ba patch <html-file> [--in <patch-file>] [--id <id>] [--delete]\n",
			);
			return 1;
		}
		const targetPath = resolve(deps.cwd(), targetArg);
		const outPath =
			typeof flags.out === "string" && flags.out.trim()
				? resolve(deps.cwd(), flags.out)
				: targetPath;
		const baseDir =
			typeof flags["base-dir"] === "string" ? resolve(deps.cwd(), flags["base-dir"]) : deps.cwd();
		const restrictBaseDir = flags["restrict-base-dir"] === true;

		let existingHtml: string;
		let baseSpec;
		try {
			existingHtml = readTextFile(targetPath);
			baseSpec = extractSpecFromHtml(existingHtml);
		} catch (err) {
			deps.stderr(`Error loading HTML: ${err instanceof Error ? err.message : String(err)}\n`);
			return 1;
		}

		let nextSpec;
		try {
			if (flags.delete === true) {
				if (typeof flags.id !== "string" || !flags.id.trim()) {
					throw new Error("--delete requires --id <item-id>.");
				}
				nextSpec = applyPatch(baseSpec, { deleteIds: [flags.id.trim()] });
			} else {
				const rawPatch = await readInputSource(flags.in, deps);
				const overrideId = typeof flags.id === "string" ? flags.id.trim() : undefined;
				const patch = parsePatchInput(rawPatch, overrideId);
				nextSpec = applyPatch(baseSpec, patch);
			}
		} catch (err) {
			deps.stderr(`Patch error: ${err instanceof Error ? err.message : String(err)}\n`);
			return 1;
		}

		const issues = validateSpec(nextSpec, {
			baseDir,
			restrictBaseDir,
			checkAssets: true,
		});
		if (issues.length > 0) {
			if (jsonMode) {
				deps.stdout(`${JSON.stringify({ ok: false, issues }, null, 2)}\n`);
			} else {
				deps.stderr(`${formatValidationErrors(issues)}\n`);
			}
			return 1;
		}

		const nextHtml = renderHtml(nextSpec, { baseDir, restrictBaseDir });
		writeTextFile(outPath, nextHtml);
		const shouldOpen = flags.open === true && flags["no-open"] !== true;
		const opened = shouldOpen ? deps.openBrowser(outPath) : false;

		if (jsonMode) {
			deps.stdout(
				`${JSON.stringify({ ok: true, out: outPath, id: nextSpec.meta.id, items: nextSpec.items.length, opened })}\n`,
			);
		} else {
			deps.stdout(`Patched ${outPath} (${nextSpec.items.length} items)\n`);
		}
		return 0;
	}

	deps.stderr(`Unknown command "${command}". Run "ba help" for usage.\n`);
	return 1;
}

export async function readStreamChunks(stream: AsyncIterable<string | Buffer>): Promise<string> {
	const chunks: Buffer[] = [];
	for await (const chunk of stream) {
		chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
	}
	return Buffer.concat(chunks).toString("utf8");
}

export async function readProcessStdin(): Promise<string> {
	if (process.stdin.isTTY) {
		return "";
	}
	return readStreamChunks(process.stdin);
}

export function createDefaultDeps(): CliDeps {
	return {
		readStdin: readProcessStdin,
		stdout: (text) => {
			process.stdout.write(text);
		},
		stderr: (text) => {
			process.stderr.write(text);
		},
		cwd: () => process.cwd(),
		openBrowser: (filePath) => openInBrowser(filePath),
	};
}

export function isDirectEntry(
	entryArg: string | undefined = process.argv[1],
	moduleUrl: string = import.meta.url,
): boolean {
	if (!entryArg) return false;
	try {
		const selfPath = realpathSync(fileURLToPath(moduleUrl));
		const argPath = realpathSync(resolve(entryArg));
		return selfPath === argPath;
	} catch {
		return resolve(fileURLToPath(moduleUrl)) === resolve(entryArg);
	}
}

if (isDirectEntry()) {
	const code = await runCli(process.argv.slice(2), createDefaultDeps());
	process.exitCode = code;
}

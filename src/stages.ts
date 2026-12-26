import { readImageAsDataUri, readSnippet } from "./io.js";
import type { ResolvedStage, StageSpec } from "./types.js";

const GUIDE_CLASS_RE =
	/\b(v-gap-y|v-pad-tag|v-guide-pin|v-debug-ring|v-clip-line)\b|data-ba-guide\b/i;

export interface StageRenderOptions {
	baseDir?: string;
	restrictBaseDir?: boolean;
}

export function escapeHtml(input: string): string {
	return input
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

export function escapeJsonForHtml(json: string): string {
	return json
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
}

function renderCodeOrDiff(stage: StageSpec, opts: StageRenderOptions): ResolvedStage {
	const baseDir = opts.baseDir ?? process.cwd();
	let source = stage.body;
	let startLine = 1;
	let lang = stage.lang ?? "";
	let fileBadge = "";

	if (stage.src && stage.src.trim()) {
		const snippet = readSnippet(
			stage.src.trim(),
			stage.lines,
			baseDir,
			opts.restrictBaseDir ?? false,
		);
		source = snippet.code;
		startLine = snippet.startLine;
		if (!lang) lang = snippet.lang;
		fileBadge = stage.lines ? `${stage.src.trim()}:${stage.lines}` : stage.src.trim();
	}

	const rawLines = source.replace(/\r\n/g, "\n").split("\n");
	const isDiff = stage.kind === "diff";

	const rows = rawLines
		.map((line, idx) => {
			let cls = "v-code-row";
			if (isDiff) {
				if (line.startsWith("+") && !line.startsWith("+++")) cls += " is-add";
				else if (line.startsWith("-") && !line.startsWith("---")) cls += " is-del";
				else if (line.startsWith("@@")) cls += " is-hunk";
			}
			const ln = startLine + idx;
			return `<div class="${cls}"><span class="v-code-ln">${ln}</span><span class="v-code-txt">${escapeHtml(line || " ")}</span></div>`;
		})
		.join("");

	const headerBits: string[] = [];
	if (fileBadge) {
		headerBits.push(`<span class="v-code-file">${escapeHtml(fileBadge)}</span>`);
	}
	if (lang) {
		headerBits.push(`<span class="v-code-lang">${escapeHtml(lang)}</span>`);
	}
	const headHtml =
		headerBits.length > 0 ? `<div class="v-code-head">${headerBits.join("")}</div>` : "";

	return {
		kind: stage.kind,
		caption: stage.caption,
		html: `<div class="v-code-box">${headHtml}<div class="v-code-body" tabindex="0">${rows}</div></div>`,
		hasGuides: false,
	};
}

function renderMetrics(stage: StageSpec): ResolvedStage {
	const lines = stage.body
		.replace(/\r\n/g, "\n")
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);

	const rows = lines
		.map((line) => {
			const parts = line.split("|").map((p) => p.trim());
			const label = parts[0] ?? "";
			const value = parts[1] ?? "";
			const delta = parts[2] ?? "";
			const rawTone = (parts[3] ?? "").toLowerCase();
			const tone =
				rawTone === "ok" || rawTone === "bad" || rawTone === "warn" || rawTone === "info"
					? rawTone
					: "neutral";
			const deltaHtml = delta
				? `<span class="v-metric-delta is-${tone}">${escapeHtml(delta)}</span>`
				: "";
			return `<div class="v-metric-row"><span class="v-metric-label">${escapeHtml(label)}</span><span class="v-metric-val-wrap"><strong class="v-metric-val is-${tone}">${escapeHtml(value)}</strong>${deltaHtml}</span></div>`;
		})
		.join("");

	return {
		kind: stage.kind,
		caption: stage.caption,
		html: `<div class="v-metrics">${rows}</div>`,
		hasGuides: false,
	};
}

function renderCopy(stage: StageSpec): ResolvedStage {
	const escaped = escapeHtml(stage.body.replace(/\r\n/g, "\n"));
	const withHighlights = escaped
		.replace(/==([^=\n]+)==/g, '<mark class="v-copy-add">$1</mark>')
		.replace(/~~([^~\n]+)~~/g, '<del class="v-copy-del">$1</del>');

	const paragraphs = withHighlights
		.split(/\n{2,}/)
		.map((p) => `<p>${p.replace(/\n/g, "<br />")}</p>`)
		.join("");

	return {
		kind: stage.kind,
		caption: stage.caption,
		html: `<div class="v-copy-card">${paragraphs}</div>`,
		hasGuides: false,
	};
}

function renderImage(stage: StageSpec, opts: StageRenderOptions): ResolvedStage {
	const baseDir = opts.baseDir ?? process.cwd();
	const sourceRef = (stage.src || stage.body).trim();
	const uri = readImageAsDataUri(sourceRef, baseDir, opts.restrictBaseDir ?? false);
	const alt = escapeHtml(stage.alt || stage.caption || "Comparison screenshot");
	return {
		kind: stage.kind,
		caption: stage.caption,
		html: `<figure class="v-img-frame"><img src="${escapeHtml(uri)}" alt="${alt}" loading="lazy" /></figure>`,
		hasGuides: false,
	};
}

function renderSvg(stage: StageSpec): ResolvedStage {
	const hasGuides = GUIDE_CLASS_RE.test(stage.body);
	return {
		kind: stage.kind,
		caption: stage.caption,
		html: `<div class="v-svg-frame">${stage.body}</div>`,
		hasGuides,
	};
}

function renderMarkup(stage: StageSpec): ResolvedStage {
	const hasGuides = GUIDE_CLASS_RE.test(stage.body);
	return {
		kind: stage.kind,
		caption: stage.caption,
		html: stage.body,
		hasGuides,
	};
}

export function renderStage(stage: StageSpec, opts: StageRenderOptions = {}): ResolvedStage {
	switch (stage.kind) {
		case "code":
		case "diff":
			return renderCodeOrDiff(stage, opts);
		case "metrics":
			return renderMetrics(stage);
		case "copy":
			return renderCopy(stage);
		case "image":
			return renderImage(stage, opts);
		case "svg":
			return renderSvg(stage);
		case "ui":
		case "html":
			return renderMarkup(stage);
	}
}

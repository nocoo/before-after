import type {
	Group,
	InputFormat,
	Principle,
	RecLevel,
	ReviewItem,
	ReviewMeta,
	ReviewSpec,
	StageKind,
	StageSpec,
	UiLocale,
} from "./types.js";

const VALID_STAGE_KINDS = new Set<string>([
	"ui",
	"html",
	"svg",
	"code",
	"diff",
	"metrics",
	"copy",
	"image",
]);

function stripQuotes(value: string): string {
	const trimmed = value.trim();
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"')) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'"))
	) {
		return trimmed.slice(1, -1);
	}
	return trimmed;
}

export function slugify(input: string): string {
	const ascii = input
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return ascii || "before-after-review";
}

function parseYamlListOfObjects(
	lines: string[],
	startIndex: number,
): {
	items: Array<Record<string, string>>;
	nextIndex: number;
} {
	const items: Array<Record<string, string>> = [];
	let current: Record<string, string> | null = null;
	let i = startIndex;

	while (i < lines.length) {
		const line = lines[i] ?? "";
		if (!line.trim()) {
			i++;
			continue;
		}
		if (!/^\s+/.test(line)) {
			break;
		}
		const listMatch = /^\s+-\s*(.*)$/.exec(line);
		if (listMatch) {
			current = {};
			items.push(current);
			const rest = (listMatch[1] ?? "").trim();
			if (rest) {
				const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(rest);
				if (kv && kv[1]) {
					current[kv[1]] = stripQuotes(kv[2] ?? "");
				}
			}
			i++;
			continue;
		}
		const kvMatch = /^\s+([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line);
		if (kvMatch && kvMatch[1] && current) {
			current[kvMatch[1]] = stripQuotes(kvMatch[2] ?? "");
			i++;
			continue;
		}
		i++;
	}

	return { items, nextIndex: i };
}

function parseFrontmatter(block: string): Partial<ReviewMeta> {
	const lines = block.replace(/\r\n/g, "\n").split("\n");
	const meta: Partial<ReviewMeta> = {
		principles: [],
		groups: [],
	};

	let i = 0;
	while (i < lines.length) {
		const line = lines[i] ?? "";
		if (!line.trim() || line.trim().startsWith("#")) {
			i++;
			continue;
		}
		const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line);
		if (!kv || !kv[1]) {
			i++;
			continue;
		}
		const key = kv[1].toLowerCase();
		const value = (kv[2] ?? "").trim();

		if (key === "principles") {
			const parsed = parseYamlListOfObjects(lines, i + 1);
			meta.principles = parsed.items.map((obj, idx): Principle => ({
				num: obj.num ?? String(idx + 1).padStart(2, "0"),
				title: obj.title ?? "",
				body: obj.body ?? "",
			}));
			i = parsed.nextIndex;
			continue;
		}

		if (key === "groups") {
			const parsed = parseYamlListOfObjects(lines, i + 1);
			meta.groups = parsed.items.map((obj): Group => ({
				id: obj.id ?? "",
				label: obj.label ?? obj.id ?? "",
			}));
			i = parsed.nextIndex;
			continue;
		}

		const clean = stripQuotes(value);
		if (key === "id") meta.id = clean;
		else if (key === "title") meta.title = clean;
		else if (key === "subtitle") meta.subtitle = clean;
		else if (key === "target" || key === "targetversion" || key === "target-version") {
			meta.target = clean;
		} else if (key === "lang" || key === "locale") {
			meta.lang = clean as UiLocale;
		} else if (key === "tool") meta.tool = clean;
		else if (key === "version") meta.version = clean;
		else if (key === "repo" || key === "repourl" || key === "repo-url") meta.repoUrl = clean;
		else if (key === "license") meta.license = clean;

		i++;
	}

	return meta;
}

function parseStageHeader(rawHeader: string): {
	kind: StageKind;
	caption: string;
	lang?: string;
	src?: string;
	lines?: string;
	alt?: string;
} {
	const pipeIdx = rawHeader.indexOf("|");
	const left = (pipeIdx >= 0 ? rawHeader.slice(0, pipeIdx) : rawHeader).trim();
	const caption = (pipeIdx >= 0 ? rawHeader.slice(pipeIdx + 1) : "").trim();

	const tokens = left.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
	const kindToken = (tokens[0] ?? "ui").toLowerCase();
	const kind = (VALID_STAGE_KINDS.has(kindToken) ? kindToken : kindToken) as StageKind;

	const attrs: Record<string, string> = {};
	for (let i = 1; i < tokens.length; i++) {
		const token = tokens[i] ?? "";
		const eq = token.indexOf("=");
		if (eq > 0) {
			const k = token.slice(0, eq).toLowerCase();
			const v = stripQuotes(token.slice(eq + 1));
			attrs[k] = v;
		}
	}

	return {
		kind,
		caption,
		lang: attrs.lang,
		src: attrs.src,
		lines: attrs.lines,
		alt: attrs.alt,
	};
}

function parseItemBlock(headerText: string, bodyLines: string[]): ReviewItem {
	const pipeIdx = headerText.indexOf("|");
	const id = (pipeIdx >= 0 ? headerText.slice(0, pipeIdx) : headerText).trim().replace(/^#/, "");
	const title = (pipeIdx >= 0 ? headerText.slice(pipeIdx + 1) : "").trim();

	const fields: Record<string, string> = {};
	const lists: Record<string, string[]> = {};
	let before: StageSpec | null = null;
	let after: StageSpec | null = null;

	let i = 0;
	while (i < bodyLines.length) {
		const line = bodyLines[i] ?? "";
		const stageOpen = /^:::(before|after)\s*(.*)$/i.exec(line.trim());
		if (stageOpen && stageOpen[1]) {
			const side = stageOpen[1].toLowerCase();
			const header = parseStageHeader(stageOpen[2] ?? "");
			const stageLines: string[] = [];
			i++;
			while (i < bodyLines.length) {
				const candidate = bodyLines[i] ?? "";
				if (candidate.trim() === ":::") {
					i++;
					break;
				}
				stageLines.push(candidate);
				i++;
			}
			const stage: StageSpec = {
				kind: header.kind,
				caption: header.caption,
				body: stageLines.join("\n").trim(),
				...(header.lang ? { lang: header.lang } : {}),
				...(header.src ? { src: header.src } : {}),
				...(header.lines ? { lines: header.lines } : {}),
				...(header.alt ? { alt: header.alt } : {}),
			};
			if (side === "before") before = stage;
			else after = stage;
			continue;
		}

		const kv = /^([a-zA-Z][a-zA-Z0-9_-]*)\s*:\s*(.*)$/.exec(line);
		if (kv && kv[1]) {
			const key = kv[1].toLowerCase();
			const val = (kv[2] ?? "").trim();
			if ((key === "gains" || key === "costs" || key === "tags") && !val) {
				const collected: string[] = [];
				i++;
				while (i < bodyLines.length) {
					const sub = bodyLines[i] ?? "";
					const bullet = /^\s*-\s+(.*)$/.exec(sub);
					if (bullet && bullet[1]) {
						collected.push(bullet[1].trim());
						i++;
					} else if (!sub.trim()) {
						i++;
					} else {
						break;
					}
				}
				lists[key] = collected;
				continue;
			}
			fields[key] = stripQuotes(val);
			i++;
			continue;
		}

		i++;
	}

	let recLevel = (fields["rec-level"] ?? "should") as RecLevel;
	let recShort = fields["rec-short"] ?? "";
	if (fields.rec) {
		const rPipe = fields.rec.indexOf("|");
		if (rPipe >= 0) {
			recLevel = fields.rec.slice(0, rPipe).trim().toLowerCase() as RecLevel;
			recShort = fields.rec.slice(rPipe + 1).trim();
		} else {
			recLevel = fields.rec.trim().toLowerCase() as RecLevel;
		}
	}

	const whyShort = fields.why ?? fields["why-short"] ?? "";
	const whyDetail = fields["why-detail"] ?? whyShort;
	const aiReason = fields["ai-reason"] ?? fields["rec-reason"] ?? recShort;

	const gainShort = fields["gain-short"] ?? lists.gains?.[0] ?? "";
	const costShort = fields["cost-short"] ?? lists.costs?.[0] ?? "";
	const gains = lists.gains && lists.gains.length > 0 ? lists.gains : gainShort ? [gainShort] : [];
	const costs = lists.costs && lists.costs.length > 0 ? lists.costs : costShort ? [costShort] : [];

	const tags =
		lists.tags && lists.tags.length > 0
			? lists.tags
			: fields.tags
				? fields.tags
						.split(",")
						.map((t) => t.trim())
						.filter(Boolean)
				: [];

	const emptyStage = (): StageSpec => ({ kind: "ui", caption: "", body: "" });

	return {
		id,
		group: fields.group ?? "general",
		tags,
		rec: {
			level: recLevel,
			...(fields["rec-label"] ? { label: fields["rec-label"] } : {}),
			short: recShort,
			reason: aiReason,
		},
		title,
		whyShort,
		whyDetail,
		tradeoff: {
			gainShort,
			costShort,
			gains,
			costs,
		},
		changes: fields.changes ?? "",
		location: fields.location ?? "",
		before: before ?? emptyStage(),
		after: after ?? emptyStage(),
	};
}

export function parseMarkdownItems(content: string): ReviewItem[] {
	const lines = content.replace(/\r\n/g, "\n").split("\n");
	const items: ReviewItem[] = [];
	let currentHeader: string | null = null;
	let currentLines: string[] = [];
	let insideStage = false;

	for (const line of lines) {
		const trimmed = line.trim();
		if (/^:::(before|after)\b/i.test(trimmed)) {
			insideStage = true;
		} else if (insideStage && trimmed === ":::") {
			insideStage = false;
		}

		if (!insideStage && /^##\s+/.test(line)) {
			if (currentHeader !== null) {
				items.push(parseItemBlock(currentHeader, currentLines));
			}
			currentHeader = line.replace(/^##\s+/, "").trim();
			currentLines = [];
			continue;
		}

		if (currentHeader !== null) {
			currentLines.push(line);
		}
	}

	if (currentHeader !== null) {
		items.push(parseItemBlock(currentHeader, currentLines));
	}

	return items;
}

function finalizeGroups(groups: Group[], items: ReviewItem[]): Group[] {
	if (groups.length > 0) return groups;
	const seen = new Set<string>();
	const synthesized: Group[] = [];
	for (const item of items) {
		if (item.group && !seen.has(item.group)) {
			seen.add(item.group);
			const label = item.group.charAt(0).toUpperCase() + item.group.slice(1);
			synthesized.push({ id: item.group, label });
		}
	}
	return synthesized;
}

export function parseMarkdownSpec(raw: string): ReviewSpec {
	const normalized = raw.replace(/\r\n/g, "\n").trimStart();
	let frontmatter: Partial<ReviewMeta> = {};
	let body = normalized;

	if (normalized.startsWith("---\n")) {
		const endIdx = normalized.indexOf("\n---", 4);
		if (endIdx !== -1) {
			frontmatter = parseFrontmatter(normalized.slice(4, endIdx));
			body = normalized.slice(endIdx + 4);
		}
	}

	const items = parseMarkdownItems(body);
	const title = frontmatter.title ?? "";
	const meta: ReviewMeta = {
		id: frontmatter.id || slugify(title),
		title,
		subtitle: frontmatter.subtitle ?? "",
		...(frontmatter.target ? { target: frontmatter.target } : {}),
		...(frontmatter.lang ? { lang: frontmatter.lang } : {}),
		...(frontmatter.tool ? { tool: frontmatter.tool } : {}),
		...(frontmatter.version ? { version: frontmatter.version } : {}),
		...(frontmatter.repoUrl ? { repoUrl: frontmatter.repoUrl } : {}),
		...(frontmatter.license ? { license: frontmatter.license } : {}),
		principles: frontmatter.principles ?? [],
		groups: finalizeGroups(frontmatter.groups ?? [], items),
	};

	return { meta, items };
}

function normalizeJsonItem(raw: Record<string, unknown>): ReviewItem {
	const recObj = (raw.rec ?? {}) as Record<string, unknown>;
	const tradeoffObj = (raw.tradeoff ?? {}) as Record<string, unknown>;
	const beforeObj = (raw.before ?? {}) as Record<string, unknown>;
	const afterObj = (raw.after ?? {}) as Record<string, unknown>;

	const whyShort = String(raw.whyShort ?? raw.why ?? "");
	const whyDetail = String(raw.whyDetail ?? whyShort);
	const recShort = String(recObj.short ?? "");
	const recReason = String(recObj.reason ?? recShort);

	const gains = Array.isArray(tradeoffObj.gains) ? tradeoffObj.gains.map(String) : [];
	const costs = Array.isArray(tradeoffObj.costs) ? tradeoffObj.costs.map(String) : [];
	const gainShort = String(tradeoffObj.gainShort ?? gains[0] ?? "");
	const costShort = String(tradeoffObj.costShort ?? costs[0] ?? "");

	const normStage = (s: Record<string, unknown>): StageSpec => ({
		kind: String(s.kind ?? "ui").toLowerCase() as StageKind,
		caption: String(s.caption ?? ""),
		body: String(s.body ?? ""),
		...(s.lang ? { lang: String(s.lang) } : {}),
		...(s.src ? { src: String(s.src) } : {}),
		...(s.lines ? { lines: String(s.lines) } : {}),
		...(s.alt ? { alt: String(s.alt) } : {}),
	});

	return {
		id: String(raw.id ?? ""),
		group: String(raw.group ?? "general"),
		tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
		rec: {
			level: String(recObj.level ?? "should").toLowerCase() as RecLevel,
			...(recObj.label ? { label: String(recObj.label) } : {}),
			short: recShort,
			reason: recReason,
		},
		title: String(raw.title ?? ""),
		whyShort,
		whyDetail,
		tradeoff: {
			gainShort,
			costShort,
			gains: gains.length > 0 ? gains : gainShort ? [gainShort] : [],
			costs: costs.length > 0 ? costs : costShort ? [costShort] : [],
		},
		changes: String(raw.changes ?? ""),
		location: String(raw.location ?? ""),
		before: normStage(beforeObj),
		after: normStage(afterObj),
	};
}

export function parseJsonSpec(raw: string): ReviewSpec {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		throw new Error(`Invalid JSON input: ${msg}`, { cause: err });
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new Error("JSON input must be an object with { meta, items }.");
	}
	const root = parsed as Record<string, unknown>;
	const rawMeta = (root.meta ?? {}) as Record<string, unknown>;
	const rawItems = Array.isArray(root.items) ? root.items : [];
	const items = rawItems
		.filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
		.map(normalizeJsonItem);

	const title = String(rawMeta.title ?? "");
	const principles: Principle[] = Array.isArray(rawMeta.principles)
		? rawMeta.principles
				.filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
				.map((p, idx) => ({
					num: String(p.num ?? String(idx + 1).padStart(2, "0")),
					title: String(p.title ?? ""),
					body: String(p.body ?? ""),
				}))
		: [];
	const rawGroups: Group[] = Array.isArray(rawMeta.groups)
		? rawMeta.groups
				.filter((g): g is Record<string, unknown> => !!g && typeof g === "object")
				.map((g) => ({
					id: String(g.id ?? ""),
					label: String(g.label ?? g.id ?? ""),
				}))
		: [];

	const meta: ReviewMeta = {
		id: rawMeta.id ? String(rawMeta.id) : slugify(title),
		title,
		subtitle: String(rawMeta.subtitle ?? ""),
		...(rawMeta.target || rawMeta.targetVersion
			? { target: String(rawMeta.target ?? rawMeta.targetVersion) }
			: {}),
		...(rawMeta.lang ? { lang: String(rawMeta.lang) as UiLocale } : {}),
		...(rawMeta.tool ? { tool: String(rawMeta.tool) } : {}),
		...(rawMeta.version ? { version: String(rawMeta.version) } : {}),
		...(rawMeta.repoUrl ? { repoUrl: String(rawMeta.repoUrl) } : {}),
		...(rawMeta.license ? { license: String(rawMeta.license) } : {}),
		principles,
		groups: finalizeGroups(rawGroups, items),
	};

	return { meta, items };
}

export function parseInput(raw: string, format: InputFormat = "auto"): ReviewSpec {
	const trimmed = raw.trim();
	if (!trimmed) {
		throw new Error("Input is empty. Provide Markdown or JSON specification.");
	}
	if (format === "json" || (format === "auto" && trimmed.startsWith("{"))) {
		return parseJsonSpec(trimmed);
	}
	return parseMarkdownSpec(raw);
}

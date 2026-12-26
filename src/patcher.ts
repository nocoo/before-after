import { parseInput, parseMarkdownItems } from "./parser.js";
import type { PatchPayload, ReviewItem, ReviewSpec } from "./types.js";

const SPEC_SCRIPT_RE = /<script\s+id="ba-spec"\s+type="application\/json">([\s\S]*?)<\/script>/i;

export function extractSpecFromHtml(html: string): ReviewSpec {
	const match = SPEC_SCRIPT_RE.exec(html);
	if (!match || !match[1]) {
		throw new Error(
			'Could not find embedded <script id="ba-spec" type="application/json"> in HTML file.',
		);
	}
	const raw = match[1].trim();
	try {
		const parsed = JSON.parse(raw) as ReviewSpec;
		if (!parsed || typeof parsed !== "object" || !parsed.meta || !Array.isArray(parsed.items)) {
			throw new Error("Embedded spec is missing meta or items.");
		}
		return parsed;
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		throw new Error(`Failed to parse embedded spec JSON: ${msg}`, { cause: err });
	}
}

export function parsePatchInput(raw: string, overrideId?: string): PatchPayload {
	const trimmed = raw.trim();
	if (!trimmed) {
		throw new Error("Patch input is empty.");
	}

	if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
		let obj: unknown;
		try {
			obj = JSON.parse(trimmed);
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			throw new Error(`Invalid JSON patch: ${msg}`, { cause: err });
		}
		if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
			throw new Error("JSON patch must be an object.");
		}
		const rec = obj as Record<string, unknown>;
		if (rec.items || rec.meta || rec.deleteIds) {
			const payload: PatchPayload = {};
			if (rec.meta && typeof rec.meta === "object") {
				payload.meta = rec.meta as PatchPayload["meta"];
			}
			if (Array.isArray(rec.items)) {
				const parsed = parseInput(
					JSON.stringify({ meta: { title: "patch" }, items: rec.items }),
					"json",
				);
				payload.items = parsed.items;
			}
			if (Array.isArray(rec.deleteIds)) {
				payload.deleteIds = rec.deleteIds.map(String);
			}
			return payload;
		}
		// Single item JSON object
		const single = parseInput(JSON.stringify({ meta: { title: "patch" }, items: [rec] }), "json")
			.items[0];
		if (!single) {
			throw new Error("JSON patch did not contain a valid item.");
		}
		if (overrideId) single.id = overrideId;
		return { items: [single] };
	}

	// Markdown patch: either full spec with frontmatter or item-only snippet
	if (trimmed.startsWith("---\n")) {
		const full = parseInput(raw, "md");
		const metaPatch: PatchPayload["meta"] = {};
		if (full.meta.title) metaPatch.title = full.meta.title;
		if (full.meta.subtitle) metaPatch.subtitle = full.meta.subtitle;
		if (full.meta.target) metaPatch.target = full.meta.target;
		if (full.meta.lang) metaPatch.lang = full.meta.lang;
		if (full.meta.principles.length > 0) metaPatch.principles = full.meta.principles;
		if (full.meta.groups.length > 0) metaPatch.groups = full.meta.groups;
		return {
			...(Object.keys(metaPatch).length > 0 ? { meta: metaPatch } : {}),
			...(full.items.length > 0 ? { items: full.items } : {}),
		};
	}

	const items = parseMarkdownItems(raw);
	if (items.length === 0) {
		throw new Error('Markdown patch must contain at least one "## <id> | <Title>" section.');
	}
	if (overrideId && items.length === 1 && items[0]) {
		items[0].id = overrideId;
	}
	return { items };
}

export function applyPatch(base: ReviewSpec, patch: PatchPayload): ReviewSpec {
	const nextMeta = {
		...base.meta,
		...(patch.meta ?? {}),
		principles: patch.meta?.principles ?? base.meta.principles,
		groups: patch.meta?.groups ?? base.meta.groups,
	};

	let nextItems: ReviewItem[] = base.items.map((item) => ({ ...item }));

	if (patch.deleteIds && patch.deleteIds.length > 0) {
		const delSet = new Set(patch.deleteIds);
		nextItems = nextItems.filter((item) => !delSet.has(item.id));
	}

	if (patch.items && patch.items.length > 0) {
		for (const incoming of patch.items) {
			const idx = nextItems.findIndex((existing) => existing.id === incoming.id);
			if (idx >= 0) {
				nextItems[idx] = incoming;
			} else {
				nextItems.push(incoming);
			}
		}
	}

	// Ensure any newly introduced group exists in meta.groups
	const knownGroups = new Set(nextMeta.groups.map((g) => g.id));
	const updatedGroups = [...nextMeta.groups];
	for (const item of nextItems) {
		if (item.group && !knownGroups.has(item.group)) {
			knownGroups.add(item.group);
			updatedGroups.push({
				id: item.group,
				label: item.group.charAt(0).toUpperCase() + item.group.slice(1),
			});
		}
	}

	return {
		meta: {
			...nextMeta,
			groups: updatedGroups,
		},
		items: nextItems,
	};
}

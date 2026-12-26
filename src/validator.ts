import { existsSync } from "node:fs";
import { getImageMime, parseLineRange, resolveSafePath } from "./io.js";
import type { ReviewSpec, StageSpec, ValidationIssue } from "./types.js";

const VALID_REC_LEVELS = new Set(["must", "should", "partial", "keep"]);
const VALID_STAGE_KINDS = new Set([
	"ui",
	"html",
	"svg",
	"code",
	"diff",
	"metrics",
	"copy",
	"image",
]);
const VALID_LOCALES = new Set(["zh", "en"]);

const UNSAFE_HTML_PATTERNS: Array<{ re: RegExp; reason: string }> = [
	{ re: /<\s*script\b/i, reason: "<script> tags are forbidden inside stage markup" },
	{
		re: /\bon[a-z]+\s*=/i,
		reason: "Inline event handlers (on*=) are forbidden inside stage markup",
	},
	{ re: /javascript\s*:/i, reason: "javascript: URLs are forbidden inside stage markup" },
	{
		re: /<\s*(iframe|object|embed)\b/i,
		reason: "Embedded active elements (<iframe>/<object>/<embed>) are forbidden",
	},
];

export interface ValidateOptions {
	baseDir?: string;
	restrictBaseDir?: boolean;
	checkAssets?: boolean;
}

function validateStage(
	stage: StageSpec,
	fieldPrefix: string,
	issues: ValidationIssue[],
	opts: ValidateOptions,
): void {
	if (!VALID_STAGE_KINDS.has(stage.kind)) {
		issues.push({
			field: `${fieldPrefix}.kind`,
			message: `Unsupported stage kind "${stage.kind}". Allowed: ui, html, svg, code, diff, metrics, copy, image.`,
			example: `:::${fieldPrefix.endsWith("before") ? "before" : "after"} ui | Caption\n<div class="v-card">...</div>\n:::`,
		});
		return;
	}

	const hasBody = stage.body.trim().length > 0;
	const hasSrc = Boolean(stage.src && stage.src.trim().length > 0);
	if (!hasBody && !hasSrc) {
		issues.push({
			field: fieldPrefix,
			message: `Stage "${stage.kind}" must have either inline body content or a src="..." path.`,
			example:
				stage.kind === "image"
					? `:::${fieldPrefix.endsWith("before") ? "before" : "after"} image src="screenshots/before.png" | Current UI\n:::`
					: `:::${fieldPrefix.endsWith("before") ? "before" : "after"} ${stage.kind} | Summary caption\nContent here\n:::`,
		});
		return;
	}

	if (stage.kind === "ui" || stage.kind === "html" || stage.kind === "svg") {
		for (const check of UNSAFE_HTML_PATTERNS) {
			if (check.re.test(stage.body)) {
				issues.push({
					field: `${fieldPrefix}.body`,
					message: check.reason,
					example:
						'Use declarative HTML/CSS classes like <div class="v-card">...</div> without scripts or inline handlers.',
				});
			}
		}
	}

	if (stage.lines && !parseLineRange(stage.lines)) {
		issues.push({
			field: `${fieldPrefix}.lines`,
			message: `Invalid lines range "${stage.lines}". Expected "N" or "START-END" with 1 <= START <= END.`,
			example: ':::before code src="src/app.ts" lines="10-28" | Before\n:::',
		});
	}

	if (opts.checkAssets && stage.src) {
		const src = stage.src.trim();
		const isRemoteOrData =
			/^https?:\/\//i.test(src) || /^data:image\/[a-z0-9.+-]+;base64,/i.test(src);

		if (!isRemoteOrData) {
			const baseDir = opts.baseDir ?? process.cwd();
			let resolved: string;
			try {
				resolved = resolveSafePath(src, baseDir, opts.restrictBaseDir ?? false);
			} catch (err) {
				issues.push({
					field: `${fieldPrefix}.src`,
					message: err instanceof Error ? err.message : String(err),
				});
				return;
			}

			if (!existsSync(resolved)) {
				issues.push({
					field: `${fieldPrefix}.src`,
					message: `Referenced file does not exist: ${src}`,
					example: `Ensure "${src}" exists relative to --base-dir (${baseDir}).`,
				});
			} else if (stage.kind === "image" && !getImageMime(resolved)) {
				issues.push({
					field: `${fieldPrefix}.src`,
					message: `Unsupported image extension for "${src}". Use .png, .jpg, .jpeg, .webp, .gif, .svg, or .avif.`,
				});
			}
		}
	}
}

export function validateSpec(spec: ReviewSpec, opts: ValidateOptions = {}): ValidationIssue[] {
	const issues: ValidationIssue[] = [];

	if (!spec.meta.title || !spec.meta.title.trim()) {
		issues.push({
			field: "meta.title",
			message: "Review title is required.",
			example: "---\ntitle: Design Review · Spacing & Contrast\n---",
		});
	}

	if (!spec.meta.id || !/^[a-z0-9][a-z0-9-_]*$/i.test(spec.meta.id)) {
		issues.push({
			field: "meta.id",
			message: `Invalid meta.id "${spec.meta.id}". Use alphanumeric characters, hyphens, or underscores.`,
			example: "id: design-review-v1",
		});
	}

	if (spec.meta.lang && !VALID_LOCALES.has(spec.meta.lang)) {
		issues.push({
			field: "meta.lang",
			message: `Unsupported lang "${spec.meta.lang}". Allowed: "zh" or "en".`,
			example: "lang: en",
		});
	}

	const groupIds = new Set<string>();
	for (let i = 0; i < spec.meta.groups.length; i++) {
		const group = spec.meta.groups[i];
		if (!group) continue;
		if (!group.id.trim()) {
			issues.push({
				field: `meta.groups[${i}].id`,
				message: "Group id cannot be empty.",
				example: "groups:\n  - id: spacing\n    label: Spacing",
			});
		} else if (groupIds.has(group.id)) {
			issues.push({
				field: `meta.groups[${i}].id`,
				message: `Duplicate group id "${group.id}".`,
			});
		} else {
			groupIds.add(group.id);
		}
	}

	if (spec.items.length === 0) {
		issues.push({
			field: "items",
			message: "At least one comparison item (## 01 | Title) is required.",
			example:
				'## 01 | Clarify modal header spacing\ngroup: spacing\nrec: must | Align header and footer gaps\nwhy: Header collides with body.\n:::before ui | 6px / 0px\n<div class="v-card">Before</div>\n:::\n:::after ui | 4px / 16px\n<div class="v-card">After</div>\n:::',
		});
		return issues;
	}

	const seenIds = new Set<string>();
	for (let i = 0; i < spec.items.length; i++) {
		const item = spec.items[i];
		if (!item) continue;
		const prefix = `items[${i}]`;

		if (!item.id.trim()) {
			issues.push({
				field: `${prefix}.id`,
				message: "Item id is required.",
				example: "## 01 | Dialog header spacing",
			});
		} else if (seenIds.has(item.id)) {
			issues.push({
				field: `${prefix}.id`,
				message: `Duplicate item id "${item.id}". Each item must have a unique id.`,
			});
		} else {
			seenIds.add(item.id);
		}

		if (!item.title.trim()) {
			issues.push({
				field: `${prefix}.title`,
				message: `Item #${item.id || i + 1} is missing a title.`,
				example: "## 01 | Fix dark-mode error contrast",
			});
		}

		if (!VALID_REC_LEVELS.has(item.rec.level)) {
			issues.push({
				field: `${prefix}.rec.level`,
				message: `Invalid recommendation level "${item.rec.level}". Allowed: must, should, partial, keep.`,
				example: "rec: must | Replace danger-solid with semantic danger ink",
			});
		}

		if (!item.whyShort.trim()) {
			issues.push({
				field: `${prefix}.why`,
				message: `Item #${item.id || i + 1} should state why this change matters ("why:").`,
				example: "why: Solid button fill fails WCAG AA (3.65:1) when used as body text.",
			});
		}

		if (groupIds.size > 0 && !groupIds.has(item.group)) {
			issues.push({
				field: `${prefix}.group`,
				message: `Unknown group "${item.group}". Declared groups: ${Array.from(groupIds).join(", ")}.`,
				example: `group: ${Array.from(groupIds)[0]}`,
			});
		}

		validateStage(item.before, `${prefix}.before`, issues, opts);
		validateStage(item.after, `${prefix}.after`, issues, opts);
	}

	return issues;
}

export function formatValidationErrors(issues: ValidationIssue[]): string {
	const lines: string[] = [
		`Validation failed (${issues.length} issue${issues.length === 1 ? "" : "s"}):`,
	];
	for (let i = 0; i < issues.length; i++) {
		const issue = issues[i];
		if (!issue) continue;
		lines.push(`\n${i + 1}. [${issue.field}] ${issue.message}`);
		if (issue.example) {
			lines.push("   Correct example:");
			for (const exLine of issue.example.split("\n")) {
				lines.push(`     ${exLine}`);
			}
		}
	}
	return lines.join("\n");
}

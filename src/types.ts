export type RecLevel = "must" | "should" | "partial" | "keep";

export type Decision = "fix" | "partial" | "skip" | "later";

export type StageKind = "ui" | "html" | "svg" | "code" | "diff" | "metrics" | "copy" | "image";

export type UiLocale = "zh" | "en";

export type InputFormat = "auto" | "md" | "json";

export interface Principle {
	num: string;
	title: string;
	body: string;
}

export interface Group {
	id: string;
	label: string;
}

export interface StageSpec {
	kind: StageKind;
	caption: string;
	body: string;
	lang?: string;
	src?: string;
	lines?: string;
	alt?: string;
}

export interface Recommendation {
	level: RecLevel;
	label?: string;
	short: string;
	reason: string;
}

export interface Tradeoff {
	gainShort: string;
	costShort: string;
	gains: string[];
	costs: string[];
}

export interface ReviewItem {
	id: string;
	group: string;
	tags: string[];
	rec: Recommendation;
	title: string;
	whyShort: string;
	whyDetail: string;
	tradeoff: Tradeoff;
	changes: string;
	location: string;
	before: StageSpec;
	after: StageSpec;
}

export interface ReviewMeta {
	id: string;
	title: string;
	subtitle: string;
	target?: string;
	lang?: UiLocale;
	tool?: string;
	version?: string;
	repoUrl?: string;
	license?: string;
	licenseUrl?: string;
	principles: Principle[];
	groups: Group[];
}

export interface ReviewSpec {
	meta: ReviewMeta;
	items: ReviewItem[];
}

export interface ResolvedStage {
	kind: StageKind;
	caption: string;
	html: string;
	hasGuides: boolean;
}

export interface ResolvedItem extends Omit<ReviewItem, "before" | "after"> {
	before: ResolvedStage;
	after: ResolvedStage;
}

export interface ResolvedMeta extends ReviewMeta {
	lang: UiLocale;
	tool: string;
	version: string;
	repoUrl: string;
	license: string;
	licenseUrl: string;
}

export interface ResolvedSpec {
	meta: ResolvedMeta;
	items: ResolvedItem[];
	hasAnyGuides: boolean;
}

export interface ValidationIssue {
	field: string;
	message: string;
	example?: string;
}

export interface PatchPayload {
	meta?: Partial<ReviewMeta>;
	items?: ReviewItem[];
	deleteIds?: string[];
}

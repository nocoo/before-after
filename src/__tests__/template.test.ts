import { describe, expect, it } from "bun:test";
import { parseInput } from "../parser.js";
import { detectLocale, getUiStrings, renderHtml, resolveSpec } from "../template.js";
import { LICENSE_NAME, LICENSE_URL, REPO_URL, SKILL_NAME, SKILL_VERSION_TAG } from "../version.js";

const ZH_MD = `---
id: zh-demo
title: Basalt 间距审查
subtitle: 对比效果
target: Basalt v3.9.0
principles:
  - num: "01"
    title: 4px 阶梯
    body: 按 4px 倍数递增。
groups:
  - id: spacing
    label: 间距
---

## 01 | 弹窗内边距
group: spacing
rec: must | 统一 4px/16px
why: 标题贴边。
gain-short: 节奏统一
cost-short: 清扫旧样式
:::before ui | 6px
<div class="v-card"><div class="v-gap-y bad" style="height:6px"><span>6px</span></div></div>
:::
:::after ui | 4px
<div class="v-card"><div class="v-gap-y ok" style="height:4px"><span>4px</span></div></div>
:::
`;

const EN_NO_GUIDES_MD = `---
id: en-demo
title: Error Copy Review
groups:
  - id: copy
    label: Copy
---

## 01 | Actionable password error
group: copy
rec: should | Explain minimum length
why: Generic error confuses users.
:::before copy | Old
~~Failed.~~
:::
:::after copy | New
==Use at least 8 characters.==
:::
`;

describe("template", () => {
	it("detects locale automatically and honors explicit lang", () => {
		const zh = parseInput(ZH_MD);
		const en = parseInput(EN_NO_GUIDES_MD);
		expect(detectLocale(zh)).toBe("zh");
		expect(detectLocale(en)).toBe("en");

		zh.meta.lang = "en";
		expect(detectLocale(zh)).toBe("en");
	});

	it("returns localized strings for zh and en", () => {
		const zh = getUiStrings("zh");
		const en = getUiStrings("en");
		expect(zh.decFix).toBe("改");
		expect(zh.contextBadge(3, 8)).toBe("3 条核心原则 · 8 个案例");
		expect(en.decFix).toBe("Adopt");
		expect(en.contextBadge(2, 5)).toBe("2 principles · 5 items");
	});

	it("resolves metadata defaults and guide flags", () => {
		const resolvedZh = resolveSpec(parseInput(ZH_MD));
		expect(resolvedZh.meta.tool).toBe(SKILL_NAME);
		expect(resolvedZh.meta.version).toBe(SKILL_VERSION_TAG);
		expect(resolvedZh.meta.repoUrl).toBe(REPO_URL);
		expect(resolvedZh.meta.license).toBe(LICENSE_NAME);
		expect(resolvedZh.meta.licenseUrl).toBe(LICENSE_URL);
		expect(resolvedZh.hasAnyGuides).toBe(true);
		expect(resolvedZh.items[0]?.rec.label).toBe("AI 建议：强烈推荐改");

		const resolvedEn = resolveSpec(parseInput(EN_NO_GUIDES_MD));
		expect(resolvedEn.hasAnyGuides).toBe(false);
		expect(resolvedEn.items[0]?.rec.label).toBe("AI: Recommend");
	});

	it("renders self-contained HTML with version, GitHub URL, MIT footer, and semantic decision states", () => {
		const html = renderHtml(parseInput(ZH_MD));
		expect(html).toContain('lang="zh-CN"');
		expect(html).toContain(SKILL_NAME);
		expect(html).toContain(SKILL_VERSION_TAG);
		expect(html).toContain(REPO_URL);
		expect(html).toContain(LICENSE_URL);
		expect(html).toContain("MIT License");
		expect(html).toContain("Target: Basalt v3.9.0");
		expect(html).toContain('id="globalGuidesOn"');
		expect(html).toContain('id="principlesBox"');
		expect(html).toContain('data-decision="fix"');
		expect(html).toContain('data-decision="skip"');
		expect(html).toContain('data-decision="partial"');
		expect(html).toContain('data-decision="later"');
		expect(html).toContain('id="ba-spec"');
		expect(html).toContain('id="ba-data"');
		expect(html).toContain('id="btnCopyBottom"');
		expect(html).toContain('id="btnPreviewSheetBottom"');
		expect(html).toContain('id="bottomCountPill"');
	});

	it("omits global guide toggle and principles box when absent", () => {
		const html = renderHtml(parseInput(EN_NO_GUIDES_MD));
		expect(html).toContain('lang="en"');
		expect(html).not.toContain('id="globalGuidesOn"');
		expect(html).not.toContain('id="principlesBox"');
		expect(html).toContain(REPO_URL);
		expect(html).toContain("MIT License");
	});
});

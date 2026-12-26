#!/usr/bin/env node

// src/cli.ts
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve as resolve2 } from "node:path";
import { fileURLToPath } from "node:url";

// src/io.ts
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, isAbsolute, relative, resolve } from "node:path";
var MAX_IMAGE_BYTES = 5 * 1024 * 1024;
var IMAGE_MIME = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".avif": "image/avif"
};
var EXT_TO_LANG = {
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
  ".toml": "toml"
};
function resolveSafePath(rawPath, baseDir, restrictBaseDir = false) {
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
function readTextFile(filePath) {
  return readFileSync(filePath, "utf8");
}
function writeTextFile(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
}
function parseLineRange(range) {
  const trimmed = range.trim();
  const single = /^(\d+)$/.exec(trimmed);
  if (single) {
    const n = Number(single[1]);
    return n >= 1 ? { start: n, end: n } : null;
  }
  const pair = /^(\d+)\s*[-:]\s*(\d+)$/.exec(trimmed);
  if (!pair)
    return null;
  const start = Number(pair[1]);
  const end = Number(pair[2]);
  if (start < 1 || end < start)
    return null;
  return { start, end };
}
function detectLangFromPath(filePath) {
  const ext = extname(filePath).toLowerCase();
  return EXT_TO_LANG[ext] ?? "text";
}
function readSnippet(srcPath, linesRange, baseDir, restrictBaseDir = false) {
  const resolved = resolveSafePath(srcPath, baseDir, restrictBaseDir);
  if (!existsSync(resolved)) {
    throw new Error(`Source file not found: ${srcPath}`);
  }
  const content = readFileSync(resolved, "utf8");
  const allLines = content.replace(/\r\n/g, `
`).split(`
`);
  if (allLines.length > 0 && allLines[allLines.length - 1] === "") {
    allLines.pop();
  }
  const lang = detectLangFromPath(resolved);
  if (!linesRange) {
    return {
      code: allLines.join(`
`),
      startLine: 1,
      endLine: Math.max(1, allLines.length),
      lang
    };
  }
  const parsed = parseLineRange(linesRange);
  if (!parsed) {
    throw new Error(`Invalid lines range "${linesRange}". Use "10-30" or "15".`);
  }
  if (parsed.start > allLines.length) {
    throw new Error(`Line range ${linesRange} starts past end of ${srcPath} (${allLines.length} lines).`);
  }
  const clampedEnd = Math.min(parsed.end, allLines.length);
  return {
    code: allLines.slice(parsed.start - 1, clampedEnd).join(`
`),
    startLine: parsed.start,
    endLine: clampedEnd,
    lang
  };
}
function getImageMime(filePath) {
  const ext = extname(filePath).toLowerCase();
  return IMAGE_MIME[ext] ?? null;
}
function readImageAsDataUri(srcPath, baseDir, restrictBaseDir = false) {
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
    throw new Error(`Unsupported image format for "${srcPath}". Supported: ${Object.keys(IMAGE_MIME).join(", ")}`);
  }
  const size = statSync(resolved).size;
  if (size > MAX_IMAGE_BYTES) {
    throw new Error(`Image "${srcPath}" exceeds ${MAX_IMAGE_BYTES} bytes (${size} bytes). Resize or compress it first.`);
  }
  const buf = readFileSync(resolved);
  return `data:${mime};base64,${buf.toString("base64")}`;
}
function getBrowserOpenCommand(filePath, platform = process.platform) {
  if (platform === "darwin") {
    return { command: "open", args: [filePath] };
  }
  if (platform === "win32") {
    return { command: "cmd", args: ["/c", "start", "", filePath] };
  }
  return { command: "xdg-open", args: [filePath] };
}
function openInBrowser(filePath, platform = process.platform, runner) {
  const { command, args } = getBrowserOpenCommand(filePath, platform);
  try {
    const spawnFn = runner ?? ((cmd, cmdArgs) => spawn(cmd, cmdArgs, { detached: true, stdio: "ignore" }));
    const child = spawnFn(command, args);
    child.unref?.();
    return true;
  } catch {
    return false;
  }
}

// src/parser.ts
var VALID_STAGE_KINDS = new Set([
  "ui",
  "html",
  "svg",
  "code",
  "diff",
  "metrics",
  "copy",
  "image"
]);
function stripQuotes(value) {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') || trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}
function slugify(input) {
  const ascii = input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return ascii || "before-after-review";
}
function parseYamlListOfObjects(lines, startIndex) {
  const items = [];
  let current = null;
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
function parseFrontmatter(block) {
  const lines = block.replace(/\r\n/g, `
`).split(`
`);
  const meta = {
    principles: [],
    groups: []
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
      meta.principles = parsed.items.map((obj, idx) => ({
        num: obj.num ?? String(idx + 1).padStart(2, "0"),
        title: obj.title ?? "",
        body: obj.body ?? ""
      }));
      i = parsed.nextIndex;
      continue;
    }
    if (key === "groups") {
      const parsed = parseYamlListOfObjects(lines, i + 1);
      meta.groups = parsed.items.map((obj) => ({
        id: obj.id ?? "",
        label: obj.label ?? obj.id ?? ""
      }));
      i = parsed.nextIndex;
      continue;
    }
    const clean = stripQuotes(value);
    if (key === "id")
      meta.id = clean;
    else if (key === "title")
      meta.title = clean;
    else if (key === "subtitle")
      meta.subtitle = clean;
    else if (key === "target" || key === "targetversion" || key === "target-version") {
      meta.target = clean;
    } else if (key === "lang" || key === "locale") {
      meta.lang = clean;
    } else if (key === "tool")
      meta.tool = clean;
    else if (key === "version")
      meta.version = clean;
    else if (key === "repo" || key === "repourl" || key === "repo-url")
      meta.repoUrl = clean;
    else if (key === "license")
      meta.license = clean;
    i++;
  }
  return meta;
}
function parseStageHeader(rawHeader) {
  const pipeIdx = rawHeader.indexOf("|");
  const left = (pipeIdx >= 0 ? rawHeader.slice(0, pipeIdx) : rawHeader).trim();
  const caption = (pipeIdx >= 0 ? rawHeader.slice(pipeIdx + 1) : "").trim();
  const tokens = left.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  const kindToken = (tokens[0] ?? "ui").toLowerCase();
  const kind = VALID_STAGE_KINDS.has(kindToken) ? kindToken : kindToken;
  const attrs = {};
  for (let i = 1;i < tokens.length; i++) {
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
    alt: attrs.alt
  };
}
function parseItemBlock(headerText, bodyLines) {
  const pipeIdx = headerText.indexOf("|");
  const id = (pipeIdx >= 0 ? headerText.slice(0, pipeIdx) : headerText).trim().replace(/^#/, "");
  const title = (pipeIdx >= 0 ? headerText.slice(pipeIdx + 1) : "").trim();
  const fields = {};
  const lists = {};
  let before = null;
  let after = null;
  let i = 0;
  while (i < bodyLines.length) {
    const line = bodyLines[i] ?? "";
    const stageOpen = /^:::(before|after)\s*(.*)$/i.exec(line.trim());
    if (stageOpen && stageOpen[1]) {
      const side = stageOpen[1].toLowerCase();
      const header = parseStageHeader(stageOpen[2] ?? "");
      const stageLines = [];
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
      const stage = {
        kind: header.kind,
        caption: header.caption,
        body: stageLines.join(`
`).trim(),
        ...header.lang ? { lang: header.lang } : {},
        ...header.src ? { src: header.src } : {},
        ...header.lines ? { lines: header.lines } : {},
        ...header.alt ? { alt: header.alt } : {}
      };
      if (side === "before")
        before = stage;
      else
        after = stage;
      continue;
    }
    const kv = /^([a-zA-Z][a-zA-Z0-9_-]*)\s*:\s*(.*)$/.exec(line);
    if (kv && kv[1]) {
      const key = kv[1].toLowerCase();
      const val = (kv[2] ?? "").trim();
      if ((key === "gains" || key === "costs" || key === "tags") && !val) {
        const collected = [];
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
  let recLevel = fields["rec-level"] ?? "should";
  let recShort = fields["rec-short"] ?? "";
  if (fields.rec) {
    const rPipe = fields.rec.indexOf("|");
    if (rPipe >= 0) {
      recLevel = fields.rec.slice(0, rPipe).trim().toLowerCase();
      recShort = fields.rec.slice(rPipe + 1).trim();
    } else {
      recLevel = fields.rec.trim().toLowerCase();
    }
  }
  const whyShort = fields.why ?? fields["why-short"] ?? "";
  const whyDetail = fields["why-detail"] ?? whyShort;
  const aiReason = fields["ai-reason"] ?? fields["rec-reason"] ?? recShort;
  const gainShort = fields["gain-short"] ?? lists.gains?.[0] ?? "";
  const costShort = fields["cost-short"] ?? lists.costs?.[0] ?? "";
  const gains = lists.gains && lists.gains.length > 0 ? lists.gains : gainShort ? [gainShort] : [];
  const costs = lists.costs && lists.costs.length > 0 ? lists.costs : costShort ? [costShort] : [];
  const tags = lists.tags && lists.tags.length > 0 ? lists.tags : fields.tags ? fields.tags.split(",").map((t) => t.trim()).filter(Boolean) : [];
  const emptyStage = () => ({ kind: "ui", caption: "", body: "" });
  return {
    id,
    group: fields.group ?? "general",
    tags,
    rec: {
      level: recLevel,
      ...fields["rec-label"] ? { label: fields["rec-label"] } : {},
      short: recShort,
      reason: aiReason
    },
    title,
    whyShort,
    whyDetail,
    tradeoff: {
      gainShort,
      costShort,
      gains,
      costs
    },
    changes: fields.changes ?? "",
    location: fields.location ?? "",
    before: before ?? emptyStage(),
    after: after ?? emptyStage()
  };
}
function parseMarkdownItems(content) {
  const lines = content.replace(/\r\n/g, `
`).split(`
`);
  const items = [];
  let currentHeader = null;
  let currentLines = [];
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
function finalizeGroups(groups, items) {
  if (groups.length > 0)
    return groups;
  const seen = new Set;
  const synthesized = [];
  for (const item of items) {
    if (item.group && !seen.has(item.group)) {
      seen.add(item.group);
      const label = item.group.charAt(0).toUpperCase() + item.group.slice(1);
      synthesized.push({ id: item.group, label });
    }
  }
  return synthesized;
}
function parseMarkdownSpec(raw) {
  const normalized = raw.replace(/\r\n/g, `
`).trimStart();
  let frontmatter = {};
  let body = normalized;
  if (normalized.startsWith(`---
`)) {
    const endIdx = normalized.indexOf(`
---`, 4);
    if (endIdx !== -1) {
      frontmatter = parseFrontmatter(normalized.slice(4, endIdx));
      body = normalized.slice(endIdx + 4);
    }
  }
  const items = parseMarkdownItems(body);
  const title = frontmatter.title ?? "";
  const meta = {
    id: frontmatter.id || slugify(title),
    title,
    subtitle: frontmatter.subtitle ?? "",
    ...frontmatter.target ? { target: frontmatter.target } : {},
    ...frontmatter.lang ? { lang: frontmatter.lang } : {},
    ...frontmatter.tool ? { tool: frontmatter.tool } : {},
    ...frontmatter.version ? { version: frontmatter.version } : {},
    ...frontmatter.repoUrl ? { repoUrl: frontmatter.repoUrl } : {},
    ...frontmatter.license ? { license: frontmatter.license } : {},
    principles: frontmatter.principles ?? [],
    groups: finalizeGroups(frontmatter.groups ?? [], items)
  };
  return { meta, items };
}
function normalizeJsonItem(raw) {
  const recObj = raw.rec ?? {};
  const tradeoffObj = raw.tradeoff ?? {};
  const beforeObj = raw.before ?? {};
  const afterObj = raw.after ?? {};
  const whyShort = String(raw.whyShort ?? raw.why ?? "");
  const whyDetail = String(raw.whyDetail ?? whyShort);
  const recShort = String(recObj.short ?? "");
  const recReason = String(recObj.reason ?? recShort);
  const gains = Array.isArray(tradeoffObj.gains) ? tradeoffObj.gains.map(String) : [];
  const costs = Array.isArray(tradeoffObj.costs) ? tradeoffObj.costs.map(String) : [];
  const gainShort = String(tradeoffObj.gainShort ?? gains[0] ?? "");
  const costShort = String(tradeoffObj.costShort ?? costs[0] ?? "");
  const normStage = (s) => ({
    kind: String(s.kind ?? "ui").toLowerCase(),
    caption: String(s.caption ?? ""),
    body: String(s.body ?? ""),
    ...s.lang ? { lang: String(s.lang) } : {},
    ...s.src ? { src: String(s.src) } : {},
    ...s.lines ? { lines: String(s.lines) } : {},
    ...s.alt ? { alt: String(s.alt) } : {}
  });
  return {
    id: String(raw.id ?? ""),
    group: String(raw.group ?? "general"),
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    rec: {
      level: String(recObj.level ?? "should").toLowerCase(),
      ...recObj.label ? { label: String(recObj.label) } : {},
      short: recShort,
      reason: recReason
    },
    title: String(raw.title ?? ""),
    whyShort,
    whyDetail,
    tradeoff: {
      gainShort,
      costShort,
      gains: gains.length > 0 ? gains : gainShort ? [gainShort] : [],
      costs: costs.length > 0 ? costs : costShort ? [costShort] : []
    },
    changes: String(raw.changes ?? ""),
    location: String(raw.location ?? ""),
    before: normStage(beforeObj),
    after: normStage(afterObj)
  };
}
function parseJsonSpec(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid JSON input: ${msg}`, { cause: err });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("JSON input must be an object with { meta, items }.");
  }
  const root = parsed;
  const rawMeta = root.meta ?? {};
  const rawItems = Array.isArray(root.items) ? root.items : [];
  const items = rawItems.filter((x) => !!x && typeof x === "object").map(normalizeJsonItem);
  const title = String(rawMeta.title ?? "");
  const principles = Array.isArray(rawMeta.principles) ? rawMeta.principles.filter((p) => !!p && typeof p === "object").map((p, idx) => ({
    num: String(p.num ?? String(idx + 1).padStart(2, "0")),
    title: String(p.title ?? ""),
    body: String(p.body ?? "")
  })) : [];
  const rawGroups = Array.isArray(rawMeta.groups) ? rawMeta.groups.filter((g) => !!g && typeof g === "object").map((g) => ({
    id: String(g.id ?? ""),
    label: String(g.label ?? g.id ?? "")
  })) : [];
  const meta = {
    id: rawMeta.id ? String(rawMeta.id) : slugify(title),
    title,
    subtitle: String(rawMeta.subtitle ?? ""),
    ...rawMeta.target || rawMeta.targetVersion ? { target: String(rawMeta.target ?? rawMeta.targetVersion) } : {},
    ...rawMeta.lang ? { lang: String(rawMeta.lang) } : {},
    ...rawMeta.tool ? { tool: String(rawMeta.tool) } : {},
    ...rawMeta.version ? { version: String(rawMeta.version) } : {},
    ...rawMeta.repoUrl ? { repoUrl: String(rawMeta.repoUrl) } : {},
    ...rawMeta.license ? { license: String(rawMeta.license) } : {},
    principles,
    groups: finalizeGroups(rawGroups, items)
  };
  return { meta, items };
}
function parseInput(raw, format = "auto") {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Input is empty. Provide Markdown or JSON specification.");
  }
  if (format === "json" || format === "auto" && trimmed.startsWith("{")) {
    return parseJsonSpec(trimmed);
  }
  return parseMarkdownSpec(raw);
}

// src/patcher.ts
var SPEC_SCRIPT_RE = /<script\s+id="ba-spec"\s+type="application\/json">([\s\S]*?)<\/script>/i;
function extractSpecFromHtml(html) {
  const match = SPEC_SCRIPT_RE.exec(html);
  if (!match || !match[1]) {
    throw new Error('Could not find embedded <script id="ba-spec" type="application/json"> in HTML file.');
  }
  const raw = match[1].trim();
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.meta || !Array.isArray(parsed.items)) {
      throw new Error("Embedded spec is missing meta or items.");
    }
    return parsed;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse embedded spec JSON: ${msg}`, { cause: err });
  }
}
function parsePatchInput(raw, overrideId) {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Patch input is empty.");
  }
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Invalid JSON patch: ${msg}`, { cause: err });
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      throw new Error("JSON patch must be an object.");
    }
    const rec = obj;
    if (rec.items || rec.meta || rec.deleteIds) {
      const payload = {};
      if (rec.meta && typeof rec.meta === "object") {
        payload.meta = rec.meta;
      }
      if (Array.isArray(rec.items)) {
        const parsed = parseInput(JSON.stringify({ meta: { title: "patch" }, items: rec.items }), "json");
        payload.items = parsed.items;
      }
      if (Array.isArray(rec.deleteIds)) {
        payload.deleteIds = rec.deleteIds.map(String);
      }
      return payload;
    }
    const single = parseInput(JSON.stringify({ meta: { title: "patch" }, items: [rec] }), "json").items[0];
    if (!single) {
      throw new Error("JSON patch did not contain a valid item.");
    }
    if (overrideId)
      single.id = overrideId;
    return { items: [single] };
  }
  if (trimmed.startsWith(`---
`)) {
    const full = parseInput(raw, "md");
    const metaPatch = {};
    if (full.meta.title)
      metaPatch.title = full.meta.title;
    if (full.meta.subtitle)
      metaPatch.subtitle = full.meta.subtitle;
    if (full.meta.target)
      metaPatch.target = full.meta.target;
    if (full.meta.lang)
      metaPatch.lang = full.meta.lang;
    if (full.meta.principles.length > 0)
      metaPatch.principles = full.meta.principles;
    if (full.meta.groups.length > 0)
      metaPatch.groups = full.meta.groups;
    return {
      ...Object.keys(metaPatch).length > 0 ? { meta: metaPatch } : {},
      ...full.items.length > 0 ? { items: full.items } : {}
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
function applyPatch(base, patch) {
  const nextMeta = {
    ...base.meta,
    ...patch.meta ?? {},
    principles: patch.meta?.principles ?? base.meta.principles,
    groups: patch.meta?.groups ?? base.meta.groups
  };
  let nextItems = base.items.map((item) => ({ ...item }));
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
  const knownGroups = new Set(nextMeta.groups.map((g) => g.id));
  const updatedGroups = [...nextMeta.groups];
  for (const item of nextItems) {
    if (item.group && !knownGroups.has(item.group)) {
      knownGroups.add(item.group);
      updatedGroups.push({
        id: item.group,
        label: item.group.charAt(0).toUpperCase() + item.group.slice(1)
      });
    }
  }
  return {
    meta: {
      ...nextMeta,
      groups: updatedGroups
    },
    items: nextItems
  };
}

// src/stages.ts
var GUIDE_CLASS_RE = /\b(v-gap-y|v-pad-tag|v-guide-pin|v-debug-ring|v-clip-line)\b|data-ba-guide\b/i;
function escapeHtml(input) {
  return input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function escapeJsonForHtml(json) {
  return json.replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
function renderCodeOrDiff(stage, opts) {
  const baseDir = opts.baseDir ?? process.cwd();
  let source = stage.body;
  let startLine = 1;
  let lang = stage.lang ?? "";
  let fileBadge = "";
  if (stage.src && stage.src.trim()) {
    const snippet = readSnippet(stage.src.trim(), stage.lines, baseDir, opts.restrictBaseDir ?? false);
    source = snippet.code;
    startLine = snippet.startLine;
    if (!lang)
      lang = snippet.lang;
    fileBadge = stage.lines ? `${stage.src.trim()}:${stage.lines}` : stage.src.trim();
  }
  const rawLines = source.replace(/\r\n/g, `
`).split(`
`);
  const isDiff = stage.kind === "diff";
  const rows = rawLines.map((line, idx) => {
    let cls = "v-code-row";
    if (isDiff) {
      if (line.startsWith("+") && !line.startsWith("+++"))
        cls += " is-add";
      else if (line.startsWith("-") && !line.startsWith("---"))
        cls += " is-del";
      else if (line.startsWith("@@"))
        cls += " is-hunk";
    }
    const ln = startLine + idx;
    return `<div class="${cls}"><span class="v-code-ln">${ln}</span><span class="v-code-txt">${escapeHtml(line || " ")}</span></div>`;
  }).join("");
  const headerBits = [];
  if (fileBadge) {
    headerBits.push(`<span class="v-code-file">${escapeHtml(fileBadge)}</span>`);
  }
  if (lang) {
    headerBits.push(`<span class="v-code-lang">${escapeHtml(lang)}</span>`);
  }
  const headHtml = headerBits.length > 0 ? `<div class="v-code-head">${headerBits.join("")}</div>` : "";
  return {
    kind: stage.kind,
    caption: stage.caption,
    html: `<div class="v-code-box">${headHtml}<div class="v-code-body" tabindex="0">${rows}</div></div>`,
    hasGuides: false
  };
}
function renderMetrics(stage) {
  const lines = stage.body.replace(/\r\n/g, `
`).split(`
`).map((l) => l.trim()).filter(Boolean);
  const rows = lines.map((line) => {
    const parts = line.split("|").map((p) => p.trim());
    const label = parts[0] ?? "";
    const value = parts[1] ?? "";
    const delta = parts[2] ?? "";
    const rawTone = (parts[3] ?? "").toLowerCase();
    const tone = rawTone === "ok" || rawTone === "bad" || rawTone === "warn" || rawTone === "info" ? rawTone : "neutral";
    const deltaHtml = delta ? `<span class="v-metric-delta is-${tone}">${escapeHtml(delta)}</span>` : "";
    return `<div class="v-metric-row"><span class="v-metric-label">${escapeHtml(label)}</span><span class="v-metric-val-wrap"><strong class="v-metric-val is-${tone}">${escapeHtml(value)}</strong>${deltaHtml}</span></div>`;
  }).join("");
  return {
    kind: stage.kind,
    caption: stage.caption,
    html: `<div class="v-metrics">${rows}</div>`,
    hasGuides: false
  };
}
function renderCopy(stage) {
  const escaped = escapeHtml(stage.body.replace(/\r\n/g, `
`));
  const withHighlights = escaped.replace(/==([^=\n]+)==/g, '<mark class="v-copy-add">$1</mark>').replace(/~~([^~\n]+)~~/g, '<del class="v-copy-del">$1</del>');
  const paragraphs = withHighlights.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br />")}</p>`).join("");
  return {
    kind: stage.kind,
    caption: stage.caption,
    html: `<div class="v-copy-card">${paragraphs}</div>`,
    hasGuides: false
  };
}
function renderImage(stage, opts) {
  const baseDir = opts.baseDir ?? process.cwd();
  const sourceRef = (stage.src || stage.body).trim();
  const uri = readImageAsDataUri(sourceRef, baseDir, opts.restrictBaseDir ?? false);
  const alt = escapeHtml(stage.alt || stage.caption || "Comparison screenshot");
  return {
    kind: stage.kind,
    caption: stage.caption,
    html: `<figure class="v-img-frame"><img src="${escapeHtml(uri)}" alt="${alt}" loading="lazy" /></figure>`,
    hasGuides: false
  };
}
function renderSvg(stage) {
  const hasGuides = GUIDE_CLASS_RE.test(stage.body);
  return {
    kind: stage.kind,
    caption: stage.caption,
    html: `<div class="v-svg-frame">${stage.body}</div>`,
    hasGuides
  };
}
function renderMarkup(stage) {
  const hasGuides = GUIDE_CLASS_RE.test(stage.body);
  return {
    kind: stage.kind,
    caption: stage.caption,
    html: stage.body,
    hasGuides
  };
}
function renderStage(stage, opts = {}) {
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

// src/version.ts
var SKILL_NAME = "nocoo/before-after";
var SKILL_VERSION = "0.1.1";
var SKILL_VERSION_TAG = `v${SKILL_VERSION}`;
var REPO_URL = "https://github.com/nocoo/before-after";
var REPO_SLUG = "github.com/nocoo/before-after";
var LICENSE_NAME = "MIT";
var LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`;

// src/template.ts
var CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;
function detectLocale(spec) {
  if (spec.meta.lang === "zh" || spec.meta.lang === "en") {
    return spec.meta.lang;
  }
  const sample = `${spec.meta.title} ${spec.meta.subtitle} ${spec.items[0]?.title ?? ""}`;
  return CJK_RE.test(sample) ? "zh" : "en";
}
function getUiStrings(locale) {
  if (locale === "zh") {
    return {
      locale: "zh",
      htmlLang: "zh-CN",
      guidesOn: "标线",
      guidesOff: "纯净",
      guidesAria: "全局标线模式",
      themeAria: "主题模式",
      themeAuto: "跟随系统 (Auto)",
      themeLight: "浅色 (Light)",
      themeDark: "深色 (Dark)",
      previewSummary: "预览汇总",
      copyDecisions: "复制决定",
      copied: "已复制",
      bottomBarTitle: "审查结论已就绪",
      bottomBarSub: "复制结构化 Markdown 结论，直接贴回对话即可执行",
      copyConclusions: "复制结论",
      progressTitle: "审查进度",
      navTitle: "检索与目录",
      searchPlaceholder: "搜索标题、文件...",
      searchAria: "搜索审查项",
      allGroups: "全部分类",
      allRecs: "全部建议",
      applyRec: "按 AI 预填",
      resetAll: "清空选择",
      mobileDecided: "已决",
      mobileSummary: "汇总",
      contextTitle: "审查基准与决策图例（按需展开）",
      contextBadge: (p, n) => `${p} 条核心原则 · ${n} 个案例`,
      emptyTitle: "当前筛选条件下没有匹配条目",
      emptyReset: "重置筛选条件",
      sheetTitle: "决定汇总 · Markdown",
      sheetDesc: "已按你的选择与备注生成结构化清单，复制后直接粘贴回对话即可推进执行。",
      sheetDownload: "下载 .md",
      sheetCopy: "复制 Markdown",
      sheetCloseAria: "关闭弹窗",
      beforeLabel: "Before",
      afterLabel: "After",
      outcomeAdopt: "将采用",
      outcomeReplace: "将被替换",
      outcomeKeep: "保留现状",
      outcomeDrop: "已放弃",
      outcomePartial: "部分采纳",
      outcomeLater: "待定",
      gainLabel: "收益",
      costLabel: "成本",
      expandDetails: "展开详情",
      collapseDetails: "收起详情",
      drawerWhy: "为什么改 · 现状根因",
      drawerAi: "AI 意见",
      drawerTradeoff: "损益评估 · 收益与成本",
      drawerFiles: "修改方案与涉及文件",
      decFix: "改",
      decPartial: "部分改",
      decSkip: "不改",
      decLater: "待定",
      decUnset: "尚未选择",
      decFixTitle: "采纳 After（亮起 After / 黯淡 Before）",
      decPartialTitle: "部分采纳（保留双栏，请在备注说明范围）",
      decSkipTitle: "保留 Before（亮起 Before / 黯淡 After）",
      decLaterTitle: "暂缓决定",
      notePlaceholders: {
        "": "补充备注或约束条件（可选）...",
        fix: "已选采纳 After · 可补充实现细节（可选）...",
        partial: "已选部分改 · 请注明保留项或修改范围...",
        skip: "已选保留 Before · 可记录保留原因（可选）...",
        later: "已选待定 · 可写下需要补充确认的问题..."
      },
      recLabels: {
        must: "AI 建议：强烈推荐改",
        should: "AI 建议：建议改",
        partial: "AI 建议：部分改",
        keep: "AI 建议：保持现状"
      },
      recShortLabels: {
        must: "强烈推荐改",
        should: "建议改",
        partial: "部分改",
        keep: "保持现状"
      },
      toastCopied: "已复制结构化决策清单",
      toastClipboardFallback: "剪贴板不可用，已打开手动复制窗口",
      toastGuidesOn: "已显示全部标线",
      toastGuidesOff: "已切换为纯净视觉对比",
      toastAppliedRec: "已按 AI 建议预填全部条目",
      toastReset: "已清空全部选择与备注",
      kbdNav: "切卡",
      kbdDecide: "拍板",
      kbdDetail: "详情",
      kbdGuides: "标线",
      kbdSummary: "汇总",
      mdStatsLine: "统计",
      mdFixHeading: "确定改 · 采纳 After",
      mdPartialHeading: "部分改 · 折中范围",
      mdSkipHeading: "不改 · 保留 Before",
      mdLaterHeading: "待定",
      mdUnsetHeading: "未选",
      mdNotePrefix: "备注：",
      targetPrefix: "Target"
    };
  }
  return {
    locale: "en",
    htmlLang: "en",
    guidesOn: "Guides",
    guidesOff: "Clean",
    guidesAria: "Global visual guides",
    themeAria: "Color theme",
    themeAuto: "System (Auto)",
    themeLight: "Light theme",
    themeDark: "Dark theme",
    previewSummary: "Summary",
    copyDecisions: "Copy decisions",
    copied: "Copied",
    bottomBarTitle: "Ready to wrap up?",
    bottomBarSub: "Copy the structured Markdown conclusions back to your chat or PR",
    copyConclusions: "Copy conclusions",
    progressTitle: "Review Progress",
    navTitle: "Filter & Index",
    searchPlaceholder: "Search title, file...",
    searchAria: "Search review items",
    allGroups: "All categories",
    allRecs: "All verdicts",
    applyRec: "Apply AI picks",
    resetAll: "Reset",
    mobileDecided: "Decided",
    mobileSummary: "Summary",
    contextTitle: "Review Criteria & Decision Legend",
    contextBadge: (p, n) => `${p} principles · ${n} items`,
    emptyTitle: "No items match the current filters",
    emptyReset: "Reset filters",
    sheetTitle: "Decision Summary · Markdown",
    sheetDesc: "Structured decisions and notes ready to paste back into your chat or PR.",
    sheetDownload: "Download .md",
    sheetCopy: "Copy Markdown",
    sheetCloseAria: "Close dialog",
    beforeLabel: "Before",
    afterLabel: "After",
    outcomeAdopt: "Adopt",
    outcomeReplace: "Replaced",
    outcomeKeep: "Keep",
    outcomeDrop: "Discarded",
    outcomePartial: "Partial",
    outcomeLater: "Deferred",
    gainLabel: "Gain",
    costLabel: "Cost",
    expandDetails: "Details",
    collapseDetails: "Hide",
    drawerWhy: "Why Change · Root Cause",
    drawerAi: "AI Verdict",
    drawerTradeoff: "Trade-off · Gains & Costs",
    drawerFiles: "Change Plan & Files",
    decFix: "Adopt",
    decPartial: "Partial",
    decSkip: "Keep",
    decLater: "Defer",
    decUnset: "Undecided",
    decFixTitle: "Adopt After (highlights After, dims Before)",
    decPartialTitle: "Partial adoption (keep both visible; specify scope in notes)",
    decSkipTitle: "Keep Before (highlights Before, dims After)",
    decLaterTitle: "Defer decision for later",
    notePlaceholders: {
      "": "Add notes or constraints (optional)...",
      fix: "Adopting After · optional implementation notes...",
      partial: "Partial adoption · note what to keep or adjust...",
      skip: "Keeping Before · optional reason...",
      later: "Deferred · note open questions to resolve..."
    },
    recLabels: {
      must: "AI: Strongly recommend",
      should: "AI: Recommend",
      partial: "AI: Partial change",
      keep: "AI: Keep current"
    },
    recShortLabels: {
      must: "Strongly recommend",
      should: "Recommend",
      partial: "Partial change",
      keep: "Keep current"
    },
    toastCopied: "Copied structured Markdown decisions",
    toastClipboardFallback: "Clipboard unavailable — opened manual copy sheet",
    toastGuidesOn: "Showing all visual guides",
    toastGuidesOff: "Switched to clean visual comparison",
    toastAppliedRec: "Pre-filled all items with AI verdicts",
    toastReset: "Cleared all decisions and notes",
    kbdNav: "focus",
    kbdDecide: "decide",
    kbdDetail: "details",
    kbdGuides: "guides",
    kbdSummary: "summary",
    mdStatsLine: "Summary",
    mdFixHeading: "Adopt After",
    mdPartialHeading: "Partial Adoption",
    mdSkipHeading: "Keep Before",
    mdLaterHeading: "Deferred",
    mdUnsetHeading: "Undecided",
    mdNotePrefix: "Note: ",
    targetPrefix: "Target"
  };
}
function resolveSpec(spec, opts = {}) {
  const locale = detectLocale(spec);
  const strings = getUiStrings(locale);
  const meta = {
    ...spec.meta,
    lang: locale,
    tool: spec.meta.tool || SKILL_NAME,
    version: spec.meta.version || SKILL_VERSION_TAG,
    repoUrl: spec.meta.repoUrl || REPO_URL,
    license: spec.meta.license || LICENSE_NAME,
    licenseUrl: spec.meta.licenseUrl || LICENSE_URL
  };
  let hasAnyGuides = false;
  const items = spec.items.map((item) => {
    const before = renderStage(item.before, opts);
    const after = renderStage(item.after, opts);
    if (before.hasGuides || after.hasGuides) {
      hasAnyGuides = true;
    }
    return {
      ...item,
      rec: {
        ...item.rec,
        label: item.rec.label || strings.recLabels[item.rec.level]
      },
      before,
      after
    };
  });
  return { meta, items, hasAnyGuides };
}
var STYLESHEET = `/* ==========================================================================
   nocoo/before-after — Matte Architectural Comparison Template
   Neutral L0–L3 elevation + Apple HIG clarity · Zero Shift Geometry
   MIT License · https://github.com/nocoo/before-after
   ========================================================================== */

:root {
  --ba-space-1: 4px;
  --ba-space-2: 8px;
  --ba-space-3: 12px;
  --ba-space-4: 16px;
  --ba-space-5: 20px;
  --ba-space-6: 24px;
  --ba-space-8: 32px;

  --ba-r-xs: 4px;
  --ba-r-sm: 6px;
  --ba-r-md: 8px;
  --ba-r-lg: 12px;
  --ba-r-xl: 16px;
  --ba-r-full: 999px;
  --ba-corner-shape: round;

  --ba-font-sans: "SF Pro Text", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  --ba-font-display: "SF Pro Display", "Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
  --ba-font-mono: "SF Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;

  --ba-ease: cubic-bezier(0.22, 1, 0.36, 1);
  --ba-dur-fast: 130ms;
  --ba-dur-norm: 200ms;

  --ba-topbar-h: 56px;
  --ba-rail-w: 244px;
  --ba-max-w: 1420px;
}

@supports (corner-shape: superellipse(1.6)) {
  :root { --ba-corner-shape: superellipse(1.6); }
}

:root,
[data-mode="light"] {
  color-scheme: light;
  --ba-l0: hsl(0 0% 95%);
  --ba-l1: hsl(0 0% 98%);
  --ba-l2: hsl(0 0% 100%);
  --ba-chrome: hsl(0 0% 98%);
  --ba-well: hsl(0 0% 10% / 0.055);
  --ba-well-strong: hsl(0 0% 10% / 0.09);
  --ba-hover: hsl(0 0% 10% / 0.045);

  --ba-fg: hsl(0 0% 10%);
  --ba-fg-2: hsl(0 0% 34%);
  --ba-fg-3: hsl(0 0% 45%);

  --ba-hairline: hsl(0 0% 10% / 0.08);
  --ba-hairline-strong: hsl(0 0% 10% / 0.14);
  --ba-input-border: hsl(0 0% 62%);

  --ba-primary: hsl(204 88% 36%);
  --ba-primary-hover: hsl(204 88% 31%);
  --ba-primary-fg: hsl(0 0% 100%);

  --ba-ok: hsl(150 64% 26%);
  --ba-ok-solid: hsl(150 64% 30%);
  --ba-ok-fg: hsl(0 0% 100%);
  --ba-ok-tint: hsl(146 52% 94%);
  --ba-ok-edge: hsl(150 44% 76%);

  --ba-warn: hsl(28 74% 33%);
  --ba-warn-solid: hsl(28 80% 38%);
  --ba-warn-fg: hsl(0 0% 100%);
  --ba-warn-tint: hsl(38 80% 94%);
  --ba-warn-edge: hsl(35 70% 76%);

  --ba-bad: hsl(0 70% 40%);
  --ba-bad-solid: hsl(0 72% 49%);
  --ba-bad-fg: hsl(0 0% 100%);
  --ba-bad-tint: hsl(0 74% 96%);
  --ba-bad-edge: hsl(0 62% 82%);

  --ba-info: hsl(214 76% 37%);
  --ba-info-solid: hsl(214 78% 44%);
  --ba-info-fg: hsl(0 0% 100%);
  --ba-info-tint: hsl(214 78% 95%);
  --ba-info-edge: hsl(214 62% 81%);

  --ba-keep: hsl(220 10% 34%);
  --ba-keep-solid: hsl(220 12% 32%);
  --ba-keep-fg: hsl(0 0% 100%);
  --ba-keep-tint: hsl(220 10% 93%);
  --ba-keep-edge: hsl(220 10% 78%);

  --ba-stage-bg: hsl(0 0% 95.5%);
  --ba-pane-before-bg: hsl(0 30% 98.8%);
  --ba-pane-after-bg: hsl(148 28% 98.5%);
  --ba-pane-chosen-ok: hsl(148 54% 96.2%);
  --ba-pane-chosen-keep: hsl(220 14% 96.5%);

  --ba-shadow-card:
    inset 0 1px 0 0 rgb(255 255 255 / 0.85),
    inset 0 0 0 1px var(--ba-hairline),
    0 1px 2px 0 rgb(0 0 0 / 0.04),
    0 4px 12px -6px rgb(0 0 0 / 0.06);
  --ba-shadow-control:
    inset 0 1px 0 0 rgb(255 255 255 / 0.85),
    0 1px 2px 0 rgb(0 0 0 / 0.05);
  --ba-shadow-thumb:
    inset 0 1px 0 0 rgb(255 255 255 / 0.92),
    0 1px 2px 0 rgb(0 0 0 / 0.09),
    0 0 0 0.5px rgb(0 0 0 / 0.06);
  --ba-shadow-modal:
    0 12px 32px -8px rgb(0 0 0 / 0.14),
    0 24px 64px -18px rgb(0 0 0 / 0.24);
  --ba-scrim: rgb(0 0 0 / 0.32);

  --ba-guide-bad-fill: rgb(239 68 68 / 0.13);
  --ba-guide-bad-stripe: rgb(239 68 68 / 0.23);
  --ba-guide-bad-line: rgb(220 38 38 / 0.56);
  --ba-guide-bad-ink: hsl(0 72% 36%);
  --ba-guide-bad-pill: rgb(255 255 255 / 0.94);

  --ba-guide-ok-fill: rgb(22 163 74 / 0.12);
  --ba-guide-ok-stripe: rgb(22 163 74 / 0.21);
  --ba-guide-ok-line: rgb(22 163 74 / 0.52);
  --ba-guide-ok-ink: hsl(150 64% 24%);
  --ba-guide-ok-pill: rgb(255 255 255 / 0.94);
}

[data-mode="dark"] {
  color-scheme: dark;
  --ba-l0: hsl(0 0% 7.5%);
  --ba-l1: hsl(0 0% 10%);
  --ba-l2: hsl(0 0% 12.5%);
  --ba-chrome: hsl(0 0% 9.5%);
  --ba-well: hsl(0 0% 93% / 0.07);
  --ba-well-strong: hsl(0 0% 93% / 0.11);
  --ba-hover: hsl(0 0% 93% / 0.06);

  --ba-fg: hsl(0 0% 93%);
  --ba-fg-2: hsl(0 0% 72%);
  --ba-fg-3: hsl(0 0% 57%);

  --ba-hairline: hsl(0 0% 93% / 0.10);
  --ba-hairline-strong: hsl(0 0% 93% / 0.17);
  --ba-input-border: hsl(0 0% 40%);

  --ba-primary: hsl(204 88% 42%);
  --ba-primary-hover: hsl(204 88% 47%);
  --ba-primary-fg: hsl(0 0% 100%);

  --ba-ok: hsl(150 56% 62%);
  --ba-ok-solid: hsl(150 58% 32%);
  --ba-ok-fg: hsl(0 0% 100%);
  --ba-ok-tint: hsl(150 28% 14.5%);
  --ba-ok-edge: hsl(150 38% 30%);

  --ba-warn: hsl(34 82% 68%);
  --ba-warn-solid: hsl(28 74% 39%);
  --ba-warn-fg: hsl(0 0% 100%);
  --ba-warn-tint: hsl(32 32% 15%);
  --ba-warn-edge: hsl(32 42% 31%);

  --ba-bad: hsl(0 76% 71%);
  --ba-bad-solid: hsl(0 68% 48%);
  --ba-bad-fg: hsl(0 0% 100%);
  --ba-bad-tint: hsl(0 36% 15.5%);
  --ba-bad-edge: hsl(0 42% 31%);

  --ba-info: hsl(214 82% 72%);
  --ba-info-solid: hsl(214 74% 46%);
  --ba-info-fg: hsl(0 0% 100%);
  --ba-info-tint: hsl(214 36% 16%);
  --ba-info-edge: hsl(214 42% 31%);

  --ba-keep: hsl(220 12% 74%);
  --ba-keep-solid: hsl(220 10% 34%);
  --ba-keep-fg: hsl(0 0% 100%);
  --ba-keep-tint: hsl(220 10% 17%);
  --ba-keep-edge: hsl(220 12% 32%);

  --ba-stage-bg: hsl(0 0% 9%);
  --ba-pane-before-bg: hsl(0 14% 11.2%);
  --ba-pane-after-bg: hsl(150 12% 11%);
  --ba-pane-chosen-ok: hsl(150 22% 12.8%);
  --ba-pane-chosen-keep: hsl(220 10% 13.4%);

  --ba-shadow-card:
    inset 0 1px 0 0 rgb(255 255 255 / 0.06),
    inset 0 0 0 1px var(--ba-hairline),
    0 1px 2px 0 rgb(0 0 0 / 0.32),
    0 6px 16px -8px rgb(0 0 0 / 0.45);
  --ba-shadow-control:
    inset 0 1px 0 0 rgb(255 255 255 / 0.05),
    0 1px 2px 0 rgb(0 0 0 / 0.34);
  --ba-shadow-thumb:
    inset 0 1px 0 0 rgb(255 255 255 / 0.09),
    0 1px 3px 0 rgb(0 0 0 / 0.42),
    0 0 0 0.5px rgb(255 255 255 / 0.08);
  --ba-shadow-modal:
    inset 0 1px 0 0 rgb(255 255 255 / 0.08),
    0 24px 64px -16px rgb(0 0 0 / 0.72);
  --ba-scrim: rgb(0 0 0 / 0.58);

  --ba-guide-bad-fill: rgb(248 113 113 / 0.16);
  --ba-guide-bad-stripe: rgb(248 113 113 / 0.27);
  --ba-guide-bad-line: rgb(248 113 113 / 0.56);
  --ba-guide-bad-ink: hsl(0 82% 76%);
  --ba-guide-bad-pill: hsl(0 0% 10% / 0.92);

  --ba-guide-ok-fill: rgb(74 222 128 / 0.14);
  --ba-guide-ok-stripe: rgb(74 222 128 / 0.24);
  --ba-guide-ok-line: rgb(74 222 128 / 0.52);
  --ba-guide-ok-ink: hsl(150 65% 68%);
  --ba-guide-ok-pill: hsl(0 0% 10% / 0.92);
}

*, *::before, *::after { box-sizing: border-box; }
html {
  font-family: var(--ba-font-sans);
  font-feature-settings: "cv02", "cv03", "cv04", "cv11";
  background: var(--ba-l0);
  color: var(--ba-fg);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  scroll-behavior: smooth;
  scrollbar-gutter: stable;
}
body { margin: 0; font-size: 14px; line-height: 1.5; background: var(--ba-l0); color: var(--ba-fg); }
button, input, textarea, select { font-family: inherit; color: inherit; }
code {
  font-family: var(--ba-font-mono);
  font-size: 0.88em;
  background: var(--ba-well);
  padding: 1px 5px;
  border-radius: var(--ba-r-xs);
  box-shadow: inset 0 0 0 1px var(--ba-hairline);
}
svg.ba-ico {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
svg.ba-ico--sm { width: 12.5px; height: 12.5px; stroke-width: 1.8; }
svg.ba-ico--fill { fill: currentColor; stroke: none; }
:focus-visible { outline: 2px solid var(--ba-primary); outline-offset: 2px; }

/* 1. Topbar (Fixed 56px, Zero Shift) */
.ba-topbar {
  position: sticky;
  top: 0;
  z-index: 40;
  height: var(--ba-topbar-h);
  background: var(--ba-chrome);
  border-bottom: 1px solid var(--ba-hairline-strong);
  display: flex;
  align-items: center;
}
.ba-topbar-inner {
  width: 100%;
  max-width: var(--ba-max-w);
  margin: 0 auto;
  padding: 0 var(--ba-space-5);
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--ba-space-4);
}
.ba-brand { display: flex; align-items: center; gap: var(--ba-space-3); min-width: 0; }
.ba-brand-mark {
  width: 28px;
  height: 28px;
  border-radius: var(--ba-r-md);
  corner-shape: var(--ba-corner-shape);
  background: var(--ba-fg);
  color: var(--ba-l2);
  display: grid;
  place-items: center;
  flex-shrink: 0;
  box-shadow: var(--ba-shadow-control);
}
.ba-brand-copy { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.ba-brand-title-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ba-brand-title {
  margin: 0;
  font-family: var(--ba-font-display);
  font-size: 14.5px;
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ba-ver-pill {
  font-family: var(--ba-font-mono);
  font-size: 10.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  padding: 3px 7px;
  border-radius: var(--ba-r-full);
  background: var(--ba-well);
  color: var(--ba-fg-2);
  box-shadow: inset 0 0 0 1px var(--ba-hairline);
  white-space: nowrap;
  flex-shrink: 0;
}
.ba-brand-sub {
  margin: 0;
  font-size: 11.5px;
  color: var(--ba-fg-3);
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ba-topbar-controls { display: flex; align-items: center; gap: var(--ba-space-2); flex-shrink: 0; }
.ba-sep-v { width: 1px; height: 18px; background: var(--ba-hairline-strong); margin: 0 2px; flex-shrink: 0; }

.ba-seg {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  align-items: center;
  padding: 3px;
  height: 32px;
  border-radius: var(--ba-r-md);
  corner-shape: var(--ba-corner-shape);
  background: var(--ba-well);
  box-shadow: inset 0 0 0 1px var(--ba-hairline);
  flex-shrink: 0;
}
.ba-seg--guides { width: 140px; }
.ba-seg--theme { width: 96px; }
.ba-seg--card-guides { width: 132px; height: 28px; padding: 2px; border-radius: var(--ba-r-sm); }
.ba-seg-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--ba-fg-3);
  height: 100%;
  padding: 0 6px;
  border-radius: calc(var(--ba-r-md) - 2px);
  corner-shape: var(--ba-corner-shape);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  white-space: nowrap;
  transition: background-color var(--ba-dur-fast) var(--ba-ease), color var(--ba-dur-fast) var(--ba-ease), box-shadow var(--ba-dur-fast) var(--ba-ease);
}
.ba-seg--card-guides .ba-seg-btn { border-radius: calc(var(--ba-r-sm) - 2px); font-size: 11.5px; }
.ba-seg-btn:hover { color: var(--ba-fg); }
.ba-seg-btn[aria-pressed="true"] { background: var(--ba-l2); color: var(--ba-fg); box-shadow: var(--ba-shadow-thumb); }

.ba-btn {
  appearance: none;
  border: 0;
  height: 32px;
  padding: 0 12px;
  border-radius: var(--ba-r-md);
  corner-shape: var(--ba-corner-shape);
  background: var(--ba-l2);
  color: var(--ba-fg);
  box-shadow: inset 0 0 0 1px var(--ba-hairline-strong), var(--ba-shadow-control);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background-color var(--ba-dur-fast) var(--ba-ease), transform 90ms var(--ba-ease);
}
.ba-btn:hover { background: var(--ba-l1); }
.ba-btn:active { transform: scale(0.98); }
.ba-btn--primary {
  background: var(--ba-primary);
  color: var(--ba-primary-fg);
  box-shadow: inset 0 1px 0 0 rgb(255 255 255 / 0.18), 0 1px 2px 0 rgb(0 0 0 / 0.16);
}
.ba-btn--primary:hover { background: var(--ba-primary-hover); }
.ba-btn--ghost { background: transparent; color: var(--ba-fg-2); box-shadow: none; }
.ba-btn--ghost:hover { background: var(--ba-hover); color: var(--ba-fg); }

.ba-swap { display: inline-grid; align-items: center; justify-items: center; }
.ba-swap > span {
  grid-area: 1 / 1;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  transition: opacity var(--ba-dur-fast) var(--ba-ease);
}
.ba-swap > .ba-swap-alt { opacity: 0; pointer-events: none; }
[data-swapped="true"] .ba-swap > .ba-swap-main { opacity: 0; pointer-events: none; }
[data-swapped="true"] .ba-swap > .ba-swap-alt { opacity: 1; }

.ba-count-pill {
  font-family: var(--ba-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  min-width: 3.4ch;
  text-align: center;
  padding: 2px 6px;
  border-radius: var(--ba-r-full);
  background: rgb(255 255 255 / 0.2);
}

/* 2. Workspace Shell & Compact Left Rail */
.ba-shell {
  width: 100%;
  max-width: var(--ba-max-w);
  margin: 0 auto;
  padding: var(--ba-space-5) var(--ba-space-5) var(--ba-space-6);
  display: grid;
  grid-template-columns: var(--ba-rail-w) minmax(0, 1fr);
  gap: var(--ba-space-5);
  align-items: start;
}
.ba-rail {
  position: sticky;
  top: calc(var(--ba-topbar-h) + var(--ba-space-5));
  max-height: calc(100dvh - var(--ba-topbar-h) - 40px);
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--ba-hairline-strong) transparent;
  display: flex;
  flex-direction: column;
  gap: var(--ba-space-3);
  padding-right: 2px;
}
.ba-rail-panel {
  background: var(--ba-l1);
  border-radius: var(--ba-r-lg);
  corner-shape: var(--ba-corner-shape);
  box-shadow: inset 0 0 0 1px var(--ba-hairline);
  padding: var(--ba-space-3);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ba-rail-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--ba-fg-3);
}
.ba-progress-track { height: 5px; border-radius: var(--ba-r-full); background: var(--ba-well); overflow: hidden; display: flex; }
.ba-progress-seg { height: 100%; transition: width var(--ba-dur-norm) var(--ba-ease); }
.ba-progress-seg.fix { background: var(--ba-ok-solid); }
.ba-progress-seg.partial { background: var(--ba-warn-solid); }
.ba-progress-seg.skip { background: var(--ba-keep-solid); }
.ba-progress-seg.later { background: var(--ba-info-solid); }

.ba-stat-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.ba-stat-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 8px;
  border-radius: var(--ba-r-sm);
  background: var(--ba-l2);
  box-shadow: inset 0 0 0 1px var(--ba-hairline);
  font-size: 12px;
}
.ba-stat-cell--wide { grid-column: 1 / -1; }
.ba-stat-label { display: inline-flex; align-items: center; gap: 6px; color: var(--ba-fg-2); }
.ba-dot { width: 7px; height: 7px; border-radius: var(--ba-r-full); flex-shrink: 0; }
.ba-dot--fix { background: var(--ba-ok-solid); }
.ba-dot--partial { background: var(--ba-warn-solid); }
.ba-dot--skip { background: var(--ba-keep-solid); }
.ba-dot--later { background: var(--ba-info-solid); }
.ba-dot--unset { background: var(--ba-fg-3); opacity: 0.4; }
.ba-stat-num {
  font-family: var(--ba-font-mono);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  min-width: 2ch;
  text-align: right;
  color: var(--ba-fg);
}
.ba-rail-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.ba-rail-actions .ba-btn { height: 28px; padding: 0 8px; font-size: 11.5px; width: 100%; }

.ba-search { position: relative; display: flex; align-items: center; }
.ba-search svg { position: absolute; left: 9px; color: var(--ba-fg-3); pointer-events: none; }
.ba-search input {
  width: 100%;
  height: 30px;
  padding: 0 26px 0 28px;
  border: 0;
  border-radius: var(--ba-r-sm);
  background: var(--ba-l2);
  box-shadow: inset 0 0 0 1px var(--ba-hairline-strong);
  font-size: 12px;
  color: var(--ba-fg);
}
.ba-search input::placeholder { color: var(--ba-fg-3); }
.ba-search-kbd {
  position: absolute;
  right: 6px;
  font-family: var(--ba-font-mono);
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--ba-well);
  color: var(--ba-fg-3);
  pointer-events: none;
}
.ba-select-row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.ba-select {
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--ba-r-sm);
  background: var(--ba-l2);
  box-shadow: inset 0 0 0 1px var(--ba-hairline-strong);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ba-fg-2);
  cursor: pointer;
}
.ba-jump-list { display: flex; flex-direction: column; gap: 2px; }
.ba-jump-link {
  display: grid;
  grid-template-columns: 8px 26px minmax(0, 1fr);
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 7px;
  border-radius: var(--ba-r-sm);
  text-decoration: none;
  color: var(--ba-fg-2);
  font-size: 12px;
  transition: background-color var(--ba-dur-fast) var(--ba-ease), color var(--ba-dur-fast) var(--ba-ease);
}
.ba-jump-link:hover { background: var(--ba-hover); color: var(--ba-fg); }
.ba-jump-link.is-active { background: var(--ba-well); color: var(--ba-fg); }
.ba-jump-link.is-hidden { display: none; }
.ba-jump-id { font-family: var(--ba-font-mono); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--ba-fg-3); }
.ba-jump-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ba-kbd-hints { display: flex; flex-wrap: wrap; gap: 6px 10px; font-size: 11px; color: var(--ba-fg-3); }
.ba-kbd-hints kbd {
  font-family: var(--ba-font-mono);
  font-size: 10px;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--ba-l2);
  box-shadow: inset 0 0 0 1px var(--ba-hairline-strong);
  color: var(--ba-fg-2);
}

/* 3. Main Column & Cards */
.ba-main { min-width: 0; display: flex; flex-direction: column; gap: var(--ba-space-5); }
.ba-context {
  background: var(--ba-l2);
  border-radius: var(--ba-r-xl);
  corner-shape: var(--ba-corner-shape);
  box-shadow: var(--ba-shadow-card);
  overflow: hidden;
}
.ba-context-summary {
  list-style: none;
  cursor: pointer;
  padding: var(--ba-space-3) var(--ba-space-5);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ba-space-3);
  font-size: 13px;
  font-weight: 500;
  color: var(--ba-fg);
  user-select: none;
}
.ba-context-summary::-webkit-details-marker { display: none; }
.ba-context-summary:hover { background: var(--ba-hover); }
.ba-context-summary-left { display: flex; align-items: center; gap: var(--ba-space-2); min-width: 0; }
.ba-context-chevron { transition: transform var(--ba-dur-norm) var(--ba-ease); color: var(--ba-fg-3); }
.ba-context[open] .ba-context-chevron { transform: rotate(90deg); }
.ba-principles-grid {
  padding: var(--ba-space-4) var(--ba-space-5);
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--ba-space-3);
  border-top: 1px solid var(--ba-hairline);
}
.ba-principle {
  background: var(--ba-l1);
  border-radius: var(--ba-r-lg);
  corner-shape: var(--ba-corner-shape);
  box-shadow: inset 0 0 0 1px var(--ba-hairline);
  padding: var(--ba-space-3) var(--ba-space-4);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ba-principle-head { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; }
.ba-principle-num {
  font-family: var(--ba-font-mono);
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--ba-r-xs);
  background: var(--ba-fg);
  color: var(--ba-l2);
}
.ba-principle p { margin: 0; font-size: 12.5px; color: var(--ba-fg-2); text-wrap: pretty; }

.ba-mobile-bar {
  display: none;
  background: var(--ba-l2);
  border-radius: var(--ba-r-lg);
  box-shadow: var(--ba-shadow-card);
  padding: var(--ba-space-3);
  gap: var(--ba-space-2);
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
}
.ba-list { display: flex; flex-direction: column; gap: var(--ba-space-5); }
.ba-empty {
  display: none;
  background: var(--ba-l2);
  border-radius: var(--ba-r-xl);
  box-shadow: var(--ba-shadow-card);
  padding: var(--ba-space-8);
  text-align: center;
  color: var(--ba-fg-2);
}
.ba-empty.is-visible { display: flex; flex-direction: column; align-items: center; gap: var(--ba-space-3); }

.ba-card {
  background: var(--ba-l2);
  border-radius: var(--ba-r-xl);
  corner-shape: var(--ba-corner-shape);
  box-shadow: var(--ba-shadow-card);
  overflow: hidden;
  scroll-margin-top: calc(var(--ba-topbar-h) + var(--ba-space-4));
  transition: box-shadow var(--ba-dur-norm) var(--ba-ease);
}
.ba-card.is-hidden { display: none; }
.ba-card.is-focused { box-shadow: inset 0 0 0 1.5px var(--ba-primary), var(--ba-shadow-card); }
.ba-card[data-decision="fix"] { box-shadow: inset 0 0 0 1px var(--ba-ok-edge), var(--ba-shadow-card); }
.ba-card[data-decision="partial"] { box-shadow: inset 0 0 0 1px var(--ba-warn-edge), var(--ba-shadow-card); }
.ba-card[data-decision="skip"] { box-shadow: inset 0 0 0 1px var(--ba-keep-edge), var(--ba-shadow-card); }
.ba-card[data-decision="later"] { box-shadow: inset 0 0 0 1px var(--ba-info-edge), var(--ba-shadow-card); }

.ba-card-head {
  padding: var(--ba-space-4) var(--ba-space-5);
  background: var(--ba-l1);
  border-bottom: 1px solid var(--ba-hairline);
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: var(--ba-space-4);
}
.ba-card-meta-col { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.ba-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.ba-id-pill {
  font-family: var(--ba-font-mono);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 2px 7px;
  border-radius: var(--ba-r-sm);
  background: var(--ba-fg);
  color: var(--ba-l2);
  line-height: 1.4;
}
.ba-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--ba-r-full);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1;
  background: var(--ba-l2);
  color: var(--ba-fg-2);
  box-shadow: inset 0 0 0 1px var(--ba-hairline);
  white-space: nowrap;
}
.ba-pill--must { background: var(--ba-ok-tint); color: var(--ba-ok); box-shadow: inset 0 0 0 1px var(--ba-ok-edge); font-weight: 600; }
.ba-pill--should { background: var(--ba-info-tint); color: var(--ba-info); box-shadow: inset 0 0 0 1px var(--ba-info-edge); font-weight: 600; }
.ba-pill--partial { background: var(--ba-warn-tint); color: var(--ba-warn); box-shadow: inset 0 0 0 1px var(--ba-warn-edge); font-weight: 600; }
.ba-pill--keep { background: var(--ba-keep-tint); color: var(--ba-keep); box-shadow: inset 0 0 0 1px var(--ba-keep-edge); font-weight: 600; }
.ba-card-title {
  margin: 0;
  font-family: var(--ba-font-display);
  font-size: 15.5px;
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.35;
  color: var(--ba-fg);
  text-wrap: balance;
}
.ba-card-why-line { margin: 0; font-size: 12.5px; color: var(--ba-fg-2); line-height: 1.45; text-wrap: pretty; }

/* Stage & Decision Semantic Highlighting */
.ba-compare { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); border-bottom: 1px solid var(--ba-hairline); }
.ba-pane {
  padding: var(--ba-space-4) var(--ba-space-5);
  display: flex;
  flex-direction: column;
  gap: var(--ba-space-3);
  min-width: 0;
  position: relative;
  transition: background-color var(--ba-dur-norm) var(--ba-ease), box-shadow var(--ba-dur-norm) var(--ba-ease);
}
.ba-pane--before { background: var(--ba-pane-before-bg); border-right: 1px solid var(--ba-hairline); }
.ba-pane--after { background: var(--ba-pane-after-bg); }
.ba-pane-body { display: flex; flex-direction: column; gap: var(--ba-space-3); flex: 1; transition: opacity var(--ba-dur-norm) var(--ba-ease), filter var(--ba-dur-norm) var(--ba-ease); }
.ba-pane-head { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--ba-space-2); min-height: 22px; }
.ba-pane-tag { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; white-space: nowrap; }
.ba-pane--before .ba-pane-tag { color: var(--ba-bad); }
.ba-pane--after .ba-pane-tag { color: var(--ba-ok); }
.ba-pane-caption { font-family: var(--ba-font-mono); font-size: 11px; color: var(--ba-fg-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.ba-outcome-slot { display: inline-grid; align-items: center; justify-items: end; min-width: 72px; height: 20px; }
.ba-outcome-badge {
  grid-area: 1 / 1;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 20px;
  padding: 0 7px;
  border-radius: var(--ba-r-full);
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
  opacity: 0;
  transform: translateY(1px);
  pointer-events: none;
  transition: opacity var(--ba-dur-fast) var(--ba-ease), transform var(--ba-dur-fast) var(--ba-ease);
}
.ba-outcome-badge--adopt { background: var(--ba-ok-solid); color: var(--ba-ok-fg); }
.ba-outcome-badge--replace { background: var(--ba-well-strong); color: var(--ba-fg-3); }
.ba-outcome-badge--keep { background: var(--ba-keep-solid); color: var(--ba-keep-fg); }
.ba-outcome-badge--drop { background: var(--ba-well-strong); color: var(--ba-fg-3); }
.ba-outcome-badge--partial { background: var(--ba-warn-tint); color: var(--ba-warn); box-shadow: inset 0 0 0 1px var(--ba-warn-edge); }
.ba-outcome-badge--later { background: var(--ba-info-tint); color: var(--ba-info); box-shadow: inset 0 0 0 1px var(--ba-info-edge); }

.ba-stage {
  flex: 1;
  min-height: 196px;
  background: var(--ba-stage-bg);
  border-radius: var(--ba-r-lg);
  corner-shape: var(--ba-corner-shape);
  box-shadow: inset 0 0 0 1px var(--ba-hairline);
  padding: var(--ba-space-5);
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  overflow: hidden;
  transition: box-shadow var(--ba-dur-norm) var(--ba-ease);
}

.ba-card[data-decision="fix"] .ba-pane--after { background: var(--ba-pane-chosen-ok); box-shadow: inset 0 2.5px 0 0 var(--ba-ok-solid); }
.ba-card[data-decision="fix"] .ba-pane--after .ba-stage { box-shadow: inset 0 0 0 1.5px var(--ba-ok-edge); }
.ba-card[data-decision="fix"] .ba-pane--after .ba-outcome-badge--adopt { opacity: 1; transform: translateY(0); }
.ba-card[data-decision="fix"] .ba-pane--before .ba-pane-body { opacity: 0.44; filter: saturate(0.35); }
.ba-card[data-decision="fix"] .ba-pane--before .ba-outcome-badge--replace { opacity: 1; transform: translateY(0); }

.ba-card[data-decision="skip"] .ba-pane--before { background: var(--ba-pane-chosen-keep); box-shadow: inset 0 2.5px 0 0 var(--ba-keep-solid); }
.ba-card[data-decision="skip"] .ba-pane--before .ba-stage { box-shadow: inset 0 0 0 1.5px var(--ba-keep-edge); }
.ba-card[data-decision="skip"] .ba-pane--before .ba-outcome-badge--keep { opacity: 1; transform: translateY(0); }
.ba-card[data-decision="skip"] .ba-pane--after .ba-pane-body { opacity: 0.38; filter: saturate(0.28); }
.ba-card[data-decision="skip"] .ba-pane--after .ba-outcome-badge--drop { opacity: 1; transform: translateY(0); }

.ba-card[data-decision="partial"] .ba-pane--before,
.ba-card[data-decision="partial"] .ba-pane--after { box-shadow: inset 0 2.5px 0 0 var(--ba-warn-solid); }
.ba-card[data-decision="partial"] .ba-pane--after .ba-outcome-badge--partial { opacity: 1; transform: translateY(0); }
.ba-card[data-decision="partial"] .ba-note-input { box-shadow: inset 0 0 0 1px var(--ba-warn-edge); }

.ba-card[data-decision="later"] .ba-pane--before,
.ba-card[data-decision="later"] .ba-pane--after { box-shadow: inset 0 2px 0 0 var(--ba-info-solid); }
.ba-card[data-decision="later"] .ba-pane-body { opacity: 0.82; }
.ba-card[data-decision="later"] .ba-pane--after .ba-outcome-badge--later { opacity: 1; transform: translateY(0); }

/* Summary Strip + Progressive Disclosure Drawer */
.ba-summary-strip {
  padding: 10px var(--ba-space-5);
  background: var(--ba-l1);
  border-bottom: 1px solid var(--ba-hairline);
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--ba-space-3);
}
.ba-tradeoff-pills { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; min-width: 0; font-size: 12px; }
.ba-signal { display: inline-flex; align-items: center; gap: 5px; color: var(--ba-fg-2); min-width: 0; }
.ba-signal--gain { color: var(--ba-ok); }
.ba-signal--cost { color: var(--ba-warn); }
.ba-signal strong { font-weight: 600; color: inherit; white-space: nowrap; }
.ba-signal span { color: var(--ba-fg-2); }

.ba-detail-btn {
  appearance: none;
  border: 0;
  height: 28px;
  width: 96px;
  padding: 0 10px;
  border-radius: var(--ba-r-sm);
  corner-shape: var(--ba-corner-shape);
  background: var(--ba-l2);
  color: var(--ba-fg-2);
  box-shadow: inset 0 0 0 1px var(--ba-hairline-strong);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: background-color var(--ba-dur-fast) var(--ba-ease), color var(--ba-dur-fast) var(--ba-ease);
}
.ba-detail-btn:hover { background: var(--ba-hover); color: var(--ba-fg); }

.ba-drawer { display: none; padding: var(--ba-space-4) var(--ba-space-5); background: var(--ba-l1); border-bottom: 1px solid var(--ba-hairline); }
.ba-card[data-expanded="true"] .ba-drawer { display: block; }
.ba-drawer-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--ba-space-3); }
.ba-drawer-box {
  background: var(--ba-l2);
  border-radius: var(--ba-r-lg);
  corner-shape: var(--ba-corner-shape);
  box-shadow: inset 0 0 0 1px var(--ba-hairline);
  padding: var(--ba-space-3) var(--ba-space-4);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ba-drawer-head { display: flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 600; letter-spacing: 0.02em; color: var(--ba-fg); }
.ba-drawer-head--why { color: var(--ba-bad); }
.ba-drawer-head--ai { color: var(--ba-info); }
.ba-drawer-head--tradeoff { color: var(--ba-ok); }
.ba-drawer-head--files { color: var(--ba-fg-2); }
.ba-drawer-box p { margin: 0; font-size: 12.5px; color: var(--ba-fg-2); line-height: 1.55; text-wrap: pretty; }
.ba-tradeoff-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--ba-fg-2); }
.ba-tradeoff-list li { display: grid; grid-template-columns: 16px minmax(0, 1fr); align-items: start; gap: 6px; line-height: 1.45; }
.ba-tradeoff-list li.is-gain svg { color: var(--ba-ok); margin-top: 2px; }
.ba-tradeoff-list li.is-cost svg { color: var(--ba-warn); margin-top: 2px; }
.ba-file-chip-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
.ba-file-path { font-family: var(--ba-font-mono); font-size: 11px; color: var(--ba-fg-3); word-break: break-all; }

/* Fixed Decision Dock (364px, Zero Shift) */
.ba-decision-bar {
  padding: var(--ba-space-3) var(--ba-space-5);
  background: var(--ba-l2);
  display: grid;
  grid-template-columns: 364px minmax(0, 1fr);
  align-items: center;
  gap: var(--ba-space-4);
}
.ba-dec-group {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  width: 364px;
  height: 32px;
  padding: 3px;
  gap: 2px;
  border-radius: var(--ba-r-md);
  corner-shape: var(--ba-corner-shape);
  background: var(--ba-well);
  box-shadow: inset 0 0 0 1px var(--ba-hairline);
  flex-shrink: 0;
}
.ba-dec-btn {
  appearance: none;
  border: 0;
  margin: 0;
  padding: 0;
  height: 100%;
  width: 100%;
  border-radius: calc(var(--ba-r-md) - 2px);
  corner-shape: var(--ba-corner-shape);
  background: transparent;
  color: var(--ba-fg-2);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  white-space: nowrap;
  transition: background-color var(--ba-dur-fast) var(--ba-ease), color var(--ba-dur-fast) var(--ba-ease), box-shadow var(--ba-dur-fast) var(--ba-ease);
}
.ba-dec-btn:hover { color: var(--ba-fg); background: var(--ba-hover); }
.ba-dec-btn[aria-pressed="true"][data-act="fix"] { background: var(--ba-ok-solid); color: var(--ba-ok-fg); box-shadow: inset 0 1px 0 0 rgb(255 255 255 / 0.18), 0 1px 2px rgb(0 0 0 / 0.14); }
.ba-dec-btn[aria-pressed="true"][data-act="partial"] { background: var(--ba-warn-solid); color: var(--ba-warn-fg); box-shadow: inset 0 1px 0 0 rgb(255 255 255 / 0.18), 0 1px 2px rgb(0 0 0 / 0.14); }
.ba-dec-btn[aria-pressed="true"][data-act="skip"] { background: var(--ba-keep-solid); color: var(--ba-keep-fg); box-shadow: inset 0 1px 0 0 rgb(255 255 255 / 0.16), 0 1px 2px rgb(0 0 0 / 0.14); }
.ba-dec-btn[aria-pressed="true"][data-act="later"] { background: var(--ba-info-solid); color: var(--ba-info-fg); box-shadow: inset 0 1px 0 0 rgb(255 255 255 / 0.18), 0 1px 2px rgb(0 0 0 / 0.14); }
.ba-note-input {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--ba-r-md);
  corner-shape: var(--ba-corner-shape);
  background: var(--ba-l1);
  box-shadow: inset 0 0 0 1px var(--ba-hairline-strong);
  font-size: 12.5px;
  color: var(--ba-fg);
  transition: background-color var(--ba-dur-fast) var(--ba-ease), box-shadow var(--ba-dur-fast) var(--ba-ease);
}
.ba-note-input::placeholder { color: var(--ba-fg-3); }
.ba-note-input:focus { outline: none; background: var(--ba-l2); box-shadow: inset 0 0 0 1.5px var(--ba-primary); }

/* 4. Multi-Stage Visual Primitives (UI / Code / Diff / Metrics / Copy / Image / SVG) */
.v-card {
  width: 100%;
  max-width: 392px;
  background: var(--ba-l2);
  border-radius: var(--ba-r-lg);
  corner-shape: var(--ba-corner-shape);
  box-shadow: var(--ba-shadow-card);
  position: relative;
  font-size: 12px;
  color: var(--ba-fg);
}
.v-island {
  width: 100%;
  max-width: 400px;
  background: var(--ba-l1);
  border-radius: var(--ba-r-lg);
  corner-shape: var(--ba-corner-shape);
  box-shadow: inset 0 0 0 1px var(--ba-hairline-strong);
  position: relative;
  color: var(--ba-fg);
}
.v-well { background: var(--ba-well); border-radius: var(--ba-r-md); box-shadow: inset 0 0 0 1px var(--ba-hairline); padding: 10px 12px; font-size: 12px; color: var(--ba-fg-2); }
.v-input { background: var(--ba-l2); border-radius: var(--ba-r-md); box-shadow: inset 0 0 0 1px var(--ba-input-border); padding: 6px 10px; font-size: 12px; color: var(--ba-fg-2); }
.v-title { font-weight: 600; font-size: 13.5px; line-height: 1.3; color: var(--ba-fg); }
.v-muted { font-size: 12px; line-height: 1.4; color: var(--ba-fg-3); }
.v-rule { height: 1px; background: var(--ba-hairline); width: 100%; }
.v-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--ba-r-sm);
  font-size: 12px;
  font-weight: 500;
  background: var(--ba-l2);
  color: var(--ba-fg);
  box-shadow: inset 0 0 0 1px var(--ba-hairline-strong), var(--ba-shadow-control);
}
.v-btn--primary { background: var(--ba-primary); color: var(--ba-primary-fg); box-shadow: inset 0 1px 0 0 rgb(255 255 255 / 0.18); }
.v-force-dark { background: hsl(0 0% 10%); color: hsl(0 0% 93%); border-radius: var(--ba-r-lg); box-shadow: inset 0 0 0 1px hsl(0 0% 20%); padding: 14px; width: 100%; max-width: 392px; }
.v-force-light { background: hsl(0 0% 100%); color: hsl(0 0% 10%); border-radius: var(--ba-r-lg); box-shadow: inset 0 0 0 1px hsl(0 0% 88%); padding: 14px; width: 100%; max-width: 392px; }

.v-gap-y {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--ba-font-mono);
  font-size: 9.5px;
  font-weight: 700;
  line-height: 1;
  position: relative;
  flex-shrink: 0;
  overflow: visible;
  transition: background var(--ba-dur-fast) var(--ba-ease), box-shadow var(--ba-dur-fast) var(--ba-ease);
}
.v-gap-y > span { background: var(--ba-guide-bad-pill); padding: 1px 5px; border-radius: 3px; white-space: nowrap; transition: opacity var(--ba-dur-fast) var(--ba-ease); }
.v-gap-y.bad { background: repeating-linear-gradient(45deg, var(--ba-guide-bad-fill), var(--ba-guide-bad-fill) 4px, var(--ba-guide-bad-stripe) 4px, var(--ba-guide-bad-stripe) 8px); color: var(--ba-guide-bad-ink); box-shadow: inset 0 1px 0 var(--ba-guide-bad-line), inset 0 -1px 0 var(--ba-guide-bad-line); }
.v-gap-y.ok { background: repeating-linear-gradient(45deg, var(--ba-guide-ok-fill), var(--ba-guide-ok-fill) 4px, var(--ba-guide-ok-stripe) 4px, var(--ba-guide-ok-stripe) 8px); color: var(--ba-guide-ok-ink); box-shadow: inset 0 1px 0 var(--ba-guide-ok-line), inset 0 -1px 0 var(--ba-guide-ok-line); }
.v-gap-y.ok > span { background: var(--ba-guide-ok-pill); }

.v-pad-tag { position: absolute; font-family: var(--ba-font-mono); font-size: 9.5px; font-weight: 700; padding: 1px 5px; border-radius: 3px; line-height: 1.25; pointer-events: none; z-index: 2; transition: opacity var(--ba-dur-fast) var(--ba-ease); }
.v-pad-tag.bad { background: var(--ba-bad-tint); color: var(--ba-bad); box-shadow: inset 0 0 0 1px var(--ba-bad-edge); }
.v-pad-tag.ok { background: var(--ba-ok-tint); color: var(--ba-ok); box-shadow: inset 0 0 0 1px var(--ba-ok-edge); }

.v-guide-pin { display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 4px; font-family: var(--ba-font-mono); font-size: 10px; font-weight: 700; white-space: nowrap; transition: opacity var(--ba-dur-fast) var(--ba-ease); }
.v-guide-pin.bad { background: var(--ba-bad-tint); color: var(--ba-bad); box-shadow: inset 0 0 0 1px var(--ba-bad-edge); }
.v-guide-pin.ok { background: var(--ba-ok-tint); color: var(--ba-ok); box-shadow: inset 0 0 0 1px var(--ba-ok-edge); }
.v-debug-ring { position: relative; transition: outline-color var(--ba-dur-fast) var(--ba-ease); }
.v-debug-ring.bad { outline: 1.5px dashed var(--ba-guide-bad-line); outline-offset: -1px; }
.v-debug-ring.ok { outline: 1.5px dashed var(--ba-guide-ok-line); outline-offset: -1px; }

.ba-card[data-guides="off"] .v-gap-y { background: transparent !important; box-shadow: none !important; }
.ba-card[data-guides="off"] .v-gap-y > span,
.ba-card[data-guides="off"] .v-pad-tag,
.ba-card[data-guides="off"] .v-guide-pin,
.ba-card[data-guides="off"] [data-ba-guide] { opacity: 0 !important; pointer-events: none; }
.ba-card[data-guides="off"] .v-debug-ring { outline-color: transparent !important; }
.ba-card[data-guides="off"] .v-clip-line { border-left-color: transparent !important; }

.v-code { font-family: var(--ba-font-mono); font-size: 12px; line-height: 1.7; white-space: pre; overflow-x: auto; }
.v-code-box {
  width: 100%;
  background: var(--ba-l2);
  border-radius: var(--ba-r-lg);
  box-shadow: var(--ba-shadow-card);
  overflow: hidden;
  font-family: var(--ba-font-mono);
  font-size: 11.5px;
}
.v-code-head {
  padding: 6px 10px;
  background: var(--ba-l1);
  border-bottom: 1px solid var(--ba-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 10.5px;
  color: var(--ba-fg-3);
}
.v-code-lang { text-transform: uppercase; letter-spacing: 0.04em; font-weight: 600; }
.v-code-body { overflow-x: auto; padding: 8px 0; }
.v-code-row { display: grid; grid-template-columns: 36px minmax(0, 1fr); line-height: 1.6; padding-right: 12px; white-space: pre; }
.v-code-row.is-add { background: var(--ba-ok-tint); color: var(--ba-ok); }
.v-code-row.is-del { background: var(--ba-bad-tint); color: var(--ba-bad); }
.v-code-row.is-hunk { background: var(--ba-info-tint); color: var(--ba-info); }
.v-code-ln { text-align: right; padding-right: 10px; color: var(--ba-fg-3); user-select: none; font-variant-numeric: tabular-nums; }
.v-code-txt { color: inherit; }

.v-metrics {
  width: 100%;
  max-width: 420px;
  background: var(--ba-l2);
  border-radius: var(--ba-r-lg);
  box-shadow: var(--ba-shadow-card);
  overflow: hidden;
}
.v-metric-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ba-hairline);
  font-size: 12.5px;
}
.v-metric-row:last-child { border-bottom: 0; }
.v-metric-label { color: var(--ba-fg-2); }
.v-metric-val-wrap { display: inline-flex; align-items: center; gap: 8px; font-family: var(--ba-font-mono); font-variant-numeric: tabular-nums; }
.v-metric-val { font-weight: 600; color: var(--ba-fg); }
.v-metric-val.is-ok { color: var(--ba-ok); }
.v-metric-val.is-bad { color: var(--ba-bad); }
.v-metric-val.is-warn { color: var(--ba-warn); }
.v-metric-val.is-info { color: var(--ba-info); }
.v-metric-delta { font-size: 10.5px; font-weight: 600; padding: 1px 6px; border-radius: var(--ba-r-full); background: var(--ba-well); color: var(--ba-fg-2); }
.v-metric-delta.is-ok { background: var(--ba-ok-tint); color: var(--ba-ok); }
.v-metric-delta.is-bad { background: var(--ba-bad-tint); color: var(--ba-bad); }
.v-metric-delta.is-warn { background: var(--ba-warn-tint); color: var(--ba-warn); }
.v-metric-delta.is-info { background: var(--ba-info-tint); color: var(--ba-info); }

.v-copy-card {
  width: 100%;
  max-width: 420px;
  background: var(--ba-l2);
  border-radius: var(--ba-r-lg);
  box-shadow: var(--ba-shadow-card);
  padding: 14px 16px;
  font-size: 13px;
  line-height: 1.65;
  color: var(--ba-fg);
}
.v-copy-card p { margin: 0 0 8px; text-wrap: pretty; }
.v-copy-card p:last-child { margin-bottom: 0; }
.v-copy-add { background: var(--ba-ok-tint); color: var(--ba-ok); padding: 1px 4px; border-radius: 4px; font-weight: 500; }
.v-copy-del { background: var(--ba-bad-tint); color: var(--ba-bad); padding: 1px 4px; border-radius: 4px; text-decoration: line-through; }

.v-img-frame {
  margin: 0;
  width: 100%;
  border-radius: var(--ba-r-md);
  overflow: hidden;
  box-shadow: inset 0 0 0 1px var(--ba-hairline-strong), 0 2px 8px rgb(0 0 0 / 0.08);
  background: var(--ba-l2);
}
.v-img-frame img { display: block; width: 100%; height: auto; max-height: 360px; object-fit: contain; }
.v-svg-frame { width: 100%; display: flex; align-items: center; justify-content: center; }
.v-svg-frame svg { max-width: 100%; height: auto; display: block; }

.v-mobile-hdr { width: 100%; max-width: 312px; background: var(--ba-l2); border-radius: var(--ba-r-lg); box-shadow: var(--ba-shadow-card); padding: 8px 10px; display: flex; align-items: center; gap: 8px; }
.v-mobile-ico { width: 28px; height: 28px; border-radius: var(--ba-r-sm); background: var(--ba-l1); box-shadow: inset 0 0 0 1px var(--ba-hairline-strong); display: grid; place-items: center; flex-shrink: 0; color: var(--ba-fg-2); }

/* 5. Export Sheet Dialog + Open-Source Footer Colophon + Toast */
dialog.ba-sheet {
  padding: 0;
  border: 0;
  border-radius: var(--ba-r-xl);
  corner-shape: var(--ba-corner-shape);
  background: var(--ba-l2);
  color: var(--ba-fg);
  box-shadow: inset 0 0 0 1px var(--ba-hairline-strong), var(--ba-shadow-modal);
  width: min(680px, calc(100vw - 32px));
  max-height: calc(100dvh - 48px);
  overflow: hidden;
}
dialog.ba-sheet::backdrop { background: var(--ba-scrim); }
.ba-sheet-wrap { display: flex; flex-direction: column; max-height: calc(100dvh - 48px); }
.ba-sheet-head { padding: var(--ba-space-4) var(--ba-space-5); background: var(--ba-l1); border-bottom: 1px solid var(--ba-hairline); display: flex; align-items: center; justify-content: space-between; gap: var(--ba-space-3); }
.ba-sheet-head h2 { margin: 0; font-family: var(--ba-font-display); font-size: 15px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.ba-sheet-body { padding: var(--ba-space-4) var(--ba-space-5); display: flex; flex-direction: column; gap: var(--ba-space-3); overflow-y: auto; }
.ba-sheet-desc { margin: 0; font-size: 12.5px; color: var(--ba-fg-2); }
.ba-sheet-pre {
  width: 100%;
  min-height: 260px;
  max-height: 52dvh;
  padding: var(--ba-space-3) var(--ba-space-4);
  border: 0;
  border-radius: var(--ba-r-lg);
  background: var(--ba-l1);
  box-shadow: inset 0 0 0 1px var(--ba-hairline-strong);
  font-family: var(--ba-font-mono);
  font-size: 12px;
  line-height: 1.55;
  color: var(--ba-fg);
  resize: vertical;
}
.ba-sheet-foot { padding: var(--ba-space-3) var(--ba-space-5); background: var(--ba-l1); border-top: 1px solid var(--ba-hairline); display: flex; align-items: center; justify-content: flex-end; gap: var(--ba-space-2); }

.ba-bottom-bar {
  background: var(--ba-l2);
  border-radius: var(--ba-r-xl);
  corner-shape: var(--ba-corner-shape);
  box-shadow: var(--ba-shadow-card);
  padding: var(--ba-space-4) var(--ba-space-5);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--ba-space-3) var(--ba-space-4);
}
.ba-bottom-copy { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.ba-bottom-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: var(--ba-font-display);
  font-size: 14px;
  font-weight: 600;
  color: var(--ba-fg);
}
.ba-bottom-sub { margin: 0; font-size: 12px; color: var(--ba-fg-3); }
.ba-bottom-actions { display: flex; align-items: center; gap: var(--ba-space-2); flex-shrink: 0; }

.ba-colophon {
  margin-top: 0;
  padding: var(--ba-space-3) var(--ba-space-1) 0;
  border-top: 1px solid var(--ba-hairline);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--ba-space-2) var(--ba-space-4);
  font-size: 11.5px;
  color: var(--ba-fg-3);
  font-family: var(--ba-font-mono);
}
.ba-colophon-group { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ba-colophon-brand { display: inline-flex; align-items: center; gap: 6px; color: var(--ba-fg-2); font-weight: 600; }
.ba-colophon-sep { opacity: 0.45; }
.ba-colophon-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ba-fg-2);
  text-decoration: none;
  padding: 2px 6px;
  border-radius: var(--ba-r-sm);
  transition: background-color var(--ba-dur-fast) var(--ba-ease), color var(--ba-dur-fast) var(--ba-ease);
}
.ba-colophon-link:hover { background: var(--ba-hover); color: var(--ba-fg); }

.ba-toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translate(-50%, 10px);
  opacity: 0;
  pointer-events: none;
  z-index: 60;
  background: var(--ba-fg);
  color: var(--ba-l2);
  padding: 8px 14px;
  border-radius: var(--ba-r-full);
  font-size: 12.5px;
  font-weight: 500;
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.22);
  transition: opacity var(--ba-dur-norm) var(--ba-ease), transform var(--ba-dur-norm) var(--ba-ease);
}
.ba-toast.is-show { opacity: 1; transform: translate(-50%, 0); }

/* 6. Responsive & Print */
@media (max-width: 1080px) {
  .ba-shell { grid-template-columns: minmax(0, 1fr); padding: var(--ba-space-4) var(--ba-space-4) var(--ba-space-6); }
  .ba-rail { display: none; }
  .ba-mobile-bar { display: flex; }
}
@media (max-width: 860px) {
  .ba-compare { grid-template-columns: minmax(0, 1fr); }
  .ba-pane--before { border-right: 0; border-bottom: 1px solid var(--ba-hairline); }
  .ba-drawer-grid { grid-template-columns: minmax(0, 1fr); }
  .ba-decision-bar { grid-template-columns: minmax(0, 1fr); gap: var(--ba-space-2); }
  .ba-dec-group { width: 100%; }
}
@media (max-width: 640px) {
  .ba-topbar-inner { padding: 0 var(--ba-space-3); gap: var(--ba-space-2); }
  .ba-brand-sub, .ba-ver-pill, .ba-seg--guides, .ba-sep-v, .ba-btn--hide-xs, #contextBadge { display: none; }
  .ba-btn--primary { padding: 0 10px; gap: 5px; }
  .ba-card-head { grid-template-columns: minmax(0, 1fr); gap: var(--ba-space-3); }
  .ba-summary-strip { grid-template-columns: minmax(0, 1fr); gap: var(--ba-space-2); }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
}
@media print {
  .ba-topbar, .ba-rail, .ba-mobile-bar, .ba-decision-bar, .ba-bottom-bar, .ba-seg--card-guides, .ba-detail-btn, .ba-toast { display: none !important; }
  .ba-shell { display: block; padding: 0; }
  .ba-card { break-inside: avoid; box-shadow: none; border: 1px solid #d4d4d4; margin-bottom: 16px; }
  .ba-drawer { display: block !important; }
}`;
function buildClientScript() {
  return `(() => {
  const PAYLOAD = JSON.parse(document.getElementById("ba-data").textContent);
  const DATA = PAYLOAD.spec;
  const UI = PAYLOAD.ui;
  const STORAGE_KEY = "ba-state:" + DATA.meta.id;

  const ICONS = {
    check: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8.4 6.4 11.6 12.8 4.8"/></svg>',
    partial: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 2.5v11"/><path d="M8 5.2 11.8 9M8 8.2 11 11.2"/></svg>',
    keep: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8"/></svg>',
    later: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2.1 1.3"/></svg>',
    sparkles: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2 9.4 6.6 13.8 8 9.4 9.4 8 13.8 6.6 9.4 2.2 8 6.6 6.6 8 2.2Z"/></svg>',
    arrowUp: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 11.5 11.5 4.5M6 4.5h5.5V10"/></svg>',
    shield: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2 12.8 4v3.8c0 3-2 5.2-4.8 6-2.8-.8-4.8-3-4.8-6V4L8 2.2Z"/><path d="M5.8 8.1 7.3 9.6 10.4 6.4"/></svg>',
    alert: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.6"/><path d="M8 5.2v3.3M8 10.8h.01"/></svg>',
    checkCircle: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.6"/><path d="M5.6 8.2 7.2 9.8 10.6 6.3"/></svg>',
    gain: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 11 6.2 7.3l2.6 2.5L13.5 5M10 5h3.5v3.5"/></svg>',
    cost: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.6 13.6 12.6H2.4L8 2.6Z"/><path d="M8 6.5v2.8M8 11h.01"/></svg>',
    scale: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v11M4.5 13.5h7M3 5.5h10M4.5 5.5 2.5 9.5h4l-2-4ZM11.5 5.5l-2 4h4l-2-4Z"/></svg>',
    fileCode: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.2h5.2L12.5 5.5v8.3H4V2.2Z"/><path d="M9 2.2v3.5h3.5M6.8 8.4 5.6 9.6l1.2 1.2M9.2 8.4l1.2 1.2-1.2 1.2"/></svg>',
    ruler: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5h11M2.5 11h11M5.5 5v2M8 5v3M10.5 5v2"/></svg>',
    eye: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8s2.3-4 6-4 6 4 6 4-2.3 4-6 4-6-4-6-4Z"/><circle cx="8" cy="8" r="1.7"/></svg>',
    chevDown: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 6.2 8 10l3.8-3.8"/></svg>',
    chevUp: '<svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 9.8 8 6l3.8 3.8"/></svg>'
  };

  const REC_ICON = {
    must: ICONS.sparkles,
    should: ICONS.arrowUp,
    partial: ICONS.partial,
    keep: ICONS.shield
  };

  const esc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const state = {
    decisions: {},
    notes: {},
    guidesOff: {},
    expanded: {},
    group: "all",
    rec: "all",
    query: "",
    focusedId: null
  };

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved) {
      if (saved.decisions) state.decisions = saved.decisions;
      if (saved.notes) state.notes = saved.notes;
      if (saved.guidesOff) state.guidesOff = saved.guidesOff;
      if (saved.expanded) state.expanded = saved.expanded;
    }
  } catch {}

  const save = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        decisions: state.decisions,
        notes: state.notes,
        guidesOff: state.guidesOff,
        expanded: state.expanded
      }));
    } catch {}
  };

  const mediaDark = window.matchMedia("(prefers-color-scheme: dark)");
  function applyTheme(pref, persist) {
    const resolved = pref === "auto" ? (mediaDark.matches ? "dark" : "light") : pref;
    document.documentElement.dataset.themePref = pref;
    document.documentElement.dataset.mode = resolved;
    document.querySelectorAll("[data-theme-set]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.themeSet === pref));
    });
    if (persist) {
      try { localStorage.setItem("ba-theme-pref", pref); } catch {}
    }
  }
  mediaDark.addEventListener("change", () => {
    if (document.documentElement.dataset.themePref === "auto") applyTheme("auto", false);
  });
  document.querySelectorAll("[data-theme-set]").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.themeSet, true));
  });
  applyTheme(document.documentElement.dataset.themePref || "auto", false);

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-show"), 1800);
  }

  const groupLabelMap = Object.fromEntries(DATA.meta.groups.map((g) => [g.id, g.label]));
  document.getElementById("groupSelect").innerHTML = [
    '<option value="all">' + esc(UI.allGroups) + " (" + DATA.items.length + ")</option>",
    ...DATA.meta.groups.map((g) => {
      const cnt = DATA.items.filter((i) => i.group === g.id).length;
      return '<option value="' + esc(g.id) + '">' + esc(g.label) + " (" + cnt + ")</option>";
    })
  ].join("");

  const recLevels = ["must", "should", "partial", "keep"];
  document.getElementById("recSelect").innerHTML = [
    '<option value="all">' + esc(UI.allRecs) + " (" + DATA.items.length + ")</option>",
    ...recLevels.map((lvl) => {
      const cnt = DATA.items.filter((i) => i.rec.level === lvl).length;
      return '<option value="' + lvl + '">' + esc(UI.recShortLabels[lvl]) + " (" + cnt + ")</option>";
    })
  ].join("");

  document.getElementById("jumpList").innerHTML = DATA.items.map((it) =>
    '<a class="ba-jump-link" href="#item-' + esc(it.id) + '" data-jump="' + esc(it.id) + '">' +
      '<span class="ba-dot ba-dot--unset" data-jump-dot="' + esc(it.id) + '"></span>' +
      '<span class="ba-jump-id">#' + esc(it.id) + "</span>" +
      '<span class="ba-jump-title">' + esc(it.title) + "</span>" +
    "</a>"
  ).join("");

  /* Mount ALL cards ONCE — surgical DOM attribute updates only, 0px layout shift */
  document.getElementById("itemList").innerHTML = DATA.items.map((it) => {
    const hasCardGuides = !!(it.before.hasGuides || it.after.hasGuides);
    const guideControl = hasCardGuides
      ? '<div class="ba-seg ba-seg--card-guides" role="group" aria-label="#' + esc(it.id) + '">' +
          '<button type="button" class="ba-seg-btn" data-card-guide="on" aria-pressed="true">' + ICONS.ruler + "<span>" + esc(UI.guidesOn) + "</span></button>" +
          '<button type="button" class="ba-seg-btn" data-card-guide="off" aria-pressed="false">' + ICONS.eye + "<span>" + esc(UI.guidesOff) + "</span></button>" +
        "</div>"
      : "";
    const tagPills = (it.tags || []).map((t) => '<span class="ba-pill">' + esc(t) + "</span>").join("");
    const gainItems = (it.tradeoff.gains || []).map((g) => '<li class="is-gain">' + ICONS.gain + "<span>" + esc(g) + "</span></li>").join("");
    const costItems = (it.tradeoff.costs || []).map((c) => '<li class="is-cost">' + ICONS.cost + "<span>" + esc(c) + "</span></li>").join("");
    const gainPill = it.tradeoff.gainShort
      ? '<span class="ba-signal ba-signal--gain">' + ICONS.gain + "<strong>" + esc(UI.gainLabel) + "</strong><span>" + esc(it.tradeoff.gainShort) + "</span></span>"
      : "";
    const costPill = it.tradeoff.costShort
      ? '<span class="ba-signal ba-signal--cost">' + ICONS.cost + "<strong>" + esc(UI.costLabel) + "</strong><span>" + esc(it.tradeoff.costShort) + "</span></span>"
      : "";
    const locHtml = it.location ? '<div class="ba-file-path">' + esc(it.location) + "</div>" : "";
    const recShortHeading = UI.recShortLabels[it.rec.level] || it.rec.level;

    return (
      '<article class="ba-card" id="item-' + esc(it.id) + '" data-id="' + esc(it.id) + '" data-guides="on" data-decision="" data-expanded="false">' +
        '<div class="ba-card-head">' +
          '<div class="ba-card-meta-col">' +
            '<div class="ba-badges">' +
              '<span class="ba-id-pill">#' + esc(it.id) + "</span>" +
              '<span class="ba-pill ba-pill--' + esc(it.rec.level) + '">' + (REC_ICON[it.rec.level] || "") + "<span>" + esc(it.rec.label) + "</span></span>" +
              '<span class="ba-pill">' + esc(groupLabelMap[it.group] || it.group) + "</span>" +
            "</div>" +
            '<h2 class="ba-card-title">' + esc(it.title) + "</h2>" +
            '<p class="ba-card-why-line">' + esc(it.whyShort) + "</p>" +
          "</div>" +
          guideControl +
        "</div>" +
        '<div class="ba-compare">' +
          '<div class="ba-pane ba-pane--before">' +
            '<div class="ba-pane-head">' +
              '<span class="ba-pane-tag">' + ICONS.alert + "<span>" + esc(UI.beforeLabel) + "</span></span>" +
              '<span class="ba-pane-caption" title="' + esc(it.before.caption) + '">' + esc(it.before.caption) + "</span>" +
              '<span class="ba-outcome-slot" aria-hidden="true">' +
                '<span class="ba-outcome-badge ba-outcome-badge--replace">' + esc(UI.outcomeReplace) + "</span>" +
                '<span class="ba-outcome-badge ba-outcome-badge--keep">' + ICONS.shield + "<span>" + esc(UI.outcomeKeep) + "</span></span>" +
              "</span>" +
            "</div>" +
            '<div class="ba-pane-body"><div class="ba-stage">' + it.before.html + "</div></div>" +
          "</div>" +
          '<div class="ba-pane ba-pane--after">' +
            '<div class="ba-pane-head">' +
              '<span class="ba-pane-tag">' + ICONS.checkCircle + "<span>" + esc(UI.afterLabel) + "</span></span>" +
              '<span class="ba-pane-caption" title="' + esc(it.after.caption) + '">' + esc(it.after.caption) + "</span>" +
              '<span class="ba-outcome-slot" aria-hidden="true">' +
                '<span class="ba-outcome-badge ba-outcome-badge--adopt">' + ICONS.check + "<span>" + esc(UI.outcomeAdopt) + "</span></span>" +
                '<span class="ba-outcome-badge ba-outcome-badge--drop">' + esc(UI.outcomeDrop) + "</span>" +
                '<span class="ba-outcome-badge ba-outcome-badge--partial">' + esc(UI.outcomePartial) + "</span>" +
                '<span class="ba-outcome-badge ba-outcome-badge--later">' + esc(UI.outcomeLater) + "</span>" +
              "</span>" +
            "</div>" +
            '<div class="ba-pane-body"><div class="ba-stage">' + it.after.html + "</div></div>" +
          "</div>" +
        "</div>" +
        '<div class="ba-summary-strip">' +
          '<div class="ba-tradeoff-pills">' + gainPill + costPill + "</div>" +
          '<button type="button" class="ba-detail-btn" data-toggle-detail="' + esc(it.id) + '" aria-expanded="false" data-swapped="false">' +
            '<span class="ba-swap">' +
              '<span class="ba-swap-main"><span>' + esc(UI.expandDetails) + "</span>" + ICONS.chevDown + "</span>" +
              '<span class="ba-swap-alt"><span>' + esc(UI.collapseDetails) + "</span>" + ICONS.chevUp + "</span>" +
            "</span>" +
          "</button>" +
        "</div>" +
        '<div class="ba-drawer" id="drawer-' + esc(it.id) + '">' +
          '<div class="ba-drawer-grid">' +
            '<div class="ba-drawer-box">' +
              '<div class="ba-drawer-head ba-drawer-head--why">' + ICONS.alert + "<span>" + esc(UI.drawerWhy) + "</span></div>" +
              "<p>" + esc(it.whyDetail || it.whyShort) + "</p>" +
            "</div>" +
            '<div class="ba-drawer-box">' +
              '<div class="ba-drawer-head ba-drawer-head--ai">' + ICONS.sparkles + "<span>" + esc(UI.drawerAi) + " · " + esc(recShortHeading) + "</span></div>" +
              "<p>" + esc(it.rec.reason || it.rec.short) + "</p>" +
            "</div>" +
            '<div class="ba-drawer-box">' +
              '<div class="ba-drawer-head ba-drawer-head--tradeoff">' + ICONS.scale + "<span>" + esc(UI.drawerTradeoff) + "</span></div>" +
              '<ul class="ba-tradeoff-list">' + gainItems + costItems + "</ul>" +
            "</div>" +
            '<div class="ba-drawer-box">' +
              '<div class="ba-drawer-head ba-drawer-head--files">' + ICONS.fileCode + "<span>" + esc(UI.drawerFiles) + "</span></div>" +
              "<p>" + esc(it.changes || it.rec.short) + "</p>" +
              locHtml +
              (tagPills ? '<div class="ba-file-chip-row">' + tagPills + "</div>" : "") +
            "</div>" +
          "</div>" +
        "</div>" +
        '<div class="ba-decision-bar">' +
          '<div class="ba-dec-group" role="group" aria-label="#' + esc(it.id) + '">' +
            '<button type="button" class="ba-dec-btn" data-act="fix" aria-pressed="false" title="' + esc(UI.decFixTitle) + '">' + ICONS.check + "<span>" + esc(UI.decFix) + "</span></button>" +
            '<button type="button" class="ba-dec-btn" data-act="partial" aria-pressed="false" title="' + esc(UI.decPartialTitle) + '">' + ICONS.partial + "<span>" + esc(UI.decPartial) + "</span></button>" +
            '<button type="button" class="ba-dec-btn" data-act="skip" aria-pressed="false" title="' + esc(UI.decSkipTitle) + '">' + ICONS.keep + "<span>" + esc(UI.decSkip) + "</span></button>" +
            '<button type="button" class="ba-dec-btn" data-act="later" aria-pressed="false" title="' + esc(UI.decLaterTitle) + '">' + ICONS.later + "<span>" + esc(UI.decLater) + "</span></button>" +
          "</div>" +
          '<input class="ba-note-input" type="text" data-note="' + esc(it.id) + '" value="' + esc(state.notes[it.id] || "") + '" placeholder="' + esc(UI.notePlaceholders[""]) + '" aria-label="#' + esc(it.id) + ' note" />' +
        "</div>" +
      "</article>"
    );
  }).join("");

  function syncCard(id) {
    const card = document.getElementById("item-" + id);
    if (!card) return;
    const dec = state.decisions[id] || "";
    card.dataset.decision = dec;
    card.querySelectorAll(".ba-dec-btn").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.act === dec));
    });
    const noteInput = card.querySelector(".ba-note-input");
    if (noteInput) noteInput.placeholder = UI.notePlaceholders[dec] || UI.notePlaceholders[""];

    const off = !!state.guidesOff[id];
    card.dataset.guides = off ? "off" : "on";
    const gOn = card.querySelector('[data-card-guide="on"]');
    const gOff = card.querySelector('[data-card-guide="off"]');
    if (gOn) gOn.setAttribute("aria-pressed", String(!off));
    if (gOff) gOff.setAttribute("aria-pressed", String(off));

    const open = !!state.expanded[id];
    card.dataset.expanded = String(open);
    const detailBtn = card.querySelector("[data-toggle-detail]");
    if (detailBtn) {
      detailBtn.setAttribute("aria-expanded", String(open));
      detailBtn.dataset.swapped = String(open);
    }
    const dot = document.querySelector('[data-jump-dot="' + id + '"]');
    if (dot) dot.className = "ba-dot ba-dot--" + (dec || "unset");
  }

  function syncFocus() {
    document.querySelectorAll(".ba-card").forEach((el) => {
      el.classList.toggle("is-focused", el.dataset.id === state.focusedId);
    });
    document.querySelectorAll(".ba-jump-link").forEach((el) => {
      el.classList.toggle("is-active", el.dataset.jump === state.focusedId);
    });
  }

  function syncGlobalGuides() {
    const gOn = document.getElementById("globalGuidesOn");
    const gOff = document.getElementById("globalGuidesOff");
    if (!gOn || !gOff) return;
    const allOff = DATA.items.every((it) => !!state.guidesOff[it.id]);
    const allOn = DATA.items.every((it) => !state.guidesOff[it.id]);
    gOn.setAttribute("aria-pressed", String(allOn));
    gOff.setAttribute("aria-pressed", String(allOff));
  }

  function syncStats() {
    let fix = 0, partial = 0, skip = 0, later = 0, unset = 0;
    for (const it of DATA.items) {
      const d = state.decisions[it.id];
      if (d === "fix") fix++;
      else if (d === "partial") partial++;
      else if (d === "skip") skip++;
      else if (d === "later") later++;
      else unset++;
    }
    const total = DATA.items.length || 1;
    const decided = DATA.items.length - unset;
    document.getElementById("cntFix").textContent = fix;
    document.getElementById("cntPartial").textContent = partial;
    document.getElementById("cntSkip").textContent = skip;
    document.getElementById("cntLater").textContent = later;
    document.getElementById("cntUnset").textContent = unset;
    document.getElementById("railProgressText").textContent = decided + " / " + DATA.items.length;
    document.getElementById("topCountPill").textContent = decided + "/" + DATA.items.length;
    document.getElementById("mobileProgress").textContent = decided + "/" + DATA.items.length;
    const bottomCount = document.getElementById("bottomCountPill");
    if (bottomCount) bottomCount.textContent = decided + "/" + DATA.items.length;
    const bottomSummary = document.getElementById("bottomStatsLine");
    if (bottomSummary) {
      bottomSummary.textContent =
        UI.decFix + " " + fix + " · " + UI.decPartial + " " + partial + " · " + UI.decSkip + " " + skip + " · " + UI.decLater + " " + later;
    }
    document.getElementById("barFix").style.width = ((fix / total) * 100) + "%";
    document.getElementById("barPartial").style.width = ((partial / total) * 100) + "%";
    document.getElementById("barSkip").style.width = ((skip / total) * 100) + "%";
    document.getElementById("barLater").style.width = ((later / total) * 100) + "%";
  }

  function syncVisibility() {
    const q = state.query.trim().toLowerCase();
    let visible = 0;
    for (const it of DATA.items) {
      const matchGroup = state.group === "all" || it.group === state.group;
      const matchRec = state.rec === "all" || it.rec.level === state.rec;
      const hay = [it.id, it.title, it.location, (it.tags || []).join(" "), it.whyShort, it.whyDetail, it.changes].join(" ").toLowerCase();
      const show = matchGroup && matchRec && (!q || hay.includes(q));
      document.getElementById("item-" + it.id).classList.toggle("is-hidden", !show);
      document.querySelector('[data-jump="' + it.id + '"]').classList.toggle("is-hidden", !show);
      if (show) visible++;
    }
    document.getElementById("visibleCount").textContent = visible;
    document.getElementById("emptyState").classList.toggle("is-visible", visible === 0);
  }

  function buildMarkdown() {
    const groups = { fix: [], partial: [], skip: [], later: [], unset: [] };
    for (const it of DATA.items) {
      const d = state.decisions[it.id] || "unset";
      const note = (state.notes[it.id] || "").trim();
      const line = "- **#" + it.id + "** [" + (groupLabelMap[it.group] || it.group) + " · " + it.rec.label + "] " + it.title + (note ? " — _" + UI.mdNotePrefix + note + "_" : "");
      groups[d].push(line);
    }
    const sections = [
      "# Re: " + DATA.meta.title,
      "",
      "> Generated with [" + DATA.meta.tool + "](" + DATA.meta.repoUrl + ") \`" + DATA.meta.version + "\` · " + DATA.meta.license,
      "",
      UI.mdStatsLine + ": " + UI.decFix + " " + groups.fix.length + " · " + UI.decPartial + " " + groups.partial.length + " · " + UI.decSkip + " " + groups.skip.length + " · " + UI.decLater + " " + groups.later.length + " · " + UI.decUnset + " " + groups.unset.length,
      "",
      groups.fix.length ? "## " + UI.mdFixHeading + " (" + groups.fix.length + ")\\n" + groups.fix.join("\\n") + "\\n" : "",
      groups.partial.length ? "## " + UI.mdPartialHeading + " (" + groups.partial.length + ")\\n" + groups.partial.join("\\n") + "\\n" : "",
      groups.skip.length ? "## " + UI.mdSkipHeading + " (" + groups.skip.length + ")\\n" + groups.skip.join("\\n") + "\\n" : "",
      groups.later.length ? "## " + UI.mdLaterHeading + " (" + groups.later.length + ")\\n" + groups.later.join("\\n") + "\\n" : "",
      groups.unset.length ? "## " + UI.mdUnsetHeading + " (" + groups.unset.length + ")\\n" + groups.unset.join("\\n") + "\\n" : ""
    ].filter(Boolean);
    return sections.join("\\n").trim() + "\\n";
  }

  const sheet = document.getElementById("exportSheet");
  function openSheet() {
    document.getElementById("exportTextarea").value = buildMarkdown();
    if (!sheet.open) sheet.showModal();
  }

  async function copyWithFeedback(btn, text) {
    try {
      await navigator.clipboard.writeText(text);
      btn.dataset.swapped = "true";
      showToast(UI.toastCopied);
      clearTimeout(btn._t);
      btn._t = setTimeout(() => { btn.dataset.swapped = "false"; }, 1800);
    } catch {
      openSheet();
      document.getElementById("exportTextarea").select();
      showToast(UI.toastClipboardFallback);
    }
  }

  document.getElementById("itemList").addEventListener("click", (e) => {
    const card = e.target.closest(".ba-card");
    if (!card) return;
    const id = card.dataset.id;

    const detailBtn = e.target.closest("[data-toggle-detail]");
    if (detailBtn) {
      state.expanded[id] = !state.expanded[id];
      save();
      syncCard(id);
      return;
    }

    const gBtn = e.target.closest("[data-card-guide]");
    if (gBtn) {
      state.guidesOff[id] = gBtn.dataset.cardGuide === "off";
      save();
      syncCard(id);
      syncGlobalGuides();
      return;
    }

    const dBtn = e.target.closest(".ba-dec-btn");
    if (dBtn) {
      const act = dBtn.dataset.act;
      if (state.decisions[id] === act) delete state.decisions[id];
      else state.decisions[id] = act;
      save();
      syncCard(id);
      syncStats();
    }
  });

  document.getElementById("itemList").addEventListener("input", (e) => {
    const inp = e.target.closest(".ba-note-input");
    if (!inp) return;
    state.notes[inp.dataset.note] = inp.value;
    save();
  });

  const gOnBtn = document.getElementById("globalGuidesOn");
  const gOffBtn = document.getElementById("globalGuidesOff");
  if (gOnBtn && gOffBtn) {
    gOnBtn.addEventListener("click", () => {
      for (const it of DATA.items) state.guidesOff[it.id] = false;
      save();
      for (const it of DATA.items) syncCard(it.id);
      syncGlobalGuides();
      showToast(UI.toastGuidesOn);
    });
    gOffBtn.addEventListener("click", () => {
      for (const it of DATA.items) state.guidesOff[it.id] = true;
      save();
      for (const it of DATA.items) syncCard(it.id);
      syncGlobalGuides();
      showToast(UI.toastGuidesOff);
    });
  }

  function applyRecommendations() {
    const map = { must: "fix", should: "fix", partial: "partial", keep: "skip" };
    for (const it of DATA.items) state.decisions[it.id] = map[it.rec.level];
    save();
    for (const it of DATA.items) syncCard(it.id);
    syncStats();
    showToast(UI.toastAppliedRec);
  }
  document.getElementById("btnApplyRec").addEventListener("click", applyRecommendations);
  document.getElementById("btnApplyRecMobile").addEventListener("click", applyRecommendations);

  document.getElementById("btnReset").addEventListener("click", () => {
    state.decisions = {};
    state.notes = {};
    document.querySelectorAll(".ba-note-input").forEach((el) => { el.value = ""; });
    save();
    for (const it of DATA.items) syncCard(it.id);
    syncStats();
    showToast(UI.toastReset);
  });

  document.getElementById("groupSelect").addEventListener("change", (e) => { state.group = e.target.value; syncVisibility(); });
  document.getElementById("recSelect").addEventListener("change", (e) => { state.rec = e.target.value; syncVisibility(); });
  document.getElementById("searchInput").addEventListener("input", (e) => { state.query = e.target.value; syncVisibility(); });
  document.getElementById("btnClearFilters").addEventListener("click", () => {
    state.group = "all";
    state.rec = "all";
    state.query = "";
    document.getElementById("searchInput").value = "";
    document.getElementById("groupSelect").value = "all";
    document.getElementById("recSelect").value = "all";
    syncVisibility();
  });

  document.getElementById("jumpList").addEventListener("click", (e) => {
    const link = e.target.closest("[data-jump]");
    if (!link) return;
    state.focusedId = link.dataset.jump;
    syncFocus();
  });

  document.getElementById("btnCopyQuick").addEventListener("click", (e) => copyWithFeedback(e.currentTarget, buildMarkdown()));
  document.getElementById("btnCopyBottom").addEventListener("click", (e) => copyWithFeedback(e.currentTarget, buildMarkdown()));
  document.getElementById("btnPreviewSheet").addEventListener("click", openSheet);
  document.getElementById("btnPreviewSheetBottom").addEventListener("click", openSheet);
  document.getElementById("btnPreviewSheetMobile").addEventListener("click", openSheet);
  document.getElementById("btnCloseSheet").addEventListener("click", () => sheet.close());
  sheet.addEventListener("click", (e) => { if (e.target === sheet) sheet.close(); });
  document.getElementById("btnCopySheet").addEventListener("click", (e) => copyWithFeedback(e.currentTarget, document.getElementById("exportTextarea").value));
  document.getElementById("btnDownloadMd").addEventListener("click", () => {
    const blob = new Blob([document.getElementById("exportTextarea").value], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = DATA.meta.id + "-decisions.md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      if (e.key === "Escape") document.activeElement.blur();
      return;
    }
    if (sheet.open) return;
    if (e.key === "/") { e.preventDefault(); document.getElementById("searchInput").focus(); return; }
    if (e.key === "e" || e.key === "E") { e.preventDefault(); openSheet(); return; }

    const visibleIds = DATA.items.map((it) => it.id).filter((id) => !document.getElementById("item-" + id).classList.contains("is-hidden"));
    if (!visibleIds.length) return;
    let idx = state.focusedId ? visibleIds.indexOf(state.focusedId) : -1;
    if (idx === -1) idx = 0;

    if (e.key === "j" || e.key === "J") {
      e.preventDefault();
      const next = state.focusedId ? visibleIds[Math.min(visibleIds.length - 1, idx + 1)] : visibleIds[0];
      state.focusedId = next;
      syncFocus();
      document.getElementById("item-" + next).scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (e.key === "k" || e.key === "K") {
      e.preventDefault();
      const prev = state.focusedId ? visibleIds[Math.max(0, idx - 1)] : visibleIds[0];
      state.focusedId = prev;
      syncFocus();
      document.getElementById("item-" + prev).scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (["1", "2", "3", "4"].includes(e.key)) {
      e.preventDefault();
      const map = { "1": "fix", "2": "partial", "3": "skip", "4": "later" };
      const id = visibleIds[idx];
      const act = map[e.key];
      if (state.decisions[id] === act) delete state.decisions[id];
      else state.decisions[id] = act;
      state.focusedId = id;
      save();
      syncCard(id);
      syncStats();
      syncFocus();
    } else if (e.key === "d" || e.key === "D") {
      e.preventDefault();
      const id = visibleIds[idx];
      state.expanded[id] = !state.expanded[id];
      state.focusedId = id;
      save();
      syncCard(id);
      syncFocus();
    } else if ((e.key === "g" || e.key === "G") && DATA.hasAnyGuides) {
      e.preventDefault();
      const id = visibleIds[idx];
      state.guidesOff[id] = !state.guidesOff[id];
      state.focusedId = id;
      save();
      syncCard(id);
      syncGlobalGuides();
      syncFocus();
    }
  });

  for (const it of DATA.items) syncCard(it.id);
  syncGlobalGuides();
  syncStats();
  syncVisibility();
  syncFocus();
})();`;
}
function renderHtml(spec, opts = {}) {
  const resolved = resolveSpec(spec, opts);
  const ui = getUiStrings(resolved.meta.lang);
  const count = resolved.items.length;
  const globalGuidesHtml = resolved.hasAnyGuides ? `<div class="ba-seg ba-seg--guides" role="group" aria-label="${escapeHtml(ui.guidesAria)}">
        <button type="button" class="ba-seg-btn" id="globalGuidesOn" aria-pressed="true">
          <svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5h11M2.5 11h11M5.5 5v2M8 5v3M10.5 5v2"/></svg>
          <span>${escapeHtml(ui.guidesOn)}</span>
        </button>
        <button type="button" class="ba-seg-btn" id="globalGuidesOff" aria-pressed="false">
          <svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8s2.3-4 6-4 6 4 6 4-2.3 4-6 4-6-4-6-4Z"/><circle cx="8" cy="8" r="1.7"/></svg>
          <span>${escapeHtml(ui.guidesOff)}</span>
        </button>
      </div>` : "";
  const principlesHtml = resolved.meta.principles.length > 0 ? `<details class="ba-context" id="principlesBox">
      <summary class="ba-context-summary">
        <span class="ba-context-summary-left">
          <svg class="ba-ico ba-context-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>
          <span>${escapeHtml(ui.contextTitle)}</span>
        </span>
        <span class="ba-pill" id="contextBadge">${escapeHtml(ui.contextBadge(resolved.meta.principles.length, count))}</span>
      </summary>
      <div class="ba-principles-grid" id="principlesGrid">${resolved.meta.principles.map((p) => `<div class="ba-principle"><div class="ba-principle-head"><span class="ba-principle-num">${escapeHtml(p.num)}</span><span>${escapeHtml(p.title)}</span></div><p>${escapeHtml(p.body)}</p></div>`).join("")}</div>
    </details>` : "";
  const targetChip = resolved.meta.target ? `<span class="ba-colophon-sep" aria-hidden="true">·</span><span>${escapeHtml(ui.targetPrefix)}: ${escapeHtml(resolved.meta.target)}</span>` : "";
  const repoDisplay = resolved.meta.repoUrl.replace(/^https?:\/\//i, "") || REPO_SLUG;
  const kbdGuideHint = resolved.hasAnyGuides ? `<span><kbd>G</kbd> ${escapeHtml(ui.kbdGuides)}</span>` : "";
  const clientPayload = escapeJsonForHtml(JSON.stringify({ spec: resolved, ui }));
  const canonicalSpec = escapeJsonForHtml(JSON.stringify(spec));
  return `<!doctype html>
<html lang="${escapeHtml(ui.htmlLang)}" data-theme-pref="auto">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light dark" />
<meta name="generator" content="${escapeHtml(resolved.meta.tool)} ${escapeHtml(resolved.meta.version)}" />
<title>${escapeHtml(resolved.meta.title)} · ${escapeHtml(resolved.meta.tool)} ${escapeHtml(resolved.meta.version)}</title>
<script>
(() => {
  const key = "ba-theme-pref";
  let pref = "auto";
  try {
    const saved = localStorage.getItem(key);
    if (saved === "light" || saved === "dark" || saved === "auto") pref = saved;
  } catch {}
  const sysDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolved = pref === "auto" ? (sysDark ? "dark" : "light") : pref;
  const root = document.documentElement;
  root.dataset.themePref = pref;
  root.dataset.mode = resolved;
})();
</script>
<style>
${STYLESHEET}
</style>
</head>
<body>

<header class="ba-topbar">
  <div class="ba-topbar-inner">
    <div class="ba-brand">
      <div class="ba-brand-mark" aria-hidden="true">
        <svg class="ba-ico" viewBox="0 0 16 16">
          <rect x="2" y="2.5" width="5" height="11" rx="1.2" />
          <rect x="9" y="2.5" width="5" height="11" rx="1.2" />
        </svg>
      </div>
      <div class="ba-brand-copy">
        <div class="ba-brand-title-row">
          <h1 class="ba-brand-title" id="docTitle">${escapeHtml(resolved.meta.title)}</h1>
          <span class="ba-ver-pill" id="docVersion">${escapeHtml(resolved.meta.version)}</span>
        </div>
        ${resolved.meta.subtitle ? `<p class="ba-brand-sub" id="docSub">${escapeHtml(resolved.meta.subtitle)}</p>` : ""}
      </div>
    </div>

    <div class="ba-topbar-controls">
      ${globalGuidesHtml}

      <div class="ba-seg ba-seg--theme" role="group" aria-label="${escapeHtml(ui.themeAria)}">
        <button type="button" class="ba-seg-btn" data-theme-set="auto" aria-label="${escapeHtml(ui.themeAuto)}" title="${escapeHtml(ui.themeAuto)}" aria-pressed="true">
          <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="8.5" rx="1.5"/><path d="M5.5 13.5h5M8 11v2.5"/></svg>
        </button>
        <button type="button" class="ba-seg-btn" data-theme-set="light" aria-label="${escapeHtml(ui.themeLight)}" title="${escapeHtml(ui.themeLight)}" aria-pressed="false">
          <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1"/></svg>
        </button>
        <button type="button" class="ba-seg-btn" data-theme-set="dark" aria-label="${escapeHtml(ui.themeDark)}" title="${escapeHtml(ui.themeDark)}" aria-pressed="false">
          <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M12.6 9.8A5.2 5.2 0 0 1 6.2 3.4a5.3 5.3 0 1 0 6.4 6.4Z"/></svg>
        </button>
      </div>

      <span class="ba-sep-v" aria-hidden="true"></span>

      <button type="button" class="ba-btn ba-btn--hide-xs" id="btnPreviewSheet">
        <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h10v11H3zM5.5 6h5M5.5 8.5h5M5.5 11h3"/></svg>
        <span>${escapeHtml(ui.previewSummary)}</span>
      </button>

      <button type="button" class="ba-btn ba-btn--primary" id="btnCopyQuick" data-swapped="false">
        <span class="ba-swap">
          <span class="ba-swap-main">
            <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="5" y="5" width="8" height="8.5" rx="1.4"/><path d="M3 10.5V3.9A1.4 1.4 0 0 1 4.4 2.5H11"/></svg>
            <span>${escapeHtml(ui.copyDecisions)}</span>
          </span>
          <span class="ba-swap-alt">
            <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8.4 6.4 11.6 12.8 4.8"/></svg>
            <span>${escapeHtml(ui.copied)}</span>
          </span>
        </span>
        <span class="ba-count-pill" id="topCountPill">0/${count}</span>
      </button>
    </div>
  </div>
</header>

<div class="ba-shell">
  <aside class="ba-rail" aria-label="${escapeHtml(ui.navTitle)}">
    <section class="ba-rail-panel">
      <div class="ba-rail-heading">
        <span>${escapeHtml(ui.progressTitle)}</span>
        <span class="ba-stat-num" id="railProgressText">0 / ${count}</span>
      </div>
      <div class="ba-progress-track" aria-hidden="true">
        <div class="ba-progress-seg fix" id="barFix" style="width:0%"></div>
        <div class="ba-progress-seg partial" id="barPartial" style="width:0%"></div>
        <div class="ba-progress-seg skip" id="barSkip" style="width:0%"></div>
        <div class="ba-progress-seg later" id="barLater" style="width:0%"></div>
      </div>
      <div class="ba-stat-grid">
        <div class="ba-stat-cell"><span class="ba-stat-label"><span class="ba-dot ba-dot--fix"></span>${escapeHtml(ui.decFix)}</span><span class="ba-stat-num" id="cntFix">0</span></div>
        <div class="ba-stat-cell"><span class="ba-stat-label"><span class="ba-dot ba-dot--partial"></span>${escapeHtml(ui.decPartial)}</span><span class="ba-stat-num" id="cntPartial">0</span></div>
        <div class="ba-stat-cell"><span class="ba-stat-label"><span class="ba-dot ba-dot--skip"></span>${escapeHtml(ui.decSkip)}</span><span class="ba-stat-num" id="cntSkip">0</span></div>
        <div class="ba-stat-cell"><span class="ba-stat-label"><span class="ba-dot ba-dot--later"></span>${escapeHtml(ui.decLater)}</span><span class="ba-stat-num" id="cntLater">0</span></div>
        <div class="ba-stat-cell ba-stat-cell--wide"><span class="ba-stat-label"><span class="ba-dot ba-dot--unset"></span>${escapeHtml(ui.decUnset)}</span><span class="ba-stat-num" id="cntUnset">${count}</span></div>
      </div>
      <div class="ba-rail-actions">
        <button type="button" class="ba-btn" id="btnApplyRec">${escapeHtml(ui.applyRec)}</button>
        <button type="button" class="ba-btn" id="btnReset">${escapeHtml(ui.resetAll)}</button>
      </div>
    </section>

    <section class="ba-rail-panel">
      <div class="ba-rail-heading">
        <span>${escapeHtml(ui.navTitle)}</span>
        <span class="ba-stat-num" id="visibleCount">${count}</span>
      </div>
      <div class="ba-search">
        <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>
        <input id="searchInput" type="search" placeholder="${escapeHtml(ui.searchPlaceholder)}" aria-label="${escapeHtml(ui.searchAria)}" />
        <span class="ba-search-kbd">/</span>
      </div>
      <div class="ba-select-row">
        <select class="ba-select" id="groupSelect" aria-label="${escapeHtml(ui.allGroups)}"></select>
        <select class="ba-select" id="recSelect" aria-label="${escapeHtml(ui.allRecs)}"></select>
      </div>
      <div class="v-rule"></div>
      <nav class="ba-jump-list" id="jumpList" aria-label="${escapeHtml(ui.navTitle)}"></nav>
      <div class="v-rule"></div>
      <div class="ba-kbd-hints">
        <span><kbd>J</kbd>/<kbd>K</kbd> ${escapeHtml(ui.kbdNav)}</span>
        <span><kbd>1</kbd>–<kbd>4</kbd> ${escapeHtml(ui.kbdDecide)}</span>
        <span><kbd>D</kbd> ${escapeHtml(ui.kbdDetail)}</span>
        ${kbdGuideHint}
        <span><kbd>E</kbd> ${escapeHtml(ui.kbdSummary)}</span>
      </div>
    </section>
  </aside>

  <main class="ba-main">
    <div class="ba-mobile-bar">
      <span class="ba-stat-label">${escapeHtml(ui.mobileDecided)} <strong class="ba-stat-num" id="mobileProgress">0/${count}</strong></span>
      <div style="display:flex;gap:6px">
        <button type="button" class="ba-btn" id="btnApplyRecMobile">${escapeHtml(ui.applyRec)}</button>
        <button type="button" class="ba-btn" id="btnPreviewSheetMobile">${escapeHtml(ui.mobileSummary)}</button>
      </div>
    </div>

    ${principlesHtml}

    <div class="ba-list" id="itemList"></div>

    <div class="ba-empty" id="emptyState">
      <p style="margin:0;font-weight:500;color:var(--ba-fg)">${escapeHtml(ui.emptyTitle)}</p>
      <button type="button" class="ba-btn" id="btnClearFilters">${escapeHtml(ui.emptyReset)}</button>
    </div>

    <section class="ba-bottom-bar" aria-label="${escapeHtml(ui.copyConclusions)}">
      <div class="ba-bottom-copy">
        <div class="ba-bottom-title">
          <span>${escapeHtml(ui.bottomBarTitle)}</span>
          <span class="ba-ver-pill" id="bottomStatsLine">${escapeHtml(ui.decFix)} 0 · ${escapeHtml(ui.decPartial)} 0 · ${escapeHtml(ui.decSkip)} 0 · ${escapeHtml(ui.decLater)} 0</span>
        </div>
        <p class="ba-bottom-sub">${escapeHtml(ui.bottomBarSub)}</p>
      </div>
      <div class="ba-bottom-actions">
        <button type="button" class="ba-btn" id="btnPreviewSheetBottom">
          <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h10v11H3zM5.5 6h5M5.5 8.5h5M5.5 11h3"/></svg>
          <span>${escapeHtml(ui.previewSummary)}</span>
        </button>
        <button type="button" class="ba-btn ba-btn--primary" id="btnCopyBottom" data-swapped="false">
          <span class="ba-swap">
            <span class="ba-swap-main">
              <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="5" y="5" width="8" height="8.5" rx="1.4"/><path d="M3 10.5V3.9A1.4 1.4 0 0 1 4.4 2.5H11"/></svg>
              <span>${escapeHtml(ui.copyConclusions)}</span>
            </span>
            <span class="ba-swap-alt">
              <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8.4 6.4 11.6 12.8 4.8"/></svg>
              <span>${escapeHtml(ui.copied)}</span>
            </span>
          </span>
          <span class="ba-count-pill" id="bottomCountPill">0/${count}</span>
        </button>
      </div>
    </section>

    <footer class="ba-colophon">
      <div class="ba-colophon-group">
        <span class="ba-colophon-brand">
          <svg class="ba-ico ba-ico--sm" viewBox="0 0 16 16" aria-hidden="true">
            <rect x="2" y="2.5" width="5" height="11" rx="1.2" />
            <rect x="9" y="2.5" width="5" height="11" rx="1.2" />
          </svg>
          <span>${escapeHtml(resolved.meta.tool)}</span>
        </span>
        <span class="ba-ver-pill">${escapeHtml(resolved.meta.version)}</span>
        ${targetChip}
      </div>
      <div class="ba-colophon-group">
        <a class="ba-colophon-link" href="${escapeHtml(resolved.meta.repoUrl)}" target="_blank" rel="noopener noreferrer">
          <svg class="ba-ico ba-ico--sm ba-ico--fill" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.2a6.8 6.8 0 0 0-2.15 13.25c.34.06.46-.15.46-.33v-1.17c-1.88.41-2.28-.9-2.28-.9-.31-.78-.75-.99-.75-.99-.62-.42.05-.41.05-.41.68.05 1.04.7 1.04.7.61 1.04 1.59.74 1.98.56.06-.44.24-.74.43-.91-1.5-.17-3.08-.75-3.08-3.34 0-.74.26-1.34.7-1.82-.07-.17-.3-.86.07-1.79 0 0 .57-.18 1.87.7a6.5 6.5 0 0 1 3.4 0c1.3-.88 1.87-.7 1.87-.7.37.93.14 1.62.07 1.79.44.48.7 1.08.7 1.82 0 2.6-1.58 3.17-3.09 3.34.24.21.46.62.46 1.25v1.86c0 .18.12.4.47.33A6.8 6.8 0 0 0 8 1.2Z"/></svg>
          <span>${escapeHtml(repoDisplay)}</span>
        </a>
        <span class="ba-colophon-sep" aria-hidden="true">·</span>
        <a class="ba-colophon-link" href="${escapeHtml(resolved.meta.licenseUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(resolved.meta.license)} License</a>
      </div>
    </footer>
  </main>
</div>

<dialog class="ba-sheet" id="exportSheet" aria-labelledby="sheetTitle">
  <div class="ba-sheet-wrap">
    <div class="ba-sheet-head">
      <h2 id="sheetTitle">
        <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h10v11H3zM5.5 6h5M5.5 8.5h5M5.5 11h3"/></svg>
        <span>${escapeHtml(ui.sheetTitle)}</span>
      </h2>
      <button type="button" class="ba-btn ba-btn--ghost" id="btnCloseSheet" aria-label="${escapeHtml(ui.sheetCloseAria)}">
        <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>
      </button>
    </div>
    <div class="ba-sheet-body">
      <p class="ba-sheet-desc">${escapeHtml(ui.sheetDesc)}</p>
      <textarea class="ba-sheet-pre" id="exportTextarea" readonly aria-label="${escapeHtml(ui.sheetTitle)}"></textarea>
    </div>
    <div class="ba-sheet-foot">
      <button type="button" class="ba-btn" id="btnDownloadMd">
        <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v7.5m0 0-3-3m3 3 3-3M3 13h10"/></svg>
        <span>${escapeHtml(ui.sheetDownload)}</span>
      </button>
      <button type="button" class="ba-btn ba-btn--primary" id="btnCopySheet" data-swapped="false">
        <span class="ba-swap">
          <span class="ba-swap-main">
            <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="5" y="5" width="8" height="8.5" rx="1.4"/><path d="M3 10.5V3.9A1.4 1.4 0 0 1 4.4 2.5H11"/></svg>
            <span>${escapeHtml(ui.sheetCopy)}</span>
          </span>
          <span class="ba-swap-alt">
            <svg class="ba-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8.4 6.4 11.6 12.8 4.8"/></svg>
            <span>${escapeHtml(ui.copied)}</span>
          </span>
        </span>
      </button>
    </div>
  </div>
</dialog>

<div class="ba-toast" id="toast" role="status" aria-live="polite"></div>

<script id="ba-spec" type="application/json">${canonicalSpec}</script>
<script id="ba-data" type="application/json">${clientPayload}</script>
<script>
${buildClientScript()}
</script>
</body>
</html>
`;
}

// src/validator.ts
import { existsSync as existsSync2 } from "node:fs";
var VALID_REC_LEVELS = new Set(["must", "should", "partial", "keep"]);
var VALID_STAGE_KINDS2 = new Set([
  "ui",
  "html",
  "svg",
  "code",
  "diff",
  "metrics",
  "copy",
  "image"
]);
var VALID_LOCALES = new Set(["zh", "en"]);
var UNSAFE_HTML_PATTERNS = [
  { re: /<\s*script\b/i, reason: "<script> tags are forbidden inside stage markup" },
  {
    re: /\bon[a-z]+\s*=/i,
    reason: "Inline event handlers (on*=) are forbidden inside stage markup"
  },
  { re: /javascript\s*:/i, reason: "javascript: URLs are forbidden inside stage markup" },
  {
    re: /<\s*(iframe|object|embed)\b/i,
    reason: "Embedded active elements (<iframe>/<object>/<embed>) are forbidden"
  }
];
function validateStage(stage, fieldPrefix, issues, opts) {
  if (!VALID_STAGE_KINDS2.has(stage.kind)) {
    issues.push({
      field: `${fieldPrefix}.kind`,
      message: `Unsupported stage kind "${stage.kind}". Allowed: ui, html, svg, code, diff, metrics, copy, image.`,
      example: `:::${fieldPrefix.endsWith("before") ? "before" : "after"} ui | Caption
<div class="v-card">...</div>
:::`
    });
    return;
  }
  const hasBody = stage.body.trim().length > 0;
  const hasSrc = Boolean(stage.src && stage.src.trim().length > 0);
  if (!hasBody && !hasSrc) {
    issues.push({
      field: fieldPrefix,
      message: `Stage "${stage.kind}" must have either inline body content or a src="..." path.`,
      example: stage.kind === "image" ? `:::${fieldPrefix.endsWith("before") ? "before" : "after"} image src="screenshots/before.png" | Current UI
:::` : `:::${fieldPrefix.endsWith("before") ? "before" : "after"} ${stage.kind} | Summary caption
Content here
:::`
    });
    return;
  }
  if (stage.kind === "ui" || stage.kind === "html" || stage.kind === "svg") {
    for (const check of UNSAFE_HTML_PATTERNS) {
      if (check.re.test(stage.body)) {
        issues.push({
          field: `${fieldPrefix}.body`,
          message: check.reason,
          example: 'Use declarative HTML/CSS classes like <div class="v-card">...</div> without scripts or inline handlers.'
        });
      }
    }
  }
  if (stage.lines && !parseLineRange(stage.lines)) {
    issues.push({
      field: `${fieldPrefix}.lines`,
      message: `Invalid lines range "${stage.lines}". Expected "N" or "START-END" with 1 <= START <= END.`,
      example: `:::before code src="src/app.ts" lines="10-28" | Before
:::`
    });
  }
  if (opts.checkAssets && stage.src) {
    const src = stage.src.trim();
    const isRemoteOrData = /^https?:\/\//i.test(src) || /^data:image\/[a-z0-9.+-]+;base64,/i.test(src);
    if (!isRemoteOrData) {
      const baseDir = opts.baseDir ?? process.cwd();
      let resolved;
      try {
        resolved = resolveSafePath(src, baseDir, opts.restrictBaseDir ?? false);
      } catch (err) {
        issues.push({
          field: `${fieldPrefix}.src`,
          message: err instanceof Error ? err.message : String(err)
        });
        return;
      }
      if (!existsSync2(resolved)) {
        issues.push({
          field: `${fieldPrefix}.src`,
          message: `Referenced file does not exist: ${src}`,
          example: `Ensure "${src}" exists relative to --base-dir (${baseDir}).`
        });
      } else if (stage.kind === "image" && !getImageMime(resolved)) {
        issues.push({
          field: `${fieldPrefix}.src`,
          message: `Unsupported image extension for "${src}". Use .png, .jpg, .jpeg, .webp, .gif, .svg, or .avif.`
        });
      }
    }
  }
}
function validateSpec(spec, opts = {}) {
  const issues = [];
  if (!spec.meta.title || !spec.meta.title.trim()) {
    issues.push({
      field: "meta.title",
      message: "Review title is required.",
      example: `---
title: Design Review · Spacing & Contrast
---`
    });
  }
  if (!spec.meta.id || !/^[a-z0-9][a-z0-9-_]*$/i.test(spec.meta.id)) {
    issues.push({
      field: "meta.id",
      message: `Invalid meta.id "${spec.meta.id}". Use alphanumeric characters, hyphens, or underscores.`,
      example: "id: design-review-v1"
    });
  }
  if (spec.meta.lang && !VALID_LOCALES.has(spec.meta.lang)) {
    issues.push({
      field: "meta.lang",
      message: `Unsupported lang "${spec.meta.lang}". Allowed: "zh" or "en".`,
      example: "lang: en"
    });
  }
  const groupIds = new Set;
  for (let i = 0;i < spec.meta.groups.length; i++) {
    const group = spec.meta.groups[i];
    if (!group)
      continue;
    if (!group.id.trim()) {
      issues.push({
        field: `meta.groups[${i}].id`,
        message: "Group id cannot be empty.",
        example: `groups:
  - id: spacing
    label: Spacing`
      });
    } else if (groupIds.has(group.id)) {
      issues.push({
        field: `meta.groups[${i}].id`,
        message: `Duplicate group id "${group.id}".`
      });
    } else {
      groupIds.add(group.id);
    }
  }
  if (spec.items.length === 0) {
    issues.push({
      field: "items",
      message: "At least one comparison item (## 01 | Title) is required.",
      example: `## 01 | Clarify modal header spacing
group: spacing
rec: must | Align header and footer gaps
why: Header collides with body.
:::before ui | 6px / 0px
<div class="v-card">Before</div>
:::
:::after ui | 4px / 16px
<div class="v-card">After</div>
:::`
    });
    return issues;
  }
  const seenIds = new Set;
  for (let i = 0;i < spec.items.length; i++) {
    const item = spec.items[i];
    if (!item)
      continue;
    const prefix = `items[${i}]`;
    if (!item.id.trim()) {
      issues.push({
        field: `${prefix}.id`,
        message: "Item id is required.",
        example: "## 01 | Dialog header spacing"
      });
    } else if (seenIds.has(item.id)) {
      issues.push({
        field: `${prefix}.id`,
        message: `Duplicate item id "${item.id}". Each item must have a unique id.`
      });
    } else {
      seenIds.add(item.id);
    }
    if (!item.title.trim()) {
      issues.push({
        field: `${prefix}.title`,
        message: `Item #${item.id || i + 1} is missing a title.`,
        example: "## 01 | Fix dark-mode error contrast"
      });
    }
    if (!VALID_REC_LEVELS.has(item.rec.level)) {
      issues.push({
        field: `${prefix}.rec.level`,
        message: `Invalid recommendation level "${item.rec.level}". Allowed: must, should, partial, keep.`,
        example: "rec: must | Replace danger-solid with semantic danger ink"
      });
    }
    if (!item.whyShort.trim()) {
      issues.push({
        field: `${prefix}.why`,
        message: `Item #${item.id || i + 1} should state why this change matters ("why:").`,
        example: "why: Solid button fill fails WCAG AA (3.65:1) when used as body text."
      });
    }
    if (groupIds.size > 0 && !groupIds.has(item.group)) {
      issues.push({
        field: `${prefix}.group`,
        message: `Unknown group "${item.group}". Declared groups: ${Array.from(groupIds).join(", ")}.`,
        example: `group: ${Array.from(groupIds)[0]}`
      });
    }
    validateStage(item.before, `${prefix}.before`, issues, opts);
    validateStage(item.after, `${prefix}.after`, issues, opts);
  }
  return issues;
}
function formatValidationErrors(issues) {
  const lines = [
    `Validation failed (${issues.length} issue${issues.length === 1 ? "" : "s"}):`
  ];
  for (let i = 0;i < issues.length; i++) {
    const issue = issues[i];
    if (!issue)
      continue;
    lines.push(`
${i + 1}. [${issue.field}] ${issue.message}`);
    if (issue.example) {
      lines.push("   Correct example:");
      for (const exLine of issue.example.split(`
`)) {
        lines.push(`     ${exLine}`);
      }
    }
  }
  return lines.join(`
`);
}

// src/cli.ts
var VALUE_FLAGS = new Set(["in", "out", "format", "base-dir", "id", "lang"]);
function parseArgv(argv) {
  const flags = {};
  const positionals = [];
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
  if (flags.version && !command)
    command = "version";
  else if (flags.help || !command)
    command = "help";
  return { command, positionals: rest, flags };
}
function buildStarterTemplate(lang = "en", format = "md") {
  if (format === "json") {
    const isZh = lang === "zh";
    return `${JSON.stringify({
      meta: {
        id: "sample-review",
        title: isZh ? "Before / After 审查示例" : "Before / After Review Sample",
        subtitle: isZh ? "选「改」亮起 After 并黯淡 Before · 详情按需展开" : "Select Adopt to highlight After and dim Before",
        target: "App v1.0",
        lang,
        principles: [
          {
            num: "01",
            title: isZh ? "单一职责间距" : "4px spacing scale",
            body: isZh ? "容器留白按 4px 倍数递增，避免内外边距叠加。" : "Align container gaps to multiples of 4px with a single spacing owner."
          }
        ],
        groups: [
          { id: "ui", label: isZh ? "界面与间距" : "UI & Spacing" },
          { id: "code", label: isZh ? "代码与性能" : "Code & Perf" }
        ]
      },
      items: [
        {
          id: "01",
          group: "ui",
          tags: ["4px-scale", "proximity"],
          rec: {
            level: "must",
            short: isZh ? "统一弹层内边距为 4px / 16px" : "Unify modal spacing to 4px / 16px",
            reason: isZh ? "从原语层修复后全站所有弹层一次性受益。" : "Fixing the primitive aligns every modal across the app."
          },
          title: isZh ? "弹层标题与底部间距不统一" : "Modal header collision and doubled footer gap",
          whyShort: isZh ? "标题贴边发紧，底部叠出 24px 空洞。" : "Header touches body while footer stacks to 24px.",
          whyDetail: isZh ? "Header 使用 6px 非 4 倍数间距，Content 缺少 flex gap 导致贴边，Footer 额外 mt-8 叠加出 24px。" : "Header used 6px gap, Content lacked flex gap, and Footer added mt-8 on top of gap-16.",
          tradeoff: {
            gainShort: isZh ? "所有弹层节奏整齐" : "Consistent 4/16px modal rhythm",
            costShort: isZh ? "清理旧调用处 mt-4" : "Remove legacy caller mt-4",
            gains: [isZh ? "视觉重心一眼聚焦" : "Predictable hierarchy without manual margins"],
            costs: [
              isZh ? "少量旧页面需删除手动外边距" : "Sweep existing callers for manual margin overrides"
            ]
          },
          changes: isZh ? "Header 改为 4px，Content 统一 16px flex gap。" : "Use 4px header gap and 16px content gap.",
          location: "src/components/dialog.tsx",
          before: {
            kind: "ui",
            caption: "6px · 0px · 24px",
            body: '<div class="v-card" style="padding:16px"><div class="v-title">Edit workspace</div><div class="v-gap-y bad" style="height:6px"><span>6px</span></div><div class="v-muted">Update display name.</div><div class="v-input">Studio</div><div class="v-gap-y bad" style="height:24px"><span>24px</span></div><div style="display:flex;justify-content:flex-end;gap:8px"><span class="v-btn">Cancel</span><span class="v-btn v-btn--primary">Save</span></div></div>'
          },
          after: {
            kind: "ui",
            caption: "4px · 16px · 16px",
            body: '<div class="v-card" style="padding:16px"><div class="v-title">Edit workspace</div><div class="v-gap-y ok" style="height:4px"><span>4px</span></div><div class="v-muted">Update display name.</div><div class="v-gap-y ok" style="height:16px"><span>16px</span></div><div class="v-input">Studio</div><div class="v-gap-y ok" style="height:16px"><span>16px</span></div><div style="display:flex;justify-content:flex-end;gap:8px"><span class="v-btn">Cancel</span><span class="v-btn v-btn--primary">Save</span></div></div>'
          }
        }
      ]
    }, null, 2)}
`;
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
function getHelpText() {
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
async function readInputSource(inFlag, deps) {
  if (typeof inFlag === "string" && inFlag.trim()) {
    const target = resolve2(deps.cwd(), inFlag);
    return readTextFile(target);
  }
  return deps.readStdin();
}
async function runCli(argv, deps) {
  let parsed;
  try {
    parsed = parseArgv(argv);
  } catch (err) {
    deps.stderr(`Error: ${err instanceof Error ? err.message : String(err)}
`);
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
      deps.stdout(`${JSON.stringify({ name: SKILL_NAME, version: SKILL_VERSION_TAG, repo: REPO_URL, license: LICENSE_NAME })}
`);
    } else {
      deps.stdout(`${SKILL_NAME} ${SKILL_VERSION_TAG} (${LICENSE_NAME}) — ${REPO_URL}
`);
    }
    return 0;
  }
  if (command === "init") {
    const lang = flags.lang === "zh" ? "zh" : "en";
    const fmt = flags.format === "json" ? "json" : "md";
    const content = buildStarterTemplate(lang, fmt);
    if (typeof flags.out === "string" && flags.out.trim()) {
      const outPath = resolve2(deps.cwd(), flags.out);
      writeTextFile(outPath, content);
      deps.stdout(`Wrote starter template to ${outPath}
`);
    } else {
      deps.stdout(content);
    }
    return 0;
  }
  if (command === "validate" || command === "build") {
    const format = flags.format === "md" || flags.format === "json" ? flags.format : "auto";
    const baseDir = typeof flags["base-dir"] === "string" ? resolve2(deps.cwd(), flags["base-dir"]) : deps.cwd();
    const restrictBaseDir = flags["restrict-base-dir"] === true;
    let raw;
    try {
      raw = await readInputSource(flags.in, deps);
    } catch (err) {
      deps.stderr(`Error reading input: ${err instanceof Error ? err.message : String(err)}
`);
      return 1;
    }
    let spec;
    try {
      spec = parseInput(raw, format);
    } catch (err) {
      deps.stderr(`Parse error: ${err instanceof Error ? err.message : String(err)}
`);
      return 1;
    }
    const issues = validateSpec(spec, {
      baseDir,
      restrictBaseDir,
      checkAssets: true
    });
    if (issues.length > 0) {
      if (jsonMode) {
        deps.stdout(`${JSON.stringify({ ok: false, issues }, null, 2)}
`);
      } else {
        deps.stderr(`${formatValidationErrors(issues)}
`);
      }
      return 1;
    }
    if (command === "validate") {
      if (jsonMode) {
        deps.stdout(`${JSON.stringify({ ok: true, id: spec.meta.id, items: spec.items.length })}
`);
      } else {
        deps.stdout(`Valid: "${spec.meta.title}" (${spec.items.length} items)
`);
      }
      return 0;
    }
    const outPath = typeof flags.out === "string" && flags.out.trim() ? resolve2(deps.cwd(), flags.out) : join(tmpdir(), `${spec.meta.id}.html`);
    let html;
    try {
      html = renderHtml(spec, { baseDir, restrictBaseDir });
    } catch (err) {
      deps.stderr(`Render error: ${err instanceof Error ? err.message : String(err)}
`);
      return 1;
    }
    writeTextFile(outPath, html);
    const shouldOpen = flags.open === true && flags["no-open"] !== true;
    const opened = shouldOpen ? deps.openBrowser(outPath) : false;
    if (jsonMode) {
      deps.stdout(`${JSON.stringify({ ok: true, out: outPath, id: spec.meta.id, items: spec.items.length, opened })}
`);
    } else {
      deps.stdout(`Built ${outPath} (${spec.items.length} items)
`);
    }
    return 0;
  }
  if (command === "patch") {
    const targetArg = positionals[0];
    if (!targetArg) {
      deps.stderr(`Error: patch requires an existing HTML file path.
Usage: ba patch <html-file> [--in <patch-file>] [--id <id>] [--delete]
`);
      return 1;
    }
    const targetPath = resolve2(deps.cwd(), targetArg);
    const outPath = typeof flags.out === "string" && flags.out.trim() ? resolve2(deps.cwd(), flags.out) : targetPath;
    const baseDir = typeof flags["base-dir"] === "string" ? resolve2(deps.cwd(), flags["base-dir"]) : deps.cwd();
    const restrictBaseDir = flags["restrict-base-dir"] === true;
    let existingHtml;
    let baseSpec;
    try {
      existingHtml = readTextFile(targetPath);
      baseSpec = extractSpecFromHtml(existingHtml);
    } catch (err) {
      deps.stderr(`Error loading HTML: ${err instanceof Error ? err.message : String(err)}
`);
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
      deps.stderr(`Patch error: ${err instanceof Error ? err.message : String(err)}
`);
      return 1;
    }
    const issues = validateSpec(nextSpec, {
      baseDir,
      restrictBaseDir,
      checkAssets: true
    });
    if (issues.length > 0) {
      if (jsonMode) {
        deps.stdout(`${JSON.stringify({ ok: false, issues }, null, 2)}
`);
      } else {
        deps.stderr(`${formatValidationErrors(issues)}
`);
      }
      return 1;
    }
    const nextHtml = renderHtml(nextSpec, { baseDir, restrictBaseDir });
    writeTextFile(outPath, nextHtml);
    const shouldOpen = flags.open === true && flags["no-open"] !== true;
    const opened = shouldOpen ? deps.openBrowser(outPath) : false;
    if (jsonMode) {
      deps.stdout(`${JSON.stringify({ ok: true, out: outPath, id: nextSpec.meta.id, items: nextSpec.items.length, opened })}
`);
    } else {
      deps.stdout(`Patched ${outPath} (${nextSpec.items.length} items)
`);
    }
    return 0;
  }
  deps.stderr(`Unknown command "${command}". Run "ba help" for usage.
`);
  return 1;
}
async function readStreamChunks(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}
async function readProcessStdin() {
  if (process.stdin.isTTY) {
    return "";
  }
  return readStreamChunks(process.stdin);
}
function createDefaultDeps() {
  return {
    readStdin: readProcessStdin,
    stdout: (text) => {
      process.stdout.write(text);
    },
    stderr: (text) => {
      process.stderr.write(text);
    },
    cwd: () => process.cwd(),
    openBrowser: (filePath) => openInBrowser(filePath)
  };
}
function isDirectEntry(entryArg = process.argv[1], moduleUrl = import.meta.url) {
  if (!entryArg)
    return false;
  try {
    const selfPath = realpathSync(fileURLToPath(moduleUrl));
    const argPath = realpathSync(resolve2(entryArg));
    return selfPath === argPath;
  } catch {
    return resolve2(fileURLToPath(moduleUrl)) === resolve2(entryArg);
  }
}
if (isDirectEntry()) {
  const code = await runCli(process.argv.slice(2), createDefaultDeps());
  process.exitCode = code;
}
export {
  buildStarterTemplate,
  createDefaultDeps,
  getHelpText,
  isDirectEntry,
  parseArgv,
  readProcessStdin,
  readStreamChunks,
  runCli
};

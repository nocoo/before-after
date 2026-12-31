<h1 align="center">Before / After</h1>
<p align="center">零运行时依赖的 Agent Skill 与 CLI，把方案对比变成可交互、可决策的单文件 HTML。</p>
<p align="center"><a href="docs/README.en.md">English</a></p>

[![CI](https://github.com/nocoo/before-after/actions/workflows/pipeline.yml/badge.svg)](https://github.com/nocoo/before-after/actions/workflows/pipeline.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## 这是什么

`nocoo/before-after` 面向 Agent 和人类评审者：用声明式 Markdown 或 JSON 描述现状（Before）与提案（After），生成一个可交互的单文件 HTML。适合界面审计、间距与对比度检查、代码重构、文案修订和技术取舍。生成的页面不依赖外部 CSS 或 JavaScript；本地截图会转成 base64 内嵌，远程图片 URL 则保留原地址。

## 功能

- 按条目选择 `Adopt`（采纳 After）、`Partial`（部分采纳）、`Keep`（保留 Before）或 `Defer`（暂缓），并填写备注；两栏即时高亮或黯淡，固定决策区避免按钮跳动。
- 默认只显示条目、AI 建议、简短原因、两栏对比与收益／成本；展开详情后显示根因、AI 理由、收益／成本列表及修改方案与文件。
- 支持 `ui` / `html`、`code` / `diff`、`image`、`metrics`、`copy` 和 `svg` 六类展示；`ui` / `html` / `svg` 中的标线可切换 `Guides / Clean`（标线／纯净）。
- `code` / `diff` 支持内联代码或通过 `src=`、`lines=` 提取本地片段并显示行号；`diff` 着色新增、删除和区块标记。`copy` 用 `==文本==` 高亮、`~~文本~~` 删除线；`metrics` 支持 `ok`、`bad`、`warn`、`info` 或中性色调。
- 主题支持 `Auto / Light / Dark`；界面与导出清单支持英文／简体中文，可从标题自动判断，也可显式设置 `lang: en` 或 `lang: zh`。
- 搜索、分类／建议筛选和条目目录；可按 AI 建议预填、清空决策与备注；决策、备注、展开状态及标线偏好存入浏览器 `localStorage`（可用时）。
- 可复制或下载结构化 Markdown（`# Re: <标题>`），包含决策和备注；页脚和导出清单显示工具名、版本、仓库链接及 MIT 许可证。
- `validate` 一次报告结构、危险标记及本地资源错误；`patch` 从已生成 HTML 内嵌的规范读取数据，原地或另存后替换、追加、删除条目或更新元数据。

## 使用

### 安装

CLI 的运行时要求是 Node.js 20+ 或 Bun 1.5+。仓库内的 `scripts/ba.mjs` 可直接运行，不需要安装 npm 依赖；只在修改源码或运行仓库检查时需要 Bun 与开发依赖。

将仓库克隆到全局 Agent Skill 目录：

```sh
git clone https://github.com/nocoo/before-after.git ~/.agents/skills/before-after
```

如需从仓库根目录运行下方 CLI 示例，改为克隆到当前目录并进入仓库：

```sh
git clone https://github.com/nocoo/before-after.git
cd before-after
```

若已安装为 Agent Skill，使用绝对路径 `<skill-dir>/scripts/ba.mjs` 替换下方的 `scripts/ba.mjs`；使用 `bun` 替换 `node` 也可运行。

### 快速开始

从仓库根目录执行：

```sh
node scripts/ba.mjs init --out review.md
node scripts/ba.mjs validate --in review.md
node scripts/ba.mjs build --in review.md --out /tmp/review.html --open
node scripts/ba.mjs validate --in examples/basalt-showcase.md
node scripts/ba.mjs build --out /tmp/showcase.html < examples/basalt-showcase.md
```

`init` 不传 `--out` 时写到标准输出；使用 `--lang zh` 可生成中文示例，`--format json` 可生成 JSON 示例。`build` 默认不打开浏览器；需要打开时显式传 `--open`，无头环境用 `--no-open`。省略 `--out` 时输出到系统临时目录的 `<id>.html`。

### CLI 命令

下方 `[]` 表示可选参数；`|` 表示互斥取值。

```text
node scripts/ba.mjs build [--in <file>] [--out <html-file>] [--format auto|md|json] [--base-dir <dir>] [--restrict-base-dir] [--open|--no-open] [--json]
node scripts/ba.mjs validate [--in <file>] [--format auto|md|json] [--base-dir <dir>] [--restrict-base-dir] [--json]
node scripts/ba.mjs patch <html-file> [--in <patch-file>] [--id <item-id>] [--delete] [--out <html-file>] [--base-dir <dir>] [--restrict-base-dir] [--open|--no-open] [--json]
node scripts/ba.mjs init [--out <file>] [--lang en|zh] [--format md|json]
node scripts/ba.mjs version [--json]
node scripts/ba.mjs help
```

- `build`、`validate` 和非删除的 `patch` 不传 `--in` 时从标准输入读取；`build` 和 `validate` 默认自动识别格式（以 `{` 开头为 JSON，其余按 Markdown 解析）。
- `--base-dir` 默认为当前工作目录，供代码片段和本地图片解析相对路径；`--restrict-base-dir` 禁止解析到该目录之外。图片支持 `.png`、`.jpg`、`.jpeg`、`.webp`、`.gif`、`.svg`、`.avif`，本地单张不超过 5 MiB；远程 `http(s)://` 和 `data:image/...;base64,` 直接保留。
- `patch` 默认改写输入 HTML；传 `--out` 可另存。已有 `id` 会被整条替换，新的 `id` 会追加；`--id` 可覆盖单条 Markdown 或单对象 JSON 补丁的条目 ID，删除时必须传 `--delete --id <item-id>`。至少保留一个对比条目，删除最后一项会失败。
- `--json` 对 `build`、`validate`、`patch`、`version` 提供机器可读结果；校验失败时仍返回非零退出码。`--help` / `-h` 和 `--version` / `-v` 也可使用。

以下示例用标准输入替换示例条目 `01`；保持原条目 `group: ui`，且不会改变其他条目：

```sh
node scripts/ba.mjs patch /tmp/review.html --id 01 <<'EOF'
## 01 | Clarify copy
rec: should | Use an actionable message
group: ui
why: The old message does not say what to do.
:::before copy | Old
~~Please try again.~~
:::
:::after copy | New
==Enter a valid email address.==
:::
EOF
```

## 开发

仓库使用 Bun 1.5+ 原生工具链；仅有开发依赖 `@types/node`，运行时源码只导入 Node 内建模块。以下命令在仓库根目录执行：

```sh
git config core.hooksPath .githooks
bun install --frozen-lockfile
bun run build
bun run build:check
```

`bun run build` 将 `src/cli.ts` 打包为已提交的零依赖 ESM `scripts/ba.mjs`；`bun run build:check` 会重新构建并检查该文件与 Git 版本一致。修改 `src/` 时，保持产物同步。

## 测试

```sh
bun run check
bun run test
bun run test:coverage
```

`bun run check` 串行运行格式、lint 和类型检查；`bun run test` 运行 Bun 单测及构建产物 CLI 的 E2E 测试；`bun run test:coverage` 额外输出 `coverage/lcov.info`。仓库门槛为源码聚合行与函数覆盖率均至少 90%，排除测试、声明及纯类型模块；CLI 集成矩阵同时验证 Node.js 26 和 Bun 1.5。浏览器端的人工验证不由该命令替代。

## 技术栈

- TypeScript、Node.js 内建模块：声明式解析、校验、资源读取与补丁；运行时不依赖第三方包。
- Bun 1.5：开发、构建、格式化、lint、类型检查与测试；打包为 Node 可执行的 ESM 文件。
- 原生 HTML、CSS 与 JavaScript：单文件交互、明暗主题、两栏展示、筛选和 Markdown 导出；无外部前端运行时。

## 文档

- [Agent Skill 工作流](SKILL.md)：适用场景、工作流、决策语义与回传方式。
- [DSL 与 CLI 参考](references/dsl.md)：Markdown／JSON 字段、阶段语法与完整命令。
- [视觉制作指南](references/craft.md)：哑光视觉原语、标线与主题变量。
- [Basalt 示例](examples/basalt-showcase.md)：可直接构建的五条目示例。
- [更新日志](CHANGELOG.md) · [仓库手册](AGENTS.md) · [CI 工作流](.github/workflows/pipeline.yml)。

### 仓库目录

| 路径 | 内容 |
| --- | --- |
| [`src/cli.ts`](src/cli.ts) | CLI 参数、子命令、启动模板及入口 |
| [`src/`](src/) | 解析、校验、补丁、展示阶段、HTML 模板和单测 |
| [`scripts/ba.mjs`](scripts/ba.mjs) | 已提交的零依赖 CLI 产物 |
| [`references/`](references/) | DSL 与视觉指南 |
| [`examples/`](examples/) | 可运行的审查示例 |

## 许可证

[MIT](LICENSE) © 2026 nocoo。

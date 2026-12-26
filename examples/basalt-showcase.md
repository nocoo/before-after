---
id: basalt-v39-showcase
title: Basalt v3.9 · Before / After 典型案例审查
subtitle: 选「改」亮起 After 并黯淡 Before · 详情按需展开
target: Basalt v3.9.0
lang: zh
principles:
  - num: "01"
    title: 4px 间距阶梯与同级对齐
    body: 容器与布局按 4px 倍数递增（4/8/12/16/24/32px），由外向内逐级减小；2px/6px 仅限控件内部微几何。
  - num: "02"
    title: 亲密性与单一边界所有权
    body: 组内间距严格小于组间间距（≥ 2:1），每条视觉边界只由一个组件负责留白，消除 padding/margin 叠加。
  - num: "03"
    title: 决策视觉映射
    body: 选「改」亮起 After、黯淡 Before；选「不改」保留 Before、黯淡 After；选「部分改」双栏保留并高亮备注框。
groups:
  - id: spacing
    label: 间距与节奏
  - id: contrast
    label: 色彩与对比度
  - id: perf
    label: 代码与性能
  - id: copy
    label: 文案与引导
---

## 01 | Dialog / Sheet 弹层：6px 标题距、0px 头距缺失与 24px 叠加
group: spacing
rec: must | 消除弹窗 0px 贴边与 24px 尾距叠加
why: Header→Body 贴边发紧，Footer 又因 mt-8 + gap-16 叠出过宽空洞。
why-detail: DialogHeader 内部用 6px（非 4 倍数），DialogContent 未统一 flex gap 导致标题区与表单贴死 0px，同时 SheetFooter 叠加 mt-8 与 gap-16 产生 24px 失衡尾距。
ai-reason: Dialog/Sheet 是业务高频原语，由 Content 单一拥有 16px flex gap 后，全部下游弹窗开箱即整齐，无需调用方手写 mt-*。
gain-short: 所有弹窗节奏统一、零手动边距
cost-short: 需清扫调用方旧 mt-4
gains:
  - 标题↔副标 4px、区段统一 16px，视觉重心立即稳固
  - 单一组件拥有边界，下游无需再记忆额外 margin
costs:
  - 已手写 mt-basalt-layout 的旧调用处需同步删掉以免重复留白
changes: 标题↔描述改为 4px；DialogContent / SheetContent 统一 flex-col gap-16px，移除 Footer 外加 mt-*。
location: packages/basalt/src/components/{dialog.tsx, sheet.tsx}
tags: 01 档位, 02 亲密性, 03 实际边缘

:::before ui | 6px · 0px · 8+16=24px
<div class="v-card" style="padding:16px">
  <div class="v-title">Edit workspace</div>
  <div class="v-gap-y bad" style="height:6px"><span>6px (非4倍数)</span></div>
  <div class="v-muted">Update display name and region.</div>
  <div style="position:relative;margin-top:0">
    <span class="v-pad-tag bad" style="top:-8px;right:8px">0px 缺头距</span>
    <div class="v-input">Basalt Studio</div>
  </div>
  <div class="v-gap-y bad" style="height:24px"><span>8 + 16 = 24px 叠加</span></div>
  <div style="display:flex;justify-content:flex-end;gap:8px">
    <span class="v-btn">Cancel</span>
    <span class="v-btn v-btn--primary">Save</span>
  </div>
</div>
:::

:::after ui | 4px · 16px · 16px
<div class="v-card" style="padding:16px">
  <div class="v-title">Edit workspace</div>
  <div class="v-gap-y ok" style="height:4px"><span>4px</span></div>
  <div class="v-muted">Update display name and region.</div>
  <div class="v-gap-y ok" style="height:16px"><span>16px (单一 gap)</span></div>
  <div class="v-input">Basalt Studio</div>
  <div class="v-gap-y ok" style="height:16px"><span>16px (无叠加)</span></div>
  <div style="display:flex;justify-content:flex-end;gap:8px">
    <span class="v-btn">Cancel</span>
    <span class="v-btn v-btn--primary">Save</span>
  </div>
</div>
:::

## 02 | 深色模式报错文案误用 text-basalt-danger-solid（3.65:1 不及格）
group: contrast
rec: must | 切回语义墨水 text-basalt-danger（6.31:1）
why: 把实心红按钮底色拿来做正文红字，深色卡片上发暗难读。
why-detail: --basalt-danger-solid（0 72% 51%）专为实心按钮配白字标定，直接作文字墨水时在深色 --basalt-card 上仅 3.65:1（浮层低至 2.99:1），未达 AA 4.5:1 要求。
ai-reason: 属于明确的 WCAG AA 硬性违规（3.65:1 < 4.5:1），替换 token 成本极低、收益覆盖全部深色表单报错。
gain-short: 对比度 3.65:1 → 6.31:1（AA 达标）
cost-short: 零破坏，仅全局替换类名
gains:
  - 深色模式所有表单报错与负向指标一眼清晰可读
  - 在设计审计脚本加门禁，防止后续再混用 solid 与 ink token
costs:
  - 无视觉副作用；注意不要误改实心按钮上的 *-solid-foreground 白字
changes: 7 个上游组件与站点报错文字统一切换为 text-basalt-danger，solid token 严格保留给实心按钮/徽章底色。
location: packages/basalt/src/components/{field, date-picker, stat-card}.tsx
tags: WCAG AA, Token 角色

:::before ui | 3.65:1 (AA 失败)
<div class="v-force-dark">
  <div style="font-size:11.5px;color:hsl(0 0% 63%);margin-bottom:6px">Password · Dark --basalt-card (10% L)</div>
  <div style="background:hsl(0 0% 14%);border:1px solid hsl(0 0% 24%);border-radius:6px;padding:6px 10px;font-size:12px;color:hsl(0 0% 80%)">••••••••</div>
  <div style="margin-top:8px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
    <span style="color:hsl(0 72% 51%);font-size:12.5px;font-weight:500">Must be at least 8 characters.</span>
    <span class="v-guide-pin bad">3.65:1 AA 失败</span>
  </div>
</div>
:::

:::after ui | 6.31:1 (AA 通过)
<div class="v-force-dark">
  <div style="font-size:11.5px;color:hsl(0 0% 63%);margin-bottom:6px">Password · Dark --basalt-card (10% L)</div>
  <div style="background:hsl(0 0% 14%);border:1px solid hsl(0 0% 34%);border-radius:6px;padding:6px 10px;font-size:12px;color:hsl(0 0% 93%)">••••••••</div>
  <div style="margin-top:8px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
    <span style="color:hsl(0 75% 70%);font-size:12.5px;font-weight:500">Must be at least 8 characters.</span>
    <span class="v-guide-pin ok">6.31:1 AA 通过</span>
  </div>
</div>
:::

## 03 | 静态哈希资源缓存与分片优化（124 JS 请求 → 8 请求）
group: perf
rec: should | 开启 immutable 长缓存并合并图标碎分片
why: 全部哈希静态资源返回 max-age=0，/ui 单页瀑布请求高达 124 个 JS。
why-detail: Worker 默认对静态资产覆盖为 max-age=0, must-revalidate，叠加大量单图标 chunk，导致冷加载与回访均需大量网络重验。
ai-reason: 边缘缓存头和 manualChunks 调整属于纯基础设施优化，对业务组件零侵入，回访速度立竿见影。
gain-short: JS 请求 -93% · 回访零网络重验
cost-short: 需区分 HTML 与哈希资产缓存策略
gains:
  - /assets/* 哈希包命中浏览器强缓存，回访接近瞬开
  - /ui 首屏传输体积大幅收敛
costs:
  - 必须确保 HTML 路由仍维持 max-age=0, must-revalidate 避免旧壳缓存
changes: 在 withSecurityHeaders 中按路径分级设置 Cache-Control，并在 Vite manualChunks 合并共享图标分片。
location: src/lib/edge.ts · public/_headers
tags: Cache-Control, Chunking

:::before metrics | 现状瀑布
/assets/* Cache-Control | max-age=0 | 每次重验 | bad
/ui JS Requests | 124 files | 碎分片 | bad
Transfer Size | 2.34 MB | 全量预载 | warn
:::

:::after metrics | 优化后
/assets/* Cache-Control | max-age=31536000 | immutable | ok
/ui JS Requests | 8 files | -93% | ok
Transfer Size | 380 KB | 按需加载 | ok
:::

## 04 | LinkButton 接入 LinkProvider 避免 SPA 整页硬刷新
group: perf
rec: must | 站内路径复用 useLinkComponent()
why: LinkButton 硬编码原生 <a> 标签，导致站内跳转整页刷新并闪白。
why-detail: Link、Breadcrumbs、SidebarItem 均已接入 LinkProvider，唯独 LinkButton 直接输出 <a>，在 SPA 内点击会丢失内存状态并重新拉取应用壳。
ai-reason: 统一路由原语契约，修复后下游 Next.js / React Router 消费方立即获得无刷新跳转。
gain-short: 站内按钮零整页重载
cost-short: 仅 12 行组件逻辑改造
gains:
  - 路由切换丝滑无闪白，保持侧栏与滚动状态
  - 与全库其余导航原语契约完全一致
costs:
  - 外部 http(s) / mailto 链接继续走原生 <a>，无兼容风险
changes: 内部相对路径使用 useLinkComponent() 渲染，外链保留原生 <a>。
location: packages/basalt/src/components/button.tsx
tags: Router, SPA

:::before diff lang=tsx | 硬编码原生 <a>
- export function LinkButton({ href, children, ...props }: LinkButtonProps) {
-   return <a href={href} {...props}>{children}</a>;
- }
:::

:::after diff lang=tsx | 内部路径走 LinkProvider
+ export function LinkButton({ href, children, ...props }: LinkButtonProps) {
+   const LinkComp = useLinkComponent();
+   const isExternal = /^(https?:|mailto:|tel:)/i.test(href);
+   return isExternal
+     ? <a href={href} {...props}>{children}</a>
+     : <LinkComp href={href} {...props}>{children}</LinkComp>;
+ }
:::

## 05 | 表单密码校验报错文案：从笼统提示升级为可执行指引
group: copy
rec: partial | 细化报错并绑定 aria-invalid，保留原有紧凑布局
why: 提交失败仅提示泛泛的错误文案，且未告知 8 位长度门槛。
why-detail: 现有文案未指出具体失败字段与规则，用户需要反复试错才能通过校验。
ai-reason: 优化报错文案和字段级绑定能显著降低试错成本，无需重做表单视觉布局。
gain-short: 一次读懂校验规则与修复动作
cost-short: 需同步更新 2 条单测断言
gains:
  - 明确告知最低 8 位字符要求并精准指向对应输入框
costs:
  - 涉及 FormsPage 校验状态映射微调
changes: 将笼统错误提示改为字段级可执行文案，并补充 aria-invalid 与 aria-describedby。
location: src/pages/FormsPage.tsx
tags: UX Copy, A11y

:::before copy | 笼统报错
~~Form submission failed. Please check your input and try again.~~
:::

:::after copy | 可执行字段指引
==Password must be at least 8 characters.== Enter a new password below to update your security settings.
:::

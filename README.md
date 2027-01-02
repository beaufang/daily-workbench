# Daily Workbench · Obsidian 日记工作台

**把每一天，闭环成一整年。**

灵感散在便签里，待办堆在清单里，读完的书找不到批注，年底只能靠第三方云端账单回忆这一年——其实，它们本来就在你自己的日记里。

Daily Workbench 1.0 在 Obsidian 里把**随手记录、无污染四色精读批注、双日期任务与三层任务树、单任务沉浸专注画布、长期目标打卡投影、日/周/月/年全周期回望、八样式本地离线分享图与官方 URI 跨端采集**放进同一个工作台。默认继承你的 Obsidian 主题（如 Things、Minimal 等），电脑端与手机端同样清爽顺手；而你写下的每一行，始终是你本地硬盘里的普通 Markdown 日记。**没有账号，没有云端锁定；停用插件后，一切照样可读、可勾选、可追溯。**

![Daily Workbench 1.0 产品封面：把每一天，闭环成一整年——52 周年度热力图、沉浸专注画布、四色精读图集与大纲三层任务树全览](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/hero-cover.png)

> ▶ **[观看宣传片（B站）][demo]** · ⚡ **[快速安装](#安装方式)** · 🗓️ **[年度回望](#5-日收口与全周期回望从今天走到一整年)** · 🎯 **[沉浸专注](#3-批量三层任务树沉浸专注画布与宽屏看板)** · 🎨 **[八款分享图](#6-本地离线分享图obsidian-主题--工作台主题--六款精选版式)** · 📄 **[纯文本正本](#日记里保存了什么)** · 🌐 **[English](https://github.com/beaufang/daily-workbench/blob/main/README.en.md)**
>
> *本文实拍使用 Obsidian 社区主题 **Things** + Daily Workbench 默认「跟随 Obsidian 主题」，所有数据均为本地 Markdown 合成示例。*

[demo]: https://www.bilibili.com/video/BV1LAS5z3EiW

<details>
<summary>English · Quick start</summary>

Daily Workbench 1.0 turns your local Markdown daily notes into a complete personal loop: live-preview capture, non-intrusive 4-kind reading annotations, dual-date tasks & 3-level trees, immersive focus canvas with silent duration tracking, projected long-term goals, full Daily/Weekly/Monthly/Yearly reviews, 8-style offline Share as Image (including Follow Obsidian & Workbench themes), and official URI capture.

## Installation

1. In Obsidian 1.8.7 or later, open **Settings → Community plugins → Browse**.
2. Search for **Daily Workbench**, select **Install**, then **Enable**.

## Usage

Click the house icon in the ribbon (or load the built-in 3-minute sample vault from the onboarding banner). Type a thought and press `Ctrl + Enter` (Mac: `Cmd + Enter`) to save it straight to today's daily note.

[Read the full English guide](https://github.com/beaufang/daily-workbench/blob/main/README.en.md)

</details>

---

## 为什么很多 Obsidian 用户装上就离不开了？

| 日常痛点 | Daily Workbench 1.0 的解法 |
| --- | --- |
| **记下来的想法总是石沉大海** | 左栏随手记，**一键（或拖拽）转为右栏任务**，任务下方永远留着指回原始记录的双链，几天后再看依然知道来龙去脉。 |
| **计划拆解麻烦、一顺延就篡改死线** | 支持**粘贴整段大纲直接拆出 3 层任务树**；**计划日期（`⏳`）与截止日期（`📅`）彻底分离**，顺延只推计划、不改真实死线。 |
| **做读书批注把原文改得乱七八糟** | 选中文章右键批注，支持**金句 / 疑问 / 商榷 / 待实践**四类意图标记，**原文一字不改**；读完在侧栏一键标已消化、按章节汇总成精读笔记，还能直出多页批注图集。 |
| **番茄钟计时往日记里写满流水账** | 单任务**沉浸专注画布**只留当下这一件事，结束时有效时长**静默沉淀到任务正本**、零污染日记正文，复盘时自动汇总时间去向。 |
| **工具越换越多，年底看不见一整年的轨迹** | 记录、任务、打卡、批注与复盘全部写入标准 Markdown（**原生兼容 Tasks 语法**）；随时拉出 **52 周年度热力图、12 个月节奏与季度主题演变**，停用插件依然完全自由。 |

### 与你现有的 Obsidian 零冲突

- **已经在用 Tasks 插件？** 计划日期（`⏳`）、截止日期（`📅`）、优先级、完成日期与重复规则（`🔁`）完全沿用 Tasks 写法，Tasks 插件可直接查询。
- **有自己的日记目录与模板？** 自动识别核心「日记」与 Periodic Notes；`## 记录`、`## 工作台` 和任务清单名均可自由修改，设置页内置**跨页即时搜索**。
- **内置 3 分钟体验样例**：首次打开可一键生成独立体验目录，完整试用记录、精读批注、长期目标与分享图，用完**一键安全清理**（自动保护你修改过的内容）。
- **想从 Thino / Memos 迁过来？** 附带安全的[旧记录迁移指南](https://github.com/beaufang/daily-workbench/blob/main/RECORD-MIGRATION.md)，先备份核对再转换。

---

## 一条线，把每一天闭环成一整年

### 1. 双栏工作台：左边记想法，右边推进今天

打开工作台，左栏按时间线随手记录，**加粗、高亮、行内代码、双链与行内待办边写边预览**（加粗、斜体、高亮完整继承你的主题配色）；右栏汇集「今日聚焦」任务、**自动投影进日常的长期目标任务**与置顶目标快捷打卡条。按 `Alt + P` 可一键模糊左侧记录保护隐私，共享屏幕时任务与目标照常可见。

![Daily Workbench 1.0 浅色双栏工作台（Things 主题）：左侧实时预览记录流与四色阅读批注，右侧聚焦任务、双日期徽标与目标投影。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/overview.png)

<details>
<summary>点击展开深色模式实拍（Things Dark）</summary>

![Daily Workbench 1.0 深色双栏工作台（Things 主题）：自动跟随 Obsidian 深色模式，卡片与输入区保持柔和对比度与清晰层级。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/overview-dark.png)

</details>

### 2. 无污染四色精读批注：从划线到沉淀的完整闭环

读笔记时看到打动你的句子，选中右键「批注到工作台」，并可选标**金句、疑问、商榷、待实践**四种意图。引文、章节出处和你的想法自动写入今日日记，**原文文件字节零改动**。重读时原文下方浮现柔和的意图虚线与角标，悬停即可回看、微调范围或直跳工作台；读完在「跟读侧栏」一键标为**已消化**，点「汇总沉淀」按原文 H1–H3 章节合成精读笔记，或一键导出多页批注图集。

![阅读模式中的四色精读批注闭环：原文柔和虚线与悬停批注卡、跟读侧栏一键标已消化、按章节汇总沉淀与分享批注图入口。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/annotation.png)

### 3. 批量三层任务树、沉浸专注画布与宽屏看板

- **粘贴整段大纲拆出三层任务树**：在「批量添加任务」弹窗粘贴多行大纲，按缩进实时预览最多三层任务树（支持公共默认属性与单行 `#清单 !高 @明天 @计划今天 *` 覆盖），一次原子写入、一键整体撤销。
- **单任务沉浸专注画布 & 无污染沉淀**：点击任意任务进入沉浸专注画布，界面只留当下这一件事，子任务原位勾选、随时记进展，桌面底部状态栏常驻陪伴；结束时有效时长静默沉淀至任务正本，零污染日记正文。
- **双日期、双格式复制、原生 `#标签` 与时间筛选看板**：计划日期（`⏳`）与截止日期（`📅`）分离；单条与多选支持「复制任务文本 / 复制为 Markdown」；看板支持按状态、清单、优先级、排期分组与近 30/90/180 天时间筛选。

![批量添加任务弹窗：粘贴带缩进的多行大纲，下方实时渲染三层任务树结构与生效属性徽章，一键整批落盘。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/batch-add.png)

![沉浸专注画布（深色模式）：单任务大号倒计时、子任务原位勾选、随手记进展与底部状态栏常驻胶囊，专注时长静默沉淀。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/focus-immersive.png)

<details>
<summary>点击展开宽屏任务看板实拍</summary>

![宽屏任务看板（Things 主题）：待开始、进行中与已完成分列展示，支持看板时间筛选、包含目标任务开关与跨列拖拽。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/board.png)

</details>

### 4. 长期目标、习惯打卡与日常投影

把想坚持一整年的写作、阅读或运动放进「长期目标」。每个目标是一篇独立笔记，置顶后在任务栏顶部**顺手一点就能打卡**；进行中目标里带有计划/截止日期或聚焦标记的关键步骤，会**自动投影进「今日聚焦」「排期」与「今日收口」**，原位勾选直接写回目标笔记，日记不留副本。打开目标详情可看七日节奏、周/月/近 90 天趋势统计、月历补打与带日记证据的阶段复盘。

![长期目标趋势统计（Things 主题）：展示打卡天数、次数、累计投入柱状图、周计划达成率、阶段复盘与分享战报图入口。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/goals.png)

### 5. 日收口与全周期回望：从今天走到一整年

每天下班前用「今日收口」盘点完成与专注去向、批量顺延未完事项；随时在复盘弹窗顶部切换**任意周复盘、月度回望与年度回望**——不靠云端账单，直接从本地 Markdown 聚合全年 **52 周热力图、12 个月节奏、季度高频主题演变、专注去向拆解、长期目标配额与已达成里程碑**。点「写入周期笔记」安全追加进你的周记、月记与年记，或一键导出复盘战报图。

![年度回望弹窗：展示全年 472 条记录、274 个活跃天、375 项完成任务、283 小时专注去向、52 周热力图与写入周期笔记入口。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/yearly.png)

<details>
<summary>点击展开本周复盘实拍</summary>

![本周复盘弹窗：汇总本周完成项、专注去向、高频主题、长期目标本周投入与值得沉淀的记录，支持一键合成笔记、写入周记与分享战报图。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/weekly.png)

</details>

### 6. 本地离线分享图：Obsidian 主题 × 工作台主题 × 六款精选版式

写完一段好记录或一篇深度长文，从菜单一键「分享为图片」；同时支持从**周/月/年复盘与长期目标生成战报卡**、从**跟读侧栏生成精读批注图集**、从**记录多选与专题线程生成合集卡片**。

1.0 在原有**精装、美术馆、墨夜、霜玫、杏纱、暮霭**六款精选版式之上，顶部新增两款实时动态样式——**「Obsidian 主题」**（自动继承你当前的 Obsidian 配色、深浅模式与字体栈）与**「工作台主题」**（使用工作台内置暖纸墨绿配色）。标题、引用、代码块、**Markdown 表格、Mermaid 流程图与年度热力图**全部在本地离线渲染为 1600px 高清 PNG，长文自动分页。

![八款本地离线分享图实拍合集：Obsidian 主题浅色与深色、工作台纸页主题，以及精装年度战报、杏纱精读图集、美术馆长文图表、霜玫目标战报与墨夜深色刊页。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/share-showcase.png)

### 7. 跨端体验：手机端与官方 URI 协议静默入库

- **手机端体验**：原生继承你的 Obsidian 主题，顶栏直达**记录 / 任务 / 目标**，单行输入框点开即记且贴合输入法不遮挡，底部上滑呼出「全部功能」抽屉，在手机上同样支持一键分享整篇笔记为图片。
- **官方 `obsidian://daily-workbench` URI 协议**：离开 Obsidian 也能通过 iOS 快捷指令、Raycast / uTools 或网页书签（Bookmarklet）以 `silent=1` 一秒静默直写记录、双日期任务、目标打卡或网页金句批注，详见[外部采集规范](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md)。

<details>
<summary>点击展开手机端实拍（Android Obsidian + Things 主题）</summary>

![Daily Workbench 手机端实拍（Android Obsidian + Things 主题）：展示单行展开速记、底部全部功能抽屉、三层任务树与手机一键分享整篇为图片。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/mobile-showcase.png)

</details>

---

## 安装方式

适用于 **Obsidian 1.8.7 及以上**（桌面端提供完整双栏、拖拽、沉浸专注与悬停体验；移动端支持单栏页签、底部功能抽屉与手机出图）。

### 方式一：社区插件市场（推荐）

在 Obsidian **「设置 → 第三方插件 → 浏览」** 中搜索 `Daily Workbench`，点击**安装**并**启用**。

### 方式二：通过 BRAT 抢先体验

1. 在社区插件市场安装并启用 [BRAT](https://github.com/TfTHacker/obsidian42-brat)。
2. 打开 **「设置 → BRAT → 添加 Beta 插件」**，粘贴下方仓库地址并勾选安装后启用：

   ```text
   https://github.com/beaufang/daily-workbench
   ```

> **3 分钟上手**：启用后点击左侧栏的房子图标（或执行命令「打开工作台」），可直接写下第一条想法按 `Ctrl / Cmd + Enter` 写入今日日记，也可点击顶部轻引导中的「创建临时体验样例」快速走完记录、批注、目标与出图全流程，体验后一键安全清理。

<details>
<summary>从旧版插件 ID（<code>0.66.x</code> / <code>obsidian-home</code>）升级迁移</summary>

从 `0.67.0` 起，插件 ID 为 `daily-workbench`。已安装旧版 `obsidian-home` 的用户请先备份 `.obsidian/` 并停用旧版，再安装新版，然后将备份的 `data.json`、`view-state.json`、`history.json` 复制到 `.obsidian/plugins/daily-workbench/`（不要复制旧程序文件）。原有日记、任务 ID 和来源双链均无需改动。

如需迁移旧版配置格式，可在源码仓库根目录运行 `node scripts/migrate-vault-config.mjs --vault "<库路径>"` 预览后再应用。

</details>

---

## 日记里保存了什么

工作台不建封闭数据库，直接读写你的日记。下面是一份真实的纯文本日记正本——停用插件后，你的所有思考、批注出处与任务复选框依然清清楚楚：

![纯文本 Markdown 日记实拍（2027-01-02.md）：清晰呈现时间标题记录、四类阅读批注引文、双链标签与纯文本结构。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/source.png)

```markdown
## 记录

### 09:20:00

[[深度工作的边界#二、工具应当退后一步]]
> 真正顺手的工具，应该站在原生文件这一边，而不是把你的思考锁进专有数据库。

值得放在 1.0 发布会收尾的一句话——工具应该替人减负，离开也依然自由。 #阅读 #金句
<!-- wb:quote kind="quote" -->

## 工作台

### 创作

- [ ] 完成《2027 个人知识工作流》开篇终稿 ⏳ 2027-01-02 📅 2027-01-05 ⏫
  > 来源：[[2027-01-02#09:20:00|2027-01-02 09:20]]
```

- **时间标题即稳定锚点**：工作台创建记录使用 `### HH:mm:ss`，也兼容手写 `### HH:mm`。
- **原生兼容 Tasks 插件**：复选框状态（`[ ]` / `[/]` / `[x]` / `[=]` / `[-]`）、计划日期（`⏳`）、截止日期（`📅`）、优先级、完成日期与重复规则（`🔁`）均沿用 Tasks 写法。
- **从 Thino 等工具无损迁移旧记录**：在库根目录启动可读写本地文件的 Agent，发送下方指令即可按[迁移指南](https://github.com/beaufang/daily-workbench/blob/main/RECORD-MIGRATION.md)先备份、核对清单后再转换：

```text
请根据 https://raw.githubusercontent.com/beaufang/daily-workbench/main/RECORD-MIGRATION.md 帮我把这个库的旧日记记录迁移到 Daily Workbench。
```

---

## 完整功能清单

<details>
<summary>展开查看全部 8 大模块完整功能</summary>

### 随手记：先把想法落地
- **双栏与窄屏自适应**：左栏记录、右栏任务；窄窗与手机自动切为「记录 / 任务」单栏页签。
- **边写边预览**：加粗、斜体、高亮、行内代码、双链和行内待办即时渲染并完整继承主题配色；列表按 `Enter` 续写、`Tab` / `Shift + Tab` 升降级。
- **智能补全与附件**：输入 `[[` 补全笔记、`#` 补全标签、`@` 调用常用笔记；粘贴或拖入图片文件自动归档附件。
- **多入口记录**：工作台左栏、全局「快速记录」闪记框、自动关联当前阅读笔记的「右侧边栏记录框」，以及可分屏的「独立写作标签页」。
- **筛选与沉淀**：按标签、关联笔记、时间范围、链接类型和星标组合筛选，配合热力日历回看；单条或多选一键「沉淀到笔记」。

### 阅读批注与回顾
- **无污染离岸批注**：选中文字即可带出处与四类意图标记（金句 / 疑问 / 商榷 / 待实践）写入今日日记，原文零改动；侧栏集成待消化状态控制与整篇批注按章节「汇总沉淀」，支持原文虚线下划线与角标回显、悬停预览、调整批注范围、导出批注图集与撤销。
- **记录间批注线程**：给任意日记记录追加批注，以折叠线程呈现不打断时间流。
- **重读旧积累**：历史上的今天、随机漫步、随机抽取笔记 `==高亮==` 摘录、按 Frontmatter 管理「待消化笔记」。

### 任务执行与专注系统
- **批量三层任务树与快捷录入**：支持大纲缩进批量拆出三层任务树（单批最多 100 条、一次撤销），以及 `#清单 !高 @明天 @计划今天 >父任务 *` 快捷语法与实时预览。
- **双日期分离与双格式复制**：计划日期（`⏳`）与截止日期（`📅`）独立排期；单条/多选支持「复制任务文本」与「复制为 Markdown」；原生 `#标签` 按需浮现筛选与批量管理。
- **沉浸专注画布与无污染时长**：独立本机专注槽位、单任务沉浸专注画布、桌面底部状态栏常驻胶囊；有效时长自动沉淀至任务正本（带 3 小时忘关保护与一键撤回），不污染今日记录正文。
- **看板与防积灰**：支持状态/清单/优先级/排期看板与近 30/90/180 天时间范围筛选、进行中超限软提示、「整理静置任务」无压分拣，以及可选的库内其他笔记待办聚合。

### 长期目标
- 独立目标笔记与三层任务树；进行中目标任务自动投影进日常工作台；置顶快捷条一键打卡、月历补打与撤销；数值指标与周/月/90 天趋势统计；自然周/月周期配额计划；带日记证据引用的阶段复盘与目标战报图。

### 全周期复盘与八样式分享图
- 今日收口、任意周复盘、月度回望与年度回望（52 周热力图、12 个月节奏、季度高频主题演变、专注去向拆解、已达成里程碑），支持一键合成笔记、复制 Markdown 与安全追加写入周期笔记。
- 分享为图片：**Obsidian 主题**（跟随深浅模式与主题配色）、**工作台主题**（内置纸墨配色）及精装、美术馆、墨夜、霜玫、杏纱、暮霭六款精选版式；4:5 / 3:4 / 1:1 三种比例；全本地离线渲染表格、Mermaid 图表与战报图，自动分页。

### 统一导航、设置搜索与跨端采集
- **统一「功能」菜单 & `Ctrl / Cmd + K`**：搜索直达任意功能，每台设备可单独固定 2 个常用入口；设置页分为四大域并内置**跨页即时搜索**。
- **内置 3 分钟体验样例**：支持一键创建示范样例目录并一键安全清理未修改文件。
- **记录隐私模式 (`Alt + P`)**：模糊记录内容，任务与长期目标照常可见；`Private/`、`.mdenc` 与敏感凭据始终屏蔽。
- **外部采集与 Agent 协同**：支持官方 `obsidian://daily-workbench` URI 协议（iOS 快捷指令、Raycast / uTools 与浏览器 Bookmarklet 直写记录、任务、打卡与文章批注）及离线直写规范（见[外部采集规范](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md)），并提供受控 [Agent 草稿接口](https://github.com/beaufang/daily-workbench/blob/main/AGENT-API.md)。

</details>

---

## 网络与数据

记录、任务、批注、目标、复盘与图片分享全部在本地完成，**没有账号、没有遥测、没有第三方后端**。

- **粘贴链接自动补全标题**：粘贴单独的公开 HTTP(S) 链接时会在后台读取网页标题（自动跳过本地、内网、含账号密码或敏感参数的地址）。可在「设置 → 记录与回顾」关闭记录框自动获取，或用 `Ctrl / Cmd + Shift + V` 粘贴纯文本。
- **剪贴板仅在你主动操作时访问**：用于粘贴图片/链接，以及复制代码块、任务、小结、周期报告或分享图。
- **分享图默认离线**：仅在你主动点击「加载外链图片」时才会请求公开 HTTP(S) 图片。
- **隐私模式仅做界面遮罩**：不加密也不修改你的原日记文件。
- **安装与更新**：通过 BRAT 安装或检查更新时需要访问 GitHub。

## 开发与集成

使用 [package.json](https://github.com/beaufang/daily-workbench/blob/main/package.json) 指定的 Node.js 版本和 PowerShell 7.3+，在仓库根目录运行：

```powershell
npm ci
npm run check
npm run build
```

- [English README](https://github.com/beaufang/daily-workbench/blob/main/README.en.md) · [Agent 草稿接口](https://github.com/beaufang/daily-workbench/blob/main/AGENT-API.md) · [外部采集规范](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md) · [长期目标说明](https://github.com/beaufang/daily-workbench/blob/main/docs/long-term-goals.md)
- [开发约定](https://github.com/beaufang/daily-workbench/blob/main/AGENTS.md) · [架构决策](https://github.com/beaufang/daily-workbench/tree/main/docs/adr/) · [合成库验收](https://github.com/beaufang/daily-workbench/blob/main/qa/README.md)

## 许可证

[MIT](https://github.com/beaufang/daily-workbench/blob/main/LICENSE) · Copyright © 2026 beaufang

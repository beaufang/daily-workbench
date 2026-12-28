# Daily Workbench · Obsidian 日记工作台

**把每一天，过成一条线。**

灵感散在便签里，待办堆在清单里，读完的书找不到批注——其实，它们本来就在同一天里。

Daily Workbench 在 Obsidian 里把**随手记录、无污染阅读批注、任务与看板、长期目标打卡、周复盘和插画级分享图**放进同一个工作台。默认继承你的 Obsidian 主题（如 Things、Minimal 等），电脑端与手机端同样清爽顺手；而你写下的每一行，始终是你本地硬盘里的普通 Markdown 日记。**没有账号，没有云端锁定；停用插件后，一切照样可读、可勾选、可追溯。**

![Daily Workbench 产品封面：把每一天，过成一条线——Things 主题电脑端、手机端与插画级分享图全览](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/hero-cover.png)

> ▶ **[观看宣传片（B站）][demo]** · ⚡ **[快速安装](#安装方式)** · 📱 **[手机端体验](#手机端体验)** · 🎨 **[六款分享图](#六款插画级分享图)** · 📄 **[纯文本正本](#日记里保存了什么)** · 🌐 **[English](https://github.com/beaufang/daily-workbench/blob/main/README.en.md)**
>
> *本文全部实拍均使用 Obsidian 社区主题 **Things** + Daily Workbench 默认「跟随 Obsidian 主题」。*

[demo]: https://www.bilibili.com/video/BV1LAS5z3EiW

<details>
<summary>English · Quick start</summary>

Daily Workbench keeps your notes and tasks side by side in Obsidian. Capture a thought, turn it into a task linked to the original note, and review your week. Everything stays in local Markdown files you can read even after disabling the plugin.

## Installation

1. In Obsidian 1.8.7 or later, open **Settings → Community plugins → Browse**.
2. Search for **Daily Workbench**, select **Install**, then **Enable**.

## Usage

Click the house icon in the ribbon. Type a thought and press `Ctrl + Enter` (Mac: `Cmd + Enter`) to save it to today's daily note. Click the date to open that note and see the entry.

[Read the full English guide](https://github.com/beaufang/daily-workbench/blob/main/README.en.md)

</details>

---

## 为什么很多 Obsidian 用户装上就离不开了？

| 日常痛点 | Daily Workbench 的解法 |
| --- | --- |
| **记下来的想法总是石沉大海** | 左栏随手记，**一键（或拖拽）转为右栏任务**，任务下方永远留着指回原始记录的双链，几天后再看依然知道来龙去脉。 |
| **做读书批注把原文改得乱七八糟** | 选中文章金句右键批注，引文、章节出处和想法自动落进今日日记，**原文一字不改**；重读时悬停虚线即可回看。 |
| **工具越换越多，数据和习惯越拆越散** | 记录、任务、打卡、复盘全部写入标准 Markdown 日记（**原生兼容 Tasks 语法**），不建专有数据库，离开插件也完全自由。 |
| **插件界面丑，和自己的主题格格不入** | 默认**跟随当前 Obsidian 主题**与深浅模式（亦可选内置纸页主题），桌面端与手机端视觉自然统一。 |

### 与你现有的 Obsidian 零冲突

- **已经在用 Tasks 插件？** 截止日期、优先级、完成日期与重复规则完全沿用 Tasks 写法，Tasks 插件可直接查询。
- **有自己的日记目录与模板？** 自动识别核心「日记」与 Periodic Notes；`## 记录`、`## 工作台` 和任务清单名均可自由修改。
- **想从 Thino / Memos 迁过来？** 附带安全的[旧记录迁移指南](https://github.com/beaufang/daily-workbench/blob/main/RECORD-MIGRATION.md)，先备份核对再转换。

---

## 一条线走完你的一天与一周

### 1. 双栏工作台：左边记想法，右边推进今天

打开工作台，左栏按时间线随手记录，**加粗、高亮、行内代码、双链与行内待办边写边预览**；右栏汇集「今日聚焦」任务与置顶长期目标。按 `Alt + P` 可一键模糊左侧记录保护隐私，共享屏幕时任务照常可见。

![Daily Workbench 浅色双栏工作台（Things 主题）：左侧实时预览记录流与阅读批注，右侧置顶目标打卡条与三层任务树。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/overview.png)

<details>
<summary>点击展开深色模式实拍（Things Dark）</summary>

![Daily Workbench 深色双栏工作台（Things 主题）：自动跟随 Obsidian 深色模式，保持柔和对比度与清晰层级。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/overview-dark.png)

</details>

### 2. 无污染阅读批注：原文零改动，思考有出处

读笔记时看到打动你的句子，选中右键「批注到工作台」。引文、出处链接和你的想法自动写入今日日记，原文文件字节零改动。下次再读这篇笔记，被批注的句子下方会带起细腻的虚线下划线与角标，悬停即可回看当时的思考，一键跳回原日记或工作台。

![阅读模式中，被批注的句子下方弹出悬停批注卡，显示时间、章节、想法内容，并可一键在工作台查看或跳回原日记。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/annotation.png)

### 3. 想法一秒变任务，三层任务树与宽屏看板

鼠标移到任意记录点「快速转为任务」（或直接拖到右侧），第一行自动成为任务标题，完整上下文与来源链接稳稳留存。支持 `#清单 !高 @明天 >父任务 *` 快捷语法、三层任务树、顶部单槽「正在专注」计时，以及按状态、清单、优先级或排期分组的宽屏看板。

![宽屏任务看板（Things 主题）：待开始、进行中与已完成分列展示，卡片上清晰呈现清单、优先级、到期日与子任务进度。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/board.png)

### 4. 长期目标与习惯打卡：把大愿望拆成每一天

把想坚持一整年的写作、阅读或运动放进「长期目标」。每个目标是一篇独立笔记，置顶后在任务栏顶部**顺手一点就能打卡**；打开详情可看七日节奏、周/月/近 90 天柱状趋势统计、月历补打与带日记证据的阶段复盘。

![长期目标趋势统计（Things 主题）：展示打卡天数、次数、累计投入柱状图、周计划达成率与阶段复盘记录。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/goals.png)

### 手机端体验

离开电脑，节奏也不会断。手机端同样原生继承你的 Obsidian 主题：顶栏直达**记录 / 任务 / 目标**，单行输入框点开即记且贴合输入法不遮挡，底部上滑呼出「全部功能」抽屉，在手机读文章时也能从菜单一键「分享为图片」。

![Daily Workbench 手机端实拍（Android Obsidian + Things 主题）：展示单行展开速记、底部全部功能抽屉、三层任务树与手机一键分享整篇为图片。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/mobile-showcase.png)

### 六款插画级分享图

写完一段好记录或一篇深度长文，从菜单一键「分享为图片」；此外还支持从**周/月/年复盘与长期目标生成战报卡**、从**跟读侧栏生成精读批注图集**、从**记录多选与专题线程生成合集卡片**。内置**精装、美术馆、墨夜、霜玫、杏纱、暮霭**六款成品版式，精装支持中文短句竖排；标题、引用、代码块、**Markdown 表格与 Mermaid 流程图**全部在本地离线渲染为 1600px 高清 PNG，长文自动分页，发小红书、朋友圈或公众号都体面出片。

![六款插画级分享图实拍效果：精装、美术馆、墨夜、霜玫、杏纱与暮霭，完整排版引用块、Mermaid 流程图与 Markdown 表格。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/share-showcase.png)

### 日收口与周期回望：把散落记录长成作品

每天下班前用「今日收口」检查完成与顺延；周末、月底或年底打开复盘弹窗，自由切换**任意周、月度回望与年度回望**——查看热力日历、52 周热力图、12 个月节奏、季度主题演变、长期目标投入配额与已达成里程碑，点「一键合成笔记」整理成草稿，或「写入周期笔记」安全追加到你的周记、月记与年记中。

![本周复盘弹窗：汇总本周完成项、记录数、高频主题、长期目标投入以及值得沉淀的记录，支持一键合成笔记与复制周报。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/weekly.png)

---

## 安装方式

适用于 **Obsidian 1.8.7 及以上**（桌面端提供完整双栏、拖拽与悬停体验；移动端支持单栏页签、底部功能抽屉与手机出图）。

### 方式一：社区插件市场（推荐）

在 Obsidian **「设置 → 第三方插件 → 浏览」** 中搜索 `Daily Workbench`，点击**安装**并**启用**。

### 方式二：通过 BRAT 抢先体验

1. 在社区插件市场安装并启用 [BRAT](https://github.com/TfTHacker/obsidian42-brat)。
2. 打开 **「设置 → BRAT → 添加 Beta 插件」**，粘贴下方仓库地址并勾选安装后启用：

   ```text
   https://github.com/beaufang/daily-workbench
   ```

> **30 秒上手**：启用后点击左侧栏的房子图标（或执行命令「打开工作台」），在左栏写下第一条想法，按 `Ctrl / Cmd + Enter` 即可写入今日日记；点顶栏日期就能打开原日记核对。

<details>
<summary>从旧版插件 ID（<code>0.66.x</code> / <code>obsidian-home</code>）升级迁移</summary>

从 `0.67.0` 起，插件 ID 为 `daily-workbench`。已安装旧版 `obsidian-home` 的用户请先备份 `.obsidian/` 并停用旧版，再安装新版，然后将备份的 `data.json`、`view-state.json`、`history.json` 复制到 `.obsidian/plugins/daily-workbench/`（不要复制旧程序文件）。原有日记、任务 ID 和来源双链均无需改动。

如需迁移旧版配置格式，可在源码仓库根目录运行 `node scripts/migrate-vault-config.mjs --vault "<库路径>"` 预览后再应用。

</details>

---

## 日记里保存了什么

工作台不建封闭数据库，直接读写你的日记。下面是一份真实的纯文本日记正本——停用插件后，你的所有思考、来源双链与任务复选框依然清清楚楚：

![纯文本 Markdown 日记实拍（2026-12-25.md）：清晰呈现时间标题记录、引用批注、双链标签与标准 Tasks 任务复选框。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/source.png)

```markdown
## 记录

### 09:45:00

补一张本地 Markdown 闭环对比图
把「随手记 → 批注 → 任务 → 复盘」画成一张简洁流程图，放进第二章。 [[写作是一种慢思考]] #创作

## 工作台

### 创作

- [x] 补一张本地 Markdown 闭环对比图 ✅ 2026-12-25
  > 来源：[[2026-12-25#09:45:00|2026-12-25 09:45]]
```

- **时间标题即稳定锚点**：工作台创建记录使用 `### HH:mm:ss`，也兼容手写 `### HH:mm`。
- **原生兼容 Tasks 插件**：复选框状态（`[ ]` / `[/]` / `[x]` / `[=]` / `[-]`）、截止日期、优先级、完成日期与重复规则均沿用 Tasks 写法。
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
- **边写边预览**：加粗、高亮、行内代码、双链和行内待办即时渲染；列表按 `Enter` 续写、`Tab` / `Shift + Tab` 升降级。
- **智能补全与附件**：输入 `[[` 补全笔记、`#` 补全标签、`@` 调用常用笔记；粘贴或拖入图片文件自动归档附件。
- **多入口记录**：工作台左栏、全局「快速记录」闪记框、自动关联当前阅读笔记的「右侧边栏记录框」，以及可分屏的「独立写作标签页」。
- **筛选与沉淀**：按标签、关联笔记、时间范围、链接类型和星标组合筛选，配合热力日历回看；单条或多选一键「沉淀到笔记」。

### 阅读批注与回顾
- **无污染离岸批注**：选中文字即可带出处与可选意图标记（金句 / 疑问 / 商榷 / 待实践）写入今日日记，原文零改动；侧栏集成待消化状态控制与整篇批注「汇总沉淀」，支持原文虚线下划线与角标回显、悬停预览、调整批注范围与撤销。
- **记录间批注线程**：给任意日记记录追加批注，以折叠线程呈现不打断时间流。
- **重读旧积累**：历史上的今天、随机漫步、随机抽取笔记 `==高亮==` 摘录、按 Frontmatter 管理「待消化笔记」。

### 任务执行系统
- **一键转任务与跨栏拖拽**：任务永远附带来源记录链接，随时回看当初背景。
- **快捷录入语法**：`#清单 !高 @明天 >父任务 *` 实时补全并显示写入预览。
- **三层任务树与五种状态**：根任务、子任务、孙任务各自独立管理日期、优先级与状态（待开始/进行中/已完成/已暂停/已取消）。
- **重复任务与专注**：支持每天、工作日、每周、每月、每年及 `when done`；顶部单槽「正在专注」计时，「记一笔」记录进展并自动关联任务。
- **防积灰与全库待办**：进行中超限软提示、「整理静置任务」无压分拣，并可选在「全部任务」聚合其他笔记里的复选框待办。

### 长期目标
- 独立目标笔记与三层任务树；置顶快捷条一键打卡、月历补打与撤销；数值指标与周/月/90 天趋势统计；自然周/月周期配额计划；带日记证据引用的阶段复盘。

### 复盘与分享
- 今日收口（完成总结、顺延任务、复制今日小结）与本周复盘（高频主题、目标投入、一键合成笔记、复制周报）。
- 分享为图片：精装、美术馆、墨夜、霜玫、杏纱、暮霭六款样式；4:5 / 3:4 / 1:1 三种比例；本地渲染表格与 Mermaid 图表，自动分页，手机也可从菜单一键分享整篇笔记。

### 统一导航、自动化与细节体验
- **统一「功能」菜单 & `Ctrl / Cmd + K`**：搜索直达任意功能，每台设备可单独固定 2 个常用入口。
- **记录隐私模式 (`Alt + P`)**：模糊记录内容，任务与长期目标照常可见；`Private/`、`.mdenc` 与敏感凭据始终屏蔽。
- **外部采集与 Agent 协同**：支持官方 `obsidian://daily-workbench` URI 协议（iOS 快捷指令、Raycast / uTools 与浏览器 Bookmarklet 直写记录、任务、打卡与文章批注）及离线直写规范（见[外部采集规范](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md)），并提供受控 [Agent 草稿接口](https://github.com/beaufang/daily-workbench/blob/main/AGENT-API.md)。

</details>

---

## 网络与数据

记录、任务、批注、目标、复盘与图片分享全部在本地完成，**没有账号、没有遥测、没有第三方后端**。

- **粘贴链接自动补全标题**：粘贴单独的公开 HTTP(S) 链接时会在后台读取网页标题（自动跳过本地、内网、含账号密码或敏感参数的地址）。可在「设置 → 常规」关闭记录框自动获取，或用 `Ctrl / Cmd + Shift + V` 粘贴纯文本。
- **剪贴板仅在你主动操作时访问**：用于粘贴图片/链接，以及复制代码块、小结、周报或分享图。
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

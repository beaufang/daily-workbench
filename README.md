# Daily Workbench · Obsidian 日记工作台

**随手记下想法，一键转成任务，随时回到当时的记录。**

Daily Workbench 把每天的记录和跨天的任务放在同一个窗口里：左边写下想法，右边安排今天要做的事。记录、任务、批注、目标和复盘都以普通 Markdown 写进你自己的日记。没有账号，没有后端；停用插件后，这些内容照样可读、可勾选、可追溯。

**语言：** 简体中文 · [English](https://github.com/beaufang/daily-workbench/blob/main/README.en.md)

[功能清单](#功能清单) · [安装方式](#安装方式) · [观看演示 · 1 分 09 秒][demo] · [工作流示例](#从阅读批注到任务复盘) · [日记格式](#日记里保存了什么) · [网络与数据](#网络与数据)

[![Daily Workbench 宣传片《让每一条记录都有下文》，点击封面在 Bilibili 观看。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/resouces/%E5%B0%81%E9%9D%A2%E6%B5%B7%E6%8A%A5.png)][demo]

[demo]: https://www.bilibili.com/video/BV1snywzkEsL

## 为什么选 Daily Workbench

- **记录和任务不分家。** 任何一条记录都能一键变成任务，任务下方永远留着指回原始记录的链接。
- **数据就是普通 Markdown。** 日记、任务、批注和目标都保存在你的文件里。换设备、换工具或停用插件，内容不丢。截止日期、优先级和重复规则沿用 Tasks 的写法，Tasks 插件可以直接查询。
- **一条链路走完一天一周。** 记录 → 任务 → 长期目标 → 今日收口 → 本周复盘 → 分享成图，都在同一个工作台里完成。
- **本地优先。** 没有账号、遥测和第三方后端。联网功能包括粘贴链接时补全标题和主动加载分享图中的外链图片，细节见[网络与数据](#网络与数据)。

## 功能清单

### 随手记：先把想法落地

- **双栏工作台。** 左边按时间写下记录，右边安排任务；窗口变窄时自动收成两个页签。
- **边写边预览。** 加粗、高亮、行内代码、双链即时渲染。列表项按 `Enter` 续写，`Tab` 和 `Shift + Tab` 调整层级。
- **补全与附件。** 输入 `[[` 补全笔记，`#` 补全标签，`@` 调用常用笔记；粘贴或拖入文件即可添加附件。
- **三个记录入口。** 工作台左栏常驻记录框；命令「快速记录」弹出闪记框；「在右侧边栏打开记录框」让你边读边记，并自动带入当前笔记的双链。
- **独立写作标签页。** 长文在可分屏的标签页里写，重启后恢复草稿。支持原位更新同一条记录、连续速记和话题前缀锁定。
- **找得到，也理得清。** 按标签、关联笔记、时间范围和星标筛选，用热力日历按天回看，常用筛选器最多保存 8 条。
- **沉淀到笔记。** 把记录追加到指定笔记的章节，或多选记录一键合成新笔记，并附上原日记链接。

### 阅读批注：读到哪，记到哪

- **选中即批注。** 在笔记里选中原文，执行「批注选中内容到工作台」或右键「批注到工作台」。引文、出处链接和你的想法一起写进今日日记，原文一字不改。
- **在原文处回看。** 被批注的句子带虚线下划线和角标，悬停即可看到当时的想法，一键跳回原日记。
- **记录之间也能对话。** 给任意一条记录加批注，批注以折叠线程显示，不打断时间线。
- **重读旧摘录。** 设置回顾笔记目录后，「回顾笔记高亮」随机抽出笔记中的 `==高亮==`，可以直接以它为引文写一条新批注。
- **待消化笔记。** 按笔记属性筛出还没读完的笔记，就地标为已消化，或暂缓几天再看。

### 任务：每件事都知道从哪来

- **一键转任务。** 鼠标移到记录上点「快速转为任务」，或把记录拖进任务栏。第一行成为任务标题，完整记录保留，任务下方附带来源链接。
- **一行写完属性。** `#清单 !高 @明天 >父任务 *` 这样的快捷语法，带实时补全和写入预览。
- **三层任务树。** 子任务和孙任务各有自己的日期、优先级和状态，可以升降级、拖动归类。
- **今日聚焦、排期和看板。** 进行中、今天到期、逾期和已聚焦的任务汇于一处；拖动即可改期，看板可按状态、清单、优先级或排期分组。
- **五种状态与重复任务。** 待开始、进行中、已完成、已暂停、已取消。重复任务支持每天、工作日、每周、每月、每年和 `when done`，完成一期自动生成下一期。
- **专注与进展。** 把任务设为「正在专注」，顶部显示本次已投入的时间；「记一笔」随时记下进展、问题或经验，并自动关联任务。
- **不让任务积灰。** 进行中的任务超过上限时会收到提醒；「整理静置任务」带你逐条处理长期没有安排的任务。
- **聚合全库待办。** 开启后，其他笔记里的复选框任务也出现在「全部任务」，勾选会写回原笔记。

### 长期目标：把大目标落到每一天

- **独立的目标笔记。** 每个长期目标是一篇笔记，带自己的三层任务树，与日记任务分开管理。
- **打卡。** 一键打卡、补打和撤销，可以带数值和短注。常用的目标置顶后，在任务栏顶部直接打卡。
- **数值和趋势。** 给目标设一个指标，例如练习分钟数，按本周、本月和近 90 天查看累计。
- **周期计划。** 设定每周或每月的打卡配额，知道自己是否跟得上节奏。
- **阶段复盘。** 对照目标和实际记录写复盘，可以追加到目标笔记，也可以把结论转成任务。

### 复盘：日收口，周回看

- **今日收口。** 一屏检查今天完成了什么、哪些任务要顺延。记录可以直接转任务，也能一键复制今日小结。
- **本周复盘。** 本周脉搏、高频主题、值得沉淀的记录、静置任务体检和目标投入放在一起看；可以「一键合成笔记」或「复制周报」。
- **回顾历史记录。** 随机漫步、历史上的今天、高亮摘录、待消化笔记，四种方式把旧记录重新翻出来。

### 分享为图片

- **六款样式。** 精装、美术馆、墨夜、霜玫、杏纱、暮霭。精装可以把中文短句竖排。
- **排版可控。** 4:5、3:4、1:1 三种比例，紧凑、标准、大字三档字号，标题和署名都可以改。
- **内容完整。** 标题、引用、清单、代码和表格都能排进图里。长文自动分页，表格续页重复表头，Mermaid 图表在本地渲染。
- **手机分享整篇。** 点正文上方的「分享整篇为图片」。预览中可点「加载外链图片」，把网页或图床图片排进分享图。
- **导出方式齐全。** 保存到附件、复制、下载单页，或调起系统分享。

### 自动化与集成

- **外部工具直接写入。** 手机上的其他应用、脚本或 Agent 按[外部采集规范](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md)往同一份日记追加记录或任务，工作台自动识别。
- **Agent 草稿接口。** 在 Obsidian 内运行的 Agent 可以读取脱敏后的摘要，把任务草稿交给你确认后再写入，或把文字送进记录框。详见 [Agent 草稿接口](https://github.com/beaufang/daily-workbench/blob/main/AGENT-API.md)。

### 顺手的使用体验

- **跟随你的主题。** 默认使用当前的 Obsidian 主题，也可以切换为内置主题。弹出窗口与主窗口保持一致。
- **共享屏幕不泄露。** 按 `Alt + P` 开启记录隐私模式，遮住记录内容，任务照常可见。
- **不碰敏感文件。** 「排除目录」由你决定；`Private/`、加密文件和凭据文件始终不读取。
- **快捷键随时查。** 在工作台按 `?` 查看全部快捷键。

## 安装方式

适用于 **Obsidian 1.8.7 及以上**。以桌面端为主：移动端可以安装，使用单栏布局，拖拽和悬停类操作不可用。

### 社区插件市场（推荐）

在 Obsidian「设置 → 第三方插件 → 浏览」中搜索 `Daily Workbench`，安装并启用。

### 通过 BRAT 抢先体验

使用 [BRAT](https://github.com/TfTHacker/obsidian42-brat) 安装并跟踪测试版本：

1. 在 Obsidian 的「设置 → 第三方插件」中打开社区插件市场，搜索 `BRAT`，安装并启用。
2. 打开「设置 → BRAT」，在「Beta 插件列表」中点击「添加 Beta 插件」（Add beta plugin）。
3. 粘贴下方仓库地址。验证通过后，选择「最新版本」，勾选「安装后启用此插件」，点击「添加插件」。

   ```text
   https://github.com/beaufang/daily-workbench
   ```

> **从旧版升级**　从 `0.67.0` 起，插件 ID 为 `daily-workbench`。已安装 `obsidian-home` 的用户请先备份配置并停用旧版，避免两个版本同时处理日记。

<details>
<summary>从 0.66.x 及更早版本迁移</summary>

1. 关闭 Obsidian，把库内的 `.obsidian/` 备份到库外，再打开 Obsidian 并停用旧版。若 BRAT 已跟踪这个仓库，先在 BRAT 列表中移除旧条目。
2. 按上述步骤安装新版，选择 `0.67.0` 或更高版本，暂时取消勾选「安装后启用此插件」。关闭 Obsidian。
3. 从备份的 `plugins/obsidian-home/` 将已有的 `data.json`、`view-state.json` 和 `history.json` 复制到库内的 `.obsidian/plugins/daily-workbench/`。如果新版目录已有配置，先核对差异。不要复制旧版程序文件。
4. 将停用的旧插件目录移到库外，重新打开 Obsidian 并启用 Daily Workbench。重新绑定工作台快捷键，重新打开工作台并保存常用工作区。外部集成需要将插件 ID 和命令前缀改为 `daily-workbench`。

日记、任务 ID 和来源双链不需要改动。

</details>

### 写下第一条记录

如果你已经在用核心插件「日记」或 Periodic Notes，工作台会自动识别日记来源。也可以在插件设置的「常规 → 日记来源与章节」中指定目录和文件名格式，手动配置优先。

点击左侧工具栏的房子图标，或在命令面板执行「打开工作台」。在左栏写下想法，按 `Ctrl + Enter` 或 `Cmd + Enter` 保存。点击顶栏日期，就能在当天的日记中看到它。

![工作台双栏视图。左侧是按时间排列的记录和阅读批注，右侧是进行中、今天到期和已关注的任务。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/overview.png)

*截图取自示例库，使用工作台内置主题。工作台默认跟随你当前的 Obsidian 主题，可在「常规 → 工作台主题」切换。*

已有自己的日记模板？默认的 `## 记录` 和 `## 工作台` 都可以改名。在「常规」中填入模板已有的二级标题名称，在「清单」中设置任务分组。

## 从阅读批注到任务复盘

下面用一个发布日的例子，串起记录、批注、任务和复盘。

### 读到一句话，把想法留在日记里

准备发布页时，你在设计备忘里读到一句值得引用的话。选中原文，执行「批注选中内容到工作台」，记下这句话适合放在哪里。也可以只摘录原句，稍后再补想法。

工作台把**引文、出处和批注**一起写进今日日记，原文文件保持不变。下次读到这里，悬停在虚线下划线上就能看到当时的想法，也可以跳回原日记。

![阅读模式中，带虚线的原句下方弹出批注卡，显示时间、所在章节、批注内容和原日记入口。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/annotation.png)

### 让任务带着来源

这条批注提到了一个具体动作。把它单独记下来，第一行写要做什么，第二行写为什么。

> 补一张纯文本日记对比图<br>
> 展示禁用插件后照样可读可勾。[[发布清单]] #文案

将鼠标移到记录上，点击「快速转为任务」，也可以把记录拖到右栏。工作台用第一行生成任务标题，保留完整记录，并在任务下方添加来源链接。

几天后再打开任务详情，点击「来源记录」，就知道这张图要展示什么。下图是同一项任务在日记里的样子。点击 **09:34** 的来源链接，也能跳回那条记录。

![Obsidian 日记中的任务列表。「补一张纯文本日记对比图」已勾选，下方的来源链接指向当天 09:34 的记录。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/source.png)

### 安排今天，跟进跨天的任务

「今日聚焦」把进行中、今天到期、已逾期和已关注的任务汇到一起。需要调整计划时，切到「排期」拖动改期，或在看板上按状态、清单、优先级和排期分组。

![按状态分组的宽屏看板。待开始、进行中、已完成和已暂停分列展示，卡片上可见清单、到期日和子任务进度。](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/board.png)

跨天的工作拆成三层任务树，用重复任务处理周期性事务。需要坚持几个月的事，放进「长期目标」，在那里打卡、看趋势、写阶段复盘。目标笔记的格式见[长期目标说明](https://github.com/beaufang/daily-workbench/blob/main/docs/long-term-goals.md)。

### 周末回看，把散落的记录写成一篇笔记

用「今日收口」检查当天完成了什么、哪些任务需要顺延。到周末，执行「本周复盘」，就能看见这一周常提到的笔记、标签和各清单的完成情况。

示例中，`发布清单` 这一周被提到 7 次。点击「一键合成笔记」，可以把下方的 3 条记录整理成一篇草稿。点击「复制周报」，则可以把 Markdown 粘贴到自己的周记里。

<img src="https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/weekly.png" width="560" alt="本周复盘显示完成 14 项任务、记录 14 条，下方列出高频主题、值得沉淀的记录和下周待续任务。">

## 日记里保存了什么

工作台直接读写日记。以刚才的任务为例，这是它在 `2026-12-12.md` 中的简化写法，省略了插件用于定位任务的注释和部分日期标记。

```markdown
## 记录

### 09:34:00

补一张纯文本日记对比图
展示禁用插件后照样可读可勾。[[发布清单]] #文案

## 工作台

### 工作

- [x] 补一张纯文本日记对比图 ✅ 2026-12-12
  > 来源：[[2026-12-12#09:34:00|2026-12-12 09:34]]
```

- **时间标题是链接的落点。** 工作台创建记录时使用 `HH:mm:ss`，也能读取手写的 `HH:mm`。编辑正文时保留原时间标题，已有链接就能继续定位。
- **勾选状态和完成日期分开保存。** 在 Obsidian 里直接勾选，工作台会识别 `[x]`。如果没有 `✅ YYYY-MM-DD`，这项任务会显示在「全部任务 → 已完成 → 全部完成 → 完成日期未知」，不会被算进某一天的完成数。
- **任务按清单分组。** 三级标题是清单名，缩进表示上下级。工作台用 `<!-- wb:id=… -->` 定位任务，手动编辑时请保留已有 ID。

想迁移 Thino 等工具里的旧记录？在 Obsidian 库根目录启动能读写本地文件的 Agent，发送下面这句话。按[迁移指南](https://github.com/beaufang/daily-workbench/blob/main/RECORD-MIGRATION.md)，Agent 先说明备份方案，征得同意后备份。等你核对转换清单、选择只生成副本或写回原日记后，才开始转换。

```text
请根据 https://raw.githubusercontent.com/beaufang/daily-workbench/main/RECORD-MIGRATION.md 帮我把这个库的旧日记记录迁移到 Daily Workbench。
```

<details>
<summary>主题、来源范围与本机设置</summary>

- 「常规 → 工作台主题」默认使用「跟随 Obsidian」，也可切换到「工作台内置」。升级时保留已保存的选择。
- 「排除目录」决定工作台可访问的来源。工作台还会屏蔽 `Private/`、`.mdenc` 文件和识别出的凭据。
- `data.json` 保存通用设置、常用筛选器和进行中上限。`view-state.json` 保存本机布局、视图偏好和记录隐私模式，`history.json` 保存本机打开历史。
- 旧版偏好会在本机文件写入成功后从共享设置中清理。未提交的记录框和侧栏草稿可通过工作区恢复。

</details>

<details>
<summary>从旧版迁移设置</summary>

在源码仓库根目录运行预览。每个待补充的回顾目录可单独传一次 `--review-folder <库内相对路径>`。

```sh
node scripts/migrate-vault-config.mjs --vault "<库路径>"
```

核对预览后，暂停插件对设置的写入，保留原参数并追加 `--apply --expect <预览的 sha256> --backup <库外备份路径>`。脚本只更新插件的 `data.json`，清理旧语言覆盖选项，保留清单顺序、隐藏状态和显式章节设置。

</details>

## 网络与数据

记录、任务、复盘和图片分享都在本地完成，没有账号、遥测和第三方后端。

- **链接标题。** 粘贴单独的网页链接时，输入框会在后台请求该网址以补全网页标题，不阻塞输入。请求前会跳过本地、内网、带账号密码或含敏感参数的链接；目标网站会看到这次访问。在记录框中，可以通过「设置 → 常规 → 粘贴链接时自动获取网页标题」关闭；任务输入框目前不受此开关控制。任何输入框都可以用 `Ctrl + Shift + V`（Mac 为 `Cmd + Shift + V`）粘贴纯文本，跳过标题获取。
- **剪贴板只在你操作时使用。** 粘贴图片或链接，以及复制代码块、引用、今日小结、周报和分享图。
- **分享图默认离线。** 点「加载外链图片」后，Obsidian 会请求本次分享中的公开 HTTP(S) 图片。图片网站会看到请求。插件跳过本地、内网、含账号密码或敏感参数的地址，不展开嵌入的笔记。需要代理时，请先让当前设备上的 Obsidian 能访问图片网站，再点「重试」。
- **隐私模式只是遮罩。** 记录原文件不会被加密或修改。
- **安装与更新。** 通过 BRAT 安装和检查更新时需要访问 GitHub。

## 开发与集成

使用 [package.json](https://github.com/beaufang/daily-workbench/blob/main/package.json) 指定的 Node.js 版本和 PowerShell 7.3+，在仓库根目录运行以下命令。

```powershell
npm ci
npm run check
npm run build
```

构建从 `src/main.ts` 生成 `main.js`，把 `styles/` 下的样式合并为 `styles.css`。本地安装时，将这两个文件和 `manifest.json` 一起复制到测试库的 `.obsidian/plugins/daily-workbench/`。

- [English README](https://github.com/beaufang/daily-workbench/blob/main/README.en.md) · [Agent 草稿接口](https://github.com/beaufang/daily-workbench/blob/main/AGENT-API.md) · [外部采集规范](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md)
- [开发约定](https://github.com/beaufang/daily-workbench/blob/main/AGENTS.md) · [架构决策](https://github.com/beaufang/daily-workbench/tree/main/docs/adr/) · [合成库验收](https://github.com/beaufang/daily-workbench/blob/main/qa/README.md) · [设置页截图检查](https://github.com/beaufang/daily-workbench/blob/main/qa/capture-settings.js)

## English overview

Daily Workbench is a workbench for Obsidian daily notes. Capture quick thoughts, turn them into linked tasks, track long-term goals, wrap up each day and week, and share notes as images — with everything stored as plain Markdown in your own daily notes.

- **Capture:** dual-pane workbench, a quick-log popup, a sidebar capture box, and a dedicated writing tab with live preview, attachments, and `[[` / `#` completion.
- **Annotate:** select a passage in any note and send the quote, a source link, and your comment to today's daily note. The original note is never modified.
- **Tasks:** convert any record into a task with a source backlink; three levels of subtasks, five states, a schedule view, a Kanban board, recurring tasks, and Tasks-compatible dates and priorities.
- **Goals and reviews:** goal notes with check-ins, metrics, and periodic plans; a daily wrap-up and a weekly review with one-click note synthesis and a Markdown weekly report.
- **Share:** export records and notes as 1600 px PNG images in six styles, with tables and Mermaid diagrams rendered locally.
- **Local-first:** no accounts, no telemetry, no backend. Network access covers pasted URL titles and remote images you choose to load for sharing. The clipboard is used only for your own copy and paste actions.

The interface is Chinese-first. English currently covers the top bar, core actions, the settings page, and the shortcut panel. Read the [full English README](https://github.com/beaufang/daily-workbench/blob/main/README.en.md).

## 许可证

[MIT](https://github.com/beaufang/daily-workbench/blob/main/LICENSE) · Copyright © 2026 beaufang

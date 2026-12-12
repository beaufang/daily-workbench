# Daily Workbench · Obsidian 日记工作台

**Capture notes, turn them into linked tasks, and review your week directly in your daily notes.**

Daily Workbench puts your daily journal entries and cross-day tasks side by side in one workspace while storing every record, task, and backlink directly in your plain Markdown daily notes—so everything stays readable and editable even if you disable the plugin.

> **Language:** [English Overview](#english-overview) · [中文完整说明](#中文完整说明)

## English Overview

- **Local-first Markdown source of truth:** All timestamped records, tasks (up to 3 levels), recurring rules, reading annotations, and source citations are written directly into your daily notes (compatible with core Daily Notes and Periodic Notes).
- **Capture & annotate:** Write quick notes with `[[wikilinks]]`, `#tags`, and attachments, annotate highlights from any vault note without modifying the source note, or expand into a dedicated writing tab.
- **Tasks & weekly review:** Turn any note into a linked task with one click, plan with Today Focus / Schedule / Kanban views, track long-term goals in separate goal notes, and synthesize weekly notes from recent records.
- **Desktop only:** Requires **Obsidian Desktop 1.8.0+**.
- **Network usage & privacy:** Core features run entirely offline. When you paste a standalone `http(s)` URL into a note or link-title field, the plugin fetches the page via Obsidian's `requestUrl` to retrieve its `<title>` (use `Ctrl/Cmd + Shift + V` to paste plain text without fetching). No telemetry, accounts, or third-party servers are used.
- **Installation:**
  - **Obsidian Community Plugins:** Open **Settings → Community plugins → Browse**, search for `Daily Workbench`, then install and enable it.
  - **BRAT (early releases):** Add `https://github.com/beaufang/daily-workbench` in [BRAT](https://github.com/TfTHacker/obsidian42-brat).

---

## 中文完整说明

**随手记下想法，一键转成任务，随时回到当时的记录。**

Daily Workbench 把每天的记录和跨天的任务放在同一个窗口。左边写下想法，右边安排今天要做的事。日常记录、任务和来源链接都写进你的 Markdown 日记。即使停用插件，你仍然可以编辑记录、勾选任务、追溯来源。

[安装方式](#安装方式) · [观看演示 · 1 分 09 秒][demo] · [使用示例](#从阅读批注到任务复盘) · [日记格式](#日记里保存了什么)

[![Daily Workbench 宣传片《让每一条记录都有下文》，点击封面在 Bilibili 观看。](resouces/封面海报.png)][demo]

[demo]: https://www.bilibili.com/video/BV1snywzkEsL

## 安装方式

适用于 **Obsidian 桌面版 1.8.0 及以上**。

- **社区插件市场（推荐）**：在 Obsidian「设置 → 第三方插件 → 浏览」中搜索 `Daily Workbench`，安装并启用。
- **通过 BRAT 抢先体验**：使用 [BRAT](https://github.com/TfTHacker/obsidian42-brat) 安装并跟踪测试版本：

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

![工作台双栏视图。左侧是按时间排列的记录和阅读批注，右侧是进行中、今天到期和已关注的任务。](docs/screenshots/overview.png)

*截图来自示例库，使用 Minimal 浅色主题。插件自带主题，无需另装 Minimal。*

已有自己的日记模板？默认的 `## 记录` 和 `## 工作台` 都可以改名。在「常规」中填入模板已有的二级标题名称，在「清单」中设置任务分组。

## 从阅读批注到任务复盘

### 读到一句话，把想法留在日记里

准备发布页时，你在设计备忘里读到一句值得引用的话。选中原文，在命令面板执行「批注选中内容到工作台」，记下这句话适合放在哪里。也可以只摘录原句，稍后再补想法。

工作台把**引文、出处和批注**一起写进今日日记，原文文件保持不变。下次读到这里，悬停在虚线下划线上就能看到当时的想法，也可以跳回原日记。

![阅读模式中，带虚线的原句下方弹出批注卡，显示时间、所在章节、批注内容和原日记入口。](docs/screenshots/annotation.png)

### 让任务带着来源

这条批注提到了一个具体动作。把它单独记下来，第一行写要做什么，第二行写为什么。

> 补一张纯文本日记对比图<br>
> 展示禁用插件后照样可读可勾。[[发布清单]] #文案

将鼠标移到记录上，点击「一秒转为任务」，也可以把记录拖到右栏。工作台用第一行生成任务标题，保留完整记录，并在任务下方添加来源链接。

几天后再打开任务详情，点击「来源记录」，就知道这张图要展示什么。下图是同一项任务在日记里的样子。点击 **09:34** 的来源链接，也能跳回那条记录。

![Obsidian 日记中的任务列表。「补一张纯文本日记对比图」已勾选，下方的来源链接指向当天 09:34 的记录。](docs/screenshots/source.png)

### 安排今天，跟进跨天的任务

「今日聚焦」把进行中、今天到期、已逾期和已关注的任务汇到一起。需要调整计划时，切到「排期」拖动改期，或在看板上按状态、清单、优先级和排期分组。

![按状态分组的宽屏看板。待开始、进行中、已完成和已暂停分列展示，卡片上可见清单、到期日和子任务进度。](docs/screenshots/board.png)

- **拆解任务**。最多支持三层。子任务可以单独安排日期、设置优先级和勾选完成。
- **专注一件事**。从任务行开始专注，在顶部计时、记进展或完成任务。
- **处理周期工作**。为任务设置重复规则。完成本期后，工作台按规则生成下一期，支持撤销。
- **管理长期目标**。在「目标」里维护独立的目标笔记和任务树。目标任务保存在目标笔记中，与日记任务分开管理。[了解长期目标](docs/long-term-goals.md)

### 周末回看，把散落的记录写成一篇笔记

用「今日收口」检查当天完成了什么、哪些任务需要顺延。到周末，执行「本周复盘」，就能看见这一周常提到的笔记、标签和各清单的完成情况。

示例中，`发布清单` 这一周被提到 7 次。点击「一键合成笔记」，可以把下方的 3 条记录整理成一篇草稿。点击「复制周报」，则可以把 Markdown 粘贴到自己的周记里。

<img src="docs/screenshots/weekly.png" width="560" alt="本周复盘显示完成 14 项任务、记录 14 条，下方列出高频主题、值得沉淀的记录和下周待续任务。">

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

- **时间标题是链接的落点**。工作台创建记录时使用 `HH:mm:ss`，也能读取手写的 `HH:mm`。编辑正文时保留原时间标题，已有链接就能继续定位。
- **勾选状态和完成日期分开保存**。在 Obsidian 里直接勾选，工作台会识别 `[x]`。如果没有 `✅ YYYY-MM-DD`，这项任务会显示在「全部任务 → 已完成 → 全部完成 → 完成日期未知」，不会被算进某一天的完成数。
- **任务按清单分组**。三级标题是清单名，缩进表示上下级。工作台用 `<!-- wb:id=… -->` 定位任务，手动编辑时请保留已有 ID。

## 更多用法

| 想做的事 | 操作 |
| --- | --- |
| 把随手记扩写成文章 | 放大编辑框，或执行「在独立标签页中专注记录」。支持附件、实时预览、持续编辑和连续速记。 |
| 边读边记 | 执行「在右侧边栏打开记录框」，可自动带入当前笔记的双链，并查看相关历史记录。 |
| 把零散想法归到项目笔记 | 用「沉淀到笔记」追加到指定章节，或多选记录合成新笔记，可附上原日记链接。 |
| 重读以前的摘录 | 在「常规」设置回顾笔记目录，再执行「回顾笔记高亮」，从 `==高亮==` 跳回原文。 |
| 共享屏幕时遮住记录 | 按 `Alt + P` 切换记录隐私模式。任务和任务详情仍然可见，原文件不会被加密。 |
| 查看库内其他笔记的任务 | 开启「聚合库内其他笔记任务」，在「全部任务」底部查看。勾选会写回原笔记。 |
| 从手机或脚本追加记录 | 按[外部采集规范](EXTERNAL-CAPTURE.md)写入同一份日记，再在桌面端查看。 |

<details>
<summary>记录、任务与快捷操作</summary>

- 顶栏可切换「双栏」「记录」「任务」。窄窗口中的双栏显示为两个页签。点击日期旁的箭头可以用月历选择日期。
- 输入 `[[` 补全笔记，输入 `#` 补全标签。配置「记录双链」后，输入 `@` 可调用常用笔记。选中文字后粘贴 URL 即可生成链接。
- 放大编辑时按 `Ctrl/Cmd + E` 切换预览。独立写作标签页支持恢复草稿、锁定话题和连续速记。
- 记录可以加星标，按标签或关联笔记筛选，按时间正序或倒序连读。常用筛选器最多保存 8 个。
- 将任务拖到左侧日历可以改期。点击清单标签可将任务及下级任务一起移到原日记的其他清单，移动后可撤销。
- 日记任务支持待开始 `[ ]`、进行中 `[/]`、已完成 `[x]`、已暂停 `[=]` 和已取消 `[-]`。重复任务支持常见的 Tasks 规则，包括 `🔁 every week` 和 `when done`。
- 执行「整理静置任务」逐条处理长期没有安排日期的任务。执行「查看工作台快捷键」查看其他操作。

</details>

<details>
<summary>主题、来源范围与本机设置</summary>

- 「常规 → 工作台主题」默认使用「工作台内置」。选择「跟随 Obsidian」后，工作台会跟随当前主题和浅深色切换。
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

日常记录、任务管理和复盘在本地运行。粘贴单独的网页链接时，记录框和支持链接标题的任务输入框会请求目标网址，尝试取回网页标题。该网站会收到这次访问。处理私有链接时，可用 `Ctrl/Cmd + Shift + V` 粘贴纯文本，跳过标题获取。BRAT 安装与检查更新需要访问 GitHub。

## 开发与集成

使用 [package.json](package.json) 指定的 Node.js 版本和 PowerShell 7.3+，在仓库根目录运行以下命令。

```powershell
npm ci
npm run check
npm run build
```

构建从 `src/main.ts` 生成 `main.js`，把 `styles/` 下的样式合并为 `styles.css`。本地安装时，将这两个文件和 `manifest.json` 一起复制到测试库的 `.obsidian/plugins/daily-workbench/`。

- [Agent 草稿接口](AGENT-API.md) · [外部采集规范](EXTERNAL-CAPTURE.md)
- [开发约定](AGENTS.md) · [架构决策](docs/adr/) · [合成库验收](qa/README.md) · [设置页截图检查](qa/capture-settings.js)

## 许可证

[MIT](LICENSE) · Copyright © 2026 beaufang

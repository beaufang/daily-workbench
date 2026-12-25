# 工作台外部采集规范

推荐使用官方 `obsidian://daily-workbench` URI 协议接入手机快捷指令、桌面启动器与浏览器书签：所有写入都会走插件原生管线（自动计算日记路径、模板初始化、秒级时间标题去重、任务稳定 ID、并发写锁与来源权限校验）。离线脚本或无法唤起 URI 的环境，仍可按文末的 Markdown 直写规范追加日记。

## 官方 URI 协议：`obsidian://daily-workbench`

> **重要参数说明**：Obsidian 会保留查询参数 `action`（固定覆盖为注册名 `daily-workbench`），因此请使用 **`op`** 指定子动作：`op=record | task | checkin | annotate | open`。多库环境可额外附带 `vault=<库名>`。

在「设置 → 常规」提供总开关 **「允许通过 `obsidian://daily-workbench` 协议外部写入」**（默认开启）。关闭后拒绝全部 `record` / `task` / `checkin` / `annotate` 写入请求，`op=open` 仍可正常唤起工作台。每次调用都会弹出可追溯的 `Notice` 反馈（且不在弹窗中泄露记录正文、引文或批注内容）。

### 动作与参数

| `op` | 必填参数 | 可选参数 | 行为 |
| --- | --- | --- | --- |
| `record` | `text`（<= 10000 字） | `tags`（空格/逗号分隔）、`note`（库内笔记名或路径）、`date`（`YYYY-MM-DD`）、`silent=1` | 追加到目标日期（默认今日）日记 `## 记录`，自动补齐双链与标签；`silent=1` 静默落盘不抢占当前标签页 |
| `task` | `title`（<= 1000 字） | `list` 或 `goal`（二选一）、`due`、`scheduled`、`priority`、`focus=1`、`note`（<= 10000 字）、`silent=1` | 写入指定日常清单（缺省取首个可见清单）或进行中长期目标 `## 任务`，自动补稳定 ID 与 Tasks 日期标记 |
| `checkin` | `goal`（目标名或路径） | `value`（正数，目标须已配置指标）、`note`（<= 500 字）、`date`（不可晚于今天）、`silent=1` | 向进行中且开启打卡的目标笔记 `## 打卡` 写入记录（归档目标只读拒绝） |
| `annotate` | `note`（库内非日记笔记）、`quote`（<= 4000 字） | `comment`（<= 10000 字）、`heading`（<= 200 字）、`silent=1` | 生成标准无污染离岸批注写入今日日记，原文文件字节零改动 |
| `open` | — | `view=dual\|records\|tasks\|goals\|studio\|review\|daily\|weekly\|monthly\|yearly`、`date`（`YYYY-MM-DD`） | 唤起工作台并切到对应视图或指定日期（隐私模式下不绕过遮罩） |

`priority` 支持 `highest` / `high` / `medium` / `normal` / `low` / `lowest` 或中文 `最高` / `高` / `中` / `无` / `低` / `最低`。布尔参数（`silent`、`focus`）支持 `1/0`、`true/false`、`yes/no`。

### URL 示例

```text
obsidian://daily-workbench?op=record&text=%E5%88%9A%E6%83%B3%E5%88%B0%E4%B8%80%E4%B8%AA%E6%96%B0%E6%96%B9%E6%A1%88&tags=%E7%81%B5%E6%84%9F,%E4%BA%A7%E5%93%81&silent=1
obsidian://daily-workbench?op=task&title=%E6%95%B4%E7%90%86%E5%8F%91%E5%B8%83%E6%B8%85%E5%8D%95&scheduled=2026-12-26&due=2026-12-28&priority=high&focus=1&silent=1
obsidian://daily-workbench?op=checkin&goal=%E6%AF%8F%E6%97%A5%E9%98%85%E8%AF%BB&value=30&note=%E7%AC%AC%E4%B8%89%E7%AB%A0&silent=1
obsidian://daily-workbench?op=annotate&note=Notes%2F%E9%98%85%E8%AF%BB%E7%AC%94%E8%AE%B0.md&quote=%E4%BB%8E%E5%B0%8F%E5%A4%84%E5%85%A5%E6%89%8B&comment=%E5%80%BC%E5%BE%97%E5%A4%8D%E8%AF%BB&silent=1
obsidian://daily-workbench?op=open&view=records&date=2026-12-25
```

### 安全与隐私边界

- 所有目标路径（`note`、`goal`）强制经过路径归一化与访问策略校验，拒绝 `..` 路径穿越、绝对路径、排除目录、`Private/`、`*.mdenc` 及敏感凭据文件。
- 输入正文会校验长度上限，并自动过滤控制字符与伪造 HTML 注释（如 `<!-- wb:id=... -->`、`<!-- wb:star -->` 与残留 `<!--` / `-->`）。
- 连续快速触发多条写入 URI 时，插件内部通过串行队列与按路径写锁确保零丢失、零覆盖。
- 开启「记录隐私模式」时，`op=open` 保持遮罩且不自动聚焦记录输入框，写入 `Notice` 仅提示状态与日期。

### 生态集成模板

#### 1. iOS 快捷指令（Shortcuts）

- **快速记灵感**（可绑定操作按钮 / 轻点背面 / 桌面组件）：
  1. 添加「请求输入」（提示：`记一笔`）。
  2. 添加「URL 编码」（对「提供的输入」执行编码）。
  3. 添加「URL」：`obsidian://daily-workbench?vault=你的库名&op=record&silent=1&text=` + 上一步的「URL 编码后的文本」（按需加 `&tags=随手记`）。
  4. 添加「打开 URL」。
- **快速建任务**：将第 3 步改为 `obsidian://daily-workbench?vault=你的库名&op=task&silent=1&priority=medium&title=` + 编码文本；如需排期，附加 `&scheduled=` +「格式化日期（自定义 `yyyy-MM-dd`）」。
- **一键目标打卡**：直接添加「打开 URL」，填入 `obsidian://daily-workbench?vault=你的库名&op=checkin&goal=每日阅读&value=30&silent=1`（或用「请求输入（数字）」动态填入 `value`）。

#### 2. Raycast / uTools 脚本片段

Raycast Quicklink 直接保存下方模板即可（选中 `{argument}` 自动 URL 编码）：

```text
obsidian://daily-workbench?op=record&silent=1&text={argument name="想法"}
obsidian://daily-workbench?op=task&silent=1&title={argument name="任务"}&scheduled={argument name="计划日期(可选)"}
```

uTools / macOS Shell / Windows PowerShell 快捷命令：

```bash
# macOS (Raycast Script Command / Shell)
ENCODED="$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$1")"
open "obsidian://daily-workbench?op=record&silent=1&text=${ENCODED}"
```

```powershell
# Windows PowerShell
$text = [System.Uri]::EscapeDataString($args[0])
Start-Process "obsidian://daily-workbench?op=record&silent=1&text=$text"
```

#### 3. 浏览器网页金句剪藏 Bookmarklet

新建浏览器书签，把下方代码粘贴到「网址 / URL」栏。选中网页文字后点击书签，自动把选区和页面链接作为记录静默写入今日日记：

```javascript
javascript:(()=>{const sel=String(window.getSelection()).trim();const title=document.title.trim();const url=location.href;const body=sel?`> ${sel.replace(/\n+/g,'\n> ')}\n\n[${title}](${url})`:`[${title}](${url})`;location.href='obsidian://daily-workbench?op=record&silent=1&tags=clip&text='+encodeURIComponent(body);})();
```

---

## 离线 Markdown 文件直写规范

Obsidian Mobile、快捷指令和桌面脚本也可在无法唤起 URI 时向同一份日记直接写入 Markdown。用 Obsidian 核心日记设置中的目录、文件名格式和日期计算当天路径。写入前读取现有文件，把内容追加到目标章节，并保留其他段落、换行及属性。同步冲突时保留两边原文，由使用者合并后重试。

### 记录

在 `## 记录` 的末尾、下一个同级标题之前追加时间标题和正文。时间使用本地日记口径的 24 小时制，精确到秒。同一份日记里的时间标题应唯一。碰到已占用的时间标题，选择一个不同的秒数。

```markdown
## 记录

### 09:20:03

发布演练保留原始日志。

- 回滚恢复耗时三分钟
- 下一次演练检查只读权限
```

一条记录可以包含多段、列表、链接和四级及以下标题。日记同步后，工作台把记录归到对应日期。引用用 `[[2026-11-29#09:20:03|2026-11-29 09:20]]`。需要消除同名笔记歧义时，保留日记的库内相对路径。重复的分钟标题可从记录行的「打开原文修复」定位。修改该标题后，要同步核对已有双链。

### 任务

在 `## 工作台` 下已有的 `### 清单名` 末尾追加任务。可以用每级两个空格追加子任务和孙任务。日期、优先级沿用 Tasks 格式。

```markdown
## 工作台

### 工作

- [ ] 跟进发布验证 ⏫ 📅 2026-11-30
  - [ ] 核对恢复日志
    - [ ] 记录恢复时间
```

- 合规的手写任务会自动获得稳定 ID。移动或编辑已有任务时保留行末的 ID。
- 超过三层的任务可在工作台点击「打开原文修复」，将其缩进调整到三层以内。
- 清单外的复选框保留在原处。工作台的「旧格式与清单外条目」可定位原行。需要纳管时，将它移入 `## 工作台` 下的清单。
- 工作台在接收创建、修改和重命名事件时检查改动。首次打开有待处理外写的工作台时，也会从已加载的合法日记中安排补 ID。

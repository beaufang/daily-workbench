# 课程模块（历史参考）

> 0.61.0 双栏改版移除了工作台的课程入口与聚合视图（ADR 0018）。旧课程旅程与截图均已退役。后文保留当时的操作和验证记录。

工作台「课程」模块（0.8.0 起；0.17.0 起住在可自由分屏的屏位里，见 `split-layout.md`）聚合允许范围内 frontmatter `course` 的课程笔记：`type: catalog`（课程目录）、`record`（学习记录）、`lesson`（讲义）与资料（`reference`、`materials` 等）。课程列表 → 课程详情两层；模块聚合只读，不写回任何文件（0.15.0 起「安排复习」与课程章节映射随 ADR 0004 休眠）。列表行显示 名称 / 进行中章 / 开课 · 已发布 x / y 课 · 最近活动 / 下一步摘要 / 主按钮 / ⋯ 菜单；详情含「继续学习」（学习记录目标章节原文条目）、讲义清单（已发布 / 候课、当前标记、对照版子行）与「资料与入口」。

## Sub-features

- `pane-entry`：屏头 `[data-wb-pane-mod="course"]` 切到课程（已被别屏占用时点击＝交换；也可用「全景」预设）。
- `course-list`：`.wb-course-row`（`data-wb-focus="course-<课程名>"`）内：`.wb-course-name`（按钮，进入详情）、`.wb-chip.is-live`（有当前讲义时「进行中」）、`.wb-course-meta`（开课 / 已发布 x / y 课 / 最近活动）、`.wb-course-next-title`（下一步摘要，首条为父条带子条时取首个子条）、`.wb-course-side` 的主按钮（有当前讲义→`继续`，否则→`打开记录`；**文案固定为「打开记录」，点击目标是 当前讲义 → 学习记录 → 课程目录 依次回退**（`src/view/courses-pane.ts:66`），所以没有学习记录时它实际打开课程目录；`data-wb-focus="course-open-<课程名>"`）与 ⋯ 按钮。
- `course-menu`：行 ⋯ 菜单：打开课程目录（有目录时）/ 打开学习记录（**有学习记录时才有这一项**，`src/view/courses-pane.ts:129`）/ 复制续学指令（始终有）；复制后 `.wb-status` 显示「已复制续学指令」，0.45.2 起 1 秒自动消失，状态行另有 `.wb-feedback-dismiss`「关闭」按钮可提前清除（错误提示不自动消失）。
- `course-detail`：`.wb-course-back`（`data-wb-focus="course-back"`）返回列表；`.wb-course-title` 与状态章；动作按钮 继续学习（有当前讲义时）/ 打开学习记录 / 打开课程目录；`.wb-course-items` 内 `.wb-course-item[data-depth]` 按原文顺序列出条目（子条缩进）；`.wb-course-lesson` 行：`.wb-course-lesson-no`（4 位编号）/ `.wb-course-lesson-title` / `.wb-chip.is-live`（当前）；行尾「打开」按**是否存在讲义文件**渲染（`src/view/courses-pane.ts:107` 的 `if(lesson.path)`），目录列出但无文件的编号算已发布却没有可点的「打开」/ `.wb-course-lesson-state`（已发布 / 候课）/ `打开`（`.wb-text-button`，仅已发布）；`.is-sub`（对照版子行）与 `.is-planned`（候课）修饰类；`.wb-course-links`（资料与入口）；`.wb-course-foot`（来源路径 + 只读）。
- `course-empty`：`.wb-empty` 提示「允许范围内还没有课程笔记。」，附「设置来源 / 重新读取」按钮与「课程来源规则」折叠说明；来源错误与部分读取失败沿用 `.wb-warning` 与 `.wb-status`。

## How to get to it (user POV)

- 打开工作台 → 任一屏屏头点「课程」（或顶栏「布局」→「全景」）。数据来自允许范围内带 `course` frontmatter 的笔记；课程所在目录（主库为 `Notes/Learning`）不能在设置的排除目录里。

## Driving it with Obsidian CLI

- `test-ui-review-fixes.js`：390px 课程下一步与长讲义标题完整换行；四屏堆叠不重叠，面板高度容纳正文，纵向分隔仍可键盘调整。课程没有搜索时，`/` 不跳到其他模块。

- 旅程：`test-workbench-course.js`（合成课程夹具：目录 + 记录 + 讲义 + 资料；屏头进入、列表排序与摘要、详情、讲义状态与当前标记、打开讲义 / 记录 / 目录 / 资料、行菜单与复制续学指令、排除来源后的空状态、390px 列表与详情）。
- 截图：`capture-course.js` → `.scratch/obsidian-home-redesign/course-module/`。
- 手动：`dev:dom selector=.wb-course`、`.wb-course-row`、`.wb-course-lesson`。
- 新写入的课程夹具可能在 Obsidian 元数据缓存解析完成前被首次渲染漏掉；等待时要「`invalidate` + 重新 `render`」重试（旅程脚本的 `untilRows`），不要只轮询 DOM。

## Gotchas

- 识别：`course` 为非空值 + `type` 分类；无 `course`、文件名含 `Template`、允许范围外都不参与。任一类型的带 `course` 笔记（目录 / 记录 / 讲义 / 资料）都会成行；聚合只读，不写回任何文件（0.15.0 起「安排复习」与课程章节映射随 ADR 0004 休眠）。
- 「当前讲义」只在学习记录目标章节（level ≤ 2 的标题，依次匹配精确「下一次从哪里开始」、「下一步与复习」、包含「下一步 / 从哪里开始」）里有指向讲义文件的 wikilink 时标记；逐课掌握 / 复习状态不做推断，「继续学习」按原文列出条目。
- 已发布 = 存在讲义文件 ∪ 课程目录列出的编号（目录列出但无文件的编号显示「已发布」且该行无「打开」；标题优先取课程目录条目，其次学习记录路线列表加粗项或表格第二列，最后文件名）；候课 = 学习记录路线里出现但无文件（`course-service.ts:85` 匹配的是**任意 level ≤ 2 且标题含「路线」的章节**，不限文档所说的「当前路线 / 首批路线」；编号列表或表格行）；计划数 = max(路线编号, 已发布编号)；`socratic-*` 作为对照版子行（`lesson` 同号）。
- 列表排序：有当前讲义在前，其次按最近活动（组内文件 mtime 最大值）倒序；元信息读取失败只计数并提示可能不完整。
- 条目解析：段落与顶层列表项为条，嵌套列表为子条（`data-depth` 1 / 2，**顶层条目是 0**——`course-service.ts:59` 是 `indent>=4?2:indent>=2?1:0`，旅程按 `0,0,1,0` 断言）；`续学可说` 行不进条目，作为「复制续学指令」的来源，缺省为「继续<课程名>，从学习记录接着学。」（`course-service.ts:125,182` 是 `'继续'+name+'，…'`，不是固定句）；链接压平为别名文字。
- 同课存在多个目录 / 记录时，取文件名以「-课程目录」「-学习记录」结尾者，并在详情显示问题提示。

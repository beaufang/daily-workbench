# daily-workbench（工作台）验证地图

先按 [验证工作台](../SKILL.md) 固定构建、部署并体检，再用下表选择旅程。界面驱动见 [界面契约](../references/ui-contract.md)。脚本类型、归属、依赖与断言下限以 [qa/journeys.json](../../../../qa/journeys.json) 为准。

## 现役功能

| 功能 | 用户入口 | 代表性旅程 |
| --- | --- | --- |
| [清单与任务](lists-and-tasks.md) | 清单菜单、列表／看板、计划与截止日期、专注计时 | `test-workbench-v2.js`、`test-task-format-keys.js`、`test-task-scheduled.js`、`test-focus-timer.js`、`test-knowledge-flow.js` |
| [长期目标、打卡与复盘](long-term-goals.md) | 「目标」页签、找回已有目标、日常视图中的目标任务、快捷打卡与补打、记一笔、写复盘 | `test-long-term-goals.js`、`test-goal-recovery.js`、`test-goal-metrics.js`、`test-goal-reviews.js`、`test-goal-projection.js`、`test-goal-checkin-date.js` |
| [记录、批注与关联任务](records-tasks.md) | 记录框、时间流、闪记、侧栏、写作页、文章选区、批注汇总与记录下方的任务 | `test-record-longform.js`、`test-record-editing.js`、`test-record-format.js`、`test-record-sidebar.js`、`test-record-annotation.js`、`test-record-privacy-studio.js`、`test-note-annotations.js`、`test-reading-loop.js`、`test-record-ux-frontmatter.js` |
| [分享为图片](share-note.md) | 笔记与选区、记录与合集、批注图、复盘与目标战报 | `test-share-note.js`、`test-growth-flywheel.js` |
| [日常闭环、待消化笔记与 Agent 草稿](evolution.md) | 首日引导、记录转任务、进展、今日收口、周期复盘、回顾与 `agentApi` | `test-growth-flywheel.js`、`test-evolution-daily.js`、`test-period-review.js`、`test-evolution-topics.js`、`test-evolution-gateway.js`、`test-knowledge-flow.js`、`test-note-highlights.js`、`test-record-ux-frontmatter.js` |
| [工作区布局与导航](split-layout.md) | 顶栏功能搜索、固定入口、分隔条与窄窗页签 | `test-navigation.js`、`test-workbench-v2.js`、`test-view-state-split.js` |
| [设置、来源与外部采集](settings-sources.md) | 工作台齿轮、插件设置与 `obsidian://daily-workbench` 外部采集 | `test-protocol-uri.js`、`test-settings-ux.js`、`test-view-state-split.js`、`test-persistence-split.js`、`test-theme-task-list.js` |
| [交互反馈与快捷键](interaction-feedback.md) | 工作台中的操作、`?` 或命令「查看工作台快捷键」 | `test-workbench-v2.js`、`test-workbench-tooltips.js`、`capture-settings.js` |

`test-workbench-fixture.js` 是现役旅程的共享前置。它重建合成日记，核对双栏与任务索引。`full` 选择所有 `journey`，`visual` 选择带视觉标记的 `capture`。需要精确核对时用 `-Scripts`，套件会补齐依赖。

日记、目标笔记、来源笔记、周期笔记、设置和视图偏好各自按功能页核对。`instrument-home.js` 提供访问证据，禁止访问与全库枚举计数须为 0。

## 历史归档

| 功能 | 当前状态 |
| --- | --- |
| [工作任务](work-tasks.md)、[待读清单](reading-list.md)、[取消状态](abandon-state.md) | 入口与状态并入清单与任务（ADR 0003）。旧顶层章节的条目保留在原日记，可直接打开原文查看。 |
| [上下文视图](connections-views.md)、[检查与复盘](checks-and-review.md)、[关联成果与安排实践](outcomes-and-practice.md) | 工作流关联功能休眠，旧备注保留为普通正文（ADR 0004）。 |
| [需求迭代看板](requirements-board.md)、[课程模块](course-module.md) | 0.61.0 移除了工作台中的入口（ADR 0018）。现役看板展示所选范围的日记任务或目标任务。 |

历史页中的路线、句柄和脚本用于回看旧版本。现役计划只接受登记为 `journey` 或 `capture` 的脚本，单脚本运行器也可运行登记的 `helper`。

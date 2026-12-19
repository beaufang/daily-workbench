# 工作台界面契约

编写实机驱动时，先查 [功能地图](../features/README.md) 的现役旅程，再用 [qa/contract.json](../../../../qa/contract.json) 与当前源码核对共享句柄。下表给出常用入口和需要限定的容器。

| 区域 | 句柄与操作 |
| --- | --- |
| 工作台 | `.daily-workbench` / `.wb-page`。顶栏 `.wb-mode-btn` 用 `data-wb-focus="mode-dual"`、`mode-records`、`mode-tasks`。双栏为 `.wb-studio` 内的 `.wb-col-records`、`.wb-col-tasks`，窄窗切换在 `.wb-narrow-switch`。 |
| 日记 | `[data-wb-focus="daily"]` 打开今日日记，`.wb-daily-more` 打开 `.wb-daily-popup`。弹层内有快捷日、带日记圆点的月历与日期输入。 |
| 任务范围 | `.wb-task-tab` 使用 `smart-focus`、`smart-due`、`smart-all`、`long-term-goals`。全部任务列表的 `done-toggle` 切换已完成和未完成。独立的列表／看板切换使用 `display-list`、`smart-board`。`list-summary` 打开清单菜单，`filters-toggle` 打开筛选、状态与排序浮层。在控件所属文档的 `body` 下找 `.wb-task-filter-popup`，状态按钮使用 `.wb-tfp-pill`，按「已取消 · 」等前缀匹配，末尾是动态计数。`search-toggle` 展开任务搜索。 |
| 任务行与看板 | 在 `.wb-tasks` 内按 `data-wb-id` 查 `.wb-item`、`.wb-subtask` 或 `.wb-kcard`。行标题打开详情，`source-<id>` 打开行菜单。看板列查 `.wb-kanban-col[data-wb-col]`。详情 `.wb-task-detail` 内的 `detail-name`、`detail-due`、`detail-focus`、`detail-close` 操作对应字段和关闭。 |
| 长期目标 | 总览 `goal-create`、`goal-recover`，找回弹窗 `.wb-goal-recovery`。按 `data-wb-goal-path` 区分目标。详情 `goal-stats`、`goal-checkin-more`、`goal-review-write`，在 `.wb-goal-wizard` 内找 `goal-review-save`。 |
| 记录 | `.wb-records-col` 中的 `.wb-capture` 与 `capture-submit` 用于录入。`records-calendar` 打开 `.wb-calendar-popup`。`.wb-record` 的 `data-wb-record` 指向路径和行号，菜单与标题操作先限定该行。 |
| 关联任务与文章批注 | 在目标记录内用 `.wb-rec-tasks-toggle` 展开，再找 `.wb-rec-task-check` 或 `.wb-rec-task-open`。文章命令 `daily-workbench:annotate-selection`，在原文查 `.wb-note-ann-mark` 与 `.wb-note-ann-badge`。 |
| 分享为图片 | 命令 `daily-workbench:share-note-image` 或记录行菜单。在 `.wb-share` 内选择 `.wb-share-theme`，等待 `.wb-share-preview` 的 `src` 更新、`complete` 且 `naturalWidth === 1600`，再核对 `.wb-share-pager`。 |
| 记录编辑器 | 双击、Enter 或菜单「编辑内容」打开行内 `.wb-record-editor`。菜单「弹窗长文编辑」打开弹窗。当前筛选隐藏来源时，活动编辑器挂在记录列表顶部。原生侧栏视图类型为 `daily-workbench-record-editor`。正文框 `[aria-label="记录内容"]`、保存 `record-save` 都须先限定对应编辑器。 |
| 悬浮提示与快捷键 | `.wb-toast-wrap` 下的 `.wb-toast-close` 与 `.wb-toast-undo` 对应关闭和撤销。总览 `.wb-shortcuts` 用 `?` 或命令 `daily-workbench:shortcuts` 打开。 |
| 设置 | `.wb-settings`、`.wb-settings-tab`、`.wb-settings-panel`。独立设置窗从 `app.setting.popout?.win.document` 找，容器为 `app.setting.activeTab.containerEl`。双链和排除目录的 `data-wb-setting` 见 [设置与来源](../features/settings-sources.md)。 |

## 编写驱动脚本

- 使用运行器提供的库路径守卫和租约。打开工作台沿用现役旅程的 `qaHome()`，创建叶时 `active:false`，激活时 `{focus:false}`。遇到延迟加载的叶，先 `await leaf.loadIfDeferred()`。
- 等待异步用条件轮询，点击前重新查询节点。宿主菜单在正确窗口的文档内查 `.menu-item`，设置窗口的查询和截图使用该页实际文档与 Electron 窗口。
- 驱动任务名称等文本框使用输入事件。记录正文是 `.wb-record-input`，用 `textContent` 与 DOM 选区；候选为 `.wb-record-suggestion`，组合结束后直接等待候选。
- 记录拖入右侧栏前先展开右侧栏，使用源行声明的 `application/x-daily-workbench-record` 会话令牌，等 `.wb-record-drop-target` 后投放。
- 直接写合成夹具后使对应日记索引失效，再经视图重读。用户动作使用真实控件，落盘断言读回相应正本。返回格式和证据文件见 [验证工作台](../SKILL.md)。

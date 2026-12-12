# 上下文视图（任务页「事项 / 视图」分段）

> 上下文视图和关联入口按 ADR 0004 休眠，原日记里的备注仍是普通正文。后文为旧版操作与验证记录。当前任务筛选见[清单与任务](lists-and-tasks.md)。

## Sub-features

- `task-mode`：任务页分段 `[data-wb-focus="task-mode-items"|"task-mode-views"]`（`aria-pressed` 标示当前段）；视图段无视图时显示空态与「选择上下文笔记」。
- `view-create`：`＋ 保存视图` → 笔记选择器（`.prompt` / `.suggestion-item`，文本为去 `.md` 的完整路径）→ 保存表单（名称缺省取文件名，`input[aria-label="视图名称"]`）。保存后 chips 行出现 `aria-pressed="true"` 的 `.wb-view-chip`。
- `view-chips`：`.wb-view-chips` 内每个保存视图一个 `.wb-view-chip`（`aria-pressed`），尾部为 `.wb-view-add`。
- `view-strip`：`.wb-view-strip`（单行：上下文失效 chip + `.wb-view-strip-counts`「事项 N · 成果 N · 资料 N」+ `[data-wb-focus="view-strip"]` 展开钮 + `[data-wb-focus="view-menu"]` ⋯；不重复显示视图名）。展开行 `.wb-view-link-row` 内每个资料 `.wb-view-source`（失效时 `is-missing`，点击提示来源不可用）＋ `.wb-link-more` ⋯（打开资料 / 安排实践 / 安排检查）＋ `[data-wb-focus="view-add-source"]`；成果行见 `outcomes-and-practice.md`。
- `view-menu`：打开上下文笔记（失效禁用）/ 编辑视图（名称与资料增删，另含课程章节映射，见 `checks-and-review.md`）/ 移除视图（只清配置，不动正文与关联行）。
- `view-list`：复用事项行渲染；查找行内 `[data-wb-focus="view-state-active"|"view-state-done"|"view-state-abandoned"]` 计数、`[data-wb-focus="view-search"]`（独立防抖）、`[data-wb-focus="view-filters-toggle"]` 与展开区筛选排序、翻页；分段行右侧为刷新（「＋ 保存视图」在 chips 行）。
- `assoc`：详情模态「关联上下文」区 `.wb-assoc`：`.wb-assoc-chip`（`.wb-assoc-name` 打开 + `.wb-assoc-x` 移除）、`[data-wb-focus="assoc-add"]`；写回备注行 `> 关联上下文：[[路径]]`（相对所属任务行再缩进两个空格）；已确认（完成）的学习目标禁用增删。

## How to get to it (user POV)

- 工作台 → 任务 → 顶部「视图」分段 → 「＋ 保存视图」或空态「选择上下文笔记」；上下文笔记必须在允许路径内。
- 关联添加：任一事项 → 行尾 ⋯ → 编辑详情 → 「关联上下文」→ ＋ 选择笔记 → 保存修改。

## Driving it with Obsidian CLI

- 旅程：`test-workbench-views.js`（建视图与聚合、资料入口、详情关联增删与取消不写、状态与搜索、来源失效、插件重载持久化、移除视图）。
- 截图：`capture-views.js` → `.scratch/obsidian-home-workflow-connections/views/`。
- 手动：`dev:dom selector=.wb-view-strip`、`.wb-view-chip`、`.wb-assoc`。

## Gotchas

- 上下文按**完整路径**匹配（写入去 `.md`、比较补 `.md`）；同名笔记不误配；别名与章节不影响身份。
- 关联行有前置校验：无法解析的「关联上下文：」行会阻止增删（要求到原日记处理），不自动归一化历史记录。
- 关联行与普通备注共用同一写回入口（详情保存），并发冲突沿用「重新读取」。
- 视图配置是字符串路径（不是 target 对象），访问范围收紧时不会被静默清理，而是渲染为「来源不可用」，关联事项仍保留。
- 学习步骤随父目标的关联进入视图；步骤额外关联的上下文会让父目标行一并出现在该视图中（不把步骤单列为独立事项）。
- 视图搜索与事项搜索互不影响（各自的查询与防抖键）。

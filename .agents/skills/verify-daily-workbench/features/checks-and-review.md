# 检查与复盘（任务页「检查」段、安排检查、课程章节映射）（历史参考）

> 检查段、安排检查、课程安排复习与章节映射按 ADR 0004 休眠。后文为旧版操作与验证记录。现役任务复选框仍用 `check-<id>`，见[清单与任务](lists-and-tasks.md)。

## Sub-features

- `task-mode`：任务页分段 `[data-wb-focus="task-mode-items"|"task-mode-checks"|"task-mode-views"]`（`aria-pressed`）；检查段计数为未完成检查数（含未知 / 问题行）。
- `checks-seg`：类型页签行（`[data-wb-focus="check-type-all|复习|验证|复盘"]`，`role=tablist`，数据源正常时常显，计数只数未完成）＋ 查找行内的状态切换 `[data-wb-focus="check-state-active"|"check-state-done"|"check-state-abandoned"]`（三态三段，已取消不进未完成）；已完成另有 `[data-wb-focus="check-done-today"|"check-done-week"|"check-done-all"]`；`[data-wb-focus="check-search"]`（独立防抖键）、分段行右侧 `refresh` 与 `check-add`（＋ 安排检查）；`[data-wb-focus="check-filters-toggle"]` 与展开区 `check-filter-context|date|sort` 及（有筛选时）`check-clear`；分页 `check-page-prev|next`。
- `check-row`：检查行沿用 `.wb-item`，`data-wb-id` 与事项段同一稳定 ID；元信息行新增 `.wb-check-type` 类型 chip。
- `arrange-check`：模态标题「安排检查」；`[aria-label="检查名称"]`、`[data-wb-focus="check-type-复习"|"check-type-验证"|"check-type-复盘"]`、`[data-wb-focus="check-add-source"]` / `check-add-context`（选择笔记，chip 为 `.wb-check-chip`）、`[data-wb-focus="check-add-url"]`（原始资料链接输入，仅 http(s)，拒绝登录凭据）与 `check-add-url-submit`（添加链接，按规范化网址去重）、`[aria-label="检查截止日期"]`、写入位置（`check-destination-refresh`）、`check-submit`；相同范围已有未完成检查时出现 `check-dupe` 提示与 `check-open-existing`（走现有详情模态）/ `check-create-anyway`。发起入口：检查段 `check-add`、事项行菜单「安排检查」、待读等带外链的事项（预填该 URL 来源）、资料行 `.wb-link-more` →「安排检查」（带入资料来源与视图上下文）、成果行 `.wb-view-outcome` → ⋯ →「安排检查」（预填「验证 …」与成果路径＋章节）、课程详情 / 讲义行 / 课程视图映射。
- `check-writeback`：写回今天日记工作任务；备注行 `> 检查类型：复习`、`> 检查来源：[[完整路径#章节|别名]]`（或 `> 检查来源：https://…`）、`> 关联上下文：[[路径]]`（均相对任务行再缩进两个空格）；取消不写、失败保留输入、跨午夜沿用刷新写入位置契约。
- `next-step`：已完成检查的行菜单出现「新增下一步」→ 打开工作任务表单（标题「新增下一步」），备注写明 `来源：检查「…」` 并带上原上下文；不自动新增。
- `course-review`：课程详情 `[data-wb-focus="course-review"]` 与讲义行 `[data-wb-focus="course-lesson-review-<index>"]`、课程行菜单「安排复习」→ 预填讲义 / 学习记录来源；只读取来源，不改课程正文、不标完成。
- `course-map`：视图段 `[data-wb-focus="course-map"]` 面板（目录 / 记录 / 讲义 / 下一步 / 复习 / 证据；缺失逐项警告；元数据 / 课程聚合读取失败时面板显示 `wb-warning` 明确提示而不是消失；映射路径不存在时该行渲染为不可点 + `.wb-course-map-link.is-missing` 划线并带「来源不可用」标题，「安排复习」在讲义 / 记录路径失效时一并禁用）；`course-map-check-<next|review|evidence|lessons>` 从映射发起安排复习；`course-map-config` 打开视图编辑；映射字段 `[data-wb-focus="mapping-catalog|record|next|review|evidence"]` 与「＋ 添加讲义」。

## How to get to it (user POV)

- 工作台 → 任务 → 顶部「检查」分段 → 「＋ 安排检查」或任一事项行 ⋯ → 安排检查。
- 视图：任务 → 视图 → 资料行 / 成果行 ⋯ → 安排检查（带入来源与视图上下文）。
- 课程：工作台 → 课程 → 课程详情 → 「安排复习」/ 讲义行「安排复习」。
- 课程视图：工作台 → 任务 → 视图 → 课程上下文的视图 → 课程内容面板 → 「安排复习」或「配置映射」。
- 复盘后续：检查行 ⋯ → 新增下一步（仅已完成检查）。

## Driving it with Obsidian CLI

- 旅程：`test-workbench-checks.js`（已删除，仅存 git 历史；曾覆盖安排复习 / 验证 / 复盘与必填校验、原始链接来源录入与去重（含待读外链预填）、去重提示与打开已有 / 仍然另建、同名不同范围不合并、已取消不触发去重、检查段筛选与历史、完成不自动改判断、显式新增下一步、课程「安排复习」写回与取消不写、章节映射默认 / 配置 / 缺失 / 失效路径 / 读取失败）。
- 截图：`capture-checks.js`（已删除）→ `.scratch/obsidian-home-workflow-connections/checks/`。
- 手动：`dev:dom selector=.wb-check-type`、`.wb-check-chip`、`[data-wb-focus="check-dupe"]`、`[data-wb-focus="course-map"]`。

## Gotchas

- 检查类型只认全角冒号前缀行与三个取值；半角冒号、其它词（如「练习」）不算检查，详情里会给提示但不归入检查入口。
- 检查来源支持 wikilink（路径身份，可带章节）与 http(s) 原始链接（表单可直接粘贴，按规范化网址去重）；至少一个来源才构成可比较的检查范围。
- 去重比较的是「类型＋上下文集合＋来源集合」，与任务名称无关；去重只看未完成（`pending`）——已完成与已取消检查不阻止再次安排；未知（`unknown`）行不触发去重，带 problem 的 `pending` 行（如 ID 重复）仍会触发；未知 / 问题行都显示在「未完成」一侧，已取消检查只出现在「已取消」栏，不混排。
- 检查段搜索与事项 / 视图搜索各有独立 timer 与键，互不影响；分页与筛选状态也独立。
- 「安排复习」写回只追加今天日记的检查任务；课程记录、目录与讲义不写入，讲义不会被标完成。
- 课程映射默认沿用课程模块解析（`-课程目录` / `-学习记录` 后缀、讲义按 frontmatter type、下一步 / 复习 / 证据按标题包含匹配）；配置不存在的章节会逐项提示「未找到「…」章节（可编辑视图配置映射）」；解析与配置都不改写课程正文标题。
- 课程映射的读取失败（上下文元数据 / 课程聚合）在面板里显示明确警告，不再静默消失；映射里的目录 / 记录 / 讲义路径不存在时渲染为不可点 + `is-missing` 划线标注（点击前就能看出失效，而不是点击后才报「来源不可用」）。
- 上下文筛选的选项来自检查行自身标记的「关联上下文：」；范围收紧后按备注文本过滤仍然可用，不额外读取文件。

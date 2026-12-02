# 取消状态（未完成 / 已完成 / 已取消）（历史参考）

> 取消与重新打开已并入[清单与任务](lists-and-tasks.md)。在任务行菜单可取消任务。要重新打开，从「全部任务」的「筛选、状态与排序」选「已取消」，再使用行菜单。`[/]` 表示进行中。后文为旧版操作与验证记录。

## Sub-features

- `abandon-menu`：事项行尾「⋯」菜单在未完成态出现「取消」、在已取消态出现「重新打开」（宿主 `.menu-item`，文本匹配）；问题条目禁用取消与删除；已完成条目不出现取消项。学习步骤展开行末尾有同款「⋯」（`.wb-step-menu`，句柄 `source-<步骤 ID>`），仅在目标未完成且无 problem 时可点。
- `abandon-state`：状态页签 `[data-wb-focus="state-active"|"state-done"|"state-abandoned"]`（标签按分类：未完成 / 已完成 / 已取消，待读为 未读 / 已读 / 已弃读，学习为 进行中 / 已完成 / 已取消），计数在 `.wb-state-count`；视图段同款 `[data-wb-focus="view-state-active"|"view-state-done"|"view-state-abandoned"]`；检查段同款 `[data-wb-focus="check-state-active"|"check-state-done"|"check-state-abandoned"]`。
- `abandon-write`：取消写 `- [-] … ❌ <date> <!-- wb:id=… -->`；重开写回 `- [ ]` 并清除 ❌；只改状态标记与日期，备注、ID、优先级、截止日期与父目标关系保持原样；已取消条目可直接勾选完成（❌ 换 ✅）。
- `abandon-read`：待读取消（弃读）后同一引用可以再次加入待读——重复检查只拦非完成且非取消的条目。
- `abandon-goal`：已确认目标不能直接取消，先「重新打开目标」；目标已确认或已取消时步骤修改（含取消）被拒绝（提示先重新打开目标）；已取消步骤不算完成，目标仍需全部步骤完成并手动确认。

## How to get to it (user POV)

- 工作台 → 任务 → 任意分类；行尾「⋯」→「取消」；查找行状态切换切到「已取消」查看，行尾「⋯」→「重新打开」。
- 学习步骤：展开目标 → 步骤行尾「⋯」→「取消」/「重新打开」。

## Driving it with Obsidian CLI

- 旅程：`test-workbench-abandon.js`（任意清单任务与子任务的取消 / 重新打开、三态页签与计数、只读边界、原备注与 ID 保留；旧「事项 / 检查 / 视图」三段随 ADR 0004 休眠，「安排实践 / 安排检查」入口已移除，不再有相关断言）；历史：`test-workbench-checks.js`（已删除）曾覆盖已取消检查离开未完成栏、计入「已取消」且不触发来源去重。
- 截图：`capture-abandon.js`（0.45.0 已删除）→ `.scratch/obsidian-home-redesign/abandon/`。
- 手动句柄：`root().querySelector('[data-wb-focus="source-<id>"]')` 打开行菜单 → `[...document.querySelectorAll('.menu-item')]` 文本「取消 / 重新打开」；状态段 `[data-wb-focus="state-abandoned"]`、视图段 `[data-wb-focus="view-state-abandoned"]`。
- 无脚本覆盖、手动驱动：① 已取消条目直接勾选完成（`- [-]` → `- [x] … ✅ <date>`，❌ 被清）；② 视图段「已取消」计数与筛选（行按取消日期倒序）；③ 弃读后同一链接可再次加入待读。

## Gotchas

- 行菜单是宿主浮层：菜单挂在 `document` 上，点击后要重新查询 `.menu-item`；驱动脚本经 `Run-QaScript.ps1`（会重锚 activeDocument）。
- 未知标记（如 `[/]`）仍是只读问题条目，行为不变；只有 `- [-]` 被识别为已取消（0.43.0 起 `- [=]` 另被识别为已暂停，是唯一的另一个非完成态标记）。
- 不补造日期：手工写的 `❌ 2026-02-30` 这类非法日期解析为空；取消/重开/完成写回时统一清除旧 ❌/✅ 再写新值。
- 计数一致性：分类页签徽标只数未完成一侧（不含已取消）；「筛选后 x / y」分别对应当前状态栏内的可见数与总数；视图段已取消行按取消日期倒序，行元信息显示「取消 / 弃读 <date>」徽标（非法日期不显示）。
- 学习目标已取消时其步骤锁定；先「重新打开目标」再操作步骤。

# 工作任务（历史参考）

> 0.15.0 起，「工作任务」并入[清单与任务](lists-and-tasks.md)的「工作」清单（ADR 0003）。后文记录旧版本，驱动现行工作台请读功能地图。

## Sub-features

- `work-add`：头部“添加任务”表单新增；表单显示写入位置（打开时计算，「刷新写入位置」重算），写入失败保留输入；优先级、截止日期与备注直接显示（不再折叠）。0.42.1 起添加表单的「名称」与「链接或笔记（可选）」字段、任务详情的「名称」字段、记录屏快捷添加行都支持输入 `[[` 检索允许范围内的笔记与别名（0.42.0 只有链接字段）：↑/↓ 选择、Enter 或点选补全为 `[[路径]]` / `[[路径|别名]]`，Esc 只关候选列表；快捷添加行在候选刚被键盘选中的约 120ms 内不把该次 Enter 当作提交。挂接入口是 `task-parts.ts` 的 `attachLinkSuggest`，候选逻辑复用 `link-candidates.ts`。
- `work-complete`：勾选完成 / 取消勾选重新打开，写回原条目（完成追加 `✅ <日期>`）。
- `work-detail`：名称、链接或笔记（可点“选择笔记”在允许范围内搜索挑选）、优先级、截止日期（相对说法提示）、多行备注；有未保存修改时出现“有未保存的修改”；Ctrl/Cmd+Enter 保存。保存遇到并发冲突（日记里的值与打开时不同）时提示“正本已变化”并出现「重新读取」：重读当前版本、列出被外部改动的字段，再次保存会用你的输入覆盖它们。
- `work-delete`：确认框（取消 / 确认删除）；删除后当前工作台可“撤销最近一次删除”，重载插件后不可撤销。
- `work-history`：查找行内的「未完成 / 已完成 / 已取消」状态页签（`[data-wb-focus="state-active"|"state-done"|"state-abandoned"]`，带计数；第三态见 `abandon-state.md`）；已完成条目可重开。已完成视图右侧另有完成范围分段（`[data-wb-focus="done-today"|"done-week"|"done-all"]`，默认「全部完成」）：有 `✅ 日期` 的按完成日期倒序并显示 `完成 10-15`，缺完成日期的历史条目收在 `.wb-done-undated` 折叠区（展开才渲染），不补造日期；进入已完成视图会去掉不适用的“已逾期”条件并默认按完成日期排序。
- `work-query`：搜索名称/备注/标签/关联笔记路径 + 优先级、日期筛选 + 记录日期/完成日期/截止/优先级/名称排序；只影响展示，不改日记顺序。搜索与筛选条件按分类各自保存，切换分类不互相影响；空列表旁的“清除全部筛选”连同搜索文本一起清除（已完成视图保留按完成日期回顾）。
- `work-source`：省略号或详情里“打开原日记”，按行号跳回原条目；行右侧记录日期按钮直接打开所在日记。
- `work-focus`：顶部模块与分类页签补齐 `tab` / `tabpanel` 关联，方向键切换后焦点跟随新页签；删除事项后焦点移到相邻条目（行尾省略号）。
- `work-ids`：手写 checkbox 约 1 秒后由编辑事务补 `<!-- wb:id=… -->` 且保留光标；命令 `daily-workbench:assign-current-task-ids`（“为当前日记补充任务 ID”）可手动补；外部写入的日记由 vault 事件触发的后台补写（同为约 1 秒窗口），不是读取路径写入。

## How to get to it (user POV)

- 命令“打开工作台”或左侧房屋图标；默认停在「记录」页，点顶部「任务」页签进入工作任务。
- 列表查找行「未完成 / 已完成 / 已取消」状态页签（0.14.0 起与搜索、「筛选与排序」触发同排）；行尾省略号打开行菜单（编辑详情 / 打开原日记 / 安排检查 / 取消或重新打开 / 删除），点标题直接打开详情，行内日期打开所在日记；空列表显示“这里很清爽，添加一件要做的事吧。”

## Driving it with Obsidian CLI

前置：按 SKILL.md Launch 完成部署；测试库日记目录在允许范围内（脚本会自行设置）。

- 主旅程：`Run-QaScript.ps1 -Script test-workbench.js …` 覆盖新增（写入当天日记与保留其他章节）、空输入提示、列表显示（含跨年未完成）。
- 管理旅程：`test-workbench-management.js` 覆盖编辑器补 ID 与光标、详情编辑、备注、筛选排序、删除取消/确认/撤销。
- 回顾与焦点旅程：`test-workbench-review.js` 覆盖筛选隔离、清除全部筛选、已完成范围与完成日期、重开后退出已完成、页签焦点与记录删除后的焦点；事项删除后的焦点（应移到相邻行尾省略号）无脚本覆盖，手动驱动时按此核对。
- 单旅程冒烟（自清理）：`Run-QaScript.ps1 -Script smoke-work-task.js -ScriptRoot "$skill\scripts" …`。
- 手动示例（先加载 `qa-ui.js`）：

  ```powershell
  & $cli 'vault=codex-home-qa' eval 'code=(async()=>{const p=app.plugins.plugins["daily-workbench"];await p.openHome();const v=app.workspace.getLeavesOfType("daily-workbench")[0].view;await v.show("work");return "ok"})()'
  ```

  完成第一项：在 `view.contentEl` 找到 `[data-wb-id]` 行的 `.wb-checkbox` 并点击（`change` 事件触发写回）。
- 观察：`& $cli 'vault=codex-home-qa' read path=Daily/Workbench/<date>.md` 应看到 `- [x] … ✅ <date> <!-- wb:id=… -->`；行从“未完成”页签消失并出现在“已完成”页签里。

## Gotchas

- 新增按钮的可用性依赖“写入位置”计算成功（核心日记启用 + 目录允许）；不可用时提交禁用、目的地提示“请启用核心日记…”。
- 行从活动列表消失不等于写回成功：以日记文件为准；任务完成、备注、删除都会改原日记。
- 撤销删除只在内存；`reload-plugin.js` / `Disable-Enable` 后没有入口，需要恢复时走日记历史。
- 手写 ID 是编辑事务行为：光标在补 ID 后必须留在原位置；把“光标跳到末尾”当回归问题报告。
- 筛选/排序不改变日记顺序；`已逾期`/`有截止日期`/`无截止日期` 基于日记里的 `📅 YYYY-MM-DD`。
- 有 `problem` 的条目（重复分类章节、歧义等）保持只读，不要再点复选框驱动。

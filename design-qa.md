# 工作台设计 QA

final result: passed

## 0.6.0 筛选与回顾（critique 34/40 后的改进轮）

- 输入：`.codex/visualizations/2026/10/15/…/obsidian-workbench-review.md`（双路评估报告：筛选与恢复体验、记录→行动→复盘衔接）。
- 实现：`.scratch/obsidian-home-redesign/review-fixes/`（`work-done-light.png`、`work-done-dark.png`、`work-done-undated-light.png`、`work-done-narrow.png`、`record-error-light.png`、`record-draft-light.png`；`layout.json` 记录 1396px 与 390px 均无横向溢出、已完成视图两个分段控件、完成日期 chip 与完成范围分段可见）。
- 对照结论：已完成视图在「未完成 / 已完成」右侧新增「今天完成 / 本周完成 / 全部完成」分段（绿洗底、纸白选中，与既有分段语言一致）；已完成条目在元信息行显示 `完成 10-15`（灰墨 tabular）；缺完成日期的历史条目收在“完成日期未知 · N”折叠区，展开后才渲染；读取失败时记录页在工具行下给出印泥红说明 + 灰墨补充 + “重试读取”文字动作，旧列表照常显示；“从记录创建任务”弹窗沿用模态的字段栅格与写入位置行。
- 交互证据：独立库 `test-workbench-review.js` 52 项通过（筛选隔离、清除全部筛选、已完成范围与排序、重开后退出已完成、读取失败与部分失败重试、页签焦点与键盘、记录焦点键唯一性、删除后焦点、从记录创建任务的预填/取消/写回）；组合 A+B 回归 33 + 6 + 30 + 20 + 32 + 35 + 37 项通过；`doctor.ps1` 退出码 0；`dev:errors` 空；插桩「禁止访问 / 全库枚举」均为 0。
- 写回边界：从记录创建任务只新增今天日记的一条工作任务，备注写入 `来源：[[日记路径]] · 时间`；原记录块不变；取消不写入；已完成范围只影响展示，不改写日记中的顺序或完成标记。

---

## 0.4.0 需求模块（迭代看板）

- 源视觉：用户提供的界面概念图（顶部「记录 / 任务 / 需求」；需求页为 状态看板 / 排期表 / 迭代归档 分段页签 + 搜索、筛选、刷新与来源说明；三列看板卡片含转测日期与上线日期）。
- 实现：`.scratch/obsidian-home-redesign/requirements/`（`requirements-board-light.png`、`requirements-board-dark.png`、`requirements-schedule-light.png`、`requirements-archive-light.png`、`requirements-menu.png`、`requirements-drag.png`、`requirements-narrow-board.png`、`requirements-narrow-schedule.png`；`layout.json` 记录 1396px 四列 6 卡与 378px 窄容器无横向溢出）。
- 对照结论：模块页签、分段视图切换、搜索与筛选、来源说明、动态四列（待开始 / 进行中 / 已完成 / 未设置）与卡片元信息（日历图标 + 转测日期 / 上线日期）均与概念图一致；差异：概念图的「筛选 ▾」按钮实现为原生下拉（与任务页筛选控件一致），卡片菜单实际提供「移到 各状态 + 未设置 / 打开原文 / 复制链接」，并额外支持拖拽改状态；「排期表 / 迭代归档」按 `需求迭代.base` 的列定义实现（归档不含状态列）。
- 交互证据：独立库新增 `test-workbench-requirements.js` 37 项通过（含菜单与拖拽写回的文件二次核对、metadata 缓存更新后刷新、390px 三视图无溢出）；组合 A+B 回归 `test-workbench.js` 33、`-reload` 6、`-management` 30、`-cleanup` 20、`-today` 32、`-records` 23 项全部通过；`doctor.ps1` 退出码 0；`dev:errors` 空；插桩「禁止访问 / 全库枚举」均为 0。
- 写回边界：仅重写迭代笔记 frontmatter 的 `状态` 单键（列表保持缩进、内联保持内联、缺键追加）；写前比对当前值与界面值，并发变化拒绝覆盖；非法状态字符拒绝写回。

---

## 0.3.0 记录 / 任务双模块

- 源视觉：用户提供的首页布局示例（同一工作台的两个页面状态：记录页与任务页）。
- 实现：`.scratch/obsidian-home-redesign/records-tasks/`（`workbench-records-light.png`、`workbench-records-dark.png`、`workbench-records-capture.png`、`workbench-quick.png`、`workbench-tasks-work/reading/learning/done.png`、`workbench-narrow-records.png`、`workbench-narrow-tasks.png`、`workbench-add.png`、`settings-light.png`、`flow-*.png`；`layout.json` 记录记录列宽 860、窄容器 346 且无横向溢出）。
- 对照结论：模块页签与工具区（快捷入口下拉、今日日记、闪记、设置）、记录框（Ctrl + Enter + 「记录」按钮）、搜索与「全部时间」下拉、按天分组的时间流（时间、标签片、可点链接、⋯ 菜单）与任务页（分类页签计数、搜索、筛选折叠、列表与翻页）均与示例一致；差异：任务页在分类页签右侧保留未完成 / 已完成切换（0.2.3 已交付能力，示例未画），顶栏保留闪记图标按钮（Inbox 入口不消失），记录行里的 wikilink 渲染为鼠尾草绿可点击文本而不是字面 `[[…]]`。
- 交互证据：独立库 7 个脚本 143 项通过（`test-workbench.js` 33、`-reload` 6、`-management` 30、`-cleanup` 20、`-today` 31、`-records` 23），`doctor.ps1` 退出码 0，`dev:errors` 空，插桩「禁止访问 / 全库枚举」均为 0。

---

## 0.2.4 今日台（宽屏看板）

- 源视觉：`.scratch/obsidian-home-redesign/next-prototype/visuals/A-今日台.png`（用户确认的方向 A：宽屏看板——左栏记录框与三类事项，右栏快捷入口与今天记了什么）。
- 实现：`.scratch/obsidian-home-redesign/today/workbench-light.png`（独立合成测试库，1440×1024）；另有深色 `workbench-dark.png`、窄容器堆叠 `workbench-narrow.png`、记录框多行 `workbench-capture.png`、页签 `workbench-work/reading/learning.png`、添加表单 `workbench-add.png`、流程截图 `flow-*.png`、设置页 `settings-light.png`；布局数据在 `today/layout.json`（两栏 948 + 360，窄容器 346 单列且无横向溢出）。
- 对照结论：两栏结构、记录框位置与「今日日记 · 记录 / Inbox」切换、页签计数与状态切换、右栏快捷入口（含收件箱未处理计数）与「今天记了什么」（记录章节前 3 行）均与原型 A 一致；差异为宿主控件细节与真实合成数据。
- 交互证据：独立库 5 个旅程脚本共 114 项通过（其中 `test-workbench-today.js` 28 项覆盖本轮界面），`doctor.ps1` 退出码 0，`dev:errors` 空。

---

（以下为 0.2.0「安静的笔记页」历史对照，保留原文。）

## 比较对象与状态

- 源视觉：`D:/notes/obsidian2026/.scratch/obsidian-home-redesign/prototype/visuals/notebook-page.png`，用户选择的第三个方向“安静的笔记页”。源图 1487×1058。
- 实现：`D:/notes/obsidian2026/.scratch/obsidian-home-redesign/implementation-qa/workbench-light.png`，真实 Obsidian 独立合成测试库截图，2160×1536。
- CSS 窗口：1440×1024，Windows 截图密度 1.5。比较时分别归一化为 1440×1024，再并排放入同一图片；没有把宿主窗口标签、边栏图标差异当成产品缺陷。
- 状态：浅色、学习目标页、一个目标展开、第一和第三步完成、第二步未完成、确认按钮禁用；其他目标折叠。其他目标标题与步骤数量来自合成数据，未把内容差异当成视觉误差。
- 整体对照：`../../.scratch/obsidian-home-redesign/implementation-qa/comparison-full.png`。
- 局部对照：`../../.scratch/obsidian-home-redesign/implementation-qa/comparison-goal.png`。检查标题、步骤行、checkbox、来源入口和确认禁用提示。
- 补充状态：同目录的 `workbench-dark.png`、`workbench-narrow.png`、`workbench-work.png`、`workbench-reading.png`、`workbench-add-reading.png`。

## 检查结论

没有剩余需要阻断交付的 P0/P1/P2 问题。本报告确认实现符合选定方向与业务约束，不将生成式参考图视为所有字段和宿主控件的逐像素规范。

| 检查面 | 比较结果 |
|---|---|
| 字体与层级 | 中文无衬线层级；主标题 40px、目标标题 24px、步骤 17px。窄面板降低字号并保留换行；未截断事项名称。使用本机字体，不依赖远程字体加载。 |
| 间距与节奏 | 三类横向入口、单列目标、缩进步骤、细分隔线；主要内容不再被卡片包围。目标进度置于标题右侧。宽窗口避免过窄，390px 面板可换行且无横向溢出。 |
| 颜色与状态 | 浅色纸底实际 `rgb(250,250,247)`；鼠尾草绿用于活动页签、主操作和完成状态。深色使用宿主背景与正文变量；已完成步骤仍可辨认。禁用确认按钮配可见条件说明。 |
| 资产与图标 | 源图没有需要生成的照片、插图或纹理。使用 Obsidian 自带图标与原生 checkbox；没有用整张截图假装交互，也没有网络图片依赖。 |
| 文案与内容 | 保留三类名称和手动确认语义；已完成历史和来源按需查看。界面展示真实合成记录，不推断掌握程度。 |
| 操作与可访问性 | Tab/方向键/Home/End 切换分类，焦点可见；复选框带名称，展开按钮带状态，提交与失败带状态提示，提交期间禁用重复操作。 |

## 产品约束造成的差异

- 源图中的“目标说明”不是当前确认的业务字段。实现只显示目标名称、步骤和进度，不编造说明。
- 来源操作收进省略号弹窗；保留原日记跳转。步骤本身无需重复展示相同来源。
- 页签增加未完成数量，底部提供已完成历史；属于已确认工作流的必要入口。
- 使用本地 Obsidian 图标与控件，保持宿主的键盘行为。生成图中的具体图标轮廓和宿主 chrome 不作为克隆目标。

## 比较与修正记录

1. 首轮真实截图存在主区域偏窄、重复品牌行占用顶部空间、目标标题层级不足的问题（P2）。改为合并页签与工具入口、扩大内容宽度、提高目标与主标题字号。
2. 主题样式覆盖了纸底与根容器内边距（P2）。提高插件视图内选择器的精确度；最终布局记录确认浅色纸底正确，主内容无额外宿主内边距。
3. 原自绘 checkbox 与宿主样式冲突（P2）。改为原生控件与 accent-color，最终截图完成标记清楚。
4. 确认按钮只有悬浮解释（P2）。加入可见的“需完成全部 N 个步骤后确认”，在窄面板仍能读到。
5. 修正后再次捕获，并在上述整体与局部对照图中检查。390px 面板、浅色和深色均无横向溢出。

## 交互与运行证据

- `qa/test-workbench.js`：真实 Obsidian DOM 检查 23 项通过。
- 显式重载后的 6 项数据恢复检查通过。
- `dev:errors`：No errors captured。
- `dev:console level=error`：No console messages captured。
- 137 项服务与既有契约测试通过；TypeScript 与 esbuild 构建成功。

## 后续微调

- P3：主库真实字体、资料长度与用户信息密度偏好仍需体验反馈。
- P3：目标说明字段是否需要加入，应由实际使用需要决定，不以填满参考图为目的。

## 实施核对

- [x] 读取源图与真实实现截图，并制作同输入的整体与局部并排证据。
- [x] 修正阻断性排版、控件和反馈问题，重新捕获。
- [x] 检查浅色、深色、窄面板和添加表单。
- [x] 验证核心操作及重载恢复。
- [x] 保留主库部署与真实数据迁移的独立边界。

## 0.2.4 后打磨轮（2026-10-15，critique 28/40 触发，未发版）

- 输入：`.impeccable/critique/2026-10-15T00-08-04Z__plugins-obsidian-home-src-home-view-ts.md`（dual-agent critique，28/40，2×P1 / 2×P2 / 1×P3）。
- 修复（用户确认范围；「勾选加忙碌状态」被用户否决——快速操作的成功反馈靠列表重排，不加快转）：
  1. 写回失败行内报错（`wb-row-warning` 就地 + `role=status`；成功提示维持面板顶部）。
  2. 录入语言统一：闪记模态改用与记录框相同的分段目标控件、「记录」按钮与 placeholder；NotePickerModal（原生 prompt）套纸面语言（`.wb-prompt-modal`）。
  3. 窄容器（≤700px）：capture bar 两行网格（分段+状态一行、按钮右对齐一行）；日期入口并入元信息行首（`.wb-date-inline`，宽窄互斥显示）。
  4. 行尾按钮改「更多操作」菜单（编辑详情 / 打开原日记 / 删除；aria「更多操作：+名称」，problem 行禁用删除项），消除「查看来源」名实不符与删除三跳。
  5. 恢复学习目标进度条（删除 `.wb-goal .wb-progress{display:none}`，DESIGN.md 与实现重新一致）。
- 撤销项：`fresh()` 定向重读（只重读所在文件）被单测「重复 ID 跨日拒绝写入」否决——跨日记重复 ID 必须在写入前拒绝，全量重扫是该契约的实现，数据安全优先于耗时。
- 验证：`npm test` 96/96；`npm run build` 通过；独立库 5 个旅程 33+28+30+18+6=115 项通过，doctor 通过，`dev:errors` 空；截图刷新于 `today/`（进度条、窄容器网格、闪记分段、纸面化笔记选择器可见）。
- 遗留（advisory，本轮范围外）：`styles.css` 5 处 DESIGN.md 阶梯外字级/圆角（15px/16px 字级、12px/5px 圆角，全为既有行）；critique 次要观察（副标题重复、原生 Menu 未纸面化、时区硬编码、搜索标签语义、旧格式行语言、已完成列表完成日期）与 HANDOFF 其余未决项不变。
- 运行注意：截图脚本里若确认了「QA 自由选择步骤」的完成状态，`test-workbench-reload.js` 必须在截图脚本之前跑；重载前基线夹具若被破坏需先恢复（本轮以插件写回路径恢复过一次）。原 `capture-workbench.js` 已随 0.45.0 清理删除，现役截图见 `capture-lists.js`。

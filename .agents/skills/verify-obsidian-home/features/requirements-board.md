# 需求迭代看板（历史参考）

> 0.61.0 双栏改版移除了工作台的需求入口（ADR 0018）。旧需求旅程与截图均已退役。后文保留当时的操作和验证记录。现役[任务看板](lists-and-tasks.md)操作日记任务。

工作台「需求」模块（0.4.0 起；0.17.0 起住在可自由分屏的屏位里，见 `split-layout.md`）聚合允许范围内带「需求迭代」分类的迭代笔记，提供三个子视图：状态看板、排期表、迭代归档（识别与筛选语义与 `Templates/Bases/需求迭代.base` 一致；**列序是插件规则**：Base 只做 `groupBy 状态`，产不出 待开始 → 进行中 → 已完成，见 Gotchas）。默认停在状态看板；工具行是搜索、按状态筛选与刷新。这是插件唯一**只改别的既有笔记的 frontmatter** 的写操作——只重写 `状态` 单键（记录与任务写入日记正本、不改写其他既有笔记；0.29.0 起「记到 Inbox」已移除，闪记只追加今日日记）；0.45.0 起设置页的一次性改名迁移已移除，所以「唯一会改写日记以外既有笔记」的说法重新成立。0.57.0 起看板还能**新建**迭代笔记（只创建新文件，不改既有笔记，见 `req-add`）。

新建迭代关闭保护（2026-11-09）：只改日期也算未保存修改；Esc、关闭、取消和外部点击先确认放弃，重复Esc回到继续编辑，空稿直接关闭。保存期间名称、日期和动作禁用，不能关闭或重复提交；失败保留全部字段并可重试。`test-workbench-requirements.js` 以真实DOM验证这些路径及明确放弃不创建笔记。

## Sub-features

- `pane-entry`：屏头 `[data-wb-pane-mod="requirements"]` 切到需求（已被别屏占用时点击＝交换；也可用「排期」预设）；`[data-wb-focus="req-view-board"|"req-view-schedule"|"req-view-archive"]` 切换三个子视图（`aria-pressed`）。
- `req-tools`：`[data-wb-focus="req-search"]` 按名称 / 状态 / 日期 / 路径搜索；`[data-wb-focus="req-filter"]` 按状态筛选（全部状态 / 出现的状态值 / 未设置）；`[data-wb-focus="req-refresh"]` 重新读取笔记（0.57.0 起不再有 `.wb-req-hint` 来源说明，旅程把它登记为缺席断言）。
- `req-board`：`.wb-board` 内 `.wb-col[data-wb-status]` 为列（列头 `.wb-col-head h3` + `.wb-count`）；已知三态始终保留，空列计数为 0，按 待开始 → 进行中 → 已完成 排序，其他取值排后，未设置是空 `data-wb-status` 的「未设置」列；列内卡片 `.wb-iter-card[data-wb-iteration="路径"]` 按转测日期升序、缺日期最后。
- `req-card`：卡片显示 `.wb-iter-title`、`.wb-iter-meta-row`（转测日期 / 上线日期，缺失显示 —）与 `.wb-iter-menu`；点击标题或卡片非按钮区域打开原笔记。长标题在菜单左侧自然换行；卡片收窄到容器查询 ≤168px 时日历图标收起，字段名与完整日期改两列网格，值不越出卡片。
- `req-menu`：卡片 ⋯ 菜单：**不列出当前状态**（0.45.2 起没有禁用占位项，QA 断言菜单无重复项）、「移到 待开始 / 进行中 / 已完成」（自定义状态用拖拽）、「移到 未设置」清空值、打开原文、复制链接；选中后写回 frontmatter 的 `状态`，`.wb-status` 显示「已移到「xx」」（移到未设置显示「已移出状态列」），提示 1 秒自动清除，状态行另有 `.wb-feedback-dismiss`「关闭」按钮可提前清除（需求屏没有撤销）。
- `req-drag`：卡片 `draggable`，拖到其他 `.wb-col` 即改状态；拖拽中源卡片 `.is-dragging`，目标列 `.is-over`。
- `req-add`（0.57.0）：看板每列尾部 `.wb-iter-add`「＋ 新建迭代」（`aria-label="新建迭代：<列名或未设置>"`），点击打开「新建迭代」模态（名称必填、转测日期 / 上线日期可选、实时显示写入路径与列状态）；确认后在既有迭代笔记最多的目录创建 `名称.md`（骨架同 `README.md` 需求迭代笔记格式，含 `created` / 空 `tags`，`状态` 为所点列的值），新卡片落进该列并可立即拖拽；当前没有任何迭代笔记（或全部在库根）时不渲染入口。空名称、含 `\ / : * ? " < > | # ^ [ ]` 或 `Template`、以点/空格结尾、超 80 字、与目标目录同名笔记都会在模态内报错并保留输入。
- `req-schedule`：`.wb-table` 表格：迭代 / 状态 / 转测日期 / 上线日期，按转测日期升序（缺日期最后）。
- `req-archive`：表格与排期表同列头（迭代 / 状态 / 转测日期 / 上线日期，含状态列）；只含 `上线日期 <= 今天`，按上线日期降序。
- `req-empty`：`.wb-empty` 区分「还没有需求迭代笔记」（提示目录被排除，附「设置来源 / 重新读取」按钮）、「没有符合筛选条件的迭代」（附「清除筛选」）、「没有上线日期已到的迭代。」（附「查看状态看板」）。
- `req-warnings`：来源未就绪时警告「笔记来源尚未就绪…」＋「设置来源」按钮；部分笔记读取失败与卡片非法日期（「转测日期格式无效…」）会给出警告，不静默忽略。

## How to get to it (user POV)

- 打开工作台 → 任一屏屏头点「需求」（或顶栏「布局」→「排期」＝任务＋需求两屏）。数据来自允许范围内带「需求迭代」分类的迭代笔记；`Work/`（或笔记所在目录）不能在设置的排除目录里。

## Driving it with Obsidian CLI

- `test-ui-review-fixes.js`：需求屏 `/` 路由、已知空状态列、筛选后拖入空列写回；390px 排期与归档保留名称、状态、转测日期、上线日期，无横向滚动。

- 旅程：`test-workbench-requirements.js`（屏头进入与三视图、动态分列与计数、模板 / 无分类排除、搜索、筛选、打开原文、菜单改状态、拖拽改状态、新建迭代（列尾入口 → 模态空名校验 → 建卡落列 → frontmatter 二次核对 → 新卡拖拽改状态）、外部修改后刷新、390px 三个视图（含看板按屏容器 ≤460 单列：断言 `.wb-board` 的 `flex-direction==='column'`，不只是不溢出））。
- 旅程：`test-requirements-board-ops.js`（0.57.0 起独立的看板操作用例：真实键盘事件（`webContents.sendInputEvent`）Enter 与 Ctrl+Enter 建卡——Ctrl+Enter 是 0.56.0 热键吞噬问题的回归锚点，模态提交监听必须挂在 window 捕获层——重名拒绝且输入保留、未设置列与自定义状态列新建、搜索过滤下新建（不匹配的新卡暂不显示、清除后出现）、取消不落盘、建卡后列头计数、新卡拖拽改状态）。
- 截图：`capture-iterations.js` → `.scratch/obsidian-home-redesign/requirements/`。
- 写回二次核对：菜单或拖拽改状态后用 `p.data.invalidate(path)` + `p.data.read(path)` 核对 frontmatter 的 `状态`（列表项或内联值）。
- 手动：`dev:dom selector=.wb-req`、`.wb-board`、`.wb-table`。

## Gotchas

- 识别规则与 Base 一致：`categories` 指向 `需求迭代`（链接、别名链接或纯文本皆可），且 basename 不含 `Template`；`状态` 取第一个非空值（列表或单值）。
- 列序不是 Base 行为：`iteration-service.ts` 把已知三态按 待开始(0) → 进行中(1) → 已完成(2) 排序，其他取值权重 3、未设置 4；Base 的 `groupBy 状态` 只按值分组。
- 已知三态空列仍可作为拖拽目标，包括搜索或状态筛选后；自定义状态与未设置仅在可见结果中出现时追加。没有匹配条目时仍显示筛选空态。
- 写回只改 `状态` 键：已有列表保持缩进风格、内联值保持内联、缺键追加到 frontmatter 末尾；写前核对当前值仍与界面一致，被并发修改时拒绝并提示刷新。
- 改状态后界面用内存 patch 先显示新列；快照读的是 Obsidian frontmatter 缓存，外部改文件后需要等待 `app.metadataCache` 更新再点刷新，测试里先轮询缓存。
- 模板排除按文件名 `Template` 子串，与 Base 的 `file.basename.contains("Template")` 一致。
- `状态` 只接受 40 字以内、以字母或数字开头的单行普通文字（允许 ·（）()【】、._+- 与空格）；含冒号、方括号、换行等或超长时拒绝写回，要求到原笔记处理。
- 新建迭代的目标目录由既有迭代笔记的多数派目录推导（并列取名称靠前），不是设置项；创建后先轮询 `app.metadataCache`（至多 3 秒）等 frontmatter 可读再渲染，索引侧走 `markDirty` 增量扫描。创建目录不在允许范围、同名笔记已存在、名称非法都在模态内报错且不落盘。
- 测试库 `Work/需求迭代` 有一套常驻演示迭代（7 篇「示例·」笔记，覆盖三态 + 灰度中 + 未设置 + 归档口径「进行中但上线日已过」），由 helper `seed-demo-iterations.js` 幂等写入，供人工查看看板；helper 不进任何套件 profile。需求旅程、`test-requirements-board-ops.js` 与 `capture-iterations.js` 结束时会**整目录删除** `Work/需求迭代`（夹具与演示数据一起清掉），且跑这三类脚本时演示数据若还在，精确成员断言会失败——所以跑前删演示、跑完重跑 helper 恢复：`qa/Run-QaScript.ps1 -Script seed-demo-iterations.js -VaultName codex-home-qa -VaultPath D:/notes/codex-home-qa`。

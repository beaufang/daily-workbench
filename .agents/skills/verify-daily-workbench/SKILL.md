---
name: verify-daily-workbench
description: 在独立合成测试库中驱动真实 Obsidian，验证 daily-workbench 工作台的界面行为、日记写回、重载恢复和访问范围。插件行为改动后使用；逻辑单测不能替代此验收。
---

# 验证工作台

仅做 Android 验收时使用 [Android 模拟器验收](../../../qa/android/README.md) 和 `qa/Run-AndroidSuite.ps1`。下文的桌面轨道库、CLI 及窗口要求仅用于桌面验收。

工程在当前仓库根目录（插件 ID `daily-workbench`）。日常任务和记录写入日记，长期目标的任务、打卡和阶段复盘写入目标笔记，按属性管理的待消化状态写回来源笔记。目标任务投影到日常视图后仍写回目标笔记，周期复盘可写入指定的周记、月记或年记。清单与来源规则保存在共享设置，布局和视图偏好保存在设备本地。验收从真实界面触发，再读回对应正本。

## 隔离与窗口

- 在独立 daily-workbench 源码仓库构建，使用该轨道登记的独立合成测试库验收。默认库名为 `codex-home-qa`。
- 所有命令显式传 `-VaultName` 和 `-VaultPath`。`session-lib.ps1` 在写租约或证据前核对绝对路径，解析路径别名并拒绝 Git 检出及其子目录。CLI 包装再核对实际打开的库。
- 一个测试库只有一个驱动者。套件整批持有租约，单脚本与部署共用同一租约；不要用 `-NoLease` 抢其他驱动者的锁。
- 测试库保持后台。打开视图用旅程内的 `qaHome()`。运行器注入窗口守卫并记录违规调用。计划含窗口尺寸或悬停旅程时，测试窗口须可见、未最小化。共享夹具需要工作台内容区超过 920px，同时显示记录与任务两栏。`test-growth-flywheel.js` 会展开右侧栏，展开后仍需满足该宽度。窗口调整与清理见 [环境准备与后台窗口](references/operations.md)。
- 完整套件用中文界面。计划含 `test-workbench-v2.js`、`test-task-scheduled.js` 或 `test-long-term-goals.js` 时，测试库须启用支持 `apiV1.queryTasks` 的 Tasks，体检加 `-RequireTasks`。其余计划可省略该参数。运行目标旅程前检查[专用目录与本机设置](features/long-term-goals.md)。
- 不读、列举、搜索或导出 `Private/`、`*.mdenc` 与凭据文件。测试只能使用合成正文。

## 执行

使用 `pwsh` 7.3 或以上版本。验收前固定提交并构建，套件期间工作树保持不变。在当前轨道工作树根目录执行以下命令，将 `$track` 换成登记的轨道名。工作树和合成库均由独立仓库的轨道登记核对。缺少测试库或轨道时先读 [环境准备](references/operations.md#环境准备)。

```powershell
$plugin = $PWD.Path
$skill = Join-Path $plugin '.agents/skills/verify-daily-workbench'
. "$plugin/qa/track-lib.ps1"
. "$plugin/qa/session-lib.ps1"
$track = 'verification' # 改为当前轨道名
$state = Read-TrackState
$entry = Get-TrackEntry -State $state -Slug $track
if ($entry.status -ne 'active' -or -not $entry.qaVault) { throw '该轨道尚未分配合成测试库' }
if ((Resolve-QaFullPath -Path $entry.path) -ne (Resolve-QaFullPath -Path $plugin)) {
    throw '请在该轨道的工作树根目录执行'
}
$vaultName = $entry.qaVault
$assignment = Get-QaVaultEntry -State $state -Name $vaultName
if (-not $assignment.path -or -not (Test-Path -LiteralPath $assignment.path -PathType Container)) {
    throw '合成测试库未登记或目录不可用'
}
$vault = Assert-QaVaultPath -VaultPath $assignment.path
$evidence = Join-Path (Get-EvidenceRootDefault) ('verify-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))

Push-Location $plugin
try { npm run check; if ($LASTEXITCODE) { throw 'check failed' }; npm run build; if ($LASTEXITCODE) { throw 'build failed' } }
finally { Pop-Location }
& "$plugin/qa/Deploy-Plugin.ps1" -VaultName $vaultName -VaultPath $vault -BuildDirectory $plugin -Track $track
if ($LASTEXITCODE) { throw 'deploy failed' }
& "$skill/scripts/doctor.ps1" -VaultName $vaultName -VaultPath $vault -RequireBaseline -RequireTasks
if ($LASTEXITCODE) { throw 'doctor failed' }
& "$plugin/qa/Run-QaSuite.ps1" -Profile full -VaultName $vaultName -VaultPath $vault -Track $track -OutputDirectory $evidence
```

验收完成须通过 check、build、deploy 和 doctor。套件计划全部执行后，`suite.json` 须为 `passed` 且 `releaseReady=true`，每个脚本的 `.errors.txt` 内容须为 `No errors captured.`。套件按「归零 → 插桩 → 目标脚本 → 收尾」驱动每个旅程，校验断言下限、结果结构和访问计数，并前后核对源码、提交、三件套与部署指纹。超时、`{error}`、断言失败和阶段失败均以非零退出，已经写入的证据保留。

## 按改动面选择

- 索引、写回、外壳、会话、共享 DOM 或架构改动跑 `-Profile full`（全部现役 journey）。
- 局部功能：先读 [功能地图](features/README.md)，用 `-Profile tasks|records|layout|settings`，计划自动补齐依赖旅程；报告实际执行范围。
- 界面布局或样式改动在功能旅程之外跑 `-Profile visual` 或选择相关 capture，逐张检查截图。
- 查看计划：同一命令加 `-DryRun`。精确选旅程用 `-Scripts test-workbench-v2.js`，依赖自动补齐。
- 临时诊断或单旅程先建新的库外证据目录，再调用 `qa/Run-QaScript.ps1`。预先建目录使运行器能在收尾阶段写入访问证据。临时脚本可通过 `-ScriptRoot` 指定库外脚本目录，`-Script` 和 `-PreScript` 都从这个目录加载。单跑时准备旅程依赖的夹具，或用套件的 `-Scripts` 自动补齐。脚本的维护状态见 [journeys.json](../../../qa/journeys.json)。

```powershell
$single = Join-Path $evidence 'single-fixture'
New-Item -ItemType Directory -Path $single | Out-Null
& "$plugin/qa/Run-QaScript.ps1" -Script test-workbench-fixture.js -PreScript instrument-home.js -VaultName $vaultName -VaultPath $vault -Track $track -OutputDirectory $single -StrictBuild
```

### 工作清单冒烟

刚运行上面的共享夹具后，可在同一构建上单独运行技能内的冒烟脚本。它要求当天合成日记已有「记录」且尚无「工作台」章节。通过添加表单新建任务，勾选后从「已完成」核对同一 ID，最后读回日记确认已恢复。证据目录保留 `smoke-work-task-add.png` 和 `smoke-work-task-done.png`。该脚本不计入 `full`。

```powershell
$smoke = Join-Path $evidence 'smoke'
New-Item -ItemType Directory -Path $smoke | Out-Null
& "$plugin/qa/Run-QaScript.ps1" -Script smoke-work-task.js -ScriptRoot "$skill/scripts" -VaultName $vaultName -VaultPath $vault -Track $track -OutputDirectory $smoke -StrictBuild
```

## 修复循环

套件失败后按「单跑迭代 → 诊断跑汇总 → 严格验收」推进；全套 suite 只作发布验收，不进修复循环。

- 迭代：`Run-QaScript.ps1` 只重跑失败旅程（秒级到分钟级），修完立即重跑该旅程，不等整批。
- 汇总：`Run-QaSuite.ps1 -ContinueOnError` 跑完计划内全部旅程后一次性报告所有失败并失败退出，证据与严格模式同构。租约不变：一个测试库仍只有一个驱动者，诊断跑不与其它套件并发。
- 等待套件时查看库外证据或调查失败原因，保持本轮验收的工作树不变。
- 分工：期望值、夹具、字面拼写这类机械断言修改派给子代理并行处理，主会话只收 diff 与单跑结果；产品行为判断留在主会话。

## 新增或调整验收

编写旅程前读 [界面契约与句柄](references/ui-contract.md)。替换界面渲染方的改动按 [迁移批次验收](references/migration-batches.md) 先在旧版基线上跑通同一套脚本再对比；其中列出的写旅程的坑都实际发生过。用真实 DOM 事件驱动视图、模态框与设置页；直接调写回方法只用于准备与清理夹具。日记写回、界面状态、刷新 / 重载后的状态都要有对应证据。

脚本状态、功能归属、依赖与断言下限登记到 `qa/journeys.json`，共享选择器与视图成员登记到 `qa/contract.json`。`npm run check` 核对清单完整性、活跃脚本与源码的契约及套件失败行为；历史脚本的旧名字不构成活跃脚本的豁免。

旅程返回 JSON：断言旅程用 `{passed, results}`，专项 capture 可用 `checks`（每项含 `pass`）；失败返回 `{error, stack}` 或抛错。异步条件轮询等待，点击前重新查询节点。每个旅程自建前置夹具，不依赖上一轮遗留数据。

## 交付证据

运行目录必须在库外，运行器强制校验。保留 `suite.json`、各脚本的 `.result.txt`（原始输出）与 `.result.json`（验证后）、阶段 `.session.json`、访问证据 `.access.json`、错误缓冲 `.errors.txt`、失败时的 `.failure.json`（此时 `.result.json` 已删除）与截图。单脚本运行可用 `-CaptureRoot` 指定截图根，缺省随 `-OutputDirectory`；套件固定以输出目录为截图根，不继承历史全局值。

套件在每个旅程前归零视图状态，并在结束后再归零。运行器关闭遗留页签、恢复窗口状态。收尾失败计入套件失败。手动 eval 后运行 `reset-state.js` 与 `close-tabs.js`。本轮新建的测试窗口在最后一次驱动后关闭，保留库外证据。报告实际断言数、跳过项与未验证项；`skipped` 不算通过。有跳过项时套件保存 `passed_with_skips` 且 `releaseReady=false`，命令默认失败；仅调查时可显式加 `-AllowSkipped`，不能据此发布。

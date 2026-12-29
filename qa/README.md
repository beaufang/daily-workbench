# 工作台桌面验收

Android 端使用独立的 [模拟器验收入口](android/README.md)，无需桌面 Obsidian 或桌面测试库。

执行入口是 [verify-daily-workbench](../.agents/skills/verify-daily-workbench/SKILL.md)。先 check、build、部署到独立合成库、doctor，再跑套件。在独立源码仓库开发，在合成测试库验收。一个测试库只有一个驱动者，窗口保持后台。

## 运行

使用 `pwsh` 7.3 或以上版本。先固定验收提交并构建、部署，再运行套件；验收期间不修改该工作树。入口拒绝旧 PowerShell，原生 CLI 参数使用 Standard 模式和 UTF-8。

```powershell
# 沿用验收技能中从当前轨道读取的 $vaultName、$vault 和 $track
& ./qa/Run-QaSuite.ps1 -VaultName $vaultName -VaultPath $vault -Track $track -Profile records -DryRun
& ./qa/Run-QaScript.ps1 -Script test-workbench-records.js -VaultName $vaultName -VaultPath $vault -Track $track -StrictBuild
```

套件自动分配库外唯一证据目录；也可显式传 `-OutputDirectory`。需要截图比较时选择 `-Profile visual`，会改变窗口尺寸的 capture 要求测试库窗口可见但无需激活。不要为通过前置而抢焦点或取消最小化。

## Preact 隔离验收

按上面的流程固定提交、构建、部署并体检后，在同一轨道运行下列专项。脚本仅在合成库创建临时工作台页签和独立窗口，分别验证 100 轮挂载、点击、更新和卸载，最后一轮由真实视图关闭触发清理。测试包独立打入 `.tmp`，不进入插件三件套，也不计入 `full`。

```powershell
npm run build:preact-qa
if ($LASTEXITCODE) { throw 'Preact QA build failed' }
$output = Join-Path $evidence 'preact'
New-Item -ItemType Directory -Path $output -Force | Out-Null
Copy-Item ./qa/instrument-home.js ./.tmp/preact-qa/
./qa/Run-QaScript.ps1 -Script lifecycle.js -ScriptRoot "$PWD/.tmp/preact-qa" -PreScript instrument-home.js -VaultName $vaultName -VaultPath $vault -Track $track -StrictBuild -OutputDirectory $output
```

核对两种窗口共 10 项检查、访问计数和错误缓冲。生产视图开始使用 Preact 前，接入前后的 `main.js`、`manifest.json`、`styles.css` 应逐字节一致。

## 迁移批次验收

界面替换类改动（如 Preact 分阶段迁移）按「旧版基线 → 候选 → 对比」验收。工具位于 `qa/migration/`，路径全部来自轨道登记表与显式参数：工作树、合成测试库由 `-Track` 解析，证据根目录取 `Get-EvidenceRootDefault`（环境变量 `WB_EVIDENCE_ROOT` 可覆盖），主题目录只从 `-ThemeSource` 或其他已附加测试库查找。源码不留本机路径。

| 工具 | 职责 |
| --- | --- |
| `New-BaselineTrack.ps1 -Commit <提交或分支>` | 以给定提交建独立轨道（slug 默认 `<当前轨道>-old`，共享当前轨道的测试库），把当前工作树的 `qa/` 与验收技能目录镜像过去并提交、构建；用于在旧版产品代码上跑同一套旅程与采集。`-Sync` 只把这两个目录重新镜像到已有基线轨道并提交、构建 |
| `Run-MigrationBatch.ps1 -Track <轨道> -Label <标签> [-Scripts a.js,b.js \|-Profile visual \|-Android full] [-EmulateMobile] [-NoTheme]` | 依次 check → build →（可选主题，`-NoTheme` 跳过）→（可选移动仿真：窗口 390×844 + `app.emulateMobile(true)`，结束后关闭；doctor 改为核对手机布局）→ deploy → doctor →（鼠标停放）→ 桌面套件；给 `-Android <档位>` 时改为 check → build → `Run-AndroidSuite.ps1`。证据写到 `<证据根>/migration/<轨道>/<标签>/`，附 `batch.json`（提交、源码摘要、三件套哈希、套件状态与断言数） |
| `Compare-Captures.mjs <旧目录> <新目录> <输出目录> [--tolerance N] [--text-pattern 正则]` | 对比两次采集：`geometry.json` 的 DOM 树、几何与样式读数（数值容差 0.011，可按正则归一文本），逐张截图像素差并生成 `*.diff.png`；写 `compare.json`，有差异退出码 1 |
| `Show-Result.mjs <suite.json\|journeys.json\|compare.json\|*.result.txt\|*.failure.json> [--labels]` | 统一打印 passed / error / access / 跳过与失败脚本，任一失败退出码 1 |

移动壳：手机布局的日常核对用 `-EmulateMobile` 配合 `capture-task-batch-add-mobile.js` 这类移动采集（秒级、无 ANR）；`qa/Run-AndroidSuite.ps1` 只在最终放行跑一次，用于真实软键盘、系统返回键与 APK 渲染。

主题：`-ThemeName`（默认 Minimal）与 `-ThemeSource`；不给 `-ThemeSource` 时在其他已附加测试库的 `.obsidian/themes/` 查找。装入后会改 `appearance.json` 并重载渲染进程，`finally` 恢复；主题目录与设置文件都不留在测试库里。

一批的标准顺序：

1. `New-BaselineTrack.ps1 -Commit <旧版提交>`，得到 `<轨道>-old`。
2. 两条轨道各跑同一组脚本：`Run-MigrationBatch.ps1 -Track <轨道>-old -Label baseline -Scripts <新旅程>,<新采集>` 与候选的 `-Label candidate-r1`。新旅程必须先在旧版通过，期望值来自旧版行为而不是实现。
3. `Compare-Captures.mjs` 对比两次采集目录；`Show-Result.mjs` 对比两份旅程结果的断言与访问计数。
4. 候选再跑 `-Profile full`、`-Profile visual -ThemeSource …` 与 `qa/Run-AndroidSuite.ps1 -Profile full`，然后做回退演练与验收记录。

迭代期只跑目标脚本（秒到分钟级）；`-SkipCheck` 用于已在同一提交上跑过检查的情况，`-AllowSkipped`、`-ContinueOnError` 只作调查，不能据此放行。

## 唯一真源

| 文件 | 职责 |
| --- | --- |
| `journeys.json` | 脚本的 journey / capture / helper / retired 状态、功能归属、前置依赖、断言下限、窗口要求 |
| `contract.json` | 现役脚本与视图共享的名字；缺席断言逐脚本登记 |
| `session-lib.ps1` | 规范化路径与主检出保护、进程文件锁、token 租约、三件套哈希、eval 超时与失败协议 |
| `qa-runtime.js` | 每次 CLI 会话的后台绘制保活与节流恢复；正常或异常收尾均释放定时器 |
| `suite-lib.ps1` | 无副作用的计划生成与结果核对 |
| `Run-QaSuite.ps1` | 整批持租约、依序运行、逐旅程错误与访问核对、汇总证据 |
| `Run-QaScript.ps1` | 守卫 → reset → 目标 → close-tabs → 恢复窗口；每阶段限时和留证 |
| `Deploy-Plugin.ps1` | 同一租约下复制三件套、写构建来源并重载，核对 enabled / version / command |

完整套件包含所有现役 `test-*.js`，`visual` 覆盖全部现役 capture，依赖自动补齐。主旅程每轮重建合成日记，整批跑完重跑仍可重复执行。0.45.0 起不再保留退役脚本与归档脚本：休眠功能（ADR 0004）与旧版维护的历史用例已删除，需要时从 git 历史取回，不要把它们当现行基线。

任务专项截图共用 `capture-task-scenario.js` 的隔离夹具、DOM 操作、正本读回与收尾；各入口选择自己的场景。运行器注入 `qaScriptRoot` 定位共享实现，所有证据写入本轮 `CaptureRoot`。这些检查覆盖复选框优先级、改期、连续添加、筛选与三态、批量动作和撤销、三层任务详情，以及宽窄屏与深浅色。

## 结果协议

旅程返回 `{passed,results}`，capture 可返回 `checks`。异常对象、失败检查、非 JSON、作业错误、超时、归零与收尾失败均使命令失败。构建生成 `build-info.json`，绑定构建时源码摘要和三件套哈希。部署前核对该文件，部署指纹保存同一源码摘要。重载后等待 Obsidian 的 deferred leaf 加载完成，归零也先通过公开 `loadIfDeferred()` 取得真实视图。源码、提交、库内三件套和部署指纹在验收开始、单脚本结束及套件收尾后必须一致。任何变化都会使当前证据失效。每个目标结束后由运行器在收尾阶段独立读取访问插桩并写出 `.access.json`，套件独立读取错误缓冲，都不依赖脚本自愿报告。

后台会话每 100ms 请求一次绘制，保持宿主文件 I/O 推进；它不激活窗口。仅关闭后台节流时，关闭宿主设置窗口后的记录写回可能停在文件读取阶段。保活由运行器统一安装和释放，旅程无需自行保活或重载窗口；收尾恢复进入会话前的节流状态。

输出保留原始 `.result.txt`、验证后的 `.result.json`、阶段 `.session.json`、失败 `.failure.json`，套件另存 `.access.json`、`.errors.txt` 与 `suite.json`。只有完整计划通过、错误缓冲为空、写回与收尾成立、无跳过项且指纹未变时，结果才为 `passed` 且 `releaseReady=true`。有跳过项时为 `passed_with_skips`、`releaseReady=false`，默认命令失败；仅调查时可加 `-AllowSkipped`，该参数不会改变证据状态。修复循环批量定位失败可加 `-ContinueOnError`：跑完计划内全部旅程后汇总失败并以失败退出，`suite.json` 的 `error` 列出各失败旅程，证据状态与严格模式同构；默认仍是首个失败即中止。

reset-state 是全部旅程共享的基线：除按设计跳过（skipped）外，任何意外错误都使命令失败，不再带病放行后续旅程。它在首轮留存 hotkeyManager / keymap / EventTarget 原生方法的 realm 指纹并逐轮比对，探针补丁泄漏会以 `realm-hygiene` 失败暴露；此时重启测试库 Obsidian 即可清除。

## 环境与诊断

新机器可用 `Attach-QaVault.ps1 -TasksPluginPath <Tasks 构建目录>`；第二个驱动者用 `New-QaVault.ps1` 分配另一库；开发轨道遵守 [AGENTS.md](../AGENTS.md)。只向测试库写合成夹具，`Create-Fixtures.ps1` 只用于新库初始化，不用于清理现有会话。

后台节流、宿主设置独立窗口、失焦伪类、超时脚本仍在应用内运行、租约占用与窗口恢复、剪贴板卡死处置，统一见 [operations.md](../.agents/skills/verify-daily-workbench/references/operations.md)。界面句柄与新驱动写法见 [ui-contract.md](../.agents/skills/verify-daily-workbench/references/ui-contract.md)；各功能的可观察完成标准见 [功能地图](../.agents/skills/verify-daily-workbench/features/README.md)。

诊断性探针（运行期补丁）必须用 finally 恢复，并以 delete 移除自有属性；Scope 绑定的 modifiers 可能是字符串而不是数组，拼接键名前用 String()。探针崩溃后先重启测试库 Obsidian 再继续套件，避免污染共享 realm。探针不得落在 qa/ 参与提交。

## 批量代码转换

`npm run check:comments` 覆盖 src、tests、styles、scripts、qa 及其归档目录。编译器与工具指令保留。转换工具与独立检查都使用当前文件内容，PowerShell 注释由其正式解析器识别。

先运行 `node scripts/comments.mjs --plan <库外计划.json>`，检查路径及编辑清单。再运行 `node scripts/comments.mjs --apply <同一计划.json>`。应用前会重新核对全部文件的 SHA256 与编辑范围，过期或篡改的计划在写入前被拒绝。CSS 移除方案须与 esbuild 的规范化结果一致，防止改变复合选择器。应用后重新解析并检查残留；再次应用新计划应为零变化。随后运行 `npm run check` 验证语法与行为。

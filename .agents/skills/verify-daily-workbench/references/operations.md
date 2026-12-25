# 环境准备、后台窗口与故障处理

## 环境准备

QA 使用 PowerShell 7.3 或以上版本，通过 `pwsh -NoProfile -File <脚本>` 启动。`powershell.exe` 5.1 会在入口被拒绝，避免原生 CLI 参数丢引号与管道编码变化。

`qa/track-lib.ps1` 是本机路径解析入口。CLI 按 `OBSIDIAN_CLI`、常见安装位置、PATH 探测；测试库从本机轨道注册表解析。工作台登记默认位于源码仓库上级的 `.wb-tree/daily-workbench/tracks.json`。已有 `.wb-tree/obsidian-home/tracks.json` 的机器沿用旧登记，避免丢失在用工作树。不要从主库复制正文或配置。

从仓库根用 `qa/Attach-QaVault.ps1 -Name codex-home-qa` 准备合成库。用 `-Path` 指定库外目录，或用 `-ExistingDir` 登记已经建立的合成库。完整套件和[执行说明](../SKILL.md#隔离与窗口)列出的 Tasks 联查旅程需要 `obsidian-tasks-plugin`。新库用 `-TasksPluginPath` 指定 Tasks 的独立构建产物目录。登记后用 `qa/New-Track.ps1 -Slug <轨道名> -QaVault codex-home-qa` 创建带合成库的轨道，并在该工作树运行 [验收步骤](../SKILL.md#执行)。

构建需要 `package.json` 指定的 Node 版本；首次或依赖改变后运行 `npm ci`。若 npm 10 在 0.74.0 报 `Missing: esbuild@0.28.2 from lock file`，可用 `npm ci --legacy-peer-deps` 安装现有锁定依赖，保留锁文件并重新运行检查和构建。`npm run build` 先类型检查，再拼接样式和打包。部署复制 `main.js`、`manifest.json`、`styles.css` 到测试库并重载插件。若合成库仍启用旧 ID `obsidian-home`，部署会先停用旧插件。

Obsidian 必须运行且测试库窗口已经打开。若部署重载失败且体检同时报告工作台与 Tasks 未启用，先用 `qa/Invoke-QaObsidian.ps1 -VaultName $vaultName -VaultPath $vault -Command plugins:restrict` 检查合成库是否处于受限模式。确认库名、路径与插件来源后，对独立合成库运行 `qa/Attach-QaVault.ps1 -Name $vaultName -ExistingDir $vault -SkipDeploy`，等待重载，再从当前轨道部署并体检。若 CLI 返回 `Command "eval" not found`，窗口尚未就绪。打开测试库窗口会显示它；仅在当前任务已授权开窗时使用官方 IPC，从任一现有窗口执行：

```powershell
# 只用于开窗；后续驱动始终使用带 VaultName/VaultPath 的包装。
$cli = Get-ObsidianCli
& $cli eval "code=require('electron').ipcRenderer.sendSync('vault-open','<合成测试库绝对路径>',false)"
```

CLI 的 `version` 与 `eval` 是应用级内建命令：`version` 返回应用版本（如 `1.15.0 (installer 1.15.0)`），与库无关；插件状态核对（enabled / manifest 版本 / 命令注册）一律走 `eval`——Obsidian 命令是回调，不会把返回值传回 CLI，所以不要用「加一个 version 命令」的方式做部署核对。刚拉起某库窗口时 CLI 调用可能瞬时误报 `Command "..." not found`，等启动完成后重试即可，不要据此改装插件。

产品支持库根目录日记。共享夹具使用固定子目录，体检要求合成库的核心日记启用并填写目录。合成库落盘配置为 `Daily/Workbench`、`YYYY-MM-DD`、`Templates/Workbench`。只改内存的 options 会在重载后丢失。来源允许范围包含对应日记目录和模板；doctor 核对日记目录在允许范围内。`Create-Fixtures.ps1` 用于新建合成库，不用它重置现有库，否则会覆盖配置与基线。

## 后台窗口

默认驱动不调用 `win.focus/show/moveTop/setAlwaysOnTop(true)`，不在最小化窗口调用 `maximize()`。打开工作台使用现役旅程内的 `qaHome()`：创建叶时 `active:false`，激活时 `{focus:false}`。`qa-window-guard.js` 把宿主内部的提前台调用降为 no-op 并记账。

`qa-runtime.js` 在会话内关闭后台节流并每 100ms 请求绘制，推动设置窗口关闭后的宿主文件 I/O；收尾释放保活并恢复原节流。套件期间通过库外日志查看进度，额外 CLI 查询排在套件结束之后，避免宿主的 `Received CLI command` 日志串入当前 eval 输出。

窗口最小化时 DOM 事件、日记写回和 `capturePage()` 可运行。运行器在会话内关闭后台节流并在收尾恢复原值。以下行为需要单独处理：

- `setSize` 和合成鼠标悬停需要可见、未最小化的测试窗。`requiresVisible` 在套件开跑前检查窗口状态。保持测试窗可见且在后台。
- 共享夹具等待两栏同时出现。`doctor.ps1 -RequireBaseline` 检查双栏模式及工作台内容区是否超过 920px（工作台尚未打开时看中央工作区）。尺寸不足时拉宽合成测试窗，或在核对库名和绝对路径后，用 `session-lib.ps1` 的 `Invoke-QaEval` 调整该测试窗的 `getCurrentWindow().setSize(1480, 当前高度)`。`test-growth-flywheel.js` 会先打开批注侧栏再点「双栏」。若报 `Timeout: 切换到双栏视图`，重新体检，确认展开侧栏后的内容区仍超过 920px。必要时收起左侧栏或继续加宽测试窗。调整后重新体检，保留首次失败和复跑的两份证据。
- `:focus-within` / `:focus-visible` 需要系统焦点。后台验收核对 DOM 焦点位置与 CSSOM 规则，不能假称验证了失焦窗口的伪类效果。确需系统焦点截图时，只有用户明确授权后才加 `-Foreground`。
- Obsidian 1.14 设置页是独立窗口，`openSettings()` 会显示它。这属于被测产品行为。模态查询要同时考虑 `app.setting.popout?.win.document`。
- 多窗口下宿主菜单可能挂到最后激活的文档。运行器会重锚 `activeWindow/activeDocument`；不要为此提前台。
- 置顶状态不能遗留。守卫尝试清除；宿主 `setAlwaysOnTop` 若抛 `Cannot read properties of undefined (reading 'push')`，doctor 会提示。清除失败时如实报告，不能通过抬窗口修复。

## 故障处理

- 路径不符：停止驱动，检查库注册与 `-VaultPath`。不要移除守卫或把主库填成期望路径。
- 租约占用：等待当前驱动者结束。`-Force` 只用于确认失去文件锁的旧元数据；它不能抢占仍持锁的进程。不要删除 `.qa-session.lock`，锁文件存在不等于占用。
- 构建漂移：结束当前验收批次，固定新提交后重新 build、部署、doctor 和验收。运行器同时核对源码内容与三件套哈希，结束时再次核对；旧批次的部分通过不能拼接为新构建的证据。
- 若原始 `.result.txt` 在 `=>` 前出现 `[error]`（如 `EPERM scandir`），即使后面有断言结果也不能算通过。保留原始输出，核对报错目录、清理阶段和残留夹具，重新体检后再单跑该旅程。
- 归零、脚本或收尾失败时，查看 `.session.json` 的阶段和 `.failure.json`。若收尾写 `.access.json` 报目录不存在，先为单脚本新建库外证据目录。失败后重新体检，确认渲染进程内的脚本已结束并恢复到已知状态，再重跑。
- 若残留脚本占住 `vault.process` 写锁，插件重载不能释放宿主写锁。仅重载测试库窗口的渲染进程（`getCurrentWindow().webContents.reload()`），再部署、doctor；不要调用会影响其他窗口的 `app:reload`。
- 只有 app/eval 帧的历史调试错误：先确认主库窗口仍在，再仅关闭并重开测试库窗口，部署、doctor 后重跑。不终止任何 Obsidian 进程。
- 全系统剪贴板卡死（复制/粘贴对所有程序失效；`OpenClipboard` 持续 `ERROR_ACCESS_DENIED` 且 `GetOpenClipboardWindow` 为空）：重启 explorer 可暂解，但任何写入会复卡；彻底修复用一次 UAC 提权，从提权侧经 SCM 正规重启 `cbdhsvc`。杀 cbdhsvc 进程让其自动重启无效，改名 `%LOCALAPPDATA%\Microsoft\Windows\Clipboard` 历史存储重建也无效。2026-11-06 事故按此路径恢复，根因未定位到单一进程。排查时逐层退出剪贴板钩挂类应用（截图贴图、启动器、聊天、输入法宿主、浏览器）收窄范围；剪贴板相关旅程失败先核对本条，不要先怀疑插件。
- 布局漂移：用运行器执行 `reset-state.js`。不要用重新生成整库夹具代替清理。

运行器与套件保留原始输出和失败结果。只有计划完整执行、断言和副作用成立、错误缓冲为空、收尾成功时才报告通过。

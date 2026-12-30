# 只读健康检查：确认指定的合成测试库（默认 codex-home-qa）处于可驱动状态。
# 在工作树根执行：& ./.agents/skills/verify-daily-workbench/scripts/doctor.ps1 -VaultName $vaultName -VaultPath $vault
# 多测试库并行时，每个库各跑一次自己的体检。
# 批量跑旅程前加 -RequireBaseline，要求默认双栏和足够的工作台内容区宽度。
# 退出码：0 = 可以驱动；1 = 需要按输出处理后重试。本脚本不写入任何状态。
param(
  [string]$VaultName = 'codex-home-qa',
  [string]$VaultPath,
  [string]$ObsidianCli,
  [int]$EvalTimeoutSeconds = 25,
  [switch]$RequireBaseline,
  [switch]$RequireTasks,
  [string]$BuildDirectory,
  $ParentLease,
  [switch]$Mobile
)
$ErrorActionPreference = 'Continue'
$issues = New-Object System.Collections.Generic.List[string]
$warns = New-Object System.Collections.Generic.List[string]
$oks = New-Object System.Collections.Generic.List[string]

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..\..')).Path.Replace('\', '/').TrimEnd('/')
$pluginRoot = $repoRoot

# 换机器时测试库路径与 CLI 位置都会变：优先用本机轨道注册表（或环境变量）解析，缺省按仓库位置推导。
$qaTrackLib = Join-Path $pluginRoot 'qa/track-lib.ps1'
$qaHasTrackLib = Test-Path -LiteralPath $qaTrackLib
if ($qaHasTrackLib) { . $qaTrackLib }
. (Join-Path $pluginRoot 'qa/session-lib.ps1')
if ($BuildDirectory) { $pluginRoot = Resolve-QaFullPath $BuildDirectory }
if (-not $ObsidianCli) {
  $ObsidianCli = if ($qaHasTrackLib) { Get-ObsidianCli } elseif ($env:OBSIDIAN_CLI) { $env:OBSIDIAN_CLI } else { 'C:\Program Files\Obsidian\Obsidian.com' }
}
if (-not $VaultPath) {
  if ($qaHasTrackLib) {
    $VaultPath = Resolve-QaVaultPath -State (Read-TrackState) -Name $VaultName
  } else {
    $workspaceRoot = (Split-Path -Parent $repoRoot).Replace('\', '/').TrimEnd('/')
    $VaultPath = if ($env:WB_QA_VAULT_ROOT) { "$($env:WB_QA_VAULT_ROOT.Replace('\','/').TrimEnd('/'))/$VaultName" } else { "$workspaceRoot/$VaultName" }
  }
}
$expected = ''
try { $VaultPath = Assert-QaVaultPath -VaultPath $VaultPath; $expected = $VaultPath }
catch { $issues.Add($_.Exception.Message) }

function Invoke-QaCli {
  param([string[]]$CliArgs)
  $out = & $ObsidianCli "vault=$VaultName" @CliArgs 2>&1 | Out-String
  return $out.Trim()
}

# 1. CLI 与路径保护（测试库不得位于仓库检出内）
if (-not (Test-Path -LiteralPath $ObsidianCli)) {
  $issues.Add("Obsidian CLI 不存在：$ObsidianCli")
} else {
  $oks.Add("CLI: $ObsidianCli")
}
if ($expected -eq $repoRoot -or $expected.StartsWith($repoRoot + '/')) {
  $issues.Add("拒绝体检：测试库路径位于仓库检出内（$repoRoot）")
}

$resolved = ''
if ($issues.Count -eq 0) {
  if (-not (Test-Path -LiteralPath $VaultPath)) {
    $issues.Add("测试库目录不存在：$VaultPath")
  } else {
    # CLI 刚连上 Obsidian 时命令表可能尚未就绪（返回 Command "vault" not found）：期限内重探；一旦返回路径即停，路径不一致直接报错。
    $readySeconds = 15
    $deadline = (Get-Date).AddSeconds($readySeconds)
    $attempts = 0
    do {
      if ($attempts -gt 0) { Start-Sleep -Seconds 1 }
      $attempts++
      $resolved = (Invoke-QaCli @('vault', 'info=path')).Replace('\', '/').TrimEnd('/')
    } while ($resolved -notmatch '^([A-Za-z]:)?/' -and (Get-Date) -lt $deadline)
    if ($resolved -ne $expected) {
      $tries = if ($attempts -gt 1) { "；${readySeconds} 秒内探测 $attempts 次" } else { '' }
      $issues.Add("CLI 解析的库路径与预期不一致（预期 $expected，实际 '$resolved'$tries）")
    } elseif ($attempts -gt 1) {
      $oks.Add("测试库路径一致：$resolved（CLI 第 $attempts 次探测才就绪）")
    } else {
      $oks.Add("测试库路径一致：$resolved")
    }
  }
}

# 2. 租约：另一个驱动者正在占用测试库时，本次旅程结果不可信（Run-QaScript.ps1 写这个文件）
$leasePath = Join-Path ([System.IO.Path]::GetFullPath($VaultPath)) '.qa-lease.json'
if ($ParentLease) { Assert-QaParentLease $ParentLease $VaultPath; $oks.Add('批次持有测试库租约') }
elseif (-not (Test-Path -LiteralPath $leasePath)) {
  $oks.Add('测试库无租约占用')
} else {
  try {
    $lease = Get-Content -Raw -LiteralPath $leasePath | ConvertFrom-Json
    $leaseAge = if ($lease.at) { ([DateTimeOffset]::UtcNow - [DateTimeOffset]$lease.at).TotalMinutes } else { [double]::MaxValue }
    $leaseAgeText = ([double]$leaseAge).ToString('0.0')
    if ($leaseAge -lt 30) {
      $issues.Add("测试库被另一个驱动者占用（${leaseAgeText} 分钟前）：$($lease | ConvertTo-Json -Compress)。等它结束再驱动，否则两边的布局与证据会互相污染。")
    } else {
      $warns.Add("测试库里有过期租约（${leaseAgeText} 分钟前）：$($lease | ConvertTo-Json -Compress)。确认对方已结束后可删除该文件。")
    }
  } catch {
    $warns.Add("测试库租约文件无法解析（可删除后重试）：$leasePath")
  }
}

# 3. 窗口 eval 通道 + 插件状态（带超时，避免窗口未就绪时挂起）
$status = $null
if ($issues.Count -eq 0) {
  $evalCode = "code=(()=>{const p=app.plugins.plugins['daily-workbench'];const dn=app.internalPlugins.getPluginById('daily-notes');const o=dn?.instance?.options||{};const folder=o.folder||'';const w=require('@electron/remote').getCurrentWindow();const leaf=app.workspace.getLeavesOfType('daily-workbench')[0];const contentWidth=leaf?.view?.contentEl?.getBoundingClientRect().width||app.workspace.rootSplit?.containerEl?.getBoundingClientRect().width||0;return JSON.stringify({tasksQuery:typeof app.plugins.plugins['obsidian-tasks-plugin']?.apiV1?.queryTasks==='function',contentWidth,vault:app.vault.getName(),plugin:!!p,version:p?.manifest?.version||'',workbench:!!p?.workbench,dailyEnabled:!!dn?.enabled&&!!folder,folder,format:o.format||'',folderAllowed:p?.data?.allowed?.(folder)??false,windowOnTop:w.isAlwaysOnTop(),windowMinimized:w.isMinimized(),layoutMode:p?.settings?.layout?.mode||'',phone:document.body.classList.contains('is-phone'),contentHeight:leaf?.view?.contentEl?.getBoundingClientRect().height||0})})()"
  $job = Start-Job -ScriptBlock { param($cli, $vault, $code) & $cli "vault=$vault" eval $code | Out-String } -ArgumentList $ObsidianCli, $VaultName, $evalCode
  $finished = Wait-Job $job -Timeout $EvalTimeoutSeconds
  if ($finished) { $evalOut = (Receive-Job $job | Out-String).Trim() } else { Stop-Job $job; $evalOut = '' }
  Remove-Job $job -Force
  if (-not $evalOut) {
    $issues.Add("测试库窗口 eval 无响应（${EvalTimeoutSeconds}s 超时）。确认 Obsidian 在运行且测试库窗口已打开；开窗命令见 references/operations.md 的环境准备。")
  } elseif ($evalOut -match 'not found') {
    $issues.Add("eval 通道不可用（测试库窗口未就绪）：$evalOut。按 references/operations.md 的环境准备开窗后重试。")
  } else {
    $json = ($evalOut -replace '^=>\s*', '').Trim()
    try { $status = $json | ConvertFrom-Json } catch { $issues.Add("eval 输出无法解析：$evalOut") }
    if ($status) {
      if ($status.vault -ne $VaultName) { $issues.Add("eval 落在错误的库：$($status.vault)") }
      if (-not $status.plugin) {
        $issues.Add('插件未启用：运行 Deploy-Plugin.ps1（会启用并保存）')
      } elseif (-not $status.workbench) {
        $issues.Add("已装载的构建缺少工作台服务：重新 npm run build 并部署")
      } else {
        $oks.Add("插件已装载：daily-workbench $($status.version)（workbench 服务可用）")
        $manifestPath = Join-Path $pluginRoot 'manifest.json'
        if (Test-Path -LiteralPath $manifestPath) {
          $manifestVersion = (Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json).version
          if ($status.version -ne $manifestVersion) {
            $warns.Add("部署版本 $($status.version) 与仓库 manifest.json $manifestVersion 不一致：重新构建并部署")
          } else {
            $oks.Add("版本与仓库 manifest.json 一致：$manifestVersion")
          }
        }
      }
      if ($RequireTasks) {
        if ($status.tasksQuery) { $oks.Add('Tasks 查询 API 可用（apiV1.queryTasks）') }
        else { $issues.Add('计划需要 Tasks 的 apiV1.queryTasks，请在合成库安装并启用支持该接口的 Tasks 插件') }
      }
      if (-not $status.dailyEnabled) { $issues.Add('核心日记未配置（目录为空）：在测试库启用核心日记并填写目录') }
      elseif (-not $status.folderAllowed) { $warns.Add("日记目录 $($status.folder) 不在插件允许路径内（多数旅程脚本会自行设置）") }
      else { $oks.Add("核心日记：$($status.folder)（$($status.format)），且在允许范围") }
      # 后台驱动（用户约定）：测试库窗口不得置顶；最小化/后台是预期状态
      if ($status.windowOnTop) {
        $warns.Add('测试库窗口报告为「总在最前」（Electron 侧标志）：若确实如此，窗口一显示就会压住用户的工作；渲染进程的 setAlwaysOnTop 在这版 Obsidian 会抛「reading push」清不掉，请人工在窗口菜单 / 任务栏确认并手动取消。也可能只是 Electron 的陈旧标志——以 WS_EX_TOPMOST 为准（PowerShell: GetWindowLongPtr(h,-20) -band 0x8）')
      } else {
        $oks.Add("测试库窗口未置顶（后台驱动约定；当前$($(if ($status.windowMinimized) { '已最小化' } else { '可见但不必在前台' }))）")
      }
      # 布局基线：工作台默认双栏。单栏选择会持久化，所以平时只 WARN。
      # 批量跑旅程前用 -RequireBaseline 升成 FAIL —— 布局漂移会让依赖默认布局的断言报出与改动无关的失败。
      if ($Mobile) {
        # 移动仿真下不可能满足桌面双栏宽度；改为核对宿主确实处于手机布局。
        if ($status.phone -and $status.contentWidth -le 430) {
          $oks.Add(('移动仿真已开启：手机布局，内容区宽度 {0}' -f [Math]::Round($status.contentWidth)))
        } else {
          $issues.Add(('移动仿真未就绪：is-phone={0}，内容区宽度 {1}。用 Run-MigrationBatch.ps1 -EmulateMobile 先开启仿真再体检。' -f $status.phone, [Math]::Round($status.contentWidth)))
        }
      } elseif ($status.layoutMode -ceq 'dual') {
        $oks.Add('布局为默认双栏（记录 + 任务）')
        # 与 src/home-view.tsx 的窄窗断点一致；尚未打开工作台时使用中央工作区宽度。
        $dualWidth = 920
        if ($status.contentWidth -gt $dualWidth) {
          $oks.Add(('工作台内容区超过 {0}px，可同时显示记录与任务' -f $dualWidth))
        } else {
          $width = [Math]::Round($status.contentWidth)
          $widthMessage = '工作台内容区宽度为 {0}px，双栏基线需要超过 {1}px。按 references/operations.md 调整测试库窗口后再体检。' -f $width, $dualWidth
          if ($RequireBaseline) { $issues.Add($widthMessage) } else { $warns.Add($widthMessage) }
        }
      } else {
        $layoutMessage = "布局偏离默认双栏（mode='$($status.layoutMode)'）。在合成测试库打开工作台并选择顶栏「双栏」，然后重新运行 doctor。"
        if ($RequireBaseline) { $issues.Add($layoutMessage) } else { $warns.Add($layoutMessage) }
      }
    }
  }
}

# 3. 构建一致性与运行器使用同一三件套校验。
if ($issues.Count -eq 0) {
  $match = Test-QaArtifactMatch -BuildDirectory $pluginRoot -VaultPath $VaultPath
  if ($match.Ok) { $oks.Add('部署的三件套与仓库构建逐字节一致（main.js, styles.css, manifest.json）') }
  else { $issues.Add($match.Message + '：先 build 并部署，再驱动') }
}
# 4. 错误缓冲
if ($issues.Count -eq 0) {
  $errors = Invoke-QaCli @('dev:errors')
  if ($errors -match 'No errors captured') {
    $oks.Add('dev:errors：无遗留错误')
  } else {
    $warns.Add("dev:errors 有遗留内容（可能是旧运行残留）：$errors")
  }
}

# 输出
foreach ($line in $oks) { Write-Output "[OK]   $line" }
foreach ($line in $warns) { Write-Output "[WARN] $line" }
foreach ($line in $issues) { Write-Output "[FAIL] $line" }
if ($issues.Count -eq 0) {
  Write-Output "DOCTOR: OK — $VaultName 可驱动$([Environment]::NewLine)"
  exit 0
}
Write-Output "DOCTOR: FAIL — $($issues.Count) 个问题，处理后再驱动$([Environment]::NewLine)"
exit 1

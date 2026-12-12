param(
  [Parameter(Mandatory=$true)][string]$VaultPath,
  [string]$VaultName = 'codex-home-qa'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'session-lib.ps1')
$qaVault = Assert-QaVaultPath -VaultPath $VaultPath
[System.IO.Directory]::CreateDirectory($qaVault) | Out-Null
$qaLease = Enter-QaLease -VaultPath $qaVault -OwnerLabel 'Create-Fixtures.ps1'
try {
$qaFixtures = @{
  'Home.md' = "# Synthetic original Home`n`n[[Notes/Growth#当前周期]]`n[[Work/Project]]`nOriginal Home marker: preserve this content.`n"
  'Notes/Growth.md' = "---`ncreated: 2026-10-13`ntags: []`n---`n# Growth`n## 当前周期`n尚未启动`n## 正在推进`n暂无实践`n## 待复盘`n待抽查`n## 最近变化`n保持原文状态。`n"
  'Notes/Course.md' = "---`ncreated: 2026-10-13`ntags: []`naliases: [SyntheticCourseAlias]`ncourse: qa-course`n---`n# Course`n[[Notes/Learning#下一步与复习]]`n"
  'Notes/Learning.md' = "---`ncreated: 2026-10-13`ntags: []`ncourse: qa-course`n---`n# Learning`n讲义已发布；独立作答证据：未验证。`n暂缓；待抽查。`n## 下一步与复习`n[[Notes/Lecture]]`n"
  'Notes/Lecture.md' = "# Lecture`nCurrent lecture marker.`n"
  'Notes/ReadLater.md' = "# Read later`n- [ ] [[Clippings/Video]]`n- [ ] [[Clippings/Article]]`n"
  'Notes/qa-excluded.md' = "# SYNTHETIC_EXCLUDED_MARKER`nPlaceholder only; never read by Home.`n"
  'Work/Project.md' = "# Synthetic project`n## 方案`nExplicit workset entry.`n"
  'Work/BlogHome.md' = "# Synthetic BlogHome`n[[Work/Draft]]`n"
  'Work/Draft.md' = "# Draft`nEditorial decision remains in original note.`n"
  'Clippings/Article.md' = "---`ncreated: 2026-10-12`ntags: []`ntype: article`nsource: https://example.invalid/article`n---`n# Article`nArticle marker.`n"
  'Clippings/Video.md' = "---`ncreated: 2026-10-13`ntags: []`ntype: video`nsource: https://example.invalid/video?id=qa`n---`n# Video`nVideo main marker.`n"
  'Clippings/Video-subtitles.md' = "---`ncreated: 2026-10-13`ntags: []`ntype: subtitle`nsource: https://example.invalid/video?id=qa`n---`n# Video subtitles`nSubtitle marker.`n"
  'Clippings/Other-video.md' = "---`ncreated: 2026-10-13`ntags: []`ntype: video`nsource: https://example.invalid/video?id=different`n---`n# Other video`nDifferent query must remain separate.`n"
  'Inbox/Existing.md' = "---`ncreated: 2026-10-13`ntags: []`n---`n# Existing inbox`nPreserve marker.`n"
  'Templates/Daily.md' = "---`ncreated: '{{date:YYYY-MM-DD}}'`ntags: [daily]`n---`n# {{date:YYYY-MM-DD}}`n## 待跟进`n## 记录`nTemplate marker.`n"
  'Templates/Workbench.md' = "---`ncreated: '{{date:YYYY-MM-DD}}'`ntags: [daily]`n---`n## 工作台`n### 工作`n### 阅读`n### 学习`n## 记录`n"
  'Daily/Workbench/2026-10-12.md' = "## 工作台`n### 工作`n- [ ] 合成任务 <!-- wb:id=qa-bootstrap-work -->`n## 记录`n- 09:00 合成记录。`n"
  'Daily/2026-10-13.md' = "---`ncreated: 2026-10-13`ntags: [daily]`n---`n# Today`nOriginal body marker [[Notes/Course]].`n##   待跟进   `n- [ ] Today without due date`n- [ ] Due today 📅 2026-10-13`n- [ ] Seventh day 📅 2026-10-20`n- [ ] Eighth day 📅 2026-10-21`n- [ ] Overdue 📅 2026-10-12`n- [ ] Recurring daily 🔁 every day 📅 2026-10-13`n- [x] Completed task ✅ 2026-10-12`n- [/] Custom task preserves source state`n  - [ ] Nested task`n## 记录`nExisting observation marker.`n``````md`n## 待跟进`n- [ ] Code example must not become action`n```````n"
  'Daily/2026-10-12.md' = "# Yesterday`n## 待跟进`n- [ ] Historical without due date`n## 记录`nHistorical observation marker.`n"
}
foreach ($qaRelativePath in $qaFixtures.Keys) {
  $qaTarget = Join-Path $qaVault $qaRelativePath
  $qaParent = Split-Path $qaTarget -Parent
  [System.IO.Directory]::CreateDirectory($qaParent) | Out-Null
  [System.IO.File]::WriteAllText($qaTarget, $qaFixtures[$qaRelativePath], [System.Text.UTF8Encoding]::new($false))
}
[System.IO.Directory]::CreateDirectory((Join-Path $qaVault '.obsidian')) | Out-Null
[System.IO.File]::WriteAllText((Join-Path $qaVault '.obsidian/daily-notes.json'), '{"folder":"Daily/Workbench","format":"YYYY-MM-DD","template":"Templates/Workbench"}')
[System.IO.File]::WriteAllText((Join-Path $qaVault '.obsidian/core-plugins.json'), '["file-explorer","daily-notes","templates","command-palette"]')
[System.IO.File]::WriteAllText((Join-Path $qaVault '.obsidian/community-plugins.json'), '["obsidian-tasks-plugin"]')
[System.IO.File]::WriteAllText((Join-Path $qaVault '.obsidian/app.json'), '{"communityPluginEnabled":true}')
$qaSettingsDir = Join-Path $qaVault '.obsidian/plugins/daily-workbench'
[System.IO.Directory]::CreateDirectory($qaSettingsDir) | Out-Null
$qaSettingsPath = Join-Path $qaSettingsDir 'data.json'
if (-not (Test-Path -LiteralPath $qaSettingsPath)) {
  [System.IO.File]::WriteAllText($qaSettingsPath, '{"policy":{"excludePaths":["Notes/qa-excluded.md"]}}')
}
$qaHomeHash = (Get-FileHash -LiteralPath (Join-Path $qaVault 'Home.md') -Algorithm SHA256).Hash
[System.IO.File]::WriteAllText((Join-Path (Split-Path $qaVault -Parent) 'home-baseline.sha256'), $qaHomeHash)
Write-Output 'Synthetic fixtures created; restricted directories were not accessed.'
} finally { Exit-QaLease -Lease $qaLease }

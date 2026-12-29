# 迁移批次验收

## 固定一次产品，复用一套脚本

从已登记、有独立合成库的候选工作树执行。测试库保持后台、可见，启用 Tasks，安装 Minimal 主题。用 `qa/Show-Tracks.ps1` 确认没有其他驱动者。选定已验证的旧产品提交，优先使用保留的干净轨道。缺少时用 `qa/New-Track.ps1 -Slug <基线轨道> -Base <提交> -QaVault none -Deps install` 建立。不要复制脚本、修改旧分支或给同一测试库重复分配轨道。

`Run-MigrationBatch.ps1` 取调用脚本所在轨道的合成库、旅程和验收技能。`-Track` 只指定被测产品。检查和构建在产品工作树执行。两边的 Git 提交和产品指纹都写入批次记录。两次运行必须由同一干净候选提交驱动，依次运行，使用新标签。已验证的固定构建可用 `-SkipCheck -SkipBuild`，仍核对源码和三件套指纹。运行器不安装、复制、删除主题，不改用户库。

```powershell
$batch = './qa/migration/Run-MigrationBatch.ps1'
$label = Get-Date -Format yyyyMMdd-HHmmss
$tracks = @('preact-stage1', 'preact-stage2') # 按实际轨道调整
foreach ($track in $tracks) {
  & $batch -Track $track -Label "$label-desktop" -Scripts test-task-batch-add.js,test-task-batch-add-interactions.js,capture-task-batch-add.js
  & $batch -Track $track -Label "$label-mobile" -EmulateMobile -Scripts capture-task-batch-add-mobile.js -SkipCheck -SkipBuild
}
. ./qa/track-lib.ps1
$root = Join-Path (Get-EvidenceRootDefault) 'migration'
foreach ($mode in 'desktop','mobile') {
  $dir = "$label-$mode"
  node qa/migration/Compare-Captures.mjs "$root/$($tracks[0])/$dir/subset" "$root/$($tracks[1])/$dir/subset" "$root/$dir-diff"
  if ($LASTEXITCODE) { throw "请检查 $dir 的 compare.json" }
}
```

## 判定与收尾

- 先验两边的 `batch.json` 和 `suite.json`。失败、跳过、未收尾均不得放行。对照逐项结果和访问证据。`Show-Result.mjs` 仅打印已有结果，不替代实际验收。
- 采集共用 `qa/batch-add-capture.js`。桌面 `visual` 与手机脚本分开执行。移动壳以实际 390×844 CSS 像素为准。仅核查真实输入法、系统返回键和 Android WebView 特有行为时，才在目标工作树单独执行 `qa/Run-AndroidSuite.ps1`，查看它打印的独立运行目录。
- 逐项检查状态集合、DOM 层级、文字、度量和 RGBA 像素。每个状态记录实际视口，新旧必须一致；显示缩放为分数时，模拟视口可能有 1px 取整误差，断点判定以记录的实际宽度为准。局部采集在隐藏工作台页面的纯色背景上进行，整窗 `-full` 截图只供人工复核，不参与像素判定。截图保留原图，差异图左旧右新，青色标出变化。差异先用相同构建重复采集定位，不以容差、重拍覆盖、忽略缺图或背景变化放行。
- 迭代阶段只选受影响脚本。最终在固定候选上跑 `-Profile full`、`-Profile visual` 和本批移动壳采集，演练保留数据回退，按十项记录结果。旧版缺陷单独登记，未经决策不扩大迁移范围。

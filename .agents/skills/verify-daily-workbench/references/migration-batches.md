# 迁移批次验收：旧版基线 → 候选 → 对比

适用：替换界面渲染方而不改产品行为的改动（Preact 分阶段迁移等）。原则是先用同一套脚本在旧版上留下证据，再用同一套脚本验证候选；差异必须能解释，不能用放宽断言、覆盖截图或跳过用例消差异。工具与参数见 [qa/README.md](../../../../qa/README.md#迁移批次验收)。

## 一批的顺序

1. **建旧版轨道。** 在候选工作树根目录运行 `qa/migration/New-BaselineTrack.ps1 -Commit <旧版提交>`。它把当前 `qa/` 镜像到旧版代码上并提交——若提交钩子里的 `npm run check` 失败，说明新脚本引用了旧版没有的选择器或成员，先修脚本再继续。
2. **先写验收脚本，再在旧版跑通。** 新旅程与新采集的期望值从旧版行为读出来：运行旧版、读 DOM 与正本、把观察写成断言。采集脚本要记录 DOM 树、几何与样式读数（`geometry.json`）和截图，目标名等会进画面的字串用固定值。
3. **旧版留证。** `qa/migration/Run-MigrationBatch.ps1 -Track <轨道>-old -Label baseline -Scripts <脚本列表>`。证据在 `<证据根>/migration/<轨道>-old/baseline/`。
4. **实现候选。** 迭代期只跑目标脚本：`-Track <轨道> -Label r1 -Scripts …`。每次改候选后用新标签重跑，不拼接不同提交的通过结果。
5. **对比。** `node qa/migration/Compare-Captures.mjs <旧>/subset <新>/subset <输出>` 看 DOM 树、几何读数与像素；`node qa/migration/Show-Result.mjs <旧>/subset/*.result.txt <新>/subset/*.result.txt` 核对断言标签与 `access` 计数是否一致。
6. **全量。** 候选跑 `-Profile full`、`-Profile visual`（需要主题时给 `-ThemeSource`）、`-Android full`。三者都要求干净提交。手机布局的迭代与核对用 `-EmulateMobile` 跑移动采集，不要拿 Android 模拟器当迭代工具：一次 4–5 分钟，且 ANR、WebView 断连各占两三成；模拟器只在最终放行跑一次，负责真实软键盘、返回键与 APK 渲染。
7. **回退演练与记录。** 用候选在合成库创建数据后换回旧版构建，验证能重开、继续编辑、撤销与重载；在仓外写验收记录，十个维度各一行。

## 像素对比怎么读

- 先看 `compare.json` 的 `geometry`：`treeDiff` 为 0 说明 DOM 结构一致；`metricDiff` 看是否只剩文本宽度一类噪声。
- 再看 `png`：`different` 的每张都有 `*.diff.png`（左旧右新，差异处标黄）。差异落在弹窗区域外的背景边缘，说明是测试库状态或宿主 hover，不是本批改动；落在控件内就要定位。
- 已知的背景噪声源：物理鼠标停在任务列触发的 hover 卡片（采集脚本开头已把鼠标停到窗口角落）、其他旅程重新触发的首日引导卡、随机的目标标题。消不掉的噪声在记录里写明区域与原因。
- 稳定画面以零非预期差异为准。光标闪烁先隐藏（`caret-color: transparent`），动态过程另看录像。

## 写旅程的坑（都踩过）

- **期望值不要从实现反推。** 文案、顺序、数量以旧版为准；单测期望也要对着旧版源码字符串写。
- **断言在微任务后读。** 派发事件后 `await settle()`（几轮 `Promise.resolve()`）再读 DOM，不要同步读；旧版在监听内同步更新，Preact 在微任务 checkpoint 更新，两者都在同一任务内、绘制前完成。
- **`evaluate` / `d.wait` 的回调在页面里执行**，看不到 Node 侧变量；选择器等常量要么内联，要么通过参数传入。
- **先 `node --check`**：非 async 箭头里写 `await` 会直接语法失败。
- **源码不留解释性注释**（JS/TS/PS1 都查），说明写到文档；`#requires` 以外的 `#` 在 PS1 里也算。
- **选择器登记**：脚本里出现的 `wb-*` 名字要在 `contract.json` 的 `selectors` 或 `styleOnlySelectors` 里，`view.<成员>` 要在 `members` 里；新脚本登记到 `journeys.json` 并给 `minimumAssertions`。
- **可信按键**：Esc、Ctrl+Enter 用 `webContents.sendInputEvent`，合成 `KeyboardEvent` 会绕过宿主 keymap；Obsidian 模态框的 scope 会把 Escape 路由到 `close()`，再叠加插件自己的监听就会处理两次（见缺陷清单 DW-003）。
- **初始焦点**：Obsidian 1.16 起模态框 `open()` 在 `onOpen()` 之后聚焦第一个可聚焦控件，插件在 `onOpen()` 里的 `focus()` 会被覆盖（DW-007）；断言按实际行为写。
- **失败注入**：直接替换服务方法（如 `p.workbench.addTrees`），`finally` 恢复；断言失败只调用一次写入。
- **收尾**：`finally` 里关掉弹窗（有确认条先点放弃）、恢复设置、`cleanup()` 还原正本；运行器会再跑 `reset-state` 与 `close-tabs`。

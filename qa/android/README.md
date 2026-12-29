# Android 模拟器验收

在 Windows 上用真实的 Obsidian Android APK 运行工作树的插件构建。每次都创建新的无窗口 AVD 和本地合成库 `WBAndroidQA`，不使用桌面库、已有模拟器或 USB 手机。端口已占用、设备身份或库路径不符时停止。仅在合成设备内授予 Obsidian 存储权限、确认测试库和启用当前插件。不登录，不配置同步。

## 准备

- 需要 PowerShell 7.3+、Node.js 24+、JDK 17、已启用硬件加速的 Android Emulator。将 Android SDK 的 `platform-tools`、`emulator` 和 `cmdline-tools/latest/bin` 加入 PATH。可用 `emulator -accel-check` 检查加速。
- 通过 Android Studio 或 `sdkmanager "platform-tools" "emulator" "system-images;android-36;google_apis;x86_64"` 安装依赖。使用英文系统的 Pixel 6 配置，720 × 1600，280 dpi。
- 首次执行下载官方 Obsidian 1.15.1 APK，缓存到 `$env:LOCALAPPDATA/daily-workbench/android`。也可预先把同名官方 APK 放入这个目录。每次都校验 SHA-256。升级时同时更新 [emulator.ps1](emulator.ps1) 的版本和官方发布摘要，并复核新版本的引导页及文件选择器。
- 在仓库根目录安装依赖，固定提交后运行。Android 设备由运行器分配，不需要分配桌面测试库。

```powershell
npm run build
./qa/Run-AndroidSuite.ps1 -Profile full
```

| Profile | 覆盖 |
| --- | --- |
| smoke（默认） | 启动插件、打开工作台、检查顶部导航和记录框 |
| share | 创建带本地图片的文章，选中文本，确认正文上方不额外占位，通过 Android 点按文件菜单分享整篇，验证 PNG 特征色、尺寸、落盘内容及原文 |
| navigation | 检查宿主导航与工作台的点击区域，触摸打开和关闭功能菜单，核对输入、草稿、提交、搜索与筛选 |
| batchadd | 触摸打开批量添加弹窗：不抢占焦点、弹窗位于视口内、键盘弹出时收在键盘上方、收起键盘后仍打开，输入三层大纲、提交写入日记并撤销 |
| full | 依次执行 smoke、navigation、share、batchadd，共用一次启动 |

默认端口为 5680。可用 `-Port` 指定 5554 到 5682 的空闲偶数端口。冷启动需要数分钟，`-BootTimeoutSec` 默认 360 秒。未提交的调试用 `-Diagnostic`，改代码后仍须重新构建。

## 结果与隔离

每次在 `-EvidenceRoot` 下创建独立目录，默认沿用桌面验收的库外证据根目录。查看 `suite.json` 的构建摘要、设备、步骤、断言和状态，截图与分享导出的 PNG 存在同一目录。错误返回非零退出码，优先看失败阶段、`failure.png`、`logcat.txt` 和模拟器日志。首次引导阶段的 WebView 异常独立记入 `onboardingErrors`。插件部署后的未捕获异常会使验收失败。仅干净提交的完整 Android 套件通过并清理成功才会标记 `releaseReady=true`，只表示这组 Android 检查通过。不会自动触发发布。

Android QA 单独持租约。运行器移除本次 ADB 转发，关闭并删除自己创建的 AVD，保留证据和已校验的 APK。异常中断时先确认驱动进程已退出、设备名与本次证据对应。不要清空其他设备、重启全局 ADB 或删除共享的 SDK。

## 扩展用例

在 [journeys.mjs](journeys.mjs) 增加异步函数并加入 `journeys`，在入口的 `ValidateSet` 添加同名选项。每个用例可独立启动，自己准备数据和打开目标页，不依赖上一项。用 `d.evaluate` 读取 WebView 状态或创建夹具，`d.wait` 等待可观察结果，`d.tap` 定位 WebView 控件并换算成屏幕像素，通过 ADB 向 Android 发送系统点按，`d.nativeTap` 处理 Android 系统控件。用 `check` 断言用户可见行为，`d.screenshot` 保存证据。用例失败时立即终止，缺少断言也会失败。

APK 首次引导和插件部署在 [setup.mjs](setup.mjs)，ADB 与 UI Automator 在 [device.mjs](device.mjs)，WebView 调试协议在 [cdp.mjs](cdp.mjs)。这些能力仅由宿主机测试脚本使用，不打包进插件。

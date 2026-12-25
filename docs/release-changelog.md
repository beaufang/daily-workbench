# 发版与更新日志规范

`CHANGELOG.md` 是面向 Daily Workbench 最终用户的产品更新说明，也是 GitHub Release 正文的**唯一真源**。每次发版时，`.github/workflows/release.yml` 会自动提取对应版本号的中文正文并发布到 GitHub Release（自动在底部追加代码对比链接），不再使用 GitHub 自动生成的空泛 PR 摘要。

## 核心写作原则

1. **以用户视角写，不抄研发提交**：读者是日常使用工作台的 Obsidian 用户，不是看代码 diff 的开发者。每条内容应说明「**什么功能 / 界面变了**」「**现在能做什么或解决了什么问题**」，必要时附一句简短入口。
2. **先给导语，再分清主次**：每个版本必须在分类标题前写一段 1–2 句的**版本导语**，让用户在 Obsidian 更新弹窗里 3 秒抓住本版最核心的价值。
3. **只写用户可感知的变化**：单测补齐、内部模块重构、脚本调整、注释或 lint 清理等纯工程改动**不要写入**更新日志。若某版本确为纯维护性发版，也应在导语与 `### 改进` / `### 修复` 中用人话说明对用户的实际收益（如“提升稳定性与新版本 Obsidian 兼容性，界面与功能无变化”）。
4. **使用简体中文，术语与界面一致**：按钮、页签、命令、设置项名称与插件中文界面保持一致，避免夹杂内部架构缩写（如 `SSOT`、`phase 2`）或源码文件名。

## 标准格式模板

```markdown
## [0.68.0] - 2026-12-20

一到两句话概括本版本最核心的变化与价值，面向用户直接阅读。

### 重点更新
- **核心能力短标题**：说明新能力能帮用户解决什么问题，以及从哪里进入使用。

### 新增
- **功能短标题**：说明具体新增的能力与交互方式。

### 改进
- **体验优化短标题**：说明原有流程或界面变得更好用了哪里。

### 修复
- **问题场景短标题**：说明修复了什么用户可感知的异常。

### 变更与迁移
- **配置或兼容性变化**：仅在涉及破坏性变更、设置迁移或最低 Obsidian 版本抬升时使用，写清用户需要做什么。
```

### 允许使用的分类标题

每个版本节下仅允许使用以下 5 个三级标题（按需选用，至少保留 1 个非空分类，不要自造其他分类名）：

- `### 重点更新`（可选，大功能或核心里程碑）
- `### 新增`
- `### 改进`
- `### 修复`
- `### 变更与迁移`（仅在有迁移步骤或兼容性变化时使用）

## 正反例对照

| 维度 | 不合格写法（禁止） | 合格写法（推荐） |
| --- | --- | --- |
| 直接抄 commit | `- feat(goals): phase 2 quick check-in strip & metrics` | `- **常用目标快捷打卡条**：可将最多 3 个进行中目标置顶到日常任务栏顶部，一眼看清近 7 天打卡并随时一键打卡。` |
| 暴露内部实现 | `- 移除 execCommand 改用 textContent 与 formatUndo 栈` | `- **更稳健的文本输入与快捷撤销**：优化记录插入与任务格式快捷键的撤销行为，提升多窗口下的编辑稳定性。` |
| 只有链接/占位 | `**Full Changelog**: https://github.com/.../compare/...` 或 `TBD` | 写明版本导语与具体分类条目；代码对比链接由发布流水线自动追加，无需手写。 |
| 缺少价值与入口 | `- 优化了长期目标复盘` | `- **基于证据的阶段复盘**：在目标详情或「本周复盘」点「写复盘」，可自动汇总区间内完成任务与日记进展，保存至目标笔记或另存为独立笔记。` |

## 自动化约束与发版步骤

校验脚本 `scripts/changelog.mjs` 已接入统一门禁：

- **本地检查**：`npm run check`（以及 `.githooks/commit-msg` 在改动代码、`manifest.json`、`versions.json` 或 `CHANGELOG.md` 时）会自动校验版本号一致性与 `CHANGELOG.md` 格式、导语、分类、简体中文可读性，拦截占位词、空分类与原始 `feat:`/`fix:` 提交前缀。
- **独立预检**：可随时运行 `npm run check:changelog` 单独检查。
- **正式版约束**。Obsidian 根据默认分支根目录的 `manifest.json` 确定版本。该版本必须已有同名、无 `v` 前缀、非草稿、非预发布的 Release。先发布，后更新 `main`。详见 [Obsidian 安装说明](https://github.com/obsidianmd/obsidian-releases#readme) 和 [BRAT 开发指南](https://github.com/TfTHacker/obsidian42-brat/blob/main/BRAT-DEVELOPER-GUIDE.md)。
- **推送检查**。每个克隆配置 `git config core.hooksPath .githooks` 并登录 `gh`。推送新数字标签前检查同名 Release 冲突。推送到 `main` 且清单有变化时检查目标提交的正式版和附件。向 `main` 合并清单变更的 PR 与 `main` 推送也运行 `stable-manifest`。检查失败时先修复发布状态。

### 标准发版清单

1. 从最新 `main` 准备候选提交。体验版在 `beta` 分支开发，先同步正式分支。使用新的纯数字 `X.Y.Z`，同步更新 `manifest.json`、`package.json`、`package-lock.json` 与 `versions.json` 的版本号（如有新增高版本 API，同步核对 `minAppVersion`）。
2. 将研发期记在 `## [Unreleased]` 下的用户可见变化整理到新的 `## [X.Y.Z] - YYYY-MM-DD` 节（置于已发布版本最顶部），按本规范润色导语与条目。
3. 本地运行 `npm run build` 与 `npm run check`，确认全部通过（含更新日志与元数据校验）。
4. 提交后按下表选择入口。工作流执行检查与可复现构建，新建 Release 时自动附上更新日志及三个附件。不要预建同名 Release 或草稿。

| 目的 | 操作 |
| --- | --- |
| 发布 BRAT 体验版 | 推送候选提交到 `beta`，运行 `gh workflow run release.yml --ref beta -f prerelease=true`。工作流创建标签和预发布版。不要手动推数字标签。 |
| 原样转正 | 验收通过后保持 `beta` 在该标签提交，运行 `gh workflow run release.yml --ref beta -f prerelease=false`。工作流比对提交及三个附件的 SHA-256，只修改发布标记。任何修改都要递增版本重发体验版。 |
| 跳过体验期直接发正式版 | 从已验收的候选提交执行 `git tag X.Y.Z`、`git push origin refs/tags/X.Y.Z`。只推新标签，等待工作流完成。 |

5. 等工作流成功后，运行 `gh release view X.Y.Z --json tagName,isDraft,isPrerelease,assets`，核对版本、`isDraft=false` 和附件。用 `gh release view --json tagName` 核实 Latest。体验版应为 `isPrerelease=true` 且 Latest 仍是原正式版，到此停止。正式版应为 `isPrerelease=false` 且 Latest 已更新。
6. 正式版核实通过后才将已发布的提交合入 `main`。若 `main` 已有其他变更，先核对合并结果，避免混入未验收的产品改动。核实社区后台的审核版本和 [市场清单](https://github.com/obsidianmd/obsidian-releases/blob/master/community-plugins.json) 中的 `daily-workbench` 条目。

---
name: develop-daily-workbench
description: 在独立 daily-workbench 仓库实现或修复工作台功能。处理任务、记录、日记写回、来源规则、界面和开发轨道时使用。
---

# 开发 daily-workbench

1. 在当前源码仓库读 [开发约定](../../../AGENTS.md)。改任务或记录先核对 [领域词汇](../../../GLOSSARY.md) 和相关 [ADR](../../../docs/adr/)。在会话开始时用 `git rev-parse --show-toplevel` 确认仓库根。
2. 新功能或并行改动从根目录调用 `qa/New-Track.ps1`。只跑代码检查时设 `-QaVault none`。需要实机验收时使用分配给轨道的独立合成测试库。
3. 保持日记 Markdown 的记录与任务正本、既有数据兼容和来源范围。业务屏从 `src/view/` 进入，日记任务的解析和结构写回从 `src/workbench/` 进入。修改样式源后用 `npm run build` 生成 `styles.css`。
4. 在改动所在工作树运行 `npm run check` 和 `npm run build`。改动插件行为时跟随 [工作台验收技能](../verify-daily-workbench/SKILL.md) 复核对应旅程。两项构建命令通过、实机旅程结果和证据路径分别报告。
5. 涉及版本号升级或发版时，先按 [发版与更新日志规范](../../../docs/release-changelog.md) 在 `CHANGELOG.md` 写明用户视角的中文更新导语与分类条目（禁止照抄 git commit 或留空），确保 `npm run check` 通过后再打无 `v` 前缀 Tag 推送发版。

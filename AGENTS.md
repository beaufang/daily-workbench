# 工作台开发约定

- 在仓库根目录用 Node.js（版本见 package.json）和 PowerShell 7.3+ 运行 npm ci、npm run check 和 npm run build。每个克隆执行 git config core.hooksPath .githooks。
- 插件源码沿用现有风格。解释性注释放入文档，源码注释保留编译器和工具指令。生成文件用构建脚本更新。
- 开发或调试 daily-workbench 时，先读[开发技能](.agents/skills/develop-daily-workbench/SKILL.md)。用 qa/New-Track.ps1 开独立工作树。生产源码使用各自仓库的 Git 历史。轨道和验收证据保存在仓库外。用 qa/Remove-Track.ps1 演练并收尾。link 模式共享 node_modules，避免并发测试，并先拆 junction 再删除工作树。
- 用户日常库和插件数据属于运行环境，由用户自行更新，不通过本仓库脚本或 Agent 部署日常库。验收只使用独立合成测试库与合成资料。
- 工作台的任务与记录以日记 Markdown 为正本。编辑写回、视图偏好和来源规则时，先读 [领域术语](GLOSSARY.md) 与相关 [ADR](docs/adr/)。
- 改动真实 Obsidian 行为时，按 [验收技能](.agents/skills/verify-daily-workbench/SKILL.md) 和 [QA 说明](qa/README.md) 验收。共享模块或架构改动使用完整套件。构建固定后使用独立合成测试库，部署和旅程使用同一轨道。
- TypeScript 入口是 src/main.ts。界面改动参照 PRODUCT.md、DESIGN.md 和 SURFACE.md，样式源位于 styles/。
- 升级版本号或发版前，必须按 [发版与更新日志规范](docs/release-changelog.md) 以用户视角用简体中文更新根目录 [CHANGELOG.md](CHANGELOG.md)；`npm run check`、提交钩子与发版工作流会自动校验并提取该版本正文发布到 GitHub Release。

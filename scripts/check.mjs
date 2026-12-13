import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceFiles } from './source-files.mjs';
import { commentPlan } from './comments.mjs';
import { validateChangelogFile } from './changelog.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
function run(command, args, label) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', windowsHide: true, timeout: 180000, env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))) });
  if (result.error || result.status !== 0) throw Error(`${label} 失败：${result.error?.message || `退出码 ${result.status}`}`);
}
try {
  for (const tool of ['typescript/bin/tsc', 'vitest/vitest.mjs']) {
    if (!existsSync(resolve(root, 'node_modules', tool))) throw Error('依赖未安装，请在插件目录运行 npm ci');
  }
  run(process.execPath, [resolve(root, 'node_modules/typescript/bin/tsc'), '--noEmit'], '类型检查');
  run(process.execPath, ['scripts/lint.mjs', '--summary'], '插件规范检查');
  for (const file of sourceFiles(root).filter(file => /\.[cm]?js$/.test(file))) run(process.execPath, ['--check', file], 'JavaScript 语法检查');
  const plan = commentPlan(root);
  const remaining = plan.files.filter(file => file.edits.length);
  if (remaining.length) throw Error(`存在解释性注释：${remaining.map(file => `${file.path} (${file.edits.length})`).join(', ')}`);
  const changelog = validateChangelogFile(root);
  console.log(`[check] Node ${process.version}；PowerShell 7.3+ 解析、注释与更新日志（${changelog.version}）检查通过（${plan.files.length} 文件）`);
  run(process.execPath, [resolve(root, 'node_modules/vitest/vitest.mjs'), 'run'], '测试');
} catch (error) { console.error(`[check] ${error.message}`); process.exitCode = 1; }

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const temporary: string[] = [];
const gitExecutable = spawnSync('where.exe', ['git'], {encoding:'utf8',windowsHide:true}).stdout.trim().split(/\r?\n/)[0];
const gitRoot = resolve(spawnSync(gitExecutable, ['--exec-path'], {encoding:'utf8',windowsHide:true}).stdout.trim(), '../../..');
const hook = resolve(__dirname, '../.githooks/commit-msg');
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'home-hook-')); temporary.push(root);
  const git = (args: string[], extra: NodeJS.ProcessEnv = {}) => spawnSync(gitExecutable, ['-c', 'user.name=Hook Test', '-c', 'user.email=hook@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', timeout: 20000, windowsHide: true, env: { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), ...extra } });
  const put = (path: string, text = 'baseline') => { const file = join(root, path); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
  put('.githooks/commit-msg', readFileSync(hook, 'utf8'));
  put('src/one.ts');
  put('styles/one.css');
  put('qa/one.ps1');
  put('scripts/check.mjs', `import {writeFileSync} from 'node:fs';writeFileSync('checked.txt','ran');process.exitCode=Number(process.env.HOOK_TEST_FAIL || 0);`);
  put('node_modules/typescript/bin/tsc');
  put('node_modules/vitest/vitest.mjs');
  expect(git(['init', '-q']).status).toBe(0);
  expect(git(['config', 'core.hooksPath', '.githooks']).status).toBe(0);
  expect(git(['add', '.githooks', 'src', 'styles', 'qa', 'scripts']).status).toBe(0);
  expect(git(['-c', 'core.hooksPath=', 'commit', '-qm', 'baseline']).status).toBe(0);
  return { root, git, put, marker: join(root, 'checked.txt') };
}

afterEach(() => { for (const root of temporary.splice(0)) { if (!resolve(root).startsWith(resolve(tmpdir()) + sep)) throw Error('Unsafe temporary path'); rmSync(root, { recursive: true, force: true }); } });

describe.runIf(process.platform === 'win32')('真实提交钩子', () => {
  it.each(['delete', 'styles', 'qa', 'scripts', 'changelog', 'manifest', 'eslint.config.mjs', 'stylelint.config.mjs'])('%s 变更触发统一检查入口', mode => {
    const f = fixture();
    if (mode === 'delete') rmSync(join(f.root, 'src/one.ts'));
    else if (mode === 'changelog') f.put('CHANGELOG.md', '# 更新日志\n');
    else if (mode === 'manifest') f.put('manifest.json', '{"version":"0.67.5"}\n');
    else if (mode.endsWith('.mjs')) f.put(mode);
    else f.put(`${mode}/${mode === 'styles' ? 'one.css' : mode === 'qa' ? 'one.ps1' : 'new.mjs'}`, 'changed');
    expect(f.git(['add', '-A']).status).toBe(0);
    const result = f.git(['commit', '-qm', '验证代码提交']);
    expect(result.status, result.stderr + result.stdout).toBe(0);
    expect(existsSync(f.marker)).toBe(true);
  }, 30000);
  it('统一检查失败和缺依赖会阻止代码提交', () => {
    const f = fixture(); f.put('qa/one.ps1', 'changed');
    expect(f.git(['add', 'qa']).status).toBe(0);
    expect(f.git(['commit', '-qm', '失败检查'], { HOOK_TEST_FAIL: '1' }).status).not.toBe(0);
    rmSync(join(f.root, 'node_modules/typescript/bin/tsc'));
    const missing = f.git(['commit', '-qm', '缺依赖']);
    expect(missing.status).not.toBe(0); expect(missing.stderr).toContain('依赖未安装');
  }, 30000);
  it('缺少 Node 时阻止代码提交', () => {
    const f=fixture(); f.put('qa/one.ps1','changed');
    expect(f.git(['add','qa']).status).toBe(0);
    const result=f.git(['commit','-qm','缺 Node'],{Path:[dirname(gitExecutable),join(gitRoot,'bin'),join(gitRoot,'usr/bin')].join(';'),PATH:[dirname(gitExecutable),join(gitRoot,'bin'),join(gitRoot,'usr/bin')].join(';')});
    expect(result.status).not.toBe(0); expect(result.stderr).toContain('缺少 node');
    expect(existsSync(f.marker)).toBe(false);
  },30000);
  it('根 README 单独提交只检查文档', () => {
    const f = fixture();
    f.put('scripts/lint.mjs', "import {writeFileSync} from 'node:fs';writeFileSync('lint.txt',process.argv.slice(2).join(' '));");
    f.put('README.md', 'docs'); expect(f.git(['add', 'README.md']).status).toBe(0);
    expect(f.git(['commit', '-qm', '文档']).status).toBe(0);
    expect(readFileSync(join(f.root, 'lint.txt'), 'utf8')).toBe('--readme');
    expect(existsSync(f.marker)).toBe(false);
  }, 30000);
  it('其他文档提交不运行插件检查', () => {
    const f = fixture(); f.put('docs/help.md', 'docs'); expect(f.git(['add', 'docs']).status).toBe(0);
    expect(f.git(['commit', '-qm', '文档']).status).toBe(0);
    expect(existsSync(f.marker)).toBe(false);
  }, 30000);
});

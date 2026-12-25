import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const temporary: string[] = [];
const gitExecutable = spawnSync('where.exe', ['git'], {encoding:'utf8',windowsHide:true}).stdout.trim().split(/\r?\n/)[0];
const gitRoot = resolve(spawnSync(gitExecutable, ['--exec-path'], {encoding:'utf8',windowsHide:true}).stdout.trim(), '../../..');
const hook = resolve(__dirname, '../.githooks/commit-msg');
const pushHook = resolve(__dirname, '../.githooks/pre-push');
const gitOnlyPath = [dirname(gitExecutable), join(gitRoot, 'bin'), join(gitRoot, 'usr/bin')].join(';');
const gitOnly = { Path: gitOnlyPath, PATH: gitOnlyPath };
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
    const result=f.git(['commit','-qm','缺 Node'],gitOnly);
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
    rmSync(join(f.root, 'lint.txt'));
    f.put('README.en.md', 'docs'); expect(f.git(['add', 'README.en.md']).status).toBe(0);
    expect(f.git(['commit', '-qm', '英文文档']).status).toBe(0);
    expect(readFileSync(join(f.root, 'lint.txt'), 'utf8')).toBe('--readme');
    expect(existsSync(f.marker)).toBe(false);
  }, 30000);
  it('其他文档提交不运行插件检查', () => {
    const f=fixture(); f.put('docs/help.md','docs'); expect(f.git(['add','docs']).status).toBe(0);
    expect(f.git(['commit','-qm','文档']).status).toBe(0);
    expect(existsSync(f.marker)).toBe(false);
  }, 30000);
});

function pushFixture() {
  const f = fixture();
  const remote = mkdtempSync(join(tmpdir(), 'home-remote-')); temporary.push(remote);
  expect(f.git(['init', '-q', '--bare', remote]).status).toBe(0);
  f.put('.githooks/pre-push', readFileSync(pushHook, 'utf8'));
  f.put('scripts/push-guard.mjs', "import {readFileSync,writeFileSync} from 'node:fs';writeFileSync('guard.txt',JSON.stringify([process.argv.slice(2),readFileSync(0,'utf8')]));process.exitCode=Number(process.env.HOOK_TEST_FAIL || 0);");
  expect(f.git(['add', '.githooks', 'scripts']).status).toBe(0);
  expect(f.git(['-c', 'core.hooksPath=', 'commit', '-qm', '推送钩子']).status).toBe(0);
  expect(f.git(['remote', 'add', 'origin', remote]).status).toBe(0);
  return { ...f, remote, branch: f.git(['branch', '--show-current']).stdout.trim() };
}
const remoteHas = (f: ReturnType<typeof pushFixture>, ref: string) => f.git(['--git-dir', f.remote, 'rev-parse', '--verify', '-q', ref]).status === 0;

describe.runIf(process.platform === 'win32')('真实推送钩子', () => {
  it('推送分支时预检拿到远端参数和引用清单，通过后远端收到提交', () => {
    const f = pushFixture();
    const result = f.git(['push', '-q', 'origin', f.branch]);
    expect(result.status, result.stderr + result.stdout).toBe(0);
    const [args, refs] = JSON.parse(readFileSync(join(f.root, 'guard.txt'), 'utf8'));
    expect(args).toEqual(['origin', f.remote]);
    expect(refs.trim()).toMatch(new RegExp(`^refs/heads/${f.branch} [0-9a-f]{40} refs/heads/${f.branch} 0{40}$`));
    expect(f.git(['--git-dir', f.remote, 'rev-parse', `refs/heads/${f.branch}`]).stdout.trim()).toBe(f.git(['rev-parse', 'HEAD']).stdout.trim());
  }, 30000);
  it('预检拒绝时推送被阻止，远端不产生引用', () => {
    const f = pushFixture();
    const result = f.git(['push', '-q', 'origin', f.branch], { HOOK_TEST_FAIL: '1' });
    expect(result.status).not.toBe(0);
    expect(remoteHas(f, `refs/heads/${f.branch}`)).toBe(false);
  }, 30000);
  it('缺少 Node 时拦截发版 tag 和 main 清单变更，允许推送 beta', () => {
    const f = pushFixture();
    f.put('manifest.json', '{"version":"0.75.1"}');
    expect(f.git(['add', 'manifest.json']).status).toBe(0);
    expect(f.git(['-c', 'core.hooksPath=', 'commit', '-qm', 'beta']).status).toBe(0);
    expect(f.git(['tag', '0.75.1']).status).toBe(0);
    expect(f.git(['push', '-q', 'origin', 'HEAD:refs/heads/beta'], gitOnly).status).toBe(0);
    expect(f.git(['push', '-q', 'origin', 'HEAD:refs/heads/main'], gitOnly).stderr).toContain('缺少 node');
    expect(remoteHas(f, 'refs/heads/main')).toBe(false);
    const blocked = f.git(['push', '-q', 'origin', '0.75.1'], gitOnly);
    expect(blocked.status).not.toBe(0);
    expect(blocked.stderr).toContain('缺少 node');
    expect(remoteHas(f, 'refs/tags/0.75.1')).toBe(false);
  }, 30000);
});

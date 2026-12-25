import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error
import { checkMainPush, githubRepository, releaseConflicts, releaseTags } from '../scripts/push-guard.mjs';
// @ts-expect-error
import { checkStable, releaseMode } from '../scripts/release-policy.mjs';

const zero = '0'.repeat(40);
const newTag = (tag: string, sha = 'aaaa') => `refs/tags/${tag} ${sha} refs/tags/${tag} ${zero}`;

describe('社区与 BRAT 发版隔离', () => {
  const manifest = Buffer.from('{"id":"daily-workbench","version":"0.94.0"}');
  const digest = 'sha256:' + createHash('sha256').update(manifest).digest('hex');
  const assets = ['main.js', 'styles.css', 'manifest.json'].map(name => ({ name, state: 'uploaded', size: 10, digest }));
  const release = { tag_name: '0.94.0', draft: false, prerelease: false, assets };
  const verify = (result: unknown) => checkStable(manifest, 'owner/repo', () => result);

  it('main 只接受附件完整且清单一致的同名正式版', () => {
    expect(() => verify(release)).not.toThrow();
    for (const bad of [null, { prerelease: true }, { draft: true }, { tag_name: 'v0.94.0' },
      { assets: assets.slice(1) }, { assets: assets.map(a => ({ ...a, digest: 'wrong' })) }]) {
      expect(() => verify(bad && { ...release, ...bad })).toThrow();
    }
  });

  it('手动发布和转正只认 beta，main 只能检查，正式标签必须匹配', () => {
    const manual = (ref: string, flag: string) => releaseMode('workflow_dispatch', ref, '0.94.0', flag);
    expect(manual('refs/heads/beta', 'true')).toBe('beta');
    expect(manual('refs/heads/beta', 'false')).toBe('promote');
    for (const ref of ['refs/heads/main', 'refs/heads/dev', 'refs/tags/0.94.0']) {
      for (const flag of ['true', 'false']) expect(() => manual(ref, flag)).toThrow();
    }
    expect(releaseMode('push', 'refs/heads/main', '0.94.0')).toBe('check');
    expect(releaseMode('push', 'refs/tags/0.94.0', '0.94.0')).toBe('stable');
    expect(() => releaseMode('push', 'refs/tags/0.93.0', '0.94.0')).toThrow();
  });

  it('按远端目标分支和待推提交读取清单，拦截 beta 直接推到 main', () => {
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const push = (to: string, previous: string) => checkMainPush(`refs/heads/beta ${sha} refs/heads/${to} ${previous}`,
      'https://github.com/owner/repo', (content: Buffer) => { throw Error(JSON.parse(content.toString()).id); });
    expect(() => push('main', zero)).toThrow('daily-workbench');
    expect(() => push('main', sha)).not.toThrow();
    expect(() => push('beta', zero)).not.toThrow();
  });
});

describe('发版 tag 推送预检', () => {
  it('只挑出远端尚不存在的纯 SemVer tag', () => {
    const push = [
      'refs/heads/main 1111 refs/heads/main ' + zero,
      newTag('0.75.1'),
      newTag('v0.75.1', 'bbbb'),
      newTag('0.75.1-rc.1', 'cccc'),
      `refs/tags/0.75.0 dddd refs/tags/0.75.0 eeee`,
      `(delete) ${zero} refs/tags/0.74.0 ffff`,
      '',
    ].join('\r\n');
    expect(releaseTags(push)).toEqual(['0.75.1']);
    expect(releaseTags('')).toEqual([]);
  });

  it('从常见 remote 地址解析 owner/repo，非 GitHub 远端返回空', () => {
    expect(githubRepository('git@github.com:beaufang/daily-workbench.git')).toBe('beaufang/daily-workbench');
    expect(githubRepository('ssh://git@github.com/beaufang/daily-workbench.git')).toBe('beaufang/daily-workbench');
    expect(githubRepository('https://github.com/beaufang/daily-workbench')).toBe('beaufang/daily-workbench');
    expect(githubRepository('https://user:token@github.com/beaufang/daily-workbench.git/')).toBe('beaufang/daily-workbench');
    expect(githubRepository('git@gitee.com:beaufang/HomeRepo.git')).toBe('');
    expect(githubRepository(undefined)).toBe('');
  });

  it('GitHub 已有同名 Release，或查不到 Release 状态时，都拦截', () => {
    const remote = 'git@github.com:beaufang/daily-workbench.git';
    const asked: [string, string][] = [];
    const lookup = (tag: string, repository: string) => { asked.push([tag, repository]); return 'exists'; };
    expect(releaseConflicts(newTag('0.75.1'), remote, lookup)).toEqual({ exists: ['0.75.1'], unknown: [] });
    expect(asked).toEqual([['0.75.1', 'beaufang/daily-workbench']]);
    expect(releaseConflicts(newTag('0.75.1'), remote, () => 'none')).toEqual({ exists: [], unknown: [] });
    expect(releaseConflicts(newTag('0.75.1'), remote, () => 'unknown')).toEqual({ exists: [], unknown: ['0.75.1'] });
    expect(releaseConflicts(newTag('0.75.1'), remote, () => undefined)).toEqual({ exists: [], unknown: ['0.75.1'] });
  });

  it('普通分支推送和非 GitHub 远端不查询 Release', () => {
    const never = () => { throw Error('不应查询 Release'); };
    const clear = { exists: [], unknown: [] };
    expect(releaseConflicts(`refs/heads/main aaaa refs/heads/main ${zero}`, 'git@github.com:beaufang/daily-workbench.git', never)).toEqual(clear);
    expect(releaseConflicts(newTag('0.75.1'), 'git@gitee.com:beaufang/HomeRepo.git', never)).toEqual(clear);
  });
});

describe('预检命令行', () => {
  const script = resolve(__dirname, '../scripts/push-guard.mjs');
  const temporary: string[] = [];
  afterEach(() => { for (const dir of temporary.splice(0)) { if (!resolve(dir).startsWith(resolve(tmpdir()) + sep)) throw Error('Unsafe temporary path'); rmSync(dir, { recursive: true, force: true }); } });
  const run = (input: string, path = process.env.PATH!) => spawnSync(process.execPath, [script, 'origin', 'git@github.com:beaufang/daily-workbench.git'], { input, encoding: 'utf8', timeout: 20000, windowsHide: true, env: { ...process.env, PATH: path, Path: path } });

  it('缺少 gh 时无法确认 Release 状态，拒绝 tag 推送', () => {
    const empty = mkdtempSync(join(tmpdir(), 'home-guard-')); temporary.push(empty);
    const result = run(newTag('0.75.1'), empty);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('无法确认 GitHub 上是否已有同名 Release');
    expect(result.stderr).toContain('git push --no-verify');
  });

  it('普通分支推送不查询 Release，直接放行', () => {
    const result = run(`refs/heads/beta aaaa refs/heads/beta ${zero}`);
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).toBe('');
  });
});

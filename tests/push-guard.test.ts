import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error
import { githubRepository, releaseConflicts, releaseTags } from '../scripts/push-guard.mjs';

const zero = '0'.repeat(40);
const newTag = (tag: string, sha = 'aaaa') => `refs/tags/${tag} ${sha} refs/tags/${tag} ${zero}`;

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
    const result = run(`refs/heads/main aaaa refs/heads/main ${zero}`);
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).toBe('');
  });
});

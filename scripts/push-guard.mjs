import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkStable } from './release-policy.mjs';

export function checkMainPush(push, remote, verify = checkStable) {
  const repository = githubRepository(remote);
  if (!repository) return;
  for (const line of push.split(/\r?\n/)) {
    const [, sha, destination, previous] = line.trim().split(/\s+/);
    if (destination !== 'refs/heads/main' || /^0+$/.test(sha)) continue;
    if (!/^0+$/.test(previous) && spawnSync('git', ['diff', '--quiet', previous, sha, '--', 'manifest.json'], { windowsHide: true }).status === 0) continue;
    verify(execFileSync('git', ['show', `${sha}:manifest.json`], { windowsHide: true }), repository);
  }
}

export function releaseTags(push) {
  return push.split(/\r?\n/).map(line => line.trim().split(/\s+/)).flatMap(([, sha, destination, remote]) => {
    const match = /^refs\/tags\/(\d+\.\d+\.\d+)$/.exec(destination || '');
    return match && sha && !/^0+$/.test(sha) && /^0+$/.test(remote || '') ? [match[1]] : [];
  });
}

export function githubRepository(remote = '') {
  const match = remote.replace(/^[a-z]+:\/\/[^@/]*@/i, '').match(/^(?:[a-z]+:\/\/)?(?:[\w.-]+@)?github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i);
  return match ? `${match[1]}/${match[2]}` : '';
}

export function releaseConflicts(push, remote, lookup) {
  const repository = githubRepository(remote);
  const exists = [], unknown = [];
  for (const tag of releaseTags(push)) {
    if (!repository) continue;
    const state = lookup(tag, repository);
    if (state === 'exists') exists.push(tag);
    else if (state !== 'none') unknown.push(tag);
  }
  return { exists, unknown };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let failure = '';
  const lookup = (tag, repository) => {
    const query = `.[] | select(.tag_name == "${tag}") | .tag_name`;
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
    const result = spawnSync('gh', ['api', '--paginate', `repos/${repository}/releases?per_page=100`, '--jq', query], { encoding: 'utf8', windowsHide: true, timeout: 60000, env });
    if (result.error || result.status !== 0) {
      failure = (result.error?.message || result.stderr || `gh 退出码 ${result.status}`).trim().split(/\r?\n/)[0];
      return 'unknown';
    }
    return result.stdout.trim() ? 'exists' : 'none';
  };
  const push = readFileSync(0, 'utf8');
  const remote = process.argv[3] || '';
  try {
    checkMainPush(push, remote);
  } catch (error) {
    console.error(`[pre-push] main 的 manifest.json 必须匹配已发布的正式版。体验版请推送到 beta，转正后再合入 main。\n${error.message}`);
    process.exitCode = 1;
  }
  const { exists, unknown } = releaseConflicts(push, remote, lookup);
  if (exists.length) {
    console.error(`[pre-push] 已阻止推送 tag ${exists.join('、')}：GitHub 上已存在同名 Release。`);
    console.error('禁止覆盖已发布版本。转正请在 beta 上运行发版工作流，继续开发请递增版本号。');
  }
  if (unknown.length) {
    console.error(`[pre-push] 已阻止推送 tag ${unknown.join('、')}：无法确认 GitHub 上是否已有同名 Release。`);
    console.error(`预检需要已安装并登录的 gh，处理后重试。${failure}`);
  }
  if (exists.length || unknown.length) {
    console.error('确认无需预检时可用 git push --no-verify 跳过。');
    process.exitCode = 1;
  }
}

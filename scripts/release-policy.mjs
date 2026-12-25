import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function githubRelease(repository, version) {
  const result = execFileSync('gh', ['api', `repos/${repository}/releases/tags/${version}`], {
    encoding: 'utf8', windowsHide: true, timeout: 30000,
  });
  return JSON.parse(result);
}

export function checkStable(manifest, repository, lookup = githubRelease) {
  const { id, version } = JSON.parse(manifest);
  if (id !== 'daily-workbench' || !/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid daily-workbench manifest.');
  const release = lookup(repository, version);
  if (release?.tag_name !== version || release.draft !== false || release.prerelease !== false) {
    throw Error(`main requires a published stable release for ${version}. Keep pre-releases on beta.`);
  }
  for (const name of ['main.js', 'manifest.json', 'styles.css']) {
    const asset = release.assets.find(item => item.name === name);
    if (asset?.state !== 'uploaded' || !asset.size) throw Error(`${version}: missing ${name}.`);
    if (name === 'manifest.json' && asset.digest !== 'sha256:' + createHash('sha256').update(manifest).digest('hex')) {
      throw Error(`${version}: main manifest.json differs from the release asset.`);
    }
  }
}

export function releaseMode(event, ref, version, prerelease) {
  if (event === 'push' && ref === 'refs/heads/main') return 'check';
  if (event === 'push' && ref === `refs/tags/${version}`) return 'stable';
  if (event === 'workflow_dispatch' && ref === 'refs/heads/beta') {
    if (prerelease === 'true') return 'beta';
    if (prerelease === 'false') return 'promote';
  }
  throw Error('Manual releases require --ref beta and an explicit prerelease value. Stable tags must match manifest.json.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = readFileSync('manifest.json');
  const env = process.env;
  if (process.argv[2] === '--stable') {
    checkStable(manifest, env.GITHUB_REPOSITORY);
  } else {
    console.log(releaseMode(env.GITHUB_EVENT_NAME, env.GITHUB_REF, JSON.parse(manifest).version, env.PRERELEASE));
  }
}

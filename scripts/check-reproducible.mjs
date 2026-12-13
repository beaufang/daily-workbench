import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const files = ['main.js', 'manifest.json', 'styles.css'];
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const first = new Map(files.map(file => [file, digest(file)]));
const firstBuild = JSON.parse(readFileSync('build-info.json', 'utf8'));
execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], { stdio: 'inherit' });
const secondBuild = JSON.parse(readFileSync('build-info.json', 'utf8'));
if (firstBuild.sourceHash !== secondBuild.sourceHash) throw Error('Source changed between builds.');
const changed = files.filter(file => digest(file) !== first.get(file));
if (changed.length) throw Error(`Non-reproducible release files: ${changed.join(', ')}`);
console.log('[build] Matching SHA-256:', files.join(', '));

import { readdirSync, existsSync, lstatSync, readFileSync } from 'node:fs';
import { resolve, relative, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const moduleExtensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

export function sourceTreeFiles(directory, metadata = false) {
  const info = lstatSync(directory, { throwIfNoEntry: false });
  if (info?.isSymbolicLink()) throw Error('源码目录不能为链接：' + directory);
  if (!info?.isDirectory()) return [];
  const files = [];
  const extensions = [...moduleExtensions, '.css', '.ps1', ...(metadata ? ['.json'] : [])];
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (/^(private|node_modules|\.git|\.tmp)$/i.test(entry.name) || /\.mdenc$|^\.env/i.test(entry.name)) continue;
      const file = resolve(dir, entry.name);
      if (entry.isSymbolicLink()) throw Error('源码路径不能为链接：' + file);
      if (entry.isDirectory()) walk(file);
      else if (extensions.includes(extname(file))) files.push(file);
    }
  };
  walk(directory);
  return files;
}

export function sourceModuleFiles(directory) {
  return sourceTreeFiles(directory).filter(path => moduleExtensions.includes(extname(path)));
}

export function sourceFiles(root, metadata = false) {
  const files = ['src', 'tests', 'styles', 'scripts', 'qa'].flatMap(dir => sourceTreeFiles(resolve(root, dir), metadata));
  for (const name of ['vitest.config.ts', 'esbuild.config.mjs', 'eslint.config.mjs', 'stylelint.config.mjs', ...(metadata ? ['package.json', 'package-lock.json', 'tsconfig.json', 'manifest.json'] : [])]) {
    if (existsSync(resolve(root, name))) files.push(resolve(root, name));
  }
  return files.sort((a, b) => relative(root, a).split(sep).join('/').localeCompare(relative(root, b).split(sep).join('/'), 'en'));
}

export function sourceDigest(root) {
  const entries = sourceFiles(root, true).map(file => relative(root, file).split(sep).join('/') + ':' + createHash('sha256').update(readFileSync(file)).digest('hex'));
  return createHash('sha256').update(entries.join('\n')).digest('hex');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== '--hash' || !process.argv[3]) throw Error('用法：source-files.mjs --hash <插件目录>');
  console.log(sourceDigest(resolve(process.argv[3])));
}

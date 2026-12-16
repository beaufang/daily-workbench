import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeBundle } from './scripts/bundle-css.mjs';
import { sourceDigest } from './scripts/source-files.mjs';

const root = fileURLToPath(new URL('./', import.meta.url));
const sourceHash = sourceDigest(root);
writeBundle();
await build({absWorkingDir:root,entryPoints:['src/main.ts'],bundle:true,minify:true,external:['obsidian','@codemirror/state','@codemirror/view'],format:'cjs',target:'es2022',outfile:'main.js'});
if (sourceHash !== sourceDigest(root)) throw Error('构建期间源码已变化，请固定源码后重新构建');
const artifacts = Object.fromEntries(['main.js','manifest.json','styles.css'].map(name => [name,createHash('sha256').update(readFileSync(join(root,name))).digest('hex').toUpperCase()]));
writeFileSync(join(root,'build-info.json'),JSON.stringify({sourceHash,artifacts},null,2)+'\n');

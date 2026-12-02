import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STYLES_DIR = fileURLToPath(new URL('../styles/', import.meta.url));
export const STYLES_OUT = fileURLToPath(new URL('../styles.css', import.meta.url));

export function bundleCss(dir = STYLES_DIR) {
  const parts = readdirSync(dir).filter(name => name.endsWith('.css')).sort();
  if (!parts.length) throw new Error(`styles 目录里没有 .css：${dir}`);
  return parts.map(name => readFileSync(join(dir, name), 'utf8')).join('');
}

export function writeBundle(dir = STYLES_DIR, out = STYLES_OUT) {
  const css = bundleCss(dir);
  writeFileSync(out, css);
  return css;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('bundle-css.mjs')) {
  const css = writeBundle();
  console.log(`styles.css <- styles/*.css（${css.length} 字节）`);
}

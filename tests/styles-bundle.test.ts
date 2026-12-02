import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error
import { STYLES_DIR, STYLES_OUT, bundleCss } from '../scripts/bundle-css.mjs';

describe('样式拼接', () => {
  it('拼接结果与已提交的 styles.css 逐字节一致', () => {
    expect(bundleCss()).toBe(readFileSync(STYLES_OUT, 'utf8'));
  });

  it('每个源文件都以换行结尾（拼接才是确定结果）', () => {
    const { readdirSync } = require('node:fs') as typeof import('node:fs');
    for (const name of readdirSync(STYLES_DIR).filter((item: string) => item.endsWith('.css'))) {
      expect(readFileSync(join(STYLES_DIR, name), 'utf8').endsWith('\n'), name).toBe(true);
    }
  });

  it('样式目录里有文件，且没有空文件', () => {
    const { readdirSync } = require('node:fs') as typeof import('node:fs');
    const parts = readdirSync(STYLES_DIR).filter((item: string) => item.endsWith('.css'));
    expect(parts.length).toBeGreaterThan(0);
    for (const name of parts) expect(readFileSync(join(STYLES_DIR, name), 'utf8').trim().length, name).toBeGreaterThan(0);
  });
});

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error
import { STYLES_DIR } from '../scripts/bundle-css.mjs';

const FONT_LADDER = [11, 12, 13, 13.5, 14, 15, 16, 17];
const RADIUS_LADDER = [2, 4, 6, 8, 9, 10];
const FONT_EXCEPTIONS: Array<{ selector: string; value: string }> = [
  { selector: '.wb-record-input :is(.wb-md-syntax,.wb-md-todo,.wb-md-done):not(.wb-md-reveal)', value: '0px' },
];

describe('样式阶梯', () => {
  const files = readdirSync(STYLES_DIR).filter((item: string) => item.endsWith('.css'));

  it('全部样式模块复用字号、圆角、标准字重与主题色，不留裸像素值或硬编码色', () => {
    for (const name of files) {
      const css = readFileSync(join(STYLES_DIR, name), 'utf8');
      expect(css, name).not.toMatch(/border(?:-(?:top|bottom)-(?:left|right))?-radius:\s*[1-9]\d*px/);
      expect(css, name).not.toMatch(/font-size:\s*(?!0px\b)\d+(?:\.\d+)?px/);
      expect(css, name).not.toMatch(/font-weight:\s*(?:450|550|650)\b/);
      if (!name.startsWith('10-')) {
        expect(css, name).not.toMatch(/(?:^|[;{\s])(?:color|background(?:-color)?|border-color):[^;}]*#[\da-f]{3,8}\b/im);
      }
    }
  });

  it('字级只落在 DESIGN.md 阶梯（或登记的隐藏语法豁免）', () => {
    for (const name of files) {
      const lines = readFileSync(join(STYLES_DIR, name), 'utf8').split('\n');
      lines.forEach((line: string, index: number) => {
        const match = line.match(/font-size:\s*([^;}]+)/);
        if (!match) return;
        const value = match[1].trim();
        const where = `${name}:${index + 1} font-size ${value}`;
        if (value.startsWith('var(') || value === 'inherit' || value === 'initial' || value === 'unset') return;
        const px = value.match(/^([\d.]+)px$/);
        expect(px, where).toBeTruthy();
        const size = Number(px![1]);
        if (FONT_LADDER.includes(size)) return;
        const exception = FONT_EXCEPTIONS.find((item) => item.value === value && line.includes(item.selector));
        expect(exception, `${where}（豁免须登记 selector）`).toBeTruthy();
      });
    }
  });

  it('圆角只落在 2–10px 阶梯（或 0 / 50% / var）', () => {
    for (const name of files) {
      const lines = readFileSync(join(STYLES_DIR, name), 'utf8').split('\n');
      lines.forEach((line: string, index: number) => {
        const match = line.match(/border-radius:\s*([^;}]+)/);
        if (!match) return;
        const value = match[1].trim();
        const where = `${name}:${index + 1} border-radius ${value}`;
        if (value.startsWith('var(') || value === '50%') return;
        if (value === '0' || value === '0px') return;
        const px = value.match(/^([\d.]+)px$/);
        expect(px, where).toBeTruthy();
        expect(RADIUS_LADDER.includes(Number(px![1])), where).toBe(true);
      });
    }
  });
});

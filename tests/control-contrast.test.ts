import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const shell = readFileSync(join(__dirname, '..', 'styles', '10-shell.css'), 'utf8');
const token = (name: string) => [...shell.matchAll(new RegExp(`${name}:(#[0-9a-f]{6})`, 'g'))].map(match => match[1]);
const controls = token('--wb-control-line');
const papers = token('--wb-paper');
const cards = token('--wb-card');
const faints = token('--wb-faint');
const toastBg = token('--wb-toast-bg');
const toastInk = token('--wb-toast-ink');
const toastAccent = token('--wb-toast-accent');
const toastErrBg = token('--wb-toast-err-bg');
const toastErrInk = token('--wb-toast-err-ink');

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).map(value => value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

describe('关键控件与文本对比度', () => {
  it('浅色描边对真实纸面与卡面达到 3:1', () => {
    expect(controls).toHaveLength(2);
    expect(ratio(controls[0], papers[0])).toBeGreaterThanOrEqual(3);
    expect(ratio(controls[0], cards[0])).toBeGreaterThanOrEqual(3);
  });

  it('深色描边对真实深色纸面与卡面达到 3:1', () => {
    expect(ratio(controls[1], papers[1])).toBeGreaterThanOrEqual(3);
    expect(ratio(controls[1], cards[1])).toBeGreaterThanOrEqual(3);
  });

  it('辅助文本 --wb-faint 在浅色与深色纸面及卡面达到 WCAG AA 4.5:1', () => {
    expect(faints).toHaveLength(2);
    expect(ratio(faints[0], papers[0])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(faints[0], cards[0])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(faints[1], papers[1])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(faints[1], cards[1])).toBeGreaterThanOrEqual(4.5);
  });

  it('常规与错误 Toast 在浅色与深色均达到 WCAG AA 4.5:1', () => {
    expect(toastBg).toHaveLength(2);
    expect(toastInk).toHaveLength(2);
    expect(toastAccent).toHaveLength(2);
    expect(ratio(toastInk[0], toastBg[0])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(toastAccent[0], toastBg[0])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(toastInk[1], toastBg[1])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(toastAccent[1], toastBg[1])).toBeGreaterThanOrEqual(4.5);
    expect(toastErrBg).toHaveLength(2);
    expect(toastErrInk).toHaveLength(2);
    expect(ratio(toastErrInk[0], toastErrBg[0])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(toastErrInk[1], toastErrBg[1])).toBeGreaterThanOrEqual(4.5);
  });
});

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const stylesDir = join(__dirname, '..', 'styles');
const shell = readFileSync(join(stylesDir, '10-shell.css'), 'utf8');
const modals = readFileSync(join(stylesDir, '40-modals.css'), 'utf8');
const token = (css: string, name: string) => [...css.matchAll(new RegExp(`${name}:(#[0-9a-f]{6})`, 'g'))].map(match => match[1]);
const controls = token(shell, '--wb-control-line');
const papers = token(shell, '--wb-paper');
const cards = token(shell, '--wb-card');
const faints = token(shell, '--wb-faint');
const heat3 = token(shell, '--wb-heat-3');
const heat3Ink = token(shell, '--wb-heat-3-ink');
const toastBg = token(shell, '--wb-toast-bg');
const toastInk = token(shell, '--wb-toast-ink');
const toastAccent = token(shell, '--wb-toast-accent');
const toastErrBg = token(shell, '--wb-toast-err-bg');
const toastErrInk = token(shell, '--wb-toast-err-ink');
const modalMuted = token(modals, '--wb-muted');
const modalWarn = token(modals, '--wb-warn');
const modalAlert = token(modals, '--wb-alert');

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

  it('内置弹窗文本与语义色在浅色与深色达到 WCAG AA 4.5:1', () => {
    expect(modalMuted).toHaveLength(2);
    expect(modalWarn).toHaveLength(2);
    expect(modalAlert).toHaveLength(2);
    for (const group of [modalMuted, modalWarn, modalAlert]) {
      expect(ratio(group[0], papers[0])).toBeGreaterThanOrEqual(4.5);
      expect(ratio(group[0], cards[0])).toBeGreaterThanOrEqual(4.5);
      expect(ratio(group[1], papers[1])).toBeGreaterThanOrEqual(4.5);
      expect(ratio(group[1], cards[1])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('日历高热度阶梯 --wb-heat-3-ink 在浅色与深色达到 WCAG AA 4.5:1', () => {
    expect(heat3).toHaveLength(2);
    expect(heat3Ink).toHaveLength(2);
    expect(ratio(heat3Ink[0], heat3[0])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(heat3Ink[1], heat3[1])).toBeGreaterThanOrEqual(4.5);
  });

  it('所有样式模块引用的 --wb-r-* 圆角变量均已在基础主题层定义', () => {
    const declared = new Set([...shell.matchAll(/(--wb-r-[a-z0-9-]+)\s*:/g)].map(match => match[1]));
    const files = readdirSync(stylesDir).filter(name => name.endsWith('.css'));
    for (const file of files) {
      const css = readFileSync(join(stylesDir, file), 'utf8');
      for (const match of css.matchAll(/var\((--wb-r-[a-z0-9-]+)\)/g)) {
        expect(declared.has(match[1]), `${file} 引用了未定义圆角变量 ${match[1]}`).toBe(true);
      }
    }
  });

  it('工作台界面层隔离第三方主题对全局 strong / em 的强制染色，且强调类优先级高于基础回落', () => {
    const goals = readFileSync(join(stylesDir, '96-long-term-goals.css'), 'utf8');
    const knowledge = readFileSync(join(stylesDir, '90-knowledge-flow.css'), 'utf8');
    const annotations = readFileSync(join(stylesDir, '97-note-annotations.css'), 'utf8');
    expect(shell).toMatch(/:is\(\.theme-light,\.theme-dark\)\s+:is\([^)]*\.home-workbench[^)]*\)\s+:is\(strong,em\)\s*\{\s*color:inherit;\s*\}/);
    expect(goals).toContain('.home-workbench .wb-goal-card strong');
    expect(goals).toContain('.home-workbench .wb-goal-card:nth-child(3) strong');
    expect(goals).toContain('.home-workbench .wb-goal-chart-head strong');
    expect(goals).toContain(':is(.home-workbench,.wb-modal) strong.wb-goal-plan-state');
    expect(goals).toContain(':is(.home-workbench,.wb-modal) strong.wb-goal-converted');
    expect(knowledge).toContain('.home-workbench strong.wb-thread-title');
    expect(annotations).toContain('.wb-modal :is(.wb-quote-selection,.wb-quote-choice) strong');
  });

  it('单栏记录侧边栏多行统计卡片与文本按钮覆盖宿主默认按钮固定高度，且采用对称居中三轨布局', () => {
    const records = readFileSync(join(stylesDir, '30-records.css'), 'utf8');
    expect(records).toMatch(/\.home-workbench \.wb-rail-stat\s*\{[^}]*height:auto;[^}]*\}/);
    expect(records).toMatch(/\.home-workbench button\.wb-rail-reset\s*\{[^}]*height:auto;[^}]*\}/);
    expect(records).toMatch(/\.home-workbench button\.wb-rail-more\s*\{[^}]*height:auto;[^}]*\}/);
    expect(records).toContain('grid-template-columns:minmax(296px,1fr) minmax(0,740px) minmax(0,1fr)');
  });
});

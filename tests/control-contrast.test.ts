import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error
import { sourceModuleFiles } from '../scripts/source-files.mjs';

const stylesDir = join(__dirname, '..', 'styles');
const shell = readFileSync(join(stylesDir, '10-shell.css'), 'utf8');
const modals = readFileSync(join(stylesDir, '40-modals.css'), 'utf8');
const splitSelectors = (text: string) => {
  const out: string[] = []; let depth = 0; let start = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '(') depth++; else if (char === ')') depth--; else if (char === ',' && depth === 0) { out.push(text.slice(start, index)); start = index + 1; }
  }
  out.push(text.slice(start)); return out;
};
const emphasisSelectors = (css: string) => [...css.matchAll(/([^{}]+)\{/g)].flatMap((match) => splitSelectors(match[1]))
  .filter((selector) => /\b(?:strong|em)\b/.test(selector.replace(/\.[\w-]+/g, '').replace(/\[[^\]]*\]/g, '')))
  .map((selector) => selector.replace(/\s+/g, ' ').trim());
const token = (css: string, name: string) => [...css.matchAll(new RegExp(`${name}:(#[0-9a-f]{6})`, 'g'))].map(match => match[1]);
const controls = token(shell, '--wb-control-line');
const papers = token(shell, '--wb-paper');
const cards = token(shell, '--wb-card');
const washes = token(shell, '--wb-wash');
const faints = token(shell, '--wb-faint');
const heat3 = token(shell, '--wb-heat-3');
const heat3Ink = token(shell, '--wb-heat-3-ink');
const toastBg = token(shell, '--wb-toast-bg');
const toastInk = token(shell, '--wb-toast-ink');
const toastAccent = token(shell, '--wb-toast-accent');
const toastErrBg = token(shell, '--wb-toast-err-bg');
const toastErrInk = token(shell, '--wb-toast-err-ink');
const modalMuted = token(shell, '--wb-muted');
const modalWarn = token(shell, '--wb-warn');
const modalAlert = token(shell, '--wb-alert');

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

  it('辅助文本 --wb-faint 在浅色与深色纸面、卡面及浅底达到 WCAG AA 4.5:1', () => {
    expect(faints).toHaveLength(2);
    expect(washes).toHaveLength(2);
    expect(ratio(faints[0], papers[0])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(faints[0], cards[0])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(faints[1], papers[1])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(faints[1], cards[1])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(faints[1], washes[1])).toBeGreaterThanOrEqual(4.5);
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
    expect(modals).not.toMatch(/--wb-(muted|warn|alert|accent):/);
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

  it('界面标签不借语义元素撑字重；用户 Markdown 的行内强调只跟库级变量，插件不遮蔽宿主排版变量', () => {
    const source = (sourceModuleFiles(join(__dirname, '..', 'src')) as string[]).map((file) => readFileSync(file, 'utf8')).join('\n');
    expect(source).not.toMatch(/\b(?:node|createEl)\(\s*['"](?:strong|em)['"]/);
    const allowed = new Set([
      '.wb-md strong', '.wb-md em',
      ':is(.wb-item,.wb-subtask):is(.is-done,.is-abandoned) .wb-inline :is(strong,em)',
      '.wb-note-preview .wb-inline :is(strong,em)',
    ]);
    for (const name of readdirSync(stylesDir).filter((file) => file.endsWith('.css'))) {
      const css = readFileSync(join(stylesDir, name), 'utf8');
      expect(css, name).not.toMatch(/(?:^|[;{\s])--(?:bold-color|italic-color|bold-weight|text-highlight-bg|highlight-background)\s*:/);
      for (const selector of emphasisSelectors(css)) expect(allowed.has(selector), `${name}: ${selector}`).toBe(true);
    }
    expect(readFileSync(join(stylesDir, '50-panes.css'), 'utf8')).toMatch(/\.wb-sidebar-title\s*\{[^}]*color:var\(--wb-ink\)/);
    const goals = readFileSync(join(stylesDir, '96-long-term-goals.css'), 'utf8');
    expect(goals).toMatch(/\.wb-goal-heading h3\s*\{[^}]*color:var\(--wb-ink\)/);
    expect(goals).toMatch(/\.wb-goal-followup h4\s*\{[^}]*color:var\(--wb-ink\)/);
    expect(modals).toMatch(/\.wb-shortcut-group h3\s*\{[^}]*color:var\(--wb-ink\)/);
  });

  it('设计系统与像素级回归护栏：看板元数据、星标竖条、三级灰阶、进行中语义色与移动端触控热区', () => {
    const workflow = readFileSync(join(stylesDir, '80-task-workflow.css'), 'utf8');
    const knowledge = readFileSync(join(stylesDir, '90-knowledge-flow.css'), 'utf8');
    const mobile = readFileSync(join(stylesDir, '98-mobile.css'), 'utf8');
    const records = readFileSync(join(stylesDir, '30-records.css'), 'utf8');
    expect(workflow).toMatch(/\.wb-kcard-meta\s*\{[^}]*font-size:var\(--wb-fs-xs\);[^}]*color:var\(--wb-faint\);[^}]*\}/);
    expect(knowledge).toContain('.wb-record.is-starred::before');
    expect(knowledge).not.toMatch(/\.wb-record\.is-starred\s*\{[^}]*border-left:/);
    expect(shell).toContain('--wb-muted:color-mix(in srgb,var(--text-muted) 75%,var(--wb-ink)); --wb-faint:var(--text-muted);');
    expect(knowledge).toMatch(/\.wb-focus-canvas-stage\.is-doing\s*\{[^}]*color:var\(--wb-accent\);/);
    expect(records).toMatch(/\.wb-capture-status\.is-error\s*\{[^}]*font-size:var\(--wb-fs-sm\);[^}]*background:var\(--wb-alert-bg\);/);
    expect(mobile).toMatch(/\.is-mobile \.home-workbench \.wb-check-hit\s*\{[^}]*min-width:40px;[^}]*min-height:40px;/);
  });

  it('单栏记录侧边栏多行统计卡片与文本按钮覆盖宿主默认按钮固定高度，且采用对称居中三轨布局', () => {
    const records = readFileSync(join(stylesDir, '30-records.css'), 'utf8');
    expect(records).toMatch(/\.home-workbench \.wb-rail-stat\s*\{[^}]*height:auto;[^}]*\}/);
    expect(records).toMatch(/\.home-workbench button\.wb-rail-reset\s*\{[^}]*height:auto;[^}]*\}/);
    expect(records).toMatch(/\.home-workbench button\.wb-rail-more\s*\{[^}]*height:auto;[^}]*\}/);
    expect(records).toContain('grid-template-columns:minmax(296px,1fr) minmax(0,740px) minmax(0,1fr)');
  });

  it('阶段一 P0 护栏：意图角标对比度与宿主回退、专注浮层与胶囊作用域、键盘焦点可见性', () => {
    const notes = readFileSync(join(stylesDir, '97-note-annotations.css'), 'utf8');
    const workflow = readFileSync(join(stylesDir, '80-task-workflow.css'), 'utf8');
    const records = readFileSync(join(stylesDir, '30-records.css'), 'utf8');
    const mixHex = (fg: string, bg: string, weight: number) => {
      const ch = [1, 3, 5].map((i) => Math.round(parseInt(fg.slice(i, i + 2), 16) * weight + parseInt(bg.slice(i, i + 2), 16) * (1 - weight)));
      return '#' + ch.map((n) => n.toString(16).padStart(2, '0')).join('');
    };
    for (const name of ['quote', 'question', 'disagree', 'action']) {
      const colors = token(notes, `--wb-ann-kind-${name}`);
      expect(colors).toHaveLength(2);
      expect(ratio(colors[0], '#ffffff'), `${name} light on white`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(colors[0], mixHex(colors[0], '#ffffff', 0.14)), `${name} light on badge bg`).toBeGreaterThanOrEqual(4.5);
    }
    expect(notes).toContain('--wb-ann-badge-bg:color-mix(in srgb,var(--wb-ann-kind) 14%,var(--wb-card,var(--background-primary)));');
    expect(shell).toContain('.wb-now-timer-popup');
    expect(shell).toContain('--wb-accent-text:');
    expect(shell).toContain('--wb-alert-text:');
    expect(shell).toContain('--wb-heat-3-ink:var(--wb-ink);');
    expect(workflow).toContain('.wb-now-timer-popup)[popover]');
    expect(workflow).toContain('textarea.wb-insp-title:focus-visible');
    expect(modals).toContain('input.wb-batch-check:focus-visible');
    expect(records).toContain('.home-workbench button.wb-review-pill');
    expect(records).toContain('body .wb-now-timer-popup button.wb-review-pill.is-accent');
  });

  it('阶段二护栏：悬浮操作零死区、星标时间轴实心金点、底栏吸底批量条、导航弱化与分享弹窗设计系统对齐', () => {
    const tasks = readFileSync(join(stylesDir, '20-tasks.css'), 'utf8');
    const records = readFileSync(join(stylesDir, '30-records.css'), 'utf8');
    const share = readFileSync(join(stylesDir, '89-share.css'), 'utf8');
    const knowledge = readFileSync(join(stylesDir, '90-knowledge-flow.css'), 'utf8');
    const nav = readFileSync(join(stylesDir, '99-navigation.css'), 'utf8');
    expect(shell).toContain('.modal.wb-share-modal');
    expect(shell).toContain('.wb-top-sep');
    expect(tasks).toMatch(/\.wb-row-hover-actions\s*\{[^}]*position:absolute;/);
    expect(tasks).toMatch(/\.wb-item-title\s*\{[^}]*width:fit-content;/);
    expect(records).toMatch(/\.wb-rec-actions\s*\{[^}]*position:absolute;/);
    expect(knowledge).toContain('.wb-record.is-starred .wb-record-mark::after');
    expect(knowledge).toMatch(/\.wb-record-batch-bar\s*\{[^}]*position:sticky;[^}]*bottom:0;/);
    expect(nav).toMatch(/\.home-workbench \.wb-nav-trigger\s*\{[^}]*color:var\(--wb-muted\);/);
    expect(share).toContain('background:var(--wb-paper)');
    expect(share).toMatch(/\.wb-share-panel\s*\{[^}]*overflow-y:auto;/);
  });

  it('阶段四护栏：基础原语收敛、跟随 Obsidian 暗色表面层与中性箭头、全局 Toast 层级、同心圆角、内嵌圆角提示条与渐进增强', () => {
    const primitives = readFileSync(join(stylesDir, '05-primitives.css'), 'utf8');
    const tasks = readFileSync(join(stylesDir, '20-tasks.css'), 'utf8');
    const records = readFileSync(join(stylesDir, '30-records.css'), 'utf8');
    const polish = readFileSync(join(stylesDir, '70-polish.css'), 'utf8');
    const workflow = readFileSync(join(stylesDir, '80-task-workflow.css'), 'utf8');
    const goals = readFileSync(join(stylesDir, '96-long-term-goals.css'), 'utf8');
    const notes = readFileSync(join(stylesDir, '97-note-annotations.css'), 'utf8');
    const nav = readFileSync(join(stylesDir, '99-navigation.css'), 'utf8');
    expect(primitives).toContain('--wb-font-sans:');
    expect(primitives).toContain('--wb-z-toast:calc(var(--layer-modal,50) + 5);');
    expect(primitives).toContain('--wb-h-pill:26px;');
    expect(primitives).toContain('--wb-dur-fast:.12s;');
    expect(shell).toMatch(/\.theme-dark\.wb-follow-obsidian\s+:is\([^)]+\)\s*\{[^}]*--wb-paper:var\(--background-primary\);[^}]*--wb-card:color-mix\(in srgb,var\(--background-primary\) 92%,var\(--text-normal\)\);[^}]*--wb-chevron:/);
    expect(shell).toMatch(/\.wb-toast-wrap\s*\{[^}]*z-index:var\(--wb-z-toast\);/);
    expect(nav).toMatch(/\.wb-nav-layer\s*\{[^}]*z-index:var\(--wb-z-nav\);/);
    expect(workflow).toMatch(/\.wb-kcard\s*\{[^}]*border-radius:var\(--wb-r-segment\);/);
    expect(workflow).toMatch(/\.home-workbench \.wb-kcard-title\s*\{[^}]*height:auto;/);
    expect(workflow).not.toMatch(/\.wb-review-focus-tag\s*\{[^}]*background:var\(--wb-warn-bg\)/);
    expect(workflow).not.toMatch(/\.wb-insp-chip\.is-starred\s*\{[^}]*background:var\(--wb-warn-bg\)/);
    expect(records).toMatch(/\.wb-record-mark::after\s*\{[^}]*border:2px solid var\(--wb-control-line\);/);
    expect(tasks).toMatch(/\.wb-badge-sched\s*\{[^}]*background:var\(--wb-soft\);/);
    expect(polish).not.toMatch(/\.wb-recovery\s*\{[^}]*border-left:/);
    expect(notes).not.toMatch(/\.wb-note-quote-preview\s*\{[^}]*border-left:/);
    expect(notes).not.toMatch(/\.wb-sidebar-quote\s*\{[^}]*border-left:/);
    expect(notes).not.toMatch(/button\.wb-sidebar-quote-ref\s*\{[^}]*border-left:/);
    expect(goals).toMatch(/@supports \(field-sizing:content\)\s*\{[\s\S]*field-sizing:content;/);
    for (const file of readdirSync(stylesDir).filter((name) => name.endsWith('.css'))) {
      expect(readFileSync(join(stylesDir, file), 'utf8'), file).not.toContain('--wb-soon');
    }
    const segments = readFileSync(join(stylesDir, '99-segments.css'), 'utf8');
    expect(segments).toContain('box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--wb-accent) 28%,transparent);');
    expect(segments).not.toContain('--wb-indicator-height,2px');
    expect(segments).toContain('.is-phone .daily-workbench .wb-narrow-switch button.wb-nav-pin');
    expect(goals).toMatch(/@container pane \(max-width:560px\)\s*\{[\s\S]*\.wb-goal-row\s*\{[^}]*flex-wrap:wrap;/);
  });
});

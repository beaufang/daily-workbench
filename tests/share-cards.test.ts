import { describe, expect, it } from 'vitest';
import { HomeDataService } from '../src/data-service';
import { buildNoteAnnotationDigest } from '../src/note-annotations';
import type { RecordEntry } from '../src/record-service';
import { defaultSettings } from '../src/settings';
import { themes } from '../src/share/art';
import { obsidianFallbackTheme, workbenchShareTheme } from '../src/share/obsidian-theme';
import {
 COLLECTION_SHARE_LIMIT,
 buildAnnotationDeckShareCard,
 buildGoalShareCard,
 buildPeriodShareCard,
 buildRecordCollectionShareCard,
} from '../src/share/cards';
import { formats, paginate } from '../src/share/layout';
import { WATERMARK_TEXT, drawPage } from '../src/share/render';
import type { SafeStore } from '../src/source';
import { goalMetricStats } from '../src/workbench/goal-checkins';
import type { LongTermGoal } from '../src/workbench/long-term-goals';
import { scanWorkbench } from '../src/workbench/parse';
import { buildPeriodSummary } from '../src/workbench/period-review';

const fontMeasure = (font: string) => Number(font.match(/(\d+)px/)![1]);

function mockCtx() {
 const texts: string[] = [];
 const noop = () => {};
 const grad = () => ({ addColorStop: noop });
 const ctx = {
  fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1,
  shadowColor: '', shadowBlur: 0, shadowOffsetY: 0, font: '', textAlign: 'left', textBaseline: 'middle',
  canvas: {
   width: 0, height: 0,
   ownerDocument: { defaultView: { createEl: () => ({ width: 0, height: 0, getContext: () => ({ createImageData: () => ({ data: [] }), putImageData: noop }) }) } },
  },
  createPattern: noop, quadraticCurveTo: noop, bezierCurveTo: noop,
  createLinearGradient: grad, createRadialGradient: grad,
  fillRect: noop, strokeRect: noop, beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
  arc: noop, roundRect: noop, fill: noop, stroke: noop, save: noop, restore: noop, translate: noop,
  rotate: noop, scale: noop, clip: noop, drawImage: noop, setLineDash: noop,
  fillText: (value: string) => { texts.push(value); },
 };
 return { ctx, texts };
}

function makeData() {
 const store: SafeStore = {
  async children() { return []; },
  async stat() { return null; },
  async metadata() { return {}; },
  async read() { return ''; },
  async process(_p, fn) { return fn(''); },
  async create() {},
  async mkdir() {},
 };
 return new HomeDataService(store, defaultSettings());
}

describe('7A 三类新分享图构建与渲染', () => {
 it('复盘战报卡覆盖周/月/年三周期并在全部 6 款样式 × 3 比例下稳定渲染且保留水印', () => {
  const data = makeData();
  const tasks = scanWorkbench('## 工作台\n### 工作\n- [x] 交付版本 ✅ 2026-12-25 <!-- wb:spent=2026-12-25:75 --> <!-- wb:id=t1 -->\n', 'Daily/2026-12-25.md').items;
  const records: RecordEntry[] = [
   { path: 'Daily/2026-12-25.md', date: '2026-12-25', time: '10:00:00', heading: '10:00:00', text: '复盘思考 #release', line: 1, lastLine: 2, version: 'r1', starred: true },
  ];
  const milestone: LongTermGoal = {
   path: 'Notes/长期目标/发布.md', title: '发布', status: 'completed', closedOn: '2026-12-25',
   pending: 0, doing: 0, done: 1, total: 1, version: '', pinned: false, reviews: [],
   completedDates: ['2026-12-25'], taskDates: [], checkinEnabled: false, checkins: [],
  };
  for (const period of ['week', 'month', 'year'] as const) {
   const summary = buildPeriodSummary({ period, anchorDate: '2026-12-25', today: '2026-12-25', tasks, records, goals: [milestone], staleDays: 14, data });
   const spec = buildPeriodShareCard(summary, { path: 'Daily', display: r => r.title, goalLines: [{ title: '发布', summary: '完成 1 项任务' }] });
   expect(spec.recordSensitive).toBe(true);
   expect(spec.reflectionPlaceholder).toBeTruthy();
   expect(spec.blocks.some(b => b.kind === 'metrics')).toBe(true);
   expect(spec.blocks.some(b => b.kind === 'visual')).toBe(true);
   expect(spec.blocks.some(b => b.runs.some(r => r.text.includes('专注投入：')))).toBe(true);
   for (const theme of [...themes, obsidianFallbackTheme(false), obsidianFallbackTheme(true), workbenchShareTheme(false), workbenchShareTheme(true)]) for (const { height } of formats) {
    const pages = paginate(spec.title, spec.blocks, theme, height, fontMeasure, new Map(), { headerLabel: spec.headerLabel });
    expect(pages.length).toBeGreaterThanOrEqual(1);
    const { ctx, texts } = mockCtx();
    const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
    drawPage(canvas, theme, height, pages, 0, '林深');
    expect(texts).toContain(WATERMARK_TEXT);
    expect(texts).toContain('复 盘 战 报');
    for (const page of pages) {
     expect(page.columns).toBeUndefined();
     expect(page.rows.every(r => r.y + r.height <= height - theme.bottomPad + 0.01)).toBe(true);
    }
   }
  }
 });

 it('目标战报卡豁免记录隐私模式，并正确切换 90 天热力图与柱状趋势图', () => {
  const goal: LongTermGoal = {
   path: 'Notes/长期目标/阅读.md', title: '每日阅读', status: 'active',
   pending: 1, doing: 0, done: 2, total: 3, version: '', pinned: true,
   metric: { name: '时长', unit: '分钟' }, reviews: [], completedDates: ['2026-12-20'], taskDates: [],
   checkinEnabled: true,
   checkins: [{ path: 'Notes/长期目标/阅读.md', line: 1, fingerprint: 'a', version: '', date: '2026-12-25', note: '第三章读完', metric: { name: '时长', unit: '分钟', value: 30 } }],
  };
  for (const range of ['week', 'month', 'last90', 'all'] as const) {
   const stats = goalMetricStats(goal.checkins, range, '2026-12-25', goal.metric);
   const spec = buildGoalShareCard({ goal, range, today: '2026-12-25', stats, planText: '1/4 天' });
   expect(spec.recordSensitive).toBe(false);
   const vis = spec.blocks.find(b => b.kind === 'visual');
   expect(vis?.kind === 'visual' && vis.visual.kind).toBe(range === 'last90' ? 'heatmap' : 'bars');
   const pages = paginate(spec.title, spec.blocks, themes[0], 2000, fontMeasure, new Map(), { headerLabel: spec.headerLabel });
   const { ctx, texts } = mockCtx();
   drawPage({ width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement, themes[0], 2000, pages, 0, '');
   expect(texts).toContain('目 标 战 报');
   expect(texts.join('')).toContain('每日阅读');
  }
 });

 it('文章批注集直接消费 NoteAnnotationDigest 并支持多页分页与意图徽标', () => {
  const sourceText = '# 样张\n\n## 第一章\n第一句引文内容。\n\n## 第二章\n第二句引文内容。\n';
  const row1: RecordEntry = { path: 'Daily/2026-12-25.md', date: '2026-12-25', time: '09:00:00', heading: '09:00:00', text: '', line: 1, lastLine: 2, version: '1' };
  const row2: RecordEntry = { path: 'Daily/2026-12-25.md', date: '2026-12-25', time: '10:00:00', heading: '10:00:00', text: '', line: 3, lastLine: 4, version: '2' };
  const digest = buildNoteAnnotationDigest({
   notePath: 'Notes/样张.md',
   sourceText,
   annotations: [
    { row: row1, notePath: 'Notes/样张.md', rawLink: '样张#第一章', quote: '第一句引文内容。', comment: '很关键', kind: 'quote' },
    { row: row2, notePath: 'Notes/样张.md', rawLink: '样张#第二章', quote: '第二句引文内容。', comment: '有待验证', kind: 'question' },
   ],
   order: 'document',
  });
  const spec = buildAnnotationDeckShareCard(digest);
  expect(spec.recordSensitive).toBe(true);
  expect(spec.annotation).toBe(true);
  expect(spec.blocks.some(b => b.kind === 'heading' && b.runs[0]?.text === '第一章')).toBe(true);
  expect(spec.blocks.some(b => b.runs.some(r => r.text.includes('【金句】')))).toBe(true);
  expect(spec.blocks.some(b => b.runs.some(r => r.text.includes('【疑问】')))).toBe(true);
 });

 it('多条记录合集卡按上限截断并过滤内部元数据注释', () => {
  const rows: RecordEntry[] = Array.from({ length: 35 }, (_, i) => ({
   path: 'Daily/2026-12-25.md',
   date: '2026-12-25',
   time: `${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00`,
   heading: `h${i}`,
   text: `第 ${i + 1} 条想法 <!-- wb:star -->`,
   line: i,
   lastLine: i,
   version: `v${i}`,
  }));
  const spec = buildRecordCollectionShareCard(rows, { path: 'Daily/2026-12-25.md', title: '专题合集' });
  expect(spec.recordSensitive).toBe(true);
  expect(spec.blocks.filter(b => b.kind === 'heading')).toHaveLength(COLLECTION_SHARE_LIMIT);
  const allText = spec.blocks.flatMap(b => b.runs.map(r => r.text)).join('\n');
  expect(allText).not.toContain('wb:star');
  expect(allText).toContain('展示前 30 条');
 });
});

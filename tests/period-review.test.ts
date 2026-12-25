import { describe, expect, it, vi } from 'vitest';
import { HomeDataService } from '../src/data-service';
import type { RecordEntry } from '../src/record-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import { goalRangeMetricStats } from '../src/workbench/goal-checkins';
import type { LongTermGoal } from '../src/workbench/long-term-goals';
import { scanWorkbench } from '../src/workbench/parse';
import { PeriodNoteService, formatPeriodFilename, type PeriodNoteConfig } from '../src/workbench/period-notes';
import { buildPeriodSummary, formatPeriodMarkdown, periodBounds } from '../src/workbench/period-review';

function createStore(initial: Record<string, string> = {}) {
 const files = new Map<string, string>(Object.entries(initial));
 const folders = new Set<string>(['Daily', 'Notes', 'Periodic']);
 for (const path of files.keys()) {
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/'));
 }
 const store: SafeStore = {
  async children(scope) {
   const prefix = scope ? scope + '/' : '';
   const out: Array<{ path: string; folder: boolean }> = [];
   const seen = new Set<string>();
   for (const dir of folders) {
    if (!dir.startsWith(prefix) || dir === scope) continue;
    const seg = dir.slice(prefix.length).split('/')[0];
    const p = prefix + seg;
    if (!seen.has(p)) { seen.add(p); out.push({ path: p, folder: true }); }
   }
   for (const file of files.keys()) {
    if (!file.startsWith(prefix)) continue;
    const rest = file.slice(prefix.length);
    const seg = rest.split('/')[0];
    const p = prefix + seg;
    if (!seen.has(p)) { seen.add(p); out.push({ path: p, folder: rest.includes('/') }); }
   }
   return out;
  },
  async stat(path) {
   if (files.has(path)) return { path, folder: false };
   if (folders.has(path)) return { path, folder: true };
   return null;
  },
  async metadata() { return {}; },
  async read(path) {
   const val = files.get(path);
   if (val === undefined) throw new Error('missing: ' + path);
   return val;
  },
  async process(path, transform) {
   const val = files.get(path);
   if (val === undefined) throw new Error('missing: ' + path);
   const next = transform(val);
   files.set(path, next);
   return next;
  },
  async create(path, text) {
   if (files.has(path)) throw new Error('exists: ' + path);
   files.set(path, text);
  },
  async trash(path) {
   files.delete(path);
  },
  async mkdir(path) {
   folders.add(path);
  },
 };
 return { store, files, folders };
}

function goalFixture(overrides: Partial<LongTermGoal> = {}): LongTermGoal {
 return {
  path: 'Notes/长期目标/阅读.md',
  title: '阅读',
  status: 'active',
  pending: 0,
  doing: 0,
  done: 0,
  total: 0,
  version: '',
  pinned: false,
  reviews: [],
  completedDates: [],
  taskDates: [],
  checkinEnabled: true,
  checkins: [],
  ...overrides,
 };
}

describe('periodBounds 与 goalRangeMetricStats', () => {
 it('计算本周、历史周、跨年 ISO 周、闰年二月及未来日期钳位', () => {
  const curWeek = periodBounds('week', '2026-12-25', '2026-12-25', 'zh');
  expect(curWeek.from).toBe('2026-12-21');
  expect(curWeek.to).toBe('2026-12-25');
  expect(curWeek.periodEnd).toBe('2026-12-27');
  expect(curWeek.isCurrent).toBe(true);
  expect(curWeek.canNext).toBe(false);
  expect(curWeek.nextAnchor).toBeNull();
  expect(curWeek.key).toBe('2026-W52');

  const prevWeek = periodBounds('week', curWeek.prevAnchor, '2026-12-25', 'zh');
  expect(prevWeek.from).toBe('2026-12-14');
  expect(prevWeek.to).toBe('2026-12-20');
  expect(prevWeek.isCurrent).toBe(false);
  expect(prevWeek.canNext).toBe(true);
  expect(prevWeek.nextAnchor).toBe('2026-12-21');

  const futureClamped = periodBounds('week', '2027-01-10', '2026-12-25', 'zh');
  expect(futureClamped.from).toBe('2026-12-21');
  expect(futureClamped.isCurrent).toBe(true);

  const leapFeb = periodBounds('month', '2024-02-10', '2026-12-25', 'zh');
  expect(leapFeb.from).toBe('2024-02-01');
  expect(leapFeb.periodEnd).toBe('2024-02-29');
  expect(leapFeb.to).toBe('2024-02-29');
  expect(leapFeb.prevAnchor).toBe('2024-01-01');
  expect(leapFeb.nextAnchor).toBe('2024-03-01');

  const curYear = periodBounds('year', '2026-06-15', '2026-12-25', 'zh');
  expect(curYear.from).toBe('2026-01-01');
  expect(curYear.to).toBe('2026-12-25');
  expect(curYear.periodEnd).toBe('2026-12-31');
  expect(curYear.canNext).toBe(false);
  expect(curYear.prevAnchor).toBe('2025-01-01');

  const crossYear = periodBounds('week', '2025-12-31', '2026-12-25', 'en');
  expect(crossYear.isoYear).toBe(2026);
  expect(crossYear.isoWeek).toBe(1);
  expect(crossYear.key).toBe('2026-W01');
 });

 it('goalRangeMetricStats 仅统计区间内记录且按指标汇总', () => {
  const metric = { name: '时长', unit: '分钟' };
  const stats = goalRangeMetricStats([
   { date: '2026-11-30', metric: { ...metric, value: 90 } },
   { date: '2026-12-01', metric: { ...metric, value: 30 } },
   { date: '2026-12-01', metric: { ...metric, value: 20 } },
   { date: '2026-12-05' },
   { date: '2026-12-10', metric: { name: '页数', unit: '页', value: 15 } },
   { date: '2026-12-28', metric: { ...metric, value: 40 } },
  ], '2026-12-01', '2026-12-25', metric);
  expect(stats.days).toBe(3);
  expect(stats.count).toBe(4);
  expect(stats.sum).toBe(50);
  expect(stats.filledCount).toBe(2);
  expect(stats.missingCount).toBe(2);
  expect(stats.otherGroups).toHaveLength(1);
 });
});

describe('buildPeriodSummary 与 formatPeriodMarkdown', () => {
 it('准确聚合上一周、月度配额、年度热力图、季度主题演变、里程碑及排除目录', async () => {
  const { store } = createStore({
   'Notes/主题A.md': '# 主题A',
   'Notes/主题B.md': '# 主题B',
   'Notes/Excluded.md': 'secret',
  });
  const settings = defaultSettings();
  settings.policy.excludePaths = ['Notes/Excluded.md', 'Private'];
  const data = new HomeDataService(store, settings);
  await data.ensureLinkCandidates();

  const tasks = [
   ...scanWorkbench('## 工作台\n### 工作\n- [x] 上周完成任务 ✅ 2026-12-16 <!-- wb:id=w1 -->\n- [x] 本月早期完成 ✅ 2026-12-03 <!-- wb:id=m1 -->\n- [x] 第一季度完成 ✅ 2026-02-10 <!-- wb:id=y1 -->\n', 'Daily/2026-12-16.md').items,
  ];
  const records: RecordEntry[] = [
   { path: 'Daily/2026-02-10.md', date: '2026-02-10', time: '09:00:00', heading: '09:00:00', text: '[[主题A]] #spring 思考', line: 1, lastLine: 2, version: 'r1', starred: true },
   { path: 'Daily/2026-12-02.md', date: '2026-12-02', time: '10:00:00', heading: '10:00:00', text: '[[主题B]] #winter 总结', line: 1, lastLine: 2, version: 'r2' },
   { path: 'Daily/2026-12-15.md', date: '2026-12-15', time: '10:00:00', heading: '10:00:00', text: '[[主题B]] #weekly 上周记录', line: 1, lastLine: 2, version: 'r3', starred: true },
   { path: 'Daily/2026-12-16.md', date: '2026-12-16', time: '11:00:00', heading: '11:00:00', text: '连续第二天活跃', line: 1, lastLine: 2, version: 'r4' },
   { path: 'Private/secret.md', date: '2026-12-16', time: '12:00:00', heading: '12:00:00', text: '绝不可泄露', line: 1, lastLine: 2, version: 'r5', starred: true },
  ];
  const activeGoal = goalFixture({
   metric: { name: '时长', unit: '分钟' },
   plan: { cadence: 'monthly', kind: 'days', target: 4, since: '2026-12-01' },
   checkins: [
    { path: 'Notes/长期目标/阅读.md', line: 1, fingerprint: 'a', version: '', date: '2026-12-02', note: '', metric: { name: '时长', unit: '分钟', value: 30 } },
    { path: 'Notes/长期目标/阅读.md', line: 2, fingerprint: 'b', version: '', date: '2026-12-15', note: '', metric: { name: '时长', unit: '分钟', value: 45 } },
   ],
   completedDates: ['2026-12-16'],
  });
  const achievedGoal = goalFixture({
   path: 'Notes/长期目标/上线.md',
   title: '上线',
   status: 'completed',
   closedOn: '2026-12-18',
   completedDates: ['2026-12-18'],
  });
  const futurePlanGoal = goalFixture({
   path: 'Notes/长期目标/明年计划.md',
   title: '明年计划',
   plan: { cadence: 'monthly', kind: 'days', target: 5, since: '2027-01-01' },
   checkins: [{ path: 'Notes/长期目标/明年计划.md', line: 1, fingerprint: 'c', version: '', date: '2026-12-02', note: '' }],
  });

  const lastWeek = buildPeriodSummary({
   period: 'week', anchorDate: '2026-12-16', today: '2026-12-25',
   tasks, records, goals: [activeGoal, achievedGoal, futurePlanGoal], staleDays: 14, data,
  });
  expect(lastWeek.isCurrent).toBe(false);
  expect(lastWeek.recordCount).toBe(2);
  expect(lastWeek.completed.map(t => t.id)).toEqual(['w1']);
  expect(lastWeek.achievedMilestones.map(g => g.title)).toEqual(['上线']);
  expect(lastWeek.pendingFocus).toEqual([]);
  expect(lastWeek.stale).toEqual([]);

  const month = buildPeriodSummary({
   period: 'month', anchorDate: '2026-12-25', today: '2026-12-25',
   tasks, records, goals: [activeGoal, achievedGoal, futurePlanGoal], staleDays: 14, data,
  });
  expect(month.recordCount).toBe(3);
  expect(month.activeDays).toBe(3);
  expect(month.heatmap).toHaveLength(31);
  expect(month.heatmap.filter(c => c.future)).toHaveLength(6);
  const readingItem = month.goals.find(g => g.goal.title === '阅读')!;
  expect(readingItem.planEvaluation?.applicable).toBe(true);
  expect(readingItem.planEvaluation?.actual).toBe(2);
  expect(readingItem.planEvaluation?.percent).toBe(50);
  const futureItem = month.goals.find(g => g.goal.title === '明年计划')!;
  expect(futureItem.planEvaluation?.pending).toBe(true);
  expect(futureItem.planEvaluation?.applicable).toBe(false);

  const year = buildPeriodSummary({
   period: 'year', anchorDate: '2026-12-25', today: '2026-12-25',
   tasks, records, goals: [activeGoal, achievedGoal], staleDays: 14, data,
  });
  expect(year.heatmap).toHaveLength(365);
  expect(year.monthlyBreakdown).toHaveLength(12);
  expect(year.topicEvolution[0].tags[0]?.[0]).toBe('#spring');
  expect(year.topicEvolution[3].notes[0]?.[0]).toBe('Notes/主题B.md');
  expect(year.longestActiveDayStreak).toBe(2);
  expect(year.longestActiveWeekStreak).toBe(1);
  expect(year.highlightRecords.every(r => !r.path.startsWith('Private/'))).toBe(true);

  const sectionMd = formatPeriodMarkdown(year, r => r.title, { forSection: true, includeHighlights: false });
  expect(sectionMd.startsWith('### 年度回望')).toBe(true);
  expect(sectionMd).toContain('#### 已达成目标里程碑');
  expect(sectionMd).not.toMatch(/^## /m);
  expect(sectionMd).not.toContain('年度高光记录');
 });

 it('聚合日常任务与目标任务的专注时长并过滤排除目录与越界日期', async () => {
  const { store } = createStore({ 'Notes/Excluded.md': 'secret' });
  const settings = defaultSettings();
  settings.policy.excludePaths = ['Notes/Excluded.md', 'Private'];
  const data = new HomeDataService(store, settings);

  const tasks = scanWorkbench(
   '## 工作台\n### 工作\n- [ ] 写稿 <!-- wb:spent=+100,2026-12-20:20,2026-12-25:45 --> <!-- wb:id=s1 -->\n',
   'Daily/2026-12-25.md',
  ).items;
  const blockedTasks = scanWorkbench(
   '## 工作台\n### 工作\n- [ ] 隐私任务 <!-- wb:spent=2026-12-25:999 --> <!-- wb:id=s2 -->\n',
   'Private/secret.md',
  ).items;
  const goalTasks = scanWorkbench(
   '## 任务\n- [ ] 阅读第三章 <!-- wb:spent=2026-12-25:30 --> <!-- wb:id=g1 -->\n',
   'Notes/长期目标/阅读.md',
   { heading: '任务' },
  ).items;
  const goal = goalFixture({ tasks: goalTasks });
  const summary = buildPeriodSummary({
   period: 'week', anchorDate: '2026-12-25', today: '2026-12-25',
   tasks: [...tasks, ...blockedTasks], records: [], goals: [goal], staleDays: 14, data,
  });
  expect(summary.spentMinutes).toBe(75);
  expect(summary.spentDays).toBe(1);
  expect(summary.spentBySource).toEqual([
   { label: '工作', minutes: 45, kind: 'list' },
   { label: '阅读', minutes: 30, kind: 'goal' },
  ]);
  const md = formatPeriodMarkdown(summary, r => r.title);
  expect(md).toContain('专注投入：1 小时 15 分（1 天）');
  expect(md).toContain('专注去向：工作 45m / 阅读 30m');

  const emptySummary = buildPeriodSummary({
   period: 'week', anchorDate: '2026-12-10', today: '2026-12-25',
   tasks, records: [], goals: [goal], staleDays: 14, data,
  });
  expect(emptySummary.spentMinutes).toBe(0);
  expect(formatPeriodMarkdown(emptySummary, r => r.title)).not.toContain('专注投入');
 });

 it('千条记录聚合完全走内存快照，零磁盘读取', async () => {
  const { store } = createStore({});
  const data = new HomeDataService(store, defaultSettings());
  const readSpy = vi.spyOn(data, 'read');
  const records: RecordEntry[] = Array.from({ length: 1200 }, (_, i) => {
   const month = String((i % 12) + 1).padStart(2, '0');
   const day = String((i % 28) + 1).padStart(2, '0');
   return {
    path: `Daily/2026-${month}-${day}.md`,
    date: `2026-${month}-${day}`,
    time: '09:00:00',
    heading: '09:00:00',
    text: `记录 ${i} #perf`,
    line: 1,
    lastLine: 2,
    version: `v${i}`,
   };
  });
  const year = buildPeriodSummary({
   period: 'year', anchorDate: '2026-12-31', today: '2026-12-31',
   tasks: [], records, goals: [], staleDays: 14, data,
  });
  expect(year.recordCount).toBe(1200);
  expect(readSpy).toHaveBeenCalledTimes(0);
 });
});

describe('PeriodNoteService', () => {
 it('支持手动单篇、手动目录、Periodic Notes 探测与默认目录回退', async () => {
  const { store } = createStore({ 'Periodic/Weekly/2026-W52.md': '# 周记\n' });
  const settings = defaultSettings();
  settings.distill.defaultFolder = 'Notes';
  settings.policy.excludePaths = ['Notes/qa-excluded.md'];
  const data = new HomeDataService(store, settings);

  let mockPeriodic: PeriodNoteConfig | null = { mode: 'folder', path: 'Periodic/Weekly', format: 'gggg-[W]ww', source: 'periodic' };
  const service = new PeriodNoteService(data, {
   config: (period, override) => {
    if (override.folder) {
     return /\.md$/i.test(override.folder)
      ? { mode: 'file', path: override.folder, format: '', source: 'manual' }
      : { mode: 'folder', path: override.folder, format: override.format || 'YYYY-MM', source: 'manual' };
    }
    return period === 'week' ? mockPeriodic : null;
   },
  });

  const fromPeriodic = await service.resolveTarget('week', '2026-12-25', settings);
  expect(fromPeriodic).toEqual({
   path: 'Periodic/Weekly/2026-W52.md',
   heading: '周期复盘',
   source: 'periodic',
   exists: true,
   allowed: true,
  });

  mockPeriodic = null;
  const fallback = await service.resolveTarget('month', '2026-12-25', settings);
  expect(fallback.path).toBe('Notes/2026-12.md');
  expect(fallback.source).toBe('default');

  settings.periodNotes.yearly = { folder: 'Reviews/我的年记.md', format: '', template: '' };
  const singleFile = await service.resolveTarget('year', '2026-12-25', settings);
  expect(singleFile.path).toBe('Reviews/我的年记.md');
  expect(singleFile.source).toBe('manual');
  expect(formatPeriodFilename('2026-12-25', 'gggg-[W]ww')).toBe('2026-W52');
 });

 it('安全追加保留正文并支持撤销，拦截冲突修改、排除路径与越权模板，且串行化并发写入', async () => {
  const { store, files } = createStore({
   'Periodic/2026-12.md': '# 十二月\n\n手写正文必须原样保留。\n',
   'Templates/Period.md': '# {{title}}\n\n创建日期：{{date:YYYY-MM-DD}}\n',
   'Private/tpl.md': 'secret',
   'Notes/qa-excluded.md': 'blocked',
  });
  const settings = defaultSettings();
  settings.policy.excludePaths = ['Notes/qa-excluded.md', 'Private'];
  const data = new HomeDataService(store, settings);
  const service = new PeriodNoteService(data, { config: () => null });

  const appended = await service.writeReview({
   path: 'Periodic/2026-12.md',
   heading: '周期复盘',
   content: '### 月度回望\n- 完成 5 项',
   anchorDate: '2026-12-25',
  });
  expect(appended.created).toBe(false);
  expect(files.get('Periodic/2026-12.md')).toContain('手写正文必须原样保留。');
  expect(files.get('Periodic/2026-12.md')).toContain('## 周期复盘');
  await appended.undo();
  expect(files.get('Periodic/2026-12.md')).toBe('# 十二月\n\n手写正文必须原样保留。\n');

  const created = await service.writeReview({
   path: 'Reviews/2026.md',
   heading: '周期复盘',
   content: '### 年度回望\n- 活跃 100 天',
   template: 'Templates/Period.md',
   anchorDate: '2026-12-25',
  });
  expect(created.created).toBe(true);
  expect(files.get('Reviews/2026.md')).toContain('# 2026\n\n创建日期：2026-12-25');
  await created.undo();
  expect(files.has('Reviews/2026.md')).toBe(false);

  await expect(service.writeReview({
   path: 'Notes/qa-excluded.md', heading: '周期复盘', content: 'x', anchorDate: '2026-12-25',
  })).rejects.toThrow();
  await expect(service.writeReview({
   path: '../Private/out.md', heading: '周期复盘', content: 'x', anchorDate: '2026-12-25',
  })).rejects.toThrow();
  await expect(service.writeReview({
   path: 'Reviews/blocked-tpl.md', heading: '周期复盘', content: 'x', template: 'Private/tpl.md', anchorDate: '2026-12-25',
  })).rejects.toThrow();

  await Promise.all([
   service.writeReview({ path: 'Periodic/2026-12.md', heading: '周期复盘', content: '条目 A', anchorDate: '2026-12-25' }),
   service.writeReview({ path: 'Periodic/2026-12.md', heading: '周期复盘', content: '条目 B', anchorDate: '2026-12-25' }),
  ]);
  const combined = files.get('Periodic/2026-12.md')!;
  expect(combined).toContain('条目 A');
  expect(combined).toContain('条目 B');
 });
});

import { describe, expect, it, vi } from 'vitest';
import { CaptureService, localCalendar, type CalendarParts } from '../src/capture-service';
import { HomeDataService } from '../src/data-service';
import {
 MAX_PROTOCOL_CHECKIN_NOTE,
 MAX_PROTOCOL_COMMENT,
 MAX_PROTOCOL_HEADING,
 MAX_PROTOCOL_QUOTE,
 MAX_PROTOCOL_RECORD_TEXT,
 MAX_PROTOCOL_TASK_NOTE,
 MAX_PROTOCOL_TASK_TITLE,
 PROTOCOL_ACTION,
 PROTOCOL_OPEN_VIEWS,
 ProtocolDispatcher,
 parseProtocolParams,
 parseProtocolUrl,
 sanitizeMultilineText,
 sanitizeSingleLineText,
 stripForgedComments,
 type ProtocolOpenView,
} from '../src/protocol';
import { RecordService } from '../src/record-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import { DEFAULT_GOAL_FOLDER, LongTermGoals } from '../src/workbench/long-term-goals';
import { WorkbenchService } from '../src/workbench/service';

const NOW = new Date('2026-12-25T09:30:15.000Z');
const TODAY = '2026-12-25';
const DAILY_PATH = 'Daily/2026-12-25.md';

function formatParts(parts: CalendarParts, format: string): string {
 return format
  .replace(/YYYY/g, parts.year)
  .replace(/MM/g, parts.month)
  .replace(/DD/g, parts.day)
  .replace(/HH/g, parts.hour)
  .replace(/mm/g, parts.minute)
  .replace(/ss/g, parts.second);
}

function createHarness(initialFiles: Record<string, string> = {}, options?: { enabled?: boolean; template?: string; excludePaths?: string[] }) {
 const files = new Map<string, string>(Object.entries(initialFiles));
 const folders = new Set<string>(['Daily', 'Notes', DEFAULT_GOAL_FOLDER]);
 for (const path of files.keys()) {
  const segments = path.split('/');
  for (let i = 1; i < segments.length; i++) folders.add(segments.slice(0, i).join('/'));
 }
 const notifications: string[] = [];
 const afterWrites: Array<{ op: string; path: string; silent: boolean }> = [];
 const openedViews: Array<{ view: ProtocolOpenView; date?: string }> = [];
 let enabled = options?.enabled ?? true;
 let idSeq = 0;

 const store: SafeStore = {
  async children(scope) {
   const prefix = scope ? scope + '/' : '';
   const out: Array<{ path: string; folder: boolean }> = [];
   const seen = new Set<string>();
   for (const dir of folders) {
    if (!dir.startsWith(prefix) || dir === scope) continue;
    const rest = dir.slice(prefix.length);
    const seg = rest.split('/')[0];
    const childPath = prefix + seg;
    if (!seen.has(childPath)) {
     seen.add(childPath);
     out.push({ path: childPath, folder: true });
    }
   }
   for (const file of files.keys()) {
    if (!file.startsWith(prefix)) continue;
    const rest = file.slice(prefix.length);
    const seg = rest.split('/')[0];
    const childPath = prefix + seg;
    if (!seen.has(childPath)) {
     seen.add(childPath);
     out.push({ path: childPath, folder: rest.includes('/') });
    }
   }
   return out;
  },
  async stat(path) {
   if (files.has(path)) return { path, folder: false };
   if (folders.has(path)) return { path, folder: true };
   return null;
  },
  async metadata() {
   return {};
  },
  async read(path) {
   const content = files.get(path);
   if (content === undefined) throw new Error('missing: ' + path);
   return content;
  },
  async process(path, transform) {
   const current = files.get(path);
   if (current === undefined) throw new Error('missing: ' + path);
   const next = transform(current);
   files.set(path, next);
   return next;
  },
  async create(path, text) {
   if (files.has(path)) throw new Error('exists: ' + path);
   files.set(path, text);
  },
  async mkdir(path) {
   folders.add(path);
  },
 };

 const settings = defaultSettings();
 settings.policy.excludePaths = options?.excludePaths ?? ['Notes/Excluded.md'];
 const data = new HomeDataService(store, settings);
 const isDaily = (relative: string, format: string) =>
  format === 'YYYY-MM-DD' && /^\d{4}-\d{2}-\d{2}\.md$/.test(relative);

 const capture = new CaptureService(data, {
  now: () => NOW,
  format: formatParts,
  daily: () => ({
   folder: { kind: 'folder', path: 'Daily' },
   format: 'YYYY-MM-DD',
   ...(options?.template ? { template: { kind: 'note', path: options.template } } : {}),
   source: 'manual',
  }),
 });

 const records = new RecordService(data, capture, {
  isDaily,
  date: (relative, format) => (isDaily(relative, format) ? relative.slice(0, 10) : null),
 });

 const workbench = new WorkbenchService(data, capture, {
  id: () => `wb-test-${++idSeq}`,
  isDaily,
 });

 const goals = new LongTermGoals(
  data,
  {
   parse: source => {
    const out: Record<string, unknown> = {};
    for (const line of source.trim().split(/\r?\n/)) {
     const idx = line.indexOf(': ');
     if (idx < 0) continue;
     const key = line.slice(0, idx).trim();
     const val = line.slice(idx + 2).trim();
     out[key] = val === 'true' ? true : val === 'false' ? false : val;
    }
    return out;
   },
   stringify: props => Object.entries(props).map(([k, v]) => `${k}: ${String(v)}`).join('\n'),
  },
  path => workbench.isDaily(path),
  () => '打卡',
 );

 const dispatcher = new ProtocolDispatcher({
  enabled: () => enabled,
  now: () => NOW,
  defaultList: () => '工作',
  data,
  capture,
  records,
  workbench,
  goals,
  goalTasks: path => new WorkbenchService(data, capture, workbench.environment, goals.taskFile(path)),
  openView: async (view, date) => {
   openedViews.push({ view, ...(date ? { date } : {}) });
  },
  afterWrite: async (op, path, silent) => {
   afterWrites.push({ op, path, silent });
  },
  notify: message => {
   notifications.push(message);
  },
 });

 return {
  files,
  notifications,
  afterWrites,
  openedViews,
  dispatcher,
  setEnabled: (value: boolean) => { enabled = value; },
 };
}

describe('protocol 净化与 URL 解析', () => {
 it('清除伪造 HTML 注释、嵌套注释和控制字符', () => {
  expect(stripForgedComments('正文 <!-- wb:id=fake --> <!-- wb:star -->')).toBe('正文  ');
  expect(stripForgedComments('a<!<!-- -->-->b')).toBe('ab');
  expect(stripForgedComments('x<!-- 残片 -->y<!-- 孤立 -->z-->w<!--t')).toBe('xyzwt');
  expect(sanitizeMultilineText('第一行\u0000\u0007\r\n第二行\t内容<!-- wb:id=1 -->\u2028')).toBe('第一行\n第二行\t内容');
  expect(sanitizeSingleLineText('标题\r\n换行\t制表\u001f<!-- wb:focus -->\u2029  末尾 ')).toBe('标题 换行 制表 末尾');
 });

 it('parseProtocolUrl 支持合法中文 UTF-8 参数、去 fragment、无值布尔标志与保留字面 +', () => {
  const res = parseProtocolUrl('obsidian://daily-workbench/?op=record&text=C%2B%2B%20%E4%B8%AD%E6%96%87&silent#section');
  expect(res).toEqual({
   ok: true,
   params: {
    action: PROTOCOL_ACTION,
    op: 'record',
    text: 'C++ 中文',
    silent: 'true',
   },
  });
  expect(parseProtocolUrl('obsidian://daily-workbench?')).toEqual({
   ok: true,
   params: { action: PROTOCOL_ACTION },
  });
 });

 it('parseProtocolUrl 拒绝错误协议、错误主机与非法百分号编码', () => {
  expect(parseProtocolUrl('https://daily-workbench?op=open').ok).toBe(false);
  expect(parseProtocolUrl('obsidian://other-plugin?op=open').ok).toBe(false);
  expect(parseProtocolUrl('obsidian://daily-workbench/extra?op=open').ok).toBe(false);
  expect(parseProtocolUrl('obsidian://daily-workbench?op=record&text=%E0%A4%A').ok).toBe(false);
  expect(parseProtocolUrl('obsidian://daily-workbench?op=record&text=%ZZ').ok).toBe(false);
 });
});

describe('parseProtocolParams 参数校验', () => {
 it('识别 op、兼容直接传入 action、拒绝带写入参数却缺失 op 的请求，并默认 open', () => {
  expect(parseProtocolParams({})).toEqual({ ok: true, command: { op: 'open', view: 'dual' } });
  expect(parseProtocolParams({ action: PROTOCOL_ACTION, view: 'goals' })).toEqual({ ok: true, command: { op: 'open', view: 'goals' } });
  expect(parseProtocolParams({ action: 'record', text: '直接调用' })).toEqual({
   ok: true,
   command: { op: 'record', text: '直接调用', tags: [], silent: false },
  });
  const missingOp = parseProtocolParams({ action: PROTOCOL_ACTION, text: '忘了写 op' });
  expect(missingOp.ok).toBe(false);
  if (!missingOp.ok) expect(missingOp.error).toContain('op=');
  expect(parseProtocolParams({ op: 'unknown' }).ok).toBe(false);
  expect(parseProtocolParams(null as never).ok).toBe(false);
  expect(parseProtocolParams({ op: 'open', view: 123 as never }).ok).toBe(false);
 });

 it('校验 open 的全部 10 个视图及日期', () => {
  for (const view of PROTOCOL_OPEN_VIEWS) {
   expect(parseProtocolParams({ op: 'open', view, date: TODAY })).toEqual({
    ok: true,
    command: { op: 'open', view, date: TODAY },
   });
  }
  expect(PROTOCOL_OPEN_VIEWS).toContain('monthly');
  expect(PROTOCOL_OPEN_VIEWS).toContain('yearly');
  expect(parseProtocolParams({ op: 'open', view: 'bad-view' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'open', view: 'records', date: '2026-02-30' }).ok).toBe(false);
 });

 it('校验 record 字段上限、空值、标签、日期、布尔值与非法路径', () => {
  expect(parseProtocolParams({ op: 'record', text: '内容', tags: '#灵感, 产品 灵感', note: 'Notes/文章.md', date: '2026-12-20', silent: '1' })).toEqual({
   ok: true,
   command: { op: 'record', text: '内容', tags: ['#灵感', '#产品'], note: 'Notes/文章.md', date: '2026-12-20', silent: true },
  });
  expect(parseProtocolParams({ op: 'record', text: '<!-- wb:id=fake -->' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'record', text: 'a'.repeat(MAX_PROTOCOL_RECORD_TEXT + 1) }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'record', text: 'ok', tags: '12345' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'record', text: 'ok', silent: 'maybe' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'record', text: 'ok', date: 'bad' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'record', text: 'ok', note: '../Private/a.md' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'record', text: 'ok', note: '/abs/a.md' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'record', text: 'ok', note: 'C:/secret.md' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'record', text: 'ok', note: 'Notes/a\u0000.md' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'record', text: 'ok', note: '<!-- -->' }).ok).toBe(false);
 });

 it('校验 task 双日期、优先级（中英）、互斥 list/goal、focus 与长度上限', () => {
  expect(parseProtocolParams({
   op: 'task',
   title: '写报告 <!-- wb:id=x -->',
   goal: '写作计划',
   due: '2026-12-30',
   scheduled: '2026-12-26',
   priority: '高',
   focus: 'true',
   note: '备注 <!-- wb:pin -->',
   silent: 'yes',
  })).toEqual({
   ok: true,
   command: {
    op: 'task',
    title: '写报告',
    goal: '写作计划',
    due: '2026-12-30',
    scheduled: '2026-12-26',
    priority: 'high',
    focus: true,
    note: '备注',
    silent: true,
   },
  });
  expect(parseProtocolParams({ op: 'task', title: '任务', list: '工作', priority: 'LOW', focus: 'no', silent: 'false' })).toEqual({
   ok: true,
   command: { op: 'task', title: '任务', list: '工作', priority: 'low', focus: false, note: '', silent: false },
  });
  expect(parseProtocolParams({ op: 'task', title: '任务', list: '工作', goal: '目标' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'task', title: '' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'task', title: 'x'.repeat(MAX_PROTOCOL_TASK_TITLE + 1) }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'task', title: 'x', note: 'n'.repeat(MAX_PROTOCOL_TASK_NOTE + 1) }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'task', title: 'x', list: '###' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'task', title: 'x', goal: '../x.md' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'task', title: 'x', due: '2026-13-01' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'task', title: 'x', scheduled: '2026-02-29' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'task', title: 'x', priority: 'urgent' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'task', title: 'x', focus: '2' }).ok).toBe(false);
 });

 it('校验 checkin 与 annotate 参数边界', () => {
  expect(parseProtocolParams({ op: 'checkin', goal: '阅读', value: '30', note: '第三章', date: '2026-12-24' })).toEqual({
   ok: true,
   command: { op: 'checkin', goal: '阅读', value: 30, note: '第三章', date: '2026-12-24', silent: false },
  });
  expect(parseProtocolParams({ op: 'checkin', goal: '' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'checkin', goal: '../Private/g.md' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'checkin', goal: '阅读', value: '0' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'checkin', goal: '阅读', value: '-5' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'checkin', goal: '阅读', note: 'a'.repeat(MAX_PROTOCOL_CHECKIN_NOTE + 1) }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'checkin', goal: '阅读', date: '2026-99-01' }).ok).toBe(false);

  expect(parseProtocolParams({ op: 'annotate', note: 'Notes/书摘.md', quote: '金句', comment: '思考', heading: '第一章' })).toEqual({
   ok: true,
   command: { op: 'annotate', note: 'Notes/书摘.md', quote: '金句', comment: '思考', heading: '第一章', silent: false },
  });
  expect(parseProtocolParams({ op: 'annotate', note: '', quote: '金句' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'annotate', note: '../a.md', quote: '金句' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'annotate', note: 'Notes/a.md', quote: '<!-- wb:id=1 -->' }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'annotate', note: 'Notes/a.md', quote: 'q'.repeat(MAX_PROTOCOL_QUOTE + 1) }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'annotate', note: 'Notes/a.md', quote: 'q', comment: 'c'.repeat(MAX_PROTOCOL_COMMENT + 1) }).ok).toBe(false);
  expect(parseProtocolParams({ op: 'annotate', note: 'Notes/a.md', quote: 'q', heading: 'h'.repeat(MAX_PROTOCOL_HEADING + 1) }).ok).toBe(false);
 });
});

describe('ProtocolDispatcher 执行与防线', () => {
 it('总开关关闭时拒绝所有写入且零改动，但允许 op=open', async () => {
  const h = createHarness({ [DAILY_PATH]: '## 记录\n' }, { enabled: false });
  for (const params of [
   { action: PROTOCOL_ACTION, op: 'record', text: '被拒记录' },
   { action: PROTOCOL_ACTION, op: 'task', title: '被拒任务' },
   { action: PROTOCOL_ACTION, op: 'checkin', goal: '阅读' },
   { action: PROTOCOL_ACTION, op: 'annotate', note: 'Notes/文章.md', quote: '金句' },
  ]) {
   const res = await h.dispatcher.handle(params);
   expect(res.ok).toBe(false);
   expect(res.code).toBe('disabled');
  }
  expect(h.files.get(DAILY_PATH)).toBe('## 记录\n');
  const openRes = await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'open', view: 'tasks' });
  expect(openRes.ok).toBe(true);
  expect(h.openedViews).toEqual([{ view: 'tasks' }]);
  expect(h.notifications).toHaveLength(5);
 });

 it('record 写入今日/指定日期模板日记、补齐不重复双链与标签、兼容代码围栏且通知不泄露正文', async () => {
  const h = createHarness({
   'Notes/文章.md': '# 文章\n正文',
   'Notes/Excluded.md': '# 排除',
   'Notes/同名.md': 'a',
   'Daily/同名.md': 'b',
   'Notes/模板.md': '# {{date}}\n\n## 记录\n',
  }, { template: 'Notes/模板.md' });

  const secretBody = '绝密私房想法 <!-- wb:id=fake --> <!-- wb:star -->';
  const r1 = await h.dispatcher.handle({
   action: PROTOCOL_ACTION,
   op: 'record',
   text: secretBody,
   tags: '灵感,产品',
   note: 'Notes/文章.md',
   silent: '1',
  });
  expect(r1.ok).toBe(true);
  expect(h.files.get(DAILY_PATH)).toContain('绝密私房想法 [[文章]] #灵感 #产品');
  expect(h.files.get(DAILY_PATH)).not.toContain('wb:id=fake');
  expect(h.files.get(DAILY_PATH)).not.toContain('wb:star');
  expect(h.notifications.at(-1)).not.toContain('绝密私房想法');
  expect(h.afterWrites.at(-1)).toEqual({ op: 'record', path: DAILY_PATH, silent: true });

  const r2 = await h.dispatcher.handle({
   action: PROTOCOL_ACTION,
   op: 'record',
   text: '```ts\nconst x = 1;\n```',
   tags: 'code',
   date: '2026-12-20',
  });
  expect(r2.ok).toBe(true);
  const backdated = h.files.get('Daily/2026-12-20.md') ?? '';
  expect(backdated).toContain('# 2026-12-20');
  expect(backdated).toContain('```\n#code');

  const rDup = await h.dispatcher.handle({
   action: PROTOCOL_ACTION,
   op: 'record',
   text: '已带 [[文章]] #灵感',
   tags: '灵感,补充',
   note: 'Notes/文章.md',
  });
  expect(rDup.ok).toBe(true);
  expect(h.files.get(DAILY_PATH)).toContain('已带 [[文章]] #灵感 #补充');

  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'record', text: 'x', note: 'Private/secret.md' })).code).toBe('forbidden');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'record', text: 'x', note: 'Notes/secret.mdenc' })).code).toBe('forbidden');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'record', text: 'x', note: 'Notes/Excluded.md' })).code).toBe('forbidden');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'record', text: 'x', note: 'Notes/Missing.md' })).code).toBe('missing');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'record', text: 'x', note: '同名.md' })).code).toBe('conflict');
 });

 it('task 写入日常清单与进行中目标，并拦截归档/排除/同名目标', async () => {
  const h = createHarness({
   [DEFAULT_GOAL_FOLDER + '/写作计划.md']: '---\ntype: long-term-goal\nstatus: active\n---\n## 任务\n',
   [DEFAULT_GOAL_FOLDER + '/已归档.md']: '---\ntype: long-term-goal\nstatus: completed\n---\n## 任务\n',
   [DEFAULT_GOAL_FOLDER + '/Sub/写作计划.md']: '---\ntype: long-term-goal\nstatus: active\n---\n## 任务\n',
  });
  const dailyTask = await h.dispatcher.handle({
   action: PROTOCOL_ACTION,
   op: 'task',
   title: '整理周报',
   due: '2026-12-28',
   scheduled: '2026-12-26',
   priority: 'high',
   focus: '1',
   note: '来源会议',
  });
  expect(dailyTask.ok).toBe(true);
  expect(dailyTask.id).toMatch(/^wb-test-\d+$/);
  const dailyText = h.files.get(DAILY_PATH) ?? '';
  expect(dailyText).toContain('整理周报');
  expect(dailyText).toContain('⏫');
  expect(dailyText).toContain('⏳ 2026-12-26');
  expect(dailyText).toContain('📅 2026-12-28');
  expect(dailyText).toContain('<!-- wb:focus -->');
  expect(dailyText).toContain('> 来源会议');

  const goalTask = await h.dispatcher.handle({
   action: PROTOCOL_ACTION,
   op: 'task',
   title: '完成大纲',
   goal: DEFAULT_GOAL_FOLDER + '/写作计划.md',
   scheduled: '2026-12-25',
  });
  expect(goalTask.ok).toBe(true);
  expect(h.files.get(DEFAULT_GOAL_FOLDER + '/写作计划.md')).toContain('完成大纲');

  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'task', title: 'x', goal: '写作计划' })).code).toBe('conflict');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'task', title: 'x', goal: '已归档' })).code).toBe('conflict');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'task', title: 'x', goal: '不存在' })).code).toBe('missing');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'task', title: 'x', goal: 'Private/g.md' })).code).toBe('forbidden');
 });

 it('checkin 支持当期与补打及指标校验，拒绝未来日期、未开打卡与无指标数值', async () => {
  const h = createHarness({
   [DEFAULT_GOAL_FOLDER + '/阅读.md']: '---\ntype: long-term-goal\nstatus: active\ncheckin: true\nmetric: 时长\nunit: 分钟\n---\n## 打卡\n',
   [DEFAULT_GOAL_FOLDER + '/无指标.md']: '---\ntype: long-term-goal\nstatus: active\ncheckin: true\n---\n## 打卡\n',
   [DEFAULT_GOAL_FOLDER + '/未开启.md']: '---\ntype: long-term-goal\nstatus: active\n---\n## 打卡\n',
  });
  const okToday = await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'checkin', goal: '阅读', value: '30', note: '第三章' });
  expect(okToday.ok).toBe(true);
  const parts = localCalendar(NOW);
  expect(h.files.get(DEFAULT_GOAL_FOLDER + '/阅读.md')).toContain(`- ${TODAY} ${parts.hour}:${parts.minute} [时长:: 30 分钟] 第三章`);

  const okBack = await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'checkin', goal: '阅读', date: '2026-12-23', note: '补打' });
  expect(okBack.ok).toBe(true);
  expect(h.files.get(DEFAULT_GOAL_FOLDER + '/阅读.md')).toContain('- 2026-12-23 补打');

  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'checkin', goal: '阅读', date: '2026-12-26' })).code).toBe('invalid');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'checkin', goal: '无指标', value: '10' })).code).toBe('conflict');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'checkin', goal: '未开启' })).code).toBe('conflict');
 });

 it('annotate 生成无污染离岸批注且原文零改动，拒绝日记与受保护/非 Markdown 文件', async () => {
  const sourceContent = '# 第一章\n\n重复金句。\n\n这里还有一句重复金句，用于验证锚点上下文。\n';
  const h = createHarness({
   [DAILY_PATH]: '## 记录\n',
   'Notes/读书笔记.md': sourceContent,
   'Notes/raw.txt': 'plain text',
   'Notes/Excluded.md': '# 排除',
  });
  const res = await h.dispatcher.handle({
   action: PROTOCOL_ACTION,
   op: 'annotate',
   note: 'Notes/读书笔记.md',
   quote: '重复金句',
   comment: '非常隐私的读后感',
   heading: '第一章',
   silent: '1',
  });
  expect(res.ok).toBe(true);
  expect(h.files.get('Notes/读书笔记.md')).toBe(sourceContent);
  const diary = h.files.get(DAILY_PATH) ?? '';
  expect(diary).toContain('[[读书笔记#第一章]]');
  expect(diary).toContain('> 重复金句');
  expect(diary).toContain('非常隐私的读后感');
  expect(h.notifications.at(-1)).not.toContain('非常隐私的读后感');

  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'annotate', note: DAILY_PATH, quote: 'q' })).code).toBe('forbidden');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'annotate', note: 'Notes/raw.txt', quote: 'q' })).code).toBe('invalid');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'annotate', note: 'Private/a.md', quote: 'q' })).code).toBe('forbidden');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'annotate', note: 'Notes/a.mdenc', quote: 'q' })).code).toBe('forbidden');
  expect((await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'annotate', note: 'Notes/Excluded.md', quote: 'q' })).code).toBe('forbidden');
 });

 it('连续并发触发多条 record / task / checkin 零丢失、零覆盖且标题与 ID 唯一', async () => {
  const h = createHarness({
   [DEFAULT_GOAL_FOLDER + '/打卡.md']: '---\ntype: long-term-goal\nstatus: active\ncheckin: true\n---\n## 打卡\n',
  });
  const recordPromises = Array.from({ length: 6 }, (_, i) =>
   h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'record', text: `并发记录-${i}`, silent: '1' }),
  );
  const taskPromises = Array.from({ length: 5 }, (_, i) =>
   h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'task', title: `并发任务-${i}`, silent: '1' }),
  );
  const checkinPromises = Array.from({ length: 4 }, (_, i) =>
   h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'checkin', goal: '打卡', note: `并发打卡-${i}`, silent: '1' }),
  );
  const results = await Promise.all([...recordPromises, ...taskPromises, ...checkinPromises]);
  expect(results.every(r => r.ok)).toBe(true);

  const diary = h.files.get(DAILY_PATH) ?? '';
  for (let i = 0; i < 6; i++) expect(diary).toContain(`并发记录-${i}`);
  for (let i = 0; i < 5; i++) expect(diary).toContain(`并发任务-${i}`);
  const headings = [...diary.matchAll(/^### (\d{2}:\d{2}:\d{2})$/gm)].map(m => m[1]);
  expect(new Set(headings).size).toBe(6);
  const ids = [...diary.matchAll(/<!-- wb:id=([a-zA-Z0-9_-]+) -->/g)].map(m => m[1]);
  expect(new Set(ids).size).toBe(5);

  const goalText = h.files.get(DEFAULT_GOAL_FOLDER + '/打卡.md') ?? '';
  for (let i = 0; i < 4; i++) expect(goalText).toContain(`并发打卡-${i}`);
 });

 it('捕获底层异常并映射错误码', async () => {
  const h = createHarness({});
  vi.spyOn(h.dispatcher['host' as never] as { records: RecordService }, 'records', 'get').mockReturnValue({
   create: vi.fn(async () => { throw new Error('模拟磁盘失败'); }),
  } as unknown as RecordService);
  const res = await h.dispatcher.handle({ action: PROTOCOL_ACTION, op: 'record', text: '测试' });
  expect(res.ok).toBe(false);
  expect(res.code).toBe('failed');
  expect(res.message).toBe('模拟磁盘失败');
 });
});

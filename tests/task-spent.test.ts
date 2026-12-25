import { describe, expect, it } from 'vitest';
import { HomeDataService } from '../src/data-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import {
  SPENT_MAX_DATES,
  addTaskSpent,
  composeTask,
  foldTaskSpent,
  formatSpentDuration,
  formatTaskSpentComment,
  normalizeTaskLine,
  parseTaskSpent,
  setTaskSpentTotal,
  spentInRange,
  taskInlineContent,
  taskMetadata,
} from '../src/workbench/metadata';
import { scanWorkbench, subtreeSpentMinutes } from '../src/workbench/parse';
import { WorkbenchService } from '../src/workbench/service';

function makeStore(initial: Record<string, string>) {
  const files = new Map<string, string>(Object.entries(initial));
  const store: SafeStore = {
    async children(scope) {
      const prefix = scope ? scope + '/' : '';
      const out: Array<{ path: string; folder: boolean }> = [];
      const seen = new Set<string>();
      for (const path of files.keys()) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        const seg = rest.split('/')[0];
        const entry = prefix + seg;
        if (!seen.has(entry)) {
          seen.add(entry);
          out.push({ path: entry, folder: rest.includes('/') });
        }
      }
      return out;
    },
    async stat(path) {
      if (files.has(path)) return { path, folder: false };
      if ([...files.keys()].some(file => file.startsWith(path + '/'))) return { path, folder: true };
      return null;
    },
    async metadata() { return {}; },
    async read(path) {
      const value = files.get(path);
      if (value === undefined) throw Error('missing ' + path);
      return value;
    },
    async process(path, transform) {
      const value = files.get(path);
      if (value === undefined) throw Error('missing ' + path);
      const next = transform(value);
      files.set(path, next);
      return next;
    },
    async create(path, text) {
      files.set(path, text);
    },
    async mkdir() {},
  };
  return { store, files };
}

function makeService(initial: Record<string, string>, nowIso = '2026-12-25T10:00:00Z') {
  const { store, files } = makeStore(initial);
  const settings = defaultSettings();
  const data = new HomeDataService(store, settings);
  let seq = 1;
  const service = new WorkbenchService(
    data,
    {
      environment: {
        now: () => new Date(nowIso),
        daily: () => ({ folder: { kind: 'folder', path: 'Daily' }, format: 'YYYY-MM-DD', template: '' }) as never,
      },
      sections: () => ({ records: '记录', workbench: '工作台' }),
    } as never,
    {
      isDaily: (rel) => /^\d{4}-\d{2}-\d{2}\.md$/.test(rel),
      id: () => `wb-next-${seq++}`,
    },
  );
  return { service, files };
}

describe('wb:spent 元数据解析、折叠与格式化', () => {
  it('兼容手写纯数字、按日映射与前置折叠基数，忽略非法片段', () => {
    expect(parseTaskSpent('任务 <!-- wb:spent=45 --> <!-- wb:id=a -->')).toEqual({
      base: 45,
      byDate: {},
      total: 45,
    });
    expect(parseTaskSpent('任务 <!-- wb:spent=+120,2026-12-24:30,2026-12-25:25,bad:10,2026-02-30:15,2026-12-25:0 -->')).toEqual({
      base: 120,
      byDate: { '2026-12-24': 30, '2026-12-25': 25 },
      total: 175,
    });
    expect(parseTaskSpent('任务 <!-- wb:spent=0 -->')).toBeUndefined();
    expect(taskInlineContent('任务标题 <!-- wb:spent=2026-12-25:25 --> 📅 2026-12-25 <!-- wb:id=a -->')).toBe('任务标题');
  });

  it('超过 14 个日期自动将最早日期折叠进基数，扣减按当日优先并归零移除', () => {
    const byDate: Record<string, number> = {};
    for (let day = 1; day <= SPENT_MAX_DATES + 2; day++) {
      byDate[`2026-12-${String(day).padStart(2, '0')}`] = 10;
    }
    const folded = foldTaskSpent({ base: 5, byDate })!;
    expect(Object.keys(folded.byDate)).toHaveLength(SPENT_MAX_DATES);
    expect(folded.base).toBe(25);
    expect(folded.total).toBe(5 + (SPENT_MAX_DATES + 2) * 10);
    expect(formatTaskSpentComment(folded)).toMatch(/^<!-- wb:spent=\+25,2026-12-03:10,/);

    const added = addTaskSpent(undefined, '2026-12-25', 30)!;
    const added2 = addTaskSpent(added, '2026-12-24', 20)!;
    expect(added2.total).toBe(50);
    expect(spentInRange(added2, '2026-12-25', '2026-12-25')).toBe(30);
    expect(spentInRange(foldTaskSpent({ base: 99, byDate: { '2026-12-25': 15 } }), '2026-12-25', '2026-12-25')).toBe(15);

    const undone = addTaskSpent(added2, '2026-12-25', -30)!;
    expect(undone.byDate['2026-12-25']).toBeUndefined();
    expect(undone.byDate['2026-12-24']).toBe(20);
    expect(addTaskSpent(undone, '2026-12-24', -20)).toBeUndefined();

    expect(setTaskSpentTotal(added2, 80, '2026-12-25')?.total).toBe(80);
    expect(setTaskSpentTotal(added2, 10, '2026-12-25')?.total).toBe(10);
    expect(setTaskSpentTotal(added2, 0, '2026-12-25')).toBeUndefined();
  });

  it('格式化时长、normalizeTaskLine 与 composeTask 共存及子树时长聚合', () => {
    expect(formatSpentDuration(45, 'zh')).toBe('45 分钟');
    expect(formatSpentDuration(60, 'zh')).toBe('1 小时');
    expect(formatSpentDuration(75, 'zh')).toBe('1 小时 15 分');
    expect(formatSpentDuration(75, 'zh', true)).toBe('1h 15m');
    expect(formatSpentDuration(45, 'en')).toBe('45 min');
    expect(formatSpentDuration(120, 'en')).toBe('2h');

    const line = '- [ ] 写文档 📅 2026-12-26 <!-- wb:spent=2026-12-25:25 --> <!-- wb:id=t1 -->';
    expect(normalizeTaskLine(line)).toBe('- [ ] 写文档 <!-- wb:spent=2026-12-25:25 --> <!-- wb:id=t1 --> 📅 2026-12-26');

    const doc = [
      '## 工作台',
      '### 工作',
      '- [ ] 父任务 <!-- wb:spent=2026-12-25:20 --> <!-- wb:id=p1 --> 📅 2026-12-26',
      '  - [ ] 子任务 <!-- wb:spent=2026-12-25:15 --> <!-- wb:id=c1 -->',
      '',
    ].join('\n');
    const parsed = scanWorkbench(doc, 'Daily/2026-12-25.md');
    const parent = parsed.byId.get('p1')!;
    expect(parent.title).toBe('父任务');
    expect(parent.spentMinutes).toBe(20);
    expect(subtreeSpentMinutes(parent)).toBe(35);
    expect(taskMetadata(doc, parent).spentMinutes).toBe(20);

    const edited = composeTask(parent, { title: '父任务新名', reference: '', priority: 'normal', due: '2026-12-26', note: '' }, '父任务新名');
    expect(edited).toContain('<!-- wb:spent=2026-12-25:20 -->');
    expect(edited).toContain('📅 2026-12-26');
  });
});

describe('WorkbenchService 时长写入、撤销与重复任务隔离', () => {
  it('addSpent / setSpent 与原子完成支持撤销，编辑保留原时长', async () => {
    const initial = '## 工作台\n### 工作\n- [ ] 写方案 <!-- wb:id=t1 --> 📅 2026-12-25\n';
    const { service, files } = makeService({ 'Daily/2026-12-25.md': initial });
    const row = (await service.snapshot()).byId.get('t1')!;

    const added = await service.addSpent(row, 25, '2026-12-25');
    expect(added.spent?.total).toBe(25);
    expect(files.get('Daily/2026-12-25.md')).toContain('<!-- wb:spent=2026-12-25:25 -->');

    await added.undo();
    expect(files.get('Daily/2026-12-25.md')).toBe(initial);

    const fresh = (await service.snapshot()).byId.get('t1')!;
    const setRes = await service.setSpent(fresh, 50, '2026-12-25');
    expect(setRes.spent?.total).toBe(50);

    const afterSet = (await service.snapshot()).byId.get('t1')!;
    await service.edit(afterSet, { ...service.details(afterSet), title: '写方案 v2' });
    expect(files.get('Daily/2026-12-25.md')).toContain('<!-- wb:spent=2026-12-25:50 -->');

    const beforeDone = (await service.snapshot()).byId.get('t1')!;
    const doneRes = await service.setStage(beforeDone, 'done', { addSpentMinutes: 15 });
    const doneText = files.get('Daily/2026-12-25.md')!;
    expect(doneText).toContain('- [x] 写方案 v2');
    expect(doneText).toContain('<!-- wb:spent=2026-12-25:65 -->');

    await doneRes.undo();
    expect(files.get('Daily/2026-12-25.md')).toContain('- [ ] 写方案 v2');
    expect(files.get('Daily/2026-12-25.md')).toContain('<!-- wb:spent=2026-12-25:50 -->');
  });

  it('完成重复任务时新期次剥离 wb:spent，旧期次保留历史及本次完成追加的时长', async () => {
    const initial = '## 工作台\n### 工作\n- [ ] 每日复盘 <!-- wb:spent=2026-12-24:20 --> <!-- wb:id=r1 --> 🔁 every day 📅 2026-12-25\n';
    const { service, files } = makeService({ 'Daily/2026-12-25.md': initial });
    const row = (await service.snapshot()).byId.get('r1')!;
    await service.setStage(row, 'done', { addSpentMinutes: 15 });
    const lines = files.get('Daily/2026-12-25.md')!.split('\n').filter(line => line.startsWith('- '));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('- [ ] 每日复盘');
    expect(lines[0]).not.toContain('wb:spent=');
    expect(lines[1]).toContain('- [x] 每日复盘');
    expect(lines[1]).toContain('<!-- wb:spent=2026-12-24:20,2026-12-25:15 -->');
  });
});

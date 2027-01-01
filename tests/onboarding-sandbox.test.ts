import { describe, expect, it } from 'vitest';
import { HomeDataService } from '../src/data-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import {
 SANDBOX_DEFAULT_FOLDER,
 SANDBOX_MARKER,
 cleanupOnboardingSandbox,
 createOnboardingSandbox,
 hashSandboxText,
} from '../src/workbench/onboarding-sandbox';

function createHarness(initial: Record<string, string> = {}) {
 const files = new Map<string, string>(Object.entries(initial));
 const folders = new Set<string>(['Daily', 'Notes']);
 const store: SafeStore = {
  async children(scope) {
   const prefix = scope ? scope + '/' : '';
   return [...files.keys()].filter(p => p.startsWith(prefix)).map(path => ({ path, folder: false }));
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
  async process(path, fn) {
   const next = fn(files.get(path) ?? '');
   files.set(path, next);
   return next;
  },
  async create(path, text) {
   if (files.has(path)) throw new Error('exists: ' + path);
   files.set(path, text);
  },
  async trash(path) { files.delete(path); },
  async rmdir(path) { folders.delete(path); },
  async mkdir(path) { folders.add(path); },
 };
 const settings = defaultSettings();
 const data = new HomeDataService(store, settings);
 let removed = false;
 const annotationRow = {
  path: 'Daily/2026-12-25.md', date: '2026-12-25', time: '09:00:00', heading: '09:00:00',
  text: 'sample', line: 1, lastLine: 3, version: 'ann-v1',
 };
 let annotationMatches = 1;
 const records = {
  async annotateNote() {
   return { row: annotationRow, target: { kind: 'note' as const, path: annotationRow.path }, text: 'sample', undo: async () => {} };
  },
  async reload(orig: { version: string }) {
   if (orig.version !== annotationRow.version || annotationMatches === 0) return { count: 0, row: null };
   return { count: 1, row: annotationRow };
  },
  async remove() {
   removed = true;
   annotationMatches = 0;
   return { undo: async () => { removed = false; annotationMatches = 1; } };
  },
 };
 return {
  files, folders, settings, data, records,
  wasRemoved: () => removed,
  modifyAnnotation: () => { annotationMatches = 0; },
 };
}

describe('7B 首日体验沙盒与防误删清理', () => {
 it('创建独立目录示例并在未修改时一键安全清除且解除目标关联', async () => {
  const h = createHarness();
  const created = await createOnboardingSandbox({ data: h.data, records: h.records, settings: h.settings, today: '2026-12-25' });
  expect(created.state.folder).toBe(SANDBOX_DEFAULT_FOLDER);
  expect(h.files.get(created.articlePath)).toContain(SANDBOX_MARKER);
  expect(h.files.get(created.goalPath)).toContain(SANDBOX_MARKER);
  expect(h.settings.linkedGoalPaths).toContain(created.goalPath);

  const cleaned = await cleanupOnboardingSandbox({ data: h.data, records: h.records, settings: h.settings, state: created.state });
  expect(cleaned.deleted).toEqual([created.articlePath, created.goalPath]);
  expect(cleaned.preserved).toEqual([]);
  expect(cleaned.annotationRemoved).toBe(true);
  expect(h.wasRemoved()).toBe(true);
  expect(h.settings.linkedGoalPaths).not.toContain(created.goalPath);
  expect(h.folders.has(SANDBOX_DEFAULT_FOLDER)).toBe(false);
 });

 it('检测到用户编辑过示例文件时拒绝删除并明确保留', async () => {
  const h = createHarness();
  const created = await createOnboardingSandbox({ data: h.data, records: h.records, settings: h.settings, today: '2026-12-25' });
  h.files.set(created.articlePath, h.files.get(created.articlePath)! + '\n这是用户自己的补充笔记。\n');
  h.modifyAnnotation();
  const cleaned = await cleanupOnboardingSandbox({ data: h.data, records: h.records, settings: h.settings, state: created.state });
  expect(cleaned.deleted).toEqual([created.goalPath]);
  expect(cleaned.preserved.map(p => p.path)).toEqual([created.articlePath]);
  expect(h.files.has(created.articlePath)).toBe(true);
  expect(h.files.has(created.goalPath)).toBe(false);
  expect(h.folders.has(SANDBOX_DEFAULT_FOLDER)).toBe(true);
  expect(h.wasRemoved()).toBe(false);
 });

 it('拒绝覆盖已有同名文件及拒绝在排除目录创建沙盒', async () => {
  const h = createHarness({ [`${SANDBOX_DEFAULT_FOLDER}/精读示范 · 把一天过成一条线.md`]: '已有用户笔记' });
  await expect(createOnboardingSandbox({ data: h.data, records: h.records, settings: h.settings, today: '2026-12-25' })).rejects.toThrow('已存在同名文件');
  h.settings.policy.excludePaths = ['Private'];
  await expect(createOnboardingSandbox({ data: h.data, records: h.records, settings: h.settings, today: '2026-12-25', folder: 'Private' })).rejects.toThrow();
  expect(hashSandboxText('a\r\nb')).toBe(hashSandboxText('a\nb'));
 });
});

import { describe, expect, it } from 'vitest';
import { formatTaskCopyText } from '../src/workbench/copy';
import { scanWorkbench, type WorkbenchRecord } from '../src/workbench/parse';
import { applyTaskTagEdits, collectScopeTags, taskTags } from '../src/workbench/tags';

function sampleTree(markdown:string,path='Daily/2026-12-29.md'):WorkbenchRecord[] {
 return scanWorkbench(markdown,path,'工作台').items;
}

describe('formatTaskCopyText',()=>{
 it('formats single and multi-select tasks in plain and markdown modes without workbench comments',()=>{
  const doc=[
   '## 工作台',
   '### 工作',
   '- [/] 修复移动端菜单溢出 #bug ⏫ ⏳ 2026-12-29 📅 2026-12-30 <!-- wb:focus --> <!-- wb:pin --> <!-- wb:id=t1 -->',
   '  - [ ] 排查窄屏滚动条 #bug <!-- wb:id=t2 -->',
   '    - [x] 验证 390px 高度 ✅ 2026-12-29 <!-- wb:id=t3 -->',
   '- [-] 取消的旧任务 ❌ 2026-12-28 <!-- wb:id=t4 -->',
   '- [=] 暂停任务 ⏸ 2026-12-28 <!-- wb:id=t5 -->',
  ].join('\n');
  const items=sampleTree(doc);
  const t1=items[0];
  const t2=t1.children[0];
  const t3=t2.children[0];
  const t4=items[1];
  const t5=items[2];

  expect(formatTaskCopyText([t1],'plain',{display:r=>r.title})).toBe('修复移动端菜单溢出 #bug');
  expect(formatTaskCopyText([t1,t2,t3],'plain',{display:r=>r.title})).toBe(
   '修复移动端菜单溢出 #bug\n排查窄屏滚动条 #bug\n验证 390px 高度'
  );
  expect(formatTaskCopyText([t1,t2,t3,t4,t5],'markdown',{display:r=>r.title})).toBe([
   '- [/] 修复移动端菜单溢出 #bug',
   '  - [ ] 排查窄屏滚动条 #bug',
   '    - [x] 验证 390px 高度',
   '- [-] 取消的旧任务',
   '- [=] 暂停任务',
  ].join('\n'));
  expect(formatTaskCopyText([t2],'markdown',{display:r=>r.title})).toBe('- [ ] 排查窄屏滚动条 #bug');
  expect(formatTaskCopyText([t2,t3],'markdown',{display:r=>r.title})).toBe(
   '- [ ] 排查窄屏滚动条 #bug\n  - [x] 验证 390px 高度'
  );
 });

 it('preserves markdown links while respecting inline sanitization',()=>{
  const doc=[
   '## 工作台',
   '### 阅读',
   '- [ ] [发布规范](https://example.com/release) 📅 2026-12-31 <!-- wb:id=link1 -->',
  ].join('\n');
  const [row]=sampleTree(doc);
  expect(formatTaskCopyText([row],'plain',{display:r=>r.title})).toBe('发布规范');
  expect(formatTaskCopyText([row],'markdown',{
   display:r=>r.title,
   sanitizeInline:text=>text.replace('https://example.com/release','https://safe.example/release'),
  })).toBe('- [ ] [发布规范](https://safe.example/release)');
  expect(formatTaskCopyText([],'plain',{display:r=>r.title})).toBe('');
 });
});

describe('task tags helpers',()=>{
 it('extracts and aggregates tags across task trees without double counting',()=>{
  const doc=[
   '## 工作台',
   '### 工作',
   '- [ ] 修复列表筛选 #Bug #体验 <!-- wb:id=a1 -->',
   '  > 补充说明 #bug',
   '  - [ ] 补写验收 #Bug #发版 <!-- wb:id=a2 -->',
   '- [ ] 整理周报 #发版 <!-- wb:id=a3 -->',
  ].join('\n');
  const items=sampleTree(doc);
  expect(taskTags(items[0])).toEqual(['#bug','#体验']);
  expect(collectScopeTags(items,true)).toEqual([
   {tag:'#发版',count:2},
   {tag:'#bug',count:2},
   {tag:'#体验',count:1},
  ]);
  expect(collectScopeTags([items[0],items[0].children[0]],true)).toEqual([
   {tag:'#bug',count:2},
   {tag:'#发版',count:1},
   {tag:'#体验',count:1},
  ]);
 });

 it('adds and removes tags cleanly for both plain tasks and reference tasks',()=>{
  const added=applyTaskTagEdits({title:'修复筛选浮层',reference:'',note:''},{add:['bug','#体验','123','fff']});
  expect(added).toEqual({title:'修复筛选浮层 #bug #体验',note:'',changed:true});

  const idempotent=applyTaskTagEdits({title:'修复筛选浮层 #Bug',reference:'',note:''},{add:['bug']});
  expect(idempotent.changed).toBe(false);

  const removed=applyTaskTagEdits(
   {title:'修复筛选浮层 #bug #体验',reference:'',note:'#bug\n保留备注 #bug 正文'},
   {remove:['bug']}
  );
  expect(removed).toEqual({title:'修复筛选浮层 #体验',note:'保留备注 正文',changed:true});

  const keepNonEmptyTitle=applyTaskTagEdits({title:'#bug',reference:'',note:''},{remove:['bug']});
  expect(keepNonEmptyTitle.title).toBe('#bug');
  expect(keepNonEmptyTitle.changed).toBe(false);

  const refTask=applyTaskTagEdits(
   {title:'设计文档',reference:'https://example.com/spec',note:'初稿'},
   {add:['bug']}
  );
  expect(refTask).toEqual({title:'设计文档',note:'初稿\n#bug',changed:true});
 });
});

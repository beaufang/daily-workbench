import { describe, expect, it } from 'vitest';
import { CaptureService } from '../src/capture-service';
import { HomeDataService } from '../src/data-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import { extractRecurrenceRaw, formatRecurrenceLabel, nextRecurrenceDate, nextRecurrenceDates, parseRecurrenceRule, stripRecurrence } from '../src/workbench/recurrence';
import { WorkbenchService } from '../src/workbench/service';

describe('重复任务解析与推进',()=>{
 it('解析常见 Tasks 周期规则并计算下一期日期（含月末截断、工作日与 when done）',()=>{
  const daily=parseRecurrenceRule('every day')!;
  expect(daily).toMatchObject({unit:'day',interval:1,whenDone:false});
  expect(nextRecurrenceDate(daily,'2026-12-01','2026-12-03')).toBe('2026-12-02');
  expect(formatRecurrenceLabel(daily)).toBe('每天');

  const whenDone=parseRecurrenceRule('every 3 days when done')!;
  expect(nextRecurrenceDate(whenDone,'2026-12-01','2026-12-05')).toBe('2026-12-08');
  expect(formatRecurrenceLabel(whenDone)).toBe('每 3 天');

  const weekday=parseRecurrenceRule('every weekday')!;
  expect(nextRecurrenceDate(weekday,'2026-12-04','2026-12-04')).toBe('2026-12-07');

  const weeklyMon=parseRecurrenceRule('every week on Monday')!;
  expect(nextRecurrenceDate(weeklyMon,'2026-12-01','2026-12-01')).toBe('2026-12-07');
  expect(formatRecurrenceLabel(weeklyMon)).toBe('每周一');

  const monthly=parseRecurrenceRule('every month')!;
  expect(nextRecurrenceDate(monthly,'2026-01-31','2026-01-31')).toBe('2026-02-28');

  const monthly15=parseRecurrenceRule('every 2 months on the 15th')!;
  expect(nextRecurrenceDate(monthly15,'2026-12-15','2026-12-15')).toBe('2027-02-15');
  expect(formatRecurrenceLabel(monthly15)).toBe('每 2 个月的 15 日');

  expect(parseRecurrenceRule('every moon')).toBeNull();
 });

 it('重复任务按系列统计，改名和改规则保留归属，撤销恢复原记录和计数',async()=>{
  const files:Record<string,string>={
   'Daily/2026-12-01.md':'## 工作台\n### 工作\n- [ ] 周报整理 🔼 🔁 every week 📅 2026-12-01 <!-- wb:id=rec-1 -->\n- [x] 周报整理 🔁 every week ✅ 2026-11-24 <!-- wb:id=old -->\n',
  };
  const store:SafeStore={
   async children(path){return path==='Daily'?[{path:'Daily/2026-12-01.md',folder:false}]:[{path:'Daily',folder:true}];},
   async stat(path){return path==='Daily'?{path,folder:true}:path in files?{path,folder:false,mtime:1}:null;},
   async metadata(){return {};},
   async read(path){return files[path];},
   async process(path,transform){return files[path]=transform(files[path]);},
   async create(path,text){files[path]=text;},
   async mkdir(){},
  };
  const data=new HomeDataService(store,defaultSettings());
  const capture=new CaptureService(data,{
   now:()=>new Date('2026-12-01T08:00:00Z'),
   format:p=>`${p.year}-${p.month}-${p.day}`,
   daily:()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'}),
  });
  let seq=1;
  const service=new WorkbenchService(data,capture,{
   id:()=>'next-'+(seq++),
   isDaily:rel=>/^\d{4}-\d{2}-\d{2}\.md$/.test(rel),
  });
  const snap=await service.snapshot();
  const row=snap.byId.get('rec-1')!;
  expect(row.problem).toBeUndefined();
  expect(row.title).toBe('周报整理');
  expect(row.priority).toBe('medium');
  expect(row.recurrenceRule?.unit).toBe('week');
  const before=files['Daily/2026-12-01.md'];
  const done=await service.setCompleted(row,true);
  const after=await service.snapshot(true);
  expect(after.byId.get('rec-1')?.state).toBe('done');
  const next=after.byId.get('next-1');
  expect(next?.state).toBe('pending');
  expect(next?.due).toBe('2026-12-08');
  expect(next?.recurrence).toBe('every week');
  expect(next?.recurrenceSeriesId).toBe(after.byId.get('rec-1')?.recurrenceSeriesId);
  expect(next?.recurrenceSeriesId).toBeTruthy();
  expect(next?.recurrenceCompletions).toBe(1);
  expect(after.byId.get('old')?.recurrenceCompletions).toBeUndefined();
  expect(next?.raw).toMatch(/wb:id=[^ ]+ --> 🔼 🔁 every week 📅 2026-12-08 ➕ 2026-12-01$/u);
  expect((await service.snapshot()).byId.get('rec-1')?.raw).toMatch(/wb:id=rec-1 --> 🔼 🔁 every week 📅 2026-12-01 ✅ 2026-12-01$/u);

  const edit=await service.edit(next!,{...service.details(next!),title:'周报更新',recurrence:'every month'});
  const updated=(await service.snapshot()).byId.get('next-1')!;
  expect(updated).toMatchObject({title:'周报更新',recurrence:'every month',recurrenceSeriesId:next?.recurrenceSeriesId,recurrenceCompletions:1});
  const doneAgain=await service.setCompleted(updated,true);
  const second=(await service.snapshot()).byId.get('next-2');
  expect(second).toMatchObject({title:'周报更新',recurrenceSeriesId:next?.recurrenceSeriesId,recurrenceCompletions:2});
  await doneAgain.undo();
  expect((await service.snapshot()).byId.get('next-1')?.recurrenceCompletions).toBe(1);
  await edit.undo();
  await done.undo();
  expect(files['Daily/2026-12-01.md']).toBe(before);
 });
 it('周期正则在扩展标记与标签处停止，生成下期时剥离原任务块引用 ^id',async()=>{
  expect(extractRecurrenceRaw('- [ ] 整理 🔁 every week #work 🏁 delete 🆔 id1 ⛔ id2 📆 2026-12-08')).toBe('every week');
  expect(stripRecurrence('- [ ] 整理 🔁 every week #work')).toBe('- [ ] 整理 #work');
  const files:Record<string,string>={
   'Daily/2026-12-01.md':'## 工作台\n### 工作\n- [ ] 有块标记 🔁 every day 📅 2026-12-01 <!-- wb:id=blk1 --> ^abc123\n',
  };
  const store:SafeStore={
   async children(path){return path==='Daily'?[{path:'Daily/2026-12-01.md',folder:false}]:[{path:'Daily',folder:true}];},
   async stat(path){return path==='Daily'?{path,folder:true}:path in files?{path,folder:false,mtime:1}:null;},
   async metadata(){return {};},
   async read(path){return files[path];},
   async process(path,transform){return files[path]=transform(files[path]);},
   async create(path,text){files[path]=text;},
   async mkdir(){},
  };
  const data=new HomeDataService(store,defaultSettings());
  const capture=new CaptureService(data,{now:()=>new Date('2026-12-01T08:00:00Z'),format:p=>`${p.year}-${p.month}-${p.day}`,daily:()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'})});
  let seq=1;
  const service=new WorkbenchService(data,capture,{id:()=>'next-'+(seq++),isDaily:rel=>/^\d{4}-\d{2}-\d{2}\.md$/.test(rel)});
  const row=(await service.snapshot()).byId.get('blk1')!;
  await service.setCompleted(row,true);
  const lines=files['Daily/2026-12-01.md'].split('\n');
  expect(lines.find(line=>line.includes('wb:id=next-1'))).not.toContain('^abc123');
  expect(lines.find(line=>line.includes('wb:id=blk1'))).toContain('^abc123');
 });
 it('同时含 ⏳ 与 📅 或仅含 ⏳ 的重复任务完成时按原偏移推进且不编造截止日期',async()=>{
  const daily=parseRecurrenceRule('every week')!;
  expect(nextRecurrenceDates(daily,'2026-12-05','2026-12-03','2026-12-03')).toEqual({due:'2026-12-12',scheduled:'2026-12-10'});
  expect(nextRecurrenceDates(daily,'','2026-12-03','2026-12-03')).toEqual({scheduled:'2026-12-10'});
  const files:Record<string,string>={
   'Daily/2026-12-03.md':'## 工作台\n### 工作\n- [ ] 双日期循环 🔁 every week ⏳ 2026-12-03 📅 2026-12-05 <!-- wb:id=both-1 -->\n- [ ] 仅计划循环 🔁 every day ⏳ 2026-12-03 <!-- wb:id=sched-1 -->\n',
  };
  const store:SafeStore={
   async children(path){return path==='Daily'?[{path:'Daily/2026-12-03.md',folder:false}]:[{path:'Daily',folder:true}];},
   async stat(path){return path==='Daily'?{path,folder:true}:path in files?{path,folder:false,mtime:1}:null;},
   async metadata(){return {};},
   async read(path){return files[path];},
   async process(path,transform){return files[path]=transform(files[path]);},
   async create(path,text){files[path]=text;},
   async mkdir(){},
  };
  const data=new HomeDataService(store,defaultSettings());
  const capture=new CaptureService(data,{now:()=>new Date('2026-12-03T08:00:00Z'),format:p=>`${p.year}-${p.month}-${p.day}`,daily:()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'})});
  let seq=1;
  const service=new WorkbenchService(data,capture,{id:()=>'r-'+(seq++),isDaily:rel=>/^\d{4}-\d{2}-\d{2}\.md$/.test(rel)});
  const snap=await service.snapshot();
  const bothDone=await service.setCompleted(snap.byId.get('both-1')!,true);
  const afterBoth=await service.snapshot(true);
  expect(afterBoth.byId.get('r-1')).toMatchObject({scheduled:'2026-12-10',due:'2026-12-12'});
  const schedDone=await service.setCompleted(afterBoth.byId.get('sched-1')!,true);
  const afterSched=await service.snapshot(true);
  expect(afterSched.byId.get('r-2')).toMatchObject({scheduled:'2026-12-04',due:''});
  await schedDone.undo();
  await bothDone.undo();
  expect(files['Daily/2026-12-03.md']).toBe('## 工作台\n### 工作\n- [ ] 双日期循环 🔁 every week ⏳ 2026-12-03 📅 2026-12-05 <!-- wb:id=both-1 -->\n- [ ] 仅计划循环 🔁 every day ⏳ 2026-12-03 <!-- wb:id=sched-1 -->\n');
 });
});

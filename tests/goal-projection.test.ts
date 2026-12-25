import { describe, expect, it, vi } from 'vitest';
import { HomeDataService } from '../src/data-service';
import { RelatedRecordIndex } from '../src/related-records';
import { scanRecords } from '../src/record-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import type { CaptureService } from '../src/capture-service';
import { DEFAULT_GOAL_FOLDER, LongTermGoals, projectGoalTasks, taskKey } from '../src/workbench/long-term-goals';
import { dailyTaskSummary, focusBoardRows, smartRows } from '../src/workbench/query';
import { scanWorkbench } from '../src/workbench/parse';
import { WorkbenchService } from '../src/workbench/service';

const today='2026-12-25';
const tomorrow='2026-12-26';
const goalA=DEFAULT_GOAL_FOLDER+'/写作计划.md';
const goalB=DEFAULT_GOAL_FOLDER+'/已归档目标.md';
const dailyPath='Daily/2026-12-25.md';

function makeGoalStore(initialFiles:Record<string,string>){
 const files:Record<string,string>={...initialFiles};
 const store:SafeStore={
  read:vi.fn(async(path:string)=>files[path]),
  async children(folder){return Object.keys(files).filter(path=>!folder||path.startsWith(folder+'/')).map(path=>({path,folder:false}));},
  async stat(path){return path in files?{path,folder:false}:path.endsWith('.md')?null:{path,folder:true};},
  async create(path,text){files[path]=text;},
  async process(path,transform){files[path]=transform(files[path]);return files[path];},
  async mkdir(){},
  async metadata(){return {};},
 };
 const data=new HomeDataService(store,defaultSettings());
 const goals=new LongTermGoals(data,{
  parse:source=>Object.fromEntries(source.trim().split(/\r?\n/).map(row=>{
   const [key,value]=row.split(': ');
   return [key,value==='true'?true:value];
  })),
  stringify:props=>Object.entries(props).map(([key,value])=>key+': '+String(value)).join('\n'),
 },path=>path.startsWith('Daily/'));
 return {files,data,goals};
}

describe('长期目标任务投影',()=>{
 it('仅投影进行中目标任务，深拷贝节点并拦截跨文件重复 ID',async()=>{
  const dailyText=[
   '## 工作台',
   '### 工作',
   '- [ ] 日常任务 📅 '+today+' <!-- wb:id=wb-shared -->',
   '',
  ].join('\n');
  const goalAText=[
   '---',
   'type: long-term-goal',
   'status: active',
   '---',
   '## 任务',
   '- [ ] 写作大纲 <!-- wb:focus --> <!-- wb:id=wb-goal-focus -->',
   '  - [ ] 搜集素材 📅 '+tomorrow+' <!-- wb:id=wb-goal-child -->',
   '- [ ] 撞车任务 <!-- wb:id=wb-shared -->',
   '- [ ] 无日期积压 <!-- wb:id=wb-goal-backlog -->',
   '',
  ].join('\n');
  const goalBText=[
   '---',
   'type: long-term-goal',
   'status: completed',
   '---',
   '## 任务',
   '- [ ] 归档旧任务 <!-- wb:focus --> <!-- wb:id=wb-archived -->',
   '',
  ].join('\n');
  const {goals}=makeGoalStore({[goalA]:goalAText,[goalB]:goalBText});
  const dailyItems=scanWorkbench(dailyText,dailyPath,'工作台').items;
  const projected=projectGoalTasks(dailyItems,await goals.list());

  expect(projected.map(item=>item.id)).toEqual(['wb-goal-focus','wb-shared','wb-goal-backlog']);
  expect(projected[0].goalPath).toBe(goalA);
  expect(projected[0].goalTitle).toBe('写作计划');
  expect(projected[0].children[0].goalPath).toBe(goalA);
  expect(projected[0].children[0].goalTitle).toBe('写作计划');
  expect(projected[1].problem).toContain('与其他笔记重复');
  expect(projected.some(item=>item.id==='wb-archived')).toBe(false);
  expect(taskKey(projected[0])).toBe(goalA+'\0wb-goal-focus');
 });

 it('投影任务准确汇入今日聚焦、排期、看板与今日脉搏，排除无日期积压',async()=>{
  const dailyText=[
   '## 工作台',
   '### 工作',
   '- [x] 日常已完成 ✅ '+today+' <!-- wb:id=wb-daily-done -->',
   '',
  ].join('\n');
  const goalAText=[
   '---',
   'type: long-term-goal',
   'status: active',
   '---',
   '## 任务',
   '- [ ] 关注任务 <!-- wb:focus --> <!-- wb:id=wb-g-focus -->',
   '- [ ] 计划今天 ⏳ '+today+' <!-- wb:id=wb-g-sched -->',
   '- [ ] 逾期截止 📅 2026-12-20 <!-- wb:id=wb-g-overdue -->',
   '- [x] 目标今日完成 ✅ '+today+' <!-- wb:id=wb-g-done -->',
   '- [ ] 无日期积压 <!-- wb:id=wb-g-backlog -->',
   '',
  ].join('\n');
  const {goals}=makeGoalStore({[goalA]:goalAText});
  const dailyItems=scanWorkbench(dailyText,dailyPath,'工作台').items;
  const combined=[...dailyItems,...projectGoalTasks(dailyItems,await goals.list())];

  expect(smartRows(combined,'focus',today).map(item=>item.id)).toEqual(['wb-g-focus','wb-g-sched','wb-g-overdue']);
  expect(smartRows(combined,'due',today).map(item=>item.id)).toEqual(['wb-g-overdue','wb-g-sched']);
  expect(smartRows(combined,'today',today).map(item=>item.id)).toEqual(['wb-g-sched']);
  expect(smartRows(combined,'overdue',today).map(item=>item.id)).toEqual(['wb-g-overdue']);
  expect(focusBoardRows(combined,today).map(item=>item.id)).toEqual(['wb-g-focus','wb-g-sched','wb-g-overdue']);

  const pulse=dailyTaskSummary(combined,today);
  expect(pulse.completed.map(item=>item.id)).toEqual(['wb-daily-done','wb-g-done']);
  expect(pulse.focus.map(item=>item.id)).toEqual(['wb-g-focus','wb-g-sched','wb-g-overdue']);
 });

 it('手写未补 ID 的目标任务首次从投影执行完成或顺延时自动回退匹配补 ID 后的正本',async()=>{
  const goalText=[
   '---',
   'type: long-term-goal',
   'status: active',
   '---',
   '## 任务',
   '- [ ] 手写目标任务 📅 '+today,
   '',
  ].join('\n');
  const {files,data,goals}=makeGoalStore({[goalA]:goalText});
  let seq=0;
  const capture={
   environment:{now:()=>new Date(today+'T09:00:00+08:00')},
   sections:()=>({records:'记录',workbench:'工作台',quickTask:'待跟进'}),
   preview:async()=>({kind:'note' as const,path:dailyPath}),
   writeDaily:async()=>{throw Error('should not write daily');},
  } as unknown as CaptureService;
  const service=new WorkbenchService(data,capture,{isDaily:path=>path.startsWith('Daily/'),id:()=>'wb-auto-'+(++seq)},goals.taskFile(goalA));
  const [projected]=projectGoalTasks([],await goals.list());
  expect(projected.id.startsWith('line:')).toBe(true);

  const postpone=await service.postpone(projected,tomorrow);
  expect(files[goalA]).toContain('wb:id=wb-auto-1');
  expect(files[goalA]).toContain('⏳ '+tomorrow);
  expect(files[goalA]).toContain('📅 '+today);

  await postpone.undo();
  expect(files[goalA]).toContain('- [ ] 手写目标任务 <!-- wb:id=wb-auto-1 --> 📅 '+today);

  const [reProjected]=projectGoalTasks([],await goals.list());
  const complete=await service.setStage(reProjected,'done');
  expect(files[goalA]).toContain('- [x] 手写目标任务 <!-- wb:id=wb-auto-1 -->');
  expect(files[goalA]).toContain('✅ '+today);
  await complete.undo();
  expect(files[goalA]).toContain('- [ ] 手写目标任务 <!-- wb:id=wb-auto-1 -->');
 });

 it('关联记录索引按 (path, id) 去重并同时匹配日常与目标投影任务',async()=>{
  const dailyText=[
   '## 记录',
   '### 10:00:00',
   '推进了 [[写作计划#任务|同名任务]]',
   '',
   '## 工作台',
   '### 工作',
   '- [ ] 同名任务 <!-- wb:id=wb-same -->',
   '',
  ].join('\n');
  const goalText=[
   '---',
   'type: long-term-goal',
   'status: active',
   '---',
   '## 任务',
   '- [ ] 同名任务 <!-- wb:id=wb-same -->',
   '',
  ].join('\n');
  const {data,goals}=makeGoalStore({[goalA]:goalText,[dailyPath]:dailyText});
  await data.ensureLinkCandidates();
  const dailyItems=scanWorkbench(dailyText,dailyPath,'工作台').items;
  const projected=projectGoalTasks(dailyItems,await goals.list());
  const records=scanRecords(dailyText,dailyPath,'2026-12-25','记录');
  const index=new RelatedRecordIndex(records,data,[...dailyItems,...projected],today);

  const linked=index.forRecord(records[0]);
  expect(linked.items).toHaveLength(1);
  expect(linked.items[0].task.goalPath).toBe(goalA);
  expect(index.recordLinksSignature()).toContain(goalA+'#wb-same');
  expect(index.forTask(projected[0]).progress).toHaveLength(1);
 });
});

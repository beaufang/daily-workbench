import { describe, expect, it } from 'vitest';
import { calendarDate, localCalendar } from '../src/capture-service';
import { BATCH_PREVIEW_EMPTY_TEXT, batchDestinationFailure, batchGoalName, buildBatchPreview, describeBatchDestination, parseBatchOutlineInput } from '../src/view/batch-add/preview';
import { shortDate } from '../src/workbench/metadata';
import { formatRecurrenceLabel, parseRecurrenceRule } from '../src/workbench/recurrence';

const NOW=new Date('2026-12-29T04:00:00Z');
const TODAY=calendarDate(localCalendar(NOW));
const LISTS=['工作','学习','阅读'];
const DEFAULTS={priority:'normal' as const,scheduled:'',due:'',state:'pending' as const,focused:false,applyToDescendants:false};

function parse(text:string,overrides:Partial<Parameters<typeof parseBatchOutlineInput>[0]>={}){
 const input={text,baseDepth:1 as const,defaults:DEFAULTS,listName:'工作',goal:false,lists:LISTS,now:NOW,...overrides};
 return {parsed:parseBatchOutlineInput(input),preview:buildBatchPreview(parseBatchOutlineInput(input),{goal:input.goal,listName:input.listName})};
}

describe('批量添加预览模型',()=>{
 it('空白大纲显示空态提示，不产生行',()=>{
  expect(parse('').preview).toEqual({kind:'empty'});
  expect(parse('  \n\t\n').preview).toEqual({kind:'empty'});
  expect(BATCH_PREVIEW_EMPTY_TEXT).toContain('实时预览');
 });

 it('错误项带行号前缀，默认值错误没有行号',()=>{
  const {preview}=parse('一层\n  二层\n    三层\n      四层');
  expect(preview.kind).toBe('errors');
  if(preview.kind!=='errors')return;
  expect(preview.count).toBe(1);
  expect(preview.items[0]).toMatchObject({lineNumber:4,text:'第 4 行：超出三层上限，最多支持根任务 → 子任务 → 孙任务'});
  const bad=parse('任务甲',{defaults:{...DEFAULTS,due:'2026-13-40'}});
  expect(bad.preview.kind).toBe('errors');
  if(bad.preview.kind!=='errors')return;
  expect(bad.preview.items[0].text.startsWith('第 ')).toBe(false);
  expect(bad.preview.items[0].lineNumber).toBe(0);
 });

 it('有效大纲汇总三层数量，行按深度展开并按固定顺序输出标签',()=>{
  const text=['主线 @置顶 @每周','  子任务 @计划今天 !低','    孙任务 @聚焦','跨清单 #学习 !最高 @'+shift(1),'进行中 @进行中','同清单 #工作'].join('\n');
  const {parsed,preview}=parse(text,{defaults:{...DEFAULTS,priority:'high',due:shift(1),scheduled:shift(2),state:'doing',focused:true,applyToDescendants:true}});
  expect(parsed.today).toBe(TODAY);
  expect(preview.kind).toBe('tree');
  if(preview.kind!=='tree')return;
  expect(preview.summary).toBe('即将写入 6 条（4 条根任务 · 1 条子任务 · 1 条孙任务）');
  expect(preview.total).toBe(6);
  expect(preview.rows.map(row=>[row.title,row.depth,row.doing])).toEqual([
   ['主线',0,true],['子任务',1,true],['孙任务',2,true],['跨清单',0,true],['进行中',0,true],['同清单',0,true],
  ]);
  expect(preview.rows[0].chips).toEqual([
   {tone:'is-high',label:'!高'},{tone:'is-sched',label:'计划 '+shortDate(shift(2),TODAY)},{tone:'is-due',label:'截止 '+shortDate(shift(1),TODAY)},{tone:'is-focus',label:'聚焦'},{tone:'',label:'置顶'},
   {tone:'',label:formatRecurrenceLabel(parseRecurrenceRule('every week')!)},
  ]);
  expect(preview.rows[1].chips).toEqual([
   {tone:'',label:'!低'},{tone:'is-sched',label:'计划 '+shortDate(TODAY,TODAY)},{tone:'is-due',label:'截止 '+shortDate(shift(1),TODAY)},{tone:'is-focus',label:'聚焦'},
  ]);
  expect(preview.rows[2].chips).toEqual([{tone:'is-high',label:'!高'},{tone:'is-sched',label:'计划 '+shortDate(shift(2),TODAY)},{tone:'is-due',label:'截止 '+shortDate(shift(1),TODAY)},{tone:'is-focus',label:'聚焦'}]);
  expect(preview.rows[3].chips).toEqual([{tone:'is-list',label:'#学习'},{tone:'is-high',label:'!最高'},{tone:'is-sched',label:'计划 '+shortDate(shift(2),TODAY)},{tone:'is-due',label:'截止 '+shortDate(shift(1),TODAY)},{tone:'is-focus',label:'聚焦'}]);
  expect(preview.rows[5].chips).toEqual([{tone:'is-high',label:'!高'},{tone:'is-sched',label:'计划 '+shortDate(shift(2),TODAY)},{tone:'is-due',label:'截止 '+shortDate(shift(1),TODAY)},{tone:'is-focus',label:'聚焦'}]);
 });

 it('中等与最低优先级使用各自色调，未覆盖的子级不继承默认值',()=>{
  const {preview}=parse('甲 !中\n  乙 !最低');
  expect(preview.kind).toBe('tree');
  if(preview.kind!=='tree')return;
  expect(preview.rows[0].chips).toEqual([{tone:'is-med',label:'!中'}]);
  expect(preview.rows[1].chips).toEqual([{tone:'',label:'!最低'}]);
 });

 it('目标模式不显示清单标签，聚焦标签改为关注，默认清单落到目标小节',()=>{
  const {parsed,preview}=parse('里程碑 !高 #学习\n  拆解 *',{goal:true});
  expect(parsed.result.roots[0]).not.toHaveProperty('list');
  expect(preview.kind).toBe('tree');
  if(preview.kind!=='tree')return;
  expect(preview.rows[0].chips).toEqual([{tone:'is-high',label:'!高'}]);
  expect(preview.rows[1].chips).toEqual([{tone:'is-focus',label:'关注'}]);
 });

 it('写入位置文案覆盖父任务、目标、清单与不可用分支',()=>{
  expect(describeBatchDestination({})).toBe('正在读取写入位置…');
  expect(describeBatchDestination({parent:{path:'Daily/Workbench/2026-12-29.md',name:'既有任务',childTerm:'子任务'}})).toBe('父任务所在笔记目前不可用。');
  const target={kind:'daily' as const,path:'Daily/Workbench/2026-12-29.md'};
  expect(describeBatchDestination({parent:{path:'Daily/Workbench/2026-12-29.md',name:'既有任务',childTerm:'孙任务'},target})).toBe('写入：Daily/Workbench/2026-12-29.md · 作为「既有任务」的孙任务');
  expect(describeBatchDestination({target,goalSource:false,listName:'工作'})).toBe('写入：Daily/Workbench/2026-12-29.md · 清单「工作」');
  expect(describeBatchDestination({target,goal:{title:'发布'},listName:'工作'})).toBe('写入：Daily/Workbench/2026-12-29.md · 目标「发布」');
  expect(describeBatchDestination({target,goalPath:'Notes/Goals/发布.md',listName:'工作'})).toBe('写入：Daily/Workbench/2026-12-29.md · 目标「发布」');
  expect(describeBatchDestination({target,goalSource:true,listName:'任务'})).toBe('写入：Daily/Workbench/2026-12-29.md');
  expect(batchGoalName('Notes/Goals/发布.md')).toBe('发布');
  expect(batchGoalName('Goals')).toBe('Goals');
  expect(batchDestinationFailure({goal:false,goalSource:false})).toBe('请启用核心日记，并在工作台设置中允许日记目录。');
  expect(batchDestinationFailure({goal:true,goalSource:false})).toBe('请检查目标笔记是否仍在指定目录。');
  expect(batchDestinationFailure({goal:false,goalSource:true})).toBe('请检查目标笔记是否仍在指定目录。');
 });
});

function shift(days:number){
 const date=new Date(NOW);
 date.setUTCDate(date.getUTCDate()+days);
 return calendarDate(localCalendar(date));
}

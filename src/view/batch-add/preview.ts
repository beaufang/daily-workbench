import { calendarDate, localCalendar } from '../../capture-service';
import type { Target } from '../../settings';
import { parseBatchOutline, type BatchOutlineError, type BatchOutlineResult, type BatchTaskDefaults, type BatchTaskNode } from '../../workbench/batch-outline';
import { priorities, shortDate } from '../../workbench/metadata';
import { GOAL_TASK_SECTION } from '../../workbench/parse';
import { formatRecurrenceLabel, parseRecurrenceRule } from '../../workbench/recurrence';

export interface BatchChip {
 tone:''|'is-list'|'is-high'|'is-med'|'is-sched'|'is-due'|'is-focus';
 label:string;
}

export interface BatchPreviewRow {
 depth:number;
 doing:boolean;
 title:string;
 chips:BatchChip[];
}

export interface BatchPreviewError extends BatchOutlineError {
 text:string;
}

export type BatchPreview =
 |{kind:'empty'}
 |{kind:'errors';count:number;items:BatchPreviewError[]}
 |{kind:'tree';summary:string;total:number;rows:BatchPreviewRow[]};

export interface BatchOutlineInput {
 text:string;
 baseDepth:1|2|3;
 defaults:BatchTaskDefaults;
 listName:string;
 goal:boolean;
 lists:readonly string[];
 now:Date;
}

export interface BatchDestinationView {
 parent?:{path:string;name:string;childTerm:string};
 target?:Target;
 goal?:{title:string};
 goalPath?:string;
 goalSource?:boolean;
 listName?:string;
}

export const BATCH_PREVIEW_EMPTY_TEXT='输入或粘贴多行任务后，这里会实时预览层级与生效属性。';
export const BATCH_DESTINATION_LOADING_TEXT='正在读取写入位置…';
export const BATCH_PARENT_UNAVAILABLE_TEXT='父任务所在笔记目前不可用。';

export function parseBatchOutlineInput(input:BatchOutlineInput){
 const today=calendarDate(localCalendar(input.now));
 const result=parseBatchOutline(input.text,{
  baseDepth:input.baseDepth,
  now:input.now,
  today,
  defaults:input.defaults,
  defaultList:input.goal?GOAL_TASK_SECTION.heading:input.listName,
  visibleLists:input.lists,
  isGoal:input.goal,
 });
 return {text:input.text,today,result};
}

export function buildBatchPreview(parsed:{text:string;today:string;result:BatchOutlineResult},view:{goal:boolean;listName:string}):BatchPreview {
 const {text,today,result}=parsed;
 if(!text.trim())return {kind:'empty'};
 if(result.errors.length){
  return {
   kind:'errors',
   count:result.errors.length,
   items:result.errors.map(error=>({...error,text:(error.lineNumber>0?`第 ${error.lineNumber} 行：`:'')+error.message})),
  };
 }
 const [c1,c2,c3]=result.countsByDepth;
 const parts:string[]=[];
 if(c1)parts.push(c1+' 条根任务');
 if(c2)parts.push(c2+' 条子任务');
 if(c3)parts.push(c3+' 条孙任务');
 const rows:BatchPreviewRow[]=[];
 const chipsOf=(item:BatchTaskNode):BatchChip[]=>{
  const chips:BatchChip[]=[];
  if(item.list&&!view.goal&&item.list!==view.listName)chips.push({tone:'is-list',label:'#'+item.list});
  if(item.priority!=='normal'){
   const tone=item.priority==='highest'||item.priority==='high'?'is-high':item.priority==='medium'?'is-med':'';
   chips.push({tone,label:'!'+priorities[item.priority].label});
  }
  if(item.scheduled)chips.push({tone:'is-sched',label:'计划 '+shortDate(item.scheduled,today)});
  if(item.due)chips.push({tone:'is-due',label:'截止 '+shortDate(item.due,today)});
  if(item.focused)chips.push({tone:'is-focus',label:view.goal?'关注':'聚焦'});
  if(item.pinned)chips.push({tone:'',label:'置顶'});
  if(item.recurrence){
   const rule=parseRecurrenceRule(item.recurrence);
   chips.push({tone:'',label:rule?formatRecurrenceLabel(rule):item.recurrence});
  }
  return chips;
 };
 const walk=(item:BatchTaskNode,depth:number)=>{
  rows.push({depth,doing:item.state==='doing',title:item.title,chips:chipsOf(item)});
  for(const child of item.children)walk(child,depth+1);
 };
 for(const root of result.roots)walk(root,0);
 return {
  kind:'tree',
  summary:`即将写入 ${result.totalNodes} 条`+(parts.length?`（${parts.join(' · ')}）`:''),
  total:result.totalNodes,
  rows,
 };
}

export function batchGoalName(path:string){
 return path.split('/').pop()?.replace(/\.md$/i,'')??'';
}

export function describeBatchDestination(view:BatchDestinationView){
 if(view.parent){
  if(!view.target)return BATCH_PARENT_UNAVAILABLE_TEXT;
  return '写入：'+view.parent.path+' · 作为「'+view.parent.name+'」的'+view.parent.childTerm;
 }
 if(!view.target)return BATCH_DESTINATION_LOADING_TEXT;
 return '写入：'+view.target.path
  +(view.goal?' · 目标「'+view.goal.title+'」'
   :view.goalPath?' · 目标「'+batchGoalName(view.goalPath)+'」'
   :view.goalSource?'':' · 清单「'+view.listName+'」');
}

export function batchDestinationFailure(view:{goal?:boolean;goalSource?:boolean}){
 return view.goal||view.goalSource?'请检查目标笔记是否仍在指定目录。':'请启用核心日记，并在工作台设置中允许日记目录。';
}

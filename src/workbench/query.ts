import type { WorkbenchRecord } from './parse';
import { scopedDescendants } from './tree';
import { priorities } from './metadata';
import { taskScheduleDate } from './scheduling';
import { hasTag, markdownTags, normalizeTag } from '../markdown-tokens';
import type { CompletedRange, WorkbenchQuery } from '../task-view-settings';
export type SmartKind='focus'|'all'|'due'|'today'|'overdue'|'board';
export type TaskScope={scope:'smart';smart:SmartKind;list?:string}|{scope:'list';list:string};
export const viewKey=(scope:TaskScope):string=>scope.scope==='smart'?'smart:'+scope.smart+(scope.list?'|list:'+scope.list:''):'list:'+scope.list;
const isOpen=(row:WorkbenchRecord)=>row.state==='pending'||row.state==='doing';
const dueNode=(row:WorkbenchRecord,kind:'today'|'overdue',today:string)=>{
 if(!isOpen(row))return false;
 if(kind==='overdue')return !!row.due&&row.due<today;
 return row.due===today||row.scheduled===today;
};
export function subtreeDue(node:WorkbenchRecord,kind:'today'|'overdue',today:string):WorkbenchRecord[]{
 return scopedDescendants(node).filter(child=>dueNode(child,kind,today));
}
const matchesFocus=(row:WorkbenchRecord,today:string)=>{
 if(row.focused)return true;
 if(!isOpen(row))return false;
 if(row.state==='doing')return true;
 if(row.scheduled)return row.scheduled<=today;
 return !!row.due&&row.due<=today;
};
export function activeTask(row:WorkbenchRecord){
 return !!row.problem||(row.state!=='done'&&row.state!=='abandoned'&&row.state!=='paused');
}

export function taskCounts(daily:WorkbenchRecord[],projected:WorkbenchRecord[],includeGoals:boolean,today:string):Record<SmartKind,number>{
 const counts={focus:0,all:0,due:0,today:0,overdue:0,board:0};
 const add=(row:WorkbenchRecord,include:boolean)=>{
  if(!activeTask(row))return;
  if(include)counts.all++;
  if(matchesFocus(row,today))counts.focus++;
  if(row.due||row.scheduled)counts.due++;
  if(dueNode(row,'today',today))counts.today++;
  if(dueNode(row,'overdue',today))counts.overdue++;
 };
 for(const root of daily){add(root,true);for(const child of scopedDescendants(root))add(child,true);}
 for(const root of projected){add(root,includeGoals);for(const child of scopedDescendants(root))add(child,includeGoals);}
 counts.board=counts.all;
 return counts;
}

export function focusBoardRows(items:WorkbenchRecord[],today:string){
 const visible:WorkbenchRecord[]=[];
 const visit=(row:WorkbenchRecord,fromParent:boolean)=>{
  if(row.depth>3)return;
  const showChildren=fromParent||!!row.focused&&isOpen(row);
  if(matchesFocus(row,today)||(fromParent&&isOpen(row)))visible.push(row);
  for(const child of row.children)visit(child,showChildren);
 };
 for(const root of items)visit(root,false);
 return visible;
}
export function smartRows(items:WorkbenchRecord[],kind:SmartKind,today:string):WorkbenchRecord[] {
 const nodes=items.flatMap(item=>[item,...scopedDescendants(item)]);
 if(kind==='all'||kind==='board')return nodes;
 if(kind==='focus')return nodes.filter(row=>matchesFocus(row,today));
 if(kind==='due')return nodes.filter(row=>!!row.due||!!row.scheduled).sort((a,b)=>taskScheduleDate(a).localeCompare(taskScheduleDate(b))||sourceOrder(a,b));
 return nodes.filter(row=>dueNode(row,kind,today));
}
export function topLevelRows(rows:WorkbenchRecord[]){
 const nested=new Set(rows.flatMap(scopedDescendants));
 return rows.filter(row=>!nested.has(row));
}
export function dailyTaskSummary(items:WorkbenchRecord[],today:string){
 const nodes=smartRows(items,'all',today).filter(row=>!row.problem);
 const completed=nodes.filter(row=>row.state==='done'&&row.completed===today);
 const doing=nodes.filter(row=>row.state==='doing').length;
 const focus=nodes.filter(row=>isOpen(row)&&matchesFocus(row,today));
 return {completed,doing,focus};
}
export function ancestorTrail(row:WorkbenchRecord,resolve:(id:string)=>WorkbenchRecord|undefined){
 const names=row.ancestors.map(id=>(resolve(id)?.title||'').trim()||'未命名任务');
 return {text:names.length>2?'… › '+names.slice(-2).join(' › '):names.join(' › '),full:[row.goalTitle??row.list,...names].filter(Boolean).join(' › ')};
}
export const sourceOrder=(a:WorkbenchRecord,b:WorkbenchRecord)=>b.path.localeCompare(a.path)||a.line-b.line;
const recordedOrder=(a:WorkbenchRecord,b:WorkbenchRecord)=>b.path.localeCompare(a.path)||(b.recordedAt||'').localeCompare(a.recordedAt||'')||a.line-b.line;
export function weekStartOf(today:string){
 const base=Date.parse(today+'T00:00:00Z');if(Number.isNaN(base))return today;const offset=(new Date(base).getUTCDay()+6)%7;
 return new Date(base-offset*86400000).toISOString().slice(0,10);
}
export function splitCompleted(rows:WorkbenchRecord[],range:CompletedRange,today:string,weekStart:string){
 const dated:WorkbenchRecord[]=[];const undated:WorkbenchRecord[]=[];
 for(const row of rows)(row.completed?dated:undated).push(row);
 return {dated:range==='all'?dated:dated.filter(row=>range==='today'?row.completed===today:row.completed>=weekStart),undated};
}
export function splitStates(rows:WorkbenchRecord[]){
 const active:WorkbenchRecord[]=[];const doing:WorkbenchRecord[]=[];const done:WorkbenchRecord[]=[];const abandoned:WorkbenchRecord[]=[];const paused:WorkbenchRecord[]=[];
 for(const row of rows){
  if(row.problem){active.push(row);continue;}
  if(row.state==='done')done.push(row);
  else if(row.state==='abandoned')abandoned.push(row);
  else if(row.state==='paused')paused.push(row);
  else{active.push(row);if(row.state==='doing')doing.push(row);}
 }
 return {active,doing,done,abandoned,paused};
}
export function taskHasTag(row:WorkbenchRecord,tag:string){
 return hasTag(markdownTags(row.title+'\n'+row.note),tag);
}
export function queryRecords(rows:WorkbenchRecord[],query:WorkbenchQuery,today:string,searchable:(row:WorkbenchRecord)=>string,tagged=taskHasTag,subtree=false){
 const text=query.text.trim().toLocaleLowerCase();
 const textTag=text.startsWith('#')?normalizeTag(text):'';
 const matchNode=(node:WorkbenchRecord)=>{
  if(query.priority!=='all'&&node.priority!==query.priority)return false;
  if(query.date==='undated'&&(node.due||node.scheduled))return false;
  if(query.date==='dated'&&!node.due&&!node.scheduled)return false;
  if(query.date==='overdue'&&(!node.due||node.due>=today||node.state==='done'||node.state==='abandoned'||node.state==='paused'))return false;
  return true;
 };
 const found=rows.filter(row=>{
  if(query.tag&&!tagged(row,query.tag))return false;
  if(textTag?!tagged(row,textTag):text&&!searchable(row).toLocaleLowerCase().includes(text))return false;
  if(matchNode(row))return true;
  if(!subtree)return false;
  return scopedDescendants(row).some(matchNode);
 });
 const pin=(a:WorkbenchRecord,b:WorkbenchRecord)=>query.sort==='completed'?0:Number(!!b.pinned)-Number(!!a.pinned);
 const due=(a:WorkbenchRecord,b:WorkbenchRecord)=>(taskScheduleDate(a)||'9999-99-99').localeCompare(taskScheduleDate(b)||'9999-99-99');
 const completed=(a:WorkbenchRecord,b:WorkbenchRecord)=>(b.completed||'').localeCompare(a.completed||'')||sourceOrder(a,b);
 return found.sort((a,b)=>pin(a,b)||(query.sort==='due'?due(a,b)||sourceOrder(a,b):query.sort==='priority'?priorities[a.priority].rank-priorities[b.priority].rank||due(a,b)||sourceOrder(a,b):query.sort==='title'?a.title.localeCompare(b.title,'zh-CN')||sourceOrder(a,b):query.sort==='completed'?completed(a,b):query.sort==='manual'?sourceOrder(a,b):recordedOrder(a,b)));
}

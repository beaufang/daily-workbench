import { markdownLines } from '../markdown';
import { isManagedSection } from './lists';
import { createdComment, focusComment, pinComment, recurrenceSeriesComment, spentComment, taskMetadata, taskSpan, type TaskMetadata } from './metadata';
import { scopedDescendants, walk } from './tree';

export type TaskState='pending'|'doing'|'done'|'abandoned'|'paused'|'unknown';
export interface TaskRecord {path:string;line:number;raw:string;text:string;mark:string;state:TaskState;heading:string;sections:string[];before:string;after:string}
function scanTasks(text:string,path:string,status:(mark:string)=>TaskState):TaskRecord[]{
 const lines=markdownLines(text);let heading='';const sections:{level:number;text:string}[]=[];const records:TaskRecord[]=[];
 for(const row of lines){if(row.heading){heading=row.heading.text;while(sections.length&&sections.at(-1)!.level>=row.heading.level)sections.pop();sections.push(row.heading);}if(!row.active)continue;const match=row.text.match(/^\s*(?:[-+*]|\d+[.)])\s+\[([^\]])\]\s+(.*)$/);if(!match)continue;
  records.push({path,line:row.line,raw:row.text,text:match[2],mark:match[1],state:status(match[1]),heading,sections:sections.map(s=>s.text),before:lines[row.line-1]?.text||'',after:lines[row.line+1]?.text||''});
 }return records;
}

export interface WorkbenchRecord extends TaskRecord, TaskMetadata {
 id:string;list:string;depth:number;parentId?:string;ancestors:string[];children:WorkbenchRecord[];version:string;problem?:string;
 blockedBy?:string;
 recurrenceCompletions?:number;
 goalPath?:string;
 goalTitle?:string;
}
export interface WorkbenchSnapshot {items:WorkbenchRecord[];failures:number;ids:string[];lists:string[];byId:Map<string,WorkbenchRecord>}
export const GOAL_TASK_SECTION={heading:'任务'} as const;
export type TaskSection=string|typeof GOAL_TASK_SECTION;

const idPattern=/<!--\s*wb:id=([a-zA-Z0-9_-]{1,100})\s*-->/g;
const state=(mark:string)=>mark===' '?'pending':mark==='/'?'doing':/x/i.test(mark)?'done':mark==='-'?'abandoned':mark==='='?'paused':'unknown';
const ids=(raw:string)=>[...raw.matchAll(idPattern)].map(m=>m[1]);
const signature=(row:WorkbenchRecord,text:string)=>taskSpan(text,row).text;
const indent=(raw:string)=>raw.match(/^\s*/)?.[0].replace(/\t/g,'    ').length||0;
export const sameChain=(a:string[],b:string[])=>a.length===b.length&&a.every((id,index)=>id===b[index]);
export function subtreeProgress(node:WorkbenchRecord){const counted=scopedDescendants(node).filter(child=>child.state!=='abandoned');return {done:counted.filter(child=>child.state==='done').length,total:counted.length};}
export function subtreeSpentMinutes(node:WorkbenchRecord):number{let total=node.spentMinutes;for(const child of scopedDescendants(node))if(!child.problem)total+=child.spentMinutes;return total;}
export function unresolvedDescendants(node:WorkbenchRecord){return scopedDescendants(node).filter(child=>child.state!=='done'&&child.state!=='abandoned');}
function recordLabel(row:TaskRecord){return row.text.replace(idPattern,'').replace(recurrenceSeriesComment,'').replace(focusComment,'').replace(pinComment,'').replace(createdComment,'').replace(spentComment,'').replace(/\s*[✅❌⏸]\uFE0F?\s*\d{4}-\d{2}-\d{2}/g,'').trim();}

export function scanWorkbench(text:string,path:string,section:TaskSection='工作台'):{items:WorkbenchRecord[];allIds:string[];sections:string[];byId:Map<string,WorkbenchRecord>} {
 const goal=typeof section!=='string';const workbenchHeading=typeof section==='string'?section:section.heading;
 const lines=markdownLines(text);const tasks=scanTasks(text,path,state);const roots=lines.filter(l=>l.heading?.level===2&&l.heading.text===workbenchHeading);
 const items:WorkbenchRecord[]=[];const sections:string[]=[];let owner:WorkbenchRecord|undefined;
 const headings:{level:number;text:string;line:number}[]=[];const byLine=new Map(tasks.map(t=>[t.line,t]));
 const sectionCounts=new Map<string,number>();
 const stack:{indent:number;node:WorkbenchRecord}[]=[];
 for(const line of lines){
  if(line.heading){while(headings.length&&headings.at(-1)!.level>=line.heading.level)headings.pop();headings.push({...line.heading,line:line.line});owner=undefined;stack.length=0;
   if(!goal&&headings.at(-2)?.text===workbenchHeading&&line.heading.level===3){sectionCounts.set(line.heading.text,(sectionCounts.get(line.heading.text)||0)+1);if(isManagedSection(line.heading.text)&&!sections.includes(line.heading.text))sections.push(line.heading.text);}
  }
  const task=byLine.get(line.line);if(!task){if(owner&&line.active&&line.text.trim()&&indent(line.text)===0){owner=undefined;stack.length=0;}continue;}
  const root=headings.find(h=>h.level===2);const section=goal?root:headings.find(h=>h.level===3);
  const managed=root?.text===workbenchHeading&&(goal||(isManagedSection(section?.text)&&headings.at(-1)?.level===3));
  if(!managed){owner=undefined;stack.length=0;continue;}
  const ownIndent=indent(task.raw);
  while(stack.length&&ownIndent<=stack.at(-1)!.indent)stack.pop();
  const parent=stack.at(-1)?.node;
  const ownIds=ids(task.raw);
  if(!goal&&ownIds.length!==1){owner=undefined;continue;}
  const row:WorkbenchRecord={...task,...taskMetadata(text,task),id:ownIds[0]??'line:'+task.line,list:parent?.list||section?.text||'',depth:(parent?.depth||0)+1,parentId:parent?.id,ancestors:parent?[...parent.ancestors,parent.id]:[],children:[],version:'',blockedBy:parent&&parent.state!=='pending'&&parent.state!=='doing'?parent.title||recordLabel(parent):parent?.blockedBy};
  const original=goal?'原笔记':'原日记';
  if(row.invalidDate)row.problem='截止日期格式无效，请在'+original+'中处理';
  if(row.invalidScheduled)row.problem='计划日期格式无效，请在'+original+'中处理';
  if(row.metadataProblem)row.problem=goal?row.metadataProblem.replace('原日记',original):row.metadataProblem;
  if(task.state==='unknown')row.problem='此任务状态需在'+original+'中处理';
  if(/🔁|🔂|♻/u.test(task.text)&&!row.recurrenceRule)row.problem='重复任务需通过'+original+'与 Tasks 插件处理';
  if(ownIds.length>1)row.problem='任务 ID 重复，请在原文中处理';
  else if(goal&&!ownIds.length&&/<!--\s*wb:id=/.test(task.raw))row.problem='任务 ID 无效，请在原文中处理';
  if(roots.length!==1)row.problem=goal?'任务章节重复，请在目标笔记中处理':'工作台章节重复，请在原日记中处理';
  if(!parent&&ownIndent>0)row.problem='任务层级无法识别，请在'+original+'中处理';
  if(row.depth>3)row.problem='超出三层上限，请在'+original+'中处理';
  if(parent)parent.children.push(row);else items.push(row);
  stack.push({indent:ownIndent,node:row});owner=row;
 }
 for(const row of items){if((sectionCounts.get(row.list)||0)>1)row.problem='清单章节重复，请在原日记中处理';
  for(const node of walk(row))node.version=signature(node,text);
 }
 if(goal&&roots.length)sections.push(workbenchHeading);
 const byId=new Map<string,WorkbenchRecord>();for(const row of items)for(const node of walk(row))if(!byId.has(node.id))byId.set(node.id,node);
 return {items,allIds:tasks.flatMap(t=>ids(t.raw)),sections,byId};
}

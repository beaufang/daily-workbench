import { calendarDay } from '../capture-service';
import { hasControlChars } from '../source';
import type { Priority } from '../task-view-settings';
import { priorities } from './metadata';
import { parseRecurrenceRule } from './recurrence';
import { parseQuickTask } from './scheduling';

export const BATCH_OUTLINE_MAX_NODES=100;

export interface BatchTaskDefaults {
 priority:Priority;
 scheduled:string;
 due:string;
 state:'pending'|'doing';
 focused:boolean;
 applyToDescendants:boolean;
}

export interface BatchTaskNode {
 lineNumber:number;
 depth:1|2|3;
 title:string;
 list?:string;
 priority:Priority;
 scheduled:string;
 due:string;
 state:'pending'|'doing';
 focused:boolean;
 pinned:boolean;
 recurrence?:string;
 children:BatchTaskNode[];
}

export interface BatchOutlineError {
 lineNumber:number;
 message:string;
}

export interface BatchOutlineOptions {
 baseDepth:1|2|3;
 now:Date;
 today:string;
 defaults:BatchTaskDefaults;
 defaultList?:string;
 visibleLists?:readonly string[];
 isGoal?:boolean;
 maxNodes?:number;
}

export interface BatchOutlineResult {
 roots:BatchTaskNode[];
 errors:BatchOutlineError[];
 totalNodes:number;
 countsByDepth:[number,number,number];
}

function indentCols(prefix:string):number {
 let cols=0;
 for(const ch of prefix)cols+=ch==='\t'?2:1;
 return cols;
}

function stripListPrefix(body:string):{text:string;checkboxState?:'pending'|'doing'} {
 const checkbox=body.match(/^(?:[-+*]|\d+[.)])\s+\[([^\]]?)\]\s*(.*)$/);
 if(checkbox){
  return {
   text:checkbox[2],
   ...(checkbox[1]==='/'?{checkboxState:'doing' as const}:{}),
  };
 }
 const bullet=body.match(/^(?:[-+*]|\d+[.)])\s+(.*)$/);
 if(bullet)return {text:bullet[1]};
 return {text:body};
}

export function parseBatchOutline(rawText:string,options:BatchOutlineOptions):BatchOutlineResult {
 const rawLines=rawText.split(/\r?\n/);
 const nonEmpty:{lineNumber:number;indent:number;body:string}[]=[];
 for(let i=0;i<rawLines.length;i++){
  const raw=rawLines[i];
  if(!raw.trim())continue;
  const prefix=raw.match(/^[ \t]*/)?.[0]??'';
  nonEmpty.push({lineNumber:i+1,indent:indentCols(prefix),body:raw.slice(prefix.length).trim()});
 }
 const countsByDepth:[number,number,number]=[0,0,0];
 if(!nonEmpty.length)return {roots:[],errors:[],totalNodes:0,countsByDepth};

 const minIndent=nonEmpty.reduce((min,item)=>Math.min(min,item.indent),Infinity);
 const roots:BatchTaskNode[]=[];
 const errors:BatchOutlineError[]=[];
 const stack:{indent:number;node:BatchTaskNode}[]=[];
 const visibleLists=options.visibleLists??[];
 const maxNodes=options.maxNodes??BATCH_OUTLINE_MAX_NODES;
 let totalNodes=0;

 if(!Object.hasOwn(priorities,options.defaults.priority)){
  errors.push({lineNumber:0,message:'默认优先级无效'});
 }
 if(options.defaults.scheduled&&!calendarDay(options.defaults.scheduled)){
  errors.push({lineNumber:0,message:'默认计划日期无效'});
 }
 if(options.defaults.due&&!calendarDay(options.defaults.due)){
  errors.push({lineNumber:0,message:'默认截止日期无效'});
 }

 for(const item of nonEmpty){
  const col=item.indent-minIndent;
  let indentBad=false;
  if(stack.length===0){
   if(col>0){
    errors.push({lineNumber:item.lineNumber,message:'首行缩进不能深于后续条目'});
    indentBad=true;
   }
  }else{
   const top=stack[stack.length-1];
   if(col<=top.indent){
    while(stack.length>0&&col<stack[stack.length-1].indent)stack.pop();
    if(stack.length===0||col!==stack[stack.length-1].indent){
     errors.push({lineNumber:item.lineNumber,message:'缩进未与上级对齐'});
     indentBad=true;
    }else{
     stack.pop();
    }
   }
  }

  const targetDepth=options.baseDepth+stack.length;
  if(targetDepth>3){
   errors.push({
    lineNumber:item.lineNumber,
    message:options.baseDepth===3
     ?'孙任务不能再添加子任务，三层已是上限'
     :'超出三层上限，最多支持根任务 → 子任务 → 孙任务',
   });
   continue;
  }

  const depth=targetDepth as 1|2|3;
  const stripped=stripListPrefix(item.body);
  const allowListOverride=options.baseDepth===1&&!options.isGoal&&depth===1;
  const parsed=parseQuickTask(stripped.text,options.now,options.today,allowListOverride?visibleLists:[]);
  const title=parsed.title.trim();

  if(!title){
   errors.push({lineNumber:item.lineNumber,message:'缺少任务名称'});
  }else if(title.length>1000||hasControlChars(title)||/<!--|-->/u.test(title)){
   errors.push({lineNumber:item.lineNumber,message:'任务名称需为 1–1000 字，不能含控制字符或隐藏标记'});
  }

  const useDefaults=depth===options.baseDepth||options.defaults.applyToDescendants;
  const priority=parsed.priority??(useDefaults?options.defaults.priority:'normal');
  const scheduled=parsed.scheduled??(useDefaults?options.defaults.scheduled:'');
  const due=parsed.due??(useDefaults?options.defaults.due:'');
  const state=parsed.state??stripped.checkboxState??(useDefaults?options.defaults.state:'pending');
  const focused=parsed.focused!==undefined?parsed.focused:(useDefaults?options.defaults.focused:false);
  const pinned=!!parsed.pinned;
  const recurrence=parsed.recurrence;

  if(recurrence&&!parseRecurrenceRule(recurrence)){
   errors.push({lineNumber:item.lineNumber,message:'重复规则无效'});
  }

  const node:BatchTaskNode={
   lineNumber:item.lineNumber,
   depth,
   title,
   ...(allowListOverride?{list:parsed.list||options.defaultList}:{}),
   priority,
   scheduled,
   due,
   state,
   focused,
   pinned,
   ...(recurrence?{recurrence}:{}),
   children:[],
  };

  if(!indentBad){
   if(stack.length>0)stack[stack.length-1].node.children.push(node);
   else roots.push(node);
   stack.push({indent:col,node});
  }else if(stack.length===0){
   roots.push(node);
   stack.push({indent:0,node});
  }
  totalNodes++;
  countsByDepth[depth-1]++;
 }

 if(totalNodes>maxNodes){
  errors.push({lineNumber:0,message:`单次最多批量添加 ${maxNodes} 条任务（当前 ${totalNodes} 条）`});
 }

 return {roots,errors,totalNodes,countsByDepth};
}

export function indentOutlineText(
 text:string,
 selectionStart:number,
 selectionEnd:number,
 outdent:boolean
):{text:string;start:number;end:number} {
 const start=Math.max(0,Math.min(selectionStart,text.length));
 const end=Math.max(start,Math.min(selectionEnd,text.length));
 const lineStart=text.lastIndexOf('\n',Math.max(0,start-1))+1;
 const effectiveEnd=end>start&&text[end-1]==='\n'?end-1:end;
 const nextNl=text.indexOf('\n',effectiveEnd);
 const blockEnd=nextNl<0?text.length:nextNl;
 const block=text.slice(lineStart,blockEnd);
 const lines=block.split('\n');
 let firstDelta=0;
 let totalDelta=0;
 const updated=lines.map((line,index)=>{
  if(outdent){
   let removed=0;
   if(line.startsWith('  '))removed=2;
   else if(line.startsWith('\t')||line.startsWith(' '))removed=1;
   if(index===0)firstDelta=-removed;
   totalDelta-=removed;
   return line.slice(removed);
  }
  if(index===0)firstDelta=2;
  totalDelta+=2;
  return '  '+line;
 });
 const nextText=text.slice(0,lineStart)+updated.join('\n')+text.slice(blockEnd);
 const nextStart=Math.max(lineStart,start+firstDelta);
 const nextEnd=Math.max(nextStart,end+totalDelta);
 return {text:nextText,start:nextStart,end:nextEnd};
}

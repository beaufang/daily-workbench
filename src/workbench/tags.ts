import { markdownTags, normalizeTag, textTagSpans } from '../markdown-tokens';
import type { TaskDetails } from './metadata';
import type { WorkbenchRecord } from './parse';
import { walk } from './tree';

export interface TaskTagCount {
 tag:string;
 count:number;
}

export function taskTags(row:Pick<WorkbenchRecord,'title'|'note'>):string[] {
 return markdownTags(row.title+'\n'+row.note);
}

export function collectScopeTags(rows:readonly WorkbenchRecord[],includeDescendants=true):TaskTagCount[] {
 const seenNode=new Set<string>();
 const counts=new Map<string,number>();
 const visit=(node:WorkbenchRecord)=>{
  if(node.depth>3)return;
  const key=node.path+'\0'+node.id;
  if(seenNode.has(key))return;
  seenNode.add(key);
  for(const tag of taskTags(node)){
   counts.set(tag,(counts.get(tag)??0)+1);
  }
 };
 for(const row of rows){
  if(includeDescendants){
   for(const node of walk(row))visit(node);
  }else{
   visit(row);
  }
 }
 return [...counts.entries()]
  .map(([tag,count])=>({tag,count}))
  .sort((a,b)=>b.count-a.count||a.tag.localeCompare(b.tag,'zh-CN'));
}

function stripTagsFromLine(line:string,removeSet:ReadonlySet<string>):string {
 const spans=textTagSpans(line).filter(span=>removeSet.has(span.tag));
 if(!spans.length)return line;
 let out=line;
 for(let i=spans.length-1;i>=0;i--){
  const span=spans[i];
  const before=out.slice(0,span.start);
  const after=out.slice(span.end);
  if(before.endsWith(' ')&&after.startsWith(' '))out=before+after.slice(1);
  else if(before.endsWith(' ')&&!after.trim())out=before.trimEnd()+after;
  else if(!before.trim()&&after.startsWith(' '))out=before+after.trimStart();
  else out=before+after;
 }
 return out.replace(/[ \t]{2,}/g,' ').trim();
}

function stripTagsFromNote(note:string,removeSet:ReadonlySet<string>):string {
 if(!note||!removeSet.size)return note;
 const kept:string[]=[];
 for(const line of note.split('\n')){
  const had=textTagSpans(line).some(span=>removeSet.has(span.tag));
  if(!had){kept.push(line);continue;}
  const cleaned=stripTagsFromLine(line,removeSet);
  if(cleaned)kept.push(cleaned);
 }
 return kept.join('\n').trim();
}

export function applyTaskTagEdits(
 details:Pick<TaskDetails,'title'|'reference'|'note'>,
 options:{add?:readonly string[];remove?:readonly string[]}
):{title:string;note:string;changed:boolean} {
 const addTags=[...new Set((options.add??[]).map(normalizeTag).filter(Boolean))];
 const removeSet=new Set((options.remove??[]).map(normalizeTag).filter(Boolean));
 for(const tag of addTags)removeSet.delete(tag);

 let title=details.title;
 let note=details.note;
 if(removeSet.size){
  const nextTitle=stripTagsFromLine(title,removeSet);
  if(nextTitle||details.reference.trim())title=nextTitle;
  note=stripTagsFromNote(note,removeSet);
 }
 const existing=new Set(markdownTags(title+'\n'+note));
 const missing=addTags.filter(tag=>!existing.has(tag));
 if(missing.length){
  if(details.reference.trim()){
   const line=missing.join(' ');
   note=note.trim()?note.trimEnd()+'\n'+line:line;
  }else{
   title=title.trim()?title.trimEnd()+' '+missing.join(' '):missing.join(' ');
  }
 }
 const changed=title!==details.title||note!==details.note;
 return {title,note,changed};
}

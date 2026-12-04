import { calendarDate, localCalendar } from '../capture-service';
import { calendarDay } from '../calendar';
import type { HomeDataService } from '../data-service';
import { appendSection, markdownLines } from '../markdown';
import { normalizePath, SourceError } from '../source';
import { taskSpan } from './metadata';
import { scanGoalTasks, type WorkbenchRecord } from './parse';
import { assertSpanCovers, indentString, replaceLine, spliceBlock } from './text';
import { walk } from './tree';

const GOAL_TYPE='long-term-goal';
const TASKS='任务';
const PROGRESS='进展';
const CHECKBOX=/^(\s*(?:[-+*]|\d+[.)])\s+\[)[^\]](\])/;
const STATE_DATE=/\s*[✅❌⏸]\uFE0F?\s*\d{4}-\d{2}-\d{2}/gu;
export type GoalStatus='active'|'completed'|'abandoned';
export interface LongTermGoal {
 path:string;
 title:string;
 status:GoalStatus|'invalid';
 created?:string;
 closedOn?:string;
 tasks:WorkbenchRecord[];
 progress:string;
}
interface GoalHeader {properties:Record<string,unknown>;end:number;newline:string;bom:string}
interface YamlCodec {parse(source:string):unknown;stringify(value:Record<string,unknown>):string}

function goalStatus(value:unknown):LongTermGoal['status']{
 return value==='active'||value==='completed'||value==='abandoned'?value:'invalid';
}
function goalDate(value:unknown){
 return typeof value==='string'?calendarDay(value):undefined;
}
function goalTitle(input:string){
 const title=input.trim();
 if(!title||title.length>120||/[\\/:*?"<>|#^\[\]\u0000-\u001f]/u.test(title)||title.startsWith('.')||title.endsWith('.')||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(title))
  throw Error('请输入有效的目标名称（最多 120 字）');
 return title;
}
function newId(){return 'wb-'+crypto.randomUUID();}
function addId(raw:string){
 const block=raw.match(/\s+\^[a-zA-Z0-9-]+\s*$/)?.[0]??'';
 return raw.slice(0,raw.length-block.length).trimEnd()+' <!-- wb:id='+newId()+' -->'+block;
}
function sectionContent(text:string,heading:string){
 const lines=markdownLines(text);
 const start=lines.find(line=>line.heading?.level===2&&line.heading.text===heading);
 if(!start)return '';
 const end=lines.find(line=>line.start>start.start&&line.heading&&line.heading.level<=2);
 return text.slice(start.end,end?.start??text.length).trim();
}

export class LongTermGoals {
 constructor(private readonly data:HomeDataService,private readonly yaml:YamlCodec,private readonly isDaily:(path:string)=>boolean){}
 get folder(){return this.data.settings.longTermGoalsFolder;}
 owns(path:string){
  const normalized=normalizePath(path);
  return !!(normalized&&this.folder&&normalized.startsWith(this.folder+'/')&&/\.md$/i.test(normalized)
   &&this.data.allowed(normalized)&&!this.isDaily(normalized));
 }
 private header(text:string):GoalHeader|null{
  const opener=text.match(/^(\uFEFF?)---[ \t]*(\r?\n)/);
  if(!opener)return null;
  const fence=/^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/gm;
  fence.lastIndex=opener[0].length;
  const closer=fence.exec(text);
  if(!closer)return null;
  try{
   const value=this.yaml.parse(text.slice(opener[0].length,closer.index));
   if(!value||typeof value!=='object'||Array.isArray(value)||!Object.hasOwn(value,'type')||(value as Record<string,unknown>).type!==GOAL_TYPE)return null;
   return {properties:value as Record<string,unknown>,end:fence.lastIndex,newline:opener[2],bom:opener[1]};
  }catch{return null;}
 }
 isGoalNote(path:string,text:string){return this.owns(path)&&!!this.header(text);}
 private serialize(properties:Record<string,unknown>,newline='\n'){
  return '---'+newline+this.yaml.stringify(properties).trimEnd().replace(/\r?\n/g,newline)+newline+'---'+newline;
 }
 async list():Promise<LongTermGoal[]>{
  const folder=this.folder;
  if(!folder||!this.data.allowed(folder))return [];
  const files=await this.data.list(folder);
  const goals:LongTermGoal[]=[];
  for(const file of files){
   if(!this.owns(file.path))continue;
   const text=await this.data.read(file.path).catch(()=>undefined);
   if(text===undefined||!this.owns(file.path))continue;
   const header=this.header(text);
   if(!header)continue;
   goals.push({
    path:file.path,title:file.path.split('/').at(-1)!.replace(/\.md$/i,''),
    status:goalStatus(header.properties.status),created:goalDate(header.properties.created),
    closedOn:goalDate(header.properties.closed_on),
    tasks:scanGoalTasks(text,file.path,TASKS).items,
    progress:sectionContent(text,PROGRESS)
   });
  }
  return folder===this.folder?goals:[];
 }
 async create(input:string){
  const title=goalTitle(input);
  const folder=this.folder;
  const path=folder+'/'+title+'.md';
  if(!this.owns(path))throw Error('请先在设置中指定可用的长期目标目录');
  const parts=folder.split('/');
  for(let i=0;i<parts.length;i++){
   if(!this.owns(path))throw new SourceError('forbidden');
   const dir=parts.slice(0,i+1).join('/');
   const entry=await this.data.stat(dir);
   if(entry&&!entry.folder)throw Error('目标目录已有同名文件');
   if(!entry)await this.data.mkdir(dir);
  }
  if(!this.owns(path))throw new SourceError('forbidden');
  if(await this.data.stat(path))throw Error('该目录已有同名笔记，请换一个目标名称');
  if(!this.owns(path))throw new SourceError('forbidden');
  await this.data.create(path,this.serialize({type:GOAL_TYPE,status:'active',created:calendarDate(localCalendar(new Date()))})+'\n## '+TASKS+'\n\n## '+PROGRESS+'\n');
  return path;
 }
 private async change(path:string,apply:(text:string,header:GoalHeader)=>string){
  if(!this.owns(path))throw new SourceError('forbidden');
  await this.data.process(path,text=>{
   if(!this.owns(path))throw new SourceError('forbidden');
   const header=this.header(text);
   if(!header)throw new SourceError('conflict');
   return apply(text,header);
  });
 }
 async setStatus(goal:LongTermGoal,status:GoalStatus){
  await this.change(goal.path,(text,header)=>{
   if(goalStatus(header.properties.status)!==goal.status)throw new SourceError('stale');
   const properties:Record<string,unknown>={...header.properties,status};
   if(status==='active')delete properties.closed_on;
   else properties.closed_on=calendarDate(localCalendar(new Date()));
   return header.bom+this.serialize(properties,header.newline)+text.slice(header.end);
  });
 }
 private async editTasks(path:string,apply:(text:string)=>string){
  await this.change(path,(text,header)=>{
   if(goalStatus(header.properties.status)!=='active')throw Error('请先重新开启该目标');
   return apply(text);
  });
 }
 private locate(text:string,expected:WorkbenchRecord){
  const all=scanGoalTasks(text,expected.path,TASKS).items.flatMap(task=>[...walk(task)]);
  const matches=all.filter(task=>task.id===expected.id);
  const current=matches[0];
  if(matches.length!==1||current.raw!==expected.raw||current.problem||current.parentId!==expected.parentId)
   throw new SourceError('stale');
  return current;
 }
 async addTask(path:string,input:string,parent?:WorkbenchRecord){
  const title=input.trim();
  if(!title||title.length>1000||/[\r\n\x00-\x1f]|<!--|-->/u.test(title))throw Error('请输入 1–1000 字的单行任务');
  await this.editTasks(path,text=>{
   const row=addId('- [ ] '+title);
   if(!parent)return appendSection(text,TASKS,row,2);
   const current=this.locate(text,parent);
   if(current.depth>=3)throw Error('任务最多三层');
   const span=taskSpan(text,current);
   assertSpanCovers(current,span);
   return spliceBlock(text,span.end,indentString(current.raw)+'  '+row);
  });
 }
 async toggleTask(expected:WorkbenchRecord){
  await this.editTasks(expected.path,text=>{
   const row=this.locate(text,expected);
   const done=row.state!=='done';
   const updated=row.raw.replace(CHECKBOX,'$1'+(done?'x':' ')+'$2').replace(STATE_DATE,'');
   let raw=row.id.startsWith('line:')?addId(updated):updated;
   if(done)raw=raw.replace(/(\s*<!--\s*wb:id=)/,' ✅ '+calendarDate(localCalendar(new Date()))+'$1');
   return replaceLine(text,row.line,raw);
  });
 }
 async addProgress(path:string,input:string){
  const note=input.trim();
  if(!note||note.length>10000||/[\x00-\x08\x0b-\x0c\x0e-\x1f]/u.test(note))throw Error('请输入 1–10000 字的进展');
  const date=calendarDate(localCalendar(new Date()));
  const content='- '+date+' '+note.replace(/\r?\n/g,'\n  ');
  await this.editTasks(path,text=>appendSection(text,PROGRESS,content,2));
 }
}

import { calendarDate, localCalendar } from '../capture-service';
import { calendarDay } from '../calendar';
import type { HomeDataService } from '../data-service';
import { hasControlChars, normalizePath, SourceError } from '../source';
import { GOAL_TASK_SECTION, scanWorkbench } from './parse';
import type { GoalTaskFile } from './service';
import { walk } from './tree';

const GOAL_TYPE='long-term-goal';
export const DEFAULT_GOAL_FOLDER='Notes/长期目标';
export type GoalStatus='active'|'completed'|'abandoned';
export interface LongTermGoal {
 path:string;
 title:string;
 status:GoalStatus|'invalid';
 created?:string;
 closedOn?:string;
 pending:number;
 doing:number;
 done:number;
 total:number;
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
 if(!title||title.length>120||hasControlChars(title)||/[\\/:*?"<>|#^[\]]/u.test(title)||title.startsWith('.')||title.endsWith('.')||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(title))
  throw Error('请输入有效的目标名称（最多 120 字）');
 return title;
}
export class LongTermGoals {
 constructor(private readonly data:HomeDataService,private readonly yaml:YamlCodec,private readonly isDaily:(path:string)=>boolean){}
 get folder(){return this.data.settings.longTermGoalsFolder||DEFAULT_GOAL_FOLDER;}
 owns(path:string){
  const normalized=normalizePath(path);
  return !!(normalized&&normalized.startsWith(this.folder+'/')&&/\.md$/i.test(normalized)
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
 taskFile(path:string):GoalTaskFile{
  return {path,owns:()=>this.owns(path),status:text=>{
   const header=this.header(text);
   return header?goalStatus(header.properties.status):undefined;
  }};
 }
 isGoalNote(path:string,text:string){return this.owns(path)&&!!this.header(text);}
 private serialize(properties:Record<string,unknown>,newline='\n'){
  return '---'+newline+this.yaml.stringify(properties).trimEnd().replace(/\r?\n/g,newline)+newline+'---'+newline;
 }
 async list():Promise<LongTermGoal[]>{
  const folder=this.folder;
  if(!this.data.allowed(folder))return [];
  const files=await this.data.list(folder);
  const goals:LongTermGoal[]=[];
  for(const file of files){
   if(!this.owns(file.path))continue;
   const text=await this.data.read(file.path).catch(()=>undefined);
   if(text===undefined||!this.owns(file.path))continue;
   const header=this.header(text);
   if(!header)continue;
   const nodes=scanWorkbench(text,file.path,GOAL_TASK_SECTION).items.flatMap(row=>[...walk(row)]).filter(row=>row.depth<=3);
   const pending=nodes.filter(row=>row.state==='pending'||row.state==='doing'||row.state==='paused').length;
   const doing=nodes.filter(row=>row.state==='doing').length;
   const done=nodes.filter(row=>row.state==='done').length;
   goals.push({
    path:file.path,title:file.path.split('/').at(-1)!.replace(/\.md$/i,''),
    status:goalStatus(header.properties.status),
    created:goalDate(header.properties.created),
    closedOn:goalDate(header.properties.closed_on),
    pending,doing,done,total:pending+done
   });
  }
  return folder===this.folder?goals:[];
 }
 async create(input:string){
  const title=goalTitle(input);
  const folder=this.folder;
  const path=folder+'/'+title+'.md';
  if(!this.owns(path))throw Error('当前目标目录不可用，请选择其他目录');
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
  await this.data.create(path,this.serialize({type:GOAL_TYPE,status:'active',created:calendarDate(localCalendar(new Date()))})+'\n## '+GOAL_TASK_SECTION.heading+'\n');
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
}

import { calendarDate, localCalendar } from '../capture-service';
import { calendarDay } from '../calendar';
import type { HomeDataService } from '../data-service';
import { hasControlChars, normalizePath, SourceError } from '../source';
import { GOAL_TASK_SECTION, scanWorkbench, type WorkbenchRecord } from './parse';
import type { GoalTaskFile, WorkbenchService } from './service';
import { weekStartOf } from './query';
import { walk } from './tree';
import { changeCheckin, insertCheckin, parseGoalCheckins, goalMetricStats, validMetric, type GoalMetric, type GoalCheckinPatch, type GoalCheckinEntry, type GoalCheckinInput } from './goal-checkins';
import { goalReviewIndex, insertGoalReview, parseGoalReviews, parseSeparateReview, readGoalPlan, type GoalPlan, type GoalReviewSnapshot } from './goal-reviews';

export class ReviewNoteExists extends Error {}

export const PIN_LIMIT=3;
const GOAL_TYPE='long-term-goal';
export const DEFAULT_GOAL_FOLDER='Notes/长期目标';
export interface GoalFolderMatch {folder:string;titles:string[];archived:number}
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
 version:string;
 pinned:boolean;
 metric?:GoalMetric;
 plan?:GoalPlan;
 reviews:GoalReviewSnapshot[];
 completedDates:string[];
 taskDates:string[];
 focusedTasks?:{id:string;title:string}[];
 tasks?:WorkbenchRecord[];
 checkinEnabled:boolean;
 checkins:GoalCheckinEntry[];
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
export function taskKey(row:Pick<WorkbenchRecord,'path'|'id'>):string {
 return row.path+'\0'+row.id;
}
function cloneGoalNode(row:WorkbenchRecord,goalPath:string,goalTitle:string,usedIds:Set<string>):WorkbenchRecord {
 let problem=row.problem;
 if(!row.id.startsWith('line:')){
  if(usedIds.has(row.id)){if(!problem)problem='任务 ID 与其他笔记重复，请在原笔记中处理';}
  else usedIds.add(row.id);
 }
 return {
  ...row,
  sections:row.sections.slice(),
  noteLines:row.noteLines.slice(),
  ancestors:row.ancestors.slice(),
  recurrenceRule:row.recurrenceRule?{...row.recurrenceRule}:undefined,
  ...(row.spent?{spent:{base:row.spent.base,byDate:{...row.spent.byDate},total:row.spent.total}}:{}),
  children:row.children.map(child=>cloneGoalNode(child,goalPath,goalTitle,usedIds)),
  problem,
  goalPath,
  goalTitle,
 };
}
export function projectGoalTasks(dailyItems:readonly WorkbenchRecord[],goals:readonly LongTermGoal[]):WorkbenchRecord[] {
 const usedIds=new Set<string>();
 for(const root of dailyItems)for(const row of walk(root)){
  if(!row.id.startsWith('line:'))usedIds.add(row.id);
 }
 const projected:WorkbenchRecord[]=[];
 for(const goal of goals){
  if(goal.status!=='active'||!goal.tasks?.length)continue;
  for(const root of goal.tasks)projected.push(cloneGoalNode(root,goal.path,goal.title,usedIds));
 }
 return projected;
}
export function weeklyGoals(goals:readonly LongTermGoal[],today:string){
 const from=weekStartOf(today);
 return goals.filter(goal=>goal.status==='active').map(goal=>({
  goal,stats:goalMetricStats(goal.checkins,'week',today,goal.metric),
  completed:goal.completedDates.filter(date=>date>=from&&date<=today).length
 })).filter(row=>row.stats.count||row.completed);
}

export class LongTermGoals {
 private pinQueue=Promise.resolve();
 private converting=new Set<string>();
 private fileCache=new Map<string,{version:number;goal:LongTermGoal|null}>();
 private listCache?:{folder:string;treeVer:number;contentVer:number;policyVer:number;dailyKey:string;goals:LongTermGoal[]};
 constructor(private readonly data:HomeDataService,private readonly yaml:YamlCodec,private readonly isDaily:(path:string)=>boolean,private readonly checkinHeading=()=>'打卡'){}
 localFolder?:string;
 get folder(){return this.localFolder||this.data.settings.longTermGoalsFolder||DEFAULT_GOAL_FOLDER;}
 async discoverFiles(signal?:AbortSignal){
  const files=await this.data.list();
  const matches:{path:string;archived:boolean}[]=[];
  for(const [index,{path}] of files.entries()){
   if(index&&index%250===0&&typeof window!=='undefined')await new Promise<void>(resolve=>window.setTimeout(resolve,0));
   if(signal?.aborted)return [];
   if(!this.eligible(path))continue;
   const meta=await this.data.metadata(path).catch(()=>undefined);
   if(meta?.type!==GOAL_TYPE||signal?.aborted)continue;
   const text=await this.data.read(path).catch(()=>undefined);
   const header=text===undefined?null:this.header(text);
   if(!header)continue;
   const status=goalStatus(header.properties.status);
   matches.push({path,archived:status==='completed'||status==='abandoned'});
  }
  return matches.filter(item=>this.eligible(item.path));
 }
 async discoverFolders(signal?:AbortSignal):Promise<GoalFolderMatch[]>{
  const matches=await this.discoverFiles(signal);
  const groups=new Map<string,GoalFolderMatch>();
  for(const {path} of matches){
   const slash=path.lastIndexOf('/');
   if(slash<1)continue;
   const folder=path.slice(0,slash);
   if(!groups.has(folder))groups.set(folder,{folder,titles:[],archived:0});
  }
  for(const {path,archived} of matches){
   const title=path.slice(path.lastIndexOf('/')+1,-3);
   for(let end=path.lastIndexOf('/');end>0;end=path.lastIndexOf('/',end-1)){
    const group=groups.get(path.slice(0,end));
    if(!group)continue;
    group.titles.push(title);
    if(archived)group.archived++;
   }
  }
  return [...groups.values()].filter(group=>group.titles.length)
   .sort((a,b)=>b.titles.length-a.titles.length||a.folder.localeCompare(b.folder,'zh-CN'));
 }
 private eligible(path:string){
  return normalizePath(path)===path&&/\.md$/i.test(path)&&this.data.allowed(path)&&!this.isDaily(path);
 }
 owns(path:string){
  const normalized=normalizePath(path);
  return !!(normalized&&(normalized.startsWith(this.folder+'/')||this.data.settings.linkedGoalPaths.includes(normalized))&&this.eligible(normalized));
 }
 async validateLink(path:string){
  if(!this.eligible(path))throw new SourceError('forbidden');
  this.data.invalidateContent(path);
  const header=this.header(await this.data.read(path));
  if(!header||!this.eligible(path))throw Error('这篇笔记已发生变化，请重新查找目标。');
  const status=goalStatus(header.properties.status);
  return status==='completed'||status==='abandoned';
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
 async list(pinnedOnly=false){
  await this.pinQueue;
  return this.readGoals(pinnedOnly,false);
 }
 private parseGoalFile(path:string,text:string):LongTermGoal|null{
  const header=this.header(text);
  if(!header)return null;
  const parsed=scanWorkbench(text,path,GOAL_TASK_SECTION);
  const counts=new Map<string,number>();
  for(const id of parsed.allIds)counts.set(id,(counts.get(id)??0)+1);
  const completed=new Map<string,number>();
  for(const root of parsed.items)for(const row of walk(root)){
   if((counts.get(row.id)??0)>1)row.problem='任务 ID 重复，请在原笔记中处理';
   if(row.recurrenceSeriesId&&row.state==='done')completed.set(row.recurrenceSeriesId,(completed.get(row.recurrenceSeriesId)??0)+1);
  }
  for(const root of parsed.items)for(const row of walk(root)){
   if(row.recurrenceSeriesId)row.recurrenceCompletions=completed.get(row.recurrenceSeriesId)??0;
  }
  const nodes=parsed.items.flatMap(row=>[...walk(row)]).filter(row=>row.depth<=3);
  const pending=nodes.filter(row=>row.state==='pending'||row.state==='doing'||row.state==='paused').length;
  const doing=nodes.filter(row=>row.state==='doing').length;
  const done=nodes.filter(row=>row.state==='done').length;
  const {metric:name,unit,pinned}=header.properties;
  const metric=typeof name==='string'&&typeof unit==='string'?{name,unit}:undefined;
  const completedDates=nodes.filter(row=>row.state==='done'&&row.completed).map(row=>row.completed);
  const taskDates=nodes.flatMap(row=>[row.cancelled,row.paused,row.recordedAt?calendarDate(localCalendar(new Date(row.recordedAt))):goalDate(row.text.match(/➕\uFE0F?\s*(\d{4}-\d{2}-\d{2})/u)?.[1])]).filter((date):date is string=>!!date);
  return {
   pinned:pinned===true&&header.properties.status==='active',metric:metric&&validMetric(metric)?metric:undefined,completedDates,taskDates,
   path,title:path.split('/').at(-1)!.replace(/\.md$/i,''),
   status:goalStatus(header.properties.status),
   created:goalDate(header.properties.created),
   closedOn:goalDate(header.properties.closed_on),
   focusedTasks:nodes.filter(row=>row.focused&&!row.problem&&(row.state==='pending'||row.state==='doing')).map(({id,title})=>({id,title})),
   tasks:parsed.items,
   pending,doing,done,total:pending+done,version:text,
   plan:readGoalPlan(header.properties),reviews:parseGoalReviews(text,path),
   checkinEnabled:header.properties.checkin===true,checkins:parseGoalCheckins(text,path)
  };
 }
 private async readGoals(pinnedOnly:boolean,strict:boolean):Promise<LongTermGoal[]>{
  const folder=this.folder;
  const linked=this.data.settings.linkedGoalPaths;
  const treeVer=this.data.treeVersion;
  const contentVer=this.data.contentVersion;
  const policyVer=this.data.policyVersion;
  const cacheKey=()=>JSON.stringify([this.data.settings.dailySource.folder,this.data.settings.dailySource.format,this.data.settings.linkedGoalPaths]);
  const dailyKey=cacheKey();
  if(!strict&&this.listCache&&this.listCache.folder===folder&&this.listCache.treeVer===treeVer&&this.listCache.contentVer===contentVer&&this.listCache.policyVer===policyVer&&this.listCache.dailyKey===dailyKey){
   return pinnedOnly?this.listCache.goals.filter(goal=>goal.pinned):[...this.listCache.goals];
  }
  const files=this.data.allowed(folder)?await this.data.list(folder):[];
  const allGoals:LongTermGoal[]=[];
  const seen=new Set(files.map(file=>file.path));
  for(const path of linked)if(this.owns(path)&&!seen.has(path)&&await this.data.stat(path)){
   files.push({path,folder:false});seen.add(path);
  }
  for(const file of files){
   if(!this.owns(file.path))continue;
   const preVer=this.data.fileVersion(file.path);
   if(!strict){
    const cached=this.fileCache.get(file.path);
    if(cached&&cached.version===preVer){
     if(cached.goal)allGoals.push(cached.goal);
     continue;
    }
   }
   const text=await this.data.read(file.path).catch(error=>{if(strict)throw error;return undefined;});
   if(text===undefined||!this.owns(file.path)){if(text===undefined)this.fileCache.delete(file.path);continue;}
   const parsed=this.parseGoalFile(file.path,text);
   if(preVer===this.data.fileVersion(file.path))this.fileCache.set(file.path,{version:preVer,goal:parsed});
   if(parsed)allGoals.push(parsed);
  }
  if(folder!==this.folder||dailyKey!==cacheKey())return [];
  for(const key of [...this.fileCache.keys()])if(!seen.has(key))this.fileCache.delete(key);
  if(!strict&&treeVer===this.data.treeVersion&&contentVer===this.data.contentVersion&&policyVer===this.data.policyVersion){
   this.listCache={folder,treeVer,contentVer,policyVer,dailyKey,goals:[...allGoals]};
  }
  return pinnedOnly?allGoals.filter(goal=>goal.pinned):allGoals;
 }
 async create(input:string,options?:{checkin?:boolean}){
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
  const props:Record<string,unknown>={type:GOAL_TYPE,status:'active',created:calendarDate(localCalendar(new Date()))};
  if(options?.checkin)props.checkin=true;
  const body=options?.checkin?'\n## '+this.checkinHeading()+'\n\n## '+GOAL_TASK_SECTION.heading+'\n':'\n## '+GOAL_TASK_SECTION.heading+'\n';
  await this.data.create(path,this.serialize(props)+body);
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
 private changeActive(goal:LongTermGoal,version:string,apply:(text:string,header:GoalHeader)=>string){
  return this.change(goal.path,(text,header)=>{
   if(goal.status!=='active'||header.properties.status!=='active'||text!==version)throw new SourceError('conflict');
   return apply(text,header);
  });
 }
 private enqueuePin(apply:()=>Promise<void>){
  const next=this.pinQueue.then(apply);
  this.pinQueue=next.catch(()=>undefined);
  return next;
 }
 private async writePin(goal:LongTermGoal,pinned:boolean){
  let version='';
  await this.changeActive(goal,goal.version,(text,header)=>{
   if(pinned)header.properties.pinned=true;
   else delete header.properties.pinned;
   version=header.bom+this.serialize(header.properties,header.newline)+text.slice(header.end);
   return version;
  });
  return version;
 }
 setPinned(goal:LongTermGoal,pinned:boolean){
  return this.enqueuePin(async()=>{
   if(pinned){
    const current=await this.readGoals(false,true);
    if(current.filter(item=>item.pinned&&item.path!==goal.path).length>=PIN_LIMIT)throw new SourceError('conflict');
   }
   await this.writePin(goal,pinned);
  });
 }
 replacePinned(removeGoal:LongTermGoal,addGoal:LongTermGoal){
  return this.enqueuePin(async()=>{
   const goals=await this.readGoals(false,true);
   const pinned=goals.filter(item=>item.pinned);
   if(pinned.length>PIN_LIMIT||!pinned.some(item=>item.path===removeGoal.path&&item.version===removeGoal.version)
    ||!goals.some(item=>item.path===addGoal.path&&item.status==='active'&&!item.pinned&&item.version===addGoal.version))throw new SourceError('conflict');
   const version=await this.writePin(removeGoal,false);
   try{await this.writePin(addGoal,true);}
   catch(error){
    await this.changeActive(removeGoal,version,()=>removeGoal.version);
    throw error;
   }
  });
 }
 async setPlan(goal:LongTermGoal,plan:GoalPlan|null){
  const fields=plan?{plan_cadence:plan.cadence,plan_kind:plan.kind,plan_target:plan.target,plan_since:plan.since}:{};
  if(plan&&(!readGoalPlan(fields)||plan.kind==='metric'&&!goal.metric))throw new SourceError('conflict');
  await this.changeActive(goal,goal.version,(text,header)=>{
   const source=text.slice(0,header.end);
   const clean=source.replace(/^plan_(?:cadence|kind|target|since)[ \t]*:[^\r\n]*\r?\n/gm,'');
   const lines=Object.entries(fields).map(([key,value])=>key+': '+value+header.newline).join('');
   const next=clean.replace(/(?:---|\.\.\.)[ \t]*(?:\r?\n)?$/,line=>lines+line);
   const updated=next+text.slice(header.end);
   const parsed=this.header(updated);
   if(!parsed)throw new SourceError('conflict');
   const expected={...header.properties};
   for(const key of ['plan_cadence','plan_kind','plan_target','plan_since'])delete expected[key];
   Object.assign(expected,fields);
   if(Object.keys(parsed.properties).length!==Object.keys(expected).length)throw new SourceError('conflict');
   for(const [key,value] of Object.entries(expected)){
    const actual=key==='plan_target'?Number(parsed.properties[key]):parsed.properties[key];
    if(JSON.stringify(actual)!==JSON.stringify(value))throw new SourceError('conflict');
   }
   return updated;
  });
 }
 async afterReviewTaskChange(goal:LongTermGoal){
  if(!this.owns(goal.path))throw new SourceError('forbidden');
  const current=await this.data.read(goal.path);
  const before=this.header(goal.version),after=this.header(current);
  if(before&&after&&current.slice(0,after.end)===goal.version.slice(0,before.end))return current;
  return goal.version;
 }
 async convertReviewTasks(source:WorkbenchService,titles:string[],focused=false){
  const path=source.goal?.path;
  if(!path||!this.owns(path))throw new SourceError('forbidden');
  if(this.converting.has(path))throw new SourceError('conflict');
  this.converting.add(path);
  try{
   const snapshot=await source.snapshot();
   const existing=new Set([...snapshot.byId.values()].map(row=>source.display(row)));
   const requests=[...new Set(titles)].filter(title=>!existing.has(this.data.sanitize(title,path).text))
    .map(title=>({list:GOAL_TASK_SECTION.heading,input:{title,focused}}));
   if(requests.length===1)await source.add(requests[0].list,requests[0].input);
   else for(let start=0;start<requests.length;start+=30)await source.addMany(requests.slice(start,start+30));
   return requests.length;
  }finally{this.converting.delete(path);}
 }
 async appendGoalReview(goal:LongTermGoal,markdownSection:string,heading='阶段复盘'){
  let line=0;
  await this.changeActive(goal,goal.version,text=>{
   const result=insertGoalReview(text,goal.path,markdownSection,heading);
   line=result.line;
   return result.text;
  });
  return line;
 }
 reviewPath(goal:LongTermGoal,from:string,to:string){
  if(!calendarDay(from)||!calendarDay(to)||from>to)throw new SourceError('conflict');
  return goal.path.slice(0,-3)+' · '+from+' ~ '+to+'.md';
 }
 private reviewAllowed(goalPath:string,path:string){
  return this.owns(goalPath)&&(this.owns(path)||(this.eligible(path)&&path.slice(0,path.lastIndexOf('/')+1)===goalPath.slice(0,goalPath.lastIndexOf('/')+1)));
 }
 reviewTarget(review:GoalReviewSnapshot){
  if(!this.owns(review.path))throw new SourceError('forbidden');
  if(review.noteLink){
   const name=review.noteLink.replace(/\.md$/i,'')+'.md';
   const path=name.includes('/')?name:review.path.slice(0,review.path.lastIndexOf('/')+1)+name;
   if(!this.reviewAllowed(review.path,path))throw new SourceError('forbidden');
   return {kind:'note' as const,path,line:0};
  }
  return {kind:'note' as const,path:review.path,line:review.line};
 }
 async fullReview(review:GoalReviewSnapshot){
  if(!review.noteLink)return review;
  const {path}=this.reviewTarget(review);
  const full=parseSeparateReview(await this.data.read(path),path);
  if(full.from!==review.from||full.to!==review.to||!this.reviewAllowed(review.path,path))throw new SourceError('conflict');
  return full;
 }
 async createGoalReview(goal:LongTermGoal,from:string,to:string,markdown:string){
  const path=this.reviewPath(goal,from,to);
  if(!this.reviewAllowed(goal.path,path))throw new SourceError('forbidden');
  if(await this.data.stat(path))throw new ReviewNoteExists(path);
  this.data.invalidate(goal.path);
  if(goal.status!=='active'||await this.data.read(goal.path)!==goal.version)throw new SourceError('conflict');
  if(!this.reviewAllowed(goal.path,path))throw new SourceError('forbidden');
  const index=goalReviewIndex(markdown,path);
  const entry=insertGoalReview(goal.version,goal.path,index);
  const review=parseGoalReviews(entry.text,goal.path).at(-1)!;
  if(review.from!==from||review.to!==to||!review.noteLink)throw new SourceError('conflict');
  const content='[['+await this.data.shortestLinkPath(goal.path)+']]\n\n'+markdown.trim()+'\n';
  if(!this.reviewAllowed(goal.path,path))throw new SourceError('forbidden');
  await this.data.create(path,content);
  try{
   await this.changeActive(goal,goal.version,()=>entry.text);
  }catch(error){
   this.data.invalidate(path);
   if(this.reviewAllowed(goal.path,path)&&await this.data.read(path)===content)await this.data.trash(path);
   throw error;
  }
  return path;
 }
 async setMetric(goal:LongTermGoal,metric:GoalMetric|null){
  if(metric&&!validMetric(metric))throw new SourceError('conflict');
  await this.changeActive(goal,goal.version,(text,header)=>{
   if(metric){
    header.properties.metric=metric.name;
    header.properties.unit=metric.unit;
   }else{
    delete header.properties.metric;
    delete header.properties.unit;
   }
   return header.bom+this.serialize(header.properties,header.newline)+text.slice(header.end);
  });
 }
 async setCheckinEnabled(goal:LongTermGoal,enabled:boolean){
  await this.changeActive(goal,goal.version,(text,header)=>{
   const properties={...header.properties};
   if(enabled)properties.checkin=true;
   else delete properties.checkin;
   return header.bom+this.serialize(properties,header.newline)+text.slice(header.end);
  });
 }
 async addCheckin(goal:LongTermGoal,input:GoalCheckinInput){
  let saved:GoalCheckinEntry|undefined;
  await this.changeActive(goal,goal.version,(text,header)=>{
   if(header.properties.checkin!==true)throw new SourceError('conflict');
   const result=insertCheckin(text,goal.path,input,this.checkinHeading());
   saved=result.entry;
   return result.text;
  });
  return saved!;
 }
 async updateCheckin(goal:LongTermGoal,entry:GoalCheckinEntry,patch:GoalCheckinPatch){
  let saved:GoalCheckinEntry|undefined;
  await this.changeActive(goal,entry.version,text=>{
   const result=changeCheckin(text,goal.path,entry,patch);
   saved=result.entry;
   return result.text;
  });
  return saved!;
 }
 async removeCheckin(goal:LongTermGoal,entry:GoalCheckinEntry){
  await this.changeActive(goal,entry.version,text=>changeCheckin(text,goal.path,entry).text);
 }
 async setStatus(goal:LongTermGoal,status:GoalStatus){
  await this.change(goal.path,(text,header)=>{
   if(goalStatus(header.properties.status)!==goal.status)throw new SourceError('stale');
   const properties:Record<string,unknown>={...header.properties,status};
   delete properties.pinned;
   if(status==='active')delete properties.closed_on;
   else properties.closed_on=calendarDate(localCalendar(new Date()));
   return header.bom+this.serialize(properties,header.newline)+text.slice(header.end);
  });
 }
}

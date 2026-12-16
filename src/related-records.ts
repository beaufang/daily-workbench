import type { HomeDataService } from './data-service';
import { msg, type ResolvedLocale } from './i18n';
import type { ProgressKind } from './workbench/goal-checkins';
import { wikiLinks, type WikiLink } from './markdown-tokens';
import { parseRecordHeading, type RecordEntry } from './record-service';
import { GOAL_TASK_SECTION, type WorkbenchRecord } from './workbench/parse';

const NON_ASCII=/[^\x20-\x7e]/;
const ZH_COLLATOR=new Intl.Collator('zh-CN');
const ALIAS_DIRTY=/[|[\]\r\n\t]| {2}|^ | $/;
const recordProgressLinkCache=new WeakMap<RecordEntry,{text:string;links:WikiLink[]}>();

function compareTextZh(a:string,b:string):number {
 if(a===b)return 0;
 if(!NON_ASCII.test(a)&&!NON_ASCII.test(b))return a<b?-1:1;
 return ZH_COLLATOR.compare(a,b);
}

export interface RelatedRecords {
 sources:RecordEntry[];
 progress:RecordEntry[];
 missing:boolean;
 ambiguous:boolean;
}

export type RecordTaskRelation='derived'|'mentioned';
export interface RecordTaskLink {task:WorkbenchRecord;relation:RecordTaskRelation}
export interface RecordLinkedTasks {items:RecordTaskLink[];total:number;done:number;doing:number;overdue:number}

const EMPTY_LINKED_TASKS:RecordLinkedTasks={items:[],total:0,done:0,doing:0,overdue:0};

export function progressAlias(title:string):string {
 if(!title)return '未命名任务';
 if(!ALIAS_DIRTY.test(title))return title;
 return title.replace(/[|[\]\r\n]/g,' ').replace(/\s+/g,' ').trim()||'未命名任务';
}

export function taskCapture(kind:ProgressKind,locale:ResolvedLocale,file:string,section:string,title:string,linked?:string){
 const prefix=msg(locale,kind==='issue'?'goalIssue':kind==='lesson'?'goalLesson':'goalProgress');
 return prefix+(locale==='zh'?'：':': ')+'[['+file+'#'+section+'|'+progressAlias(title)+']]'+(linked?' · [['+linked+']]':'')+'\n';
}

function recordSlotKey(record:Pick<RecordEntry,'path'|'line'>):string {
 return record.path+'\0'+record.line;
}

function linkedTaskRank(task:WorkbenchRecord,today:string):number {
 if(task.state==='doing')return 0;
 const active=task.state==='pending';
 if(active&&task.due&&today&&task.due<today)return 1;
 if(active&&task.due&&today&&task.due===today)return 2;
 if(active)return 3;
 if(task.state==='paused')return 4;
 if(task.state==='done')return 5;
 return 6;
}

function compareLinkedTasks(a:RecordTaskLink,b:RecordTaskLink,today:string):number {
 const rankDiff=linkedTaskRank(a.task,today)-linkedTaskRank(b.task,today);
 if(rankDiff)return rankDiff;
 if(a.task.due!==b.task.due){
  if(!a.task.due)return 1;
  if(!b.task.due)return -1;
  return a.task.due<b.task.due?-1:1;
 }
 if(a.relation!==b.relation)return a.relation==='derived'?-1:1;
 return compareTextZh(a.task.title,b.task.title);
}

export class RelatedRecordIndex {
 private readonly sourcesByPath=new Map<string,RecordEntry[]>();
 private readonly progress=new Map<string,RecordEntry[]>();
 private readonly recordTasks=new Map<string,RecordLinkedTasks>();
 private signature?:string;

 constructor(records:readonly RecordEntry[],private readonly data:HomeDataService,tasks?:readonly WorkbenchRecord[],today=''){
  const taskHeadings=new Set([GOAL_TASK_SECTION.heading,data.settings.sections.workbench,'工作台']);
  const tasksByPath=new Map<string,WorkbenchRecord[]>();
  const aliasByPath=new Map<string,Map<string,WorkbenchRecord[]>>();
  const flatTasks:WorkbenchRecord[]=[];
  if(tasks?.length){
   const seenIds=new Set<string>();
   let lastTaskPath='';
   let lastTaskAllowed=false;
   let lastTaskBucket:WorkbenchRecord[]|undefined;
   const visit=(node:WorkbenchRecord)=>{
    if(node.path!==lastTaskPath){
     lastTaskPath=node.path;
     lastTaskAllowed=data.allowed(node.path);
     if(lastTaskAllowed){
      lastTaskBucket=tasksByPath.get(node.path);
      if(!lastTaskBucket){lastTaskBucket=[];tasksByPath.set(node.path,lastTaskBucket);}
     }else lastTaskBucket=undefined;
    }
    if(!lastTaskAllowed||seenIds.has(node.id))return;
    seenIds.add(node.id);
    flatTasks.push(node);
    lastTaskBucket!.push(node);
    for(const child of node.children)visit(child);
   };
   for(const root of tasks)visit(root);
  }
  const hasCand=data.hasLinkCandidates();
  const fileResolveCache=new Map<string,string|null>();
  const resolvePath=(target:string,source:string):string|null=>{
   const hash=target.indexOf('#');
   const filePart=(hash<0?target:target.slice(0,hash)).trim();
   if(!filePart)return data.allowed(source)?source:null;
   const key=hasCand&&!filePart.includes('/')&&!filePart.includes('\\')?filePart:source+'\0'+filePart;
   let resolved=fileResolveCache.get(key);
   if(resolved===undefined){
    resolved=data.resolveLink(filePart,source)?.path??null;
    fileResolveCache.set(key,resolved);
   }
   return resolved;
  };
  const tasksForAlias=(path:string,alias:string)=>{
   let byAlias=aliasByPath.get(path);
   if(!byAlias){
    byAlias=new Map();
    for(const node of tasksByPath.get(path)??[]){
     const key=progressAlias(data.sanitize(node.title,node.path).text);
     const list=byAlias.get(key);
     if(list)list.push(node);
     else byAlias.set(key,[node]);
    }
    aliasByPath.set(path,byAlias);
   }
   return byAlias.get(alias);
  };
  const byRecord=new Map<string,Map<string,RecordTaskLink>>();
  const attach=(record:RecordEntry,task:WorkbenchRecord,relation:RecordTaskRelation)=>{
   const slot=recordSlotKey(record);
   let map=byRecord.get(slot);
   if(!map){map=new Map();byRecord.set(slot,map);}
   const existing=map.get(task.id);
   if(!existing||(existing.relation==='mentioned'&&relation==='derived'))map.set(task.id,{task,relation});
  };
  let lastRecPath='';
  let lastRecAllowed=false;
  let lastRecBucket:RecordEntry[]|undefined;
  for(const record of records){
   if(record.path!==lastRecPath){
    lastRecPath=record.path;
    lastRecAllowed=data.allowed(record.path);
    if(lastRecAllowed){
     lastRecBucket=this.sourcesByPath.get(record.path);
     if(!lastRecBucket){lastRecBucket=[];this.sourcesByPath.set(record.path,lastRecBucket);}
    }else lastRecBucket=undefined;
   }
   if(!lastRecAllowed)continue;
   if(lastRecBucket!.at(-1)!==record)lastRecBucket!.push(record);
   if(!record.text.includes('[[')||!record.text.includes('#')||!record.text.includes('|'))continue;
   let cachedLinks=recordProgressLinkCache.get(record);
   if(!cachedLinks||cachedLinks.text!==record.text){
    cachedLinks={text:record.text,links:wikiLinks(record.text)};
    recordProgressLinkCache.set(record,cachedLinks);
   }
   for(const link of cachedLinks.links){
    if(!link.label||!link.heading||!taskHeadings.has(link.heading))continue;
    const targetPath=resolvePath(link.target,record.path);
    if(!targetPath)continue;
    const alias=progressAlias(link.label);
    this.add(this.progress,targetPath,alias,record);
    const matched=tasksForAlias(targetPath,alias);
    if(matched)for(const task of matched)attach(record,task,'mentioned');
   }
  }
  for(const task of flatTasks){
   const noteHas=task.note.includes('[[')&&task.note.includes('#');
   const refHas=task.reference.includes('[[')&&task.reference.includes('#');
   if(!noteHas&&!refHas)continue;
   const text=noteHas&&refHas?task.note+'\n'+task.reference:(noteHas?task.note:task.reference);
   for(const link of wikiLinks(text)){
    if(!link.heading||!parseRecordHeading(link.heading))continue;
    const hash=link.target.indexOf('#');
    const file=(hash<0?link.target:link.target.slice(0,hash)).trim();
    if(file&&!data.allowed(file))continue;
    const targetPath=resolvePath(link.target,task.path);
    const matches=targetPath?this.lookupSources(targetPath,link.heading):undefined;
    if(!matches||matches.length!==1||matches[0].ambiguous)continue;
    attach(matches[0],task,'derived');
   }
  }
  for(const [slot,map] of byRecord){
   const items=[...map.values()];
   if(items.length>1)items.sort((a,b)=>compareLinkedTasks(a,b,today));
   let done=0,doing=0,overdue=0;
   for(const {task} of items){
    if(task.state==='done')done++;
    else if(task.state==='doing')doing++;
    if((task.state==='pending'||task.state==='doing')&&task.due&&today&&task.due<today)overdue++;
   }
   this.recordTasks.set(slot,{items,total:items.length,done,doing,overdue});
  }
 }

 private lookupSources(path:string,heading:string):RecordEntry[]|undefined{
  const bucket=this.sourcesByPath.get(path);
  if(!bucket)return undefined;
  let single:RecordEntry|undefined;
  let many:RecordEntry[]|undefined;
  for(const record of bucket){
   if(record.heading!==heading)continue;
   if(many){if(many.at(-1)!==record)many.push(record);}
   else if(!single)single=record;
   else if(single!==record){many=[single,record];}
  }
  return many??(single?[single]:undefined);
 }

 private add(index:Map<string,RecordEntry[]>,path:string,key:string,record:RecordEntry){
  const id=path+'\0'+key;
  const rows=index.get(id);
  if(!rows)index.set(id,[record]);
  else if(rows.at(-1)!==record)rows.push(record);
 }

 forRecord(record:RecordEntry):RecordLinkedTasks {
  return this.recordTasks.get(recordSlotKey(record))??EMPTY_LINKED_TASKS;
 }

 hasLinkedTasks():boolean {
  return this.recordTasks.size>0;
 }

 recordLinksSignature():string {
  if(this.signature===undefined){
   const sigParts:string[]=[];
   for(const [slot,{items}] of this.recordTasks){
    sigParts.push(slot+':'+items.map(({task,relation})=>task.id+'@'+task.state+'@'+task.due+'@'+task.priority+'@'+task.title+'@'+relation).join(','));
   }
   this.signature=sigParts.sort().join('|');
  }
  return this.signature;
 }

 forTask(task:WorkbenchRecord):RelatedRecords {
  const result:RelatedRecords={sources:[],progress:[],missing:false,ambiguous:false};
  if(!this.data.allowed(task.path))return result;
  const noteHas=task.note.includes('[[')&&task.note.includes('#');
  const refHas=task.reference.includes('[[')&&task.reference.includes('#');
  if(noteHas||refHas){
   const text=noteHas&&refHas?task.note+'\n'+task.reference:(noteHas?task.note:task.reference);
   for(const link of wikiLinks(text)){
    if(!link.heading||!parseRecordHeading(link.heading))continue;
    const file=link.target.split('#',1)[0].trim();
    if(file&&!this.data.allowed(file))continue;
    const target=this.data.resolveLink(link.target,task.path);
    const matches=target&&this.lookupSources(target.path,link.heading);
    if(!matches?.length){result.missing=true;continue;}
    if(matches.length!==1||matches[0].ambiguous){result.ambiguous=true;continue;}
    const entry=matches[0];
    if(this.data.allowed(entry.path)&&!result.sources.includes(entry))result.sources.push(entry);
   }
  }
  const alias=progressAlias(this.data.sanitize(task.title,task.path).text);
  result.progress=(this.progress.get(task.path+'\0'+alias)??[]).filter(record=>this.data.allowed(record.path));
  return result;
 }
}

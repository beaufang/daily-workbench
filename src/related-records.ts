import type { HomeDataService } from './data-service';
import { msg, type ResolvedLocale } from './i18n';
import type { ProgressKind } from './workbench/goal-checkins';
import { wikiLinks, type WikiLink } from './markdown-tokens';
import { parseRecordHeading, type RecordEntry } from './record-service';
import { GOAL_TASK_SECTION, type WorkbenchRecord } from './workbench/parse';

const NON_ASCII=/[^\x20-\x7e]/;
const ZH_COLLATOR=new Intl.Collator('zh-CN');
const ALIAS_DIRTY=/[|[\]\r\n\t]| {2}|^ | $/;
const CLEAN_TITLE_CHECK=/[[<./\\|\]\r\n\t]| {2}|^ | $|id_(?:rsa|ed25519)/i;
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

export function taskCapture(kind:ProgressKind,locale:ResolvedLocale,file:string,section:string,title:string,linked?:string,duration?:string,extraText?:string){
 const prefix=msg(locale,kind==='issue'?'goalIssue':kind==='lesson'?'goalLesson':'goalProgress');
 const note=extraText?.trim();
 const body=note?' · '+note:'';
 const suffix=duration?(locale==='zh'?'（'+duration+'）':' ('+duration+')'):'';
 return prefix+(locale==='zh'?'：':': ')+'[['+file+'#'+section+'|'+progressAlias(title)+']]'+(linked?' · [['+linked+']]':'')+body+suffix+'\n';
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
 private readonly records:readonly RecordEntry[];
 private sourcesByPath?:Map<string,RecordEntry[]>;
 private readonly progressPaths:string[]=[];
 private readonly progressAliases:string[]=[];
 private readonly progressRecords:RecordEntry[]=[];
 private progress?:Map<string,RecordEntry[]>;
 private readonly rawLinks=new Map<string,RecordTaskLink|RecordTaskLink[]>();
 private readonly recordTasks=new Map<string,RecordLinkedTasks>();
 private readonly today:string;
 private signature?:string;

 constructor(records:readonly RecordEntry[],private readonly data:HomeDataService,tasks?:readonly WorkbenchRecord[],today=''){
  this.records=records;
  this.today=today;
  const taskHeadings=new Set([GOAL_TASK_SECTION.heading,data.settings.sections.workbench,'工作台']);
  const tasksByPath=new Map<string,WorkbenchRecord[]>();
  const aliasByPath=new Map<string,Map<string,WorkbenchRecord[]>>();
  const linkedTasks:WorkbenchRecord[]=[];
  const noExclude=data.settings.policy.excludePaths.length===0;
  if(tasks?.length){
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
    if(!lastTaskAllowed)return;
    lastTaskBucket!.push(node);
    if((node.note.length>0&&node.note.includes('#')&&node.note.includes('[['))||(node.reference.length>0&&node.reference.includes('#')&&node.reference.includes('[['))){
     linkedTasks.push(node);
    }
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
   const bucket=tasksByPath.get(path);
   if(!bucket)return undefined;
   if(bucket.length<=16){
    let single:WorkbenchRecord|undefined;
    let many:WorkbenchRecord[]|undefined;
    const aliasLen=alias.length;
    const isUntitled=alias==='未命名任务';
    for(let i=0;i<bucket.length;i++){
     const node=bucket[i];
     const title=node.title;
     if(noExclude){
      if(title===alias&&title&&!CLEAN_TITLE_CHECK.test(title)){
       if(many)many.push(node);else if(!single)single=node;else many=[single,node];
       continue;
      }
      if(!isUntitled&&title.length<aliasLen&&!title.includes('['))continue;
      if(title&&!CLEAN_TITLE_CHECK.test(title))continue;
     }
     const nodeAlias=progressAlias(data.sanitize(title,node.path).text);
     if(nodeAlias!==alias)continue;
     if(many)many.push(node);else if(!single)single=node;else many=[single,node];
    }
    return many??(single?[single]:undefined);
   }
   let byAlias=aliasByPath.get(path);
   if(!byAlias){
    byAlias=new Map();
    for(const node of bucket){
     const key=noExclude&&node.title&&!CLEAN_TITLE_CHECK.test(node.title)?node.title:progressAlias(data.sanitize(node.title,node.path).text);
     const list=byAlias.get(key);
     if(list)list.push(node);
     else byAlias.set(key,[node]);
    }
    aliasByPath.set(path,byAlias);
   }
   return byAlias.get(alias);
  };
  const attach=(record:RecordEntry,task:WorkbenchRecord,relation:RecordTaskRelation)=>{
   const slot=recordSlotKey(record);
   const prev=this.rawLinks.get(slot);
   if(!prev){
    this.rawLinks.set(slot,{task,relation});
    return;
   }
   if(!Array.isArray(prev)){
    if(prev.task.path===task.path&&prev.task.id===task.id){
     if(prev.relation==='mentioned'&&relation==='derived')prev.relation='derived';
     return;
    }
    this.rawLinks.set(slot,[prev,{task,relation}]);
    return;
   }
   for(const item of prev){
    if(item.task.path===task.path&&item.task.id===task.id){
     if(item.relation==='mentioned'&&relation==='derived')item.relation='derived';
     return;
    }
   }
   prev.push({task,relation});
  };
  let lastRecPath='';
  let lastRecAllowed=false;
  for(let i=0;i<records.length;i++){
   const record=records[i];
   if(!record.text.includes('|')||!record.text.includes('[[')||!record.text.includes('#'))continue;
   if(record.path!==lastRecPath){
    lastRecPath=record.path;
    lastRecAllowed=data.allowed(record.path);
   }
   if(!lastRecAllowed)continue;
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
    this.progressPaths.push(targetPath);
    this.progressAliases.push(alias);
    this.progressRecords.push(record);
    const matched=tasksForAlias(targetPath,alias);
    if(matched)for(const task of matched)attach(record,task,'mentioned');
   }
  }
  for(const task of linkedTasks){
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
 }

 private ensureSourcesByPath():Map<string,RecordEntry[]>{
  if(!this.sourcesByPath){
   const map=new Map<string,RecordEntry[]>();
   let lastPath='';
   let lastAllowed=false;
   let lastBucket:RecordEntry[]|undefined;
   for(let i=0;i<this.records.length;i++){
    const record=this.records[i];
    if(record.path!==lastPath){
     lastPath=record.path;
     lastAllowed=this.data.allowed(record.path);
     if(lastAllowed){
      lastBucket=map.get(record.path);
      if(!lastBucket){lastBucket=[];map.set(record.path,lastBucket);}
     }else lastBucket=undefined;
    }
    if(lastAllowed&&lastBucket![lastBucket!.length-1]!==record)lastBucket!.push(record);
   }
   this.sourcesByPath=map;
  }
  return this.sourcesByPath;
 }

 private ensureProgress():Map<string,RecordEntry[]>{
  if(!this.progress){
   const map=new Map<string,RecordEntry[]>();
   for(let i=0;i<this.progressPaths.length;i++)this.add(map,this.progressPaths[i],this.progressAliases[i],this.progressRecords[i]);
   this.progress=map;
  }
  return this.progress;
 }

 private materializeSlot(slot:string):RecordLinkedTasks{
  const cached=this.recordTasks.get(slot);
  if(cached)return cached;
  const raw=this.rawLinks.get(slot);
  if(!raw)return EMPTY_LINKED_TASKS;
  let result:RecordLinkedTasks;
  if(!Array.isArray(raw)){
   const task=raw.task;
   result={
    items:[raw],
    total:1,
    done:task.state==='done'?1:0,
    doing:task.state==='doing'?1:0,
    overdue:(task.state==='pending'||task.state==='doing')&&task.due&&this.today&&task.due<this.today?1:0,
   };
  }else{
   const items=raw.length>1?[...raw].sort((a,b)=>compareLinkedTasks(a,b,this.today)):[...raw];
   let done=0,doing=0,overdue=0;
   for(const {task} of items){
    if(task.state==='done')done++;
    else if(task.state==='doing')doing++;
    if((task.state==='pending'||task.state==='doing')&&task.due&&this.today&&task.due<this.today)overdue++;
   }
   result={items,total:items.length,done,doing,overdue};
  }
  this.recordTasks.set(slot,result);
  return result;
 }

 private lookupSources(path:string,heading:string):RecordEntry[]|undefined{
  const bucket=this.ensureSourcesByPath().get(path);
  if(!bucket)return undefined;
  let single:RecordEntry|undefined;
  let many:RecordEntry[]|undefined;
  for(const record of bucket){
   if(record.heading!==heading)continue;
   if(many){if(many[many.length-1]!==record)many.push(record);}
   else if(!single)single=record;
   else if(single!==record){many=[single,record];}
  }
  return many??(single?[single]:undefined);
 }

 private add(index:Map<string,RecordEntry[]>,path:string,key:string,record:RecordEntry){
  const id=path+'\0'+key;
  const rows=index.get(id);
  if(!rows)index.set(id,[record]);
  else if(rows[rows.length-1]!==record)rows.push(record);
 }

 forRecord(record:RecordEntry):RecordLinkedTasks {
  return this.materializeSlot(recordSlotKey(record));
 }

 hasLinkedTasks():boolean {
  return this.rawLinks.size>0;
 }

 recordLinksSignature():string {
  if(this.signature===undefined){
   const sigParts:string[]=[];
   for(const slot of this.rawLinks.keys()){
    const {items}=this.materializeSlot(slot);
    sigParts.push(slot+':'+items.map(({task,relation})=>task.path+'#'+task.id+'@'+task.state+'@'+task.due+'@'+task.priority+'@'+task.title+'@'+relation).join(','));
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
  result.progress=(this.ensureProgress().get(task.path+'\0'+alias)??[]).filter(record=>this.data.allowed(record.path));
  return result;
 }
}

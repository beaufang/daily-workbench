import { calendarDate, localCalendar, calendarDay, dailyConfig, type CaptureService } from '../capture-service';
import type { HomeDataService } from '../data-service';
import { IndexedSource, type IndexedFile, type IndexedReader } from '../indexed-source';
import { markdownLines } from '../markdown';
import { hasControlChars, SourceError, normalizePath } from '../source';
import type { Target } from '../settings';
import { BATCH_OUTLINE_MAX_NODES } from './batch-outline';
import { cleanListName } from './lists';
import { addTaskSpent, composeTask, FOCUS_MARK, formatTaskSpentComment, idComment, insertTaskField, missingIdInsertions, normalizeTaskLine, PIN_MARK, priorities, setTaskSpentTotal, taskInlineContent, taskSpan, type TaskDetails, type TaskSpent } from './metadata';
import { nextRecurrenceDates, parseRecurrenceRule } from './recurrence';
import { GOAL_TASK_SECTION, sameChain, scanWorkbench, type WorkbenchRecord, type WorkbenchSnapshot } from './parse';
import { assertSubtree, insertSubtree, maxRelativeDepth, moveSubtree, removeSubtree, reorderSiblingBlock, siblingsOf, type StructurePlan } from './structure';
import { appendEntry, assertSpanCovers, replaceLine, subtreeSpan } from './text';
import { descendants, walk } from './tree';

const NON_ASCII_PATH=/[^\x20-\x7e]/;
function comparePaths(a:string,b:string):number {
 if(a===b)return 0;
 if(!NON_ASCII_PATH.test(a)&&!NON_ASCII_PATH.test(b))return a<b?-1:1;
 return a.localeCompare(b);
}
function cloneWorkbenchTree(row:WorkbenchRecord,counts?:Map<string,number>,recurrenceCompleted?:Map<string,number>):WorkbenchRecord {
 const problem=counts&&counts.get(row.id)!==1?'任务 ID 重复，请在原日记中处理':row.problem;
 const recurrenceCompletions=recurrenceCompleted&&row.recurrenceSeriesId?(recurrenceCompleted.get(row.recurrenceSeriesId)??0):row.recurrenceCompletions;
 const children=row.children.length?row.children.map(child=>cloneWorkbenchTree(child,counts,recurrenceCompleted)):[];
 return {
  path:row.path,
  line:row.line,
  raw:row.raw,
  text:row.text,
  mark:row.mark,
  state:row.state,
  heading:row.heading,
  sections:row.sections.length?row.sections.slice():[],
  before:row.before,
  after:row.after,
  title:row.title,
  reference:row.reference,
  priority:row.priority,
  due:row.due,
  scheduled:row.scheduled,
  note:row.note,
  focused:row.focused,
  pinned:row.pinned,
  recurrence:row.recurrence,
  recordedAt:row.recordedAt,
  ...(row.spent?{spent:{base:row.spent.base,byDate:{...row.spent.byDate},total:row.spent.total}}:{}),
  spentMinutes:row.spentMinutes,
  noteLines:row.noteLines.length?row.noteLines.slice():[],
  invalidDate:row.invalidDate,
  invalidScheduled:row.invalidScheduled,
  completed:row.completed,
  cancelled:row.cancelled,
  paused:row.paused,
  metadataProblem:row.metadataProblem,
  recurrenceRule:row.recurrenceRule?{...row.recurrenceRule}:undefined,
  recurrenceSeriesId:row.recurrenceSeriesId,
  id:row.id,
  list:row.list,
  depth:row.depth,
  parentId:row.parentId,
  ancestors:row.ancestors.length?row.ancestors.slice():[],
  children,
  version:row.version,
  problem,
  blockedBy:row.blockedBy,
  recurrenceCompletions,
  ...(row.goalPath?{goalPath:row.goalPath}:{}),
  ...(row.goalTitle?{goalTitle:row.goalTitle}:{}),
 };
}
function buildLazyById(items:WorkbenchRecord[]):()=>Map<string,WorkbenchRecord> {
 let byIdMap:Map<string,WorkbenchRecord>|undefined;
 return ()=>{
  if(!byIdMap){
   byIdMap=new Map();
   const fill=(node:WorkbenchRecord)=>{
    if(!byIdMap!.has(node.id))byIdMap!.set(node.id,node);
    for(const child of node.children)fill(child);
   };
   for(const root of items)fill(root);
  }
  return byIdMap;
 };
}

export class WorkbenchError extends SourceError {constructor(message:string,code:'conflict'|'stale'='conflict'){super(code);this.message=message;}}
function cleanInput(input:string):string {
 const text=input.trim();if(!text||text.length>1000||hasControlChars(text)||/<!--|-->/u.test(text))throw new WorkbenchError('请输入 1–1000 字的单行内容');return text;
}
const CHECKBOX_PATTERN=/^(\s*(?:[-+*]|\d+[.)])\s+\[)[^\]](\])/;
const COMPLETION_PATTERN=/\s*[✅❌⏸]\uFE0F?\s*\d{4}-\d{2}-\d{2}/g;
const SPENT_PATTERN=/\s*<!--\s*wb:spent=[^\s>]+?\s*-->/g;
function applySpentComment(raw:string,spent:TaskSpent|undefined):string {
 const stripped=raw.replace(SPENT_PATTERN,'');
 const mark=formatTaskSpentComment(spent);
 if(!mark)return normalizeTaskLine(stripped);
 const inserted=/<!--\s*wb:id=/.test(stripped)?stripped.replace(/\s*(<!--\s*wb:id=)/,' '+mark+' $1'):insertTaskField(stripped,mark);
 return normalizeTaskLine(inserted);
}
type WritableTaskState='pending'|'doing'|'done'|'abandoned'|'paused';
function writeTaskState(raw:string,state:WritableTaskState,date:string):string {
 const check={pending:' ',doing:'/',done:'x',abandoned:'-',paused:'='}[state];
 const statusDate={pending:'',doing:'',done:'✅',abandoned:'❌',paused:'⏸'}[state];
 const line=raw.replace(CHECKBOX_PATTERN,'$1'+check+'$2').replace(COMPLETION_PATTERN,'');
 return normalizeTaskLine(statusDate?insertTaskField(line,statusDate+' '+date):line);
}

function validListName(list:string):string{
 const name=cleanListName(list);if(!name)throw new WorkbenchError('请选择一个清单');return name;
}
function parseStepOutline(lines:string[]):{text:string;depth:number}[]{
 const rows:{text:string;depth:number}[]=[];let previous=-1;
 for(const raw of lines){
  if(!raw.trim())continue;
  const text=cleanInput(raw);const indentation=(raw.match(/^[ \t]*/)?.[0]||'').replace(/\t/g,'  ').length;
  if(indentation%2)throw new WorkbenchError('子任务缩进请用每级两个空格');
  const level=indentation/2;
  if(level>1)throw new WorkbenchError('子任务最多三层，缩进不能超过两个空格');
  if(level>previous+1)throw new WorkbenchError('子任务缩进跳跃，每级缩进两个空格');
  rows.push({text,depth:level+2});previous=level;
 }
 return rows;
}
interface WorkbenchEnvironment {isDaily(relative:string,format:string):boolean;id():string}
interface DetailChildDraft {id:string;state:'pending'|'doing'|'done'|'abandoned'|'paused'|'unknown';removed?:boolean}
export interface TaskDetailDraft extends TaskDetails {list:string;children:DetailChildDraft[]}
export interface TaskCreationInput {
 title:string;reference?:string;steps?:string[];priority?:TaskDetails['priority'];due?:string;scheduled?:string;note?:string;focused?:boolean;pinned?:boolean;state?:'pending'|'doing';recurrence?:string;
}
export interface BatchTaskNodeInput {
 title:string;reference?:string;priority?:TaskDetails['priority'];due?:string;scheduled?:string;note?:string;focused?:boolean;pinned?:boolean;state?:'pending'|'doing';recurrence?:string;children?:readonly BatchTaskNodeInput[];
}
interface PreparedBatchNode {
 details:TaskDetails;content:string;mark:' '|'/';children:PreparedBatchNode[];
}
function countBatchNodes(nodes:readonly BatchTaskNodeInput[]):number {
 let total=0;
 for(const node of nodes)total+=1+countBatchNodes(node.children??[]);
 return total;
}
function maxBatchDepth(node:BatchTaskNodeInput):number {
 if(!node.children?.length)return 0;
 let deepest=0;
 for(const child of node.children)deepest=Math.max(deepest,1+maxBatchDepth(child));
 return deepest;
}
interface WorkbenchFile {items:WorkbenchRecord[];allIds:string[];sections:string[];hasRecurrence:boolean}
interface CachedWorkbenchCanonical {
 indexVersion:number;
 policyVersion:number;
 configKey:string;
 sortedRoots:WorkbenchRecord[];
 ids:string[];
 lists:string[];
 counts?:Map<string,number>;
 recurrenceCompleted?:Map<string,number>;
}
export interface GoalTaskFile {path:string; owns():boolean; status(text:string):string|undefined}
 export class WorkbenchService {
 private readonly index:IndexedSource<WorkbenchFile>;
 private cachedSnap?:CachedWorkbenchCanonical;
 constructor(readonly data:HomeDataService,readonly capture:CaptureService,readonly environment:WorkbenchEnvironment,readonly goal?:GoalTaskFile){
  this.index=new IndexedSource<WorkbenchFile>(data,()=>dailyConfig(data,capture),{
   isDaily:(relative,format)=>environment.isDaily(relative,format),
   parse:(text,path)=>{
    const parsed=scanWorkbench(text,path,this.sectionHeading());
    let hasRecurrence=false;
    for(const row of parsed.byId.values())if(row.recurrenceSeriesId){hasRecurrence=true;break;}
    return {items:parsed.items,allIds:parsed.allIds,sections:parsed.sections,hasRecurrence};
   }
  });
 }
 sectionHeading(){return this.goal?GOAL_TASK_SECTION.heading:this.capture.sections().workbench;}
 private section(){return this.goal?GOAL_TASK_SECTION:this.sectionHeading();}
 private run<T>(action:(snapshot:()=>Promise<WorkbenchSnapshot>)=>Promise<T>):Promise<T>{
  return this.index.run(reader=>action(()=>this.goal?this.goalSnapshot():this.snapshotFrom(reader)));
 }
 isDaily(path:string){return this.index.isDaily(path);}
 private inSource(path:string){return this.goal?this.goal.path===path&&this.goal.owns():this.index.inDaily(path);}
 private invalidate(path:string){if(this.goal)this.data.invalidate(path);else this.index.invalidate(path);}
 private write(path:string,transform:(text:string)=>string){
  return this.data.process(path,text=>{
   if(this.goal&&(!this.inSource(path)||this.goal.status(text)!=='active'))throw new WorkbenchError('请先重新开启目标，或检查目标笔记的状态');
   return transform(text);
  });
 }
 markDirty(path:string){this.index.markDirty(path);}
 dropPath(path:string){this.index.dropPath(path);}
 resetIndex(){this.cachedSnap=undefined;this.index.resetIndex();}
 private snapshotCacheKey():string{
  const config=dailyConfig(this.data,this.capture);
  return JSON.stringify([config.root,config.format,this.sectionHeading(),this.goal?.path??'']);
 }
 private applyRecurrenceCompletions(snapshot:WorkbenchSnapshot){
  const completed=new Map<string,number>();
  for(const row of snapshot.byId.values()){
   const series=row.recurrenceSeriesId;
   if(series&&row.state==='done')completed.set(series,(completed.get(series)??0)+1);
  }
  for(const row of snapshot.byId.values()){
   if(row.recurrenceSeriesId)row.recurrenceCompletions=completed.get(row.recurrenceSeriesId)??0;
  }
 }
 private materializeSnapshot(cache:CachedWorkbenchCanonical):WorkbenchSnapshot{
  const items=cache.sortedRoots.map(root=>cloneWorkbenchTree(root,cache.counts,cache.recurrenceCompleted));
  const getById=buildLazyById(items);
  return {items,failures:0,ids:cache.ids.slice(),lists:cache.lists.slice(),get byId(){return getById();}};
 }
 async snapshot(force=false):Promise<WorkbenchSnapshot>{
  if(this.goal){
   const snapshot=await this.run(read=>read());
   if(snapshot.failures)return snapshot;
   this.applyRecurrenceCompletions(snapshot);
   return snapshot;
  }
  return this.index.run(async reader=>{
   let cacheKey:string|undefined;
   if(!force&&this.index.isWarm){
    try{cacheKey=this.snapshotCacheKey();}catch{cacheKey=undefined;}
    if(cacheKey&&this.cachedSnap&&this.cachedSnap.configKey===cacheKey&&this.cachedSnap.indexVersion===this.index.version&&this.cachedSnap.policyVersion===this.data.policyVersion){
     return this.materializeSnapshot(this.cachedSnap);
    }
   }
   const {files,failures}=await reader.collect(force);
   if(failures){
    this.cachedSnap=undefined;
    return this.snapshotFromCollected(files,failures);
   }
   const counts=new Map<string,number>();
   const sections=new Set<string>();
   let hasRecurrence=false;
   for(let i=0;i<files.length;i++){
    const entry=files[i];
    if(!entry.ok)continue;
    if(entry.items.hasRecurrence)hasRecurrence=true;
    for(const id of entry.items.allIds)counts.set(id,(counts.get(id)||0)+1);
    for(const name of entry.items.sections)sections.add(name);
   }
   let hasDupes=false;
   for(const count of counts.values())if(count!==1){hasDupes=true;break;}
   const sortedRoots:WorkbenchRecord[]=[];
   let needsSort=false;
   let prev:WorkbenchRecord|undefined;
   for(let i=files.length-1;i>=0;i--){
    const entry=files[i];
    if(!entry.ok||!entry.items.items.length)continue;
    const firstPath=entry.items.items[0].path;
    const firstAllowed=this.data.allowed(firstPath);
    for(const root of entry.items.items){
     if(root.path===firstPath?!firstAllowed:!this.data.allowed(root.path))continue;
     if(prev){
      const cmp=comparePaths(root.path,prev.path);
      if(cmp>0||(cmp===0&&prev.line>root.line))needsSort=true;
     }
     prev=root;
     sortedRoots.push(root);
    }
   }
   if(needsSort)sortedRoots.sort((a,b)=>comparePaths(b.path,a.path)||a.line-b.line);
   let recurrenceCompleted:Map<string,number>|undefined;
   if(hasRecurrence){
    recurrenceCompleted=new Map<string,number>();
    const collectDone=(node:WorkbenchRecord)=>{
     if(node.recurrenceSeriesId&&node.state==='done')recurrenceCompleted!.set(node.recurrenceSeriesId,(recurrenceCompleted!.get(node.recurrenceSeriesId)??0)+1);
     for(const child of node.children)collectDone(child);
    };
    for(const root of sortedRoots)collectDone(root);
   }
   const canonical:CachedWorkbenchCanonical={
    indexVersion:this.index.version,
    policyVersion:this.data.policyVersion,
    configKey:cacheKey??'',
    sortedRoots,
    ids:[...counts.keys()],
    lists:[...sections],
    counts:hasDupes?counts:undefined,
    recurrenceCompleted,
   };
   if(this.index.isWarm){
    try{cacheKey=cacheKey??this.snapshotCacheKey();}catch{cacheKey=undefined;}
    if(cacheKey){canonical.configKey=cacheKey;this.cachedSnap=canonical;}
   }else this.cachedSnap=undefined;
   return this.materializeSnapshot(canonical);
  });
 }
 private async goalSnapshot():Promise<WorkbenchSnapshot>{
  const goal=this.goal!;
  if(!goal.owns())throw new SourceError('forbidden');
  let text=await this.data.read(goal.path);
  const status=goal.status(text);
  if(status===undefined)throw new SourceError('missing');
  let parsed=scanWorkbench(text,goal.path,GOAL_TASK_SECTION);
  if(status==='active'&&[...parsed.byId.values()].some(row=>row.id.startsWith('line:')&&!row.problem)){
   text=await this.write(goal.path,current=>{
    const latest=scanWorkbench(current,goal.path,GOAL_TASK_SECTION);
    const ids=new Set(latest.allIds);
    const rows=[...latest.byId.values()].filter(row=>row.id.startsWith('line:')&&!row.problem);
    const lines=markdownLines(current);
    for(const row of rows.reverse()){
     const [id]=this.allocateIds(1,ids);
     const start=lines[row.line].start;
     const updated=normalizeTaskLine(insertTaskField(row.raw,'<!-- wb:id='+id+' -->'));
     current=current.slice(0,start)+updated+current.slice(start+row.raw.length);
    }
    return current;
   });
   parsed=scanWorkbench(text,goal.path,GOAL_TASK_SECTION);
  }
  const counts=new Map<string,number>();
  for(const id of parsed.allIds)counts.set(id,(counts.get(id)??0)+1);
  for(const root of parsed.items)for(const row of walk(root)){
   if((counts.get(row.id)??0)>1)row.problem='任务 ID 重复，请在原笔记中处理';
  }
  return {items:parsed.items,byId:parsed.byId,ids:[...counts.keys()],lists:[GOAL_TASK_SECTION.heading],failures:0};
 }
 private async snapshotFrom(reader:IndexedReader<WorkbenchFile>,force=false):Promise<WorkbenchSnapshot>{
  const {files,failures}=await reader.collect(force);
  return this.snapshotFromCollected(files,failures);
 }
 private snapshotFromCollected(files:IndexedFile<WorkbenchFile>[],failures:number):WorkbenchSnapshot{
  const items:WorkbenchRecord[]=[];const counts=new Map<string,number>();const sections=new Set<string>();
  for(const entry of files){
   if(!entry.ok)continue;
   for(const id of entry.items.allIds)counts.set(id,(counts.get(id)||0)+1);for(const name of entry.items.sections)sections.add(name);
  }
  for(let i=files.length-1;i>=0;i--){
   const entry=files[i];
   if(!entry.ok||!entry.items.items.length)continue;
   const firstPath=entry.items.items[0].path;
   const firstAllowed=this.data.allowed(firstPath);
   for(const root of entry.items.items){
    if(root.path===firstPath?!firstAllowed:!this.data.allowed(root.path))continue;
    items.push(cloneWorkbenchTree(root,counts));
   }
  }
  items.sort((a,b)=>comparePaths(b.path,a.path)||a.line-b.line);
  const getById=buildLazyById(items);
  return {items,failures,ids:[...counts.keys()],lists:[...sections],get byId(){return getById();}};
 }
 private async fresh(original:WorkbenchRecord,snapshot:()=>Promise<WorkbenchSnapshot>){
  if(!this.inSource(original.path)||!this.data.allowed(original.path))throw new SourceError('forbidden');
  this.invalidate(original.path);
  const current=await snapshot();if(current.failures)throw new WorkbenchError('部分日记读取失败，暂不写入；请刷新后重试','stale');
  const matches=current.items.flatMap(r=>[...walk(r)]).filter(r=>r.id===original.id);const row=matches[0];
  if(!row&&this.goal&&original.id.startsWith('line:')&&matches.length===0){
   const stripId=new RegExp('\\s*'+idComment.source,'g');
   const normalizedRaw=normalizeTaskLine(original.raw).replace(/\s+/g,' ').trim();
   const fallback=current.items.flatMap(r=>[...walk(r)]).filter(r=>r.path===original.path&&r.line===original.line&&!r.problem&&r.list===original.list&&r.ancestors.length===original.ancestors.length&&r.note===original.note&&normalizeTaskLine(r.raw.replace(stripId,'')).replace(/\s+/g,' ').trim()===normalizedRaw);
   if(fallback.length===1)return fallback[0];
  }
  if(matches.length!==1||!row||row.path!==original.path||row.version!==original.version||row.list!==original.list||!sameChain(row.ancestors,original.ancestors))throw new SourceError('stale');
  if(row.problem)throw new WorkbenchError(row.problem);return row;
 }
 private locate(text:string,original:WorkbenchRecord,structure=false){
  if(!this.inSource(original.path))throw new SourceError('conflict');
  const parsed=scanWorkbench(text,original.path,this.section());const found=parsed.items.flatMap(r=>[...walk(r)]).filter(r=>r.id===original.id);
  const row=found[0];if(found.length!==1||parsed.allIds.filter(id=>id===original.id).length!==1||!row||row.problem||row.version!==original.version||row.list!==original.list||!sameChain(row.ancestors,original.ancestors))throw new SourceError('conflict');
  if(structure&&row.blockedBy)throw new WorkbenchError('先重新打开上层的 '+row.blockedBy);
  return row;
 }
 private async newIds(count:number,snapshot:WorkbenchSnapshot){
  const used=new Set(snapshot.ids);
  for(const row of snapshot.byId.values())if(row.recurrenceSeriesId)used.add(row.recurrenceSeriesId);
  return this.allocateIds(count,used);
 }
 private allocateIds(count:number,used:Set<string>){
  const result:string[]=[];
  for(let i=0;i<count;i++){let id='';for(let attempt=0;attempt<5;attempt++){id=this.environment.id();if(/^[a-zA-Z0-9_-]{1,100}$/.test(id)&&!used.has(id))break;id='';}if(!id)throw new SourceError('conflict');used.add(id);result.push(id);}return result;
 }
 async preview():Promise<Target>{
  if(!this.goal)return this.capture.preview('daily');
  if(!this.goal.owns())throw new SourceError('forbidden');
  return {kind:'note',path:this.goal.path};
 }
 private async writeDestination(transform:(text:string)=>string,destination:Target,expectedContents?:string|null){
  if(!this.goal)return this.capture.writeDaily(transform,destination,expectedContents);
  let before='';let after='';
  await this.write(destination.path,text=>{
   if(expectedContents!==undefined&&expectedContents!==text)throw new SourceError('stale');
   before=text;after=transform(text);return after;
  });
  return {kind:'note' as const,path:destination.path,undo:async()=>{
   await this.write(destination.path,text=>{if(text!==after)throw new SourceError('stale');return before;});
  }};
 }
 private creationMark(snapshot:WorkbenchSnapshot,path:string){
  const now=this.capture.environment.now().getTime();const latest=[...snapshot.byId.values()].reduce((max,row)=>row.path===path&&row.recordedAt?Math.max(max,Date.parse(row.recordedAt)):max,0);
  return ` <!-- wb:created=${new Date(Math.max(now,latest+1)).toISOString()} -->`;
 }
 async missingIds(path:string,text:string){
  if(!this.data.allowed(path)||!this.inSource(path))return [];
  const heading=this.sectionHeading();
  const makeId=()=>this.environment.id();
  const candidates=missingIdInsertions(text,makeId,[],heading);if(!candidates.length)return [];
  const snapshot=await this.snapshot();if(snapshot.failures)throw new WorkbenchError('日记读取失败，暂不补充 ID');
  if(snapshot.items.some(row=>row.path===path&&row.problem?.includes('ID 重复')))return [];
  return candidates.some(edit=>snapshot.ids.some(id=>edit.text.includes('wb:id='+id+' ')))?missingIdInsertions(text,makeId,snapshot.ids,heading):candidates;
 }
 private async reference(input:string,title:string):Promise<string>{
  if(!input.trim())return cleanInput(title);
  const raw=cleanInput(input);if(/^https?:\/\//i.test(raw)){
   let url:URL;try{url=new URL(raw);}catch{throw new WorkbenchError('请输入有效网址');}if(url.username||url.password)throw new WorkbenchError('网址不能包含登录凭据');
   const label=title?cleanInput(title):url.hostname;return `[${label.replace(/[[\]\\]/g,'')}](<${url.href.replace(/[<>]/g,c=>encodeURIComponent(c))}>)`;
  }
  const match=raw.match(/^\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]$/);if(!match)throw new WorkbenchError('请输入 http(s) 网址，或 [[笔记路径]]');
  let path=normalizePath(match[1]);if(!path)throw new SourceError('forbidden');if(!/\.md$/i.test(path))path+='.md';
  if(!path.includes('/')){const files=(await this.data.list()).filter(f=>f.path.split('/').pop()===path);if(files.length!==1)throw new WorkbenchError('笔记不存在或重名，请填写完整路径');path=files[0].path;}
  if(!this.data.allowed(path))throw new SourceError('forbidden');const entry=await this.data.stat(path);if(!entry||entry.folder)throw new WorkbenchError('笔记不存在，请选择已有笔记');
  const link=await this.data.shortestLinkPath(path);
  const label=title?cleanInput(title):match[3]||path.split('/').pop()!.replace(/\.md$/i,'');if(/[|[\]#]/.test(label))throw new WorkbenchError('显示标题不能包含 |、# 或方括号');
  return `[[${link}${match[2]?'#'+match[2]:''}|${label}]]`;
 }
 async add(list:string,input:TaskCreationInput,expected?:Target):Promise<Target&{id:string;undo:()=>Promise<void>}>{
  const batch=await this.addMany([{list,input}],expected);
  return {...batch.target,id:batch.ids[0],undo:batch.undo};
 }
 async addMany(requests:readonly {list:string;input:TaskCreationInput}[],expected?:Target,expectedContents?:string|null){
  return this.run(async readSnapshot=>{
   if(!requests.length||requests.length>30)throw new WorkbenchError('每次可添加 1 到 30 项任务');
   const prepared=[];
   for(const {list,input} of requests){
    const name=validListName(list);
    const details=this.validateDetails({
     title:input.title,reference:input.reference||'',priority:input.priority||'normal',
     due:input.due||'',scheduled:input.scheduled||'',note:input.note||'',focused:input.focused,pinned:input.pinned,recurrence:input.recurrence,
    },!!input.reference?.trim());
    const content=details.reference?await this.reference(details.reference,details.title):cleanInput(details.title);
    const steps=parseStepOutline(input.steps||[]);
    if(steps.length>100)throw new WorkbenchError('每项最多添加 100 个子任务');
    prepared.push({name,details,content,steps,mark:input.state==='doing'?'/':' '});
   }
   const destination=expected||await this.preview();
   this.invalidate(destination.path);
   const snapshot=await readSnapshot();
   if(snapshot.failures)throw new WorkbenchError('部分日记读取失败，暂不写入');
   const ids=await this.newIds(prepared.reduce((total,task)=>total+task.steps.length+1,0),snapshot);
   const created=' ➕ '+calendarDate(localCalendar(this.capture.environment.now()));
   const recorded=this.creationMark(snapshot,destination.path);
   let head=0;
   const inserts=prepared.map(task=>{
    const {name,details,content,steps,mark}=task;
    const root=ids[head++];
    const children=ids.slice(head,head+steps.length);
    head+=steps.length;
    const metadata=created+(details.priority!=='normal'?' '+priorities[details.priority].mark:'')+
     (details.recurrence?' 🔁 '+details.recurrence:'')+
     (details.scheduled?' ⏳ '+details.scheduled:'')+
     (details.due?' 📅 '+details.due:'')+(details.focused?' '+FOCUS_MARK:'')+(details.pinned?' '+PIN_MARK:'');
    const title=normalizeTaskLine(`- [${mark}] ${content}${metadata}${recorded} <!-- wb:id=${root} -->`);
    const outline=steps.map((step,index)=>'\n'+'  '.repeat(step.depth-1)+
     normalizeTaskLine(`- [ ] ${step.text}${created}${recorded} <!-- wb:id=${children[index]} -->`)).join('');
    return {name,root,steps,children,markdown:title+this.noteBlock(details.note,'  ')+outline};
   });
   const newIds=new Set(ids);
   const heading=this.section();
   const written=await this.writeDestination(text=>{
    if(scanWorkbench(text,destination.path,heading).allIds.some(id=>newIds.has(id)))throw new SourceError('conflict');
    const output=inserts.reduce((body,task)=>appendEntry(body,task.name,task.markdown,heading),text);
    const parsed=scanWorkbench(output,destination.path,heading);
    for(const task of inserts){
     const row=parsed.byId.get(task.root);
     if(!row||row.parentId||row.problem||row.list!==task.name)throw new SourceError('conflict');
     const nested=descendants(row);
     if(nested.length!==task.steps.length||nested.some((node,index)=>node.id!==task.children[index]||node.depth!==task.steps[index].depth))throw new SourceError('conflict');
    }
    return output;
   },destination,expectedContents);
   this.invalidate(written.path);
   const undo=()=>this.run(async()=>{
    if(!this.inSource(written.path))throw new SourceError('conflict');
    await written.undo();
    this.invalidate(written.path);
   });
   const target:Target={kind:written.kind,path:written.path};
   return {target,ids:inserts.map(task=>task.root),undo};
  });
 }
 private async prepareBatchNode(input:BatchTaskNodeInput,depth:number):Promise<PreparedBatchNode>{
  if(depth>3)throw new WorkbenchError('超出三层上限，最多支持根任务 → 子任务 → 孙任务');
  const details=this.validateDetails({
   title:input.title,reference:input.reference||'',priority:input.priority||'normal',
   due:input.due||'',scheduled:input.scheduled||'',note:input.note||'',focused:input.focused,pinned:input.pinned,recurrence:input.recurrence,
  },!!input.reference?.trim());
  const content=details.reference?await this.reference(details.reference,details.title):cleanInput(details.title);
  const children:PreparedBatchNode[]=[];
  for(const child of input.children??[])children.push(await this.prepareBatchNode(child,depth+1));
  return {details,content,mark:input.state==='doing'?'/':' ',children};
 }
 private renderBatchTree(
  node:PreparedBatchNode,
  relDepth:number,
  created:string,
  recorded:string,
  nextId:()=>string
 ):{id:string;ids:string[];depths:number[];markdown:string}{
  const id=nextId();
  const indent='  '.repeat(relDepth);
  const metadata=created+(node.details.priority!=='normal'?' '+priorities[node.details.priority].mark:'')+
   (node.details.recurrence?' 🔁 '+node.details.recurrence:'')+
   (node.details.scheduled?' ⏳ '+node.details.scheduled:'')+
   (node.details.due?' 📅 '+node.details.due:'')+(node.details.focused?' '+FOCUS_MARK:'')+(node.details.pinned?' '+PIN_MARK:'');
  const head=indent+normalizeTaskLine(`- [${node.mark}] ${node.content}${metadata}${recorded} <!-- wb:id=${id} -->`)+this.noteBlock(node.details.note,indent+'  ');
  const ids=[id];
  const depths=[relDepth];
  const parts=[head];
  for(const child of node.children){
   const rendered=this.renderBatchTree(child,relDepth+1,created,recorded,nextId);
   ids.push(...rendered.ids);
   depths.push(...rendered.depths);
   parts.push(rendered.markdown);
  }
  return {id,ids,depths,markdown:parts.join('\n')};
 }
 async addTrees(requests:readonly {list:string;node:BatchTaskNodeInput}[],expected?:Target,expectedContents?:string|null):Promise<{target:Target;ids:string[];total:number;undo:()=>Promise<void>}>{
  return this.run(async readSnapshot=>{
   if(!requests.length)throw new WorkbenchError('请至少输入 1 条任务');
   const total=requests.reduce((sum,item)=>sum+countBatchNodes([item.node]),0);
   if(total<1||total>BATCH_OUTLINE_MAX_NODES)throw new WorkbenchError(`单次最多批量添加 ${BATCH_OUTLINE_MAX_NODES} 条任务`);
   const prepared:{name:string;node:PreparedBatchNode}[]=[];
   for(const {list,node} of requests){
    const name=validListName(list);
    prepared.push({name,node:await this.prepareBatchNode(node,1)});
   }
   const destination=expected||await this.preview();
   this.invalidate(destination.path);
   const snapshot=await readSnapshot();
   if(snapshot.failures)throw new WorkbenchError('部分日记读取失败，暂不写入');
   const ids=await this.newIds(total,snapshot);
   const created=' ➕ '+calendarDate(localCalendar(this.capture.environment.now()));
   const recorded=this.creationMark(snapshot,destination.path);
   let head=0;
   const nextId=()=>ids[head++];
   const inserts=prepared.map(item=>({name:item.name,...this.renderBatchTree(item.node,0,created,recorded,nextId)}));
   const newIds=new Set(ids);
   const heading=this.section();
   const written=await this.writeDestination(text=>{
    if(scanWorkbench(text,destination.path,heading).allIds.some(id=>newIds.has(id)))throw new SourceError('conflict');
    const output=inserts.reduce((body,task)=>appendEntry(body,task.name,task.markdown,heading),text);
    const parsed=scanWorkbench(output,destination.path,heading);
    for(const task of inserts){
     const row=parsed.byId.get(task.id);
     if(!row||row.parentId||row.problem||row.list!==task.name)throw new SourceError('conflict');
     const walked=[...walk(row)];
     if(walked.length!==task.ids.length||walked.some((entry,index)=>entry.id!==task.ids[index]||entry.depth!==task.depths[index]+1))throw new SourceError('conflict');
    }
    return output;
   },destination,expectedContents);
   this.invalidate(written.path);
   const undo=()=>this.run(async()=>{
    if(!this.inSource(written.path))throw new SourceError('conflict');
    await written.undo();
    this.invalidate(written.path);
   });
   return {target:{kind:written.kind,path:written.path},ids:inserts.map(task=>task.id),total,undo};
  });
 }
 async addSubtaskTrees(original:WorkbenchRecord,nodes:readonly BatchTaskNodeInput[]):Promise<Target&{ids:string[];total:number;undo:()=>Promise<void>}>{
  return this.run(async readSnapshot=>{
   if(!nodes.length)throw new WorkbenchError('请至少输入 1 条子任务');
   const total=countBatchNodes(nodes);
   if(total<1||total>BATCH_OUTLINE_MAX_NODES)throw new WorkbenchError(`单次最多批量添加 ${BATCH_OUTLINE_MAX_NODES} 条子任务`);
   const row=await this.fresh(original,readSnapshot);
   if(row.depth>=3)throw new WorkbenchError('孙任务不能再添加子任务');
   if(row.blockedBy)throw new WorkbenchError('先重新打开上层的 '+row.blockedBy);
   for(const node of nodes){
    if(row.depth+1+maxBatchDepth(node)>3)throw new WorkbenchError('超出三层上限，最多支持根任务 → 子任务 → 孙任务');
   }
   const prepared:PreparedBatchNode[]=[];
   for(const node of nodes)prepared.push(await this.prepareBatchNode(node,row.depth+1));
   const snapshot=await readSnapshot();
   if(snapshot.failures)throw new WorkbenchError('部分日记读取失败，暂不写入');
   const ids=await this.newIds(total,snapshot);
   const created=' ➕ '+calendarDate(localCalendar(this.capture.environment.now()));
   const recorded=this.creationMark(snapshot,row.path);
   let head=0;
   const nextId=()=>ids[head++];
   const rendered=prepared.map(node=>this.renderBatchTree(node,0,created,recorded,nextId));
   const combined=rendered.map(item=>item.markdown).join('\n');
   const newIds=new Set(ids);
   const heading=this.section();
   let before='',after='';
   await this.write(row.path,text=>{
    const current=this.locate(text,row,true);
    if(current.depth>=3)throw new WorkbenchError('孙任务不能再添加子任务');
    if(scanWorkbench(text,row.path,heading).allIds.some(id=>newIds.has(id)))throw new SourceError('conflict');
    const output=insertSubtree(text,{kind:'node',row:current},combined,undefined,heading);
    const parsed=scanWorkbench(output,row.path,heading);
    const updatedParent=parsed.byId.get(current.id);
    if(!updatedParent||updatedParent.problem||updatedParent.children.length!==current.children.length+rendered.length)throw new SourceError('conflict');
    for(const item of rendered){
     assertSubtree(output,row.path,{id:item.id,ancestors:[...current.ancestors,current.id],list:current.list,ids:item.ids},heading);
    }
    before=text;after=output;return output;
   });
   this.invalidate(row.path);
   return {kind:'note',path:row.path,ids:rendered.map(item=>item.id),total,undo:this.undoWrite(row.path,before,after).undo};
  });
 }
 async referenceTarget(row:WorkbenchRecord):Promise<Target|null> {
  const wiki=row.reference.match(/^\[\[([^|\]]+)/);if(wiki){await this.data.ensureLinkCandidates();return this.data.resolveLink(wiki[1],row.path);}
  if(!/^https?:\/\//i.test(row.reference))return null;
  try{const url=new URL(row.reference);return !url.username&&!url.password?{kind:'url',path:url.href}:null;}catch{return null;}
 }
 display(row:WorkbenchRecord){return this.data.sanitize(row.title,row.path).text;}
 details(row:WorkbenchRecord):TaskDetails{return {title:row.title,reference:row.reference,priority:row.priority,due:row.due,scheduled:row.scheduled,note:row.note,focused:!!row.focused,pinned:!!row.pinned};}
 private validateDetails(input:TaskDetails,optionalTitle=false):TaskDetails{
  const title=optionalTitle&&!input.title.trim()?'':cleanInput(input.title);const reference=input.reference.trim();
  if(!Object.hasOwn(priorities,input.priority))throw new WorkbenchError('优先级无效');
  if(input.due&&!calendarDay(input.due))throw new WorkbenchError('请输入有效的截止日期');
  if(input.scheduled&&!calendarDay(input.scheduled))throw new WorkbenchError('请输入有效的计划日期');
  const note=input.note.replace(/\r\n/g,'\n').trim();if(note.length>10000||hasControlChars(note,true)||/<!--|-->/u.test(note))throw new WorkbenchError('备注最多 10000 字，不能含隐藏标记');
  const recurrence=input.recurrence===undefined?undefined:input.recurrence.trim();
  if(recurrence&&!parseRecurrenceRule(recurrence))throw new WorkbenchError('重复规则无效');
  return {title,reference,priority:input.priority,due:input.due,scheduled:input.scheduled||'',note,focused:input.focused,pinned:input.pinned,...(recurrence!==undefined?{recurrence}:{})};
 }
 private noteBlock(note:string,indentation:string){return note?'\n'+note.split('\n').map(line=>indentation+'> '+line).join('\n'):'';}
 async edit(original:WorkbenchRecord,input:TaskDetails):Promise<{undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);const details=this.validateDetails(input,!!input.reference.trim());
  const content=details.reference?await this.reference(details.reference,details.title):cleanInput(details.title);
  let before='';let after='';
  const heading=this.section();
  await this.write(row.path,text=>{const current=this.locate(text,row);before=text;const lines=markdownLines(text);const first=lines[current.line];const last=lines[current.noteLines.at(-1)??current.line];const nl=text.includes('\r\n')?'\r\n':'\n';const end=text.slice(last.start,last.end).match(/\r?\n$/)?.[0]||'';const indentation=(current.raw.match(/^\s*/)?.[0]||'')+'  ';
   const replacement=composeTask(current,details,content)+this.noteBlock(details.note,indentation).replace(/\n/g,nl)+end;
   const result=text.slice(0,first.start)+replacement+text.slice(last.end);const updated=scanWorkbench(result,row.path,heading).items.flatMap(item=>[...walk(item)]).find(item=>item.id===row.id);if(!updated||updated.problem||updated.list!==row.list||!sameChain(updated.ancestors,row.ancestors))throw new SourceError('conflict');after=result;return result;
  });this.invalidate(row.path);return this.undoWrite(row.path,before,after);
 });}
 async saveDetail(original:WorkbenchRecord,input:TaskDetailDraft):Promise<{undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);const details=this.validateDetails(input,!!input.reference.trim());
  const name=validListName(input.list);
  const ids=input.children.map(child=>child.id);if(ids.length!==row.children.length||new Set(ids).size!==ids.length||row.children.some(child=>!ids.includes(child.id)))throw new SourceError('conflict');
  const structural=name!==row.list||input.children.some((child,index)=>child.removed||child.id!==row.children[index].id);
  const content=details.reference?await this.reference(details.reference,details.title):cleanInput(details.title);
  const date=calendarDate(localCalendar(this.capture.environment.now()));const heading=this.section();let before='';let after='';
  await this.write(row.path,text=>{
   const current=this.locate(text,row,structural);const lines=markdownLines(text);const first=lines[current.line];const last=lines[current.noteLines.at(-1)??current.line];const nl=text.includes('\r\n')?'\r\n':'\n';const ending=text.slice(last.start,last.end).match(/\r?\n$/)?.[0]||'';
   const replacement=composeTask(current,details,content)+this.noteBlock(details.note,(current.raw.match(/^\s*/)?.[0]||'')+'  ').replace(/\n/g,nl)+ending;
   before=text;let result=text.slice(0,first.start)+replacement+text.slice(last.end);
   let parsed=scanWorkbench(result,row.path,heading);
   for(const child of input.children){
    const old=current.children.find(node=>node.id===child.id)!;
    const moved=input.children.findIndex(node=>node.id===child.id)!==current.children.findIndex(node=>node.id===child.id);
    if((child.removed||moved)&&old.blockedBy)throw new WorkbenchError('先重新打开上层的 '+old.blockedBy);
    if(old.problem&&(child.removed||moved||child.state!==old.state))throw new WorkbenchError('子任务需要先在原日记处理：'+(old.title||old.id));
    if(!['pending','doing','done','abandoned','paused','unknown'].includes(child.state))throw new SourceError('conflict');
    if(child.removed||child.state!==old.state){
     if(old.problem)throw new WorkbenchError('子任务需要先在原日记处理：'+(old.title||old.id));
     const node=parsed.byId.get(child.id);if(!node)throw new SourceError('conflict');
     if(child.removed){result=removeSubtree(result,node);parsed=scanWorkbench(result,row.path,heading);continue;}
     if(child.state==='unknown')throw new SourceError('conflict');
     const raw=writeTaskState(node.raw,child.state,date);
     result=replaceLine(result,node.line,raw);parsed=scanWorkbench(result,row.path,heading);
    }
   }
   const kept=input.children.filter(child=>!child.removed);
   for(const [index,child] of kept.entries()){
    let parent=parsed.byId.get(row.id);let position=parent?.children.findIndex(node=>node.id===child.id)??-1;
    if(position<0)throw new SourceError('conflict');
    while(position>index){result=reorderSiblingBlock(result,parent!.children[position],-1,heading);parsed=scanWorkbench(result,row.path,heading);parent=parsed.byId.get(row.id);position--;}
   }
   let updated=parsed.byId.get(row.id);if(!updated||updated.problem)throw new SourceError('conflict');
   if(name!==row.list){result=moveSubtree(result,updated,{kind:'list',name},undefined,heading);parsed=scanWorkbench(result,row.path,heading);updated=parsed.byId.get(row.id);}
   if(!updated||updated.problem||updated.list!==name||!sameChain(updated.ancestors,name===row.list?row.ancestors:[])||updated.children.map(child=>child.id).join('|')!==kept.map(child=>child.id).join('|'))throw new SourceError('conflict');
   const removed=new Set(input.children.filter(child=>child.removed).flatMap(child=>[...walk(current.children.find(node=>node.id===child.id)!)].map(node=>node.id)));
   const expected=[...walk(current)].filter(node=>!removed.has(node.id)).map(node=>node.id).sort();
   if([...walk(updated)].map(node=>node.id).sort().join('|')!==expected.join('|'))throw new SourceError('conflict');
   after=result;return result;
  });this.invalidate(row.path);return this.undoWrite(row.path,before,after);
 });}
 async setFocused(original:WorkbenchRecord,focused:boolean):Promise<{undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);let before='';let after='';
  await this.write(row.path,text=>{const current=this.locate(text,row);before=text;let raw=current.raw.replace(/\s*<!--\s*wb:focus\s*-->/g,'');if(focused)raw=raw.replace(/\s*(<!--\s*wb:id=)/,' '+FOCUS_MARK+' $1');after=replaceLine(text,current.line,normalizeTaskLine(raw));return after;});
  this.invalidate(row.path);return this.undoWrite(row.path,before,after);
 });}
 async setPinned(original:WorkbenchRecord,pinned:boolean):Promise<{undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);let before='';let after='';
  await this.write(row.path,text=>{const current=this.locate(text,row);before=text;let raw=current.raw.replace(/\s*<!--\s*wb:pin\s*-->/g,'');if(pinned)raw=raw.replace(/\s*(<!--\s*wb:id=)/,' '+PIN_MARK+' $1');after=replaceLine(text,current.line,normalizeTaskLine(raw));return after;});
  this.invalidate(row.path);return this.undoWrite(row.path,before,after);
 });}
 private undoWrite(path:string,before:string,after:string){let restored=false;return {undo:()=>this.run(async()=>{if(restored)throw new WorkbenchError('该操作已撤销');if(!this.inSource(path))throw new SourceError('conflict');await this.write(path,text=>{if(text!==after)throw new WorkbenchError('原日记已继续编辑，无法自动撤销，请从日记历史恢复');return before;});this.invalidate(path);restored=true;})};}
 async remove(original:WorkbenchRecord):Promise<{undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);const heading=this.section();let before='';let after='';
  await this.write(row.path,text=>{
   const current=this.locate(text,row,true);const span=subtreeSpan(text,current);assertSpanCovers(current,span);before=text;after=text.slice(0,span.start)+text.slice(span.end);
   const removedIds=[...walk(current)].map(node=>node.id);
   if(scanWorkbench(after,row.path,heading).allIds.some(id=>removedIds.includes(id)))throw new SourceError('conflict');
   return after;
  });this.invalidate(row.path);
  let restored=false;return {undo:()=>this.run(async readSnapshot=>{if(restored)throw new WorkbenchError('该删除已撤销');if(!this.inSource(row.path))throw new SourceError('conflict');const snapshot=await readSnapshot();if(snapshot.failures||snapshot.ids.includes(row.id)||descendants(row).some(node=>snapshot.ids.includes(node.id)))throw new SourceError('conflict');await this.write(row.path,text=>{if(text!==after)throw new WorkbenchError('原日记已继续编辑，无法自动撤销，请从日记历史恢复');return before;});this.invalidate(row.path);restored=true;})};
 });}
 async addSteps(original:WorkbenchRecord,inputs:string[]):Promise<{undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const steps=inputs.filter(s=>s.trim()).map(cleanInput);if(!steps.length||steps.length>100)throw new WorkbenchError('请输入 1–100 个子任务，每行一个');
  const row=await this.fresh(original,readSnapshot);if(row.depth>=3)throw new WorkbenchError('孙任务不能再添加子任务');
  const snapshot=await readSnapshot();if(snapshot.failures)throw new WorkbenchError('部分日记读取失败，暂不写入');const newIds=await this.newIds(steps.length,snapshot);
  const recorded=this.creationMark(snapshot,row.path);
  const heading=this.section();
  let before='',after='';
  await this.write(row.path,text=>{const current=this.locate(text,row,true);
   const offset=taskSpan(text,current).end;const nl=text.includes('\r\n')?'\r\n':'\n';
   const indentation=(current.raw.match(/^\s*/)?.[0]||'')+'  ';
   const created=' ➕ '+calendarDate(localCalendar(this.capture.environment.now()));
   const output=text.slice(0,offset)+(text.slice(0,offset).endsWith('\n')?'':nl)+steps.map((s,i)=>normalizeTaskLine(`${indentation}- [ ] ${s}${created}${recorded} <!-- wb:id=${newIds[i]} -->`)).join(nl)+nl+text.slice(offset);
   const target=scanWorkbench(output,row.path,heading).byId.get(row.id);if(!target||target.problem||target.children.length!==row.children.length+steps.length)throw new SourceError('conflict');
   if(target.children.slice(row.children.length).map(child=>child.id).join('|')!==newIds.join('|'))throw new SourceError('conflict');
   before=text;after=output;return output;
  });this.invalidate(row.path);
  return this.undoWrite(row.path,before,after);
 });}
 async addSubtask(original:WorkbenchRecord,input:TaskCreationInput):Promise<Target&{id:string;undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);if(row.depth>=3)throw new WorkbenchError('孙任务不能再添加子任务');
  const details=this.validateDetails({
   title:input.title,reference:input.reference||'',priority:input.priority||'normal',
   due:input.due||'',scheduled:input.scheduled||'',note:input.note||'',focused:input.focused,pinned:input.pinned,recurrence:input.recurrence,
  },!!input.reference?.trim());
  const content=details.reference?await this.reference(details.reference,details.title):cleanInput(details.title);
  const snapshot=await readSnapshot();if(snapshot.failures)throw new WorkbenchError('部分日记读取失败，暂不写入');
  const [newId]=await this.newIds(1,snapshot);
  const created=' ➕ '+calendarDate(localCalendar(this.capture.environment.now()));
  const recorded=this.creationMark(snapshot,row.path);
  const mark=input.state==='doing'?'/':' ';
  const metadata=created+(details.priority!=='normal'?' '+priorities[details.priority].mark:'')+
   (details.recurrence?' 🔁 '+details.recurrence:'')+
   (details.scheduled?' ⏳ '+details.scheduled:'')+
   (details.due?' 📅 '+details.due:'')+(details.focused?' '+FOCUS_MARK:'')+(details.pinned?' '+PIN_MARK:'');
  const markdown=normalizeTaskLine(`- [${mark}] ${content}${metadata}${recorded} <!-- wb:id=${newId} -->`)+this.noteBlock(details.note,'  ');
  const heading=this.section();
  let before='',after='';
  await this.write(row.path,text=>{
   const current=this.locate(text,row,true);
   if(current.depth>=3)throw new WorkbenchError('孙任务不能再添加子任务');
   if(scanWorkbench(text,row.path,heading).allIds.includes(newId))throw new SourceError('conflict');
   const output=insertSubtree(text,{kind:'node',row:current},markdown,undefined,heading);
   assertSubtree(output,row.path,{id:newId,ancestors:[...current.ancestors,current.id],list:current.list,ids:[newId]},heading);
   before=text;after=output;return output;
  });this.invalidate(row.path);
  return {kind:'note',path:row.path,id:newId,undo:this.undoWrite(row.path,before,after).undo};
 });}
 async moveToParent(original:WorkbenchRecord,target:WorkbenchRecord):Promise<{undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);
  const host=await this.fresh(target,readSnapshot);
  if(row.id===host.id)throw new WorkbenchError('不能把任务拖入它自己下面');
  if(row.parentId===host.id)throw new WorkbenchError('任务已经是它的子任务了');
  for(const node of walk(row))if(node.id===host.id)throw new WorkbenchError('不能把任务拖入它自己的子任务里');
  if(host.depth>=3)throw new WorkbenchError('孙任务不能再添加子任务');
  if(row.blockedBy)throw new WorkbenchError('先重新打开上层的 '+row.blockedBy);
  if(host.blockedBy)throw new WorkbenchError('先重新打开上层的 '+host.blockedBy);
  if(host.depth+1+maxRelativeDepth(row)>3)throw new WorkbenchError('拖入后会有第四层');
  if(row.path===host.path){
   return this.structureWrite(row,(current,text)=>{
    const heading=this.section();
    const parsed=scanWorkbench(text,row.path,heading);
    const targetNode=parsed.byId.get(host.id);if(!targetNode)throw new SourceError('conflict');
    if(targetNode.depth>=3)throw new WorkbenchError('孙任务不能再添加子任务');
    if(targetNode.blockedBy)throw new WorkbenchError('先重新打开上层的 '+targetNode.blockedBy);
    if(targetNode.depth+1+maxRelativeDepth(current)>3)throw new WorkbenchError('拖入后会有第四层');
    return {apply:(body,node)=>moveSubtree(body,node,{kind:'node',row:targetNode},undefined,heading),expected:{ancestors:[...targetNode.ancestors,targetNode.id],list:targetNode.list}};
   },readSnapshot);
  }
  if(this.goal)throw new SourceError('conflict');
  const heading=this.section();
  const sourceInitial=await this.data.read(row.path);
  const sourceCurrent=this.locate(sourceInitial,row,true);
  const span=subtreeSpan(sourceInitial,sourceCurrent);
  assertSpanCovers(sourceCurrent,span);
  const block=sourceInitial.slice(span.start,span.end);
  const movedIds=[...walk(sourceCurrent)].map(node=>node.id);
  const movedSet=new Set(movedIds);
  let targetBefore='',targetAfter='',sourceBefore='',sourceAfter='';
  await this.write(host.path,text=>{
   const hostCurrent=this.locate(text,host,true);
   if(hostCurrent.depth>=3)throw new WorkbenchError('孙任务不能再添加子任务');
   if(hostCurrent.depth+1+maxRelativeDepth(sourceCurrent)>3)throw new WorkbenchError('拖入后会有第四层');
   if(scanWorkbench(text,host.path,heading).allIds.some(id=>movedSet.has(id)))throw new SourceError('conflict');
   targetBefore=text;
   const output=insertSubtree(text,{kind:'node',row:hostCurrent},block,undefined,heading);
   assertSubtree(output,host.path,{id:row.id,ancestors:[...hostCurrent.ancestors,hostCurrent.id],list:hostCurrent.list,ids:movedIds},heading);
   targetAfter=output;return output;
  });
  try{
   await this.write(row.path,text=>{
    const current=this.locate(text,row,true);
    const currentSpan=subtreeSpan(text,current);
    assertSpanCovers(current,currentSpan);
    if(text.slice(currentSpan.start,currentSpan.end)!==block)throw new SourceError('conflict');
    sourceBefore=text;
    const output=removeSubtree(text,current);
    if(scanWorkbench(output,row.path,heading).allIds.some(id=>movedSet.has(id)))throw new SourceError('conflict');
    sourceAfter=output;return output;
   });
  }catch(error){
   let rollbackError='';
   try{
    await this.write(host.path,text=>{
     if(text!==targetAfter)throw new WorkbenchError('目标日记「'+host.path+'」已被继续编辑');
     return targetBefore;
    });
   }catch(caught){
    rollbackError=caught instanceof Error?caught.message:String(caught);
   }
   this.invalidate(host.path);
   if(rollbackError)throw new WorkbenchError('移动任务失败（源「'+row.path+'」仍保留，目标「'+host.path+'」回滚失败：'+rollbackError+'）');
   throw error;
  }
  this.invalidate(row.path);this.invalidate(host.path);
  let restored=false;
  return {undo:()=>this.run(async()=>{
   if(restored)throw new WorkbenchError('该操作已撤销');
   if(!this.inSource(row.path)||!this.inSource(host.path))throw new SourceError('conflict');
   const [currentSource,currentTarget]=await Promise.all([this.data.read(row.path),this.data.read(host.path)]);
   if(currentSource!==sourceAfter||currentTarget!==targetAfter)throw new WorkbenchError('原日记已继续编辑，无法自动撤销，请从日记历史恢复');
   await this.write(row.path,text=>{if(text!==sourceAfter)throw new WorkbenchError('原日记已继续编辑，无法自动撤销，请从日记历史恢复');return sourceBefore;});
   try{
    await this.write(host.path,text=>{if(text!==targetAfter)throw new WorkbenchError('原日记已继续编辑，无法自动撤销，请从日记历史恢复');return targetBefore;});
   }catch(error){
    let rollbackError='';
    try{
     await this.write(row.path,text=>{
      if(text!==sourceBefore)throw new WorkbenchError('源日记「'+row.path+'」已被继续编辑');
      return sourceAfter;
     });
    }catch(caught){
     rollbackError=caught instanceof Error?caught.message:String(caught);
    }
    this.invalidate(row.path);
    if(rollbackError)throw new WorkbenchError('撤销跨日记移动失败（源「'+row.path+'」回滚失败：'+rollbackError+'，目标「'+host.path+'」仍保留）');
    throw error;
   }
   this.invalidate(row.path);this.invalidate(host.path);restored=true;
  })};
 });}
 private async structureWrite(original:WorkbenchRecord,plan:(row:WorkbenchRecord,text:string)=>StructurePlan,readSnapshot:()=>Promise<WorkbenchSnapshot>):Promise<{undo:()=>Promise<void>}>{
  const row=await this.fresh(original,readSnapshot);const heading=this.section();let before='';let after='';
  await this.write(row.path,text=>{
   const current=this.locate(text,row,true);const {apply,expected}=plan(current,text);before=text;
   const output=apply(text,current);
   assertSubtree(output,row.path,{id:row.id,ancestors:expected.ancestors,list:expected.list,ids:[...walk(current)].map(node=>node.id)},heading);
   after=output;return output;
  });this.invalidate(row.path);
  return this.undoWrite(row.path,before,after);
 }
 async promote(original:WorkbenchRecord){return this.run(readSnapshot=>this.structureWrite(original,(row,text)=>{
  if(!row.parentId)throw new WorkbenchError('根任务已经在最外层了，不能提升');
  const heading=this.section();
  const parsed=scanWorkbench(text,row.path,heading);const parent=parsed.byId.get(row.parentId);if(!parent)throw new SourceError('conflict');
  const grand=parent.parentId?parsed.byId.get(parent.parentId):undefined;
  const siblings=grand?grand.children:parsed.items.filter(item=>item.list===parent.list&&!item.parentId);
  const index=siblings.findIndex(sibling=>sibling.id===parent.id)+1;if(index<=0)throw new SourceError('conflict');
  return {apply:(text,current)=>moveSubtree(text,current,grand?{kind:'node',row:grand}:{kind:'list',name:parent.list},index,heading),expected:{ancestors:grand?[...grand.ancestors,grand.id]:[],list:parent.list}};
 },readSnapshot));}
 async demote(original:WorkbenchRecord){return this.run(readSnapshot=>this.structureWrite(original,(row,text)=>{
  if(row.depth>=3)throw new WorkbenchError('孙任务不能再降级，三层已是上限');
  const heading=this.section();
  const siblings=siblingsOf(text,row,heading);const index=siblings.findIndex(sibling=>sibling.id===row.id);
  if(index<=0)throw new WorkbenchError('没有上一个兄弟，不能降为子任务');
  const previous=siblings[index-1];if(previous.depth+1+maxRelativeDepth(row)>3)throw new WorkbenchError('降级后会有第四层');
  return {apply:(text,current)=>moveSubtree(text,current,{kind:'node',row:previous},undefined,heading),expected:{ancestors:[...previous.ancestors,previous.id],list:previous.list}};
 },readSnapshot));}
 async reorderSibling(original:WorkbenchRecord,delta:1|-1){return this.run(readSnapshot=>this.structureWrite(original,(row,text)=>{
  const heading=this.section();
  const siblings=siblingsOf(text,row,heading);const index=siblings.findIndex(sibling=>sibling.id===row.id);const target=index+delta;
  if(index<0||target<0||target>=siblings.length)throw new SourceError('conflict');
  return {apply:(text,current)=>reorderSiblingBlock(text,current,delta,heading),expected:{ancestors:row.ancestors,list:row.list}};
 },readSnapshot));}
 async paste(original:WorkbenchRecord,target:WorkbenchRecord,mode:'child'|'sibling'){return this.run(readSnapshot=>this.structureWrite(original,(row,text)=>{
  if(row.path!==target.path)throw new WorkbenchError('剪切的任务在另一篇日记里，暂不支持跨日记粘贴');
  if(row.id===target.id)throw new WorkbenchError('不能把任务粘贴到它自己下面');
  const heading=this.section();
  const parsed=scanWorkbench(text,row.path,heading);const host=parsed.byId.get(target.id);if(!host)throw new SourceError('conflict');
  for(const node of walk(row))if(node.id===host.id)throw new WorkbenchError('不能粘贴到它自己的子任务里');
  if(mode==='child'){
   if(host.depth>=3)throw new WorkbenchError('孙任务不能再添加子任务');
   if(host.blockedBy)throw new WorkbenchError('先重新打开上层的 '+host.blockedBy);
   if(host.depth+1+maxRelativeDepth(row)>3)throw new WorkbenchError('粘贴后会有第四层');
   return {apply:(text,current)=>moveSubtree(text,current,{kind:'node',row:host},undefined,heading),expected:{ancestors:[...host.ancestors,host.id],list:host.list}};
  }
  const parent=host.parentId?parsed.byId.get(host.parentId):undefined;if(host.parentId&&!parent)throw new SourceError('conflict');
  if(parent?.blockedBy)throw new WorkbenchError('先重新打开上层的 '+parent.blockedBy);
  const depth=parent?parent.depth+1:1;if(depth+maxRelativeDepth(row)>3)throw new WorkbenchError('粘贴后会有第四层');
  const siblings=(parent?parent.children:parsed.items.filter(item=>item.list===host.list&&!item.parentId)).filter(sibling=>sibling.id!==row.id);
  const index=siblings.findIndex(sibling=>sibling.id===host.id)+1;
  return {apply:(text,current)=>moveSubtree(text,current,parent?{kind:'node',row:parent}:{kind:'list',name:host.list},index,heading),expected:{ancestors:parent?[...parent.ancestors,parent.id]:[],list:host.list}};
 },readSnapshot));}
 private async writeState(row:WorkbenchRecord,state:WritableTaskState,nextId?:string,recordedMark='',addSpentMinutes?:number):Promise<{undo:()=>Promise<void>}>{
  let before='';let after='';
  await this.write(row.path,text=>{const current=this.locate(text,row);before=text;
   const date=calendarDate(localCalendar(this.capture.environment.now()));
   if(state==='done'&&current.recurrenceRule&&nextId){
    const next=nextRecurrenceDates(current.recurrenceRule,current.due,current.scheduled,date);
    const nl=text.includes('\r\n')?'\r\n':'\n';
    const source=current.recurrenceSeriesId?current.raw:current.raw.replace(idComment,'<!-- wb:series='+nextId+' --> $&');
    let nextLine=source.replace(CHECKBOX_PATTERN,'$1 $2').replace(COMPLETION_PATTERN,'').replace(/\s*<!--\s*wb:focus\s*-->/g,'').replace(/\s*<!--\s*wb:pin\s*-->/g,'').replace(/\s*<!--\s*wb:created=[^\s>]+?\s*-->/g,'').replace(SPENT_PATTERN,'').replace(/\s*➕\uFE0F?\s*\d{4}-\d{2}-\d{2}/gu,'').replace(/\s+\^[a-zA-Z0-9-]+(?=[ \t]*$)/,'');
    if(next.scheduled){
     if(/[⏳⌛]\uFE0F?\s*\d{4}-\d{2}-\d{2}/u.test(nextLine))nextLine=nextLine.replace(/[⏳⌛]\uFE0F?\s*\d{4}-\d{2}-\d{2}/u,'⏳ '+next.scheduled);
     else nextLine=insertTaskField(nextLine,'⏳ '+next.scheduled);
    }
    if(next.due){
     if(/[📅📆🗓]\uFE0F?\s*\d{4}-\d{2}-\d{2}/u.test(nextLine))nextLine=nextLine.replace(/[📅📆🗓]\uFE0F?\s*\d{4}-\d{2}-\d{2}/u,'📅 '+next.due);
     else nextLine=insertTaskField(nextLine,'📅 '+next.due);
    }
    nextLine=nextLine.replace(idComment,(recordedMark?recordedMark.trimStart()+' ':'')+'<!-- wb:id='+nextId+' -->');
    const completedSource=addSpentMinutes&&addSpentMinutes>0?applySpentComment(source,addTaskSpent(current.spent,date,addSpentMinutes)):source;
    after=replaceLine(text,current.line,normalizeTaskLine(insertTaskField(nextLine,'➕ '+date))+nl+writeTaskState(completedSource,state,date));
   }else{
    const baseRaw=state==='done'&&addSpentMinutes&&addSpentMinutes>0?applySpentComment(current.raw,addTaskSpent(current.spent,date,addSpentMinutes)):current.raw;
    after=replaceLine(text,current.line,writeTaskState(baseRaw,state,date));
   }
   return after;
  });this.invalidate(row.path);return this.undoWrite(row.path,before,after);
 }
 async addSpent(original:WorkbenchRecord,deltaMinutes:number,date?:string):Promise<{spent:TaskSpent|undefined;undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);
  const targetDate=date&&calendarDay(date)?date:calendarDate(localCalendar(this.capture.environment.now()));
  let before='';let after='';let nextSpent:TaskSpent|undefined;
  await this.write(row.path,text=>{
   const current=this.locate(text,row);before=text;
   nextSpent=addTaskSpent(current.spent,targetDate,deltaMinutes);
   after=replaceLine(text,current.line,applySpentComment(current.raw,nextSpent));
   return after;
  });this.invalidate(row.path);
  return {spent:nextSpent,undo:this.undoWrite(row.path,before,after).undo};
 });}
 async setSpent(original:WorkbenchRecord,totalMinutes:number,date?:string):Promise<{spent:TaskSpent|undefined;undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);
  const targetDate=date&&calendarDay(date)?date:calendarDate(localCalendar(this.capture.environment.now()));
  let before='';let after='';let nextSpent:TaskSpent|undefined;
  await this.write(row.path,text=>{
   const current=this.locate(text,row);before=text;
   nextSpent=setTaskSpentTotal(current.spent,totalMinutes,targetDate);
   after=replaceLine(text,current.line,applySpentComment(current.raw,nextSpent));
   return after;
  });this.invalidate(row.path);
  return {spent:nextSpent,undo:this.undoWrite(row.path,before,after).undo};
 });}
 async setStage(original:WorkbenchRecord,target:'pending'|'doing'|'done'|'paused'|'abandoned',options?:{addSpentMinutes?:number}):Promise<{undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);
  if(row.state===target)throw new SourceError('conflict');
  if(target==='done'&&row.recurrenceRule){
   const snapshot=await readSnapshot();
   if(snapshot.failures)throw new WorkbenchError('部分日记读取失败，暂不写入');
   const [nextId]=await this.newIds(1,snapshot);
   return this.writeState(row,target,nextId,this.creationMark(snapshot,row.path),options?.addSpentMinutes);
  }
  return this.writeState(row,target,undefined,'',options?.addSpentMinutes);
 });}
 async postpone(original:WorkbenchRecord,targetDate:string,options?:{moveDue?:boolean}):Promise<{undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);
  const moveDue=!!options?.moveDue;
  const due=moveDue?targetDate:row.due;
  const scheduled=moveDue?(row.scheduled&&row.scheduled>targetDate?targetDate:row.scheduled):targetDate;
  const details=this.validateDetails({...this.details(row),due,scheduled,focused:false},!!row.reference.trim());
  const heading=this.section();
  let before='';let after='';
  await this.write(row.path,text=>{
   const current=this.locate(text,row);before=text;
   const lines=markdownLines(text);const first=lines[current.line];const last=lines[current.noteLines.at(-1)??current.line];
   const nl=text.includes('\r\n')?'\r\n':'\n';const end=text.slice(last.start,last.end).match(/\r?\n$/)?.[0]||'';
   const indentation=(current.raw.match(/^\s*/)?.[0]||'')+'  ';
   let head=composeTask(current,details,taskInlineContent(current.text)||cleanInput(details.title));
   if(current.state==='doing')head=head.replace(CHECKBOX_PATTERN,'$1 $2');
   const replacement=head+this.noteBlock(details.note,indentation).replace(/\n/g,nl)+end;
   const result=text.slice(0,first.start)+replacement+text.slice(last.end);
   const updated=scanWorkbench(result,row.path,heading).items.flatMap(item=>[...walk(item)]).find(item=>item.id===row.id);
   if(!updated||updated.problem||updated.list!==row.list||!sameChain(updated.ancestors,row.ancestors))throw new SourceError('conflict');
   after=result;return result;
  });this.invalidate(row.path);return this.undoWrite(row.path,before,after);
 });}
 async setDoing(original:WorkbenchRecord,doing:boolean):Promise<{undo:()=>Promise<void>}>{return this.setStage(original,doing?'doing':'pending');}
 async setCompleted(original:WorkbenchRecord,done:boolean):Promise<{undo:()=>Promise<void>}>{return this.setStage(original,done?'done':'pending');}
 async setAbandoned(original:WorkbenchRecord,abandoned:boolean):Promise<{undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);
  if(abandoned){if(row.state!=='pending'&&row.state!=='doing')throw new WorkbenchError(row.state==='done'?'已完成的任务需先重新打开，再取消':row.state==='paused'?'已暂停的任务需先恢复，再取消':'这条任务已经取消，请刷新后重试');}
  else if(row.state!=='abandoned')throw new SourceError('conflict');
  return this.writeState(row,abandoned?'abandoned':'pending');
 });}
 async setPaused(original:WorkbenchRecord,paused:boolean):Promise<{undo:()=>Promise<void>}>{return this.run(async readSnapshot=>{
  const row=await this.fresh(original,readSnapshot);
  if(paused){if(row.state!=='pending'&&row.state!=='doing')throw new WorkbenchError(row.state==='done'?'已完成的任务需先重新打开，再暂停':row.state==='abandoned'?'已取消的任务不能暂停':'这条任务已经暂停，请刷新后重试');}
  else if(row.state!=='paused')throw new SourceError('conflict');
  return this.writeState(row,paused?'paused':'pending');
 });}
 async move(original:WorkbenchRecord,list:string){const name=validListName(list);
  return this.run(readSnapshot=>this.structureWrite(original,(row)=>{
   if(row.list===name&&!row.parentId)throw new WorkbenchError('任务已在这个清单中');
   return {apply:(text,current)=>moveSubtree(text,current,{kind:'list',name},undefined,this.section()),expected:{ancestors:[],list:name}};
  },readSnapshot));
 }
 async source(original:WorkbenchRecord):Promise<Target>{
  if(!this.inSource(original.path)||!this.data.allowed(original.path))throw new SourceError('forbidden');this.invalidate(original.path);
  const heading=this.section();
  const parsed=scanWorkbench(await this.data.read(original.path),original.path,heading);const matches=parsed.items.flatMap(r=>[...walk(r)]).filter(r=>r.id===original.id);
  return matches.length===1?{kind:'note',path:original.path,line:matches[0].line}:{kind:'heading',path:original.path,heading:this.sectionHeading()};
 }
 async reload(original:WorkbenchRecord):Promise<WorkbenchRecord>{
  if(!this.inSource(original.path)||!this.data.allowed(original.path))throw new SourceError('forbidden');
  this.invalidate(original.path);
  const snapshot=await this.snapshot();if(snapshot.failures)throw new WorkbenchError('部分日记读取失败，请稍后重试');
  const matches=snapshot.items.flatMap(r=>[...walk(r)]).filter(r=>r.id===original.id);const row=matches[0];
  if(matches.length!==1||!row||row.list!==original.list||!sameChain(row.ancestors,original.ancestors))throw new WorkbenchError('这条任务已在日记中被删除或移动，无法重新读取');
  return row;
 }
}

import { calendarDay } from './calendar';
import { calendarDate, localCalendar, type CaptureService } from './capture-service';
import type { HomeDataService } from './data-service';
import { markdownTags, normalizeTag, wikiLinks } from './markdown-tokens';
import { extractReadingSelectionContext } from './note-annotations';
import type { RecordService } from './record-service';
import { SourceError, hasControlChars, normalizePath } from './source';
import type { Priority } from './task-view-settings';
import { parseGoalValue, type GoalCheckinInput } from './workbench/goal-checkins';
import { cleanListName } from './workbench/lists';
import type { LongTermGoal, LongTermGoals } from './workbench/long-term-goals';
import { GOAL_TASK_SECTION } from './workbench/parse';
import type { WorkbenchService } from './workbench/service';

export const PROTOCOL_ACTION='daily-workbench';
export const PROTOCOL_OPS=['record','task','checkin','annotate','open'] as const;
export type ProtocolOp=typeof PROTOCOL_OPS[number];
export const PROTOCOL_OPEN_VIEWS=['dual','records','tasks','goals','studio','review','daily','weekly','monthly','yearly'] as const;
export type ProtocolOpenView=typeof PROTOCOL_OPEN_VIEWS[number];

export const MAX_PROTOCOL_RECORD_TEXT=10000;
export const MAX_PROTOCOL_TASK_TITLE=1000;
export const MAX_PROTOCOL_TASK_NOTE=10000;
export const MAX_PROTOCOL_CHECKIN_NOTE=500;
export const MAX_PROTOCOL_QUOTE=4000;
export const MAX_PROTOCOL_COMMENT=10000;
export const MAX_PROTOCOL_HEADING=200;

export type ProtocolErrorCode='invalid'|'disabled'|'forbidden'|'missing'|'conflict'|'failed';

export type ProtocolCommand=
 |{op:'record';text:string;tags:string[];note?:string;date?:string;silent:boolean}
 |{op:'task';title:string;list?:string;goal?:string;due?:string;scheduled?:string;priority:Priority;focus:boolean;note:string;silent:boolean}
 |{op:'checkin';goal:string;value?:number;note:string;date?:string;silent:boolean}
 |{op:'annotate';note:string;quote:string;comment:string;heading?:string;silent:boolean}
 |{op:'open';view:ProtocolOpenView;date?:string};

export type ProtocolParseResult={ok:true;command:ProtocolCommand}|{ok:false;op?:ProtocolOp;error:string};

export interface ProtocolResult {
 ok:boolean;
 op?:ProtocolOp;
 message:string;
 path?:string;
 id?:string;
 code?:ProtocolErrorCode;
}

export interface ProtocolHost {
 enabled():boolean;
 now():Date;
 defaultList():string;
 data:HomeDataService;
 capture:CaptureService;
 records:RecordService;
 workbench:WorkbenchService;
 goals:LongTermGoals;
 goalTasks(path:string):Pick<WorkbenchService,'add'>;
 openView(view:ProtocolOpenView,date?:string):Promise<void>;
 afterWrite(op:Exclude<ProtocolOp,'open'>,path:string,silent:boolean):Promise<void>;
 notify(message:string):void;
}

const WRITE_PARAM_KEYS=['text','title','goal','quote','list','due','scheduled','priority','value','comment','tags','note'] as const;

const PRIORITY_ALIASES:Record<string,Priority>={
 highest:'highest','最高':'highest',
 high:'high','高':'high',
 medium:'medium','中':'medium',
 normal:'normal','无':'normal',
 low:'low','低':'low',
 lowest:'lowest','最低':'lowest',
};

const FENCE_LINE=/^ {0,3}(?:`{3,}|~{3,})/;

class ProtocolFailure extends Error {
 constructor(readonly code:ProtocolErrorCode,message:string){super(message);}
}

export function stripForgedComments(text:string):string {
 let value=text;
 let previous='';
 while(value!==previous){
  previous=value;
  value=value.replace(/<!--[\s\S]*?-->/g,'');
 }
 return value.replace(/<!--+>|<!--|-->/g,'');
}

export function sanitizeMultilineText(raw:string):string {
 const normalized=stripForgedComments(raw.replace(/\r\n|\r/g,'\n'));
 let out='';
 for(let i=0;i<normalized.length;i++){
  const code=normalized.charCodeAt(i);
  if(code<=0x08||(code>=0x0b&&code<=0x1f)||code===0x7f||code===0x2028||code===0x2029)continue;
  out+=normalized[i];
 }
 return out.trim();
}

export function sanitizeSingleLineText(raw:string):string {
 const normalized=stripForgedComments(raw);
 let out='';
 for(let i=0;i<normalized.length;i++){
  const code=normalized.charCodeAt(i);
  if(code===0x09||code===0x0a||code===0x0d||code===0x2028||code===0x2029){out+=' ';continue;}
  if(code<=0x1f||code===0x7f)continue;
  out+=normalized[i];
 }
 return out.replace(/\s+/g,' ').trim();
}

function isSafeRawPath(raw:string):boolean {
 if(hasControlChars(raw))return false;
 const replaced=raw.trim().replace(/\\/g,'/');
 if(!replaced||replaced.startsWith('/')||/^[a-z]:/i.test(replaced))return false;
 return !replaced.split('/').some(segment=>segment==='..');
}

function parseBoolParam(raw:string|undefined,name:string):{ok:true;value:boolean}|{ok:false;error:string}{
 if(raw===undefined||raw.trim()==='')return {ok:true,value:false};
 const lowered=raw.trim().toLowerCase();
 if(lowered==='1'||lowered==='true'||lowered==='yes')return {ok:true,value:true};
 if(lowered==='0'||lowered==='false'||lowered==='no')return {ok:true,value:false};
 return {ok:false,error:`参数 ${name} 仅支持 1/0 或 true/false`};
}

function parseDateParam(raw:string|undefined,name:string):{ok:true;value?:string}|{ok:false;error:string}{
 if(raw===undefined||raw.trim()==='')return {ok:true,value:undefined};
 const day=calendarDay(raw.trim());
 if(!day)return {ok:false,error:`参数 ${name} 日期无效，请使用 YYYY-MM-DD`};
 return {ok:true,value:day};
}

function parseTagsParam(raw:string|undefined):{ok:true;value:string[]}|{ok:false;error:string}{
 if(raw===undefined||raw.trim()==='')return {ok:true,value:[]};
 const tags:string[]=[];
 for(const token of raw.trim().split(/[\s,，]+/)){
  if(!token)continue;
  const tag=normalizeTag(token);
  if(!tag)return {ok:false,error:`标签格式无效：${token}`};
  if(!tags.includes(tag))tags.push(tag);
 }
 return {ok:true,value:tags};
}

function parsePriorityParam(raw:string|undefined):{ok:true;value:Priority}|{ok:false;error:string}{
 if(raw===undefined||raw.trim()==='')return {ok:true,value:'normal'};
 const key=raw.trim().toLowerCase();
 const mapped=Object.hasOwn(PRIORITY_ALIASES,key)?PRIORITY_ALIASES[key]:undefined;
 if(!mapped)return {ok:false,error:`优先级无效：${raw.trim()}`};
 return {ok:true,value:mapped};
}

function isProtocolOp(value:string):value is ProtocolOp {
 return (PROTOCOL_OPS as readonly string[]).includes(value);
}

function isProtocolOpenView(value:string):value is ProtocolOpenView {
 return (PROTOCOL_OPEN_VIEWS as readonly string[]).includes(value);
}

function stringEntries(raw:Record<string,unknown>):{ok:true;map:Map<string,string>}|{ok:false;error:string}{
 const map=new Map<string,string>();
 for(const [key,value] of Object.entries(raw)){
  if(value===undefined||value===null)continue;
  if(typeof value!=='string')return {ok:false,error:`参数 ${key} 必须是文本`};
  map.set(key,value);
 }
 return {ok:true,map};
}

function hasParamValue(map:Map<string,string>,key:string):boolean {
 const value=map.get(key);
 return value!==undefined&&value.trim().length>0;
}

export function parseProtocolUrl(uri:string):{ok:true;params:Record<string,string>}|{ok:false;error:string}{
 const trimmed=uri.trim();
 const hashIndex=trimmed.indexOf('#');
 const withoutFragment=hashIndex>=0?trimmed.slice(0,hashIndex):trimmed;
 const match=withoutFragment.match(/^obsidian:\/\/([^/?#]+)(\/?)(?:\?(.*))?$/i);
 if(!match||match[1].toLowerCase()!==PROTOCOL_ACTION){
  return {ok:false,error:'URI 必须以 obsidian://daily-workbench 开头'};
 }
 const params:Record<string,string>={action:PROTOCOL_ACTION};
 const query=match[3];
 if(query){
  for(const part of query.split('&')){
   if(!part)continue;
   const eq=part.indexOf('=');
   const rawKey=eq>=0?part.slice(0,eq):part;
   const rawValue=eq>=0?part.slice(eq+1):'true';
   let key:string;
   let value:string;
   try{
    key=decodeURIComponent(rawKey);
    value=decodeURIComponent(rawValue);
   }catch{
    return {ok:false,error:'URI 参数编码无效，请检查 % 转义'};
   }
   if(key)params[key]=value;
  }
 }
 return {ok:true,params};
}

export function parseProtocolParams(raw:Record<string,unknown>):ProtocolParseResult {
 if(!raw||typeof raw!=='object'||Array.isArray(raw)){
  return {ok:false,error:'协议参数格式无效'};
 }
 const entries=stringEntries(raw);
 if(!entries.ok)return {ok:false,error:entries.error};
 const map=entries.map;

 const rawOp=map.get('op')?.trim().toLowerCase()??'';
 let op:ProtocolOp;
 if(rawOp){
  if(!isProtocolOp(rawOp))return {ok:false,error:`不支持的动作：${rawOp}`};
  op=rawOp;
 }else{
  const actionVal=map.get('action')?.trim().toLowerCase()??'';
  if(isProtocolOp(actionVal)){
   op=actionVal;
  }else if(WRITE_PARAM_KEYS.some(key=>hasParamValue(map,key))){
   return {ok:false,error:'请使用 op=record|task|checkin|annotate|open 指定动作（Obsidian 保留了 action 参数）'};
  }else{
   op='open';
  }
 }

 const silent=parseBoolParam(map.get('silent'),'silent');
 if(!silent.ok)return {ok:false,op,error:silent.error};

 if(op==='open'){
  const rawView=map.get('view')?.trim().toLowerCase()??'';
  const view=rawView||'dual';
  if(!isProtocolOpenView(view))return {ok:false,op,error:`不支持的视图：${view}`};
  const date=parseDateParam(map.get('date'),'date');
  if(!date.ok)return {ok:false,op,error:date.error};
  return {ok:true,command:{op:'open',view,...(date.value?{date:date.value}:{})}};
 }

 if(op==='record'){
  const rawText=map.get('text')??'';
  if(rawText.length>MAX_PROTOCOL_RECORD_TEXT)return {ok:false,op,error:`记录正文超出 ${MAX_PROTOCOL_RECORD_TEXT} 字上限`};
  const text=sanitizeMultilineText(rawText);
  if(!text)return {ok:false,op,error:'记录正文不能为空'};
  const tags=parseTagsParam(map.get('tags'));
  if(!tags.ok)return {ok:false,op,error:tags.error};
  const date=parseDateParam(map.get('date'),'date');
  if(!date.ok)return {ok:false,op,error:date.error};
  const rawNote=map.get('note');
  let note:string|undefined;
  if(rawNote!==undefined&&rawNote.trim()!==''){
   if(!isSafeRawPath(rawNote))return {ok:false,op,error:'参数 note 路径不合法'};
   const cleaned=sanitizeSingleLineText(rawNote);
   if(!cleaned)return {ok:false,op,error:'参数 note 路径不合法'};
   note=cleaned;
  }
  return {ok:true,command:{op:'record',text,tags:tags.value,...(note?{note}:{}),...(date.value?{date:date.value}:{}),silent:silent.value}};
 }

 if(op==='task'){
  const rawTitle=map.get('title')??'';
  if(rawTitle.length>MAX_PROTOCOL_TASK_TITLE)return {ok:false,op,error:`任务标题超出 ${MAX_PROTOCOL_TASK_TITLE} 字上限`};
  const title=sanitizeSingleLineText(rawTitle);
  if(!title)return {ok:false,op,error:'任务标题不能为空'};
  const rawList=map.get('list');
  const rawGoal=map.get('goal');
  const hasList=rawList!==undefined&&rawList.trim()!=='';
  const hasGoal=rawGoal!==undefined&&rawGoal.trim()!=='';
  if(hasList&&hasGoal)return {ok:false,op,error:'参数 list 与 goal 不能同时指定'};
  let list:string|undefined;
  if(hasList){
   const cleaned=cleanListName(sanitizeSingleLineText(rawList));
   if(!cleaned)return {ok:false,op,error:'清单名称无效'};
   list=cleaned;
  }
  let goal:string|undefined;
  if(hasGoal){
   if(!isSafeRawPath(rawGoal))return {ok:false,op,error:'参数 goal 路径不合法'};
   const cleaned=sanitizeSingleLineText(rawGoal);
   if(!cleaned)return {ok:false,op,error:'参数 goal 路径不合法'};
   goal=cleaned;
  }
  const due=parseDateParam(map.get('due'),'due');
  if(!due.ok)return {ok:false,op,error:due.error};
  const scheduled=parseDateParam(map.get('scheduled'),'scheduled');
  if(!scheduled.ok)return {ok:false,op,error:scheduled.error};
  const priority=parsePriorityParam(map.get('priority'));
  if(!priority.ok)return {ok:false,op,error:priority.error};
  const focus=parseBoolParam(map.get('focus'),'focus');
  if(!focus.ok)return {ok:false,op,error:focus.error};
  const rawNote=map.get('note')??'';
  if(rawNote.length>MAX_PROTOCOL_TASK_NOTE)return {ok:false,op,error:`任务备注超出 ${MAX_PROTOCOL_TASK_NOTE} 字上限`};
  const note=sanitizeMultilineText(rawNote);
  return {
   ok:true,
   command:{
    op:'task',title,
    ...(list?{list}:{}),
    ...(goal?{goal}:{}),
    ...(due.value?{due:due.value}:{}),
    ...(scheduled.value?{scheduled:scheduled.value}:{}),
    priority:priority.value,
    focus:focus.value,
    note,
    silent:silent.value,
   },
  };
 }

 if(op==='checkin'){
  const rawGoal=map.get('goal')??'';
  if(!rawGoal.trim())return {ok:false,op,error:'参数 goal 不能为空'};
  if(!isSafeRawPath(rawGoal))return {ok:false,op,error:'参数 goal 路径不合法'};
  const goal=sanitizeSingleLineText(rawGoal);
  if(!goal)return {ok:false,op,error:'参数 goal 不能为空'};
  const rawValue=map.get('value');
  let value:number|undefined;
  if(rawValue!==undefined&&rawValue.trim()!==''){
   value=parseGoalValue(rawValue.trim());
   if(value===undefined)return {ok:false,op,error:'参数 value 必须是大于 0 的数值'};
  }
  const rawNote=map.get('note')??'';
  if(rawNote.length>MAX_PROTOCOL_CHECKIN_NOTE)return {ok:false,op,error:`打卡短注超出 ${MAX_PROTOCOL_CHECKIN_NOTE} 字上限`};
  const note=sanitizeSingleLineText(rawNote);
  const date=parseDateParam(map.get('date'),'date');
  if(!date.ok)return {ok:false,op,error:date.error};
  return {ok:true,command:{op:'checkin',goal,...(value!==undefined?{value}:{}),note,...(date.value?{date:date.value}:{}),silent:silent.value}};
 }

 const rawNote=map.get('note')??'';
 if(!rawNote.trim())return {ok:false,op,error:'参数 note 不能为空'};
 if(!isSafeRawPath(rawNote))return {ok:false,op,error:'参数 note 路径不合法'};
 const note=sanitizeSingleLineText(rawNote);
 if(!note)return {ok:false,op,error:'参数 note 不能为空'};
 const rawQuote=map.get('quote')??'';
 if(rawQuote.length>MAX_PROTOCOL_QUOTE)return {ok:false,op,error:`引文超出 ${MAX_PROTOCOL_QUOTE} 字上限`};
 const quote=sanitizeMultilineText(rawQuote);
 if(!quote)return {ok:false,op,error:'参数 quote 不能为空'};
 const rawComment=map.get('comment')??'';
 if(rawComment.length>MAX_PROTOCOL_COMMENT)return {ok:false,op,error:`批注超出 ${MAX_PROTOCOL_COMMENT} 字上限`};
 const comment=sanitizeMultilineText(rawComment);
 const rawHeading=map.get('heading')??'';
 if(rawHeading.length>MAX_PROTOCOL_HEADING)return {ok:false,op,error:`小节标题超出 ${MAX_PROTOCOL_HEADING} 字上限`};
 const heading=sanitizeSingleLineText(rawHeading);
 return {
  ok:true,
  command:{
   op:'annotate',note,quote,comment,
   ...(heading?{heading}:{}),
   silent:silent.value,
  },
 };
}

function appendRecordSuffix(body:string,suffix:readonly string[]):string {
 if(!suffix.length)return body;
 const lastLine=body.split('\n').at(-1)??'';
 const sep=body.includes('\n')||FENCE_LINE.test(lastLine)?'\n':' ';
 return body+sep+suffix.join(' ');
}

function failureCode(error:unknown):ProtocolErrorCode {
 if(error instanceof ProtocolFailure)return error.code;
 if(error instanceof SourceError)return error.code==='stale'?'conflict':error.code;
 return 'failed';
}

export class ProtocolDispatcher {
 private queue:Promise<unknown>=Promise.resolve();
 constructor(private readonly host:ProtocolHost){}

 handle(raw:Record<string,unknown>):Promise<ProtocolResult>{
  const parsed=parseProtocolParams(raw);
  if(!parsed.ok){
   const result:ProtocolResult={ok:false,...(parsed.op?{op:parsed.op}:{}),code:'invalid',message:parsed.error};
   this.host.notify(result.message);
   return Promise.resolve(result);
  }
  const command=parsed.command;
  if(command.op!=='open'&&!this.host.enabled()){
   const result:ProtocolResult={ok:false,op:command.op,code:'disabled',message:'已关闭 obsidian://daily-workbench 外部写入，请在工作台设置中重新开启'};
   this.host.notify(result.message);
   return Promise.resolve(result);
  }
  const task=this.queue.catch(()=>undefined).then(async()=>{
   try{
    const result=await this.execute(command);
    this.host.notify(result.message);
    return result;
   }catch(error){
    const code=failureCode(error);
    const message=error instanceof Error&&error.message?error.message:'协议操作失败';
    const result:ProtocolResult={ok:false,op:command.op,code,message};
    this.host.notify(result.message);
    return result;
   }
  });
  this.queue=task.catch(()=>undefined);
  return task;
 }

 private async resolveAllowedNotePath(rawNote:string,sourcePath:string,allowDaily:boolean):Promise<string>{
  const normalized=normalizePath(rawNote);
  if(!normalized)throw new ProtocolFailure('forbidden','目标笔记路径不合法');
  if(!this.host.data.allowed(normalized))throw new ProtocolFailure('forbidden','目标笔记位于排除或受保护范围');
  if(!/\.md$/i.test(normalized)){
   const existingRaw=await this.host.data.stat(normalized);
   if(existingRaw&&!existingRaw.folder)throw new ProtocolFailure('invalid','目标仅支持 Markdown 笔记');
  }
  const asMd=/\.md$/i.test(normalized)?normalized:normalized+'.md';
  if(!this.host.data.allowed(asMd))throw new ProtocolFailure('forbidden','目标笔记位于排除或受保护范围');
  await this.host.data.ensureLinkCandidates();
  if(!asMd.includes('/')&&this.host.data.hasAmbiguousBasename(asMd)){
   throw new ProtocolFailure('conflict','存在多篇同名笔记，请使用完整路径');
  }
  const resolved=this.host.data.resolveLink(asMd,sourcePath);
  const candidate=resolved&&resolved.kind!=='url'&&resolved.kind!=='command'&&resolved.kind!=='daily'&&resolved.kind!=='folder'?resolved.path:asMd;
  if(!/\.md$/i.test(candidate)||!this.host.data.allowed(candidate)){
   throw new ProtocolFailure('forbidden','目标笔记位于排除或受保护范围');
  }
  const entry=await this.host.data.stat(candidate);
  if(!entry||entry.folder)throw new ProtocolFailure('missing',`未找到笔记：${rawNote}`);
  if(!allowDaily&&(this.host.workbench.isDaily(candidate)||this.host.records.isDaily(candidate))){
   throw new ProtocolFailure('forbidden','批注目标不能是日记文件');
  }
  return candidate;
 }

 private async resolveActiveGoal(rawGoal:string):Promise<LongTermGoal>{
  const isPath=rawGoal.includes('/')||/\.md$/i.test(rawGoal);
  if(isPath){
   const normalized=normalizePath(rawGoal);
   if(!normalized||!this.host.data.allowed(normalized))throw new ProtocolFailure('forbidden','目标路径位于排除或受保护范围');
   const asMd=/\.md$/i.test(normalized)?normalized:normalized+'.md';
   if(!this.host.data.allowed(asMd))throw new ProtocolFailure('forbidden','目标路径位于排除或受保护范围');
  }
  const goals=await this.host.goals.list(false);
  let matches:LongTermGoal[];
  if(isPath){
   const normalized=normalizePath(rawGoal)!;
   const targetPath=/\.md$/i.test(normalized)?normalized:normalized+'.md';
   matches=goals.filter(goal=>goal.path===targetPath);
  }else{
   matches=goals.filter(goal=>goal.title===rawGoal);
   if(!matches.length){
    const lower=rawGoal.toLocaleLowerCase();
    matches=goals.filter(goal=>goal.title.toLocaleLowerCase()===lower);
   }
  }
  if(!matches.length)throw new ProtocolFailure('missing',`未找到长期目标：${rawGoal}`);
  if(matches.length>1)throw new ProtocolFailure('conflict',`存在多个同名目标，请使用完整路径：${rawGoal}`);
  const goal=matches[0];
  if(!this.host.data.allowed(goal.path))throw new ProtocolFailure('forbidden','目标位于排除或受保护范围');
  if(goal.status!=='active')throw new ProtocolFailure('conflict',`目标「${goal.title}」已归档或状态无效，只读不可写入`);
  return goal;
 }

 private async execute(command:ProtocolCommand):Promise<ProtocolResult>{
  if(command.op==='open'){
   await this.host.openView(command.view,command.date);
   return {ok:true,op:'open',message:'已打开工作台'};
  }

  if(command.op==='record'){
   const target=await this.host.capture.previewAt('daily',command.date);
   let body=command.text;
   const suffix:string[]=[];
   if(command.note){
    const notePath=await this.resolveAllowedNotePath(command.note,target.path,true);
    const hasLink=wikiLinks(body).some(link=>this.host.data.resolveLink(link.target,target.path)?.path===notePath);
    if(!hasLink){
     const link=await this.host.data.shortestLinkPath(notePath);
     if(link)suffix.push('[['+link+']]');
    }
   }
   if(command.tags.length){
    const existing=markdownTags(body);
    for(const tag of command.tags){
     if(!existing.includes(tag))suffix.push(tag);
    }
   }
   body=appendRecordSuffix(body,suffix);
   const created=await this.host.records.create(body,command.date);
   await this.host.afterWrite('record',created.target.path,command.silent);
   return {ok:true,op:'record',path:created.target.path,message:`已写入记录到 ${created.row.date}`};
  }

  if(command.op==='task'){
   const taskInput={
    title:command.title,
    priority:command.priority,
    due:command.due??'',
    scheduled:command.scheduled??'',
    note:command.note,
    focused:command.focus,
   };
   if(command.goal){
    const goal=await this.resolveActiveGoal(command.goal);
    const added=await this.host.goalTasks(goal.path).add(GOAL_TASK_SECTION.heading,taskInput);
    await this.host.afterWrite('task',goal.path,command.silent);
    return {ok:true,op:'task',path:goal.path,id:added.id,message:`已添加任务到目标「${goal.title}」`};
   }
   const listName=command.list||this.host.defaultList();
   const added=await this.host.workbench.add(listName,taskInput);
   await this.host.afterWrite('task',added.path,command.silent);
   return {ok:true,op:'task',path:added.path,id:added.id,message:`已添加任务到「${listName}」`};
  }

  if(command.op==='checkin'){
   const goal=await this.resolveActiveGoal(command.goal);
   if(!goal.checkinEnabled)throw new ProtocolFailure('conflict',`目标「${goal.title}」尚未开启打卡`);
   const parts=localCalendar(this.host.now());
   const today=calendarDate(parts);
   const targetDate=command.date??today;
   if(targetDate>today)throw new ProtocolFailure('invalid','不能对未来日期打卡');
   if(command.value!==undefined&&!goal.metric){
    throw new ProtocolFailure('conflict',`目标「${goal.title}」尚未配置指标，无法记录数值`);
   }
   const input:GoalCheckinInput={
    date:targetDate,
    ...(targetDate===today?{time:parts.hour+':'+parts.minute}:{}),
    ...(command.note?{note:command.note}:{}),
    ...(command.value!==undefined&&goal.metric?{metric:{name:goal.metric.name,unit:goal.metric.unit,value:command.value}}:{}),
   };
   await this.host.goals.addCheckin(goal,input);
   await this.host.afterWrite('checkin',goal.path,command.silent);
   return {ok:true,op:'checkin',path:goal.path,message:`已为目标「${goal.title}」打卡`};
  }

  const todayTarget=await this.host.capture.preview('daily');
  const notePath=await this.resolveAllowedNotePath(command.note,todayTarget.path,false);
  const source=await this.host.data.read(notePath);
  const extracted=extractReadingSelectionContext(source,command.quote,command.heading);
  const created=await this.host.records.annotateNote({
   notePath,
   heading:command.heading??extracted?.heading,
   quote:extracted?.quote||command.quote,
   comment:command.comment,
   quoteMeta:extracted?.quoteMeta,
  });
  await this.host.afterWrite('annotate',created.target.path,command.silent);
  return {ok:true,op:'annotate',path:created.target.path,message:'已写入文章批注到今日日记'};
 }
}

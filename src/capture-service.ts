import type { HomeDataService } from './data-service';
import { SourceError, hasControlChars, normalizePath } from './source';
import type { Target } from './settings';
import { appendSection, fenceClose, fenceOpen, markdownLines } from './markdown';
import { calendarDay } from './calendar';
export { calendarDay } from './calendar';
export type CaptureMode='daily'|'task';
export interface CalendarParts { year:string;month:string;day:string;hour:string;minute:string;second:string }
export function localCalendar(now:Date,timeZone?:string):CalendarParts {
 const zone=timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now);
 return Object.fromEntries(parts.map(p=>[p.type,p.value])) as unknown as CalendarParts;
}
export function calendarDate(parts:CalendarParts){return `${parts.year}-${parts.month}-${parts.day}`;}
export function calendarShiftParts(now:Date,days:number):CalendarParts{
 const parts=localCalendar(now);
 const [year,month,day]=new Date(Date.UTC(+parts.year,+parts.month-1,+parts.day+days)).toISOString().slice(0,10).split('-');
 return {...parts,year,month,day};
}
export function calendarPartsFor(date:string,now:Date):CalendarParts|null{const day=calendarDay(date);if(!day)return null;const parts=localCalendar(now);const [year,month,dayPart]=day.split('-');return {...parts,year,month,day:dayPart};}
export function composeRecord(content:string,time:string):string {
 const lines=content.replace(/\r\n|\r/g,'\n').split('\n').map(line=>line.replace(/[ \t]+$/,''));
 while(lines.length&&!lines[0].trim())lines.shift();
 while(lines.length&&!lines.at(-1)!.trim())lines.pop();
 return '### '+time+'\n'+lines.join('\n');
}
export class RecordTimeError extends SourceError {constructor(message:string){super('conflict');this.message=message;}}
export function validateRecordBody(text:string,allowEmpty=false):string {
 const lines=text.replace(/\r\n|\r/g,'\n').split('\n').map(line=>line.replace(/[ \t]+$/,''));
 while(lines.length&&!lines[0].trim())lines.shift();
 while(lines.length&&!lines.at(-1)!.trim())lines.pop();
 const value=lines.join('\n');
 if(!allowEmpty&&!value.trim())throw new RecordTimeError('记录内容不能为空');
 if(value.length>10000||hasControlChars(value,true))throw new RecordTimeError('记录内容最多 10000 字，且不能包含控制字符');
 if(lines.some(line=>/^ {0,3}#{1,3}(?:\s|$)/.test(line)))throw new RecordTimeError('记录正文不能包含行首 # 到 ### 的标题行，它们会切断这条记录');
 return value;
}
const RECORD_META_COMMENT=/^<!--\s*wb:(?:star|distilled=\[\[[^\]\r\n]+\]\]|quote\s+[^\r\n]*?)\s*-->(?:\s*<!--\s*wb:(?:star|distilled=\[\[[^\]\r\n]+\]\]|quote\s+[^\r\n]*?)\s*-->)*\s*$/;
export function assertRecordBlockSafe(composed:string,sectionHeading:string,message:string){
 let fence:{mark:string;length:number}|null=null;
 for(const raw of composed.replace(/\r\n|\r/g,'\n').split('\n')){
  if(fence){
   if(fenceClose(raw,fence))fence=null;
   continue;
  }
  const opened=fenceOpen(raw);
  if(opened){fence=opened;continue;}
  if(raw.startsWith('<!--')&&!RECORD_META_COMMENT.test(raw.trim()))throw new RecordTimeError(message);
 }
 const probe='## '+sectionHeading+'\n'+composed+'\n### 23:59:59\n__probe__';
 const lines=markdownLines(probe);
 const sentinel=lines.at(-2);
 if(!sentinel?.heading||sentinel.heading.level!==3||sentinel.heading.text!=='23:59:59')throw new RecordTimeError(message);
}
export function resolveRecordTime(text:string,parts:CalendarParts):string {
 const taken=new Set<string>();
 for(const line of markdownLines(text))if(line.heading)taken.add(line.heading.text);
 const pad=(value:number)=>String(value).padStart(2,'0');
 let hour=+parts.hour,minute=+parts.minute,second=+parts.second;
 for(let guard=0;guard<3600;guard++){
  const time=pad(hour)+':'+pad(minute)+':'+pad(second);
  if(!taken.has(time))return time;
  second++;if(second>59){second=0;minute++;if(minute>59){minute=0;hour=(hour+1)%24;}}
 }
 throw new RecordTimeError('记录时间顺延 3600 秒仍全部被占用，找不到空闲的时间标题，请先整理日记再写入');
}
export interface DailyConfig {folder:Target;format:string;template?:Target;source?:'manual'|'core'|'periodic'}
export const ATTACHMENT_MAX_BYTES=20*1024*1024;
const ATTACHMENT_MIME_EXT:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp','image/avif':'avif','image/bmp':'bmp','image/svg+xml':'svg'};
export function attachmentExt(name:string|undefined,mime:string):string{
 const dot=name?name.lastIndexOf('.'):0;
 if(name&&dot>0){const ext=name.slice(dot+1);if(/^[a-z0-9]{1,8}$/i.test(ext))return ext.toLowerCase();}
 return ATTACHMENT_MIME_EXT[mime.toLowerCase()]??'bin';
}
export function attachmentStem(parts:CalendarParts):string{return parts.year+parts.month+parts.day+'-'+parts.hour+parts.minute+parts.second;}
const ATTACHMENT_IMAGE_EXT=new Set(['avif','bmp','gif','jpeg','jpg','png','svg','webp']);
export function embedAttachment(path:string){return '![['+path+']]';}
export function isImagePath(path:string){return ATTACHMENT_IMAGE_EXT.has((path.split('.').pop()??'').toLowerCase());}
export function removeAttachmentEmbed(text:string,path:string){
 const embed=embedAttachment(path);const index=text.indexOf(embed);if(index<0)return text;
 let start=index;let end=index+embed.length;
 if(end<text.length&&text[end]==='\n')end++;else if(start>0&&text[start-1]==='\n')start--;
 return text.slice(0,start)+text.slice(end);
}
export function attachmentDestination(setting:unknown,sourcePath:string):string{
 const folder=typeof setting==='string'?setting.trim().replace(/\\/g,'/'):'';
 if(!folder||folder==='/')return '';
 if(folder!=='.'&&!folder.startsWith('./'))return folder;
 const parent=sourcePath.slice(0,Math.max(0,sourcePath.lastIndexOf('/')));
 return [parent,folder.slice(2)].filter(Boolean).join('/');
}
export function normalizeDailyRoot(raw:string):string|null {
 const trimmed=raw.trim().replace(/\\/g,'/').replace(/^\/+|\/+$/g,'');
 if(!trimmed)return '';
 return normalizePath(trimmed);
}
export function dailyConfig(data:{allowed(path:string):boolean},capture:CaptureService):DailyConfig&{root:string}{
 const config=capture.environment.daily();
 const root=config&&config.folder.kind==='folder'?normalizeDailyRoot(config.folder.path):null;
 if(!config||root===null||(root&&!data.allowed(root)))throw new SourceError('missing');
 const format=config.format.trim().replace(/\\/g,'/').replace(/\/{2,}/g,'/').replace(/^\/+|\/+$/g,'');
 return {...config,root,format};
}
interface CaptureEnvironment {
 now():Date;
 format(parts:CalendarParts,format:string):string;
 daily():DailyConfig|null;
 attachmentPath?(filename:string,sourcePath:string):Promise<string>;
}
export class CaptureDraft {
 input='';busy=false;mode:CaptureMode='daily';target?:Target;error?:SourceError;
 undo?:()=>Promise<void>;
 constructor(readonly service:CaptureService){}
 async select(mode:CaptureMode){this.mode=mode;this.target=undefined;this.error=undefined;try{this.target=await this.service.preview(mode);}catch(error){this.error=error instanceof SourceError?error:new SourceError();}}
 async submit():Promise<boolean>{
  if(this.busy||!this.target||!this.input.trim())return false;this.busy=true;this.error=undefined;
  try{const written=await this.service.submit(this.mode,this.input,this.target);this.undo=written.undo;this.input='';return true;}catch(error){this.error=error instanceof SourceError?error:new SourceError();return false;}finally{this.busy=false;}
 }
 async undoLast():Promise<boolean>{
  if(this.busy||!this.undo)return false;
  const undo=this.undo;
  this.undo=undefined;this.busy=true;
  try{await undo();return true;}
  finally{this.busy=false;}
 }
}
export class CaptureService {
 private attachmentWrites:Promise<unknown>=Promise.resolve();
 constructor(readonly data:HomeDataService,readonly environment:CaptureEnvironment){}
 sections(){return this.data.settings.sections;}
 async preview(mode:CaptureMode):Promise<Target>{
  return this.previewAt(mode);
 }
 async previewAt(mode:CaptureMode,date?:string):Promise<Target>{
  const parts=date!==undefined?calendarPartsFor(date,this.environment.now()):localCalendar(this.environment.now());
  if(!parts)throw new SourceError('missing');
  const config=dailyConfig(this.data,this);if(!config.format)throw new SourceError('missing');
  const name=this.environment.format(parts,config.format);const path=normalizePath(config.root?config.root+'/'+name+'.md':name+'.md');if(!path||!this.data.allowed(path))throw new SourceError('forbidden');
  const headings=this.sections();
  return {kind:'heading',path,heading:mode==='task'?headings.quickTask:headings.records};
 }
 async submit(mode:CaptureMode,content:string,expected?:Target):Promise<Target&{undo:()=>Promise<void>}>{
  const value=mode==='daily'?validateRecordBody(content):content;
  if(!value.trim())throw new SourceError();
  const target=await this.preview(mode);if(expected&&(expected.path!==target.path||expected.heading!==target.heading))throw new SourceError('conflict');
  const parts=localCalendar(this.environment.now());
  const heading=target.heading!;
  const undo=await this.commit(target.path,text=>{
   if(mode==='task')return appendSection(text,heading,'- [ ] '+value,2);
   const composed=composeRecord(value,resolveRecordTime(text,parts));
   assertRecordBlockSafe(composed,heading,'记录内容无法写成完整的记录块，请检查未闭合的标记后再保存');
   return appendSection(text,heading,composed,2);
  });
  return {...target,undo};
 }
 async openDaily():Promise<Target>{const target=await this.preview('daily');await this.ensureDaily(target.path);return {kind:'note',path:target.path};}
 async saveAttachment(file:{name?:string;type:string;size:number;arrayBuffer():Promise<ArrayBuffer>},sourcePath?:string):Promise<string>{
  if(file.size<=0)throw this.attachmentError(file.name,'附件为空');
  if(file.size>ATTACHMENT_MAX_BYTES)throw this.attachmentError(file.name,'附件超过 20 MB');
  const stem=attachmentStem(localCalendar(this.environment.now()));
  const ext=attachmentExt(file.name,file.type);
  const write=this.attachmentWrites.catch(()=>undefined).then(async()=>{
   try{
    const source=sourcePath??(await this.preview('daily')).path;
    if(!this.data.allowed(source))throw new SourceError('forbidden');
    const resolved=await this.environment.attachmentPath?.(stem+'.'+ext,source);
    const path=resolved&&normalizePath(resolved);
    if(!path)throw new SourceError('missing');
    if(!this.data.allowed(path))throw new SourceError('forbidden');
    await this.data.createBinary(path,await file.arrayBuffer());
    return path;
   }catch(error){
    const blocked=error instanceof SourceError&&error.code==='forbidden';
    throw this.attachmentError(file.name,blocked?'附件目标位于排除范围，请检查 Obsidian 附件设置':'无法保存附件，请检查日记来源与 Obsidian 附件设置');
   }
  });
  this.attachmentWrites=write;
  return write;
 }
 private attachmentError(name:string|undefined,message:string):SourceError{const error=new SourceError('failed');error.message=name?message+'：'+name:message;return error;}
 async openDailyAt(date:string):Promise<Target>{
  const parts=calendarPartsFor(date,this.environment.now());if(!parts)throw new SourceError('missing');
  const config=dailyConfig(this.data,this);if(!config.format)throw new SourceError('missing');
  const name=this.environment.format(parts,config.format);const path=normalizePath(config.root?config.root+'/'+name+'.md':name+'.md');if(!path||!this.data.allowed(path))throw new SourceError('forbidden');
  await this.ensureDaily(path,undefined,parts);return {kind:'note',path};
 }
 async writeDaily(transform:(text:string)=>string,expected?:Target,expectedContents?:string|null):Promise<Target&{undo:()=>Promise<void>}>{
  return this.writeDailyAt(undefined,transform,expected,expectedContents);
 }
 async writeDailyAt(date:string|undefined,transform:(text:string)=>string,expected?:Target,expectedContents?:string|null):Promise<Target&{undo:()=>Promise<void>}>{
  const parts=date!==undefined?calendarPartsFor(date,this.environment.now()):localCalendar(this.environment.now());
  if(!parts)throw new SourceError('missing');
  const target=await this.previewAt('daily',date);if(expected&&expected.path!==target.path)throw new SourceError('conflict');
  return {kind:'note',path:target.path,undo:await this.commit(target.path,transform,expectedContents,parts)};
 }
 private async commit(path:string,transform:(text:string)=>string,expected?:string|null,parts=localCalendar(this.environment.now())):Promise<()=>Promise<void>>{
  let before='',after='';
  const apply=(text:string,existing:boolean)=>{
   if(expected!==undefined&&(expected===null?existing:!existing||text!==expected))throw new SourceError('conflict');
   before=text;after=transform(text);return after;
  };
  if(!(await this.ensureDaily(path,text=>apply(text,false),parts)))await this.data.process(path,text=>apply(text,true));
  let restored=false;
  return async()=>{
   if(restored)throw new SourceError('conflict');
   await this.data.process(path,text=>{
    if(text!==after)throw new RecordTimeError('原日记已继续编辑，无法自动撤销。');
    return before;
   });
   restored=true;
  };
 }
 private async ensureDaily(path:string,transform?:(text:string)=>string,parts=localCalendar(this.environment.now())):Promise<boolean>{
  const entry=await this.data.stat(path);if(entry){if(entry.folder)throw new SourceError('conflict');return false;}
  const config=this.environment.daily();if(!config)throw new SourceError('missing');let text='';
  if(config.template){
   if(!this.data.allowed(config.template.path))throw new RecordTimeError('日记模板位于排除目录中，无法自动创建日记：'+config.template.path);
   let raw:string;
   try{raw=await this.data.read(config.template.path);}catch{throw new RecordTimeError('无法读取日记模板，无法自动创建日记：'+config.template.path);}
   const title=path.split('/').pop()!.replace(/\.md$/,'');text=raw.replace(/{{\s*(date|time)(?::([^}]+))?\s*}}/g,(_m,kind:string,format:string)=>this.environment.format(parts,format?.trim()||(kind==='date'?config.format:'HH:mm'))).replace(/{{\s*title\s*}}/g,title);
  }
  if(transform)text=transform(text);
  const root=normalizeDailyRoot(config.folder.path);if(root===null||(root&&(!this.data.allowed(root)||!path.startsWith(root+'/'))))throw new SourceError('forbidden');
  const lastSlash=path.lastIndexOf('/');
  if(lastSlash>0){const parent=path.slice(0,lastSlash);const segments=parent.split('/');for(let i=root?root.split('/').length:1;i<=segments.length;i++){const folder=segments.slice(0,i).join('/');if(!(await this.data.stat(folder)))await this.data.mkdir(folder);}}
  try{await this.data.create(path,text);return true;}catch(error){const existing=await this.data.stat(path);if(!existing||existing.folder)throw error;return false;}
 }
}

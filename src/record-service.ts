import { CaptureService, RecordTimeError, calendarDate, calendarPartsFor, composeRecord, localCalendar, resolveRecordTime, dailyConfig, validateRecordBody } from './capture-service';
import type { HomeDataService } from './data-service';
import { IndexedSource } from './indexed-source';
import { fenceClose, fenceOpen, markdownLines, appendSection, splitRawLines } from './markdown';
import { hasTag, markdownTags, normalizeTag } from './markdown-tokens';
import { SourceError } from './source';
import { adjustedQuote, prepareNoteSource, withQuoteKind, type AnnotationKind, type NoteAnnotation, QUOTE_META_COMMENT_PATTERN, formatNoteAnnotationBody, formatQuoteMetaComment, parseQuoteMetaComment, sanitizeQuoteForRecord, type QuoteAnchorMeta } from './note-annotations';
import type { Target } from './settings';

export interface RecordEntry {path:string;date:string;time:string;heading:string;text:string;line:number;lastLine:number;version:string;ambiguous?:true;starred?:true;distilled?:string[];quoteMeta?:QuoteAnchorMeta}
export interface RecordSnapshot {items:RecordEntry[];failures:number;dates?:string[]}
interface RecordEnvironment {isDaily(relative:string,format:string):boolean;date(relative:string,format:string):string|null}
export class RecordError extends SourceError {constructor(message:string){super('conflict');this.message=message;}}

export const RECORD_STAR_MARK='<!-- wb:star -->';
const RECORD_STAR_PATTERN=/(?:^|\n)[ \t]*<!--\s*wb:star\s*-->[ \t]*(?=\n|$)|[ \t]*<!--\s*wb:star\s*-->/g;
const RECORD_DISTILL_PATTERN=/<!--\s*wb:distilled=\[\[([^\]\r\n]+)\]\]\s*-->/g;
const RECORD_DISTILL_LINE=/(?:^|\n)[ \t]*<!--\s*wb:distilled=\[\[[^\]\r\n]+\]\]\s*-->[ \t]*(?=\n|$)|[ \t]*<!--\s*wb:distilled=\[\[[^\]\r\n]+\]\]\s*-->/g;

export function stripRecordMeta(text:string):string {
 QUOTE_META_COMMENT_PATTERN.lastIndex=0;
 return text.replace(RECORD_STAR_PATTERN,'').replace(RECORD_DISTILL_LINE,'').replace(QUOTE_META_COMMENT_PATTERN,'').replace(/\n{3,}/g,'\n\n').trim();
}
export function parseRecordMeta(text:string):{starred:boolean;distilled:string[];quoteMeta?:QuoteAnchorMeta;body:string}{
 const starred=/<!--\s*wb:star\s*-->/.test(text);
 const distilled:string[]=[];
 for(const match of text.matchAll(RECORD_DISTILL_PATTERN)){
  const link=match[1].trim();
  if(link&&!distilled.includes(link))distilled.push(link);
 }
 const quoteMeta=parseQuoteMetaComment(text);
 return {starred,distilled,...(quoteMeta?{quoteMeta}:{}),body:stripRecordMeta(text)};
}
function composeRecordMeta(body:string,starred:boolean,distilled:readonly string[],quoteMeta?:QuoteAnchorMeta):string {
 const markers:string[]=[];
 if(starred)markers.push(RECORD_STAR_MARK);
 for(const target of distilled)markers.push('<!-- wb:distilled=[['+target+']] -->');
 const quoteComment=formatQuoteMetaComment(quoteMeta);
 if(quoteComment)markers.push(quoteComment);
 return markers.length?body+'\n'+markers.join(' '):body;
}

export function recordExcerpt(text:string){
 const clean=stripRecordMeta(text);
 const first=clean.split('\n').map(line=>line.trim()).find(Boolean)||'';
 const collapsed=first.replace(/<!--.*?-->/g,'').replace(/<!--|-->/g,'').replace(/!\[\[[^\]]+\]\]/g,'[图片]').replace(/!\[[^\]]*\]\([^)]+\)/g,'[图片]').replace(/\s+/g,' ').trim();
 return collapsed.length>60?collapsed.slice(0,60)+'…':collapsed;
}
export function formatRecordCitation(row:RecordEntry,file:string):string {
 const anchor=row.ambiguous?'':'#'+row.heading;
 return '[['+file+anchor+'|'+row.date+' '+row.time.slice(0,5)+']]';
}
export function parseRecordHeading(title:string):{time:string}|undefined {
 const match=title.match(/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/);
 if(!match)return undefined;
 const hour=+match[1];if(hour>23)return undefined;
 return {time:String(hour).padStart(2,'0')+':'+match[2]+(match[3]?':'+match[3]:'')};
}
const blockVersion=(lines:string[],first:number,last:number)=>lines.slice(first,last+1).join('\n');
export function scanRecords(text:string,path:string,date:string,sectionHeading='记录'):RecordEntry[] {
 const lines=splitRawLines(text).map(raw=>raw.replace(/\r?\n$/,''));const records:RecordEntry[]=[];let level=0;let frontmatter=false;
 let open:{first:number;last:number;time:string;heading:string;body:string[]}|undefined;
 let fence:{mark:string;length:number}|undefined;let comment=false;
 const flush=()=>{if(!open)return;
  const body=open.body.map(line=>line.replace(/[ \t]+$/,''));
  let end=body.length;while(end&&!body[end-1].trim())end--;
  let begin=0;while(begin<end&&!body[begin].trim())begin++;
  if(begin<end){
   const last=open.last-(body.length-end);
   const rawBody=body.slice(begin,end).join('\n');
   const meta=parseRecordMeta(rawBody);
   if(meta.body){
    records.push({path,date,time:open.time,heading:open.heading,text:meta.body,line:open.first,lastLine:last,version:blockVersion(lines,open.first,last),...(meta.starred?{starred:true as const}:{}),...(meta.distilled.length?{distilled:meta.distilled}:{}),...(meta.quoteMeta?{quoteMeta:meta.quoteMeta}:{})});
   }
  }
  open=undefined;};
 for(let index=0;index<lines.length;index++){
  const body=lines[index];
  if(index===0&&/^\uFEFF?---\s*$/.test(body)){frontmatter=true;continue;}
  if(frontmatter){if(/^(---|\.\.\.)\s*$/.test(body))frontmatter=false;continue;}
  if(fence){if(open){open.body.push(body);open.last=index;}if(fenceClose(body,fence))fence=undefined;continue;}
  if(comment){if(body.includes('-->'))comment=false;continue;}
  const indent=indentOf(body);
  if(indent===0&&body.trimStart().startsWith('<!--')){
   if(open&&(/^<!--\s*wb:(?:star|distilled=\[\[[^\]\r\n]+\]\]|quote\s+[^\r\n]*?)\s*-->(?:\s*<!--\s*wb:(?:star|distilled=\[\[[^\]\r\n]+\]\]|quote\s+[^\r\n]*?)\s*-->)*\s*$/.test(body.trim()))){
    open.body.push(body);open.last=index;continue;
   }
   flush();comment=!body.includes('-->');continue;
  }
  if(!body.trim()){if(open){open.body.push('');open.last=index;}continue;}
  const heading=indent===0?body.match(/^ {0,3}(#{1,6})\s+(.+?)\s*$/):null;
  if(heading){
   const title=heading[2].replace(/\s+#+\s*$/,'').trim();
   if(title===sectionHeading){flush();level=heading[1].length;continue;}
   if(!level)continue;
   if(heading[1].length<=level){flush();level=0;continue;}
   if(heading[1].length===level+1){flush();const parsed=parseRecordHeading(title);if(parsed)open={first:index,last:index,time:parsed.time,heading:title,body:[]};continue;}
  }
 else{
  const opened=fenceOpen(body);
  if(opened){if(open){open.body.push(body);open.last=index;}fence=opened;continue;}
  if(!level)continue;
 }
  if(open){open.body.push(body);open.last=index;const opened=fenceOpen(body);if(opened)fence=opened;}
 }
 flush();
 if(records.length){
  const headings=new Map<string,number>();
  for(const line of markdownLines(text))if(line.heading&&parseRecordHeading(line.heading.text)){
   const title=line.heading.text;
   headings.set(title,(headings.get(title)??0)+1);
  }
  for(const record of records)if((headings.get(record.heading)??0)>1)record.ambiguous=true;
 }
 return records;
}
function indentOf(raw:string){return raw.match(/^\s*/)?.[0].replace(/\t/g,'    ').length||0;}
function compareRecords(a:RecordEntry,b:RecordEntry):number {
 if(a.date!==b.date)return a.date<b.date?1:-1;
 if(a.time!==b.time)return a.time<b.time?1:-1;
 return b.line-a.line;
}
export function locateRecord(text:string,original:RecordEntry,sectionHeading='记录'):RecordEntry {
 const matches=scanRecords(text,original.path,original.date,sectionHeading).filter(record=>record.version===original.version);
 if(matches.length!==1)throw new SourceError('stale');
 return matches[0];
}
function blockRange(text:string,entry:RecordEntry){
 const lines=markdownLines(text);const first=lines[entry.line];const last=lines[entry.lastLine];
 if(!first||!last)throw new SourceError('conflict');
 return {start:first.start,end:last.end};
}
export function parseAnnotationLink(text:string):{file:string;anchor:string}|undefined {
 const first=text.split('\n',1)[0]?.trim()??'';
 if(!first.startsWith('[[')||!first.endsWith(']]'))return undefined;
 const body=first.slice(2,-2);
 const pipe=body.indexOf('|');
 const target=pipe<0?body:body.slice(0,pipe);
 const hash=target.indexOf('#');
 if(hash<=0||hash===target.length-1)return undefined;
 const file=target.slice(0,hash).trim();const anchor=target.slice(hash+1).trim();
 if(!file||/[[\]]/.test(target)||!parseRecordHeading(anchor))return undefined;
 return {file,anchor};
}
export function annotationSources(link:{file:string;anchor:string}|undefined,items:readonly RecordEntry[]):RecordEntry[]{
 if(!link)return [];
 const name=link.file.replace(/\.md$/i,'');
 return items.filter(row=>{
  const base=row.path.replace(/\.md$/i,'');
  return (base===name||base.slice(base.lastIndexOf('/')+1)===name)&&row.heading===link.anchor;
 });
}
function assertRoundTrip(composed:string,expected:{time:string;heading:string;text:string},source:{path:string;date:string},message:string,sectionHeading='记录'):void {
 const round=scanRecords('## '+sectionHeading+'\n'+composed+'\n',source.path,source.date,sectionHeading);
 if(round.length!==1||round[0].time!==expected.time||round[0].heading!==expected.heading||round[0].text!==stripRecordMeta(expected.text))throw new RecordError(message);
}
export class RecordService {
 private readonly index:IndexedSource<{path:string;date:string;items:RecordEntry[]}>;
 private cachedSnap?:{indexVersion:number;policyVersion:number;configKey:string;snapshot:RecordSnapshot};
 constructor(readonly data:HomeDataService,readonly capture:CaptureService,readonly environment:RecordEnvironment){
  this.index=new IndexedSource<{path:string;date:string;items:RecordEntry[]}>(data,()=>dailyConfig(data,capture),{
   isDaily:(relative,format)=>environment.isDaily(relative,format),
   admit:(relative,format)=>!!environment.date(relative,format),
   parse:(text,path,relative,format)=>{const date=environment.date(relative,format);return date?{path,date,items:scanRecords(text,path,date,this.sectionHeading())}:null;}
  });
 }
 sectionHeading(){return this.capture.sections().records;}
 private run<T>(action:()=>Promise<T>):Promise<T>{return this.index.run(action);}
 private inDaily(path:string){return this.index.inDaily(path);}
 isDaily(path:string):boolean{return this.index.isDaily(path);}
 markDirty(path:string){this.index.markDirty(path);}
 dropPath(path:string){this.index.dropPath(path);}
 resetIndex(){this.cachedSnap=undefined;this.index.resetIndex();}
 private snapshotCacheKey():string{
  const config=dailyConfig(this.data,this.capture);
  return JSON.stringify([config.root,config.format,this.sectionHeading()]);
 }
 async snapshot(force=false):Promise<RecordSnapshot>{
  return this.index.run(async reader=>{
   let cacheKey:string|undefined;
   if(!force&&this.index.isWarm){
    try{cacheKey=this.snapshotCacheKey();}catch{cacheKey=undefined;}
    if(cacheKey&&this.cachedSnap&&this.cachedSnap.configKey===cacheKey&&this.cachedSnap.indexVersion===this.index.version&&this.cachedSnap.policyVersion===this.data.policyVersion){
     const hit=this.cachedSnap.snapshot;
     return {items:[...hit.items],failures:hit.failures,dates:[...(hit.dates??[])]};
    }
   }
   const {files,failures}=await reader.collect(force);
   const result:RecordSnapshot={items:[],failures,dates:[]};
   const dates=new Set<string>();
   let prev:RecordEntry|undefined;
   let needsSort=false;
   for(let i=files.length-1;i>=0;i--){
    const entry=files[i];
    if(!entry.ok||!this.data.allowed(entry.items.path))continue;
    dates.add(entry.items.date);
    const filePath=entry.items.path;
    const rows=entry.items.items;
    for(let j=rows.length-1;j>=0;j--){
     const record=rows[j];
     if(record.path!==filePath&&!this.data.allowed(record.path))continue;
     if(prev&&compareRecords(prev,record)>0)needsSort=true;
     prev=record;
     result.items.push(record);
    }
   }
   if(needsSort)result.items.sort(compareRecords);
   result.dates=[...dates].sort();
   if(!result.failures&&this.index.isWarm){
    try{cacheKey=cacheKey??this.snapshotCacheKey();}catch{cacheKey=undefined;}
    if(cacheKey)this.cachedSnap={indexVersion:this.index.version,policyVersion:this.data.policyVersion,configKey:cacheKey,snapshot:{items:[...result.items],failures:result.failures,dates:[...result.dates]}};
   }else this.cachedSnap=undefined;
   return result;
  });
 }
 async citation(original:RecordEntry):Promise<{link:string;exact:boolean}>{
  if(!this.inDaily(original.path))throw new SourceError('forbidden');
  this.data.invalidate(original.path);
  const records=scanRecords(await this.data.read(original.path),original.path,original.date,this.sectionHeading());
  const current=records.find(record=>record.version===original.version);
  if(!current)throw new SourceError('stale');
  const name=await this.data.shortestLinkPath(current.path);
  if(!this.inDaily(current.path))throw new SourceError('forbidden');
  const exact=!current.ambiguous;
  return {link:formatRecordCitation(current,name),exact};
 }
 private validate(text:string,allowEmpty=false){
  try{return validateRecordBody(text,allowEmpty);}
  catch(error){throw error instanceof RecordTimeError?new RecordError(error.message):error;}
 }
 async create(text:string,date?:string):Promise<{row:RecordEntry;target:Target;undo:()=>Promise<void>}>{
  const value=this.validate(text);
  const expectedText=stripRecordMeta(value);
  return this.run(async()=>{
   const heading=this.sectionHeading();
   const parts=date!==undefined?calendarPartsFor(date,this.capture.environment.now()):localCalendar(this.capture.environment.now());
   if(!parts)throw new RecordError('请输入有效的日期（YYYY-MM-DD）');
   const targetDate=calendarDate(parts);
   const target=await this.capture.previewAt('daily',date);
   let createdHeading='';
   const written=await this.capture.writeDailyAt(date,write=>{
    const time=resolveRecordTime(write,parts);
    createdHeading=time;
    const composed=composeRecord(value,time);
    assertRoundTrip(composed,{time,heading:time,text:value},{path:target.path,date:targetDate},'记录内容无法写成完整的记录块，请检查未闭合的标记后再保存',heading);
    return appendSection(write,heading,composed,2);
   },target);
   this.index.invalidate(target.path);
   const afterText=await this.data.read(target.path);
   const matches=scanRecords(afterText,target.path,targetDate,heading).filter(item=>item.heading===createdHeading&&item.text===expectedText);
   const row=matches.at(-1);
   if(!row){await written.undo().catch(()=>undefined);this.index.invalidate(target.path);throw new SourceError('conflict');}
   const undo=()=>this.run(async()=>{await written.undo();this.index.invalidate(target.path);});
   return {row,target,undo};
  });
 }
 async annotate(original:RecordEntry,text:string):Promise<{target:Target;text:string;undo:()=>Promise<void>}>{
  const value=this.validate(text,true);
  if(!this.inDaily(original.path))throw new SourceError('forbidden');
  const heading=this.sectionHeading();
  return this.run(async()=>{
   this.data.invalidate(original.path);
   const sourceText=await this.data.read(original.path);
   const source=scanRecords(sourceText,original.path,original.date,heading).find(row=>row.version===original.version);
   if(!source)throw new SourceError('stale');
   if(markdownLines(sourceText).filter(line=>line.heading?.text===source.heading).length>1)throw new RecordError('原日记里有多条「'+source.heading+'」标题的记录，无法确定批注目标；请先把这条记录的时间补到秒级');
   const parts=localCalendar(this.capture.environment.now());
   const target=await this.capture.preview('daily');
   const name=await this.data.shortestLinkPath(source.path);
   if(!this.inDaily(source.path))throw new SourceError('forbidden');
   const content='[['+name+'#'+source.heading+'|批注]]'+(value?'\n'+value:'');
   const written=await this.capture.writeDaily(write=>{
    const time=resolveRecordTime(write,parts);
    const composed=composeRecord(content,time);
    assertRoundTrip(composed,{time,heading:time,text:content},{path:target.path,date:calendarDate(parts)},'批注内容无法写成完整的记录块，请检查未闭合的标记后再保存',heading);
    return appendSection(write,heading,composed,2);
   },target);
   this.index.invalidate(target.path);
   const undo=()=>this.run(async()=>{await written.undo();this.index.invalidate(target.path);});
   return {target,text:content,undo};
  });
 }
 async annotateNote(input:{notePath:string;heading?:string;quote:string;comment:string;kind?:AnnotationKind;quoteMeta?:QuoteAnchorMeta}):Promise<{row:RecordEntry;target:Target;text:string;undo:()=>Promise<void>}>{
  if(!this.data.allowed(input.notePath)||this.inDaily(input.notePath))throw new SourceError('forbidden');
  const comment=this.validate(input.comment,true);
  const {quote:cleanQuote}=sanitizeQuoteForRecord(input.quote);
  if(!cleanQuote)throw new RecordError('引文内容不能为空');
  return this.run(async()=>{
   const heading=this.sectionHeading();
   const parts=localCalendar(this.capture.environment.now());
   const date=calendarDate(parts);
   const target=await this.capture.preview('daily');
   const link=await this.data.shortestLinkPath(input.notePath);
   const body=formatNoteAnnotationBody({link,heading:input.heading,quote:cleanQuote,comment});
   if(body.length>10000)throw new RecordError('批注内容过长，请精简引文或批注');
   const quoteMeta=withQuoteKind(input.quoteMeta,input.kind);
   const full=composeRecordMeta(body,false,[],quoteMeta);
   const expectedBody=stripRecordMeta(body);
   let createdHeading='';
   const written=await this.capture.writeDaily(write=>{
    const time=resolveRecordTime(write,parts);
    createdHeading=time;
    const composed=composeRecord(full,time);
    assertRoundTrip(composed,{time,heading:time,text:full},{path:target.path,date},'批注内容无法写成完整的记录块，请检查未闭合的标记后再保存',heading);
    return appendSection(write,heading,composed,2);
   },target);
   this.index.invalidate(target.path);
   const afterText=await this.data.read(target.path);
   const matches=scanRecords(afterText,target.path,date,heading).filter(item=>item.heading===createdHeading&&item.text===expectedBody);
   const row=matches.at(-1);
   if(!row){await written.undo().catch(()=>undefined);this.index.invalidate(target.path);throw new SourceError('conflict');}
   const undo=()=>this.run(async()=>{await written.undo();this.index.invalidate(target.path);});
   return {row,target,text:body,undo};
  });
 }
 async adjustAnnotation(annotation:NoteAnnotation,source:string,from:number,to:number,remember?:(undo:()=>Promise<void>)=>void){
  return this.run(async()=>{
   const {notePath,row}=annotation;
   if(!this.data.allowed(notePath)||this.inDaily(notePath))throw new SourceError('forbidden');
   this.data.invalidateContent(notePath);
   if(await this.data.read(notePath)!==source)throw new RecordError('原文已变化，请重新打开后调整范围。');
   const next=adjustedQuote(prepareNoteSource(source),annotation,from,to);
   if(!next)throw new RecordError('无法唯一定位选区，请多选几个字后重试。');
   const link=annotation.rawLink.split('#')[0];
   const text=formatNoteAnnotationBody({...next,link,comment:annotation.comment});
   const quoteMeta=withQuoteKind(next.quoteMeta,annotation.kind??row.quoteMeta?.kind);
   return this.writeEdit(row,text,quoteMeta,remember);
  });
 }
 async edit(original:RecordEntry,input:{text:string;quoteMeta?:QuoteAnchorMeta|null},remember?:(undo:()=>Promise<void>)=>void):Promise<RecordEntry>{
  const quoteMeta=input.quoteMeta===undefined?original.quoteMeta:(input.quoteMeta??undefined);
  return this.run(()=>this.writeEdit(original,input.text,quoteMeta,remember));
 }
 private async writeEdit(original:RecordEntry,text:string,quoteMeta:QuoteAnchorMeta|undefined,remember?:(undo:()=>Promise<void>)=>void):Promise<RecordEntry>{
  const value=this.validate(text);if(!this.inDaily(original.path))throw new SourceError('forbidden');
  const heading=this.sectionHeading();
  const full=composeRecordMeta(value,!!original.starred,original.distilled??[],quoteMeta);
  const composed=composeRecord(full,original.heading);
  assertRoundTrip(composed,{time:original.time,heading:original.heading,text:full},original,'记录内容无法解析为完整的记录块，请检查是否包含会切断记录的标题或未闭合标记',heading);
  let saved:RecordEntry|undefined;let before='',after='';
  await this.data.process(original.path,text=>{
   const current=locateRecord(text,original,heading);
   const lines=markdownLines(text);const first=lines[current.line];const last=lines[current.lastLine];
   if(!first||!last)throw new SourceError('conflict');
   const nl=text.includes('\r\n')?'\r\n':'\n';
   const updatedBody=composeRecordMeta(value,!!current.starred,current.distilled??[],quoteMeta);
   const updated=text.slice(0,first.start+first.text.length)+nl+updatedBody.replace(/\n/g,nl)+nl+text.slice(last.end);
   saved=scanRecords(updated,original.path,original.date,heading).find(row=>row.line===current.line);
   if(!saved)throw new SourceError('conflict');
   before=text;after=updated;
   return updated;
  });
  this.index.invalidate(original.path);
  remember?.(this.undoWrite(original.path,before,after));
  return saved!;
 }
 async setStarred(original:RecordEntry,starred:boolean):Promise<{row:RecordEntry;undo:()=>Promise<void>}>{return this.run(async()=>{
  if(!this.inDaily(original.path))throw new SourceError('forbidden');
  const heading=this.sectionHeading();
  let saved:RecordEntry|undefined;let before='',after='';
  await this.data.process(original.path,text=>{
   const current=locateRecord(text,original,heading);
   const lines=markdownLines(text);const first=lines[current.line];const last=lines[current.lastLine];
   if(!first||!last)throw new SourceError('conflict');
   const nl=text.includes('\r\n')?'\r\n':'\n';
   const updatedBody=composeRecordMeta(current.text,starred,current.distilled??[],current.quoteMeta);
   const updated=text.slice(0,first.start+first.text.length)+nl+updatedBody.replace(/\n/g,nl)+nl+text.slice(last.end);
   saved=scanRecords(updated,original.path,original.date,heading).find(row=>row.line===current.line);
   if(!saved)throw new SourceError('conflict');
   before=text;after=updated;
   return updated;
  });
  this.index.invalidate(original.path);
  return {row:saved!,undo:this.undoWrite(original.path,before,after)};
 });}
 async markDistilled(original:RecordEntry,linkTarget:string):Promise<{row:RecordEntry;undo:()=>Promise<void>}>{return this.run(async()=>{
  if(!this.inDaily(original.path))throw new SourceError('forbidden');
  const clean=linkTarget.trim().replace(/[[\]\r\n]/g,'');
  if(!clean)throw new RecordError('无效的目标笔记链接');
  const heading=this.sectionHeading();
  let saved:RecordEntry|undefined;let before='',after='';
  await this.data.process(original.path,text=>{
   const current=locateRecord(text,original,heading);
   const lines=markdownLines(text);const first=lines[current.line];const last=lines[current.lastLine];
   if(!first||!last)throw new SourceError('conflict');
   const nl=text.includes('\r\n')?'\r\n':'\n';
   const nextDistilled=current.distilled?.includes(clean)?current.distilled:[...(current.distilled??[]),clean];
   const updatedBody=composeRecordMeta(current.text,!!current.starred,nextDistilled,current.quoteMeta);
   const updated=text.slice(0,first.start+first.text.length)+nl+updatedBody.replace(/\n/g,nl)+nl+text.slice(last.end);
   saved=scanRecords(updated,original.path,original.date,heading).find(row=>row.line===current.line);
   if(!saved)throw new SourceError('conflict');
   before=text;after=updated;
   return updated;
  });
  this.index.invalidate(original.path);
  return {row:saved!,undo:this.undoWrite(original.path,before,after)};
 });}
 async setAnnotationKind(original:RecordEntry,kind:AnnotationKind|undefined):Promise<{row:RecordEntry;undo:()=>Promise<void>}>{return this.run(async()=>{
  if(!this.inDaily(original.path))throw new SourceError('forbidden');
  const heading=this.sectionHeading();
  let saved:RecordEntry|undefined;let before='',after='';
  await this.data.process(original.path,text=>{
   const current=locateRecord(text,original,heading);
   const lines=markdownLines(text);const first=lines[current.line];const last=lines[current.lastLine];
   if(!first||!last)throw new SourceError('conflict');
   const nl=text.includes('\r\n')?'\r\n':'\n';
   const nextMeta=withQuoteKind(current.quoteMeta,kind);
   const updatedBody=composeRecordMeta(current.text,!!current.starred,current.distilled??[],nextMeta);
   const updated=text.slice(0,first.start+first.text.length)+nl+updatedBody.replace(/\n/g,nl)+nl+text.slice(last.end);
   saved=scanRecords(updated,original.path,original.date,heading).find(row=>row.line===current.line);
   if(!saved)throw new SourceError('conflict');
   before=text;after=updated;
   return updated;
  });
  this.index.invalidate(original.path);
  return {row:saved!,undo:this.undoWrite(original.path,before,after)};
 });}
 private undoFiles(entries:readonly {path:string;before:string;after:string}[]):()=>Promise<void>{
  let restored=false;
  return ()=>this.run(async()=>{
   if(restored)throw new RecordError('该操作已撤销');
   for(const entry of [...entries].reverse()){
    if(!this.inDaily(entry.path))throw new SourceError('conflict');
    await this.data.process(entry.path,text=>{
     if(text!==entry.after)throw new RecordError('原日记已继续编辑，无法自动撤销，请从日记历史恢复');
     return entry.before;
    });
    this.index.invalidate(entry.path);
   }
   restored=true;
  });
 }
 async batchSetStarred(rows:readonly RecordEntry[],starred:boolean):Promise<{count:number;undo:()=>Promise<void>}>{return this.run(async()=>{
  if(!rows.length)return {count:0,undo:async()=>undefined};
  const heading=this.sectionHeading();
  const byPath=new Map<string,RecordEntry[]>();
  for(const row of rows){
   if(!this.inDaily(row.path))throw new SourceError('forbidden');
   const bucket=byPath.get(row.path);if(bucket)bucket.push(row);else byPath.set(row.path,[row]);
  }
  const touched:{path:string;before:string;after:string}[]=[];
  let count=0;
  for(const [path,group] of byPath){
   let before='',after='';let changed=0;
   await this.data.process(path,text=>{
    const nl=text.includes('\r\n')?'\r\n':'\n';
    const located=group.map(item=>locateRecord(text,item,heading)).sort((a,b)=>b.line-a.line);
    const seen=new Set<number>();
    let next=text;
    for(const current of located){
     if(seen.has(current.line))continue;
     seen.add(current.line);
     if(!!current.starred===starred)continue;
     const lines=markdownLines(next);
     const first=lines[current.line];const last=lines[current.lastLine];
     if(!first||!last)throw new SourceError('conflict');
     const updatedBody=composeRecordMeta(current.text,starred,current.distilled??[],current.quoteMeta);
     next=next.slice(0,first.start+first.text.length)+nl+updatedBody.replace(/\n/g,nl)+nl+next.slice(last.end);
     changed++;
    }
    if(changed>0){before=text;after=next;}
    return changed>0?next:text;
   });
   if(changed>0){
    this.index.invalidate(path);
    touched.push({path,before,after});
    count+=changed;
   }
  }
  return {count,undo:this.undoFiles(touched)};
 });}
 async batchAddTag(rows:readonly RecordEntry[],rawTag:string):Promise<{count:number;tag:string;undo:()=>Promise<void>}>{return this.run(async()=>{
  const tag=normalizeTag(rawTag);
  if(!tag)throw new RecordError('请输入有效的标签名称（如 #灵感 或 灵感）');
  if(!rows.length)return {count:0,tag,undo:async()=>undefined};
  const heading=this.sectionHeading();
  const byPath=new Map<string,RecordEntry[]>();
  for(const row of rows){
   if(!this.inDaily(row.path))throw new SourceError('forbidden');
   const bucket=byPath.get(row.path);if(bucket)bucket.push(row);else byPath.set(row.path,[row]);
  }
  const touched:{path:string;before:string;after:string}[]=[];
  let count=0;
  for(const [path,group] of byPath){
   let before='',after='';let changed=0;
   await this.data.process(path,text=>{
    const nl=text.includes('\r\n')?'\r\n':'\n';
    const located=group.map(item=>locateRecord(text,item,heading)).sort((a,b)=>b.line-a.line);
    const seen=new Set<number>();
    let next=text;
    for(const current of located){
     if(seen.has(current.line))continue;
     seen.add(current.line);
     if(hasTag(markdownTags(current.text),tag))continue;
     const lines=markdownLines(next);
     const first=lines[current.line];const last=lines[current.lastLine];
     if(!first||!last)throw new SourceError('conflict');
     const lastBodyLine=current.text.split('\n').at(-1)?.trim()??'';
     const sep=/^(?:```|~~~|>)/.test(lastBodyLine)?'\n':' ';
     const appended=this.validate(current.text+sep+tag);
     const updatedBody=composeRecordMeta(appended,!!current.starred,current.distilled??[],current.quoteMeta);
     const composed=composeRecord(updatedBody,current.heading);
     assertRoundTrip(composed,{time:current.time,heading:current.heading,text:updatedBody},current,'添加标签后无法解析为完整记录，请检查原记录格式',heading);
     next=next.slice(0,first.start+first.text.length)+nl+updatedBody.replace(/\n/g,nl)+nl+next.slice(last.end);
     changed++;
    }
    if(changed>0){before=text;after=next;}
    return changed>0?next:text;
   });
   if(changed>0){
    this.index.invalidate(path);
    touched.push({path,before,after});
    count+=changed;
   }
  }
  return {count,tag,undo:this.undoFiles(touched)};
 });}
 async mergeRecords(rows:readonly RecordEntry[]):Promise<{row:RecordEntry;undo:()=>Promise<void>}>{return this.run(async()=>{
  if(rows.length<2)throw new RecordError('请至少选择两条记录进行合并');
  if(rows.length>20)throw new RecordError('单次最多合并 20 条记录');
  const heading=this.sectionHeading();
  const unique:RecordEntry[]=[];
  const seenKeys=new Set<string>();
  for(const row of rows){
   if(!this.inDaily(row.path))throw new SourceError('forbidden');
   const key=row.path+'#'+row.line;
   if(seenKeys.has(key))continue;
   seenKeys.add(key);
   if(row.ambiguous)throw new RecordError('所选记录包含重复时间标题，请先修复后再合并');
   if(row.quoteMeta)throw new RecordError('文章批注包含原文定位锚点，不能直接合并');
   unique.push(row);
  }
  if(unique.length<2)throw new RecordError('请至少选择两条不同的记录');
  unique.sort((a,b)=>{
   if(a.date!==b.date)return a.date<b.date?-1:1;
   if(a.time!==b.time)return a.time<b.time?-1:1;
   return a.line-b.line;
  });
  const byPath=new Map<string,RecordEntry[]>();
  for(const row of unique){
   const bucket=byPath.get(row.path);if(bucket)bucket.push(row);else byPath.set(row.path,[row]);
  }
  const freshByKey=new Map<string,RecordEntry>();
  for(const [path,group] of byPath){
   const text=await this.data.read(path);
   for(const item of group){
    const current=locateRecord(text,item,heading);
    if(current.quoteMeta)throw new RecordError('文章批注包含原文定位锚点，不能直接合并');
    freshByKey.set(item.path+'#'+item.line,current);
   }
  }
  const freshList=unique.map(item=>freshByKey.get(item.path+'#'+item.line)!);
  const host=freshList[0];
  const absorbed=freshList.slice(1);
  const mergedBody=this.validate(freshList.map(item=>item.text.trim()).filter(Boolean).join('\n\n'));
  const mergedStarred=freshList.some(item=>!!item.starred);
  const mergedDistilled=[...new Set(freshList.flatMap(item=>item.distilled??[]))];
  const hostFull=composeRecordMeta(mergedBody,mergedStarred,mergedDistilled,undefined);
  const hostComposed=composeRecord(hostFull,host.heading);
  assertRoundTrip(hostComposed,{time:host.time,heading:host.heading,text:hostFull},host,'合并后的记录无法解析为完整记录块，请检查原记录格式',heading);
  const touched:{path:string;before:string;after:string}[]=[];
  let mergedRow:RecordEntry|undefined;
  const hostPath=host.path;
  const otherPaths=[...byPath.keys()].filter(path=>path!==hostPath);
  for(const path of [hostPath,...otherPaths]){
   let before='',after='';
   await this.data.process(path,text=>{
    const nl=text.includes('\r\n')?'\r\n':'\n';
    const currentHost=path===hostPath?locateRecord(text,host,heading):undefined;
    const currentRemovals=absorbed.filter(item=>item.path===path).map(item=>locateRecord(text,item,heading));
    const ops:{line:number;kind:'replace'|'remove';entry:RecordEntry}[]=[
     ...(currentHost?[{line:currentHost.line,kind:'replace' as const,entry:currentHost}]:[]),
     ...currentRemovals.map(entry=>({line:entry.line,kind:'remove' as const,entry})),
    ].sort((a,b)=>b.line-a.line);
    let next=text;
    for(const op of ops){
     if(op.kind==='remove'){
      const range=blockRange(next,op.entry);
      let end=range.end;
      const blank=next.slice(end).match(/^(?:\r?\n)/);
      if(blank)end+=blank[0].length;
      next=next.slice(0,range.start)+next.slice(end);
     }else{
      const lines=markdownLines(next);
      const first=lines[op.entry.line];const last=lines[op.entry.lastLine];
      if(!first||!last)throw new SourceError('conflict');
      next=next.slice(0,first.start+first.text.length)+nl+hostFull.replace(/\n/g,nl)+nl+next.slice(last.end);
     }
    }
    if(path===hostPath){
     mergedRow=scanRecords(next,host.path,host.date,heading).find(item=>item.heading===host.heading&&item.text===mergedBody);
     if(!mergedRow)throw new SourceError('conflict');
    }
    before=text;after=next;
    return next;
   });
   this.index.invalidate(path);
   touched.push({path,before,after});
  }
  return {row:mergedRow!,undo:this.undoFiles(touched)};
 });}
 async remove(original:RecordEntry):Promise<{undo:()=>Promise<void>}>{return this.run(async()=>{
  if(!this.inDaily(original.path))throw new SourceError('forbidden');
  const heading=this.sectionHeading();
  let before='';let after='';
  await this.data.process(original.path,text=>{
   const current=locateRecord(text,original,heading);const range=blockRange(text,current);let end=range.end;
   const blank=text.slice(end).match(/^(?:\r?\n)/);if(blank)end+=blank[0].length;
   before=text;after=text.slice(0,range.start)+text.slice(end);return after;
  });
  this.index.invalidate(original.path);
  return {undo:this.undoWrite(original.path,before,after)};
 });}
 private undoWrite(path:string,before:string,after:string){
  let restored=false;
  return ()=>this.run(async()=>{
   if(restored)throw new RecordError('该操作已撤销');
   if(!this.inDaily(path))throw new SourceError('conflict');
   await this.data.process(path,text=>{if(text!==after)throw new RecordError('原日记已继续编辑，无法自动撤销，请从日记历史恢复');return before;});
   this.index.invalidate(path);
   restored=true;
  });
 }
 async reload(original:RecordEntry):Promise<{count:number;row:RecordEntry|null}>{
  if(!this.inDaily(original.path))throw new SourceError('forbidden');
  this.data.invalidate(original.path);
  const matches=scanRecords(await this.data.read(original.path),original.path,original.date,this.sectionHeading()).filter(record=>record.version===original.version);
  return {count:matches.length,row:matches.length===1?matches[0]:null};
 }
}

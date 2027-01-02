import { calendarDate, localCalendar, type CaptureService } from './capture-service';
import type { HomeDataService } from './data-service';
import { appendSection, markdownLines } from './markdown';
import { buildNoteAnnotationDigest, type AnnotationDigestOrder, type AnnotationKind, type NoteAnnotation, type NoteAnnotationDigest } from './note-annotations';
import { parseAnnotationLink, RecordError, type RecordEntry, type RecordService } from './record-service';
import { recordMentionPaths } from './record-topics';
import { evaluateNoteFrontmatter } from './review-frontmatter';
import { normalizePath, SourceError } from './source';

export interface DistillSuggestion { path:string; name:string; count:number }
export interface DistillAppendOptions { targetPath:string; heading?:string; includeSourceLink?:boolean; markOriginal?:boolean; markdown?:string }
export interface DistillCreateOptions { folder?:string; title:string; includeSourceLink?:boolean; markOriginal?:boolean; markdown?:string }
export interface DistillResult { path:string; undo:()=>Promise<void> }

function normalizeNotePath(raw:string):string|null {
 const normalized=normalizePath(raw);
 return normalized&&!/\.md$/i.test(normalized)?normalized+'.md':normalized;
}

function cleanTitle(input:string):string {
 const value=input.trim().replace(/[\\/:*?"<>|#^\r\n[\]]+/g,' ').replace(/\s+/g,' ').trim();
 return value.slice(0,120);
}

function demoteRecordHeadings(text:string):string {
 return text.replace(/^ {0,3}(#{1,2})(\s+)/gm,'###$2');
}

export class DistillService {
 constructor(readonly data:HomeDataService,readonly records:RecordService,readonly capture:CaptureService){}

 async suggestNotes(rows:readonly RecordEntry[]):Promise<DistillSuggestion[]> {
  await this.data.ensureLinkCandidates();
  const counts=new Map<string,number>();
  for(const row of rows){
   for(const path of recordMentionPaths(row,this.data)){
    counts.set(path,(counts.get(path)??0)+1);
   }
  }
  return [...counts.entries()]
   .sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh-CN'))
   .map(([path,count])=>({path,name:path.replace(/\.md$/i,'').split('/').pop()||path,count}));
 }

 async listFolders():Promise<string[]> {
  const [entries,vaultFolders]=await Promise.all([this.data.list(),this.data.folders()]);
  const folders=new Set<string>(['']);
  for(const folder of vaultFolders){
   if(folder&&this.data.allowed(folder))folders.add(folder);
  }
  for(const entry of entries){
   if(!this.data.allowed(entry.path))continue;
   const parts=entry.path.split('/');
   parts.pop();
   let cur='';
   for(const part of parts){
    cur=cur?cur+'/'+part:part;
    if(this.data.allowed(cur))folders.add(cur);
   }
  }
  return [...folders].sort((a,b)=>a.localeCompare(b,'zh-CN'));
 }

 async listHeadings(path:string):Promise<string[]> {
  const normalized=normalizeNotePath(path);
  if(!normalized||!this.data.allowed(normalized))throw new SourceError('forbidden');
  const text=await this.data.read(normalized);
  const seen=new Set<string>();
  const headings:string[]=[];
  for(const row of markdownLines(text)){
   if(row.heading&&row.heading.level>=1&&row.heading.level<=3&&!seen.has(row.heading.text)){
    seen.add(row.heading.text);
    headings.push(row.heading.text);
   }
  }
  return headings;
 }

 private async formatBlocks(rows:readonly RecordEntry[],includeSourceLink:boolean):Promise<string> {
  const blocks:string[]=[];
  for(const row of rows){
   let block=demoteRecordHeadings(row.text.trim());
   if(includeSourceLink){
    try{
     const citation=await this.records.citation(row);
     block+='\n\n> 来源：'+citation.link;
    }catch{
     const name=row.path.replace(/\.md$/i,'').split('/').pop()||row.date;
     block+='\n\n> 来源：[['+name+'|'+row.date+' '+row.time.slice(0,5)+']]';
    }
   }
   blocks.push(block);
  }
  return blocks.join('\n\n---\n\n');
 }

 async formatThreadMarkdown(rows:readonly RecordEntry[],includeSourceLink:boolean):Promise<string> {
  if(!rows.length)return '';
  const blocks:string[]=[];
  for(let i=0;i<rows.length;i++){
   const row=rows[i];
   let raw=row.text.trim();
   if(i>0&&parseAnnotationLink(raw)){
    const cut=raw.indexOf('\n');
    raw=cut>=0?raw.slice(cut+1).trim():'（仅引用）';
   }
   const heading=i===0?'':`#### 追评 · ${row.date} ${row.time.slice(0,5)}\n\n`;
   let block=heading+demoteRecordHeadings(raw);
   if(includeSourceLink){
    try{
     const citation=await this.records.citation(row);
     block+='\n\n> 来源：'+citation.link;
    }catch{
     const name=row.path.replace(/\.md$/i,'').split('/').pop()||row.date;
     block+='\n\n> 来源：[['+name+'|'+row.date+' '+row.time.slice(0,5)+']]';
    }
   }
   blocks.push(block);
  }
  return blocks.join('\n\n---\n\n');
 }

 async buildAnnotationDigest(input:{
  notePath:string;
  annotations:readonly NoteAnnotation[];
  order?:AnnotationDigestOrder;
  kinds?:readonly AnnotationKind[];
 }):Promise<{digest:NoteAnnotationDigest;noteLink:string}>{
  const notePath=normalizeNotePath(input.notePath);
  if(!notePath||!this.data.allowed(notePath))throw new SourceError('forbidden');
  const [sourceText,fm,noteLink]=await Promise.all([
   this.data.read(notePath),
   this.data.metadata(notePath).catch(()=>({})),
   this.data.shortestLinkPath(notePath),
  ]);
  const today=calendarDate(localCalendar(this.capture.environment.now()));
  const info=evaluateNoteFrontmatter(fm,this.data.settings.reviewFrontmatter,today);
  const citations=new Map<string,string>();
  for(const ann of input.annotations){
   const row=ann.row;
   const key=row.path+'#'+row.line;
   try{
    const citation=await this.records.citation(row);
    citations.set(key,citation.link);
   }catch{
    const name=row.path.replace(/\.md$/i,'').split('/').pop()||row.date;
    citations.set(key,'[['+name+'|'+row.date+' '+row.time.slice(0,5)+']]');
   }
  }
  const digest=buildNoteAnnotationDigest({
   notePath,
   sourceText,
   ...(info.sourceUrl?{sourceUrl:info.sourceUrl}:{}),
   annotations:input.annotations,
   order:input.order,
   kinds:input.kinds,
   citations,
  });
  return {digest,noteLink:noteLink||notePath.replace(/\.md$/i,'')};
 }

 async appendToNote(rows:readonly RecordEntry[],options:DistillAppendOptions):Promise<DistillResult> {
  if(!rows.length)throw new RecordError('请至少选择一条记录');
  const targetPath=normalizeNotePath(options.targetPath);
  if(!targetPath||!this.data.allowed(targetPath))throw new SourceError('forbidden');
  const stat=await this.data.stat(targetPath);
  if(!stat||stat.folder)throw new RecordError('目标笔记不存在');
  let block:string;
  if(options.markdown!==undefined){
   block=options.markdown.trim();
   if(!block)throw new RecordError('沉淀内容不能为空');
  }else{
   block=await this.formatBlocks(rows,options.includeSourceLink!==false);
  }
  const heading=options.heading?.trim()||'';
  let before='',after='';
  await this.data.process(targetPath,text=>{
   before=text;
   const nl=text.includes('\r\n')?'\r\n':'\n';
   const body=block.replace(/\n/g,nl);
   if(heading){
    after=appendSection(text,heading,body);
   }else{
    const sep=text.trim()?(text.endsWith('\n')?nl:nl+nl):'';
    after=text+sep+body+nl;
   }
   return after;
  });
  this.data.invalidate(targetPath);
  const recordUndos:(()=>Promise<void>)[]=[];
  if(options.markOriginal!==false){
   const link=await this.data.shortestLinkPath(targetPath);
   for(const row of rows){
    try{
     const marked=await this.records.markDistilled(row,link);
     recordUndos.push(marked.undo);
    }catch{void 0;}
   }
  }
  let undone=false;
  const sameFile=rows.some(row=>row.path===targetPath);
  const revertTarget=async()=>{
   await this.data.process(targetPath,text=>{
    if(text!==after)throw new RecordError('目标笔记已被继续编辑，无法自动撤销');
    return before;
   });
   this.data.invalidate(targetPath);
  };
  const revertRecords=async()=>{
   for(const revert of [...recordUndos].reverse()){
    try{await revert();}catch{void 0;}
   }
  };
  return {
   path:targetPath,
   undo:async()=>{
    if(undone)throw new RecordError('该沉淀操作已撤销');
    if(sameFile){
     await revertRecords();
     await revertTarget();
    }else{
     await revertTarget();
     await revertRecords();
    }
    undone=true;
   }
  };
 }

 async createNote(rows:readonly RecordEntry[],options:DistillCreateOptions):Promise<DistillResult> {
  if(!rows.length)throw new RecordError('请至少选择一条记录');
  const title=cleanTitle(options.title);
  if(!title)throw new RecordError('请输入有效的笔记标题');
  const folder=options.folder?.trim()?normalizePath(options.folder):'';
  if(options.folder?.trim()&&!folder)throw new SourceError('forbidden');
  const targetPath=normalizePath((folder?folder+'/':'')+title+'.md');
  if(!targetPath||!this.data.allowed(targetPath))throw new SourceError('forbidden');
  if(await this.data.stat(targetPath))throw new RecordError('目标位置已存在同名笔记，请更换标题或改用追加');
  if(folder){
   if(!this.data.allowed(folder))throw new SourceError('forbidden');
   const segments=folder.split('/');
   for(let i=1;i<=segments.length;i++){
    const cur=segments.slice(0,i).join('/');
    if(!await this.data.stat(cur))await this.data.mkdir(cur);
   }
  }
  const today=calendarDate(localCalendar(this.capture.environment.now()));
  let body:string;
  if(options.markdown!==undefined){
   body=options.markdown.trim();
   if(!body)throw new RecordError('沉淀内容不能为空');
  }else{
   body=await this.formatBlocks(rows,options.includeSourceLink!==false);
  }
  const content=`---\ncreated: ${today}\ntags:\n---\n\n${body}\n`;
  await this.data.create(targetPath,content);
  this.data.invalidate(targetPath);
  const recordUndos:(()=>Promise<void>)[]=[];
  if(options.markOriginal!==false){
   const link=await this.data.shortestLinkPath(targetPath);
   for(const row of rows){
    try{
     const marked=await this.records.markDistilled(row,link);
     recordUndos.push(marked.undo);
    }catch{void 0;}
   }
  }
  let undone=false;
  return {
   path:targetPath,
   undo:async()=>{
    if(undone)throw new RecordError('该沉淀操作已撤销');
    this.data.invalidate(targetPath);
    const current=await this.data.read(targetPath);
    if(current!==content)throw new RecordError('新建笔记已被继续编辑，无法自动删除');
    await this.data.trash(targetPath);
    for(const revert of [...recordUndos].reverse()){
     try{await revert();}catch{void 0;}
    }
    undone=true;
   }
  };
 }
}

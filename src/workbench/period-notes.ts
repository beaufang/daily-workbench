import { calendarDay } from '../calendar';
import type { HomeDataService } from '../data-service';
import { appendSection } from '../markdown';
import { normalizeSectionHeading, type HomeSettings, type PeriodNoteTarget } from '../settings';
import { normalizePath, SourceError } from '../source';
import { periodBounds, type ReviewPeriod } from './period-review';

export interface PeriodNoteConfig {
 mode:'folder'|'file';
 path:string;
 format:string;
 template?:string;
 source:'manual'|'periodic';
}

export interface ResolvedPeriodTarget {
 path:string;
 heading:string;
 source:'manual'|'periodic'|'default';
 template?:string;
 exists:boolean;
 allowed:boolean;
}

export interface PeriodNoteWriteInput {
 path:string;
 heading:string;
 content:string;
 template?:string;
 anchorDate:string;
}

export interface PeriodNoteWriteResult {
 path:string;
 created:boolean;
 undo:()=>Promise<void>;
}

export interface PeriodNoteEnvironment {
 config(period:ReviewPeriod,override:PeriodNoteTarget):PeriodNoteConfig|null;
 formatDate?(this:void,date:string,format:string):string;
}

export const DEFAULT_PERIOD_FORMATS:Record<ReviewPeriod,string>={
 week:'gggg-[W]ww',
 month:'YYYY-MM',
 year:'YYYY',
};

const pad2=(n:number)=>String(n).padStart(2,'0');

function simpleFormatPeriodDate(date:string,format:string):string {
 const safe=calendarDay(date)??date;
 const bounds=periodBounds('week',safe,safe);
 const year=safe.slice(0,4);
 const month=safe.slice(5,7);
 const day=safe.slice(8,10);
 const isoYear=String(bounds.isoYear);
 const isoWeek=pad2(bounds.isoWeek);
 return format.replace(/\[([^\]]*)\]|YYYY|gggg|GGGG|MM|DD|WW|ww|W|w/g,(match,literal:string|undefined)=>{
  if(literal!==undefined)return literal;
  if(match==='YYYY')return year;
  if(match==='gggg'||match==='GGGG')return isoYear;
  if(match==='MM')return month;
  if(match==='DD')return day;
  if(match==='WW'||match==='ww')return isoWeek;
  return String(bounds.isoWeek);
 });
}

export function formatPeriodFilename(anchorDate:string,format:string,customFormatter?:(date:string,fmt:string)=>string):string {
 const fmt=format.trim()||'YYYY-MM';
 const raw=customFormatter?customFormatter(anchorDate,fmt):simpleFormatPeriodDate(anchorDate,fmt);
 const cleaned=raw.replace(/\\/g,'/').replace(/\/{2,}/g,'/').replace(/^\/+|\/+$/g,'');
 return cleaned||simpleFormatPeriodDate(anchorDate,fmt);
}

function normalizeNotePath(raw:string):string|null {
 const normalized=normalizePath(raw);
 if(!normalized)return null;
 return /\.md$/i.test(normalized)?normalized:normalized+'.md';
}

export class PeriodNoteService {
 private queue:Promise<unknown>=Promise.resolve();
 constructor(private readonly data:HomeDataService,private readonly env:PeriodNoteEnvironment){}

 private format(date:string,fmt:string):string {
  return formatPeriodFilename(date,fmt,this.env.formatDate);
 }

 async resolveTarget(period:ReviewPeriod,anchorDate:string,settings:HomeSettings):Promise<ResolvedPeriodTarget>{
  const override=settings.periodNotes[period==='week'?'weekly':period==='month'?'monthly':'yearly'];
  const heading=normalizeSectionHeading(settings.periodNotes.heading,'周期复盘');
  const detected=this.env.config(period,override);
  let rawPath='';
  let source:'manual'|'periodic'|'default'='default';
  let template:string|undefined;
  if(detected){
   source=detected.source;
   template=detected.template;
   if(detected.mode==='file'){
    rawPath=detected.path;
   }else{
    const name=this.format(anchorDate,detected.format||DEFAULT_PERIOD_FORMATS[period]);
    rawPath=(detected.path?detected.path+'/':'')+name+'.md';
   }
  }else{
   const baseFolder=settings.distill.defaultFolder||'';
   const name=this.format(anchorDate,DEFAULT_PERIOD_FORMATS[period]);
   rawPath=(baseFolder?baseFolder+'/':'')+name+'.md';
  }
  const path=normalizeNotePath(rawPath)??rawPath;
  const allowed=!!path&&normalizeNotePath(path)===path&&this.data.allowed(path);
  let exists=false;
  if(allowed){
   const stat=await this.data.stat(path).catch(()=>null);
   exists=!!(stat&&!stat.folder);
  }
  return {path,heading,source,...(template?{template}:{}),exists,allowed};
 }

 writeReview(input:PeriodNoteWriteInput):Promise<PeriodNoteWriteResult>{
  const task=this.queue.catch(()=>undefined).then(()=>this.performWrite(input));
  this.queue=task.catch(()=>undefined);
  return task;
 }

 private async performWrite(input:PeriodNoteWriteInput):Promise<PeriodNoteWriteResult>{
  const targetPath=normalizeNotePath(input.path);
  if(!targetPath||!this.data.allowed(targetPath))throw new SourceError('forbidden');
  const heading=normalizeSectionHeading(input.heading,'周期复盘');
  const body=input.content.replace(/\r\n|\r/g,'\n').trim();
  if(!body)throw new SourceError('conflict');
  const stat=await this.data.stat(targetPath);
  if(stat&&stat.folder)throw new SourceError('conflict');
  if(stat){
   let before='',after='';
   await this.data.process(targetPath,text=>{
    before=text;
    after=appendSection(text,heading,body,2);
    return after;
   });
   this.data.invalidate(targetPath);
   let undone=false;
   return {
    path:targetPath,
    created:false,
    undo:async()=>{
     if(undone)throw new SourceError('conflict');
     await this.data.process(targetPath,text=>{
      if(text!==after)throw new SourceError('conflict');
      return before;
     });
     this.data.invalidate(targetPath);
     undone=true;
    },
   };
  }
  let baseText='';
  if(input.template){
   const templatePath=normalizeNotePath(input.template);
   if(!templatePath||!this.data.allowed(templatePath))throw new SourceError('forbidden');
   const raw=await this.data.read(templatePath);
   const title=targetPath.split('/').pop()!.replace(/\.md$/i,'');
   const safeDate=calendarDay(input.anchorDate)??input.anchorDate;
   baseText=raw
    .replace(/{{\s*date(?::([^}]+))?\s*}}/g,(_m,fmt:string|undefined)=>this.format(safeDate,fmt?.trim()||'YYYY-MM-DD'))
    .replace(/{{\s*title\s*}}/g,title);
  }
  const slash=targetPath.lastIndexOf('/');
  if(slash>0){
   const segments=targetPath.slice(0,slash).split('/');
   for(let i=1;i<=segments.length;i++){
    const dir=segments.slice(0,i).join('/');
    if(!this.data.allowed(dir))throw new SourceError('forbidden');
    if(!await this.data.stat(dir))await this.data.mkdir(dir);
   }
  }
  const after=appendSection(baseText,heading,body,2);
  await this.data.create(targetPath,after);
  this.data.invalidate(targetPath);
  let undone=false;
  return {
   path:targetPath,
   created:true,
   undo:async()=>{
    if(undone)throw new SourceError('conflict');
    this.data.invalidate(targetPath);
    const current=await this.data.read(targetPath);
    if(current!==after)throw new SourceError('conflict');
    await this.data.trash(targetPath);
    undone=true;
   },
  };
 }
}

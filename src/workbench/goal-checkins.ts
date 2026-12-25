import { calendarDay } from '../calendar';
import { calendarDate, localCalendar } from '../capture-service';
import type { HomeDataService } from '../data-service';
import { appendSection, markdownLines, type MarkdownLine } from '../markdown';
import { wikiLinks } from '../markdown-tokens';
import type { RecordEntry } from '../record-service';
import { hasControlChars, SourceError } from '../source';
import { weekStartOf } from './query';

export interface GoalMetric {name:string;unit:string}
export interface GoalValue extends GoalMetric {value:number}
export interface GoalCheckinInput {date:string;time?:string;note?:string;metric?:GoalValue}
export interface GoalCheckinPatch {note?:string;metric?:GoalValue|null}
export interface GoalCheckinEntry extends GoalCheckinInput {
 path:string;
 line:number;
 fingerprint:string;
 version:string;
 note:string;
 metricRaw?:string;
 metricInvalid?:true;
}
export type ProgressKind='progress'|'issue'|'lesson';
export function progressKind(text:string):ProgressKind{
 const prefix=text.match(/^[ \t]*(进展|问题|经验|Progress|Issue|Lesson)[ \t]*[:：]/im)?.[1].toLowerCase();
 return prefix==='问题'||prefix==='issue'?'issue':prefix==='经验'||prefix==='lesson'?'lesson':'progress';
}

export type GoalActivityFilter='all'|'checkin'|'progress';
export type GoalActivity={kind:'checkin';entry:GoalCheckinEntry}|{kind:'progress';entry:RecordEntry;signal:ProgressKind};

const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const dayMs=86400000;

export function currentCheckin(now:Date):GoalCheckinInput{
 const parts=localCalendar(now);
 return {date:calendarDate(parts),time:parts.hour+':'+parts.minute};
}

function parseLine(row:MarkdownLine,path:string,version:string):GoalCheckinEntry|undefined{
 const match=row.text.match(/^-[ \t]+(\d{4}-\d{2}-\d{2})(?:[ \t]+(.*))?$/);
 if(!match||!calendarDay(match[1]))return;
 let note=(match[2]??'').trim();
 let time=note.match(/^(\d{1,2}:\d{2})(?:\s|$)/)?.[1]?.padStart(5,'0');
 if(time){
  if(!clock.test(time))return;
  note=note.replace(/^\S+\s*/,'');
 }
 const entry:GoalCheckinEntry={path,line:row.line,fingerprint:row.text,version,date:match[1],time,note};
 const field=note.match(/^\[([^[\]:：]+?)\s*([:：]{1,2})\s*([^\]]*)\]/);
 if(field){
  const name=field[1].trim();
  const doubleColon=field[2].length===2;
  const amount=field[3].trim().match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*([^\d.,+\-\s].*)?$/);
  const numericName=/^\d+$/.test(name);
  const valid=!!(amount&&name&&!numericName&&positiveValue(Number(amount[1])));
  if(valid){
   entry.metricRaw=field[0];
   entry.note=note.slice(field[0].length).trim();
   entry.metric={name,value:Number(amount[1]),unit:amount[2]??''};
  }else if(doubleColon&&name&&!numericName){
   entry.metricRaw=field[0];
   entry.note=note.slice(field[0].length).trim();
   entry.metricInvalid=true;
  }
 }
 return entry;
}

function scan(text:string,path:string){
 const headings:MarkdownLine[]=[];
 const entries:GoalCheckinEntry[]=[];
 let inside=false;
 for(const row of markdownLines(text)){
  if(!row.active)continue;
  if(row.heading&&row.heading.level<=2){
   inside=row.heading.level===2&&/^(打卡|check-ins)$/i.test(row.heading.text);
   if(inside)headings.push(row);
  }else if(inside){
   const entry=parseLine(row,path,text);
   if(entry)entries.push(entry);
  }
 }
 return {headings,entries};
}

export function parseGoalCheckins(text:string,path:string){
 return scan(text,path).entries;
}

function shortNote(value:string){
 if(hasControlChars(value)||value.includes('\u2028')||value.includes('\u2029'))throw new SourceError('conflict');
 return value.trim();
}

function positiveValue(value:number){
 return Number.isFinite(value)&&value>0;
}

export function validMetric({name,unit}:GoalMetric){
 return [name,unit].every(part=>!!part&&part===part.trim()&&!hasControlChars(part)&&!/[[\]:：\u2028\u2029]/.test(part))&&!/^[\d.,+-]/.test(unit);
}

export function parseGoalValue(raw:string){
 const value=Number(raw);
 return /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw.trim())&&positiveValue(value)?value:undefined;
}

function metricField(metric:GoalValue){
 if(!validMetric(metric)||!positiveValue(metric.value))throw new SourceError('conflict');
 const [mantissa,exp]=String(metric.value).split('e');
 let amount=mantissa;
 if(exp){
  const digits=mantissa.replace('.','');
  const point=Number(exp)+1;
  amount=point<1?'0.'+'0'.repeat(-point)+digits:digits.padEnd(point,'0');
 }
 return '['+metric.name+':: '+amount+' '+metric.unit+']';
}

function expectedCheckinParts(inputTime:string|undefined,field:string|undefined,note:string){
 if(inputTime===undefined&&!field){
  const rawTime=note.match(/^(\d{1,2}:\d{2})(?:\s|$)/)?.[1];
  if(rawTime&&clock.test(rawTime.padStart(5,'0'))){
   return {time:rawTime.padStart(5,'0'),note:note.replace(/^\S+\s*/,'')};
  }
 }
 return {time:inputTime,note};
}

export function insertCheckin(text:string,path:string,input:GoalCheckinInput,heading:string){
 if(!calendarDay(input.date)||(input.time!==undefined&&!clock.test(input.time)))throw new SourceError('conflict');
 const note=shortNote(input.note??'');
 const field=input.metric?metricField(input.metric):undefined;
 const line=['-',input.date,input.time,field,note].filter(Boolean).join(' ');
 const {headings}=scan(text,path);
 if(headings.length>1)throw new SourceError('conflict');
 const anchor=headings[0];
 const nl=text.includes('\r\n')?'\r\n':'\n';
 const next=anchor?text.slice(0,anchor.end)+(text[anchor.end-1]==='\n'?'':nl)+line+nl+text.slice(anchor.end):appendSection(text,heading,line,2);
 const expected=expectedCheckinParts(input.time,field,note);
 const entry=parseGoalCheckins(next,path).find(item=>item.fingerprint===line&&(!anchor||item.line===anchor.line+1));
 if(!entry||entry.date!==input.date||entry.time!==expected.time||entry.note!==expected.note||entry.metricRaw!==field)throw new SourceError('conflict');
 return {text:next,entry};
}

export function changeCheckin(text:string,path:string,original:GoalCheckinEntry,patch?:GoalCheckinPatch){
 if(original.path!==path||original.version!==text)throw new SourceError('conflict');
 const entry=parseGoalCheckins(text,path).find(item=>item.line===original.line&&item.fingerprint===original.fingerprint);
 if(!entry)throw new SourceError('conflict');
 const row=markdownLines(text)[entry.line];
 if(!patch)return {text:text.slice(0,row.start)+text.slice(row.end)};
 const field=patch.metric===undefined?entry.metricRaw:patch.metric===null?undefined:metricField(patch.metric);
 const note=shortNote(patch.note??entry.note);
 const prefix=row.text.match(/^-[ \t]+\d{4}-\d{2}-\d{2}(?:[ \t]+\d{1,2}:\d{2}(?=\s|$))?/)![0];
 const line=[prefix,field,note].filter(Boolean).join(' ');
 const next=text.slice(0,row.start)+line+text.slice(row.start+row.text.length);
 const expected=expectedCheckinParts(entry.time,field,note);
 const updated=parseGoalCheckins(next,path).find(item=>item.line===entry.line);
 if(!updated||updated.fingerprint!==line||updated.time!==expected.time||updated.note!==expected.note||updated.metricRaw!==field)throw new SourceError('conflict');
 return {text:next,entry:updated};
}

export function summarizeCheckins(entries:readonly Pick<GoalCheckinEntry,'date'>[],today:string){
 const counts=new Map<string,number>();
 const monday=weekStartOf(today);
 const base=Date.parse(today);
 let weekCount=0,weekDays=0,last30Days=0,totalCount=0,lastDate:string|undefined;
 for(const {date} of entries){
  if(date>today)continue;
  const count=counts.get(date)??0;
  counts.set(date,count+1);
  if(date>=monday){weekCount++;if(!count)weekDays++;}
  if(!count&&Date.parse(date)>=base-29*dayMs)last30Days++;
  if(!lastDate||date>lastDate)lastDate=date;
  totalCount++;
 }
 const rhythm14=Array.from({length:14},(_,i)=>{
  const date=new Date(base-(13-i)*dayMs).toISOString().slice(0,10);
  return {date,count:counts.get(date)??0};
 });
 const todayCount=counts.get(today)??0;
 return {todayCount,checkedToday:todayCount>0,weekDays,weekCount,last30Days,totalCount,lastDate,
  daysSinceLast:lastDate?(base-Date.parse(lastDate))/dayMs:undefined,rhythm14};
}

export function goalActivity(path:string,checkins:readonly GoalCheckinEntry[],records:readonly RecordEntry[],data:Pick<HomeDataService,'allowed'|'resolveLink'>,filter:GoalActivityFilter='all'):GoalActivity[]{
 if(!data.allowed(path))return [];
 const rows:GoalActivity[]=[];
 if(filter!=='progress')for(const entry of checkins)if(entry.path===path)rows.push({kind:'checkin',entry});
 if(filter!=='checkin'){
  const seen=new Set<string>();
  for(const entry of records){
   if(!data.allowed(entry.path))continue;
   const id=entry.path+'#'+entry.line;
   if(seen.has(id)||!wikiLinks(entry.text).some(link=>data.resolveLink(link.target,entry.path)?.path===path))continue;
   seen.add(id);
   rows.push({kind:'progress',entry,signal:progressKind(entry.text)});
  }
 }
 return rows.sort((a,b)=>b.entry.date.localeCompare(a.entry.date)||(b.entry.time??'').localeCompare(a.entry.time??''));
}

export type GoalRange='week'|'month'|'last90'|'all';
interface MetricGroup extends GoalMetric {sum:number;filledCount:number}
interface GoalBucket {key:string;label:string;count:number;primaryValue?:number;missingCount:number;level:number}
type MetricEntry=Pick<GoalCheckinEntry,'date'|'metric'|'metricInvalid'>;

function metricKey(metric:GoalMetric){
 return JSON.stringify([metric.name,metric.unit]);
}

const MAX_ALL_MONTHS=240;

function goalBuckets(range:GoalRange,today:string,entries:readonly MetricEntry[]){
 const month=today.slice(0,7);
 const buckets=new Map<string,GoalBucket>();
 const add=(key:string,label:string)=>buckets.set(key,{key,label,count:0,missingCount:0,primaryValue:undefined,level:0});
 if(range==='all'){
  const endMonth=+month.slice(0,4)*12+(+month.slice(5,7)-1);
  const first=entries.reduce((date,entry)=>entry.date<date?entry.date:date,today);
  const rawStart=+first.slice(0,4)*12+(+first.slice(5,7)-1);
  const startMonth=Math.max(rawStart,endMonth-MAX_ALL_MONTHS+1);
  for(let m=startMonth;m<=endMonth;m++){
   const key=`${String(Math.floor(m/12)).padStart(4,'0')}-${String(m%12+1).padStart(2,'0')}`;
   add(key,key);
  }
 }else{
  const start=range==='week'?Date.parse(weekStartOf(today)):range==='month'?Date.parse(month+'-01'):Date.parse(today)-89*dayMs;
  for(let i=0;i<(range==='week'?7:range==='month'?31:90);i++){
   const key=new Date(start+i*dayMs).toISOString().slice(0,10);
   if(range==='month'&&!key.startsWith(month))break;
   add(key,range==='month'?key.slice(8):key.slice(5));
  }
 }
 return buckets;
}

export function goalRangeMetricStats(entries:readonly MetricEntry[],from:string,to:string,activeMetric?:GoalMetric){
 const groups=new Map<string,MetricGroup>();
 const dates=new Set<string>();
 let count=0,invalidCount=0;
 for(const {date,metric,metricInvalid} of entries){
  if(date<from||date>to)continue;
  dates.add(date);
  count++;
  if(metricInvalid||metric&&!positiveValue(metric.value)){invalidCount++;continue;}
  if(!metric)continue;
  const key=metricKey(metric);
  const group=groups.get(key)??{name:metric.name,unit:metric.unit,sum:0,filledCount:0};
  group.filledCount++;group.sum+=metric.value;
  groups.set(key,group);
 }
 const key=activeMetric?metricKey(activeMetric):groups.size===1?groups.keys().next().value:undefined;
 const primary=key?groups.get(key):undefined;
 if(key)groups.delete(key);
 const filledCount=primary?.filledCount??0;
 const metric=activeMetric??(primary?{name:primary.name,unit:primary.unit}:undefined);
 return {days:dates.size,count,invalidCount,metric,sum:primary?.sum,filledCount,missingCount:count-filledCount,
  otherGroups:[...groups.values()]};
}

export function goalMetricStats(entries:readonly MetricEntry[],range:GoalRange,today:string,activeMetric?:GoalMetric){
 const buckets=goalBuckets(range,today,entries);
 const groups=new Map<string,MetricGroup>();
 const dates=new Set<string>();
 const values=new Map<GoalBucket,Map<string,MetricGroup>>();
 let count=0,invalidCount=0;
 for(const {date,metric,metricInvalid} of entries){
  const bucket=buckets.get(range==='all'?date.slice(0,7):date);
  if(!bucket||date>today)continue;
  dates.add(date);
  count++;bucket.count++;bucket.missingCount++;bucket.level=Math.min(4,bucket.count);
  if(metricInvalid||metric&&!positiveValue(metric.value)){invalidCount++;continue;}
  if(!metric)continue;
  const key=metricKey(metric);
  const sums=values.get(bucket)??new Map<string,MetricGroup>();
  for(const totals of [groups,sums]){
   const group=totals.get(key)??{name:metric.name,unit:metric.unit,sum:0,filledCount:0};
   group.filledCount++;group.sum+=metric.value;
   totals.set(key,group);
  }
  values.set(bucket,sums);
 }
 const key=activeMetric?metricKey(activeMetric):groups.size===1?groups.keys().next().value:undefined;
 const primary=key?groups.get(key):undefined;
 if(key){
  groups.delete(key);
  for(const [bucket,sums] of values){
   const group=sums.get(key);
   bucket.primaryValue=group?.sum;
   bucket.missingCount-=group?.filledCount??0;
  }
 }
 const filledCount=primary?.filledCount??0;
 const metric=activeMetric??(primary?{name:primary.name,unit:primary.unit}:undefined);
 return {days:dates.size,count,invalidCount,metric,sum:primary?.sum,filledCount,missingCount:count-filledCount,
  otherGroups:[...groups.values()],buckets:[...buckets.values()]};
}

export function goalRelatedNotes(progressRecords:readonly RecordEntry[],goalPath:string,data:Pick<HomeDataService,'allowed'|'resolveLink'>){
 const notes=new Map<string,{path:string;title:string;count:number;records:RecordEntry[]}>();
 const seen=new Set<string>();
 if(!data.allowed(goalPath))return [];
 for(const record of progressRecords){
  const id=record.path+'#'+record.line;
  if(!data.allowed(record.path)||seen.has(id))continue;
  seen.add(id);
  const paths=new Set(wikiLinks(record.text).map(link=>data.resolveLink(link.target,record.path)?.path));
  for(const path of paths){
   if(!path||path===goalPath||path===record.path||!path.endsWith('.md')||!data.allowed(path))continue;
   const note=notes.get(path)??{path,title:path.split('/').at(-1)!.slice(0,-3),count:0,records:[]};
   note.records.push(record);note.count++;
   notes.set(path,note);
  }
 }
 for(const note of notes.values())note.records.sort((a,b)=>b.date.localeCompare(a.date)||b.time.localeCompare(a.time));
 return [...notes.values()].sort((a,b)=>b.count-a.count||b.records[0].date.localeCompare(a.records[0].date)||b.records[0].time.localeCompare(a.records[0].time));
}

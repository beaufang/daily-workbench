import { calendarDay } from '../calendar';
import { calendarDate, localCalendar } from '../capture-service';
import type { HomeDataService } from '../data-service';
import { appendSection, markdownLines, type MarkdownLine } from '../markdown';
import { wikiLinks } from '../markdown-tokens';
import type { RecordEntry } from '../record-service';
import { hasControlChars, SourceError } from '../source';
import { weekStartOf } from './query';

export interface GoalCheckinInput {date:string;time?:string;note?:string}
export interface GoalCheckinEntry extends GoalCheckinInput {
 path:string;
 line:number;
 fingerprint:string;
 version:string;
 note:string;
 metric?:{name:string;value:number;unit:string};
 metricRaw?:string;
 metricInvalid?:true;
}
export type GoalActivityFilter='all'|'checkin'|'progress';
export type GoalActivity={kind:'checkin';entry:GoalCheckinEntry}|{kind:'progress';entry:RecordEntry};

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
 const time=note.match(/^(\d{1,2}:\d{2})(?:\s|$)/)?.[1]?.padStart(5,'0');
 if(time){
  if(!clock.test(time))return;
  note=note.replace(/^\S+\s*/,'');
 }
 const entry:GoalCheckinEntry={path,line:row.line,fingerprint:row.text,version,date:match[1],time,note};
 const field=note.match(/^\[([^[\]:：]+?)\s*[:：]{1,2}\s*([^\]]*)\]/);
 if(field){
  entry.metricRaw=field[0];
  entry.note=note.slice(field[0].length).trim();
  const amount=field[2].trim().match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*([^\d.,+\-\s].*)?$/);
  const name=field[1].trim();
  if(amount&&name&&Number.isFinite(Number(amount[1])))entry.metric={name,value:Number(amount[1]),unit:amount[2]??''};
  else entry.metricInvalid=true;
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

export function insertCheckin(text:string,path:string,input:GoalCheckinInput,heading:string){
 if(!calendarDay(input.date)||(input.time!==undefined&&!clock.test(input.time)))throw new SourceError('conflict');
 const line=['-',input.date,input.time,shortNote(input.note??'')].filter(Boolean).join(' ');
 const {headings}=scan(text,path);
 if(headings.length>1)throw new SourceError('conflict');
 const anchor=headings[0];
 const nl=text.includes('\r\n')?'\r\n':'\n';
 const next=anchor?text.slice(0,anchor.end)+(text[anchor.end-1]==='\n'?'':nl)+line+nl+text.slice(anchor.end):appendSection(text,heading,line,2);
 const entry=parseGoalCheckins(next,path)[0];
 if(!entry||entry.fingerprint!==line)throw new SourceError('conflict');
 return {text:next,entry};
}

export function changeCheckin(text:string,path:string,original:GoalCheckinEntry,patch?:{note:string}){
 if(original.path!==path||original.version!==text)throw new SourceError('conflict');
 const entry=parseGoalCheckins(text,path).find(item=>item.line===original.line&&item.fingerprint===original.fingerprint);
 if(!entry)throw new SourceError('conflict');
 const row=markdownLines(text)[entry.line];
 if(!patch)return {text:text.slice(0,row.start)+text.slice(row.end)};
 const prefix=row.text.trimEnd().slice(0,row.text.trimEnd().length-entry.note.length).trimEnd();
 const note=shortNote(patch.note);
 const next=text.slice(0,row.start)+prefix+(note?' '+note:'')+text.slice(row.start+row.text.length);
 const updated=parseGoalCheckins(next,path).find(item=>item.line===entry.line);
 if(!updated||updated.note!==note)throw new SourceError('conflict');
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
   rows.push({kind:'progress',entry});
  }
 }
 return rows.sort((a,b)=>b.entry.date.localeCompare(a.entry.date)||(b.entry.time??'').localeCompare(a.entry.time??''));
}

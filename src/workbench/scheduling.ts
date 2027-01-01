import { calendarDate, calendarDay, calendarShiftParts } from '../capture-service';
import type { Priority } from '../task-view-settings';
import { RECURRENCE_PRESETS } from './recurrence';

export interface QuickTaskInput {title:string;priority?:Priority;due?:string;scheduled?:string;list?:string;focused?:true;pinned?:true;state?:'doing';recurrence?:string}
export interface QuickTaskCompletion {kind:'link'|'list'|'priority'|'at'|'parent';start:number;end:number;query:string}
export interface QuickAtOption {token:string;label:string;detail:string;kind:'date'|'scheduled'|'flag'|'recurrence';keywords:string[]}

const priorityTokens:Record<string,Priority>={
 '最高':'highest',urgent:'highest',p0:'highest',
 '高':'high',high:'high',p1:'high',
 '中':'medium',medium:'medium',p2:'medium',
 '低':'low',low:'low',p3:'low',
 '最低':'lowest',lowest:'lowest',p4:'lowest',
};
const recurrenceTokens:Record<string,string>={
 ...RECURRENCE_PRESETS,
 daily:RECURRENCE_PRESETS.每天,weekday:RECURRENCE_PRESETS.工作日,weekly:RECURRENCE_PRESETS.每周,
 monthly:RECURRENCE_PRESETS.每月,yearly:RECURRENCE_PRESETS.每年,
};
const relativeDates:Record<string,number>={'今天':0,today:0,'明天':1,tomorrow:1,'后天':2,'大后天':3,'下周':7,nextweek:7};
const weekdays='日一二三四五六';
const englishWeekdays:Record<string,number>={sun:0,mon:1,tue:2,wed:3,thu:4,fri:5,sat:6};
const shift=(now:Date,days:number)=>calendarDate(calendarShiftParts(now,days));
const utcWeekday=(iso:string)=>new Date(iso+'T00:00:00Z').getUTCDay();
const escapeRegExp=(text:string)=>text.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&');
const pad2=(value:number)=>String(value).padStart(2,'0');

function monthEndDate(today:string):string {
 const year=Number(today.slice(0,4)),month=Number(today.slice(5,7));
 const last=new Date(Date.UTC(year,month,0)).getUTCDate();
 return `${year}-${pad2(month)}-${pad2(last)}`;
}

function isoDayIndex(weekday:number){return weekday===0?7:weekday;}

function thisWeekDate(targetWeekday:number,now:Date,today:string):string {
 const diff=isoDayIndex(targetWeekday)-isoDayIndex(utcWeekday(today));
 return shift(now,diff>=0?diff:diff+7);
}

function nextWeekDate(targetWeekday:number,now:Date,today:string):string {
 const todayDay=utcWeekday(today);
 const toNextMonday=todayDay===0?1:8-todayDay;
 return shift(now,toNextMonday+isoDayIndex(targetWeekday)-1);
}

function parseSlashOrDotDate(token:string,today:string):string|undefined {
 const full=token.match(/^(\d{4})[./](\d{1,2})[./](\d{1,2})$/);
 if(full)return calendarDay(`${full[1]}-${pad2(Number(full[2]))}-${pad2(Number(full[3]))}`)??undefined;
 const short=token.match(/^(\d{1,2})[-./](\d{1,2})$/);
 if(!short)return undefined;
 const suffix=`${pad2(Number(short[1]))}-${pad2(Number(short[2]))}`;
 const year=Number(today.slice(0,4));
 for(let offset=0;offset<=8;offset++){
  const date=calendarDay(`${year+offset}-${suffix}`);
  if(date&&date>=today)return date;
 }
 return undefined;
}

function tokenDate(token:string,now:Date,today:string):string|undefined {
 const normalized=token.replace(/星期/,'周').replace(/((?:本|下)?周)天$/,'$1日');
 if(Object.hasOwn(relativeDates,normalized))return shift(now,relativeDates[normalized]);
 if(normalized==='月底')return monthEndDate(today);
 if(Object.hasOwn(englishWeekdays,normalized))return shift(now,(englishWeekdays[normalized]-utcWeekday(today)+7)%7||7);
 if(/^周[一二三四五六日]$/.test(normalized))return shift(now,(weekdays.indexOf(normalized[1])-utcWeekday(today)+7)%7||7);
 if(/^本周[一二三四五六日]$/.test(normalized))return thisWeekDate(weekdays.indexOf(normalized[2]),now,today);
 if(/^下周[一二三四五六日]$/.test(normalized))return nextWeekDate(weekdays.indexOf(normalized[2]),now,today);
 const daysAfter=normalized.match(/^(?:(\d{1,3})天后|\+(\d{1,3})(?:d|天))$/);
 if(daysAfter){const n=Number(daysAfter[1]||daysAfter[2]);if(n>=1&&n<=365)return shift(now,n);}
 const weeksAfter=normalized.match(/^(?:(\d{1,2})周后|\+(\d{1,2})(?:w|周))$/);
 if(weeksAfter){const n=Number(weeksAfter[1]||weeksAfter[2]);if(n>=1&&n<=52)return shift(now,n*7);}
 const exact=calendarDay(normalized);
 if(exact)return exact;
 return parseSlashOrDotDate(normalized,today);
}

export function quickAtOptions(now:Date,today:string):QuickAtOption[] {
 const fmt=(iso:string)=>`${iso.slice(5)} 周${weekdays[utcWeekday(iso)]}`;
 const friday=thisWeekDate(5,now,today);
 const nextMon=nextWeekDate(1,now,today);
 const endMonth=monthEndDate(today);
 return [
  {token:'@今天',label:'截止今天',detail:fmt(today),kind:'date',keywords:['今天','截止今天','截止','due','today','jt','jintian']},
  {token:'@明天',label:'截止明天',detail:fmt(shift(now,1)),kind:'date',keywords:['明天','截止明天','截止','due','tomorrow','mt','mingtian']},
  {token:'@后天',label:'截止后天',detail:fmt(shift(now,2)),kind:'date',keywords:['后天','截止后天','截止','ht','houtian']},
  {token:'@本周五',label:'截止本周五',detail:fmt(friday),kind:'date',keywords:['本周五','周五','截止本周五','fri','zhouwu']},
  {token:'@下周一',label:'截止下周一',detail:fmt(nextMon),kind:'date',keywords:['下周一','周一','截止下周一','mon','xiazhouyi']},
  {token:'@下周',label:'截止一周后',detail:fmt(shift(now,7)),kind:'date',keywords:['下周','一周后','截止一周后','nextweek','xz','+7d']},
  {token:'@月底',label:'截止月底',detail:fmt(endMonth),kind:'date',keywords:['月底','截止月底','yd','yuedi']},
  {token:'@计划今天',label:'计划今天',detail:fmt(today),kind:'scheduled',keywords:['计划今天','计划','jh','jihua','scheduled','plan','today']},
  {token:'@计划明天',label:'计划明天',detail:fmt(shift(now,1)),kind:'scheduled',keywords:['计划明天','计划','jhmt','jihuamingtian','scheduled','plan','tomorrow']},
  {token:'@计划下周一',label:'计划下周一',detail:fmt(nextMon),kind:'scheduled',keywords:['计划下周一','计划','jhxzy','scheduled','plan','mon']},
  {token:'@聚焦',label:'今日聚焦',detail:'加入今日聚焦',kind:'flag',keywords:['聚焦','focus','jj','jujiao','star']},
  {token:'@置顶',label:'置顶任务',detail:'置顶显示在最前',kind:'flag',keywords:['置顶','pin','zd','zhiding']},
  {token:'@进行中',label:'进行中',detail:'创建后直接开始',kind:'flag',keywords:['进行中','doing','jxz','jinxingzhong','start']},
  {token:'@每天',label:'每天重复',detail:'完成后生成下一期',kind:'recurrence',keywords:['每天','daily','mt','meitian','repeat']},
  {token:'@工作日',label:'工作日重复',detail:'周一至周五循环',kind:'recurrence',keywords:['工作日','weekday','gzr','gongzuori']},
  {token:'@每周',label:'每周重复',detail:'按周循环',kind:'recurrence',keywords:['每周','weekly','mz','meizhou']},
  {token:'@每月',label:'每月重复',detail:'按月循环',kind:'recurrence',keywords:['每月','monthly','my','meiyue']},
 ];
}

export function quickTaskCompletion(text:string,anchor:number,head=anchor):QuickTaskCompletion|null {
 if(anchor!==head||anchor<0||anchor>text.length)return null;
 const before=text.slice(0,anchor);
 const link=before.match(/(?:^|[^\\[])(\[\[([^[\]#^|\r\n]*))$/);
 if(link){
  const suffix=text.slice(anchor).match(/^[^[\]\r\n]*\]\]/)?.[0]||'';
  return {kind:'link',start:anchor-link[1].length,end:anchor+suffix.length,query:link[2]};
 }
 if(before.lastIndexOf('[[')>before.lastIndexOf(']]'))return null;
 const list=before.match(/(?:^|\s)([#＃]([^\s#＃!！@＠>》]*))$/);
 if(list){
  const suffix=text.slice(anchor).match(/^[^\s]*/)?.[0]||'';
  return {kind:'list',start:anchor-list[1].length,end:anchor+suffix.length,query:list[2]};
 }
 const priority=before.match(/(?:^|\s)([!！]([^\s#＃!！@＠>》]*))$/);
 if(priority){
  const suffix=text.slice(anchor).match(/^[^\s]*/)?.[0]||'';
  return {kind:'priority',start:anchor-priority[1].length,end:anchor+suffix.length,query:priority[2]};
 }
 const at=before.match(/(?:^|\s)([@＠]([^\s#＃!！@＠>》]*))$/);
 if(at){
  const suffix=text.slice(anchor).match(/^[^\s]*/)?.[0]||'';
  return {kind:'at',start:anchor-at[1].length,end:anchor+suffix.length,query:at[2]};
 }
 const parent=before.match(/(?:^|\s)([>》]([^\r\n>》]*))$/);
 if(parent){
  return {kind:'parent',start:anchor-parent[1].length,end:anchor,query:parent[2]};
 }
 return null;
}

export function parseQuickTask(raw:string,now:Date,today:string,visibleLists:readonly string[]):QuickTaskInput {
 let text=raw.trim();
 const result:QuickTaskInput={title:''};
 const take=(match:RegExpMatchArray)=>{
  const start=match.index??0;
  text=(text.slice(0,start)+' '+text.slice(start+match[0].length)).trim();
 };
 const names=[...visibleLists].filter(Boolean).sort((a,b)=>b.length-a.length);
 if(names.length){
  const match=text.match(new RegExp('(?:^|\\s)[#＃]('+names.map(escapeRegExp).join('|')+')(?=\\s|$)'));
  if(match){result.list=match[1];take(match);}
 }
 for(const match of text.matchAll(/(?:^|\s)[!！]([^\s]+)(?=\s|$)/g)){
  const token=match[1].toLocaleLowerCase();
  if(Object.hasOwn(priorityTokens,token)){result.priority=priorityTokens[token];take(match);break;}
 }
 const atMatches=[...text.matchAll(/(?:^|\s)[@＠]([^\s]+)(?=\s|$)/g)];
 const removals:{start:number;end:number}[]=[];
 for(const match of atMatches){
  const token=match[1].toLocaleLowerCase();
  const start=match.index??0,end=start+match[0].length;
  if(token==='聚焦'||token==='focus'){result.focused=true;removals.push({start,end});continue;}
  if(token==='置顶'||token==='pin'){result.pinned=true;removals.push({start,end});continue;}
  if(token==='进行中'||token==='doing'){result.state='doing';removals.push({start,end});continue;}
  if(!result.recurrence&&Object.hasOwn(recurrenceTokens,token)){result.recurrence=recurrenceTokens[token];removals.push({start,end});continue;}
  const scheduledMatch=token.match(/^(?:计划|plan|sched|s)[:：]?(.+)$/i);
  if(scheduledMatch&&!result.scheduled){
   const date=tokenDate(scheduledMatch[1],now,today);
   if(date){result.scheduled=date;removals.push({start,end});continue;}
  }
  if(!result.due){
   const date=tokenDate(token,now,today);
   if(date){result.due=date;removals.push({start,end});}
  }
 }
 for(const range of removals.reverse()){
  text=(text.slice(0,range.start)+' '+text.slice(range.end)).trim();
 }
 const focus=text.match(/(?:^|\s)\*$/);
 if(focus){result.focused=true;take(focus);}
 result.title=text.replace(/[ \t]{2,}/g,' ').trim();
 return result;
}

export function scheduleColumns(now:Date,today:string){
 const daysToSunday=(7-utcWeekday(today))%7;
 return [
  {key:'overdue',title:'已逾期',tone:'high',due:undefined},
  {key:'today',title:'今天',tone:'doing',due:today},
  {key:'tomorrow',title:'明天',tone:'pending',due:shift(now,1)},
  {key:'week',title:'本周内',tone:'pending',due:daysToSunday>1?shift(now,daysToSunday):undefined},
  {key:'later',title:'以后',tone:'pending',due:shift(now,Math.max(daysToSunday+1,2))},
  {key:'undated',title:'无日期',tone:'pending',due:''},
 ] as const;
}

export function taskScheduleDate(row:{due:string;scheduled?:string}):string {
 return row.scheduled||row.due||'';
}

export function taskScheduleBucket(row:{due:string;scheduled?:string},today:string):string {
 if(row.scheduled)return row.scheduled<today?'today':scheduleColumn(row.scheduled,today);
 return scheduleColumn(row.due,today);
}

export function scheduleColumn(due:string,today:string):string {
 if(!due)return 'undated';
 const days=(Date.parse(due)-Date.parse(today))/86400000;
 if(days<0)return 'overdue';
 if(days===0)return 'today';
 if(days===1)return 'tomorrow';
 return days<=(7-utcWeekday(today))%7?'week':'later';
}

import { calendarDate, calendarDay, calendarShiftParts } from '../capture-service';
import type { Priority } from '../task-view-settings';

export interface QuickTaskInput {title:string;priority?:Priority;due?:string;list?:string;focused?:true;pinned?:true}

const priorityTokens:Record<string,Priority>={
 '最高':'highest',urgent:'highest',p0:'highest',
 '高':'high',high:'high',p1:'high',
 '中':'medium',medium:'medium',p2:'medium',
 '低':'low',low:'low',p3:'low',
 '最低':'lowest',lowest:'lowest',p4:'lowest',
};
const relativeDates:Record<string,number>={'今天':0,today:0,'明天':1,tomorrow:1,'后天':2,'下周':7,nextweek:7};
const weekdays='日一二三四五六';
const shift=(now:Date,days:number)=>calendarDate(calendarShiftParts(now,days));
const utcWeekday=(iso:string)=>new Date(iso+'T00:00:00Z').getUTCDay();
const escapeRegExp=(text:string)=>text.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&');

function tokenDate(token:string,now:Date,today:string):string|undefined {
 if(Object.hasOwn(relativeDates,token))return shift(now,relativeDates[token]);
 if(/^周[一二三四五六日]$/.test(token))return shift(now,(weekdays.indexOf(token[1])-utcWeekday(today)+7)%7||7);
 const exact=calendarDay(token);
 if(exact)return exact;
 if(!/^\d{2}-\d{2}$/.test(token))return undefined;
 const year=Number(today.slice(0,4));
 for(let offset=0;offset<=8;offset++){
  const date=calendarDay(String(year+offset)+'-'+token);
  if(date&&date>=today)return date;
 }
 return undefined;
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
  const match=text.match(new RegExp('(?:^|\\s)#('+names.map(escapeRegExp).join('|')+')(?=\\s|$)'));
  if(match){result.list=match[1];take(match);}
 }
 const focus=text.match(/(?:^|\s)\*$/);
 if(focus){result.focused=true;take(focus);}
 for(const match of text.matchAll(/(?:^|\s)[!！]([^\s]+)(?=\s|$)/g)){
  const token=match[1].toLocaleLowerCase();
  if(Object.hasOwn(priorityTokens,token)){result.priority=priorityTokens[token];take(match);break;}
 }
 const focusToken=text.match(/(?:^|\s)@聚焦(?=\s|$)/);
 if(focusToken){result.focused=true;take(focusToken);}
 const pinToken=text.match(/(?:^|\s)@置顶(?=\s|$)/);
 if(pinToken){result.pinned=true;take(pinToken);}
 for(const match of text.matchAll(/(?:^|\s)@([^\s]+)(?=\s|$)/g)){
  const date=tokenDate(match[1].toLocaleLowerCase(),now,today);
  if(date){result.due=date;take(match);break;}
 }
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

export function scheduleColumn(due:string,today:string):string {
 if(!due)return 'undated';
 const days=(Date.parse(due)-Date.parse(today))/86400000;
 if(days<0)return 'overdue';
 if(days===0)return 'today';
 if(days===1)return 'tomorrow';
 return days<=(7-utcWeekday(today))%7?'week':'later';
}

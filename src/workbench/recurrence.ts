import { calendarDay } from '../calendar';

export type RecurrenceUnit='day'|'weekday'|'week'|'month'|'year';
export interface RecurrenceRule {
 raw:string;
 unit:RecurrenceUnit;
 interval:number;
 whenDone:boolean;
 weekday?:number;
 monthDay?:number;
}

export const RECURRENCE_PRESETS={
 '每天':'every day',
 '工作日':'every weekday',
 '每周':'every week',
 '每月':'every month',
 '每年':'every year',
} as const;

const WEEKDAYS:Record<string,number>={
 sun:0,sunday:0,
 mon:1,monday:1,
 tue:2,tues:2,tuesday:2,
 wed:3,wednesday:3,
 thu:4,thur:4,thurs:4,thursday:4,
 fri:5,friday:5,
 sat:6,saturday:6,
};

export const RECURRENCE_TOKEN=/\s*🔁\uFE0F?\s*([^📅📆🗓🛫⏳⌛➕✅❌⏸🔺⏫🔼🔽⏬🏁🆔⛔<#^\n]+)/u;

export function extractRecurrenceRaw(text:string):string {
 const match=text.match(RECURRENCE_TOKEN);
 return match?match[1].trim():'';
}

export function stripRecurrence(text:string):string {
 return text.replace(RECURRENCE_TOKEN,' ').trim();
}

export function parseRecurrenceRule(raw:string):RecurrenceRule|null {
 let text=raw.trim().replace(/\s+/g,' ');
 if(!text)return null;
 let whenDone=false;
 if(/\s+when done$/i.test(text)){
  whenDone=true;
  text=text.replace(/\s+when done$/i,'').trim();
 }
 const lower=text.toLowerCase();
 if(lower==='every day'||lower==='daily')return {raw:raw.trim(),unit:'day',interval:1,whenDone};
 if(lower==='every weekday'||lower==='every weekdays')return {raw:raw.trim(),unit:'weekday',interval:1,whenDone};
 if(lower==='every week'||lower==='weekly')return {raw:raw.trim(),unit:'week',interval:1,whenDone};
 if(lower==='every month'||lower==='monthly')return {raw:raw.trim(),unit:'month',interval:1,whenDone};
 if(lower==='every year'||lower==='yearly'||lower==='annually')return {raw:raw.trim(),unit:'year',interval:1,whenDone};

 const simple=lower.match(/^every\s+(\d+)\s+(day|days|week|weeks|month|months|year|years)$/);
 if(simple){
  const interval=Number(simple[1]);
  if(!Number.isInteger(interval)||interval<1||interval>366)return null;
  const u=simple[2];
  const unit:RecurrenceUnit=u.startsWith('day')?'day':u.startsWith('week')?'week':u.startsWith('month')?'month':'year';
  return {raw:raw.trim(),unit,interval,whenDone};
 }

 const weeklyOn=lower.match(/^every(?:\s+(\d+))?\s+weeks?\s+on\s+([a-z]+)$/);
 if(weeklyOn){
  const interval=weeklyOn[1]?Number(weeklyOn[1]):1;
  const weekday=WEEKDAYS[weeklyOn[2]];
  if(!Number.isInteger(interval)||interval<1||interval>52||weekday===undefined)return null;
  return {raw:raw.trim(),unit:'week',interval,whenDone,weekday};
 }

 const monthlyOn=lower.match(/^every(?:\s+(\d+))?\s+months?\s+on\s+the\s+(\d{1,2})(?:st|nd|rd|th)?$/);
 if(monthlyOn){
  const interval=monthlyOn[1]?Number(monthlyOn[1]):1;
  const monthDay=Number(monthlyOn[2]);
  if(!Number.isInteger(interval)||interval<1||interval>60||monthDay<1||monthDay>31)return null;
  return {raw:raw.trim(),unit:'month',interval,whenDone,monthDay};
 }
 return null;
}

export function parseRecurrence(text:string):RecurrenceRule|null {
 const raw=extractRecurrenceRaw(text);
 return raw?parseRecurrenceRule(raw):null;
}

function toIso(date:Date):string {
 const y=date.getUTCFullYear();
 const m=String(date.getUTCMonth()+1).padStart(2,'0');
 const d=String(date.getUTCDate()).padStart(2,'0');
 return `${y}-${m}-${d}`;
}

function addDays(base:Date,days:number):Date {
 return new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth(),base.getUTCDate()+days));
}

function addMonths(base:Date,months:number,fixedDay?:number):Date {
 const targetYear=base.getUTCFullYear();
 const targetMonth=base.getUTCMonth()+months;
 const anchor=new Date(Date.UTC(targetYear,targetMonth,1));
 const lastDay=new Date(Date.UTC(anchor.getUTCFullYear(),anchor.getUTCMonth()+1,0)).getUTCDate();
 const day=Math.min(fixedDay??base.getUTCDate(),lastDay);
 return new Date(Date.UTC(anchor.getUTCFullYear(),anchor.getUTCMonth(),day));
}

export function nextRecurrenceDate(rule:RecurrenceRule,due:string,today:string):string {
 const anchorIso=rule.whenDone||!calendarDay(due)?today:due;
 const [y,m,d]=anchorIso.split('-').map(Number);
 const base=new Date(Date.UTC(y,m-1,d));
 if(rule.unit==='day')return toIso(addDays(base,rule.interval));
 if(rule.unit==='weekday'){
  let next=addDays(base,1);
  while(next.getUTCDay()===0||next.getUTCDay()===6)next=addDays(next,1);
  return toIso(next);
 }
 if(rule.unit==='week'){
  if(rule.weekday!==undefined){
   let diff=(rule.weekday-base.getUTCDay()+7)%7;
   if(diff===0)diff=7*rule.interval;
   else if(rule.interval>1)diff+=7*(rule.interval-1);
   return toIso(addDays(base,diff));
  }
  return toIso(addDays(base,7*rule.interval));
 }
 if(rule.unit==='month')return toIso(addMonths(base,rule.interval,rule.monthDay));
 return toIso(addMonths(base,12*rule.interval));
}

export function nextRecurrenceDates(rule:RecurrenceRule,due:string,scheduled:string,today:string):{due?:string;scheduled?:string} {
 const hasDue=!!calendarDay(due);
 const hasScheduled=!!calendarDay(scheduled);
 if(hasDue&&hasScheduled){
  const nextDue=nextRecurrenceDate(rule,due,today);
  const offset=Math.round((Date.parse(scheduled+'T00:00:00Z')-Date.parse(due+'T00:00:00Z'))/86400000);
  const [y,m,d]=nextDue.split('-').map(Number);
  return {due:nextDue,scheduled:toIso(addDays(new Date(Date.UTC(y,m-1,d)),offset))};
 }
 if(hasScheduled&&!hasDue)return {scheduled:nextRecurrenceDate(rule,scheduled,today)};
 return {due:nextRecurrenceDate(rule,due,today)};
}

export function formatRecurrenceLabel(rule:RecurrenceRule):string {
 if(rule.unit==='weekday')return '工作日';
 if(rule.weekday!==undefined){
  const day='日一二三四五六'[rule.weekday];
  return rule.interval===1?'每周'+day:'每 '+rule.interval+' 周的周'+day;
 }
 if(rule.monthDay!==undefined)return (rule.interval===1?'每月':'每 '+rule.interval+' 个月的 ')+rule.monthDay+' 日';
 if(rule.interval===1){
  if(rule.unit==='day')return '每天';
  if(rule.unit==='week')return '每周';
  if(rule.unit==='month')return '每月';
  return '每年';
 }
 const unit={day:'天',week:'周',month:'月',year:'年'}[rule.unit];
 return '每 '+rule.interval+' '+unit;
}

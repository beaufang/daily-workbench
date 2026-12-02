import type { RecordRange } from './settings';
export interface CalendarCell {date:string;outside:boolean}
const pad=(value:number)=>String(value).padStart(2,'0');
const cellDate=(time:number)=>{const day=new Date(time);return day.getUTCFullYear()+'-'+pad(day.getUTCMonth()+1)+'-'+pad(day.getUTCDate());};
export function validCalendarDate(value:string):string|null {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
 const time=Date.parse(value+'T00:00:00Z');
 return !Number.isNaN(time)&&cellDate(time)===value?value:null;
}
export function shiftDate(date:string,days:number):string {
 const [year,month,day]=date.split('-').map(Number);
 return cellDate(Date.UTC(year,month-1,day+days,12));
}
export function parseDateJump(raw:string,today:string):string|null {
 const text=raw.trim();
 if(!text||!validCalendarDate(today))return null;
 const relative:Record<string,number>={'今天':0,'今日':0,'昨天':-1,'昨日':-1,'前天':-2,'明天':1,'明日':1,'后天':2,'上周':-7,'一周前':-7,'下周':7,'一周后':7};
 if(Object.hasOwn(relative,text))return shiftDate(today,relative[text]);
 if(/^[+-]\d{1,4}$/.test(text))return shiftDate(today,Number(text));
 const full=text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/);
 if(full)return validCalendarDate(`${full[1]}-${pad(+full[2])}-${pad(+full[3])}`);
 const compactFull=text.match(/^(\d{4})(\d{2})(\d{2})$/);
 if(compactFull)return validCalendarDate(`${compactFull[1]}-${compactFull[2]}-${compactFull[3]}`);
 const short=text.match(/^(\d{1,2})[-/.月](\d{1,2})日?$/);
 if(short)return validCalendarDate(`${today.slice(0,4)}-${pad(+short[1])}-${pad(+short[2])}`);
 const compactShort=text.match(/^(\d{2})(\d{2})$/);
 if(compactShort)return validCalendarDate(`${today.slice(0,4)}-${compactShort[1]}-${compactShort[2]}`);
 return null;
}
export function calendarGrid(year:number,month:number):CalendarCell[]{
 const first=Date.UTC(year,month-1,1);
 const lead=(new Date(first).getUTCDay()+6)%7;
 const cells:CalendarCell[]=[];
 for(let index=0;index<42;index++){const time=first+(index-lead)*86400000;cells.push({date:cellDate(time),outside:new Date(time).getUTCMonth()!==month-1});}
 return cells;
}
export function shiftMonth(key:string,delta:number){const shifted=new Date(Date.UTC(+key.slice(0,4),+key.slice(5,7)-1+delta,1));return shifted.getUTCFullYear()+'-'+pad(shifted.getUTCMonth()+1);}
export function countRecordDates(records:readonly {date:string}[]):Map<string,number>{
 const counts=new Map<string,number>();for(const record of records)counts.set(record.date,(counts.get(record.date)||0)+1);return counts;
}
export function recordInRange(record:{date:string},range:RecordRange,recordDate:string|undefined,today:string,weekStart:string,monthStart:string){
 if(range==='today')return record.date===today;
 if(range==='week')return record.date>=weekStart;
 if(range==='month')return record.date>=monthStart;
 if(range==='day')return record.date===recordDate;
 return true;
}

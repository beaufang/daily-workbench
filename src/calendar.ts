export function calendarDay(value:string):string|undefined {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return undefined;
 const parsed=Date.parse(value);
 if(Number.isNaN(parsed)||new Date(parsed).toISOString().slice(0,10)!==value)return undefined;
 return value;
}

export function localCalendarDate(value:Date|number):string {
 const date=typeof value==='number'?new Date(value):value;
 if(Number.isNaN(date.getTime()))return '';
 const pad=(n:number)=>String(n).padStart(2,'0');
 return date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate());
}

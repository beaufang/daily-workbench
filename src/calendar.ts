export function calendarDay(value:string):string|undefined {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return undefined;
 const parsed=Date.parse(value);
 if(Number.isNaN(parsed)||new Date(parsed).toISOString().slice(0,10)!==value)return undefined;
 return value;
}

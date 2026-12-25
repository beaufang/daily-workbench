import { calendarDay } from '../capture-service';
import { fenceClose, fenceOpen, markdownLines } from '../markdown';
import { isManagedSection } from './lists';
import { extractRecurrenceRaw, parseRecurrenceRule, stripRecurrence, type RecurrenceRule } from './recurrence';
import type { TaskRecord } from './parse';
import type { Priority } from '../task-view-settings';

export const priorities:Record<Priority,{label:string;mark:string;rank:number}>={highest:{label:'最高',mark:'🔺',rank:0},high:{label:'高',mark:'⏫',rank:1},medium:{label:'中',mark:'🔼',rank:2},normal:{label:'无',mark:'',rank:3},low:{label:'低',mark:'🔽',rank:4},lowest:{label:'最低',mark:'⏬',rank:5}};
type DueLevel='overdue'|'today'|'tomorrow'|'soon'|'later';
interface DueDisplay {level:DueLevel;phrase:string;text:string;title:string}
export function shortDate(value:string,today:string){return /^\d{4}-\d{2}-\d{2}$/.test(value)&&value.slice(0,4)===today.slice(0,4)?value.slice(5):value;}
function dayDistance(target:string,today:string){return Math.round((Date.parse(target+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000);}
export function duePhrase(due:string,today:string){const days=dayDistance(due,today);if(days<0)return '已逾期 '+(-days)+' 天';if(days===0)return '今天到期';if(days===1)return '明天到期';return days+' 天后到期';}
export function dueDisplay(due:string,today:string,done:boolean):DueDisplay {
 const short=shortDate(due,today);const title='截止 '+due;
 if(!calendarDay(due))return {level:'later',phrase:due,text:due,title};
 if(done)return {level:'later',phrase:'',text:'截止 '+short,title};
 const days=dayDistance(due,today);const phrase=duePhrase(due,today);
 if(days<0)return {level:'overdue',phrase,text:phrase+' · '+short,title:title+'（'+phrase+'）'};
 if(days===0)return {level:'today',phrase,text:phrase+' · '+short,title};
 if(days===1)return {level:'tomorrow',phrase,text:phrase+' · '+short,title};
 if(days<=7)return {level:'soon',phrase,text:phrase+' · '+short,title};
 return {level:'later',phrase,text:short+' 到期',title:title+'（'+phrase+'）'};
}
export function scheduledDisplay(scheduled:string,today:string,done:boolean):DueDisplay {
 const short=shortDate(scheduled,today);const title='计划 '+scheduled;
 if(!calendarDay(scheduled))return {level:'later',phrase:scheduled,text:scheduled,title};
 if(done)return {level:'later',phrase:'',text:'计划 '+short,title};
 const days=dayDistance(scheduled,today);
 if(days<0)return {level:'today',phrase:'原计划 '+short,text:'原计划 '+short,title:title+'（早于今天）'};
 if(days===0)return {level:'today',phrase:'计划今天',text:'计划今天 · '+short,title};
 if(days===1)return {level:'tomorrow',phrase:'计划明天',text:'计划明天 · '+short,title};
 if(days<=7)return {level:'soon',phrase:days+' 天后计划',text:'计划 '+short,title:title+'（'+days+' 天后）'};
 return {level:'later',phrase:'',text:'计划 '+short,title};
}
export const idComment=/<!--\s*wb:id=[a-zA-Z0-9_-]{1,100}\s*-->/g;
export const recurrenceSeriesComment=/<!--\s*wb:series=([a-zA-Z0-9_-]{1,100})\s*-->/g;
export const focusComment=/<!--\s*wb:focus\s*-->/g;
export const FOCUS_MARK='<!-- wb:focus -->';
export const pinComment=/<!--\s*wb:pin\s*-->/g;
export const PIN_MARK='<!-- wb:pin -->';
export const createdComment=/<!--\s*wb:created=([^\s>]+)\s*-->/g;
export const spentComment=/<!--\s*wb:spent=([^\s>]+)\s*-->/g;
export const SPENT_MAX_DATES=14;
export const SPENT_MAX_TOTAL=999_999;
export interface TaskSpent {base:number;byDate:Record<string,number>;total:number}
export function foldTaskSpent(input:{base:number;byDate:Record<string,number>},maxDates=SPENT_MAX_DATES):TaskSpent|undefined {
 let base=Number.isFinite(input.base)?Math.max(0,Math.round(input.base)):0;
 const byDate:Record<string,number>={};
 for(const [date,rawMins] of Object.entries(input.byDate)){
  if(!calendarDay(date))continue;
  const mins=Number.isFinite(rawMins)?Math.round(rawMins):0;
  if(mins<=0)continue;
  byDate[date]=(byDate[date]??0)+mins;
 }
 const dates=Object.keys(byDate).sort();
 while(dates.length>maxDates){
  const oldest=dates.shift()!;
  base+=byDate[oldest];
  delete byDate[oldest];
 }
 const total=Math.min(SPENT_MAX_TOTAL,base+Object.values(byDate).reduce((sum,value)=>sum+value,0));
 if(total<=0)return undefined;
 return {base,byDate,total};
}
export function parseTaskSpent(raw:string):TaskSpent|undefined {
 let base=0;
 const byDate:Record<string,number>={};
 let found=false;
 for(const match of raw.matchAll(spentComment)){
  found=true;
  for(const token of match[1].split(',')){
   const part=token.trim();
   if(!part)continue;
   const numMatch=part.match(/^\+?(\d+)$/);
   if(numMatch){base+=Number(numMatch[1]);continue;}
   const dayMatch=part.match(/^(\d{4}-\d{2}-\d{2}):(\d+)$/);
   if(dayMatch&&calendarDay(dayMatch[1])){
    const mins=Number(dayMatch[2]);
    if(mins>0)byDate[dayMatch[1]]=(byDate[dayMatch[1]]??0)+mins;
   }
  }
 }
 if(!found)return undefined;
 const total=Math.min(SPENT_MAX_TOTAL,base+Object.values(byDate).reduce((sum,value)=>sum+value,0));
 if(total<=0)return undefined;
 return {base,byDate,total};
}
export function formatTaskSpentComment(spent:TaskSpent|undefined):string {
 if(!spent||spent.total<=0)return '';
 const folded=foldTaskSpent(spent);
 if(!folded)return '';
 const dates=Object.keys(folded.byDate).sort();
 const tokens:string[]=[];
 if(folded.base>0)tokens.push(dates.length?'+'+folded.base:String(folded.base));
 for(const date of dates)tokens.push(date+':'+folded.byDate[date]);
 return tokens.length?'<!-- wb:spent='+tokens.join(',')+' -->':'';
}
export function addTaskSpent(current:TaskSpent|undefined,date:string,deltaMinutes:number):TaskSpent|undefined {
 if(!Number.isFinite(deltaMinutes))return current;
 const delta=Math.round(deltaMinutes);
 if(delta===0)return current;
 let base=current?.base??0;
 const byDate:Record<string,number>={...(current?.byDate??{})};
 if(delta>0){
  if(calendarDay(date))byDate[date]=(byDate[date]??0)+delta;
  else base+=delta;
 }else{
  let rem=-delta;
  if(calendarDay(date)&&byDate[date]){
   const take=Math.min(byDate[date],rem);
   byDate[date]-=take;
   if(byDate[date]<=0)delete byDate[date];
   rem-=take;
  }
  if(rem>0){
   const dates=Object.keys(byDate).sort().reverse();
   for(const day of dates){
    if(rem<=0)break;
    const take=Math.min(byDate[day],rem);
    byDate[day]-=take;
    if(byDate[day]<=0)delete byDate[day];
    rem-=take;
   }
  }
  if(rem>0)base=Math.max(0,base-rem);
 }
 return foldTaskSpent({base,byDate});
}
export function setTaskSpentTotal(current:TaskSpent|undefined,totalMinutes:number,today:string):TaskSpent|undefined {
 const target=Number.isFinite(totalMinutes)?Math.max(0,Math.min(SPENT_MAX_TOTAL,Math.round(totalMinutes))):0;
 if(target<=0)return undefined;
 if(!current){
  return calendarDay(today)
   ?foldTaskSpent({base:0,byDate:{[today]:target}})
   :foldTaskSpent({base:target,byDate:{}});
 }
 const diff=target-current.total;
 if(diff===0)return current;
 return addTaskSpent(current,today,diff);
}
export function spentInRange(spent:TaskSpent|undefined,from:string,to:string):number {
 if(!spent)return 0;
 let sum=0;
 for(const [date,mins] of Object.entries(spent.byDate)){
  if(date>=from&&date<=to&&mins>0)sum+=mins;
 }
 return sum;
}
export function formatSpentDuration(minutes:number,locale:'zh'|'en'='zh',compact=false):string {
 const m=Math.max(0,Math.round(minutes));
 const h=Math.floor(m/60);
 const rem=m%60;
 if(compact)return m<60?`${m}m`:rem?`${h}h ${rem}m`:`${h}h`;
 if(locale==='en')return m<60?`${m} min`:rem?`${h}h ${rem}m`:`${h}h`;
 return m<60?`${m} 分钟`:rem?`${h} 小时 ${rem} 分`:`${h} 小时`;
}
const priorityToken=/(?:^|\s)(🔺|⏫|🔼|🔽|⏬)\uFE0F?(?=\s|$)/gu;
const scheduledToken=/\s*[⏳⌛]\uFE0F?\s*\d{4}-\d{2}-\d{2}/gu;
const dueToken=/\s*[📅📆🗓]\uFE0F?\s*\d{4}-\d{2}-\d{2}/gu;
const otherDates=/\s*(?:🛫|➕|✅|❌|⏸)\uFE0F?\s*\d{4}-\d{2}-\d{2}/gu;

const taskLineEnd=/(?:[ \t]+\^[a-zA-Z0-9-]+)?[ \t]*$/u;
const nativeDate=/(?:🛫|[⏳⌛📅📆🗓➕✅❌])\uFE0F? *\d{4}-\d{2}-\d{2}/u;
const nativeField=/(?:[🔺⏫🔼🔽⏬]\uFE0F?|🔁\uFE0F? *[a-zA-Z0-9, !]+|🏁\uFE0F? *[a-zA-Z]+|🆔\uFE0F? *[a-zA-Z0-9_-]+|⛔\uFE0F? *[a-zA-Z0-9_-]+(?: *, *[a-zA-Z0-9_-]+)*)/u;
const workbenchField=/(?:<!--\s*wb:(?:(?:id|series)=[a-zA-Z0-9_-]{1,100}|created=[^\s>]+|spent=[^\s>]+|focus|pin)\s*-->|⏸\uFE0F? *\d{4}-\d{2}-\d{2})/u;
const taskTag=/#[^\s!@#$%^&*(),.?":{}|<>]+/u;
const taskFieldAtEnd=new RegExp(
 '(?:[ \\t]*('+nativeDate.source+')|[ \\t]+(?:('+nativeField.source+')|('+workbenchField.source+')|('+taskTag.source+')))$','u'
);

function taskLineFields(raw:string){
 const end=raw.search(taskLineEnd);
 let remaining=raw.slice(0,end);
 const fields:{text:string;start:number;kind:'native'|'workbench'|'tag'}[]=[];
 for(let match=remaining.match(taskFieldAtEnd);match;match=remaining.match(taskFieldAtEnd)){
  const [,date,native,workbench,tag]=match;
  const start=match.index!;
  fields.unshift({text:date||native||workbench||tag,start,kind:workbench?'workbench':tag?'tag':'native'});
  remaining=remaining.slice(0,start);
 }
 return {end,fields};
}

export function insertTaskField(raw:string,field:string){
 const at=raw.search(taskLineEnd);
 return raw.slice(0,at)+' '+field+raw.slice(at);
}

export function normalizeTaskLine(raw:string):string {
 const {end,fields}=taskLineFields(raw);
 const first=fields.findIndex(field=>field.kind!=='tag');
 if(first<0)return raw;
 const data=fields.slice(first);
 const native=data.findIndex(field=>field.kind==='native');
 if(native<0||!data.slice(native+1).some(field=>field.kind==='workbench'))return raw;
 const workbench=data.filter(field=>field.kind==='workbench');
 const tasks=data.filter(field=>field.kind!=='workbench');
 return raw.slice(0,data[0].start)+' '+[...workbench,...tasks].map(field=>field.text).join(' ')+raw.slice(end);
}
export interface TaskDetails {title:string;reference:string;priority:Priority;due:string;scheduled?:string;note:string;focused?:boolean;pinned?:boolean;recurrence?:string;spent?:TaskSpent}
export interface TaskMetadata extends TaskDetails {scheduled:string;recordedAt?:string;noteLines:number[];invalidDate:boolean;invalidScheduled:boolean;completed:string;cancelled:string;paused:string;metadataProblem?:string;recurrenceRule?:RecurrenceRule;recurrenceSeriesId?:string;spent?:TaskSpent;spentMinutes:number}
export interface TaskSpan {start:number;end:number;text:string;lastLine:number}
export function taskSpan(text:string,row:Pick<TaskRecord,'line'|'raw'>):TaskSpan {
 const lines=markdownLines(text);const first=lines[row.line];const base=row.raw.match(/^\s*/)?.[0].replace(/\t/g,'    ').length||0;let last=row.line;
 let fence:{mark:string;length:number}|null=null;
 for(let i=row.line+1;i<lines.length;i++){
  const line=lines[i];
  const trimmed=line.text.trimStart();
  if(fence){last=i;if(fenceClose(trimmed,fence))fence=null;continue;}
  if(line.heading)break;
  if(!line.text.trim())continue;
  const indentation=line.text.match(/^\s*/)?.[0].replace(/\t/g,'    ').length||0;
  if(indentation<=base)break;
  last=i;
  const opened=fenceOpen(trimmed);
  if(opened)fence=opened;
 }
 return {start:first.start,end:lines[last].end,text:text.slice(first.start,lines[last].end),lastLine:last};
}
export function taskInlineContent(text:string):string {
 const clean=text.replace(idComment,'').replace(recurrenceSeriesComment,'').replace(focusComment,'').replace(pinComment,'').replace(createdComment,'').replace(spentComment,'').replace(/\s+\^[a-zA-Z0-9-]+\s*$/,'').trim();
 return stripRecurrence(clean).replace(priorityToken,'').replace(scheduledToken,'').replace(dueToken,'').replace(otherDates,'').trim();
}
export function taskMetadata(text:string,row:TaskRecord):TaskMetadata {
 const stamp=[...row.text.matchAll(createdComment)][0]?.[1];const recordedAt=stamp&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(stamp)&&Number.isFinite(Date.parse(stamp))&&new Date(stamp).toISOString()===stamp?stamp:undefined;
 const focused=!!row.text.match(focusComment);const pinned=!!row.text.match(pinComment);
 const recurrenceSeriesId=[...row.text.matchAll(recurrenceSeriesComment)][0]?.[1];
 const spent=parseTaskSpent(row.text);const spentMinutes=spent?.total??0;
 const clean=row.text.replace(idComment,'').replace(recurrenceSeriesComment,'').replace(focusComment,'').replace(pinComment,'').replace(createdComment,'').replace(spentComment,'').replace(/\s+\^[a-zA-Z0-9-]+\s*$/,'').trim();
 const markers=[...clean.matchAll(priorityToken)];const priority=(Object.keys(priorities) as Priority[]).find(key=>priorities[key].mark===markers[0]?.[1])||'normal';
 const scheduledMatches=[...clean.matchAll(/[⏳⌛]\uFE0F?\s*(\d{4}-\d{2}-\d{2})/gu)];
 const scheduled=scheduledMatches[0]?.[1]||'';
 const date=clean.match(/[📅📆🗓]\uFE0F?\s*(\d{4}-\d{2}-\d{2})/u)?.[1]||'';
 const completedRaw=clean.match(/✅\uFE0F?\s*(\d{4}-\d{2}-\d{2})/u)?.[1]||'';const completed=calendarDay(completedRaw)?completedRaw:'';
 const cancelledRaw=clean.match(/❌\uFE0F?\s*(\d{4}-\d{2}-\d{2})/u)?.[1]||'';const cancelled=calendarDay(cancelledRaw)?cancelledRaw:'';
 const pausedRaw=clean.match(/⏸\uFE0F?\s*(\d{4}-\d{2}-\d{2})/u)?.[1]||'';const paused=calendarDay(pausedRaw)?pausedRaw:'';
 const recurrence=extractRecurrenceRaw(clean);
 const recurrenceRule=recurrence?parseRecurrenceRule(recurrence)??undefined:undefined;
 let title=stripRecurrence(clean).replace(priorityToken,' ').replace(scheduledToken,'').replace(dueToken,'').replace(otherDates,'').trim();let reference='';
 const external=title.match(/^\[(.*?)\]\(<?(https?:\/\/.*?)>?\)$/i);const wiki=title.match(/^\[\[([^|\]]+)(?:\|([^\]]+))?\]\]$/);
 if(external){reference=external[2];title=external[1];}else if(wiki){reference='[['+wiki[1]+']]';title=wiki[2]||wiki[1].split('/').pop()!;}
 const lines=markdownLines(text);const indentation=(row.raw.match(/^\s*/)?.[0]||'')+'  ';const noteLines:number[]=[];const parts:string[]=[];
 for(let i=row.line+1;i<lines.length;i++){const line=lines[i];if(!line.active||!line.text.startsWith(indentation+'>'))break;const value=line.text.slice(indentation.length);if(!/^>(?: |$)/.test(value))break;noteLines.push(i);parts.push(value.replace(/^> ?/,''));}
 const metadataProblem=markers.length>1||[...clean.matchAll(/[📅📆🗓]\uFE0F?\s*\d{4}-\d{2}-\d{2}/gu)].length>1?'优先级或截止日期标记重复，请在原日记中处理':scheduledMatches.length>1?'计划日期标记重复，请在原日记中处理':undefined;
 return {title,reference,priority,due:date,scheduled,note:parts.join('\n'),noteLines,invalidDate:!!date&&!calendarDay(date),invalidScheduled:!!scheduled&&!calendarDay(scheduled),completed,cancelled,paused,metadataProblem,focused,pinned,recordedAt,...(spent?{spent}:{}),spentMinutes,...(recurrence?{recurrence}:{}),...(recurrenceRule?{recurrenceRule}:{}),...(recurrenceSeriesId?{recurrenceSeriesId}:{})};
}
export function composeTask(row:TaskRecord,details:TaskDetails,referenceContent:string):string {
 const block=row.raw.match(/\s+\^[a-zA-Z0-9-]+\s*$/)?.[0]||'';const marker=row.raw.match(idComment)?.[0];if(!marker)throw Error('Missing task ID');
 const prefix=row.raw.match(/^(\s*(?:[-+*]|\d+[.)])\s+\[[^\]]\]\s+)/)?.[0];if(!prefix)throw Error('Invalid task');
 const retained=row.text.replace(idComment,'').match(otherDates)||[];
 const focused=details.focused??!!row.text.match(focusComment);
 const pinned=details.pinned??!!row.text.match(pinComment);
 const recText=details.recurrence!==undefined?details.recurrence.trim():extractRecurrenceRaw(row.text.replace(idComment,''));
 const recMark=recText?' 🔁 '+recText:'';
 const scheduled=details.scheduled!==undefined?details.scheduled:(row.text.match(/[⏳⌛]\uFE0F?\s*(\d{4}-\d{2}-\d{2})/u)?.[1]||'');
 const series=row.text.match(recurrenceSeriesComment)?.[0];
 const spentMark=details.spent!==undefined?formatTaskSpentComment(details.spent):(row.text.match(spentComment)||[]).join(' ');
 return normalizeTaskLine(prefix+referenceContent+retained.join('')+(details.priority!=='normal'?' '+priorities[details.priority].mark:'')+recMark+(scheduled?' ⏳ '+scheduled:'')+(details.due?' 📅 '+details.due:'')+(focused?' '+FOCUS_MARK:'')+(pinned?' '+PIN_MARK:'')+(row.text.match(createdComment)||[]).map(mark=>' '+mark).join('')+(spentMark?' '+spentMark:'')+(series?' '+series:'')+' '+marker+block);
}

export function missingIdInsertions(text:string,id:()=>string,existing:Iterable<string>=[],workbenchHeading='工作台'):{line:number;ch:number;text:string}[]{
 const lines=markdownLines(text);const roots=lines.filter(row=>row.heading?.level===2&&row.heading.text===workbenchHeading);if(roots.length!==1)return [];
 const root=roots[0];const end=lines.find(row=>row.start>root.start&&row.heading&&row.heading.level<=2)?.start??text.length;
 const sections=lines.filter(row=>row.start>root.start&&row.start<end&&row.heading?.level===3&&isManagedSection(row.heading.text));
 const duplicate=sections.some(row=>sections.filter(other=>other.heading!.text===row.heading!.text).length>1);if(duplicate)return [];
 const used=new Set([...existing,...[...text.matchAll(/<!--\s*wb:id=([a-zA-Z0-9_-]{1,100})\s*-->/g)].map(m=>m[1])]);const edits:{line:number;ch:number;text:string}[]=[];let section='';
 const stack:{indent:number}[]=[];
 for(const row of lines){if(row.start<=root.start||row.start>=end)continue;if(row.heading){section=row.heading.level===3&&sections.includes(row)?row.heading.text:'';stack.length=0;continue;}if(!row.active||!section)continue;
  const task=row.text.match(/^([ \t]*)(?:[-+*]|\d+[.)])\s+\[([ /xX=-])\]\s+(.+?)\s*$/);if(!task){if(row.text.trim()&&!/^\s/.test(row.text))stack.length=0;continue;}
  const indentation=task[1].replace(/\t/g,'    ').length;while(stack.length&&indentation<=stack.at(-1)!.indent)stack.pop();const depth=stack.length+1;stack.push({indent:indentation});
  if(depth>3||(depth===1&&indentation>0))continue;
  if(/wb:id=/.test(row.text)||!task[3].trim())continue;
  if(/🔁|🔂|♻/u.test(task[3])&&!parseRecurrenceRule(extractRecurrenceRaw(task[3])))continue;
  let value='';for(let attempt=0;attempt<5;attempt++){const candidate=id();if(/^[a-zA-Z0-9_-]{1,100}$/.test(candidate)&&!used.has(candidate)){value=candidate;break;}}if(!value)throw Error('ID generation failed');used.add(value);
  const {end:tail,fields}=taskLineFields(row.text);
  const ch=fields.find(field=>field.kind==='native')?.start??tail;
  const separator=ch<tail&&!/\s/u.test(row.text[ch])?' ':'';
  edits.push({line:row.line,ch,text:` <!-- wb:id=${value} -->${separator}`});
 }return edits;
}

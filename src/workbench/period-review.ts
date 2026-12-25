import { calendarDay } from '../calendar';
import type { HomeDataService } from '../data-service';
import type { RecordEntry } from '../record-service';
import { recordTopics } from '../record-topics';
import { goalRangeMetricStats } from './goal-checkins';
import { evaluateGoalPlan } from './goal-reviews';
import { taskKey, type LongTermGoal } from './long-term-goals';
import { formatSpentDuration } from './metadata';
import type { WorkbenchRecord } from './parse';
import { dailyTaskSummary, weekStartOf } from './query';
import { staleTasks, taskOriginDate, type StaleTaskItem } from './triage';
import { walk } from './tree';

export type ReviewPeriod='week'|'month'|'year';
export type ReviewModalMode='daily'|'weekly'|'monthly'|'yearly';

export interface PeriodBounds {
 period:ReviewPeriod;
 anchor:string;
 from:string;
 to:string;
 periodEnd:string;
 isCurrent:boolean;
 canNext:boolean;
 prevAnchor:string;
 nextAnchor:string|null;
 isoYear:number;
 isoWeek:number;
 year:number;
 month:number;
 key:string;
 label:string;
 rangeLabel:string;
}

export interface PeriodHeatmapCell {
 date:string;
 records:number;
 completed:number;
 spent?:number;
 level:0|1|2|3|4;
 future:boolean;
}

export interface PeriodSpentBucket {
 label:string;
 minutes:number;
 kind:'list'|'goal';
}

export interface PeriodMonthBucket {
 month:string;
 monthIndex:number;
 records:number;
 activeDays:number;
 completed:number;
}

export interface PeriodQuarterTopics {
 quarter:1|2|3|4;
 label:string;
 notes:[string,number][];
 tags:[string,number][];
 recordCount:number;
}

export interface PeriodGoalItem {
 goal:LongTermGoal;
 stats:ReturnType<typeof goalRangeMetricStats>;
 completed:number;
 planEvaluation?:ReturnType<typeof evaluateGoalPlan>;
}

export interface PeriodSummary {
 period:ReviewPeriod;
 bounds:PeriodBounds;
 from:string;
 to:string;
 periodEnd:string;
 isCurrent:boolean;
 completed:WorkbenchRecord[];
 completedByList:[string,number][];
 createdCount:number;
 recordCount:number;
 activeDays:number;
 totalElapsedDays:number;
 starredCount:number;
 longestActiveWeekStreak:number;
 longestActiveDayStreak:number;
 spentMinutes:number;
 spentDays:number;
 spentBySource:PeriodSpentBucket[];
 heatmap:PeriodHeatmapCell[];
 monthlyBreakdown:PeriodMonthBucket[];
 topTags:[string,number][];
 topNotes:[string,number][];
 topicEvolution:PeriodQuarterTopics[];
 highlightRecords:RecordEntry[];
 goals:PeriodGoalItem[];
 achievedMilestones:LongTermGoal[];
 pendingFocus:WorkbenchRecord[];
 stale:StaleTaskItem[];
}

const pad2=(n:number)=>String(n).padStart(2,'0');

function parseUtcDay(date:string):number {
 const [y,m,d]=date.split('-').map(Number);
 return Date.UTC(y,m-1,d);
}

function formatUtcDay(ms:number):string {
 const d=new Date(ms);
 return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth()+1)}-${pad2(d.getUTCDate())}`;
}

export function shiftIsoDate(date:string,days:number):string {
 return formatUtcDay(parseUtcDay(date)+days*86400000);
}

function daysBetweenInclusive(from:string,to:string):number {
 if(to<from)return 0;
 return Math.round((parseUtcDay(to)-parseUtcDay(from))/86400000)+1;
}

function lastDayOfMonth(year:number,month:number):string {
 return formatUtcDay(Date.UTC(year,month,0));
}

function isoWeekInfo(date:string):{isoYear:number;isoWeek:number} {
 const [y,m,d]=date.split('-').map(Number);
 const target=new Date(Date.UTC(y,m-1,d));
 const dayNum=(target.getUTCDay()+6)%7;
 target.setUTCDate(target.getUTCDate()-dayNum+3);
 const isoYear=target.getUTCFullYear();
 const firstThursday=new Date(Date.UTC(isoYear,0,4));
 const firstDayNum=(firstThursday.getUTCDay()+6)%7;
 firstThursday.setUTCDate(firstThursday.getUTCDate()-firstDayNum+3);
 const isoWeek=1+Math.round((target.getTime()-firstThursday.getTime())/604800000);
 return {isoYear,isoWeek};
}

function heatLevel(activity:number):0|1|2|3|4 {
 if(activity>=6)return 4;
 if(activity>=4)return 3;
 if(activity>=2)return 2;
 if(activity>=1)return 1;
 return 0;
}

export function periodBounds(period:ReviewPeriod,anchorDate:string,today:string,locale:'zh'|'en'='zh'):PeriodBounds {
 const safeToday=calendarDay(today)??today;
 const rawAnchor=calendarDay(anchorDate)??safeToday;
 const anchor=rawAnchor>safeToday?safeToday:rawAnchor;
 const {isoYear,isoWeek}=isoWeekInfo(anchor);
 const year=+anchor.slice(0,4);
 const month=+anchor.slice(5,7);
 if(period==='week'){
  const from=weekStartOf(anchor);
  const periodEnd=shiftIsoDate(from,6);
  const isCurrent=safeToday>=from&&safeToday<=periodEnd;
  const to=isCurrent?safeToday:periodEnd;
  const prevAnchor=shiftIsoDate(from,-7);
  const nextStart=shiftIsoDate(from,7);
  const canNext=!isCurrent&&nextStart<=safeToday;
  const weekInfo=isoWeekInfo(from);
  const key=`${weekInfo.isoYear}-W${pad2(weekInfo.isoWeek)}`;
  const label=isCurrent?(locale==='zh'?'本周':'This week'):(locale==='zh'?`${weekInfo.isoYear} 年第 ${weekInfo.isoWeek} 周`:`${weekInfo.isoYear} W${pad2(weekInfo.isoWeek)}`);
  return {
   period,anchor,from,to,periodEnd,isCurrent,canNext,
   prevAnchor,nextAnchor:canNext?nextStart:null,
   isoYear:weekInfo.isoYear,isoWeek:weekInfo.isoWeek,
   year:+from.slice(0,4),month:+from.slice(5,7),
   key,label,rangeLabel:`${from} ~ ${to}`,
  };
 }
 if(period==='month'){
  const from=`${year}-${pad2(month)}-01`;
  const periodEnd=lastDayOfMonth(year,month);
  const isCurrent=safeToday>=from&&safeToday<=periodEnd;
  const to=isCurrent?safeToday:periodEnd;
  const prevYear=month===1?year-1:year;
  const prevMonth=month===1?12:month-1;
  const prevAnchor=`${prevYear}-${pad2(prevMonth)}-01`;
  const nextYear=month===12?year+1:year;
  const nextMonth=month===12?1:month+1;
  const nextStart=`${nextYear}-${pad2(nextMonth)}-01`;
  const canNext=!isCurrent&&nextStart<=safeToday;
  const key=`${year}-${pad2(month)}`;
  const label=locale==='zh'?`${year} 年 ${month} 月`:`${year}-${pad2(month)}`;
  return {
   period,anchor,from,to,periodEnd,isCurrent,canNext,
   prevAnchor,nextAnchor:canNext?nextStart:null,
   isoYear,isoWeek,year,month,key,label,rangeLabel:`${from} ~ ${to}`,
  };
 }
 const from=`${year}-01-01`;
 const periodEnd=`${year}-12-31`;
 const isCurrent=safeToday>=from&&safeToday<=periodEnd;
 const to=isCurrent?safeToday:periodEnd;
 const prevAnchor=`${year-1}-01-01`;
 const nextStart=`${year+1}-01-01`;
 const canNext=!isCurrent&&nextStart<=safeToday;
 const key=String(year);
 const label=locale==='zh'?`${year} 年`:String(year);
 return {
  period,anchor,from,to,periodEnd,isCurrent,canNext,
  prevAnchor,nextAnchor:canNext?nextStart:null,
  isoYear,isoWeek,year,month,key,label,rangeLabel:`${from} ~ ${to}`,
 };
}

function longestStreaks(activeDates:ReadonlySet<string>,from:string,to:string):{dayStreak:number;weekStreak:number} {
 if(!activeDates.size||to<from)return {dayStreak:0,weekStreak:0};
 const sorted=[...activeDates].filter(d=>d>=from&&d<=to).sort();
 let dayStreak=0,curDay=0,prevDayMs:number|null=null;
 const weeks=new Set<string>();
 for(const date of sorted){
  const ms=parseUtcDay(date);
  if(prevDayMs!==null&&ms-prevDayMs===86400000)curDay++;
  else curDay=1;
  if(curDay>dayStreak)dayStreak=curDay;
  prevDayMs=ms;
  weeks.add(weekStartOf(date));
 }
 const sortedWeeks=[...weeks].sort();
 let weekStreak=0,curWeek=0,prevWeekMs:number|null=null;
 for(const wk of sortedWeeks){
  const ms=parseUtcDay(wk);
  if(prevWeekMs!==null&&ms-prevWeekMs===7*86400000)curWeek++;
  else curWeek=1;
  if(curWeek>weekStreak)weekStreak=curWeek;
  prevWeekMs=ms;
 }
 return {dayStreak,weekStreak};
}

function selectHighlights(period:ReviewPeriod,records:readonly RecordEntry[]):RecordEntry[] {
 if(period==='week'){
  return records.filter(row=>row.starred||row.text.length>=180||/^\[\[[^\]#]+#\d{2}:\d{2}/.test(row.text.trim())).slice(0,12);
 }
 const limit=period==='month'?16:24;
 const starred=records.filter(row=>row.starred);
 const fallback=records.filter(row=>!row.starred&&(row.text.length>=180||/^\[\[[^\]#]+#\d{2}:\d{2}/.test(row.text.trim())));
 const combined=period==='year'
  ?[...starred,...fallback].slice(0,limit).sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time))
  :[...starred,...fallback].slice(0,limit);
 return combined;
}

export function buildPeriodSummary(input:{
 period:ReviewPeriod;
 anchorDate:string;
 today:string;
 tasks:readonly WorkbenchRecord[];
 records:readonly RecordEntry[];
 goals:readonly LongTermGoal[];
 staleDays:number;
 data:HomeDataService;
 locale?:'zh'|'en';
}):PeriodSummary {
 const {period,today,tasks,records,goals,staleDays,data}=input;
 const locale=input.locale??'zh';
 const bounds=periodBounds(period,input.anchorDate,today,locale);
 const {from,to,periodEnd,isCurrent}=bounds;
 const completed:WorkbenchRecord[]=[];
 const byList=new Map<string,number>();
 const completedByDate=new Map<string,number>();
 const spentByDate=new Map<string,number>();
 const spentSourceMap=new Map<string,PeriodSpentBucket>();
 const seenSpentKeys=new Set<string>();
 let spentTotal=0;
 let createdCount=0;
 const collectSpent=(row:WorkbenchRecord,sourceKey:string,sourceLabel:string,kind:'list'|'goal')=>{
  if(row.depth>3||row.problem||!row.spent)return;
  const key=taskKey(row);
  if(seenSpentKeys.has(key))return;
  seenSpentKeys.add(key);
  for(const [date,mins] of Object.entries(row.spent.byDate)){
   if(date<from||date>to||mins<=0)continue;
   spentTotal+=mins;
   spentByDate.set(date,(spentByDate.get(date)??0)+mins);
   const existing=spentSourceMap.get(sourceKey);
   if(existing)existing.minutes+=mins;
   else spentSourceMap.set(sourceKey,{label:sourceLabel,minutes:mins,kind});
  }
 };
 for(const root of tasks){
  for(const row of walk(root)){
   if(row.depth>3||row.problem)continue;
   if(row.state==='done'&&row.completed&&row.completed>=from&&row.completed<=to){
    completed.push(row);
    byList.set(row.list,(byList.get(row.list)??0)+1);
    completedByDate.set(row.completed,(completedByDate.get(row.completed)??0)+1);
   }
   if(data.allowed(row.path))collectSpent(row,'list:'+row.list,row.list,'list');
   const origin=taskOriginDate(row);
   if(origin&&origin>=from&&origin<=to)createdCount++;
  }
 }
 for(const goal of goals){
  if(goal.status==='invalid'||!goal.tasks?.length||!data.allowed(goal.path))continue;
  for(const root of goal.tasks){
   for(const row of walk(root)){
    collectSpent(row,'goal:'+goal.path,goal.title,'goal');
   }
  }
 }
 completed.sort((a,b)=>b.completed.localeCompare(a.completed)||a.title.localeCompare(b.title,'zh-CN'));

 const periodRecords:RecordEntry[]=[];
 const recordsByDate=new Map<string,number>();
 const activeDateSet=new Set<string>();
 let starredCount=0;
 for(const row of records){
  if(row.date<from||row.date>to||!data.allowed(row.path))continue;
  periodRecords.push(row);
  recordsByDate.set(row.date,(recordsByDate.get(row.date)??0)+1);
  activeDateSet.add(row.date);
  if(row.starred)starredCount++;
 }

 const totalElapsedDays=daysBetweenInclusive(from,to);
 const streaks=longestStreaks(activeDateSet,from,to);
 const topicLimit=period==='week'?5:period==='month'?8:10;
 const topics=recordTopics(periodRecords,data);

 const heatmap:PeriodHeatmapCell[]=[];
 const endMs=parseUtcDay(periodEnd);
 for(let ms=parseUtcDay(from);ms<=endMs;ms+=86400000){
  const date=formatUtcDay(ms);
  const future=date>to;
  const recCount=future?0:(recordsByDate.get(date)??0);
  const compCount=future?0:(completedByDate.get(date)??0);
  const daySpent=future?0:(spentByDate.get(date)??0);
  heatmap.push({
   date,
   records:recCount,
   completed:compCount,
   ...(daySpent?{spent:daySpent}:{}),
   level:future?0:heatLevel(recCount+compCount+(daySpent>0&&recCount+compCount===0?1:0)),
   future,
  });
 }

 const monthlyBreakdown:PeriodMonthBucket[]=[];
 if(period==='year'||period==='month'){
  const months=period==='year'?[1,2,3,4,5,6,7,8,9,10,11,12]:[bounds.month];
  const monthRecs=new Map<number,number>();
  const monthActive=new Map<number,Set<string>>();
  const monthDone=new Map<number,number>();
  for(const row of periodRecords){
   const m=+row.date.slice(5,7);
   monthRecs.set(m,(monthRecs.get(m)??0)+1);
   let set=monthActive.get(m);
   if(!set){set=new Set<string>();monthActive.set(m,set);}
   set.add(row.date);
  }
  for(const row of completed){
   const m=+row.completed.slice(5,7);
   monthDone.set(m,(monthDone.get(m)??0)+1);
  }
  for(const m of months){
   monthlyBreakdown.push({
    month:`${bounds.year}-${pad2(m)}`,
    monthIndex:m,
    records:monthRecs.get(m)??0,
    activeDays:monthActive.get(m)?.size??0,
    completed:monthDone.get(m)??0,
   });
  }
 }

 const topicEvolution:PeriodQuarterTopics[]=[];
 if(period==='year'){
  const quarterRecs:RecordEntry[][]=[[],[],[],[]];
  for(const row of periodRecords){
   const m=+row.date.slice(5,7);
   const q=Math.min(3,Math.floor((m-1)/3));
   quarterRecs[q].push(row);
  }
  for(let q=0;q<4;q++){
   const qRows=quarterRecs[q];
   const qTopics=qRows.length?recordTopics(qRows,data):{notes:[],tags:[]};
   topicEvolution.push({
    quarter:(q+1) as 1|2|3|4,
    label:`Q${q+1}`,
    notes:qTopics.notes.slice(0,3),
    tags:qTopics.tags.slice(0,3),
    recordCount:qRows.length,
   });
  }
 }

 const goalItems:PeriodGoalItem[]=[];
 const achievedMilestones:LongTermGoal[]=[];
 for(const goal of goals){
  if(goal.status==='invalid')continue;
  if(goal.status==='completed'&&goal.closedOn&&goal.closedOn>=from&&goal.closedOn<=to){
   achievedMilestones.push(goal);
  }
  if(period==='week'&&isCurrent&&goal.status!=='active')continue;
  const stats=goalRangeMetricStats(goal.checkins,from,to,goal.metric);
  const doneCount=goal.completedDates.filter(d=>d>=from&&d<=to).length;
  if(!stats.count&&!doneCount)continue;
  const planEvaluation=period!=='year'&&goal.plan
   ?evaluateGoalPlan(goal.checkins,goal.plan,{from,to:periodEnd,kind:period},goal.metric,today)
   :undefined;
  goalItems.push({goal,stats,completed:doneCount,...(planEvaluation?{planEvaluation}:{})});
 }
 achievedMilestones.sort((a,b)=>(b.closedOn??'').localeCompare(a.closedOn??'')||a.title.localeCompare(b.title,'zh-CN'));

 const pendingFocus=period==='week'&&isCurrent?dailyTaskSummary([...tasks],today).focus:[];
 const stale=period==='week'&&isCurrent?staleTasks(tasks,today,staleDays):[];

 return {
  period,bounds,from,to,periodEnd,isCurrent,
  completed,
  completedByList:[...byList.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh-CN')),
  createdCount,
  recordCount:periodRecords.length,
  activeDays:activeDateSet.size,
  totalElapsedDays,
  starredCount,
  longestActiveWeekStreak:streaks.weekStreak,
  longestActiveDayStreak:streaks.dayStreak,
  spentMinutes:spentTotal,
  spentDays:spentByDate.size,
  spentBySource:[...spentSourceMap.values()].sort((a,b)=>b.minutes-a.minutes||a.label.localeCompare(b.label,'zh-CN')),
  heatmap,
  monthlyBreakdown,
  topTags:topics.tags.slice(0,topicLimit),
  topNotes:topics.notes.slice(0,topicLimit),
  topicEvolution,
  highlightRecords:selectHighlights(period,periodRecords),
  goals:goalItems,
  achievedMilestones,
  pendingFocus,
  stale,
 };
}

export function formatPeriodMarkdown(
 summary:PeriodSummary,
 display:(row:WorkbenchRecord)=>string,
 options?:{forSection?:boolean;locale?:'zh'|'en';goalLines?:readonly {title:string;summary:string}[];includeHighlights?:boolean}
):string {
 const locale=options?.locale??'zh';
 const hTop=options?.forSection?'###':'##';
 const hSub=options?.forSection?'####':'###';
 const title=summary.period==='week'
  ?(summary.isCurrent
   ?(locale==='zh'?`本周复盘（${summary.from} ~ ${summary.to}）`:`Weekly review (${summary.from} ~ ${summary.to})`)
   :(locale==='zh'?`周复盘 · ${summary.bounds.key}（${summary.from} ~ ${summary.to}）`:`Weekly review · ${summary.bounds.key} (${summary.from} ~ ${summary.to})`))
  :summary.period==='month'
   ?(locale==='zh'?`月度回望 · ${summary.bounds.label}（${summary.from} ~ ${summary.to}）`:`Monthly review · ${summary.bounds.label} (${summary.from} ~ ${summary.to})`)
   :(locale==='zh'?`年度回望 · ${summary.bounds.label}（${summary.from} ~ ${summary.to}）`:`Yearly review · ${summary.bounds.label} (${summary.from} ~ ${summary.to})`);
 const lines:string[]=[
  `${hTop} ${title}`,
  '',
  locale==='zh'
   ?`- 完成任务：${summary.completed.length} 项（新增 ${summary.createdCount} 项）`
   :`- Completed tasks: ${summary.completed.length} (added ${summary.createdCount})`,
  locale==='zh'
   ?`- 记录输出：${summary.recordCount} 条（活跃 ${summary.activeDays} 天${summary.starredCount?` · 星标 ${summary.starredCount} 条`:''}）`
   :`- Records: ${summary.recordCount} (${summary.activeDays} active days${summary.starredCount?` · ${summary.starredCount} starred`:''})`,
 ];
 if(summary.spentMinutes>0){
  lines.push(locale==='zh'
   ?`- 专注投入：${formatSpentDuration(summary.spentMinutes,'zh')}（${summary.spentDays} 天）`
   :`- Focus time: ${formatSpentDuration(summary.spentMinutes,'en')} (${summary.spentDays} days)`);
 }
 if(summary.spentBySource.length){
  lines.push((locale==='zh'?'- 专注去向：':'- Focus breakdown: ')+summary.spentBySource.map(b=>`${b.label} ${formatSpentDuration(b.minutes,locale,true)}`).join(' / '));
 }
 if(summary.period==='year'){
  lines.push(locale==='zh'
   ?`- 连续节奏：最长连续活跃 ${summary.longestActiveWeekStreak} 周（${summary.longestActiveDayStreak} 天）`
   :`- Streaks: longest ${summary.longestActiveWeekStreak} active weeks (${summary.longestActiveDayStreak} days)`);
 }
 if(summary.completedByList.length){
  lines.push((locale==='zh'?'- 清单分布：':'- Lists: ')+summary.completedByList.map(([list,n])=>`${list} ${n}`).join(' / '));
 }
 if(summary.topNotes.length){
  lines.push((locale==='zh'?'- 高频思考：':'- Top notes: ')+summary.topNotes.map(([path,n])=>`[[${path.replace(/\.md$/i,'').split('/').pop()}]] (${n})`).join(locale==='zh'?'、':', '));
 }
 if(summary.topTags.length){
  lines.push((locale==='zh'?'- 高频标签：':'- Top tags: ')+summary.topTags.map(([tag,n])=>`${tag} (${n})`).join(locale==='zh'?'、':', '));
 }
 if(summary.achievedMilestones.length){
  lines.push('',`${hSub} ${locale==='zh'?'已达成目标里程碑':'Achieved milestones'}`);
  for(const goal of summary.achievedMilestones){
   lines.push(`- [[${goal.title}]]${goal.closedOn?' ('+goal.closedOn+')':''}`);
  }
 }
 if(options?.goalLines?.length){
  const heading=summary.period==='week'
   ?(locale==='zh'?'长期目标本周投入':'Long-term goals')
   :summary.period==='month'
    ?(locale==='zh'?'长期目标月度投入':'Monthly goal effort')
    :(locale==='zh'?'长期目标年度投入':'Yearly goal effort');
  lines.push('',`${hSub} ${heading}`);
  for(const item of options.goalLines)lines.push(`- ${item.title} · ${item.summary}`);
 }
 if(summary.completed.length){
  const cap=summary.period==='week'?summary.completed.length:30;
  const shown=summary.completed.slice(0,cap);
  const label=summary.period==='week'&&summary.isCurrent
   ?(locale==='zh'?'本周已完成':'Completed this week')
   :(locale==='zh'?'已完成任务':'Completed tasks');
  lines.push('',`${hSub} ${label}`);
  for(const row of shown)lines.push(`- [x] ${display(row)}（${row.list}）`);
  if(summary.completed.length>shown.length){
   lines.push(locale==='zh'?`- ……另有 ${summary.completed.length-shown.length} 项已完成任务`:`- ...and ${summary.completed.length-shown.length} more completed tasks`);
  }
 }
 if(options?.includeHighlights!==false&&summary.period!=='week'&&summary.highlightRecords.length){
  const label=summary.period==='year'
   ?(locale==='zh'?'年度高光记录':'Yearly highlights')
   :(locale==='zh'?'本月精选记录':'Monthly highlights');
  lines.push('',`${hSub} ${label}`);
  for(const rec of summary.highlightRecords.slice(0,12)){
   const firstLine=rec.text.replace(/\r?\n/g,' ').trim();
   const excerpt=firstLine.length>120?firstLine.slice(0,120)+'…':firstLine;
   lines.push(`- ${rec.date} ${rec.time.slice(0,5)} ${excerpt}`);
  }
 }
 if(summary.period==='week'&&summary.isCurrent&&summary.pendingFocus.length){
  lines.push('',`${hSub} ${locale==='zh'?'下周待续聚焦':'Carry-over focus'}`);
  for(const row of summary.pendingFocus)lines.push(`- [ ] ${display(row)}（${row.list}）`);
 }
 return lines.join('\n')+'\n';
}

import { calendarDay, localCalendarDate } from '../calendar';
import type { HomeDataService } from '../data-service';
import type { RecordEntry } from '../record-service';
import { recordTopics } from '../record-topics';
import type { WorkbenchRecord } from './parse';
import { dailyTaskSummary, weekStartOf } from './query';
import { walk } from './tree';

export interface StaleTaskItem { row:WorkbenchRecord; ageDays:number }

function isoDayDiff(from:string,to:string):number {
 return Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000);
}

export function taskOriginDate(row:Pick<WorkbenchRecord,'recordedAt'|'path'|'text'>):string|null {
 if(row.recordedAt){
  if(row.recordedAt.includes('T')){
   const parsed=Date.parse(row.recordedAt);
   if(Number.isFinite(parsed)){
    const local=calendarDay(localCalendarDate(parsed));
    if(local)return local;
   }
  }
  const iso=row.recordedAt.slice(0,10);
  if(calendarDay(iso))return iso;
 }
 const created=row.text.match(/➕\uFE0F?\s*(\d{4}-\d{2}-\d{2})/u)?.[1];
 if(created&&calendarDay(created))return created;
 const fromPath=row.path.match(/(\d{4}-\d{2}-\d{2})/)?.[1];
 if(fromPath&&calendarDay(fromPath))return fromPath;
 return null;
}

export function taskAgeDays(row:Pick<WorkbenchRecord,'recordedAt'|'path'|'text'>,today:string):number|null {
 const origin=taskOriginDate(row);
 if(!origin||!calendarDay(today))return null;
 return Math.max(0,isoDayDiff(origin,today));
}

export function staleTasks(items:readonly WorkbenchRecord[],today:string,staleDays:number):StaleTaskItem[] {
 if(staleDays<=0||!calendarDay(today))return [];
 const found:StaleTaskItem[]=[];
 for(const root of items){
  for(const row of walk(root)){
   if(row.depth>3||row.problem||row.state!=='pending'||row.due||row.scheduled||row.focused)continue;
   const age=taskAgeDays(row,today);
   if(age!==null&&age>=staleDays)found.push({row,ageDays:age});
  }
 }
 return found.sort((a,b)=>b.ageDays-a.ageDays||a.row.path.localeCompare(b.row.path)||a.row.line-b.row.line);
}

export interface WeeklySummary {
 from:string;
 to:string;
 completed:WorkbenchRecord[];
 completedByList:[string,number][];
 createdCount:number;
 recordCount:number;
 activeDays:number;
 topTags:[string,number][];
 topNotes:[string,number][];
 highlightRecords:RecordEntry[];
 pendingFocus:WorkbenchRecord[];
 stale:StaleTaskItem[];
}

export function buildWeeklySummary(
 tasks:readonly WorkbenchRecord[],
 records:readonly RecordEntry[],
 today:string,
 staleDays:number,
 data:HomeDataService
):WeeklySummary {
 const from=weekStartOf(today);
 const to=today;
 const completed:WorkbenchRecord[]=[];
 const byList=new Map<string,number>();
 let createdCount=0;
 for(const root of tasks){
  for(const row of walk(root)){
   if(row.depth>3||row.problem)continue;
   if(row.state==='done'&&row.completed&&row.completed>=from&&row.completed<=to){
    completed.push(row);
    byList.set(row.list,(byList.get(row.list)??0)+1);
   }
   const origin=taskOriginDate(row);
   if(origin&&origin>=from&&origin<=to)createdCount++;
  }
 }
 completed.sort((a,b)=>b.completed.localeCompare(a.completed)||a.title.localeCompare(b.title,'zh-CN'));
 const weekRecords=records.filter(row=>row.date>=from&&row.date<=to&&data.allowed(row.path));
 const activeDays=new Set(weekRecords.map(row=>row.date)).size;
 const topics=recordTopics(weekRecords,data);
 const highlightRecords=weekRecords.filter(row=>row.starred||row.text.length>=180||/^\[\[[^\]#]+#\d{2}:\d{2}/.test(row.text.trim())).slice(0,12);
 const daily=dailyTaskSummary([...tasks],today);
 const stale=staleTasks(tasks,today,staleDays);
 return {
  from,to,completed,
  completedByList:[...byList.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh-CN')),
  createdCount,
  recordCount:weekRecords.length,
  activeDays,
  topTags:topics.tags.slice(0,5),
  topNotes:topics.notes.slice(0,5),
  highlightRecords,
  pendingFocus:daily.focus,
  stale,
 };
}

export function formatWeeklyMarkdown(summary:WeeklySummary,display:(row:WorkbenchRecord)=>string):string {
 const lines:string[]=[
  `## 本周复盘（${summary.from} ~ ${summary.to}）`,
  '',
  `- 完成任务：${summary.completed.length} 项（新增 ${summary.createdCount} 项）`,
  `- 记录输出：${summary.recordCount} 条（活跃 ${summary.activeDays} 天）`,
 ];
 if(summary.completedByList.length){
  lines.push(`- 清单分布：${summary.completedByList.map(([list,n])=>`${list} ${n}`).join(' / ')}`);
 }
 if(summary.topNotes.length){
  lines.push(`- 高频思考：${summary.topNotes.map(([path,n])=>`[[${path.replace(/\.md$/i,'').split('/').pop()}]] (${n})`).join('、')}`);
 }
 if(summary.topTags.length){
  lines.push(`- 高频标签：${summary.topTags.map(([tag,n])=>`${tag} (${n})`).join('、')}`);
 }
 if(summary.completed.length){
  lines.push('','### 本周已完成');
  for(const row of summary.completed)lines.push(`- [x] ${display(row)}（${row.list}）`);
 }
 if(summary.pendingFocus.length){
  lines.push('','### 下周待续聚焦');
  for(const row of summary.pendingFocus)lines.push(`- [ ] ${display(row)}（${row.list}）`);
 }
 return lines.join('\n')+'\n';
}

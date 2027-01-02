import { ANNOTATION_KIND_META, type NoteAnnotationDigest } from '../note-annotations';
import { parseAnnotationLink, type RecordEntry } from '../record-service';
import type { GoalRange, goalMetricStats } from '../workbench/goal-checkins';
import type { LongTermGoal } from '../workbench/long-term-goals';
import { formatSpentDuration } from '../workbench/metadata';
import type { WorkbenchRecord } from '../workbench/parse';
import type { PeriodSummary } from '../workbench/period-review';
import { shareContent, type Block, type ShareHeatmapCell, type ShareMetric } from './content';

export interface CustomShareSpec {
 path:string;
 title:string;
 blocks:Block[];
 annotation?:boolean;
 headerLabel?:string;
 reflectionPlaceholder?:string;
 recordSensitive:boolean;
}

const WEEKDAY_LABELS_ZH=['一','二','三','四','五','六','日'] as const;
const WEEKDAY_LABELS_EN=['M','T','W','T','F','S','S'] as const;

function formatMetricValue(value:number,unit:string):string {
 return Number(value.toPrecision(12))+' '+unit;
}

function leadWeekday(date:string):number {
 return (new Date(Date.parse(date+'T00:00:00Z')).getUTCDay()+6)%7;
}

function transposeYearlyHeatmap(summary:PeriodSummary):{cells:ShareHeatmapCell[];columns:number}{
 const lead=leadWeekday(summary.from);
 const linear:ShareHeatmapCell[]=[];
 for(let i=0;i<lead;i++)linear.push({level:0,pad:true});
 for(const cell of summary.heatmap)linear.push({level:cell.level,future:cell.future});
 const columns=Math.max(1,Math.ceil(linear.length/7));
 const grid:ShareHeatmapCell[]=[];
 for(let r=0;r<7;r++){
  for(let c=0;c<columns;c++){
   grid.push(linear[c*7+r]??{level:0,pad:true});
  }
 }
 return {cells:grid,columns};
}

export function buildPeriodShareCard(
 summary:PeriodSummary,
 options:{path:string;locale?:'zh'|'en';goalLines?:readonly {title:string;summary:string}[];display?:(row:WorkbenchRecord)=>string}
):CustomShareSpec {
 const locale=options.locale??'zh';
 const zh=locale==='zh';
 const title=summary.period==='week'
  ?(summary.isCurrent?(zh?'本周复盘':'Weekly Review'):(zh?summary.bounds.label+'\n周复盘':summary.bounds.label+'\nWeekly Review'))
  :summary.period==='month'
   ?(zh?summary.bounds.label+'\n月度回望':summary.bounds.label+'\nMonthly Review')
   :(zh?summary.bounds.label+'\n年度回望':summary.bounds.label+'\nYearly Review');
 const blocks:Block[]=[
  {kind:'quote',runs:[{text:summary.from+' ~ '+summary.to}]},
 ];
 const metrics:ShareMetric[]=summary.period==='year'
  ?[
   {label:zh?'总记录':'Records',value:String(summary.recordCount),sub:summary.starredCount?(zh?'星标 '+summary.starredCount:summary.starredCount+' starred'):undefined},
   {label:zh?'活跃天数':'Active days',value:String(summary.activeDays),sub:'/ '+summary.totalElapsedDays+(zh?' 天':' d')},
   {label:zh?'完成任务':'Completed',value:String(summary.completed.length),sub:zh?'新增 '+summary.createdCount:'Added '+summary.createdCount},
   {label:zh?'最长连续周':'Streak',value:summary.longestActiveWeekStreak+(zh?' 周':'w'),sub:summary.longestActiveDayStreak+(zh?' 天':' d')},
  ]
  :[
   {label:zh?'完成任务':'Completed',value:String(summary.completed.length),sub:zh?'新增 '+summary.createdCount:'Added '+summary.createdCount},
   {label:zh?'记录输出':'Records',value:String(summary.recordCount),sub:summary.starredCount?(zh?'星标 '+summary.starredCount:summary.starredCount+' starred'):undefined},
   {label:zh?'活跃天数':'Active days',value:String(summary.activeDays),sub:'/ '+summary.totalElapsedDays+(zh?' 天':' d')},
   {label:zh?'达成里程碑':'Milestones',value:String(summary.achievedMilestones.length),sub:summary.goals.length?(zh?'投入目标 '+summary.goals.length:summary.goals.length+' goals'):undefined},
  ];
 blocks.push({kind:'metrics',runs:[],metrics});

 if(summary.period==='week'){
  const labels=zh?WEEKDAY_LABELS_ZH:WEEKDAY_LABELS_EN;
  blocks.push({
   kind:'visual',runs:[],
   visual:{
    kind:'bars',
    caption:zh?'本周每天动态（记录 + 完成）':'Daily activity (records + completed)',
    items:summary.heatmap.slice(0,7).map((cell,idx)=>({label:labels[idx]??cell.date.slice(8),value:cell.future?0:cell.records+cell.completed})),
   },
  });
 }else if(summary.period==='month'){
  const lead=leadWeekday(summary.from);
  const cells:ShareHeatmapCell[]=[];
  for(let i=0;i<lead;i++)cells.push({level:0,pad:true});
  for(const cell of summary.heatmap)cells.push({level:cell.level,future:cell.future});
  blocks.push({
   kind:'visual',runs:[],
   visual:{kind:'heatmap',columns:7,caption:zh?'当月热力日历':'Monthly activity heatmap',cells},
  });
 }else{
  blocks.push({
   kind:'visual',runs:[],
   visual:{
    kind:'bars',
    caption:zh?'12 个月节奏':'Monthly rhythm',
    items:summary.monthlyBreakdown.map(bucket=>({label:String(bucket.monthIndex),value:bucket.records+bucket.completed})),
   },
  });
  const heat=transposeYearlyHeatmap(summary);
  blocks.push({
   kind:'visual',runs:[],
   visual:{kind:'heatmap',columns:heat.columns,caption:zh?'全年 52 周热力图':'52-week heatmap',cells:heat.cells},
  });
 }

 if(summary.completedByList.length){
  blocks.push({
   kind:'text',
   runs:[{text:zh?'清单分布：':'Lists: ',bold:true},{text:summary.completedByList.map(([list,n])=>`${list} ${n}`).join(' / ')}],
  });
 }
 if(summary.spentMinutes>0){
  const parts=summary.spentBySource.slice(0,4).map(b=>`${b.label} ${formatSpentDuration(b.minutes,locale,true)}`).join(' / ');
  const summaryText=formatSpentDuration(summary.spentMinutes,locale)+(parts?'（'+parts+'）':'');
  blocks.push({
   kind:'text',
   runs:[{text:zh?'专注投入：':'Focus time: ',bold:true},{text:summaryText}],
  });
 }
 if(summary.topNotes.length||summary.topTags.length){
  const parts=[
   ...summary.topNotes.slice(0,5).map(([path,n])=>`${path.replace(/\.md$/i,'').split('/').pop()} (${n})`),
   ...summary.topTags.slice(0,5).map(([tag,n])=>`${tag} (${n})`),
  ];
  blocks.push({
   kind:'text',
   runs:[{text:zh?'高频主题：':'Top topics: ',bold:true},{text:parts.join(zh?'、':', ')}],
  });
 }
 if(summary.achievedMilestones.length){
  blocks.push({kind:'heading',runs:[{text:zh?'已达成里程碑':'Achieved milestones'}]});
  for(const goal of summary.achievedMilestones.slice(0,6)){
   blocks.push({kind:'text',bullet:'•',runs:[{text:goal.title+(goal.closedOn?' · '+goal.closedOn:'')}]});
  }
 }
 if(options.goalLines?.length){
  blocks.push({kind:'heading',runs:[{text:zh?'长期目标投入':'Long-term goals'}]});
  for(const item of options.goalLines.slice(0,6)){
   blocks.push({kind:'text',bullet:'•',runs:[{text:item.title,bold:true},{text:' · '+item.summary}]});
  }
 }
 if(summary.completed.length&&options.display){
  blocks.push({kind:'heading',runs:[{text:zh?'已完成精选':'Completed highlights'}]});
  for(const row of summary.completed.slice(0,6)){
   blocks.push({kind:'text',bullet:'☑',runs:[{text:options.display(row)||'未命名任务'}]});
  }
  if(summary.completed.length>6){
   blocks.push({kind:'text',runs:[{text:zh?`……另有 ${summary.completed.length-6} 项已完成任务`:`...and ${summary.completed.length-6} more completed`}]});
  }
 }
 return {
  path:options.path,
  title,
  blocks,
  annotation:false,
  headerLabel:zh?'复 盘 战 报':'R E V I E W',
  reflectionPlaceholder:zh?'写一句这个周期的感悟（选填）…':'Add a reflection for this period (optional)…',
  recordSensitive:true,
 };
}

export function buildGoalShareCard(input:{
 goal:LongTermGoal;
 range:GoalRange;
 today:string;
 stats:ReturnType<typeof goalMetricStats>;
 planText?:string;
 locale?:'zh'|'en';
}):CustomShareSpec {
 const {goal,range,stats,today}=input;
 const locale=input.locale??'zh';
 const zh=locale==='zh';
 const rangeLabel=range==='week'
  ?(zh?'本周进度':'This week')
  :range==='month'
   ?(zh?'本月进度':'This month')
   :range==='last90'
    ?(zh?'近 90 天':'Last 90 days')
    :(zh?'全部历程':'All time');
 const blocks:Block[]=[
  {kind:'quote',runs:[{text:rangeLabel+' · '+today}]},
 ];
 const metrics:ShareMetric[]=[
  {label:zh?'打卡天数':'Check-in days',value:String(stats.days)},
  {label:zh?'打卡次数':'Check-ins',value:String(stats.count)},
 ];
 if(stats.metric){
  metrics.push({
   label:stats.metric.name,
   value:stats.sum!==undefined?formatMetricValue(stats.sum,stats.metric.unit):(zh?'—':'—'),
   sub:stats.missingCount?(zh?stats.missingCount+' 次未填':stats.missingCount+' missing'):undefined,
  });
 }
 metrics.push({
  label:zh?'任务进度':'Tasks',
  value:goal.total?`${goal.done}/${goal.total}`:'0',
  sub:input.planText||undefined,
 });
 blocks.push({kind:'metrics',runs:[],metrics});

 if(range==='last90'){
  blocks.push({
   kind:'visual',runs:[],
   visual:{
    kind:'heatmap',
    columns:15,
    caption:zh?'近 90 天打卡节奏':'90-day check-in rhythm',
    cells:stats.buckets.map(b=>({level:Math.min(4,b.level) as 0|1|2|3|4})),
   },
  });
 }else{
  const shown=range==='all'?stats.buckets.slice(-12):stats.buckets;
  blocks.push({
   kind:'visual',runs:[],
   visual:{
    kind:'bars',
    caption:zh?'打卡频率趋势':'Check-in trend',
    items:shown.map((b,idx)=>({
     label:range==='month'?(idx%5===0||idx===shown.length-1?b.label:''):range==='all'?b.label.slice(5):b.label,
     value:b.count,
    })),
   },
  });
 }
 const recentNotes=goal.checkins.filter(item=>item.note.trim()).slice(0,3);
 if(recentNotes.length){
  blocks.push({kind:'heading',runs:[{text:zh?'近期打卡记录':'Recent notes'}]});
  for(const entry of recentNotes){
   blocks.push({kind:'text',bullet:'•',runs:[{text:entry.date+' ',bold:true},{text:entry.note.trim()}]});
  }
 }
 return {
  path:goal.path,
  title:goal.title,
  blocks,
  annotation:false,
  headerLabel:zh?'目 标 战 报':'G O A L',
  reflectionPlaceholder:zh?'写一句这一阶段的坚持感悟（选填）…':'Add a reflection for this goal (optional)…',
  recordSensitive:false,
 };
}

export function buildAnnotationDeckShareCard(
 digest:NoteAnnotationDigest,
 options?:{locale?:'zh'|'en'}
):CustomShareSpec {
 const locale=options?.locale??'zh';
 const zh=locale==='zh';
 const blocks:Block[]=[
  {kind:'text',runs:[{text:(zh?'出处：':'Source: ')+digest.noteTitle,bold:true},{text:` · ${digest.filteredCount} ${zh?'条批注':'annotations'}`}]},
 ];
 for(const section of digest.sections){
  if(digest.order==='document'&&section.title){
   blocks.push({kind:'heading',runs:[{text:section.title}]});
  }
  for(const item of section.items){
   blocks.push({kind:'quote',runs:[{text:item.quote}]});
   const commentRuns=[];
   if(item.kind){
    commentRuns.push({text:`【${ANNOTATION_KIND_META[item.kind][locale]}】`,mark:true,bold:true});
   }
   if(item.comment.trim()){
    commentRuns.push({text:(item.kind?' ':'')+item.comment.trim()});
   }
   if(commentRuns.length)blocks.push({kind:'text',runs:commentRuns});
   blocks.push({kind:'text',runs:[{text:item.date+' '+item.time.slice(0,5),italic:true}]});
   blocks.push({kind:'rule',runs:[]});
  }
 }
 if(blocks.at(-1)?.kind==='rule')blocks.pop();
 return {
  path:digest.notePath,
  title:digest.noteTitle,
  blocks,
  annotation:true,
  headerLabel:zh?'精 读 批 注':'R E A D I N G',
  recordSensitive:true,
 };
}

export const COLLECTION_SHARE_LIMIT=30;

export function buildRecordCollectionShareCard(
 records:readonly RecordEntry[],
 options:{path:string;title?:string;sanitize?:(row:RecordEntry)=>string;locale?:'zh'|'en'}
):CustomShareSpec {
 const locale=options.locale??'zh';
 const zh=locale==='zh';
 const capped=records.slice(0,COLLECTION_SHARE_LIMIT);
 const blocks:Block[]=[];
 capped.forEach((row,idx)=>{
  const raw=options.sanitize?options.sanitize(row):row.text;
  const parsed=shareContent(raw);
  blocks.push({kind:'heading',runs:[{text:row.date+' '+row.time.slice(0,5)}]});
  if(parsed.title)blocks.push({kind:'text',runs:[{text:parsed.title,bold:true}]});
  blocks.push(...parsed.blocks);
  if(idx<capped.length-1)blocks.push({kind:'rule',runs:[]});
 });
 if(records.length>capped.length){
  blocks.push({kind:'rule',runs:[]});
  blocks.push({kind:'text',runs:[{text:zh?`共 ${records.length} 条记录，本次合集展示前 ${capped.length} 条。`:`${records.length} records total; showing the first ${capped.length}.`}]});
 }
 return {
  path:options.path,
  title:options.title||(zh?'记录合集':'Record collection'),
  blocks,
  annotation:true,
  headerLabel:zh?'记 录 合 集':'C O L L E C T I O N',
  recordSensitive:true,
 };
}

export function buildRecordThreadShareCard(
 root:RecordEntry,
 replies:readonly RecordEntry[],
 options:{path:string;title?:string;sanitize?:(row:RecordEntry)=>string;locale?:'zh'|'en'}
):CustomShareSpec {
 const locale=options.locale??'zh';
 const zh=locale==='zh';
 const blocks:Block[]=[];
 const rootRaw=options.sanitize?options.sanitize(root):root.text;
 const rootParsed=shareContent(rootRaw);
 blocks.push({kind:'heading',runs:[{text:root.date+' '+root.time.slice(0,5)}]});
 if(rootParsed.title)blocks.push({kind:'text',runs:[{text:rootParsed.title,bold:true}]});
 blocks.push(...rootParsed.blocks);
 const capped=replies.slice(0,COLLECTION_SHARE_LIMIT-1);
 for(const reply of capped){
  blocks.push({kind:'rule',runs:[]});
  let raw=options.sanitize?options.sanitize(reply):reply.text;
  if(parseAnnotationLink(raw)){
   const cut=raw.indexOf('\n');
   raw=cut>=0?raw.slice(cut+1).trim():(zh?'仅引用':'Reference only');
  }
  const parsed=shareContent(raw);
  blocks.push({kind:'heading',runs:[{text:(zh?'↳ 追评 · ':'↳ Follow-up · ')+reply.date+' '+reply.time.slice(0,5)}]});
  if(parsed.title)blocks.push({kind:'text',runs:[{text:parsed.title,bold:true}]});
  blocks.push(...parsed.blocks);
 }
 if(replies.length>capped.length){
  blocks.push({kind:'rule',runs:[]});
  blocks.push({kind:'text',runs:[{text:zh?`共 ${replies.length} 条追评，本次展示前 ${capped.length} 条。`:`${replies.length} follow-ups total; showing the first ${capped.length}.`}]});
 }
 return {
  path:options.path,
  title:options.title||(zh?'思考演进线程':'Thought Thread'),
  blocks,
  annotation:true,
  headerLabel:zh?'思 考 线 程':'T H R E A D',
  recordSensitive:true,
 };
}

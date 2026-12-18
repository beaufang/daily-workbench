import { calendarDay } from '../calendar';
import { calendarDate, localCalendar } from '../capture-service';
import type { HomeDataService } from '../data-service';
import { msg, type ResolvedLocale } from '../i18n';
import { appendSection, markdownLines } from '../markdown';
import { recordExcerpt, type RecordEntry } from '../record-service';
import { SourceError } from '../source';
import { goalActivity, goalMetricStats, goalRelatedNotes, type GoalMetric } from './goal-checkins';
import type { LongTermGoal } from './long-term-goals';
import type { WorkbenchRecord } from './parse';
import { scopedDescendants } from './tree';
import { weekStartOf } from './query';

export interface GoalPlan {
 cadence:'weekly'|'monthly';
 kind:'days'|'count'|'metric';
 target:number;
 since:string;
}
export interface GoalReviewSnapshot {
 path:string;
 heading:string;
 from:string;
 to:string;
 line:number;
 body:string;
 status?:string;
 useful?:string;
 blocker?:string;
 nextAdjustment?:string;
 summaryLine?:string;
 previousCheck?:string;
 noteLink?:string;
}
type Cadence=GoalPlan['cadence'];
type Range={from:string;to:string;kind:'week'|'month'|'custom'};
type Entries=Parameters<typeof goalMetricStats>[0];

export function readGoalPlan(properties:Record<string,unknown>):GoalPlan|undefined{
 const {plan_cadence:cadence,plan_kind:kind,plan_target:value,plan_since:since}=properties;
 const target=typeof value==='string'?Number(value):value;
 if((cadence==='weekly'||cadence==='monthly')&&(kind==='days'||kind==='count'||kind==='metric')
   &&typeof target==='number'&&Number.isFinite(target)&&target>0&&typeof since==='string'&&calendarDay(since))
  return {cadence,kind,target,since};
}

function shift(date:string,days:number){
 return new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);
}
export function currentPlanStart(cadence:Cadence,date:string){
 return cadence==='weekly'?weekStartOf(date):date.slice(0,7)+'-01';
}
export function nextPlanStart(cadence:Cadence,date:string){
 const start=currentPlanStart(cadence,date);
 return cadence==='weekly'?shift(start,7):currentPlanStart(cadence,shift(start,31));
}
export function planPeriodBounds(cadence:Cadence,date:string){
 return {from:currentPlanStart(cadence,date),to:shift(nextPlanStart(cadence,date),-1)};
}
function todayLocal(){return calendarDate(localCalendar(new Date()));}

export function evaluateGoalPlan(entries:Entries,plan:GoalPlan|undefined,range:Range,activeMetric?:GoalMetric,today=todayLocal()){
 const {from,to}=range;
 const end=to<today?to:today;
 const stats=goalMetricStats(entries.filter(row=>row.date>=from&&row.date<=end),'all',end,activeMetric);
 const bounds=plan&&planPeriodBounds(plan.cadence,from);
 const pending=!!plan&&today<plan.since;
 const applicable=!!plan&&!pending&&from<=today&&from>=plan.since&&bounds?.from===from&&bounds.to===to
  &&(range.kind==='custom'||(range.kind==='week'?'weekly':'monthly')===plan.cadence);
 const incomplete=plan?.kind==='metric'&&(!activeMetric||stats.missingCount>0||stats.invalidCount>0);
 const actual=plan?.kind==='count'?stats.count:plan?.kind==='metric'?Number((stats.sum??0).toPrecision(12)):stats.days;
 const percent=applicable&&!incomplete?Math.round(actual/plan.target*100):undefined;
 return {stats,plan,applicable,pending,since:plan?.since,incomplete,actual,percent};
}

const section=/^(阶段复盘|Stage Reviews)$/i;
const reviewFields={
 '有效做法':'useful','what worked':'useful',
 '问题与卡点':'blocker','blockers & issues':'blocker',
 '下次怎么改':'nextAdjustment','next adjustment':'nextAdjustment'
} as const;
export function parseGoalReviews(text:string,path:string){
 const reviews:GoalReviewSnapshot[]=[];
 let inside=false,current:GoalReviewSnapshot|undefined,start=0;
 let field:typeof reviewFields[keyof typeof reviewFields]|undefined;
 for(const row of markdownLines(text)){
  if(!row.active)continue;
  if(row.heading&&row.heading.level<=3){
   if(current)current.body=text.slice(start,row.start).trim();
   current=undefined;field=undefined;
   const {level,text:heading}=row.heading;
   if(level<=2)inside=level===2&&section.test(heading);
   else if(inside){
    const dates=heading.match(/^(\d{4}-\d{2}-\d{2})\s*(?:至|to|~)\s*(\d{4}-\d{2}-\d{2})$/i);
    if(dates&&calendarDay(dates[1])&&calendarDay(dates[2])&&dates[1]<=dates[2]){
     current={path,heading,from:dates[1],to:dates[2],line:row.line,body:''};
     start=row.end;
     reviews.push(current);
    }
   }
   continue;
  }
  if(!current||!row.text.trim())continue;
  const child=row.text.match(/^ {2}-\s+(.+)$/);
  if(child){
   if(field)current[field]=current[field]?current[field]+'\n'+child[1].trim():child[1].trim();
   continue;
  }
  field=undefined;
  const bullet=row.text.match(/^-\s+([^:：]+)[:：]\s*(.*)$/);
  if(bullet){
   const label=bullet[1].trim().toLowerCase();
   if(label==='独立复盘'||label==='separate review'){
    current.noteLink=bullet[2].match(/^\[\[([^\]#|]+)(?:\|[^\]]+)?\]\]$/)?.[1].trim();
   }else if(Object.hasOwn(reviewFields,label)){
    field=reviewFields[label as keyof typeof reviewFields];
    if(bullet[2])current[field]=bullet[2].trim();
   }
  }else if(!row.heading&&!row.text.startsWith('-')){
   const check=row.text.match(/^(?:上期约定核对|Previous check)[:：]\s*(.+)$/i);
   if(check){current.previousCheck=check[1].trim();continue;}
   const status=row.text.match(/^(?:状态|Status)[:：]\s*([^｜|]+)(?:[｜|]\s*(.*))?$/i);
   if(status)current.status=status[1].trim();
   const summary=status?status[2]:row.text;
   if(summary?.trim())current.summaryLine??=summary.trim();
  }
 }
 if(current)current.body=text.slice(start).trim();
 return reviews;
}
export function recentReviews(reviews:GoalReviewSnapshot[]){
 return [...reviews].sort((a,b)=>b.to.localeCompare(a.to)||b.line-a.line);
}
export function reviewContext(reviews:GoalReviewSnapshot[],from:string,to:string){
 const recent=recentReviews(reviews);
 return {previous:recent.find(item=>item.to<from&&item.nextAdjustment),existing:recent.find(item=>item.from===from&&item.to===to)};
}

export function weeklyReview(reviews:GoalReviewSnapshot[],from:string,to:string){
 const end=planPeriodBounds('weekly',from).to;
 return recentReviews(reviews).find(review=>review.from===from&&(review.to===to||review.to===end));
}
export function lastWeekPending(goal:LongTermGoal,today:string,records:readonly RecordEntry[],data:Pick<HomeDataService,'allowed'|'resolveLink'>){
 if(goal.status!=='active'||!data.allowed(goal.path))return false;
 const {from,to}=planPeriodBounds('weekly',shift(today,-7));
 if(goal.reviews.some(review=>review.from<=from&&review.to>=to))return false;
 const inside=(day:string)=>day>=from&&day<=to;
 return goal.completedDates.some(inside)||goal.checkins.some(entry=>inside(entry.date))
  ||goalActivity(goal.path,[],records.filter(entry=>inside(entry.date)),data,'progress').length>0;
}
export function splitReviewTasks(value:string){
 return [...new Set(value.split(/\r?\n/).map(row=>row.trim().replace(/^(?:[-*+•]|\d+[.)、])\s+/,'').replace(/^\[[ xX]\]\s+/,'').trim()).filter(Boolean))];
}
export function parseSeparateReview(markdown:string,path:string){
 const [review]=parseGoalReviews('## 阶段复盘\n'+markdown,path);
 if(!review)throw new SourceError('conflict');
 return {...review,line:review.line-1};
}
export function goalReviewIndex(markdown:string,path:string){
 const review=parseSeparateReview(markdown,path);
 const locale=review.heading.includes(' 至 ')?'zh':'en';
 const title=path.split('/').at(-1)!.replace(/\.md$/i,'');
 const link='- '+msg(locale,'reviewNote')+(locale==='zh'?'：':': ')+'[['+title+']]';
 return ['### '+review.heading,link,...reviewBullets(msg(locale,'reviewAdjustment'),review.nextAdjustment??'',locale)].join('\n');
}

export function goalReviewHeading(text:string){
 return markdownLines(text).find(row=>row.heading?.level===2&&section.test(row.heading.text))?.heading?.text??'阶段复盘';
}

export function insertGoalReview(text:string,path:string,markdown:string,heading='阶段复盘'){
 const headers=markdownLines(text).filter(row=>row.heading?.level===2&&section.test(row.heading.text));
 const content=markdown.trim();
 if(headers.length>1||!section.test(heading)||!content.startsWith('### ')||markdownLines(content).slice(1).some(row=>row.heading&&row.heading.level<=3))throw new SourceError('conflict');
 const next=appendSection(text,headers[0]?.heading?.text??heading,'\n'+content+'\n',2);
 const before=parseGoalReviews(text,path);
 const after=parseGoalReviews(next,path);
 if(after.length!==before.length+1)throw new SourceError('conflict');
 return {text:next,line:after.at(-1)!.line};
}

type EvidenceData=Pick<HomeDataService,'allowed'|'resolveLink'|'sanitize'>;
type Task=Pick<WorkbenchRecord,'path'|'line'|'state'|'completed'|'title'>&Partial<Pick<WorkbenchRecord,'id'|'due'|'note'|'children'>>;
export type ReviewShape='project'|'habit'|'skill';
export function reviewShape(goal:Pick<LongTermGoal,'checkinEnabled'|'metric'>,taskCount:number,progressCount:number,relatedCount:number):ReviewShape{
 if(!goal.checkinEnabled&&!goal.metric)return 'project';
 if(progressCount||relatedCount||taskCount>2||goal.metric&&taskCount)return 'skill';
 return goal.checkinEnabled?'habit':'skill';
}
interface EvidenceInput {
 goal:LongTermGoal;
 from:string;
 to:string;
 tasks:readonly Task[];
 records:readonly RecordEntry[];
 data:EvidenceData;
 today?:string;
}
export function collectGoalReviewEvidence({goal,from,to,tasks,records,data,today=todayLocal()}:EvidenceInput){
 if(!data.allowed(goal.path))throw new SourceError('forbidden');
 const inRange=(date:string)=>date>=from&&date<=to&&date<=today;
 const nodes=tasks.filter(task=>task.path===goal.path);
 const clean=(text:string)=>data.sanitize(text,goal.path).text;
 const taskEvidence=(task:Task)=>({
  id:task.id,path:task.path,line:task.line,title:clean(task.title),state:task.state,completed:task.completed,due:task.due,
  note:clean(task.note??''),children:(task.children??[]).flatMap(child=>[child,...scopedDescendants(child)])
   .filter(child=>child.depth<=3).map(child=>({title:clean(child.title),state:child.state,depth:child.depth}))
 });
 const done=nodes.filter(task=>task.state==='done');
 const totalTasks=nodes.filter(task=>task.state!=='abandoned'&&task.state!=='unknown').length;
 const completedTasks=done.filter(task=>inRange(task.completed)).map(taskEvidence);
 const undatedCompletedTasks=done.filter(task=>!task.completed).map(taskEvidence);
 const blockerTasks=nodes.filter(task=>task.state==='doing'||task.state==='paused'||task.state==='abandoned'
  ||task.state==='pending'&&task.due&&calendarDay(task.due)&&task.due<today).map(taskEvidence);
 const progress=goalActivity(goal.path,[],records.filter(row=>inRange(row.date)),data,'progress')
  .filter(item=>item.kind==='progress')
  .sort((a,b)=>Number(!!b.entry.starred)-Number(!!a.entry.starred)||Number(a.signal==='progress')-Number(b.signal==='progress'));
 const relatedNotes=goalRelatedNotes(progress.map(item=>item.entry),goal.path,data);
 const recordsWithLinks=progress.map(({entry:record,signal:kind})=>{
  const text=data.sanitize(record.text,record.path).text;
  const alias=recordExcerpt(text.replace(/\r?\n/g,' ')).replace(/[[\]|]/g,'').trim()||record.heading;
  const name=record.path.split('/').at(-1)!.slice(0,-3);
  const target=data.resolveLink(name,goal.path)?.path===record.path?name:record.path.slice(0,-3);
  return {kind,record,text,alias,link:'[['+target+(record.ambiguous?'':'#'+record.heading)+'|'+alias+']]'};
 });
 const checkins=goal.checkins.filter(row=>row.path===goal.path&&inRange(row.date));
 const checkinsWithNotes=checkins.filter(row=>row.note||row.metricRaw||row.metric)
  .map(row=>({...row,note:clean(row.note),metricRaw:clean(row.metricRaw??'')}))
  .sort((a,b)=>b.date.localeCompare(a.date)||(b.time??'').localeCompare(a.time??''));
 const days=1+(Date.parse(to)-Date.parse(from))/86400000;
 const step=Math.max(1,Math.ceil(days/92));
 const rhythm=Array.from({length:Math.ceil(days/step)},(_,index)=>({
  date:shift(from,index*step),end:shift(from,Math.min(days,(index+1)*step)-1),count:0
 }));
 for(const row of checkins)rhythm[Math.floor((Date.parse(row.date)-Date.parse(from))/86400000/step)].count++;
 const evaluation=evaluateGoalPlan(checkins,goal.plan,{from,to,kind:'custom'},goal.metric,today);
 const shape=reviewShape(goal,nodes.length,progress.length,relatedNotes.length);
 return {from,to,today,shape,completedTasks,undatedCompletedTasks,blockerTasks,totalTasks,doneTasks:done.length,
  progress:recordsWithLinks,relatedNotes,checkinsWithNotes,rhythm,evaluation,stats:evaluation.stats};
}
export type GoalEvidence=ReturnType<typeof collectGoalReviewEvidence>;
export function planUnit(plan:GoalPlan,metric:GoalMetric|undefined,locale:ResolvedLocale){
 return plan.kind==='metric'?metric?.unit??msg(locale,'planMetric'):msg(locale,plan.kind==='days'?'planDays':'planTimes');
}
export function describePlan(plan:GoalPlan,metric:GoalMetric|undefined,locale:ResolvedLocale){
 return msg(locale,plan.cadence==='weekly'?'planWeekly':'planMonthly')+' '+plan.target+' '+planUnit(plan,metric,locale);
}
export function planProgress(result:GoalEvidence['evaluation'],locale:ResolvedLocale,compact=false){
 const {plan,stats,actual,pending,applicable,incomplete,percent}=result;
 if(!plan)return '';
 if(pending)return compact?'':msg(locale,'planPending').replace('{date}',plan.since);
 if(!applicable)return '';
 const prefix=compact?'':msg(locale,plan.cadence==='weekly'?'goalWeek':'goalMonth')+' ';
 const unit=planUnit(plan,stats.metric,locale);
 if(incomplete)return prefix+(stats.sum===undefined?'':actual+' '+unit+' · ')+msg(locale,'planIncomplete');
 return prefix+actual+'/'+plan.target+' '+unit+(compact?'':' · '+percent+'%');
}
export function reviewSummary(evidence:GoalEvidence,locale:ResolvedLocale){
 const {stats,evaluation,completedTasks,progress}=evidence;
 const {plan,applicable,incomplete,actual,percent}=evaluation;
 const zh=locale==='zh';
 const parts:string[]=[];
 if(applicable&&plan){
  const unit=planUnit(plan,stats.metric,locale);
  const label=msg(locale,plan.cadence==='weekly'?'reviewWeek':'reviewMonth');
  if(!incomplete)parts.push(label+' '+actual+'/'+plan.target+' '+unit+(zh?'（':' (')+percent+(zh?'%）':'%)'));
 }else if(stats.count)parts.push(msg(locale,'reviewCheckins')+' '+stats.days+' '+msg(locale,'planDays'));
 if(stats.count&&(!applicable||plan?.kind!=='count'))parts.push(stats.count+' '+msg(locale,'planTimes'));
 if(stats.sum!==undefined&&(!applicable||plan?.kind!=='metric'||incomplete))parts.push(Number(stats.sum.toPrecision(12))+' '+stats.metric!.unit);
 if((applicable&&incomplete)||stats.invalidCount||stats.metric&&stats.missingCount)parts.push(msg(locale,'planIncomplete'));
 if(completedTasks.length)parts.push(msg(locale,'goalCompleted').replace('{n}',String(completedTasks.length)));
 if(evidence.shape==='project'&&evidence.totalTasks)parts.push(msg(locale,'reviewTotal')+' '+evidence.doneTasks+'/'+evidence.totalTasks);
 if(evidence.blockerTasks.length)parts.push(msg(locale,'reviewHeld')+' '+evidence.blockerTasks.length);
 if(progress.length)parts.push(msg(locale,'reviewUpdates').replace('{n}',String(progress.length)));
 const stop=zh?'。':'. ';
 const facts=parts.length?parts.join(zh?'，':', ')+stop:'';
 return (facts+(applicable&&plan?msg(locale,'reviewPlan')+describePlan(plan,stats.metric,locale)+stop:'')).trim();
}
export const reviewStatuses=['reviewSmooth','reviewStuck','reviewAdjust'] as const;
export const reviewChecks=['reviewMet','reviewPartial','reviewMissed'] as const;
export interface ReviewDraft {
 previousCheck?:typeof reviewChecks[number];
 previousAdjustment?:string;
 status?:string;
 useful:string;
 blocker:string;
 nextAdjustment:string;
 tasks:string[];
 links:string[];
}
function reviewBullets(label:string,value:string,locale:ResolvedLocale){
 const rows=value.split(/\r?\n/).map(row=>row.trim().replace(/^[-*+•]\s+/,'')).filter(Boolean);
 if(!rows.length)return [];
 const key='- '+label+(locale==='zh'?'：':':');
 return rows.length===1?[key+(locale==='zh'?'':' ')+rows[0]]:[key,...rows.map(row=>'  - '+row)];
}
export function renderGoalReviewMarkdown(evidence:GoalEvidence,draft:ReviewDraft,locale:ResolvedLocale='zh'){
 const {from,to}=evidence;
 const lines=['### '+from+(locale==='zh'?' 至 ':' to ')+to];
 const summary=reviewSummary(evidence,locale);
 const colon=locale==='zh'?'：':': ';
 const statusKey=reviewStatuses.find(key=>draft.status===msg('zh',key)||draft.status===msg('en',key));
 const status=statusKey?msg(locale,'reviewStatus')+colon+msg(locale,statusKey):'';
 if(status||summary)lines.push('',[status,summary].filter(Boolean).join(locale==='zh'?'｜':' | '));
 const previous=draft.previousAdjustment?.trim().split(/\r?\n/)[0];
 if(draft.previousCheck&&previous){
  if(lines.length===1)lines.push('');
  lines.push(msg(locale,'reviewPreviousCheck')+colon+msg(locale,draft.previousCheck)+(locale==='zh'?'（'+previous+'）':' ('+previous+')'));
 }
 const bullets:string[]=[];
 const add=(label:string,value:string)=>bullets.push(...reviewBullets(label,value,locale));
 add(msg(locale,'reviewEvidence'),[...draft.links,...draft.tasks].join('\n'));
 add(msg(locale,'reviewUseful'),draft.useful);
 add(msg(locale,'reviewBlocker'),draft.blocker);
 add(msg(locale,'reviewAdjustment'),draft.nextAdjustment);
 if(bullets.length)lines.push('',...bullets);
 return lines.join('\n');
}

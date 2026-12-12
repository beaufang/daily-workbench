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
 nextAdjustment?:string;
 summaryLine?:string;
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
export function parseGoalReviews(text:string,path:string){
 const reviews:GoalReviewSnapshot[]=[];
 let inside=false,current:GoalReviewSnapshot|undefined;
 for(const row of markdownLines(text)){
  if(!row.active)continue;
  if(row.heading&&row.heading.level<=3){
   current=undefined;
   const {level,text:heading}=row.heading;
   if(level<=2)inside=level===2&&section.test(heading);
   else if(inside){
    const dates=heading.match(/^(\d{4}-\d{2}-\d{2})\s*(?:至|to|~)\s*(\d{4}-\d{2}-\d{2})$/i);
    if(dates&&calendarDay(dates[1])&&calendarDay(dates[2])&&dates[1]<=dates[2]){
     current={path,heading,from:dates[1],to:dates[2],line:row.line};
     reviews.push(current);
    }
   }
  }else if(current&&row.text.trim()){
   const adjustment=row.text.match(/^\s*-\s*(?:下次怎么改|Next adjustment)\s*[:：]\s*(.+)$/i);
   if(adjustment)current.nextAdjustment=adjustment[1].trim();
   else if(!row.heading&&!row.text.startsWith('-'))current.summaryLine??=row.text.trim();
  }
 }
 return reviews;
}
export function reviewContext(reviews:GoalReviewSnapshot[],from:string,to:string){
 const recent=[...reviews].sort((a,b)=>b.to.localeCompare(a.to)||b.line-a.line);
 return {previous:recent.find(item=>item.to<from),existing:recent.find(item=>item.from===from&&item.to===to)};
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
type Task=Pick<WorkbenchRecord,'path'|'line'|'state'|'completed'|'title'>;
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
 const done=tasks.filter(task=>task.path===goal.path&&task.state==='done').map(task=>({...task,title:data.sanitize(task.title,goal.path).text}));
 const completedTasks=done.filter(task=>inRange(task.completed));
 const undatedCompletedTasks=done.filter(task=>!task.completed);
 const progress=goalActivity(goal.path,[],records.filter(row=>inRange(row.date)),data,'progress')
  .filter(item=>item.kind==='progress').map(item=>item.entry)
  .sort((a,b)=>Number(!!b.starred)-Number(!!a.starred));
 const relatedNotes=goalRelatedNotes(progress,goal.path,data);
 const recordsWithLinks=progress.map(record=>{
  const text=data.sanitize(record.text,record.path).text;
  const alias=recordExcerpt(text).replace(/[[\]|]/g,'').trim()||record.heading;
  const name=record.path.split('/').at(-1)!.slice(0,-3);
  const target=data.resolveLink(name,goal.path)?.path===record.path?name:record.path.slice(0,-3);
  return {record,text,alias,link:'[['+target+(record.ambiguous?'':'#'+record.heading)+'|'+alias+']]'};
 });
 const evaluation=evaluateGoalPlan(goal.checkins,goal.plan,{from,to,kind:'custom'},goal.metric,today);
 return {from,to,completedTasks,undatedCompletedTasks,progress:recordsWithLinks,relatedNotes,evaluation,stats:evaluation.stats};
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
 if(progress.length)parts.push(msg(locale,'reviewUpdates').replace('{n}',String(progress.length)));
 const stop=zh?'。':'. ';
 const facts=parts.length?parts.join(zh?'，':', ')+stop:'';
 return (facts+(applicable&&plan?msg(locale,'reviewPlan')+describePlan(plan,stats.metric,locale)+stop:'')).trim();
}
export interface ReviewDraft {
 useful:string;
 blocker:string;
 nextAdjustment:string;
 tasks:string[];
 links:string[];
}
export function renderGoalReviewMarkdown(evidence:GoalEvidence,draft:ReviewDraft,locale:ResolvedLocale='zh'){
 const {from,to}=evidence;
 const lines=['### '+from+(locale==='zh'?' 至 ':' to ')+to];
 const summary=reviewSummary(evidence,locale);
 if(summary)lines.push('',summary);
 const bullets:string[]=[];
 const add=(label:string,value:string)=>{
  const clean=value.replace(/\s+/g,' ').trim();
  if(clean)bullets.push('- '+label+(locale==='zh'?'：':': ')+clean);
 };
 for(const link of draft.links)add(msg(locale,'reviewEvidence'),link);
 for(const task of draft.tasks)add(msg(locale,'reviewTask'),task);
 add(msg(locale,'reviewUseful'),draft.useful);
 add(msg(locale,'reviewBlocker'),draft.blocker);
 add(msg(locale,'reviewAdjustment'),draft.nextAdjustment);
 if(bullets.length)lines.push('',...bullets);
 return lines.join('\n');
}

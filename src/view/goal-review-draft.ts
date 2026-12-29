import type HomePlugin from '../main';
import { type GoalEvidence, type ReviewDraft, type reviewStatuses } from '../workbench/goal-reviews';

export type Field='useful'|'blocker'|'nextAdjustment';
export type Draft=Pick<ReviewDraft,Field|'previousCheck'|'previousAdjustment'>&{status?:typeof reviewStatuses[number];selected:Set<string>;separate:boolean};
export const sessions=new WeakMap<HomePlugin,Map<string,Draft>>();
export const prompts={
 habit:['reviewHabitUseful','reviewHabitBlocker','reviewHabitNext'],
 skill:['reviewSkillUseful','reviewSkillBlocker','reviewSkillNext'],
 project:['reviewProjectUseful','reviewProjectBlocker','reviewProjectNext']
} as const;
export const groups={
 project:['reviewOutput','reviewStalled','reviewInsights','reviewNotes'],
 habit:['reviewNotes','reviewInsights','reviewOutput','reviewStalled'],
 skill:['reviewInsights','reviewNotes','reviewOutput','reviewStalled']
} as const;
export interface Choice {
 id:string;
 group:typeof groups.project[number];
 title:string;
 meta:string;
 detail:string;
 path:string;
 line:number;
 value:string;
 high?:boolean;
 issue?:boolean;
 link?:boolean;
}
const states={pending:'reviewPending',doing:'reviewDoing',paused:'reviewPaused',abandoned:'reviewAbandoned',done:'reviewDone',unknown:'reviewUnknown'} as const;

export function choicesFor(plugin:HomePlugin,e:GoalEvidence){
 const t=plugin.t.bind(plugin);
 const rows:Choice[]=[];
 for(const {kind,record,text,alias,link} of e.progress){
  const label=t(kind==='issue'?'goalIssue':kind==='lesson'?'goalLesson':'goalProgress');
  rows.push({
   id:'record:'+record.path+'#'+record.heading+(record.ambiguous?':'+record.line:''),
   group:kind==='progress'?'reviewNotes':'reviewInsights',
   title:alias,meta:(record.starred?'★ ':'')+label+' · '+record.date+' '+record.time,detail:text,
   path:record.path,line:record.line,value:link,link:true,high:!!record.starred||kind!=='progress',issue:kind==='issue'
  });
 }
 const occurrences=new Map<string,number>();
 for(const entry of e.checkinsWithNotes){
  const occurrence=occurrences.get(entry.fingerprint)??0;
  occurrences.set(entry.fingerprint,occurrence+1);
  const stamp=[entry.date,entry.time].filter(Boolean).join(' ');
  const metric=entry.metric;
  const amount=metric?metric.name+' '+metric.value+' '+metric.unit:entry.metricRaw;
  const title=[amount,entry.note].filter(Boolean).join(' · ');
  rows.push({id:'checkin:'+occurrence+':'+entry.fingerprint,group:'reviewNotes',title,meta:t('goalSection')+' · '+stamp,
   detail:[stamp,amount,entry.note].filter(Boolean).join('\n'),path:entry.path,line:entry.line,value:stamp+' · '+title});
 }
 for(const task of [...e.completedTasks,...e.blockerTasks]){
  const issue=task.state!=='done';
  const stage=t(task.state==='pending'?'reviewOverdue':states[task.state]);
  const meta=[stage,task.completed,task.due?t('reviewDue')+' '+task.due:''].filter(Boolean).join(' · ');
  const children=task.children.map(item=>(item.depth===3?'  ':'')+'- '+t(states[item.state])+' · '+item.title);
  rows.push({id:'task:'+(task.id??task.line),group:issue?'reviewStalled':'reviewOutput',title:task.title,meta,
   detail:[meta,task.note,...children].filter(Boolean).join('\n'),path:task.path,line:task.line,issue,
   value:issue?task.title+' · '+meta:task.title});
 }
 return rows;
}

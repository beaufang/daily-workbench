import { setTooltip } from 'obsidian';
import { useState } from 'preact/hooks';
import type { MessageKey } from '../i18n';
import type HomePlugin from '../main';
import { planProgress, reviewChecks, reviewContext, type GoalEvidence } from '../workbench/goal-reviews';
import type { LongTermGoal } from '../workbench/long-term-goals';
import { runAction } from './dom';
import { Icon } from './modal';
import { checkinCount, metricSummary } from './goal-summary';
import { ReviewBody } from './goal-review-actions';
import { groups, type Choice, type Draft } from './goal-review-draft';

type OpenLine=(path:string,line:number)=>Promise<void>;
interface EvidenceProps {
 plugin:HomePlugin;
 goal:LongTermGoal;
 evidence:GoalEvidence;
 rows:Choice[];
 draft:Draft;
 failures:number;
 change:()=>void;
 cite:(row:Choice)=>void;
 open:OpenLine;
}

export function segments<T extends string>(items:readonly (readonly [T,string])[],selected:T|undefined,action:(key:T)=>void,tooltip?:(key:T)=>string|undefined){
 return items.map(([key,label])=>{
  const tip=tooltip?.(key);
  return <button type="button" key={key} class="wb-goal-review-segment" aria-pressed={key===selected}
   ref={el=>{if(el&&tip)setTooltip(el,tip);}} onClick={()=>runAction(()=>action(key))}>{label}</button>;
 });
}

function Facts({plugin,e}:{plugin:HomePlugin;e:GoalEvidence}){
 const t=plugin.t.bind(plugin);
 const {stats,shape}=e;
 const facts=[];
 const stat=(label:MessageKey,value:string|number)=>facts.push(<span key={label}>{t(label)+' '}<span class="wb-label">{value}</span></span>);
 if(shape==='project'){
  stat('reviewThisPeriod',e.completedTasks.length);
  stat('reviewTotal',e.doneTasks+'/'+e.totalTasks);
  stat('reviewHeld',e.blockerTasks.length);
 }else{
  if(shape==='habit'||stats.count){
   stat('reviewCheckins',stats.days+' '+t('planDays')+' · '+checkinCount(plugin,stats.count));
   const amount=metricSummary(plugin,stats);
   if(amount)facts.push(<span key="amount" class="wb-label">{amount}</span>);
  }
  if(shape==='skill'){
   for(const [kind,label] of [['lesson','goalLesson'],['issue','goalIssue'],['progress','goalProgress']] as const){
    const count=e.progress.filter(item=>item.kind===kind).length;
    if(count)stat(label,count);
   }
   if(e.relatedNotes.length)stat('goalRelated',e.relatedNotes.length);
  }else{
   const progress=planProgress(e.evaluation,plugin.resolvedLocale());
   if(progress)facts.push(<span key="progress" class="wb-label">{progress}</span>);
   facts.push(<div key="rhythm" class="wb-goal-review-rhythm">{e.rhythm.map(day=>{
    const label=day.date+(day.end!==day.date?' — '+day.end:'')+' · '+checkinCount(plugin,day.count);
    return <span key={day.date} data-level={day.date>e.today?'future':String(Math.min(4,day.count))}
     aria-label={label} ref={el=>{if(el)setTooltip(el,label);}}/>;
   })}</div>);
  }
 }
 return facts.length?<div class="wb-goal-facts">{facts}</div>:null;
}

function EvidenceItem({row,plugin,checked,toggle,open,cite}:{row:Choice;plugin:HomePlugin;checked:boolean;toggle:(checked:boolean)=>void;open:OpenLine;cite:(row:Choice)=>void}){
 const t=plugin.t.bind(plugin);
 const [expanded,setExpanded]=useState(false);
 return <div class="wb-goal-choice">
  <label><input type="checkbox" checked={checked} onChange={e=>toggle(e.currentTarget.checked)}/>
   <span><span class="wb-goal-review-meta">{row.meta}</span><span class="wb-goal-review-title">{row.title}</span></span>
  </label>
  <button type="button" class="wb-text-button wb-goal-review-expand" aria-expanded={expanded} aria-label={t('reviewDetails')+' · '+row.title}
   onClick={()=>setExpanded(!expanded)}><Icon name="chevron-down"/></button>
  <button type="button" class="wb-text-button wb-goal-review-cite" onClick={()=>cite(row)}>{t('reviewCite')}</button>
  <div class="wb-goal-review-detail" hidden={!expanded}>
   <div>{row.detail}</div>
   <button type="button" class="wb-text-button" onClick={()=>runAction(()=>open(row.path,row.line))}>{t('reviewSource')}</button>
  </div>
 </div>;
}

export function Evidence({plugin,goal,evidence:e,rows,draft,failures,change,cite,open}:EvidenceProps){
 const t=plugin.t.bind(plugin);
 const {previous}=reviewContext(goal.reviews,e.from,e.to);
 const sections=groups[e.shape].map(group=>({group,items:rows.filter(row=>row.group===group)})).filter(s=>s.items.length);
 const [active,setActive]=useState<Choice['group']|undefined>(sections[0]?.group);
 const count=rows.filter(row=>draft.selected.has(row.id)).length;
 const groupCount=rows.filter(row=>row.group===active&&draft.selected.has(row.id)).length;
 const select=()=>{
  for(const row of rows)if(row.group===active)draft.selected.add(row.id);
  change();
 };
 const clearGroup=()=>{
  for(const row of rows)if(row.group===active)draft.selected.delete(row.id);
  change();
 };
 return <>
  {previous&&draft.previousAdjustment&&<div class="wb-goal-decision">
   <div class="wb-goal-decision-head">
    <span class="wb-label">{t('reviewPrevious')+' · '+previous.heading}</span>
    <button type="button" class="wb-text-button" onClick={()=>runAction(()=>{
     const target=plugin.goals.reviewTarget(previous);return open(target.path,target.line);
    })}>{t('reviewOpenPrevious')}</button>
   </div>
   <p>{draft.previousAdjustment}</p>
   <div class="wb-goal-review-status wb-goal-review-check" aria-label={t('reviewPreviousCheck')}>
    {segments(reviewChecks.map(id=>[id,t(id)] as const),draft.previousCheck,value=>{
     draft.previousCheck=value===draft.previousCheck?undefined:value;change();
    })}
   </div>
   <ReviewBody plugin={plugin} review={previous} label={t('reviewFull')}/>
  </div>}
  <Facts plugin={plugin} e={e}/>
  {failures>0&&<p class="wb-hint">{t('goalUnavailable')}</p>}
  <div class="wb-goal-review-filters">{segments(sections.map(({group,items})=>[group,t(group)+' '+items.length] as const),active,setActive)}</div>
  <div class="wb-goal-review-tools" hidden={!sections.length}>
   <span>{t('reviewSelected').replace('{n}',String(count))}</span>
   <button type="button" class="wb-text-button" onClick={select}>{t('reviewSelectAll')}</button>
   <button type="button" class="wb-text-button" disabled={!groupCount} onClick={clearGroup}>{t('reviewClearGroup')}</button>
   <button type="button" class="wb-text-button" disabled={!count} onClick={()=>{draft.selected.clear();change();}}>{t('reviewClearAll')}</button>
  </div>
  {sections.length>0&&<p class="wb-hint wb-goal-evidence-hint">{t('reviewEvidenceHint')}</p>}
  <div class="wb-goal-evidence">
   {sections.map(({group,items})=><div key={group} hidden={group!==active}>
    {items.map(row=><EvidenceItem key={row.id} row={row} plugin={plugin} checked={draft.selected.has(row.id)} open={open} cite={cite}
     toggle={checked=>{if(checked)draft.selected.add(row.id);else draft.selected.delete(row.id);change();}}/>)}
   </div>)}
   {!sections.length&&<p class="wb-hint">{t('reviewNoActivity')}</p>}
  </div>
  {e.undatedCompletedTasks.length>0&&<details class="wb-goal-review-extra">
   <summary>{t('reviewUndated').replace('{n}',String(e.undatedCompletedTasks.length))}</summary>
   {e.undatedCompletedTasks.map(task=><button type="button" key={task.line} class="wb-text-button" onClick={()=>runAction(()=>open(task.path,task.line))}>{task.title}</button>)}
  </details>}
  {e.relatedNotes.length>0&&<details class="wb-goal-review-extra">
   <summary>{t('goalRelated')+' · '+e.relatedNotes.length}</summary>
   {e.relatedNotes.map(note=><button type="button" key={note.path} class="wb-text-button" onClick={()=>runAction(()=>open(note.path,0))}>{note.title+' · '+note.count}</button>)}
  </details>}
 </>;
}

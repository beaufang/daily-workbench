import { setTooltip } from 'obsidian';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type HomePlugin from '../main';
import { GOAL_TASK_SECTION, scanWorkbench } from '../workbench/parse';
import type { LongTermGoal } from '../workbench/long-term-goals';
import { splitReviewTasks, type GoalReviewSnapshot } from '../workbench/goal-reviews';
import { runAction } from './dom';
import { Icon } from './modal';
import { ReviewBody } from './goal-review-actions';

interface Context {
 plugin:HomePlugin;
 goal:LongTermGoal;
 notify:(text:string)=>void;
}

export function GoalHistory({plugin,goal,notify,reviews,host}:Context&{reviews:GoalReviewSnapshot[];host:HTMLDetailsElement}){
 const [loaded,setLoaded]=useState(host.open);
 useLayoutEffect(()=>{
  const toggle=()=>{if(host.open)setLoaded(true);};
  host.addEventListener('toggle',toggle);
  return ()=>host.removeEventListener('toggle',toggle);
 },[host]);
 const titles=useMemo(()=>new Set([...scanWorkbench(goal.version,goal.path,GOAL_TASK_SECTION).byId.values()]
  .map(task=>plugin.data.sanitize(task.title,goal.path).text)),[plugin,goal]);
 return <>
  <summary>{plugin.t('reviewSection')+' · '+reviews.length}</summary>
  {reviews.map(review=><ReviewCard key={review.path+'#'+review.line} plugin={plugin} goal={goal} notify={notify} review={review} loaded={loaded} titles={titles}/>)}
 </>;
}

function ReviewCard({plugin,goal,notify,review,loaded,titles}:Context&{review:GoalReviewSnapshot;loaded:boolean;titles:Set<string>}){
 const t=plugin.t.bind(plugin);
 const clean=(text:string)=>plugin.data.sanitize(text,goal.path).text;
 const [snapshot,setSnapshot]=useState(review);
 const [failed,setFailed]=useState(false);
 const [converted,setConverted]=useState(false);
 const [busy,setBusy]=useState(false);
 const writing=useRef(false);
 useLayoutEffect(()=>{
  if(!loaded||!review.noteLink)return;
  let active=true;
  void plugin.goals.fullReview(review).then(value=>{if(active)setSnapshot(value);},()=>{if(active)setFailed(true);});
  return ()=>{active=false;};
 },[loaded,plugin,review]);
 const adjustment=clean(review.nextAdjustment??'');
 const tasks=splitReviewTasks(adjustment);
 const done=converted||tasks.every(title=>titles.has(title));
 const convert=async()=>{
  if(writing.current||done)return;
  writing.current=true;
  setBusy(true);
  try{
   await plugin.goals.convertReviewTasks(plugin.goalTasks(goal.path),tasks);
   setConverted(true);
   plugin.refresh(goal.path);
   notify(t('reviewCreated'));
  }finally{writing.current=false;setBusy(false);}
 };
 return <article class="wb-goal-review-card">
  <div class="wb-goal-decision-head">
   <span class="wb-label wb-goal-review-heading">{review.heading}</span>
   <span class="wb-goal-review-badge">{clean(snapshot.status??'')}</span>
   <button type="button" class="wb-icon-button" aria-label={t('reviewOriginal')} ref={el=>{if(el)setTooltip(el,t('reviewOriginal'));}}
    onClick={()=>runAction(()=>plugin.openTarget(plugin.goals.reviewTarget(review)))}><Icon name="external-link"/></button>
  </div>
  <div class="wb-goal-review-abstract">{failed?t('goalUnavailable'):clean(snapshot.summaryLine??(review.noteLink?t('reviewNote'):''))}</div>
  {adjustment&&<div class="wb-goal-review-next">{t('reviewAdjustment')+' · '+adjustment}</div>}
  <ReviewBody plugin={plugin} review={review} label={t('reviewRead')}/>
  {adjustment&&goal.status==='active'&&<button type="button" class="wb-text-button wb-goal-review-convert" disabled={done||busy}
   onClick={()=>runAction(convert)}>{t(done?'reviewCreated':'reviewConvert')}</button>}
 </article>;
}

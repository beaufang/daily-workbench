import { setTooltip } from 'obsidian';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type HomePlugin from '../main';
import { SourceError } from '../source';
import { splitReviewTasks, type GoalEvidence, type GoalReviewSnapshot } from '../workbench/goal-reviews';
import type { LongTermGoal } from '../workbench/long-term-goals';
import { errorText, runAction } from './dom';
import { Icon } from './modal';
import { planEditor } from './modals/goal-plan';

function bodyText(plugin:HomePlugin,review:GoalReviewSnapshot){
 return plugin.data.sanitize(review.body,review.path).text;
}

async function fullText(plugin:HomePlugin,review:GoalReviewSnapshot){
 try{return bodyText(plugin,await plugin.goals.fullReview(review));}
 catch(error){return errorText(error);}
}

export function ReviewBody({plugin,review,label}:{plugin:HomePlugin;review:GoalReviewSnapshot;label:string}){
 const [text,setText]=useState(()=>review.noteLink?'':bodyText(plugin,review));
 const sequence=useRef(0);
 return <details onToggle={e=>{
  const current=++sequence.current;
  const block=e.currentTarget;
  if(block.open&&review.noteLink)void fullText(plugin,review).then(value=>{
   if(current===sequence.current&&block.isConnected)setText(value);
  });
 }}>
  <summary>{label}</summary><div class="wb-goal-review-detail">{text}</div>
 </details>;
}

interface Followup {plugin:HomePlugin;goal:LongTermGoal;changed:()=>Promise<void>}

export function ReviewTasks({plugin,goal,adjustment,compact,changed}:Followup&{adjustment:string;compact:boolean}){
 const t=plugin.t.bind(plugin);
 const [items,setItems]=useState(()=>{
  const titles=splitReviewTasks(adjustment);
  return (titles.length?titles:['']).map((title,id)=>({title,id,selected:true}));
 });
 const id=useRef(items.length);
 const autoFocus=useRef<number|undefined>(undefined);
 const focus=useRef<HTMLInputElement>(null);
 const [message,setMessage]=useState('');
 const [converted,setConverted]=useState(false);
 const Panel=compact?'details':'section';
 const Heading=compact?'summary':'h4';
 const selected=items.filter(row=>row.selected&&row.title.trim()).map(row=>row.title.trim());
 const save=async(host:HTMLElement)=>{
  if(host.inert||!selected.length)return;
  host.inert=true;
  try{
   const n=await plugin.goals.convertReviewTasks(plugin.goalTasks(goal.path),selected,!!focus.current?.checked);
   plugin.refresh(goal.path);
   setConverted(true);
   setMessage(t('reviewCreated')+(n?' · '+n:''));
   await changed();
  }catch(error){setMessage(errorText(error));}
  finally{host.inert=false;}
 };
 return <Panel class="wb-goal-convert">
  <Heading>{t('reviewConvert')}</Heading>
  {!converted&&<>
   <div class="wb-goal-task-rows">{items.map(item=><div key={item.id} class="wb-goal-task-row">
    <input type="checkbox" checked={item.selected} aria-label={t('reviewConvert')+' · '+(item.title||t('reviewTaskTitle'))}
     onChange={event=>{item.selected=event.currentTarget.checked;setItems([...items]);}}/>
    <input type="text" value={item.title} placeholder={t('reviewTaskTitle')} aria-label={t('reviewTaskTitle')}
     ref={el=>{if(el&&autoFocus.current===item.id){el.focus();autoFocus.current=undefined;}}}
     onInput={event=>{item.title=event.currentTarget.value;setItems([...items]);}}/>
    <button type="button" class="wb-icon-button" ref={el=>{if(el)setTooltip(el,t('reviewDelete'));}} aria-label={t('reviewDelete')}
     onClick={()=>setItems(items.filter(row=>row!==item))}><Icon name="x"/></button>
   </div>)}</div>
   <div class="wb-goal-task-actions">
    <button type="button" class="wb-text-button" onClick={()=>{
     autoFocus.current=id.current++;
     setItems([...items,{title:'',selected:true,id:autoFocus.current}]);
    }}>{t('reviewAdd')}</button>
    <label><input type="checkbox" ref={focus}/>{t('reviewFocus')}</label>
    <button type="button" class="wb-primary" disabled={!selected.length} onClick={event=>{
     const host=event.currentTarget.closest<HTMLElement>('.wb-goal-convert')!;
     runAction(()=>save(host));
    }}>{t('reviewConvert')}</button>
   </div>
  </>}
  <div class={converted?'wb-goal-converted':'wb-form-status'} role="status">{message}</div>
 </Panel>;
}

export function StalledTasks({plugin,goal,evidence,changed}:Followup&{evidence:GoalEvidence}){
 const tasks=evidence.blockerTasks.filter(task=>task.state==='pending'||task.state==='doing');
 const t=plugin.t.bind(plugin);
 const [results,setResults]=useState(new Map<number,string>());
 if(!tasks.length)return null;
 const apply=async(task:typeof tasks[number],row:HTMLElement,pause:boolean)=>{
  if(row.inert)return;
  row.inert=true;
  try{
   const source=plugin.goalTasks(goal.path);
   const snapshot=await source.snapshot();
   const current=task.id&&!task.id.startsWith('line:')?snapshot.byId.get(task.id):
    [...snapshot.byId.values()].find(item=>item.line===task.line&&source.display(item)===task.title);
   if(!current||current.state!==task.state||current.due!==task.due||source.display(current)!==task.title)throw new SourceError('stale');
   if(pause)await source.setPaused(current,true);
   else if(!current.focused)await source.setFocused(current,true);
   setResults(prev=>new Map(prev).set(task.line,t(pause?'reviewPaused':'reviewFlagged')));
   await changed();plugin.refresh(goal.path);
  }finally{row.inert=false;}
 };
 return <details class="wb-goal-stalled">
  <summary>{t('reviewHandle')+' · '+tasks.length}</summary>
  {tasks.map(task=><div key={task.line} class="wb-goal-task-actions">
   <span>{task.title}</span>
   {results.has(task.line)?<span class="wb-label wb-goal-converted">{results.get(task.line)}</span>:
    [false,true].map(pause=><button type="button" key={String(pause)} class="wb-text-button" onClick={e=>{
     const row=e.currentTarget.parentElement!;runAction(()=>apply(task,row,pause));
    }}>{t(pause?'reviewPause':'reviewFlag')}</button>)}
  </div>)}
 </details>;
}

export function AdjustPlan({plugin,goal,promote}:{plugin:HomePlugin;goal:LongTermGoal;promote:()=>void}){
 const panel=useRef<HTMLElement>(null);
 const [skipped,setSkipped]=useState(false);
 useLayoutEffect(()=>{
  const host=panel.current;
  if(!host||skipped)return;
  return planEditor(plugin,host,goal,true,()=>{
   if(!host.querySelector('.wb-goal-plan-saved'))setSkipped(true);
   queueMicrotask(promote);
  });
 },[plugin,goal,promote,skipped]);
 return skipped?null:<section class="wb-goal-adjust" ref={panel}/>;
}

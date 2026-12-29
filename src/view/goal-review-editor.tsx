import { Component, setTooltip } from 'obsidian';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type HomePlugin from '../main';
import { goalReviewHeading, renderGoalReviewMarkdown, reviewContext, reviewStatuses, type GoalEvidence } from '../workbench/goal-reviews';
import type { LongTermGoal } from '../workbench/long-term-goals';
import { modKey, runAction } from './dom';
import { choicesFor, prompts, sessions, type Draft, type Field, type Choice } from './goal-review-draft';
import { Evidence, segments } from './goal-review-evidence';
import { Icon } from './modal';
import { renderMarkdownPreview } from './record-compose-parts';

export interface ReviewSubmission {text:string;separate:boolean;adjustment:string;clear:()=>void}
interface EditorProps {
 plugin:HomePlugin;
 goal:LongTermGoal;
 evidence:GoalEvidence;
 failures:number;
 separateTaken:boolean;
 save:(submission:ReviewSubmission)=>Promise<void>;
 reload:()=>Promise<void>;
 cancel:()=>void;
 open:(path:string,line:number)=>Promise<void>;
 error:string;
 conflict:boolean;
 clearError:()=>void;
}

function Preview({plugin,text,path}:{plugin:HomePlugin;text:string;path:string}){
 const host=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const el=host.current;
  if(!el||!text)return;
  const component=new Component();
  component.load();
  runAction(()=>renderMarkdownPreview(plugin,el,text,path,component));
  return ()=>{component.unload();el.replaceChildren();};
 },[plugin,path,text]);
 return <div class="wb-goal-preview" hidden={!text} ref={host}/>;
}

export function ReviewEditor({plugin,goal,evidence:e,failures,separateTaken,save,reload,cancel,open,error,conflict,clearError}:EditorProps){
 const t=plugin.t.bind(plugin);
 const key=goal.path+'|'+e.from+'|'+e.to;
 const [rows]=useState(()=>choicesFor(plugin,e));
 const [drafts]=useState(()=>{
  const cache=sessions.get(plugin)??new Map<string,Draft>();
  sessions.set(plugin,cache);return cache;
 });
 const [draft]=useState<Draft>(()=>{
  const saved:Draft=drafts.get(key)??{useful:'',blocker:'',nextAdjustment:'',selected:new Set(rows.filter(row=>row.high).map(row=>row.id)),separate:false};
  if(separateTaken)saved.separate=false;
  const {previous}=reviewContext(goal.reviews,e.from,e.to);
  const adjustment=previous?.nextAdjustment&&plugin.data.sanitize(previous.nextAdjustment,goal.path).text;
  if(saved.previousAdjustment!==adjustment)saved.previousCheck=undefined;
  saved.previousAdjustment=adjustment;
  return saved;
 });
 const [pane,setPane]=useState<'facts'|'write'>('facts');
 const [preview,setPreview]=useState(false);
 const [empty,setEmpty]=useState(false);
 const [,redraw]=useState(0);
 const active=useRef<Field|undefined>(undefined);
 const right=useRef<HTMLElement>(null);
 const separatePath=plugin.goals.reviewPath(goal,e.from,e.to);
 const path=draft.separate?separatePath:goal.path+' → ## '+goalReviewHeading(goal.version);
 const markdown=()=>{
  const selected=rows.filter(row=>draft.selected.has(row.id));
  return renderGoalReviewMarkdown(e,{
   ...draft,status:draft.status?t(draft.status):undefined,
   links:selected.filter(row=>row.link).map(row=>row.value),
   tasks:selected.filter(row=>!row.link).map(row=>row.value)
  },plugin.resolvedLocale());
 };
 const change=(paint=true)=>{
  drafts.set(key,draft);
  if(empty)setEmpty(false);
  if(error)clearError();
  if(paint||preview)redraw(n=>n+1);
 };
 const toggle=(show:boolean)=>{
  setPane('write');
  setPreview(show);
  if(right.current)right.current.scrollTop=0;
 };
 const cite=(row:Choice)=>{
  const name=active.current??(row.issue?'blocker':'useful');
  const field=right.current!.querySelector<HTMLTextAreaElement>('[name="'+name+'"]')!;
  if(preview)toggle(false);else setPane('write');
  const at=active.current?field.selectionEnd:field.value.length;
  const before=at&&!field.value.slice(0,at).endsWith('\n')?'\n':'';
  const after=at<field.value.length&&field.value[at]!=='\n'?'\n':'';
  field.setRangeText(before+row.value+after,at,at,'end');
  draft[name]=field.value;
  change();
  queueMicrotask(()=>{if(field.isConnected){field.focus();field.scrollIntoView({block:'nearest'});}});
 };
 const submit=()=>{
  if(!draft.previousCheck&&![draft.useful,draft.blocker,draft.nextAdjustment].some(value=>value.trim())&&!rows.some(row=>draft.selected.has(row.id))){
   setEmpty(true);return;
  }
  runAction(()=>save({text:markdown(),separate:draft.separate,adjustment:draft.nextAdjustment,clear:()=>drafts.delete(key)}));
 };
 const labels=[['useful','reviewUseful'],['blocker','reviewBlocker'],['nextAdjustment','reviewAdjustment']] as const;
 return <>
  <div class="wb-goal-review-tabs">{segments([['facts',t('reviewFacts')],['write',t('reviewWrite')]],pane,setPane)}</div>
  <div class="wb-goal-review-columns" data-pane={pane}>
   <section class="wb-goal-review-left">
    <h3 class="wb-goal-review-heading">{t('reviewFacts')}</h3>
    <Evidence plugin={plugin} goal={goal} evidence={e} rows={rows} draft={draft} failures={failures} change={change} cite={cite} open={open}/>
   </section>
   <section class="wb-goal-review-right" ref={right}>
    <h3 class="wb-goal-review-heading">{t(preview?'reviewPreview':'reviewThinking')}</h3>
    <div class="wb-goal-review-editor" hidden={preview}>
     <div class="wb-goal-review-status">
      <span>{t('reviewStatus')}</span>
      {segments(reviewStatuses.map(id=>[id,t(id)] as const),draft.status,value=>{
       draft.status=value===draft.status?undefined:value;change();
      })}
     </div>
     {labels.map(([name,label],i)=><label key={name} class="wb-goal-review-field">{t(label)}
      <textarea name={name} rows={3} value={draft[name]} placeholder={t(prompts[e.shape][i])}
       onFocus={()=>{active.current=name;}} onInput={event=>{draft[name]=event.currentTarget.value;change(false);}}/>
     </label>)}
    </div>
    <Preview plugin={plugin} path={draft.separate?separatePath:goal.path}
     text={preview?(draft.separate?'[['+plugin.data.shortestLink(goal.path)+']]\n\n':'')+markdown():''}/>
   </section>
  </div>
  <div class="wb-form-status" role="alert">{empty?t('reviewEmpty'):error}
   {conflict&&<button type="button" class="wb-text-button" onClick={()=>runAction(reload)}>{t('goalReviewReload')}</button>}
  </div>
  <footer class="wb-goal-review-footer">
   <div class="wb-goal-review-destination">
    <div class="wb-goal-review-segments" aria-label={t('reviewDestination')}>
     {segments([['append',t('reviewAppend')],['separate',t('reviewSeparate')]],draft.separate?'separate':'append',
      value=>{draft.separate=value==='separate';change();},value=>separateTaken&&value==='separate'?t('reviewTaken'):undefined)}
    </div>
    <div class="wb-goal-review-path" ref={el=>{if(el)setTooltip(el,path);}}>{path}</div>
   </div>
   <div class="wb-goal-review-actions">
    <button type="button" class="wb-goal-review-toggle" aria-pressed={preview} onClick={()=>toggle(!preview)}>
     <Icon name={preview?'pencil':'eye'}/><span>{t(preview?'reviewEdit':'reviewPreview')}</span>
    </button>
    <button type="button" onClick={cancel}>{t('goalCancel')}</button>
    <button type="button" class="wb-primary" data-wb-focus="goal-review-save" onClick={submit}
     ref={el=>{if(el)setTooltip(el,modKey()+' + Enter');}}>{t('goalSave')}</button>
   </div>
  </footer>
 </>;
}

import { createRef, type ComponentChildren } from 'preact';
import type HomePlugin from '../main';
import type { WorkbenchRecord } from '../workbench/parse';
import { subtreeProgress } from '../workbench/parse';
import { taskKey } from '../workbench/long-term-goals';
import { sortSubtasks } from '../workbench/tree';
import { dueDisplay, scheduledDisplay, formatSpentDuration } from '../workbench/metadata';
import { displayClock, focusProgressRatio, MAX_MANUAL_SPENT_MINUTES, type FocusState } from '../workbench/focus-timer';
import { Icon } from './modal';
import { runAction } from './dom';
import { tooltip } from './task-signals';

export interface FocusControls {
 plugin:HomePlugin;
 active:FocusState;
 row:WorkbenchRecord;
 timer:(anchor:HTMLButtonElement)=>void;
 immersive:(open:boolean)=>void;
 details:()=>void;
 done:()=>unknown;
 stop:()=>unknown;
}

function Origin({row}:{row:WorkbenchRecord}){
 return <span class="wb-now-origin"><Icon name="target"/><span>{row.goalTitle}</span></span>;
}

function progress(active:FocusState,now:number){
 return {width:(focusProgressRatio(active,now)*100).toFixed(1)+'%'};
}

function Timer({controls,now,canvas=false}:{controls:FocusControls;now:number;canvas?:boolean}){
 const {plugin,active,timer}=controls;
 const label=plugin.t('focusTimerSwitch');
 return <button type="button" class={(canvas?'wb-review-pill ':'')+'wb-now-timer-btn'} ref={canvas?undefined:tooltip(label)}
  data-wb-focus="now-timer-mode" aria-haspopup="dialog" aria-expanded="false" onClick={e=>timer(e.currentTarget)}>
  <Icon name={active.mode==='countdown'?'hourglass':'timer'}/>
  {canvas?<span>{label}</span>:<span class="wb-now-elapsed">{displayClock(active,now)}</span>}
 </button>;
}

function Pause({controls,canvas=false}:{controls:FocusControls;canvas?:boolean}){
 const {plugin,active}=controls;
 const paused=active.phase==='paused';
 const label=plugin.t(paused?'focusResume':'focusPause');
 return <button type="button" class="wb-review-pill wb-now-pause" data-wb-focus="now-pause"
  aria-label={canvas?undefined:label} ref={canvas?undefined:tooltip(label)} onClick={()=>plugin.focus.togglePause()}>
  <Icon name={paused?'play':'pause'}/>{canvas&&<span>{label}</span>}
 </button>;
}

interface CanvasProps {
 controls:FocusControls;
 today:string;
 busy:boolean;
 stage:()=>unknown;
 check:(row:WorkbenchRecord)=>ComponentChildren;
 gate?:ComponentChildren;
 childGate?:(row:WorkbenchRecord)=>ComponentChildren;
 log:(text:string)=>Promise<boolean|void>;
}

export function FocusCanvas({controls,today,busy,stage,check,gate,childGate,log}:CanvasProps){
 const {active,plugin,row,details,immersive,done,stop}=controls;
 const t=plugin.t.bind(plugin);
 const now=Date.now(),paused=active.phase==='paused',countdown=active.mode==='countdown',doing=row.state==='doing';
 const scheduled=row.scheduled&&scheduledDisplay(row.scheduled,today,false);
 const due=row.due&&dueDisplay(row.due,today,false);
 const mode=countdown?t('focusPresetMin').replace('{n}',String(Math.round(active.durationMs/60_000)))+' · '+t('focusModeCountdown'):t('focusModeStopwatch');
 const cumulative=row.spentMinutes>0?' · '+t('focusSpentCumulative').replace('{duration}',formatSpentDuration(row.spentMinutes,plugin.resolvedLocale())):'';
 const steps=row.children.length?subtreeProgress(row):null;
 const input=createRef<HTMLInputElement>(),submit=createRef<HTMLButtonElement>();
 const save=async()=>{
  const el=input.current!,button=submit.current!;
  if(button.disabled)return;
  const draft=el.value;
  button.disabled=true;
  try{if(await log(draft.trim())&&el.value===draft)el.value='';}
  finally{button.disabled=false;}
 };
 return <section class="wb-focus-canvas" role="region" aria-label={t('focusImmersive')}>
  <div class="wb-focus-canvas-top">
   <button type="button" class="wb-review-pill" data-wb-focus="focus-exit-immersive" onClick={()=>immersive(false)}>
    <Icon name="arrow-left"/><span>{t('focusCanvasBack')}</span>
   </button>
   <div class="wb-focus-canvas-top-right">
    <button type="button" class={'wb-focus-canvas-stage'+(doing?' is-doing':'')} data-wb-focus="focus-canvas-stage"
     disabled={busy} ref={tooltip(t('focusCanvasStageTip'))} onClick={()=>runAction(stage)}>
     {doing&&<span class="wb-doing-dot"/>}<span>{doing?'状态：进行中':'状态：待开始'}</span>
    </button>
    <button type="button" class="wb-text-button" data-wb-focus="focus-canvas-detail" onClick={details}>{t('focusCanvasDetail')}</button>
   </div>
  </div>
  <div class="wb-focus-canvas-body">
   <div class="wb-focus-canvas-eyebrow">
    {row.goalTitle?<Origin row={row}/>:<span>{row.list}</span>}
    {scheduled&&<span>{'· '+(scheduled.phrase||scheduled.text)}</span>}
    {due&&<span>{'· '+(due.phrase||due.text)}</span>}
   </div>
   <h2 class="wb-focus-canvas-title">{plugin.workbench.display(row)||'未命名任务'}</h2>
   <div class={'wb-focus-canvas-clock-box'+(paused?' is-paused':'')}>
    <div class="wb-focus-canvas-clock">{displayClock(active,now)}</div>
    <div class="wb-focus-canvas-sub">{mode+' · '+t(paused?'focusStatusPaused':'focusCanvasRunning')+cumulative}</div>
    {countdown&&<div class="wb-focus-canvas-track"><div class="wb-focus-canvas-fill" style={progress(active,now)}/></div>}
    <div class="wb-focus-canvas-controls">
     <Pause controls={controls} canvas/>
     {countdown&&<button type="button" class="wb-review-pill" data-wb-focus="now-extend-5" onClick={()=>plugin.focus.extend(5)}>{t('focusExtend5')}</button>}
     <Timer controls={controls} now={now} canvas/>
     <button type="button" class="wb-review-pill is-accent" data-wb-focus="now-done" onClick={()=>runAction(done)}><Icon name="check"/><span>{t('focusSettleDone')}</span></button>
     <button type="button" class="wb-text-button" data-wb-focus="now-stop" onClick={()=>runAction(stop)}>{t('nowStop')}</button>
    </div>
   </div>
   {gate}
   {steps&&<div class="wb-focus-canvas-section">
    <div class="wb-focus-canvas-sec-head"><span>子任务</span><span class="wb-hint">{steps.done+'/'+steps.total}</span></div>
    <div class="wb-focus-canvas-subs">{sortSubtasks(row.children).map(child=>
     <div key={taskKey(child)} class={'wb-focus-canvas-subrow'+(child.state==='done'?' is-done':'')}>
      <div class="wb-focus-canvas-subrow-main">{check(child)}<span class="wb-focus-canvas-sub-title">{plugin.workbench.display(child)||'未命名子任务'}</span></div>
      {childGate?.(child)}
     </div>)}</div>
   </div>}
   {!!row.note.trim()&&<div class="wb-focus-canvas-section">
    <div class="wb-focus-canvas-sec-head"><span>任务备注</span></div>
    <p class="wb-focus-canvas-note">{plugin.data.sanitize(row.note,row.path).text}</p>
   </div>}
   <div class="wb-focus-canvas-section">
    <div class="wb-focus-canvas-sec-head"><span>{t('focusCanvasNoteTitle')}</span></div>
    <form class="wb-focus-canvas-capture" onSubmit={event=>{event.preventDefault();runAction(save);}}>
     <input ref={input} class="wb-focus-canvas-input" type="text" placeholder={t('focusCanvasNotePlaceholder')}
      aria-label={t('focusCanvasNoteTitle')} data-wb-focus="focus-canvas-note"/>
     <button ref={submit} type="submit" class="wb-review-pill is-accent" data-wb-focus="focus-canvas-log">{t('nowProgress')}</button>
    </form>
   </div>
  </div>
 </section>;
}

interface BarProps {
 controls:FocusControls;
 capture:(button:HTMLButtonElement)=>void;
 settlement?:{text:string;actions:ComponentChildren};
 children:ComponentChildren;
}

export function FocusBar({controls,capture,settlement,children}:BarProps){
 const {active,row,plugin,details,immersive,done,stop}=controls;
 const t=plugin.t.bind(plugin);
 const now=Date.now(),paused=active.phase==='paused';
 return <div class={'wb-now-bar'+(paused?' is-paused':'')+(settlement?' is-settling':'')}
  role="region" aria-label={t('nowWorking')} data-wb-started-at={active.startedAt}>
  <div class="wb-now-left">
   {settlement?<Icon name="check-circle-2"/>:<span class={'wb-focus-dot'+(paused?' is-paused':'')}/>}
   {paused&&<span class="wb-now-paused-badge">{t('focusStatusPaused')}</span>}
   <button type="button" class="wb-now-title" data-wb-focus="now-title" aria-description={t('nowWorking')}
    onClick={details}>{plugin.workbench.display(row)||'未命名任务'}</button>
   {row.goalTitle&&<Origin row={row}/>}
   {settlement&&<span class="wb-now-elapsed is-settling">{settlement.text}</span>}
  </div>
  <div class="wb-now-actions">
   {settlement?settlement.actions:<>
    <Timer controls={controls} now={now}/><Pause controls={controls}/>
    <button type="button" class="wb-review-pill wb-now-immersive" data-wb-focus="now-immersive" ref={tooltip(t('focusImmersive'))}
     onClick={()=>immersive(true)}><Icon name="maximize-2"/><span>{t('focusImmersiveShort')}</span></button>
    <button type="button" class="wb-review-pill" data-wb-focus="now-progress" aria-haspopup="menu"
     onClick={e=>capture(e.currentTarget)}>{t('taskCapture')+' ▾'}</button>
    <button type="button" class="wb-review-pill is-accent" data-wb-focus="now-done" onClick={()=>runAction(done)}>{t('nowDone')}</button>
    <button type="button" class="wb-text-button" data-wb-focus="now-stop" onClick={()=>runAction(stop)}>{t('nowStop')}</button>
   </>}
   {children}
  </div>
  {!settlement&&active.mode==='countdown'&&<div class="wb-now-progress"><div class="wb-now-progress-fill" style={progress(active,now)}/></div>}
 </div>;
}

interface SpentProps {
 plugin:HomePlugin;
 minutes:number;
 confirm:(button:HTMLButtonElement,minutes:number)=>void;
}

export function ConfirmSpent({plugin,minutes,confirm}:SpentProps){
 const input=createRef<HTMLInputElement>(),apply=createRef<HTMLButtonElement>();
 const initial=Math.min(MAX_MANUAL_SPENT_MINUTES,minutes);
 return <>
  <input ref={input} class="wb-now-custom-input wb-now-spent-input" type="number" min="1" max={MAX_MANUAL_SPENT_MINUTES} step="1"
   defaultValue={String(initial)} aria-label={plugin.t('detailSpentLabel')} data-wb-focus="now-settle-spent-input"
   onKeyDown={event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();apply.current!.click();}}}/>
  <button ref={apply} type="button" class="wb-review-pill is-accent" data-wb-focus="now-settle-spent-confirm" onClick={e=>{
   const value=Math.round(input.current!.valueAsNumber);
   confirm(e.currentTarget,Number.isFinite(value)&&value>0?Math.min(MAX_MANUAL_SPENT_MINUTES,value):initial);
  }}>{plugin.t('focusSpentConfirmApply')}</button>
  <button type="button" class="wb-text-button" data-wb-focus="now-settle-spent-skip"
   onClick={()=>plugin.focus.markSpentUndone()}>{plugin.t('focusSpentConfirmSkip')}</button>
 </>;
}

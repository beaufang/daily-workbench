import { Component, type ComponentChildren } from 'preact';
import type HomePlugin from '../main';
import { displayClock, type FocusState } from '../workbench/focus-timer';
import type { WorkbenchRecord } from '../workbench/parse';
import { runAction } from './dom';
import { Icon } from './modal';

export function Property({name,label,children}:{name:string;label:string;children:ComponentChildren}){
 return <>
  <span class="wb-insp-prop-label" id={'wb-insp-lbl-'+name}>{label}</span>
  <div class="wb-insp-prop-val">{children}</div>
 </>;
}

interface ChipProps {
 name:string;
 text:string;
 icon:string;
 label:string;
 disabled?:boolean;
 menu?:boolean;
 pressed?:boolean;
 tone?:string;
 title?:string;
 action:(anchor:HTMLButtonElement)=>unknown;
}
export function Chip({name,text,icon,label,disabled,menu,pressed,tone='',title,action}:ChipProps){
 return <button type="button" class={'wb-insp-chip'+tone} disabled={disabled} title={title}
  aria-haspopup={menu?'menu':undefined} aria-label={label} aria-pressed={pressed} data-wb-focus={'detail-'+name}
  onClick={e=>{const button=e.currentTarget;runAction(()=>action(button));}}>
  <Icon name={icon}/><span>{text}</span>
 </button>;
}

export function TaskCheck({row,disabled,small,label,toggle}:{row:WorkbenchRecord;disabled:boolean;small?:boolean;label:string;toggle:()=>void}){
 const {state}=row;
 const icon=state==='done'?'check':state==='paused'?'pause':state==='abandoned'?'x':'';
 return <button type="button" class={'wb-checkbox-btn'+(small?' is-sm':'')+(icon||state==='doing'?' is-'+state:'')} disabled={disabled}
  role="checkbox" aria-checked={state==='done'} aria-label={label} onClick={toggle}>{icon&&<Icon name={icon}/>}</button>;
}

export class SyncBadge extends Component<{status:()=>'saved'|'saving'|'error';goal:boolean}>{
 render(){
  const state=this.props.status();
  const text=state==='saving'?'正在同步…':state==='error'?'同步受阻':this.props.goal?'已即时同步至目标笔记':'已即时同步至日记';
  return <span class={'wb-insp-sync'+(state==='saving'?'':' is-'+state)} role="status" aria-live="polite">
   <Icon name={state==='saving'?'loader':state==='error'?'alert-circle':'check'}/><span>{text}</span>
  </span>;
 }
}

export class FocusButton extends Component<{plugin:HomePlugin;row:WorkbenchRecord;state?:()=>FocusState|null;disabled:boolean;start:()=>void}>{
 render(){
  const {plugin,row,state,disabled,start}=this.props;
  const active=state?.();
  const current=!!active&&active.phase!=='settling'&&active.taskPath===row.path&&active.taskId===row.id;
  const paused=current&&active.phase==='paused';
  const label=current?(paused?plugin.t('focusDetailPaused'):plugin.t('focusDetailActive').replace('{time}',displayClock(active,Date.now()))):plugin.t('focusTaskStart');
  return <button type="button" data-wb-focus="detail-focus-timer" disabled={disabled} onClick={start}
   class={'wb-insp-chip wb-detail-focus-btn'+(current?' is-active':'')+(paused?' is-paused':'')} aria-pressed={current}>
   <Icon name="timer"/><span>{label}</span>
  </button>;
 }
}

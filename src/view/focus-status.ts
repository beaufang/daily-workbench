import { Menu, setTooltip } from 'obsidian';
import type HomePlugin from '../main';
import { displayClock, type FocusState } from '../workbench/focus-timer';
import { node } from './dom';

type AudioCtor=new()=>AudioContext;

export function playSoftChime(){
 try{
  const audioWin=window as unknown as {AudioContext?:AudioCtor;webkitAudioContext?:AudioCtor};
  const ctor=audioWin.AudioContext??audioWin.webkitAudioContext;
  if(!ctor)return;
  const ctx=new ctor();
  const start=ctx.currentTime;
  const playTone=(freq:number,offset:number,duration:number)=>{
   const osc=ctx.createOscillator();
   const gain=ctx.createGain();
   osc.type='sine';
   osc.frequency.setValueAtTime(freq,start+offset);
   gain.gain.setValueAtTime(0.0001,start+offset);
   gain.gain.exponentialRampToValueAtTime(0.08,start+offset+0.025);
   gain.gain.exponentialRampToValueAtTime(0.0001,start+offset+duration);
   osc.connect(gain);
   gain.connect(ctx.destination);
   osc.start(start+offset);
   osc.stop(start+offset+duration+0.02);
  };
  playTone(523.25,0,0.28);
  playTone(659.25,0.2,0.34);
  window.setTimeout(()=>{void ctx.close().catch(()=>undefined);},650);
 }catch{void 0;}
}

export class FocusStatusBar {
 private readonly el:HTMLElement;
 private readonly titleEl:HTMLElement;
 private readonly timeEl:HTMLElement;

 constructor(private readonly plugin:HomePlugin){
  this.el=plugin.addStatusBarItem();
  this.el.classList.add('wb-status-focus','mod-clickable');
  this.el.setAttribute('role','button');
  this.el.tabIndex=0;
  this.el.hidden=true;
  node('span',this.el,'wb-status-focus-dot');
  this.titleEl=node('span',this.el,'wb-status-focus-title');
  node('span',this.el,'wb-status-focus-sep','·');
  this.timeEl=node('span',this.el,'wb-status-focus-time');
  this.el.addEventListener('click',()=>{void this.plugin.revealFocusedTask();});
  this.el.addEventListener('keydown',event=>{
   if(event.key==='Enter'||event.key===' '){
    event.preventDefault();
    void this.plugin.revealFocusedTask();
   }
  });
  this.el.addEventListener('contextmenu',event=>{
   event.preventDefault();
   const state=this.plugin.focus.state;
   if(!state)return;
   const menu=new Menu();
   if(state.phase==='settling'){
    menu.addItem(item=>item.setTitle(this.plugin.t('focusMenuSettle')).setIcon('target').onClick(()=>void this.plugin.revealFocusedTask()));
    menu.addItem(item=>item.setTitle(this.plugin.t('focusMenuClear')).setIcon('x').onClick(()=>void this.plugin.stopFocusedFromStatus()));
   }else{
    menu.addItem(item=>item.setTitle(this.plugin.t(state.phase==='running'?'focusPause':'focusResume')).setIcon(state.phase==='running'?'pause':'play').onClick(()=>this.plugin.focus.togglePause()));
    menu.addItem(item=>item.setTitle(this.plugin.t('focusImmersive')).setIcon('maximize-2').onClick(()=>void this.plugin.revealFocusedTask({immersive:true})));
    if(state.mode==='countdown'){
     menu.addItem(item=>item.setTitle(this.plugin.t('focusExtend5')).setIcon('plus').onClick(()=>this.plugin.focus.extend(5)));
    }
    menu.addItem(item=>item.setTitle(this.plugin.t('nowProgress')).setIcon('notebook-pen').onClick(()=>void this.plugin.logFocusedProgressFromStatus()));
    menu.addItem(item=>item.setTitle(this.plugin.t('nowStop')).setIcon('square').onClick(()=>void this.plugin.stopFocusedFromStatus()));
   }
   menu.showAtMouseEvent(event);
  });
 }

 update(state:FocusState|null,now:number){
  this.el.hidden=!state;
  this.el.classList.toggle('is-active',!!state);
  this.el.classList.toggle('is-paused',state?.phase==='paused');
  this.el.classList.toggle('is-settling',state?.phase==='settling');
  if(!state){
   this.titleEl.textContent='';
   this.timeEl.textContent='';
   this.el.removeAttribute('aria-label');
   return;
  }
  const title=state.title||'未命名任务';
  this.titleEl.textContent=title;
  const label=this.timeLabel(state,now);
  this.timeEl.textContent=label;
  const aria=`${title} · ${label}`;
  this.el.setAttribute('aria-label',aria);
  setTooltip(this.el,this.plugin.t('focusStatusTip'));
 }

 tick(state:FocusState,now:number){
  if(this.el.hidden)return;
  this.timeEl.textContent=this.timeLabel(state,now);
 }

 dispose(){
  this.el.remove();
 }

 private timeLabel(state:FocusState,now:number){
  if(state.phase==='settling')return this.plugin.t('focusStatusSettling');
  const clock=displayClock(state,now);
  return state.phase==='paused'?`${clock} (${this.plugin.t('focusStatusPaused')})`:clock;
 }
}

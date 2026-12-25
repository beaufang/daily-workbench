import type { GoalMetric, GoalValue } from './goal-checkins';

export const FOCUS_STORAGE_KEY='daily-workbench:focus-session';
export const FOCUS_PREF_STORAGE_KEY='daily-workbench:focus-pref';
export const FOCUS_PRESETS=[15,25,45] as const;
export const DEFAULT_COUNTDOWN_MINUTES=25;
export const MIN_COUNTDOWN_MINUTES=1;
export const MAX_COUNTDOWN_MINUTES=240;
export const SETTLE_MIN_MS=60_000;
export const AUTO_LOG_MAX_MINUTES=180;
export const MAX_MANUAL_SPENT_MINUTES=1440;

export type FocusMode='stopwatch'|'countdown';
export type FocusPhase='running'|'paused'|'settling';

export interface FocusPreference {
 mode:FocusMode;
 minutes:number;
}

export interface FocusState {
 taskId:string;
 taskPath:string;
 title:string;
 goalPath?:string;
 mode:FocusMode;
 phase:FocusPhase;
 durationMs:number;
 startedAt:number;
 elapsedMs:number;
 resumedAt?:number;
 expired?:boolean;
 completedDuringFocus?:boolean;
 checkinLogged?:boolean;
 progressLogged?:boolean;
 spentLogged?:number;
 spentLoggedDate?:string;
 spentDismissed?:boolean;
 spentNeedsConfirm?:boolean;
}

export interface FocusStartInput {
 taskId:string;
 taskPath:string;
 title:string;
 goalPath?:string;
 mode?:FocusMode;
 minutes?:number;
}

export interface FocusTimerHost {
 now():number;
 setInterval(fn:()=>void,ms:number):number;
 clearInterval(id:number):void;
 load():unknown;
 save(value:string|null):void;
 loadPref?():unknown;
 savePref?(value:string):void;
 onExpire?(state:FocusState):void;
 onChange?(state:FocusState|null):void;
 onTick?(state:FocusState):void;
}

const MINUTE_UNITS=new Set(['分钟','分','min','mins','minute','minutes','m']);
const HOUR_UNITS=new Set(['小时','时','h','hr','hrs','hour','hours']);
const SECOND_UNITS=new Set(['秒','s','sec','secs','second','seconds']);

export function clampCountdownMinutes(value:number):number {
 if(!Number.isFinite(value))return DEFAULT_COUNTDOWN_MINUTES;
 const rounded=Math.round(value);
 if(rounded<MIN_COUNTDOWN_MINUTES)return MIN_COUNTDOWN_MINUTES;
 if(rounded>MAX_COUNTDOWN_MINUTES)return MAX_COUNTDOWN_MINUTES;
 return rounded;
}

export function focusTaskKey(state:Pick<FocusState,'taskPath'|'taskId'>):string {
 return state.taskPath+'\0'+state.taskId;
}

export function activeElapsedMs(state:FocusState,now:number):number {
 const runningDelta=state.phase==='running'&&state.resumedAt!==undefined?Math.max(0,now-state.resumedAt):0;
 const total=Math.max(0,state.elapsedMs)+runningDelta;
 return state.mode==='countdown'&&state.durationMs>0?Math.min(state.durationMs,total):total;
}

export function remainingMs(state:FocusState,now:number):number {
 if(state.mode!=='countdown')return 0;
 return Math.max(0,state.durationMs-activeElapsedMs(state,now));
}

export function isCountdownExpired(state:FocusState,now:number):boolean {
 return state.mode==='countdown'&&state.durationMs>0&&activeElapsedMs(state,now)>=state.durationMs;
}

export function focusMinutes(state:FocusState,now:number):number {
 return Math.max(1,Math.round(activeElapsedMs(state,now)/60_000));
}

export function shouldSettleOnStop(state:FocusState,now:number):boolean {
 return !!state.expired||activeElapsedMs(state,now)>=SETTLE_MIN_MS;
}

export function needsSpentConfirm(state:FocusState,now:number):boolean {
 return state.mode==='stopwatch'&&activeElapsedMs(state,now)>=SETTLE_MIN_MS&&focusMinutes(state,now)>AUTO_LOG_MAX_MINUTES;
}

export function pendingSpentDelta(state:FocusState,now:number):number {
 if(state.spentDismissed)return 0;
 if(activeElapsedMs(state,now)<SETTLE_MIN_MS)return 0;
 return Math.max(0,focusMinutes(state,now)-(state.spentLogged??0));
}

function finalizeSettling(state:FocusState,now:number):FocusState {
 const confirm=!state.spentDismissed&&needsSpentConfirm(state,now)&&pendingSpentDelta(state,now)>0;
 const {spentNeedsConfirm:_,...rest}=state;
 return confirm?{...rest,spentNeedsConfirm:true}:rest;
}

export function formatClock(ms:number,ceil=false):string {
 const clamped=Math.max(0,ms);
 const totalSeconds=ceil?Math.ceil(clamped/1000):Math.floor(clamped/1000);
 const hours=Math.floor(totalSeconds/3600);
 const minutes=Math.floor((totalSeconds%3600)/60);
 const seconds=totalSeconds%60;
 const mm=String(minutes).padStart(2,'0');
 const ss=String(seconds).padStart(2,'0');
 return hours>0?`${hours}:${mm}:${ss}`:`${mm}:${ss}`;
}

export function displayClock(state:FocusState,now:number):string {
 return state.mode==='countdown'?formatClock(remainingMs(state,now),true):formatClock(activeElapsedMs(state,now),false);
}

export function startFocus(input:FocusStartInput,now:number):FocusState {
 const mode:FocusMode=input.mode??'stopwatch';
 const durationMs=mode==='countdown'?clampCountdownMinutes(input.minutes??DEFAULT_COUNTDOWN_MINUTES)*60_000:0;
 return {
  taskId:input.taskId,
  taskPath:input.taskPath,
  title:input.title,
  ...(input.goalPath?{goalPath:input.goalPath}:{}),
  mode,
  phase:'running',
  durationMs,
  startedAt:now,
  elapsedMs:0,
  resumedAt:now,
 };
}

export function switchFocusMode(state:FocusState,mode:FocusMode,minutes:number,now:number):FocusState {
 if(mode==='countdown'){
  const durationMs=clampCountdownMinutes(minutes)*60_000;
  return {
   taskId:state.taskId,
   taskPath:state.taskPath,
   title:state.title,
   ...(state.goalPath?{goalPath:state.goalPath}:{}),
   mode:'countdown',
   phase:'running',
   durationMs,
   startedAt:now,
   elapsedMs:0,
   resumedAt:now,
  };
 }
 const elapsedMs=state.phase==='settling'?0:activeElapsedMs(state,now);
 const keepSpent=state.phase!=='settling';
 return {
  taskId:state.taskId,
  taskPath:state.taskPath,
  title:state.title,
  ...(state.goalPath?{goalPath:state.goalPath}:{}),
  mode:'stopwatch',
  phase:'running',
  durationMs:0,
  startedAt:state.phase==='settling'?now:state.startedAt,
  elapsedMs,
  resumedAt:now,
  ...(keepSpent&&state.spentLogged?{spentLogged:state.spentLogged}:{}),
  ...(keepSpent&&state.spentLoggedDate?{spentLoggedDate:state.spentLoggedDate}:{}),
 };
}

export function pauseFocus(state:FocusState,now:number):FocusState {
 if(state.phase!=='running')return state;
 const elapsedMs=activeElapsedMs(state,now);
 if(state.mode==='countdown'&&state.durationMs>0&&elapsedMs>=state.durationMs){
  const {resumedAt:_,...rest}=state;
  return finalizeSettling({...rest,phase:'settling',elapsedMs:state.durationMs,expired:true},now);
 }
 const {resumedAt:_,...rest}=state;
 return {...rest,phase:'paused',elapsedMs};
}

export function resumeFocus(state:FocusState,now:number):FocusState {
 if(state.phase!=='paused')return state;
 return {...state,phase:'running',resumedAt:now};
}

export function tickFocus(state:FocusState,now:number):{state:FocusState;justExpired:boolean} {
 if(state.phase!=='running')return {state,justExpired:false};
 if(state.mode==='countdown'&&state.durationMs>0&&activeElapsedMs(state,now)>=state.durationMs){
  const {resumedAt:_,...rest}=state;
  return {
   state:finalizeSettling({...rest,phase:'settling',elapsedMs:state.durationMs,expired:true},now),
   justExpired:true,
  };
 }
 return {state,justExpired:false};
}

export function defaultFocusPreference():FocusPreference {
 return {mode:'stopwatch',minutes:DEFAULT_COUNTDOWN_MINUTES};
}

export function serializeFocusPreference(pref:FocusPreference):string {
 return JSON.stringify({mode:pref.mode,minutes:clampCountdownMinutes(pref.minutes)});
}

export function deserializeFocusPreference(raw:unknown):FocusPreference {
 if(raw===null||raw===undefined||raw==='')return defaultFocusPreference();
 let parsed:unknown=raw;
 if(typeof raw==='string'){
  try{parsed=JSON.parse(raw);}catch{return defaultFocusPreference();}
 }
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return defaultFocusPreference();
 const rec=parsed as Record<string,unknown>;
 const mode:FocusMode=rec.mode==='countdown'?'countdown':'stopwatch';
 const minutes=typeof rec.minutes==='number'?clampCountdownMinutes(rec.minutes):DEFAULT_COUNTDOWN_MINUTES;
 return {mode,minutes};
}

export function focusProgressRatio(state:FocusState,now:number):number {
 if(state.mode!=='countdown'||state.durationMs<=0)return 0;
 return Math.min(1,Math.max(0,activeElapsedMs(state,now)/state.durationMs));
}

export function extendFocus(state:FocusState,minutes:number,now:number):FocusState {
 const addMs=clampCountdownMinutes(minutes)*60_000;
 const elapsedMs=activeElapsedMs(state,now);
 const maxMs=MAX_COUNTDOWN_MINUTES*60_000;
 const durationMs=state.mode==='countdown'
  ?Math.min(maxMs,Math.max(state.durationMs,elapsedMs)+addMs)
  :Math.min(maxMs,elapsedMs+addMs);
 const {expired:_,completedDuringFocus:__,spentDismissed:___,spentNeedsConfirm:____,...rest}=state;
 return {
  ...rest,
  mode:'countdown',
  phase:'running',
  durationMs,
  elapsedMs:Math.min(elapsedMs,Math.max(0,durationMs-1)),
  resumedAt:now,
 };
}

export function completeFocus(state:FocusState,now:number):FocusState|null {
 if(state.phase==='settling')return null;
 const elapsedMs=activeElapsedMs(state,now);
 if(elapsedMs<SETTLE_MIN_MS)return null;
 const {resumedAt:_,expired:__,...rest}=state;
 return finalizeSettling({
  ...rest,
  phase:'settling',
  elapsedMs,
  completedDuringFocus:true,
 },now);
}

export function stopFocus(state:FocusState,now:number,forceSettle=false):FocusState|null {
 if(state.phase==='settling')return null;
 if(!forceSettle&&!shouldSettleOnStop(state,now))return null;
 const elapsedMs=activeElapsedMs(state,now);
 const expired=state.expired||(state.mode==='countdown'&&state.durationMs>0&&elapsedMs>=state.durationMs);
 const {resumedAt:_,...rest}=state;
 return finalizeSettling({
  ...rest,
  phase:'settling',
  elapsedMs,
  ...(expired?{expired:true}:{}),
 },now);
}

export function serializeFocusState(state:FocusState|null):string|null {
 return state?JSON.stringify(state):null;
}

function isFiniteNonNeg(value:unknown):value is number {
 return typeof value==='number'&&Number.isFinite(value)&&value>=0;
}

export function deserializeFocusState(raw:unknown,now:number):{state:FocusState;recoveredExpired:boolean}|null {
 if(raw===null||raw===undefined||raw==='')return null;
 let parsed:unknown=raw;
 if(typeof raw==='string'){
  try{parsed=JSON.parse(raw);}catch{return null;}
 }
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return null;
 const rec=parsed as Record<string,unknown>;
 if(typeof rec.taskId!=='string'||!rec.taskId)return null;
 if(typeof rec.taskPath!=='string'||!rec.taskPath)return null;
 if(typeof rec.title!=='string')return null;
 if(rec.mode!=='stopwatch'&&rec.mode!=='countdown')return null;
 if(rec.phase!=='running'&&rec.phase!=='paused'&&rec.phase!=='settling')return null;
 if(!isFiniteNonNeg(rec.durationMs)||!isFiniteNonNeg(rec.startedAt)||!isFiniteNonNeg(rec.elapsedMs))return null;
 if(rec.mode==='countdown'&&rec.durationMs<=0)return null;
 if(rec.goalPath!==undefined&&typeof rec.goalPath!=='string')return null;
 if(rec.phase==='running'&&!isFiniteNonNeg(rec.resumedAt))return null;
 const base:FocusState={
  taskId:rec.taskId,
  taskPath:rec.taskPath,
  title:rec.title,
  ...(typeof rec.goalPath==='string'&&rec.goalPath?{goalPath:rec.goalPath}:{}),
  mode:rec.mode,
  phase:rec.phase,
  durationMs:rec.mode==='countdown'?rec.durationMs:0,
  startedAt:rec.startedAt,
  elapsedMs:rec.elapsedMs,
  ...(rec.phase==='running'?{resumedAt:rec.resumedAt as number}:{}),
  ...(rec.expired===true?{expired:true}:{}),
  ...(rec.completedDuringFocus===true?{completedDuringFocus:true}:{}),
  ...(rec.checkinLogged===true?{checkinLogged:true}:{}),
  ...(rec.progressLogged===true?{progressLogged:true}:{}),
  ...(typeof rec.spentLogged==='number'&&Number.isFinite(rec.spentLogged)&&rec.spentLogged>0?{spentLogged:Math.round(rec.spentLogged)}:{}),
  ...(typeof rec.spentLoggedDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(rec.spentLoggedDate)?{spentLoggedDate:rec.spentLoggedDate}:{}),
  ...(rec.spentDismissed===true?{spentDismissed:true}:{}),
  ...(rec.spentNeedsConfirm===true?{spentNeedsConfirm:true}:{}),
 };
 const ticked=tickFocus(base,now);
 return {state:ticked.state,recoveredExpired:ticked.justExpired};
}

export function convertFocusToGoalMetric(elapsedMs:number,metric?:GoalMetric):{metric:GoalValue;label:string}|null {
 if(!metric)return null;
 const unit=metric.unit.trim().toLowerCase();
 let value:number;
 if(MINUTE_UNITS.has(unit)){
  value=Math.max(1,Math.round(Math.max(0,elapsedMs)/60_000));
 }else if(HOUR_UNITS.has(unit)){
  const mins=Math.max(1,Math.round(Math.max(0,elapsedMs)/60_000));
  value=Math.max(0.02,Math.round((mins/60)*100)/100);
 }else if(SECOND_UNITS.has(unit)){
  value=Math.max(1,Math.round(Math.max(0,elapsedMs)/1000));
 }else{
  return null;
 }
 return {metric:{name:metric.name,unit:metric.unit,value},label:`${value} ${metric.unit}`};
}

export class FocusTimer {
 private current:FocusState|null=null;
 private pref:FocusPreference=defaultFocusPreference();
 private intervalId?:number;
 private readonly changeListeners=new Set<(state:FocusState|null)=>void>();
 private readonly tickListeners=new Set<(state:FocusState)=>void>();

 constructor(private readonly host:FocusTimerHost){}

 get state():FocusState|null{return this.current;}
 get preference():FocusPreference{return {...this.pref};}

 resetPreference(){
  this.pref=defaultFocusPreference();
  this.host.savePref?.(serializeFocusPreference(this.pref));
 }

 subscribe(listener:(state:FocusState|null)=>void):()=>void {
  this.changeListeners.add(listener);
  return ()=>this.changeListeners.delete(listener);
 }

 subscribeTick(listener:(state:FocusState)=>void):()=>void {
  this.tickListeners.add(listener);
  return ()=>this.tickListeners.delete(listener);
 }

 restore():{state:FocusState|null;recoveredExpired:boolean} {
  this.pref=deserializeFocusPreference(this.host.loadPref?.());
  const restored=deserializeFocusState(this.host.load(),this.host.now());
  this.current=restored?.state??null;
  this.syncInterval();
  if(restored?.recoveredExpired){
   this.host.save(serializeFocusState(this.current));
  }
  this.emitChange();
  return {state:this.current,recoveredExpired:!!restored?.recoveredExpired};
 }

 start(input:FocusStartInput):FocusState {
  const mode=input.mode??this.pref.mode;
  const minutes=input.minutes??this.pref.minutes;
  const next=startFocus({...input,mode,minutes},this.host.now());
  this.commit(next);
  return next;
 }

 switchMode(mode:FocusMode,minutes=this.pref.minutes):FocusState|null {
  const nextPref:FocusPreference={
   mode,
   minutes:mode==='countdown'?clampCountdownMinutes(minutes):this.pref.minutes,
  };
  this.pref=nextPref;
  this.host.savePref?.(serializeFocusPreference(nextPref));
  if(!this.current)return null;
  const next=switchFocusMode(this.current,mode,nextPref.minutes,this.host.now());
  this.commit(next);
  return next;
 }

 extend(minutes=5):FocusState|null {
  if(!this.current)return null;
  const next=extendFocus(this.current,minutes,this.host.now());
  this.commit(next);
  return next;
 }

 complete():FocusState|null {
  if(!this.current)return null;
  const next=completeFocus(this.current,this.host.now());
  this.commit(next);
  return next;
 }

 restart():FocusState|null {
  if(!this.current)return null;
  return this.start({
   taskId:this.current.taskId,
   taskPath:this.current.taskPath,
   title:this.current.title,
   ...(this.current.goalPath?{goalPath:this.current.goalPath}:{}),
  });
 }

 pause():FocusState|null {
  if(!this.current)return null;
  const prev=this.current;
  const next=pauseFocus(prev,this.host.now());
  if(next===prev)return prev;
  this.commit(next);
  if(prev.phase==='running'&&next.phase==='settling'&&next.expired)this.host.onExpire?.(next);
  return next;
 }

 resume():FocusState|null {
  if(!this.current)return null;
  const next=resumeFocus(this.current,this.host.now());
  if(next===this.current)return this.current;
  this.commit(next);
  return next;
 }

 togglePause():FocusState|null {
  if(!this.current)return null;
  return this.current.phase==='running'?this.pause():this.current.phase==='paused'?this.resume():this.current;
 }

 stop(forceSettle=false):FocusState|null {
  if(!this.current)return null;
  const next=stopFocus(this.current,this.host.now(),forceSettle);
  this.commit(next);
  return next;
 }

 clear(){
  if(!this.current)return;
  this.commit(null);
 }

 restoreState(prev:FocusState|null){
  this.commit(prev);
 }

 syncTask(patch:{taskPath?:string;title?:string;goalPath?:string}){
  if(!this.current)return;
  const nextPath=patch.taskPath??this.current.taskPath;
  const nextTitle=patch.title??this.current.title;
  const nextGoal=patch.goalPath===undefined?this.current.goalPath:patch.goalPath||undefined;
  if(nextPath===this.current.taskPath&&nextTitle===this.current.title&&nextGoal===this.current.goalPath)return;
  const next:FocusState={...this.current,taskPath:nextPath,title:nextTitle};
  if(nextGoal)next.goalPath=nextGoal;
  else delete next.goalPath;
  this.commit(next);
 }

 markCheckinLogged(){
  if(!this.current||this.current.checkinLogged)return;
  this.commit({...this.current,checkinLogged:true});
 }

 markProgressLogged(){
  if(!this.current||this.current.progressLogged)return;
  this.commit({...this.current,progressLogged:true});
 }

 markSpentLogged(totalLoggedMinutes:number,date:string){
  if(!this.current)return;
  const {spentDismissed:_,spentNeedsConfirm:__,...rest}=this.current;
  this.commit({...rest,spentLogged:Math.max(1,Math.round(totalLoggedMinutes)),spentLoggedDate:date});
 }

 markSpentUndone(){
  if(!this.current)return;
  const {spentLogged:_,spentLoggedDate:__,spentNeedsConfirm:___,...rest}=this.current;
  this.commit({...rest,spentDismissed:true});
 }

 tick(){
  if(!this.current||this.current.phase!=='running')return;
  const result=tickFocus(this.current,this.host.now());
  if(result.justExpired){
   this.commit(result.state);
   this.host.onExpire?.(result.state);
   return;
  }
  this.host.onTick?.(this.current);
  for(const listener of this.tickListeners)listener(this.current);
 }

 dispose(){
  this.stopInterval();
  this.changeListeners.clear();
  this.tickListeners.clear();
 }

 private commit(next:FocusState|null){
  this.current=next;
  this.syncInterval();
  this.host.save(serializeFocusState(next));
  this.emitChange();
 }

 private emitChange(){
  this.host.onChange?.(this.current);
  for(const listener of this.changeListeners)listener(this.current);
 }

 private syncInterval(){
  if(this.current?.phase==='running'){
   if(this.intervalId===undefined)this.intervalId=this.host.setInterval(()=>this.tick(),1000);
  }else{
   this.stopInterval();
  }
 }

 private stopInterval(){
  if(this.intervalId!==undefined){
   this.host.clearInterval(this.intervalId);
   this.intervalId=undefined;
  }
 }
}

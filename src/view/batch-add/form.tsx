import { Platform, setIcon } from 'obsidian';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { TargetedEvent, TargetedKeyboardEvent } from 'preact';
import type HomePlugin from '../../main';
import type { Target } from '../../settings';
import type { Priority } from '../../task-view-settings';
import { indentOutlineText } from '../../workbench/batch-outline';
import { readLists, visibleLists } from '../../workbench/lists';
import type { LongTermGoal } from '../../workbench/long-term-goals';
import { priorities } from '../../workbench/metadata';
import { GOAL_TASK_SECTION } from '../../workbench/parse';
import type { WorkbenchService } from '../../workbench/service';
import { errorText, modKey, runAction } from '../dom';
import { attachLinkSuggest } from '../task-parts';
import { commitBatch } from './commit';
import { BATCH_DESTINATION_LOADING_TEXT, BATCH_PARENT_UNAVAILABLE_TEXT, BATCH_PREVIEW_EMPTY_TEXT, batchDestinationFailure, batchGoalName, buildBatchPreview, describeBatchDestination, parseBatchOutlineInput } from './preview';
import type { BatchAddHandle, BatchAddOptions, BatchAddResultInfo } from './types';

export interface BatchAddFormProps {
 plugin:HomePlugin;
 options:BatchAddOptions;
 taskSource:WorkbenchService;
 handle:{current?:BatchAddHandle};
 requestClose:()=>void;
 onWritten:(info:BatchAddResultInfo)=>void;
}

const STATE_OPTIONS:readonly ['pending'|'doing',string][]=[['pending','待开始'],['doing','进行中']];
const goalKey=(path:string)=>'wb-goal::'+path;

function Icon({name}:{name:string}){
 const host=useRef<HTMLSpanElement>(null);
 useLayoutEffect(()=>{const el=host.current;if(el)setIcon(el,name);},[name]);
 return <span class="wb-icon" aria-hidden="true" ref={host} />;
}

export function BatchAddForm({plugin,options,taskSource,handle,requestClose,onWritten}:BatchAddFormProps){
 const parent=options.parent;
 const baseDepth:(1|2|3)=parent?(parent.depth===2?3:2):1;
 const childTerm=parent?(parent.depth===2?'孙任务':'子任务'):'任务';
 const allowGoalPick=!taskSource.goal&&!parent;
 const placeholder=baseDepth===1
  ?'每行一条任务，可用 2 空格或 Tab 缩进创建子任务与孙任务（最多三层）\n例如：\n准备周报 !高 @明天\n  整理数据 @计划今天\n    核对口径\n  发给团队'
  :baseDepth===2
   ?'每行一条子任务，可用 2 空格或 Tab 缩进继续拆孙任务\n例如：\n整理数据 !高 @今天\n  核对口径\n发给团队 @明天'
   :'每行一条孙任务（三层已是上限，不支持继续缩进）\n例如：\n核对口径 !高\n确认截图 @明天';

 const [lists]=useState(()=>{
  const entries=taskSource.goal?[]:visibleLists(readLists(plugin.settings));
  if(options.list&&!taskSource.goal&&!entries.some(entry=>entry.name===options.list))entries.push({name:options.list,hidden:false});
  return entries;
 });
 const listNames=useMemo(()=>lists.map(entry=>entry.name),[lists]);

 const inputRef=useRef<HTMLTextAreaElement>(null);
 const destRef=useRef<HTMLSelectElement>(null);
 const submitRef=useRef<HTMLButtonElement>(null);
 const busyRef=useRef(false);
 const closedRef=useRef(false);
 const userPickedDest=useRef(false);
 const refreshSeq=useRef(0);

 const [text,setText]=useState('');
 const [priority,setPriority]=useState<Priority>('normal');
 const [state,setState]=useState<'pending'|'doing'>('pending');
 const [scheduled,setScheduled]=useState('');
 const [due,setDue]=useState('');
 const [focused,setFocused]=useState(!!options.focused);
 const [descendants,setDescendants]=useState(false);
 const [dest,setDest]=useState(options.list??'');
 const [goals,setGoals]=useState<LongTermGoal[]|undefined>(undefined);
 const [pendingGoalPath,setPendingGoalPath]=useState<string|undefined>(allowGoalPick?options.goalPath:undefined);
 const [target,setTarget]=useState<Target|undefined>(undefined);
 const [destination,setDestination]=useState<{state:'loading'}|{state:'ready'|'failed';text:string}>({state:'loading'});
 const [status,setStatus]=useState('');
 const [busy,setBusy]=useState(false);
 const [written,setWritten]=useState(false);

 const goalMap=useMemo(()=>new Map((goals??[]).map(goal=>[goalKey(goal.path),goal] as const)),[goals]);
 const goal=allowGoalPick?goalMap.get(dest):undefined;
 const goalTarget=!!(goal||pendingGoalPath||taskSource.goal);
 const activeSource=():WorkbenchService=>goal?plugin.goalTasks(goal.path):pendingGoalPath?plugin.goalTasks(pendingGoalPath):taskSource;
 const listName=dest||options.list||'';
 const currentText=()=>inputRef.current?.value??text;

 const parseNow=()=>parseBatchOutlineInput({
  text:currentText(),
  baseDepth,
  now:taskSource.capture.environment.now(),
  lists:listNames,
  listName,
  goal:goalTarget,
  defaults:{priority,scheduled,due,state,focused,applyToDescendants:baseDepth<3&&descendants},
 });
 const parsed=useMemo(parseNow,[text,priority,scheduled,due,state,focused,descendants,baseDepth,goalTarget,listNames,listName,taskSource]);
 const preview=useMemo(()=>buildBatchPreview(parsed,{goal:goalTarget,listName}),[parsed,goalTarget,listName]);

 const controlsDisabled=busy||written;
 const submitDisabled=controlsDisabled||preview.kind!=='tree'||!target||preview.total===0;
 const submitLabel=preview.kind==='tree'?`添加 ${preview.total} 条${childTerm}`:'添加'+childTerm;

 const refresh=async()=>{
  const seq=++refreshSeq.current;
  if(parent){
   if(!plugin.data.allowed(parent.path)){
    setTarget(undefined);
    setDestination({state:'failed',text:BATCH_PARENT_UNAVAILABLE_TEXT});
    return;
   }
   const nextTarget:Target={kind:'note',path:parent.path};
   setTarget(nextTarget);
   setDestination({state:'ready',text:describeBatchDestination({parent:{path:parent.path,name:taskSource.display(parent)||'未命名任务',childTerm},target:nextTarget,listName})});
   setStatus('');
   return;
  }
  const source=activeSource();
  const goalPath=goal?.path??pendingGoalPath;
  const view={goalSource:!!source.goal,listName};
  try{
   const nextTarget=await source.preview();
   if(closedRef.current||seq!==refreshSeq.current)return;
   setTarget(nextTarget);
   setDestination({state:'ready',text:describeBatchDestination({...view,target:nextTarget,...(goal?{goal:{title:goal.title}}:goalPath?{goalPath}:{})})});
   setStatus('');
  }catch{
   if(closedRef.current||seq!==refreshSeq.current)return;
   setTarget(undefined);
   setDestination({state:'failed',text:batchDestinationFailure({goal:!!goal,...view})});
  }
 };
 const refreshRef=useRef(refresh);
 refreshRef.current=refresh;

 const destinationKey=dest+'\u0000'+(pendingGoalPath??'')+'\u0000'+(goals?goals.length:-1);
 useLayoutEffect(()=>{void refreshRef.current();},[destinationKey]);
 useLayoutEffect(()=>{const el=destRef.current;if(el)el.value=dest;},[dest,goals]);

 useLayoutEffect(()=>{
  if(!allowGoalPick)return;
  let cancelled=false;
  const settle=()=>setPendingGoalPath(path=>path?undefined:path);
  void plugin.goals.list(false).then(all=>{
   if(cancelled)return;
   const active=all.filter(item=>item.status==='active').sort((a,b)=>Number(b.pinned)-Number(a.pinned)||a.title.localeCompare(b.title,'zh-CN'));
   if(!active.length){settle();return;}
   setGoals(active);
   if(pendingGoalPath&&!userPickedDest.current){
    setPendingGoalPath(undefined);
    if(active.some(item=>item.path===pendingGoalPath))setDest(goalKey(pendingGoalPath));
   }
  }).catch(()=>{if(!cancelled)settle();});
  return ()=>{cancelled=true;};
 },[allowGoalPick,plugin]);

 useLayoutEffect(()=>{
  const el=inputRef.current;
  if(!el)return;
  closedRef.current=false;
  const suggest=attachLinkSuggest(plugin,el);
  if(!Platform.isMobile)el.focus();
  return ()=>{suggest.dispose();closedRef.current=true;};
 },[plugin]);

 useLayoutEffect(()=>{
  handle.current={
   isDirty:()=>(inputRef.current?.value??'').trim()!=='',
   isBusy:()=>busyRef.current,
   focusInput:()=>inputRef.current?.focus(),
   submit:()=>submitRef.current?.click(),
  };
  return ()=>{handle.current=undefined;};
 },[handle]);

 const submit=async()=>{
  if(busyRef.current||!target)return;
  const {result}=parseNow();
  if(!result.totalNodes||result.errors.length)return;
  busyRef.current=true;
  setBusy(true);
  setStatus('正在写入…');
  const goalPath=goal?.path??pendingGoalPath??taskSource.goal?.path;
  const goalName=goal?.title??(goalPath?batchGoalName(goalPath):'');
  try{
   const info=await commitBatch({source:activeSource(),parent,goalPath,goalName,defaultList:goalPath?GOAL_TASK_SECTION.heading:dest,roots:result.roots,target});
   setWritten(true);
   onWritten(info);
  }catch(error){
   setStatus(errorText(error)+'。输入已保留。');
  }finally{
   busyRef.current=false;
   if(!closedRef.current)setBusy(false);
  }
 };

 const onDestChange=(event:TargetedEvent<HTMLSelectElement>)=>{
  userPickedDest.current=true;
  setPendingGoalPath(undefined);
  setDest(event.currentTarget.value);
 };
 const onPriority=(event:TargetedEvent<HTMLSelectElement>)=>setPriority(event.currentTarget.value as Priority);
 const onState=(event:TargetedEvent<HTMLSelectElement>)=>setState(event.currentTarget.value==='doing'?'doing':'pending');
 const onScheduled=(event:TargetedEvent<HTMLInputElement>)=>setScheduled(event.currentTarget.value);
 const onDue=(event:TargetedEvent<HTMLInputElement>)=>setDue(event.currentTarget.value);
 const onFocused=(event:TargetedEvent<HTMLInputElement>)=>setFocused(event.currentTarget.checked);
 const onDescendants=(event:TargetedEvent<HTMLInputElement>)=>setDescendants(event.currentTarget.checked);
 const onInput=(event:TargetedEvent<HTMLTextAreaElement>)=>setText(event.currentTarget.value);
 const onKeyDownOutline=(event:TargetedKeyboardEvent<HTMLTextAreaElement>)=>{
  if(event.isComposing||event.key!=='Tab'||event.ctrlKey||event.metaKey||event.altKey)return;
  event.preventDefault();
  const textarea=event.currentTarget;
  const start=textarea.selectionStart??0;
  const end=textarea.selectionEnd??start;
  const next=indentOutlineText(textarea.value,start,end,event.shiftKey);
  textarea.value=next.text;
  textarea.setSelectionRange(next.start,next.end);
  textarea.dispatchEvent(new Event('input',{bubbles:true}));
 };
 const refreshClick=()=>{if(!busyRef.current)return refresh();};

 return (
  <>
   <div class="wb-destination wb-batch-dest">
    <label class="wb-destination-list" hidden={!!(taskSource.goal||parent)}>
     <span>写入位置</span>
     <select ref={destRef} aria-label="写入清单或目标" data-wb-focus="batch-add-dest" disabled={controlsDisabled} value={dest} onChange={onDestChange} onInput={onDestChange}>
      {goals?(
       <>
        <optgroup label={plugin.t('listDestGroup')}>{lists.map(entry=><option value={entry.name}>{entry.name}</option>)}</optgroup>
        <optgroup label={plugin.t('goalDestGroup')}>{goals.map(item=><option value={goalKey(item.path)}>{item.title}</option>)}</optgroup>
       </>
      ):lists.map(entry=><option value={entry.name}>{entry.name}</option>)}
     </select>
    </label>
    <p class="wb-hint">{destination.state==='loading'?BATCH_DESTINATION_LOADING_TEXT:destination.text}</p>
    <button type="button" class="wb-text-button" disabled={controlsDisabled} onClick={()=>runAction(refreshClick)}>刷新写入位置</button>
   </div>
   <div class="wb-batch-defaults">
    <div class="wb-batch-defaults-grid">
     <label class="wb-field">默认优先级<select aria-label="默认优先级" data-wb-focus="batch-add-priority" disabled={controlsDisabled} value={priority} onChange={onPriority} onInput={onPriority}>{Object.entries(priorities).map(([value,info])=><option value={value}>{value==='normal'?'无优先级':info.label}</option>)}</select></label>
     <label class="wb-field">初始状态<select aria-label="初始状态" data-wb-focus="batch-add-state" disabled={controlsDisabled} value={state} onChange={onState} onInput={onState}>{STATE_OPTIONS.map(([value,label])=><option value={value}>{label}</option>)}</select></label>
     <label class="wb-field">计划日期<input type="date" aria-label="默认计划日期" data-wb-focus="batch-add-scheduled" disabled={controlsDisabled} value={scheduled} onChange={onScheduled} onInput={onScheduled} /></label>
     <label class="wb-field">截止日期<input type="date" aria-label="默认截止日期" data-wb-focus="batch-add-due" disabled={controlsDisabled} value={due} onChange={onDue} onInput={onDue} /></label>
    </div>
    <div class="wb-batch-toggles">
     <label class="wb-batch-toggle"><input type="checkbox" class="wb-batch-check" data-wb-focus="batch-add-focus" disabled={controlsDisabled} checked={focused} onChange={onFocused} onInput={onFocused} /><span>{goalTarget?'默认标记关注':'默认加入今日聚焦'}</span></label>
     <label class="wb-batch-toggle" hidden={baseDepth===3}><input type="checkbox" class="wb-batch-check" data-wb-focus="batch-add-descendants" disabled={controlsDisabled} checked={descendants} onChange={onDescendants} onInput={onDescendants} /><span>同时应用到下级子任务</span></label>
    </div>
   </div>
   <label class="wb-field wb-batch-input-field">
    <span class="wb-batch-input-head"><span>{parent?'批量'+childTerm+'大纲':'批量任务大纲'}</span><span class="wb-batch-input-tip">{'支持单行覆盖：!高 @明天 @计划今天 @进行中 *'+(baseDepth===1&&!taskSource.goal?' #清单':'')}</span></span>
    <textarea ref={inputRef} class="wb-batch-textarea" rows={8} aria-label="批量任务大纲" data-wb-focus="batch-add-input" placeholder={placeholder} disabled={controlsDisabled} value={text} onInput={onInput} onKeyDown={onKeyDownOutline} />
   </label>
   <div class={'wb-batch-preview'+(preview.kind==='errors'?' has-errors':'')}>
    <div class="wb-batch-preview-head">{preview.kind==='empty'?BATCH_PREVIEW_EMPTY_TEXT:preview.kind==='errors'?`发现 ${preview.count} 处问题，修正后即可写入`:preview.summary}</div>
    <div class="wb-batch-preview-body">
     {preview.kind==='errors'?<ul class="wb-batch-errors">{preview.items.map(item=><li class="wb-batch-error-item">{item.text}</li>)}</ul>:null}
     {preview.kind==='tree'?<div class="wb-batch-tree">{preview.rows.map(row=>(
      <div class="wb-batch-preview-row" style={{'--wb-preview-depth':String(row.depth)}}>
       <span class={'wb-batch-preview-mark'+(row.doing?' is-doing':'')}><Icon name={row.doing?'play':'circle'} /></span>
       <span class="wb-batch-preview-title">{row.title}</span>
       <span class="wb-batch-preview-meta">{row.chips.map(chip=><span class={'wb-batch-chip'+(chip.tone?' '+chip.tone:'')}>{chip.label}</span>)}</span>
      </div>
     ))}</div>:null}
    </div>
   </div>
   <p class="wb-form-status" role="status" aria-live="polite">{status||null}</p>
   <div class="wb-modal-actions">
    <span class="wb-kbd-hint">{modKey()+' + Enter 保存 · Tab 缩进'}</span>
    <button type="button" class="wb-quiet" disabled={busy} onClick={()=>requestClose()}>取消</button>
    <button ref={submitRef} type="button" class="wb-primary" data-wb-focus="batch-add-submit" disabled={submitDisabled} onClick={()=>runAction(submit)}>{submitLabel}</button>
   </div>
  </>
 );
}

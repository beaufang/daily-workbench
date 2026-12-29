import { Platform } from 'obsidian';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { TargetedEvent, TargetedKeyboardEvent } from 'preact';
import type HomePlugin from '../../main';
import { Icon } from '../modal';
import { useTaskDestination } from '../task-destination';
import type { Priority } from '../../task-view-settings';
import { indentOutlineText } from '../../workbench/batch-outline';
import { priorities } from '../../workbench/metadata';
import { GOAL_TASK_SECTION } from '../../workbench/parse';
import type { WorkbenchService } from '../../workbench/service';
import { errorText, modKey, runAction } from '../dom';
import { attachLinkSuggest } from '../task-parts';
import { commitBatch } from './commit';
import { BATCH_PREVIEW_EMPTY_TEXT, buildBatchPreview, parseBatchOutlineInput } from './preview';
import type { TaskEntryHandle } from '../modals/task-entry';
import type { BatchAddOptions, BatchAddResultInfo } from './types';

export interface BatchAddFormProps {
 plugin:HomePlugin;
 options:BatchAddOptions;
 taskSource:WorkbenchService;
 handle:{current?:TaskEntryHandle};
 requestClose:()=>void;
 onWritten:(info:BatchAddResultInfo)=>void;
}

const STATE_OPTIONS:readonly ['pending'|'doing',string][]=[['pending','待开始'],['doing','进行中']];
export function BatchAddForm({plugin,options,taskSource,handle,requestClose,onWritten}:BatchAddFormProps){
 const parent=options.parent;
 const baseDepth:(1|2|3)=parent?(parent.depth===2?3:2):1;
 const childTerm=parent?(parent.depth===2?'孙任务':'子任务'):'任务';
 const placeholder=baseDepth===1
  ?'每行一条任务，可用 2 空格或 Tab 缩进创建子任务与孙任务（最多三层）\n例如：\n准备周报 !高 @明天\n  整理数据 @计划今天\n    核对口径\n  发给团队'
  :baseDepth===2
   ?'每行一条子任务，可用 2 空格或 Tab 缩进继续拆孙任务\n例如：\n整理数据 !高 @今天\n  核对口径\n发给团队 @明天'
   :'每行一条孙任务（三层已是上限，不支持继续缩进）\n例如：\n核对口径 !高\n确认截图 @明天';

 const inputRef=useRef<HTMLTextAreaElement>(null);
 const submitRef=useRef<HTMLButtonElement>(null);
 const busyRef=useRef(false);
 const closedRef=useRef(false);

 const [text,setText]=useState('');
 const [priority,setPriority]=useState<Priority>('normal');
 const [state,setState]=useState<'pending'|'doing'>('pending');
 const [scheduled,setScheduled]=useState('');
 const [due,setDue]=useState('');
 const [focused,setFocused]=useState(!!options.focused);
 const [descendants,setDescendants]=useState(false);
 const [status,setStatus]=useState('');
 const [busy,setBusy]=useState(false);
 const [written,setWritten]=useState(false);

 const destination=useTaskDestination(plugin,taskSource,options,setStatus);
 const {goalTarget,listName,listNames}=destination;
 const parseNow=(value:string)=>parseBatchOutlineInput({
  text:value,
  baseDepth,
  now:taskSource.capture.environment.now(),
  lists:listNames,
  listName,
  goal:goalTarget,
  defaults:{priority,scheduled,due,state,focused,applyToDescendants:baseDepth<3&&descendants},
 });
 const parsed=useMemo(()=>parseNow(text),[text,priority,scheduled,due,state,focused,descendants,baseDepth,goalTarget,listNames,listName,taskSource]);
 const preview=useMemo(()=>buildBatchPreview(parsed,{goal:goalTarget,listName}),[parsed,goalTarget,listName]);

 const controlsDisabled=busy||written;
 const submitDisabled=controlsDisabled||preview.kind!=='tree'||!destination.ready||preview.total===0;
 const submitLabel=preview.kind==='tree'?`添加 ${preview.total} 条${childTerm}`:'添加'+childTerm;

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
  const current=destination.selection();
  if(busyRef.current||written||!current)return;
  const {source,target,goalPath,goalName}=current;
  const {result}=parseNow(inputRef.current?.value??text);
  if(!result.totalNodes||result.errors.length)return;
  busyRef.current=true;
  setBusy(true);
  setStatus('正在写入…');
  let info:BatchAddResultInfo;
  try{
   info=await commitBatch({source,parent,goalPath,goalName,defaultList:goalPath?GOAL_TASK_SECTION.heading:listName,roots:result.roots,target});
  }catch(error){
   setStatus(errorText(error)+'。输入已保留。');
   return;
  }finally{
   busyRef.current=false;
   if(!closedRef.current)setBusy(false);
  }
  setWritten(true);
  onWritten(info);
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
  textarea.dispatchEvent(new (textarea.ownerDocument.defaultView??window).Event('input',{bubbles:true}));
 };

 return (
  <>
   {destination.field(controlsDisabled,true)}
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

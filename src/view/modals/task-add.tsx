import { Platform } from 'obsidian';
import { calendarDate, localCalendar } from '../../capture-service';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type HomePlugin from '../../main';
import { dueDisplay, priorities, scheduledDisplay } from '../../workbench/metadata';
import { GOAL_TASK_SECTION, type WorkbenchRecord } from '../../workbench/parse';
import type { WorkbenchService } from '../../workbench/service';
import type { Priority } from '../../task-view-settings';
import { errorText, modKey, runAction } from '../dom';
import { TaskEntryModal, type TaskEntryHandle } from './task-entry';
import { Icon } from '../modal';
import { NotePickerModal } from './pickers';
import { useTaskDestination } from '../task-destination';
import { attachLinkSuggest, attachLinkTitlePaste, attachTaskFormatKeys } from '../task-parts';
export interface TaskDraft {title:string;note:string;source:string;due?:string;scheduled?:string;priority?:Priority;list?:string;goalPath?:string;focused?:boolean;pinned?:boolean;state?:'pending'|'doing';recurrence?:string;parent?:WorkbenchRecord;hint?:string;modalTitle?:string}
interface AddedTask {list:string;goalPath?:string;title:string;id:string;undo:()=>Promise<void>}
interface TaskFormProps {
 plugin:HomePlugin;
 list:string;
 source:WorkbenchService;
 draft?:TaskDraft;
 focused:boolean;
 handle:{current?:TaskEntryHandle};
 cancel:()=>void;
 written:(info:AddedTask)=>void;
}

export class AddModal extends TaskEntryModal {
 constructor(plugin:HomePlugin,readonly list:string,readonly draft?:TaskDraft,readonly created?:(info:AddedTask)=>void,readonly focused=false,private readonly taskSource:WorkbenchService=plugin.workbench){
  super(plugin,'放弃未保存的任务？');
 }

 onOpen(){
  const title=this.draft?(this.draft.modalTitle||'从记录创建任务'):'添加任务';
  this.mount(title,<TaskForm plugin={this.plugin} list={this.list} draft={this.draft} source={this.taskSource} focused={this.focused}
   handle={this.handle} cancel={()=>this.close()} written={info=>this.written(()=>this.created?.(info))}/>);
 }
}

function TaskForm({plugin,list,source,draft,focused,handle,cancel,written}:TaskFormProps){
 const parent=draft?.parent;
 const [today]=useState(()=>calendarDate(localCalendar(plugin.workbench.capture.environment.now())));
 const title=useRef<HTMLInputElement>(null);
 const link=useRef<HTMLInputElement>(null);
 const steps=useRef<HTMLTextAreaElement>(null);
 const note=useRef<HTMLTextAreaElement>(null);
 const priority=useRef<HTMLSelectElement>(null);
 const due=useRef<HTMLInputElement>(null);
 const scheduled=useRef<HTMLInputElement>(null);
 const submit=useRef<HTMLButtonElement>(null);
 const busy=useRef(false);
 const [saving,setSaving]=useState(false);
 const [status,setStatus]=useState('');
 const [rank,setRank]=useState<Priority>(draft?.priority??'normal');
 const [hasTitle,setHasTitle]=useState(!!draft?.title.trim());
 const [dueDate,setDueDate]=useState(draft?.due??'');
 const [scheduledDate,setScheduledDate]=useState(draft?.scheduled??'');
 const destination=useTaskDestination(plugin,source,{list,parent,goalPath:draft?.goalPath},setStatus);
 const scheduleInfo=scheduledDate?scheduledDisplay(scheduledDate,today,false):undefined;
 const dueInfo=dueDate?dueDisplay(dueDate,today,false):undefined;

 useLayoutEffect(()=>{
  const name=title.current!,reference=link.current!,outline=steps.current!,memo=note.current!;
  const suggests=[attachLinkSuggest(plugin,name),attachLinkSuggest(plugin,reference)];
  const keys=[attachTaskFormatKeys(plugin.app,name,reference),attachTaskFormatKeys(plugin.app,outline),attachTaskFormatKeys(plugin.app,memo)];
  attachLinkTitlePaste(memo);
  if(!Platform.isMobile){name.focus();if(draft)name.select();}
  return ()=>{for(const stop of keys)stop();for(const suggest of suggests)suggest.dispose();};
 },[plugin,draft]);

 const values=()=>({
  title:title.current!.value,reference:link.current!.value,steps:steps.current!.value,
  priority:priority.current!.value as Priority,scheduled:scheduled.current!.value,due:due.current!.value,note:note.current!.value,
 });
 useLayoutEffect(()=>{
  const initial=JSON.stringify(values());
  handle.current={
   isBusy:()=>busy.current,
   isDirty:()=>initial!==JSON.stringify(values())||destination.isChanged(),
   focusInput:()=>title.current?.focus(),
   submit:()=>submit.current?.click(),
  };
  return ()=>{handle.current=undefined;};
 },[handle]);

 const pickNote=()=>new NotePickerModal(plugin,path=>runAction(async()=>{
  const value=await plugin.data.shortestLinkPath(path);
  if(link.current){
   link.current.value='[['+value+']]';
   link.current.dispatchEvent(new link.current.ownerDocument.defaultView!.Event('input',{bubbles:true}));
  }
 })).load();

 const save=async()=>{
  const current=destination.selection();
  if(busy.current||!current)return;
  const {target,source:service,goalPath,goalName}=current;
  const {steps:outline,...fields}=values();
  if(!fields.title.trim()){setStatus('请填写任务名称');title.current?.focus();return;}
  busy.current=true;
  setSaving(true);
  setStatus('正在写入…');
  const selectedList=goalPath?GOAL_TASK_SECTION.heading:destination.listName;
  const input={...fields,focused,pinned:draft?.pinned,state:draft?.state,recurrence:draft?.recurrence};
  let added;
  try{
   added=parent?await service.addSubtask(parent,input):await service.add(selectedList,{...input,steps:outline.split(/\r?\n/)},target);
  }catch(error){
   busy.current=false;
   setSaving(false);
   setStatus(errorText(error)+'。输入已保留。');
   return;
  }
  written({list:parent?.list??(goalPath?goalName:selectedList),...(goalPath?{goalPath}:{}),title:fields.title.trim(),id:added.id,undo:added.undo});
 };

 return <>
  <label class="wb-field">名称<input type="text" aria-label="名称" ref={title} disabled={saving} defaultValue={draft?.title??''}
   placeholder={draft?'把这条记录提炼成一句行动':'要做什么？'} onInput={e=>setHasTitle(!!e.currentTarget.value.trim())}/></label>
  <label class="wb-field">链接或笔记（可选）<div class="wb-field-row">
   <input type="text" aria-label="链接或笔记（可选）" ref={link} disabled={saving} placeholder="https://… 或 [[笔记]]"/>
   <button type="button" class="wb-pick" aria-label="选择笔记" onClick={()=>runAction(pickNote)}><Icon name="file-search"/></button>
  </div></label>
  <label class="wb-field" hidden={!!parent}>子任务（可选）<textarea rows={4} aria-label="子任务（可选）" ref={steps}
   disabled={saving} placeholder="每行一个子任务；缩进两个空格＝下一层（最多三层）"/></label>
  <label class="wb-field">优先级<select aria-label="优先级" ref={priority} disabled={saving} value={rank} onChange={e=>setRank(e.currentTarget.value as Priority)} onInput={e=>setRank(e.currentTarget.value as Priority)}>
   {Object.entries(priorities).map(([value,info])=><option key={value} value={value}>{value==='normal'?'无优先级':info.label}</option>)}
  </select></label>
  <div class="wb-field-grid">
   <label class="wb-field">计划日期<input type="date" aria-label="计划日期" ref={scheduled} disabled={saving}
    value={scheduledDate} onInput={e=>setScheduledDate(e.currentTarget.value)}/>
    <p class={'wb-due-hint wb-sched-hint'+(scheduleInfo?' is-scheduled':'')}>{scheduleInfo?.phrase||scheduleInfo?.text}</p>
   </label>
   <label class="wb-field">截止日期<input type="date" aria-label="截止日期" ref={due} disabled={saving}
    value={dueDate} onInput={e=>setDueDate(e.currentTarget.value)}/>
    <p class={'wb-due-hint'+(dueInfo?' is-'+dueInfo.level:'')}>{dueInfo?.phrase}</p>
   </label>
  </div>
  <label class="wb-field">备注<textarea aria-label="备注" rows={4} ref={note} disabled={saving}
   defaultValue={draft?.note??''} placeholder="补充背景、操作说明或相关信息"/></label>
  {draft&&<p class="wb-hint">{draft.hint||('来源记录：'+draft.source+'。任务写入今天日记，备注保留来源链接，原记录不变。')}</p>}
  {destination.field(saving,false)}
  <p class="wb-form-status" role="status" aria-live="polite">{status}</p>
  <div class="wb-modal-actions">
   <span class="wb-kbd-hint">{modKey()+' + Enter 保存'}</span>
   <button type="button" class="wb-quiet" disabled={saving} onClick={cancel}>取消</button>
   <button type="button" class="wb-primary" ref={submit} disabled={saving||!destination.ready||!hasTitle} onClick={()=>runAction(save)}>{draft?'创建任务':'添加任务'}</button>
  </div>
 </>;
}

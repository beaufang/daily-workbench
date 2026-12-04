import { Modal, Notice } from 'obsidian';
import { calendarDate, localCalendar } from '../../capture-service';
import type { Target } from '../../settings';
import type HomePlugin from '../../main';
import { readLists, visibleLists } from '../../workbench/lists';
import { priorities } from '../../workbench/metadata';
import type { WorkbenchService } from '../../workbench/service';
import type { Priority } from '../../task-view-settings';
import { button, errorText, modalGate, node, shortcutHint } from '../dom';
import { attachLinkSuggest, attachTaskFormatKeys, detailFields, linkField } from '../task-parts';
export interface TaskDraft {title:string;note:string;source:string;due?:string;priority?:Priority;list?:string;focused?:boolean;hint?:string;modalTitle?:string}
export class AddModal extends Modal {
 private target?:Target;private busy=false;private closed=false;
 private finished=false;private gate?:HTMLElement;private baseline='';private signature=()=>'';
 private submitKeys?:(event:KeyboardEvent)=>void;
 constructor(readonly plugin:HomePlugin,readonly list:string,readonly draft?:TaskDraft,readonly created?:(info:{list:string;title:string;id:string;undo:()=>Promise<void>})=>void,readonly focused=false,private readonly taskSource:WorkbenchService=plugin.workbench){super(plugin.app);}
 onClose(){this.contentEl.ownerDocument.defaultView?.removeEventListener('keydown',this.submitKeys??(()=>{}),true);this.submitKeys=undefined;this.closed=true;}
 close(){this.requestClose();}
 private dirty(){return this.signature()!==this.baseline;}
 private requestClose(){
  if(this.busy)return;
  if(this.dirty()){this.showGate();return;}
  this.finish();
 }
 private finish(){if(this.finished)return;this.finished=true;super.close();}
 private showGate(){
  if(this.gate)return;
  this.gate=modalGate(this.contentEl,'放弃未保存的任务？',()=>{this.gate?.remove();this.gate=undefined;this.finish();},()=>{this.gate?.remove();this.gate=undefined;this.contentEl.querySelector<HTMLInputElement>('[aria-label="名称"]')?.focus();});
 }
 onOpen(){
  const el=this.contentEl;el.classList.add('wb-modal');this.titleEl.classList.add('wb-modal-title');this.titleEl.textContent=this.draft?(this.draft.modalTitle||'从记录创建任务'):'添加任务';
  const field=(label:string,placeholder:string,multi=false)=>{const group=node('label',el,'wb-field',label);const input=multi?node('textarea',group):node('input',group);input.placeholder=placeholder;input.setAttribute('aria-label',label);if(input instanceof HTMLTextAreaElement)input.rows=4;else input.type='text';return input;};
  const title=field('名称',this.draft?'把这条记录提炼成一句行动':'要做什么？');
  if(this.draft)title.value=this.draft.title;
  attachLinkSuggest(this.plugin,title as HTMLInputElement);
  const link=linkField(el,this.plugin,'链接或笔记（可选）','');
  attachTaskFormatKeys(this.app,title,link);
  const steps=field('子任务（可选）','每行一个子任务；缩进两个空格＝下一层（最多三层）',true);
  attachTaskFormatKeys(this.app,steps);
  const details=detailFields(el,this.app,calendarDate(localCalendar(this.plugin.workbench.capture.environment.now())),this.draft?{priority:this.draft.priority??'normal',due:this.draft.due??'',note:this.draft.note}:undefined);
  if(this.draft)node('p',el,'wb-hint',this.draft.hint||('来源记录：'+this.draft.source+'。任务写入今天日记，备注保留来源链接，原记录不变。'));
  const destination=node('div',el,'wb-destination');
  const lists=this.taskSource.goal?[]:visibleLists(readLists(this.plugin.settings));if(this.list&&!lists.some(entry=>entry.name===this.list))lists.push({name:this.list,hidden:false});
  const listLabel=node('label',destination,'wb-destination-list');node('span',listLabel,'','清单');
  const listPick=node('select',listLabel);listPick.setAttribute('aria-label','写入清单');
  for(const entry of lists){const option=node('option',listPick,'',entry.name);option.value=entry.name;}
  listPick.value=this.list;
  if(this.taskSource.goal)listLabel.hidden=true;
  const destinationText=node('p',destination,'wb-hint','正在读取写入位置…');
  const status=node('p',el,'wb-form-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const actions=node('div',el,'wb-modal-actions');shortcutHint(actions);const cancel=button(actions,'取消',()=>this.requestClose(),'wb-quiet');
  const submit=button(actions,this.draft?'创建任务':'添加任务',async()=>{
   if(this.busy||!this.target)return;if(!title.value.trim()){status.textContent='请填写任务名称';title.focus();return;}this.busy=true;submit.disabled=true;cancel.disabled=true;for(const control of [title,link,steps,details.priority,details.due,details.note,listPick])control.disabled=true;status.textContent='正在写入…';
   const list=listPick.value;let written=false;
   try{const added=await this.taskSource.add(list,{title:title.value,reference:link.value,steps:steps.value.split(/\r?\n/),priority:details.priority.value as Priority,due:details.due.value,note:details.note.value,focused:this.focused},this.target);written=true;this.created?.({list,title:title.value.trim(),id:added.id,undo:added.undo});this.plugin.refresh();this.finish();}
   catch(error){status.textContent=errorText(error)+'。输入已保留。';}
   finally{this.busy=false;submit.disabled=!this.target||!title.value.trim();cancel.disabled=false;if(!written)for(const control of [title,link,steps,details.priority,details.due,details.note,listPick])control.disabled=false;}
  },'wb-primary');submit.disabled=true;
  title.addEventListener('input',()=>{if(!this.busy)submit.disabled=!this.target||!title.value.trim();});
  const refresh=async()=>{try{this.target=await this.taskSource.preview();if(!this.closed){destinationText.textContent='写入：'+this.target.path+(this.taskSource.goal?'':' · 清单「'+listPick.value+'」');submit.disabled=!title.value.trim();status.textContent='';}}catch{this.target=undefined;destinationText.textContent=this.taskSource.goal?'请检查目标笔记是否仍在指定目录。':'请启用核心日记，并在工作台设置中允许日记目录。';submit.disabled=true;}};
  listPick.addEventListener('change',()=>{if(this.target)destinationText.textContent='写入：'+this.target.path+' · 清单「'+listPick.value+'」';});
  button(destination,'刷新写入位置',refresh,'wb-text-button');void refresh();
  this.signature=()=>JSON.stringify([title.value,link.value,steps.value,details.priority.value,details.due.value,details.note.value,listPick.value]);this.baseline=this.signature();
  el.addEventListener('keydown',e=>{
   if(e.isComposing)return;
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.requestClose();return;}
  },true);
  this.submitKeys=(event:KeyboardEvent)=>{
   if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.isComposing)return;
   const target=event.target;
   if(!(target instanceof Node)||!el.contains(target))return;
   event.preventDefault();event.stopImmediatePropagation();submit.click();
  };
  el.ownerDocument.defaultView?.addEventListener('keydown',this.submitKeys,true);
  title.focus();if(this.draft)title.select();
 }
}

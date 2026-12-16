import { Modal } from 'obsidian';
import { agentSourceCitation, type AgentTaskDraft } from '../../agent-gateway';
import type HomePlugin from '../../main';
import type { Target } from '../../settings';
import type { Priority } from '../../task-view-settings';
import { readLists, visibleLists } from '../../workbench/lists';
import { priorities } from '../../workbench/metadata';
import { button, errorText, node } from '../dom';
import { bindRecordPrivacy } from '../record-compose-parts';

interface TaskFields {
 keep:HTMLInputElement;
 title:HTMLInputElement;
 list:HTMLSelectElement;
 due:HTMLInputElement;
 priority:HTMLSelectElement;
 steps:HTMLTextAreaElement;
 source:HTMLInputElement;
}

export class AgentTaskReviewModal extends Modal {
 private fields:TaskFields[]=[];
 private baseline?:{target:Target;contents:string|null};
 private busy=false;
 private closed=false;
 private status?:HTMLElement;
 private location?:HTMLElement;
 private summary?:HTMLElement;
 private toggleAll?:HTMLButtonElement;
 private submit?:HTMLButtonElement;

 constructor(
  readonly plugin:HomePlugin,
  private readonly drafts:readonly AgentTaskDraft[],
  private readonly saved:(count:number,undo:()=>Promise<void>)=>void,
  private readonly closedReview:()=>void,
 ){super(plugin.app);}

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-review-modal');
  this.titleEl.textContent='审阅任务草稿';
  this.titleEl.classList.add('wb-modal-title');
  const el=this.contentEl;
  el.classList.add('wb-modal','wb-agent-review');
  const lists=visibleLists(readLists(this.plugin.settings)).map(list=>list.name);
  const metaBar=node('div',el,'wb-agent-bar');
  const metaLeft=node('div',metaBar,'wb-agent-bar-left');
  this.location=node('span',metaLeft,'wb-hint','正在检查写入位置…');
  this.summary=node('span',metaLeft,'wb-review-stat','');
  this.toggleAll=button(metaBar,'取消全选',()=>{
   const allChecked=this.fields.every(row=>row.keep.checked);
   for(const row of this.fields)row.keep.checked=!allChecked;
   this.sync();
  },'wb-review-pill');
  const listWrap=node('div',el,'wb-agent-list');
  for(const [index,draft] of this.drafts.entries())this.fields.push(this.taskFields(listWrap,draft,lists,index));
  this.status=node('p',el,'wb-form-status');
  this.status.setAttribute('role','status');
  const actions=node('div',el,'wb-modal-actions');
  button(actions,'更新写入位置',()=>this.readTarget(),'wb-text-button');
  button(actions,'取消',()=>this.close(),'wb-quiet');
  this.submit=button(actions,'确认写入',()=>this.confirm(),'wb-primary');
  this.submit.dataset.wbFocus='agent-confirm-tasks';this.submit.disabled=true;
  this.sync();
  void this.readTarget();
 }
 close(){if(!this.busy)super.close();}
 onClose(){this.closed=true;this.closedReview();}
 private taskFields(host:HTMLElement,draft:AgentTaskDraft,lists:string[],index:number):TaskFields{
  const group=node('fieldset',host,'wb-agent-task');
  const legend=node('legend',group);
  const label=node('label',legend,'wb-agent-keep');
  const keep=node('input',label,'wb-checkbox');keep.type='checkbox';keep.checked=true;
  keep.setAttribute('aria-label','保留任务草稿 '+String(index+1));
  node('span',label,'','任务 '+String(index+1));
  keep.addEventListener('change',()=>this.sync());
  const input=(parent:HTMLElement,name:string,value:string,type='text')=>{
   const field=node('label',parent,'wb-field',name);
   const control=node('input',field);control.type=type;control.value=value;
   return control;
  };
  const title=input(group,'名称',draft.title);
  title.maxLength=1000;
  const grid=node('div',group,'wb-agent-grid');
  const list=node('select',node('label',grid,'wb-field','清单'));
  for(const name of lists)node('option',list,'',name).value=name;
  if(lists.includes(draft.list))list.value=draft.list;
  const due=input(grid,'截止日期',draft.due,'date');
  const priority=node('select',node('label',grid,'wb-field','优先级'));
  for(const [key,item] of Object.entries(priorities))node('option',priority,'',item.label).value=key;
  priority.value=draft.priority;
  const extra=node('details',group,'wb-agent-extra');
  extra.open=!!(draft.steps.length||draft.source);
  node('summary',extra,'',draft.steps.length||draft.source?'子任务与来源':'补充子任务或来源（可选）');
  const steps=node('textarea',node('label',extra,'wb-field','子任务'));
  steps.rows=3;steps.value=draft.steps.join('\n');steps.placeholder='每行一项。缩进两个空格添加孙任务。';
  const source=input(extra,'来源记录',draft.source);
  source.placeholder='[[日记#时间标题]]';
  return {keep,title,list,due,priority,steps,source};
 }
 private sync(){
  const selected=this.fields.filter(row=>row.keep.checked).length;
  if(this.summary)this.summary.textContent='已选 '+selected+' / '+this.fields.length+' 项';
  if(this.toggleAll){
   this.toggleAll.textContent=selected===this.fields.length?'取消全选':'全选';
   this.toggleAll.disabled=this.busy;
  }
  if(this.submit)this.submit.disabled=this.busy||!this.baseline||!this.fields.some(row=>row.keep.checked&&row.list.value);
 }
 private async readTarget(){
  if(this.busy)return;
  this.baseline=undefined;this.sync();
  try{
   const target=await this.plugin.workbench.preview();
   const file=await this.plugin.data.stat(target.path);
   const contents=file?await this.plugin.data.read(target.path):null;
   if(this.closed)return;
   this.baseline={target,contents};
   if(this.location)this.location.textContent='写入今日日记 '+target.path;
   if(this.status)this.status.textContent='';
  }catch(error){if(this.status)this.status.textContent=errorText(error);}
  finally{this.sync();}
 }
 private async confirm(){
  if(this.busy||!this.baseline)return;
  const baseline=this.baseline;
  const fields=this.fields.filter(row=>row.keep.checked);
  if(!fields.length)return;
  this.busy=true;this.sync();
  const controls=Array.from(this.contentEl.querySelectorAll<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>('input,textarea,select'));
  for(const control of controls)control.disabled=true;
  if(this.status)this.status.textContent='正在写入…';
  try{
   const sources=fields.some(row=>row.source.value.trim());
   const records=sources?(await this.plugin.records.snapshot()).items:[];
   if(sources)await this.plugin.data.ensureLinkCandidates();
   const allowed=new Set(visibleLists(readLists(this.plugin.settings)).map(list=>list.name));
   const requests=fields.map(row=>{
    if(!allowed.has(row.list.value))throw Error('请选择一个当前可见的清单。');
    const source=row.source.value.trim();
    const note=source?'来源：'+agentSourceCitation(this.plugin,source,records):'';
    return {list:row.list.value,input:{title:row.title.value,steps:row.steps.value.split(/\r?\n/),due:row.due.value,priority:row.priority.value as Priority,note}};
   });
   const result=await this.plugin.workbench.addMany(requests,baseline.target,baseline.contents);
   this.saved(result.ids.length,result.undo);
   super.close();
  }catch(error){
   if(this.status)this.status.textContent=errorText(error)+'。草稿已保留，可更新写入位置后重试。';
  }finally{
   this.busy=false;this.sync();
   for(const control of controls)control.disabled=false;
  }
 }
}

export class AgentRecordReviewModal extends Modal {
 private unbindPrivacy?:()=>void;
 constructor(
  readonly plugin:HomePlugin,
  private readonly draft:string,
  private readonly apply:(draft:string,mode:'replace'|'append')=>Promise<void>,
  private readonly closedReview:()=>void,
 ){super(plugin.app);}
 onClose(){this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.closedReview();}
 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-review-modal');
  this.titleEl.textContent='已有未提交的记录草稿';
  this.titleEl.classList.add('wb-modal-title');
  const el=this.contentEl;el.classList.add('wb-modal','wb-agent-record');
  this.unbindPrivacy?.();
  this.unbindPrivacy=bindRecordPrivacy(this.plugin,[this.modalEl,el]);
  node('p',el,'wb-hint','选择怎样把 Agent 草稿接到记录框。');
  const textarea=node('textarea',el,'wb-agent-preview');textarea.value=this.draft;textarea.rows=14;
  textarea.setAttribute('aria-label','Agent 长文草稿预览');textarea.hidden=true;
  const status=node('p',el,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',el,'wb-modal-actions');
  const cancel=button(actions,'取消',()=>this.close(),'wb-quiet');
  const preview=button(actions,'另开长文预览',()=>{
   textarea.hidden=false;
   this.titleEl.textContent='预览 Agent 记录草稿';
   preview.hidden=true;textarea.focus();
  },'wb-text-button');
  let busy=false;
  const put=async(mode:'replace'|'append')=>{
   if(busy)return;
   if(!textarea.value.trim()){status.textContent='请填写记录草稿。';return;}
   busy=true;
   try{await this.apply(textarea.value,mode);this.close();}
   catch(error){status.textContent=errorText(error);}
   finally{busy=false;}
  };
  const replace=button(actions,'替换',()=>put('replace'),'wb-text-button');
  replace.dataset.wbFocus='agent-record-replace';
  const append=button(actions,'追加',()=>put('append'),'wb-primary');
  append.dataset.wbFocus='agent-record-append';
  cancel.focus();
 }
}

import { Modal, type App } from 'obsidian';
import { normalizeTag } from '../../markdown-tokens';
import type { TaskTagCount } from '../../workbench/tags';
import { button, errorText, icon, node } from '../dom';

export interface TaskTagModalOptions {
 title:string;
 subtitle:string;
 mode:'single'|'batch';
 initialTags:readonly string[];
 presentTags?:readonly TaskTagCount[];
 suggestions:readonly TaskTagCount[];
 onSave:(diff:{add:string[];remove:string[]})=>Promise<void>;
}

export class TaskTagModal extends Modal {
 private selected:Set<string>;
 private batchAdd=new Set<string>();
 private batchRemove=new Set<string>();
 private query='';
 private busy=false;
 private error='';
 private initialSet:Set<string>;
 private presentMap:Map<string,number>;

 constructor(app:App,private options:TaskTagModalOptions){
  super(app);
  this.initialSet=new Set(options.initialTags.map(normalizeTag).filter(Boolean));
  this.selected=new Set(this.initialSet);
  this.presentMap=new Map((options.presentTags??[]).map(item=>[item.tag,item.count]));
 }

 override onOpen(){
  this.modalEl.classList.add('wb-modal-host','wb-task-tags-modal');
  this.titleEl.textContent=this.options.title;
  this.titleEl.classList.add('wb-modal-title');
  this.render(true);
 }

 override onClose(){
  this.contentEl.replaceChildren();
 }

 private pendingDiff():{add:string[];remove:string[]}{
  if(this.options.mode==='batch'){
   return {add:[...this.batchAdd],remove:[...this.batchRemove]};
  }
  const add=[...this.selected].filter(tag=>!this.initialSet.has(tag));
  const remove=[...this.initialSet].filter(tag=>!this.selected.has(tag));
  return {add,remove};
 }

 private hasChanges():boolean {
  const diff=this.pendingDiff();
  return diff.add.length>0||diff.remove.length>0;
 }

 private toggleTag(raw:string){
  const tag=normalizeTag(raw);
  if(!tag){
   this.error='请输入有效标签（不能为纯数字或色值，支持中文、字母、数字与 / 分级）。';
   this.render(false);
   return;
  }
  this.error='';
  if(this.options.mode==='single'){
   if(this.selected.has(tag))this.selected.delete(tag);
   else this.selected.add(tag);
  }else{
   const present=this.presentMap.has(tag);
   if(this.batchAdd.has(tag)){
    this.batchAdd.delete(tag);
    if(present)this.batchRemove.add(tag);
   }else if(this.batchRemove.has(tag)){
    this.batchRemove.delete(tag);
   }else if(present){
    this.batchRemove.add(tag);
   }else{
    this.batchAdd.add(tag);
   }
  }
  this.render(false);
 }

 private addTypedTag(raw:string){
  const tag=normalizeTag(raw);
  if(!tag){
   this.error='请输入有效标签（不能为纯数字或色值，支持中文、字母、数字与 / 分级）。';
   this.render(false);
   return;
  }
  this.error='';
  if(this.options.mode==='single'){
   this.selected.add(tag);
  }else{
   this.batchRemove.delete(tag);
   this.batchAdd.add(tag);
  }
  this.query='';
  this.render(true);
 }

 private async save(){
  if(this.busy)return;
  const typed=this.query.trim();
  if(typed){
   const tag=normalizeTag(typed);
   if(!tag){
    this.error='请输入有效标签，或清空输入框后再保存。';
    this.render(false);
    return;
   }
   if(this.options.mode==='single')this.selected.add(tag);
   else{this.batchRemove.delete(tag);this.batchAdd.add(tag);}
   this.query='';
  }
  const diff=this.pendingDiff();
  if(!diff.add.length&&!diff.remove.length){this.close();return;}
  this.busy=true;this.error='';
  this.render(false);
  try{
   await this.options.onSave(diff);
   this.close();
  }catch(err){
   this.busy=false;
   this.error=errorText(err);
   this.render(false);
  }
 }

 private render(focusInput:boolean){
  const el=this.contentEl;
  el.replaceChildren();
  el.classList.add('wb-modal','wb-task-tags');

  if(this.options.subtitle){
   node('p',el,'wb-task-tags-sub',this.options.subtitle);
  }

  const inputRow=node('div',el,'wb-task-tags-input-row');
  const hash=node('span',inputRow,'wb-task-tags-hash');
  icon(hash,'hash');
  const input=node('input',inputRow,'wb-task-tags-input');
  input.type='text';
  input.value=this.query;
  input.placeholder='输入新标签或筛选已有标签，回车添加…';
  input.setAttribute('aria-label','输入或筛选标签');
  input.disabled=this.busy;
  input.dataset.wbFocus='tag-modal-input';

  const normalizedQuery=normalizeTag(this.query);
  const addBtn=button(inputRow,'添加',()=>this.addTypedTag(this.query),'wb-text-button wb-task-tags-add');
  addBtn.disabled=this.busy||!this.query.trim();

  let saveBtn:HTMLButtonElement|undefined;
  input.addEventListener('input',()=>{
   this.query=input.value;
   this.error='';
   addBtn.disabled=this.busy||!this.query.trim();
   if(saveBtn){
    const typed=normalizeTag(this.query);
    saveBtn.disabled=this.busy||(!this.hasChanges()&&!this.query.trim());
    saveBtn.textContent=this.busy?'保存中…':(typed&&!this.hasChanges()?'添加并保存':'保存');
   }
   this.renderSuggestions(suggestHost,emptyEl);
  });
  input.addEventListener('keydown',event=>{
   if(event.isComposing)return;
   if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){
    event.preventDefault();
    void this.save();
    return;
   }
   if(event.key==='Enter'){
    event.preventDefault();
    if(this.query.trim())this.addTypedTag(this.query);
    else if(this.hasChanges())void this.save();
   }
  });

  if(this.options.mode==='single'){
   const activeSec=node('div',el,'wb-task-tags-sec');
   node('div',activeSec,'wb-task-tags-label','当前标签');
   const activeList=node('div',activeSec,'wb-task-tags-chips');
   if(this.selected.size){
    for(const tag of this.selected){
     const chip=button(activeList,'',()=>this.toggleTag(tag),'wb-tag-pill is-active');
     node('span',chip,'',tag);
     const x=node('span',chip,'wb-tag-pill-x');icon(x,'x');
     chip.setAttribute('aria-label','移除标签 '+tag);
     chip.disabled=this.busy;
    }
   }else{
    node('span',activeList,'wb-task-tags-empty','暂无标签，可在上方输入或点选下方已有标签。');
   }
  }else{
   const diff=this.pendingDiff();
   if(diff.add.length||diff.remove.length){
    const planSec=node('div',el,'wb-task-tags-sec');
    node('div',planSec,'wb-task-tags-label','本次将应用');
    const planList=node('div',planSec,'wb-task-tags-chips');
    for(const tag of diff.add){
     const chip=button(planList,'',()=>{this.batchAdd.delete(tag);this.render(false);},'wb-tag-pill is-active');
     node('span',chip,'','+ '+tag);
     const x=node('span',chip,'wb-tag-pill-x');icon(x,'x');
     chip.disabled=this.busy;
    }
    for(const tag of diff.remove){
     const chip=button(planList,'',()=>{this.batchRemove.delete(tag);this.render(false);},'wb-tag-pill is-remove');
     node('span',chip,'','− '+tag);
     const x=node('span',chip,'wb-tag-pill-x');icon(x,'x');
     chip.disabled=this.busy;
    }
   }
  }

  const suggestSec=node('div',el,'wb-task-tags-sec');
  node('div',suggestSec,'wb-task-tags-label',this.options.mode==='batch'?'点击标签以批量添加或移除':'已有标签');
  const suggestHost=node('div',suggestSec,'wb-task-tags-chips');
  const emptyEl=node('p',suggestSec,'wb-task-tags-empty');
  this.renderSuggestions(suggestHost,emptyEl);

  if(this.error){
   const errEl=node('p',el,'wb-warning',this.error);
   errEl.setAttribute('role','alert');
  }

  const actions=node('div',el,'wb-modal-actions');
  button(actions,'取消',()=>this.close(),'wb-text-button').disabled=this.busy;
  const saveLabel=this.busy?'保存中…':(normalizedQuery&&!this.hasChanges()?'添加并保存':'保存');
  saveBtn=button(actions,saveLabel,()=>void this.save(),'wb-primary');
  saveBtn.disabled=this.busy||(!this.hasChanges()&&!this.query.trim());
  saveBtn.dataset.wbFocus='tag-modal-save';

  if(focusInput){
   input.focus();
   input.setSelectionRange(input.value.length,input.value.length);
  }
 }

 private renderSuggestions(host:HTMLElement,emptyEl:HTMLElement){
  host.replaceChildren();
  const needle=this.query.trim().replace(/^#/,'').toLocaleLowerCase();
  const merged=new Map<string,number>();
  for(const item of this.options.presentTags??[])merged.set(item.tag,item.count);
  for(const item of this.options.suggestions){
   if(!merged.has(item.tag))merged.set(item.tag,item.count);
  }
  const items=[...merged.entries()]
   .map(([tag,count])=>({tag,count}))
   .filter(item=>!needle||item.tag.slice(1).includes(needle))
   .slice(0,32);

  for(const item of items){
   const isOn=this.options.mode==='single'
    ?this.selected.has(item.tag)
    :this.batchAdd.has(item.tag);
   const isRemove=this.options.mode==='batch'&&this.batchRemove.has(item.tag);
   const isPresent=this.options.mode==='batch'&&this.presentMap.has(item.tag)&&!isOn&&!isRemove;
   const cls='wb-tag-pill'+(isOn?' is-active':isRemove?' is-remove':isPresent?' is-present':'');
   const pill=button(host,'',()=>this.toggleTag(item.tag),cls);
   const label=isOn&&this.options.mode==='batch'?'+ '+item.tag:isRemove?'− '+item.tag:item.tag;
   node('span',pill,'',label);
   if(item.count>0)node('span',pill,'wb-tag-pill-count',String(item.count));
   pill.setAttribute('aria-pressed',String(isOn||isRemove));
   pill.disabled=this.busy;
  }

  emptyEl.hidden=items.length>0;
  emptyEl.textContent=needle
   ?'没有匹配的已有标签，直接按回车可新建。'
   :'还没有用过任务标签，在上方输入名称（如 bug）即可添加。';
 }
}

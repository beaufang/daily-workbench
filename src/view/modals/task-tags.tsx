import type { App } from 'obsidian';
import { normalizeTag } from '../../markdown-tokens';
import type { TaskTagCount } from '../../workbench/tags';
import { Icon, WorkbenchModal } from '../modal';

export interface TaskTagModalOptions {
 title:string;
 subtitle:string;
 mode:'single'|'batch';
 initialTags:readonly string[];
 presentTags?:readonly TaskTagCount[];
 suggestions:readonly TaskTagCount[];
 onSave:(diff:{add:string[];remove:string[]})=>Promise<void>;
}

export class TaskTagModal extends WorkbenchModal {
 private selected:Set<string>;
 private batchAdd=new Set<string>();
 private batchRemove=new Set<string>();
 private query='';
 private suggestions:Map<string,number>;
 private initialSet:Set<string>;
 private presentMap:Map<string,number>;

 constructor(app:App,private options:TaskTagModalOptions){
  super(app);
  this.initialSet=new Set(options.initialTags.map(normalizeTag).filter(Boolean));
  this.selected=new Set(this.initialSet);
  this.presentMap=new Map((options.presentTags??[]).map(item=>[item.tag,item.count]));
  this.suggestions=new Map(this.presentMap);
  for(const item of options.suggestions)if(!this.suggestions.has(item.tag))this.suggestions.set(item.tag,item.count);
 }

 override onOpen(){
  this.modalEl.classList.add('wb-modal-host','wb-task-tags-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.contentEl.classList.add('wb-task-tags');
  this.present(this.options.title,()=>this.editor());
  this.focusInput();
 }

 private pendingDiff():{add:string[];remove:string[]}{
  if(this.options.mode==='batch'){
   return {add:[...this.batchAdd],remove:[...this.batchRemove]};
  }
  const add=[...this.selected].filter(tag=>!this.initialSet.has(tag));
  const remove=[...this.initialSet].filter(tag=>!this.selected.has(tag));
  return {add,remove};
 }

 private toggleTag(raw:string){
  const tag=normalizeTag(raw);
  if(!tag){
   this.error='请输入有效标签（不能为纯数字或色值，支持中文、字母、数字与 / 分级）。';
   this.update();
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
  this.update();
 }

 private addTypedTag(raw:string){
  const tag=normalizeTag(raw);
  if(!tag){
   this.error='请输入有效标签（不能为纯数字或色值，支持中文、字母、数字与 / 分级）。';
   this.update();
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
  this.update();this.focusInput();
 }

 private save(){
  if(this.busy)return;
  const typed=this.query.trim();
  if(typed){
   const tag=normalizeTag(typed);
   if(!tag){
    this.error='请输入有效标签，或清空输入框后再保存。';
    this.update();
    return;
   }
   if(this.options.mode==='single')this.selected.add(tag);
   else{this.batchRemove.delete(tag);this.batchAdd.add(tag);}
   this.query='';
  }
  const diff=this.pendingDiff();
  if(!diff.add.length&&!diff.remove.length){this.close();return;}
  this.submit(()=>this.options.onSave(diff));
 }

 private focusInput(){
  const input=this.contentEl.querySelector<HTMLInputElement>('.wb-task-tags-input')!;
  input.focus();
  input.setSelectionRange(input.value.length,input.value.length);
 }

 private editor(){
  const {query,busy,error,options}=this;
  const batch=options.mode==='batch';
  const diff=this.pendingDiff();
  const changed=!!(diff.add.length||diff.remove.length);
  const needle=query.trim().replace(/^#/,'').toLocaleLowerCase();
  const items=[...this.suggestions].filter(([tag])=>!needle||tag.slice(1).includes(needle)).slice(0,32);
  const chip=(tag:string,remove=false)=><button type="button" key={tag} class={'wb-tag-pill '+(remove?'is-remove':'is-active')}
   aria-label={batch?undefined:'移除标签 '+tag} disabled={busy} onClick={()=>{
    if(!batch)this.toggleTag(tag);
    else{(remove?this.batchRemove:this.batchAdd).delete(tag);this.update();}
   }}>
   <span>{(batch?remove?'− ':'+ ':'')+tag}</span><span class="wb-tag-pill-x"><Icon name="x"/></span>
  </button>;
  return <>
   {options.subtitle&&<p class="wb-task-tags-sub">{options.subtitle}</p>}
   <div class="wb-task-tags-input-row">
    <span class="wb-task-tags-hash"><Icon name="hash"/></span>
    <input class="wb-task-tags-input" type="text" value={query} placeholder="输入新标签或筛选已有标签，回车添加…"
     aria-label="输入或筛选标签" disabled={busy} data-wb-focus="tag-modal-input"
     onInput={event=>{this.query=event.currentTarget.value;this.error='';this.update();}}
     onKeyDown={event=>{
      if(event.isComposing||event.key!=='Enter')return;
      event.preventDefault();
      if(event.ctrlKey||event.metaKey)this.save();
      else if(query.trim())this.addTypedTag(query);
      else if(changed)this.save();
     }}/>
    <button type="button" class="wb-text-button wb-task-tags-add" disabled={busy||!query.trim()} onClick={()=>this.addTypedTag(query)}>添加</button>
   </div>
   {(!batch||changed)&&<div class="wb-task-tags-sec">
    <div class="wb-task-tags-label">{batch?'本次将应用':'当前标签'}</div>
    <div class="wb-task-tags-chips">
     {batch?<>{diff.add.map(tag=>chip(tag))}{diff.remove.map(tag=>chip(tag,true))}</>:
      this.selected.size?[...this.selected].map(tag=>chip(tag)):<span class="wb-task-tags-empty">暂无标签，可在上方输入或点选下方已有标签。</span>}
    </div>
   </div>}
   <div class="wb-task-tags-sec">
    <div class="wb-task-tags-label">{batch?'点击标签以批量添加或移除':'已有标签'}</div>
    <div class="wb-task-tags-chips">{items.map(([tag,count])=>{
     const active=(batch?this.batchAdd:this.selected).has(tag);
     const remove=batch&&this.batchRemove.has(tag);
     const present=batch&&this.presentMap.has(tag);
     return <button type="button" key={tag} class={'wb-tag-pill'+(active?' is-active':remove?' is-remove':present?' is-present':'')}
      aria-pressed={active||remove} disabled={busy} onClick={()=>this.toggleTag(tag)}>
      <span>{(active&&batch?'+ ':remove?'− ':'')+tag}</span>{count>0&&<span class="wb-tag-pill-count">{count}</span>}
     </button>;
    })}</div>
    <p class="wb-task-tags-empty" hidden={items.length>0}>{needle?'没有匹配的已有标签，直接按回车可新建。':'还没有用过任务标签，在上方输入名称（如 bug）即可添加。'}</p>
   </div>
   {error&&<p class="wb-warning" role="alert">{error}</p>}
   <div class="wb-modal-actions">
    <button type="button" class="wb-text-button" disabled={busy} onClick={()=>this.close()}>取消</button>
    <button type="button" class="wb-primary" disabled={busy||(!changed&&!query.trim())} data-wb-focus="tag-modal-save" onClick={()=>this.save()}>
     {busy?'保存中…':normalizeTag(query)&&!changed?'添加并保存':'保存'}
    </button>
   </div>
  </>;
 }
}

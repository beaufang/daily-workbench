import { createRef } from 'preact';
import type HomePlugin from '../../main';
import { normalizeTag } from '../../markdown-tokens';
import { WorkbenchModal } from '../modal';
import { bindRecordPrivacy } from '../record-privacy';

export class RecordBatchTagModal extends WorkbenchModal {
 private value='';
 private readonly inputRef=createRef<HTMLInputElement>();
 private unbindPrivacy?:()=>void;
 private focusTimer?:number;

 constructor(
  readonly plugin:HomePlugin,
  private readonly count:number,
  private readonly existingTags:readonly string[],
  private readonly apply:(tag:string)=>Promise<void>
 ){
  super(plugin.app);
 }

 private commit(){
  if(this.busy)return;
  const tag=normalizeTag(this.value);
  if(!tag){
   this.error='请输入有效的标签名称（如 #灵感 或 灵感）';
   this.update();
   this.inputRef.current?.focus();
   return;
  }
  this.submit(()=>this.apply(tag),()=>this.close());
 }

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-batch-tag-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.unbindPrivacy=bindRecordPrivacy(this.plugin,[this.modalEl,this.contentEl]);
  this.present(`为 ${this.count} 条记录添加标签`,()=> <>
   <label class="wb-field">标签名称
    <input ref={this.inputRef} type="text" placeholder="输入标签，例如 灵感 或 ai/agent" value={this.value} disabled={this.busy}
     data-wb-focus="batch-record-tag-input"
     onInput={event=>{this.value=event.currentTarget.value;this.error='';this.update();}}
     onKeyDown={event=>{
      if(event.key==='Enter'&&!event.isComposing){event.preventDefault();this.commit();}
     }}/>
   </label>
   {this.existingTags.length>0&&<div class="wb-batch-tag-suggestions">
    <span class="wb-hint">常用标签</span>
    <div class="wb-topics-chips">
     {this.existingTags.slice(0,12).map(tag=><button type="button" key={tag} class="wb-topic-chip" disabled={this.busy}
      onClick={()=>{this.value=tag;this.error='';this.update();this.inputRef.current?.focus();}}>
      <span class="wb-topic-chip-name">{tag}</span>
     </button>)}
    </div>
   </div>}
   <p class={'wb-form-status'+(this.error?' is-error':'')} role="status">{this.busy?'正在写入标签…':this.error}</p>
   <div class="wb-modal-actions">
    <button type="button" class="wb-text-button" disabled={this.busy} onClick={()=>this.close()}>取消</button>
    <button type="button" class="wb-primary" data-wb-focus="batch-record-tag-submit" disabled={this.busy||!this.value.trim()} onClick={()=>this.commit()}>添加标签</button>
   </div>
  </>);
  this.focusTimer=window.setTimeout(()=>this.inputRef.current?.focus({preventScroll:true}),0);
 }

 protected dispose(){
  window.clearTimeout(this.focusTimer);
  this.unbindPrivacy?.();
  this.unbindPrivacy=undefined;
 }
}

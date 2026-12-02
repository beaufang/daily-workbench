import { Modal } from 'obsidian';
import type HomePlugin from '../../main';
import { recordExcerpt, type RecordEntry } from '../../record-service';
import type { Target } from '../../settings';
import { button, errorText, modalGate, node } from '../dom';
import { RecordInput } from '../record-input';
import { saveRecordFiles } from '../record-files';

export interface AnnotateResult {target:Target;text:string;undo:()=>Promise<void>}
export class RecordAnnotateModal extends Modal {
 private input?:RecordInput;
 private status?:HTMLElement;
 private save?:HTMLButtonElement;
 private cancel?:HTMLButtonElement;
 private busy=false;
 private receiving=0;
 private finished=false;
 private gate?:HTMLElement;
 private focusTimer?:number;
 private unbindPrivacy?:()=>void;
 private readonly onKeyDown=(event:KeyboardEvent)=>{
  if(!event.isComposing&&event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'){
   event.preventDefault();event.stopPropagation();
   this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);
  }
 };
 constructor(readonly plugin:HomePlugin,readonly row:RecordEntry,readonly saved:(result:AnnotateResult)=>void){super(plugin.app);}
 close(){
  if(this.busy||this.receiving||this.input?.isComposing)return;
  if(!this.input?.value){this.finish();return;}
  if(this.gate){this.keepEditing();return;}
  this.gate=modalGate(this.contentEl,'放弃未保存的批注？',()=>this.finish(),()=>this.keepEditing(),'.wb-modal-actions');
 }
 private finish(){if(this.finished)return;this.finished=true;this.dismissGate();super.close();}
 private dismissGate(){this.gate?.remove();this.gate=undefined;}
 private keepEditing(){this.dismissGate();this.input?.inputEl.focus();}
 onOpen(){
  this.modalEl.classList.add('wb-annotate-modal');
  this.titleEl.classList.add('wb-modal-title');this.titleEl.textContent='批注记录';this.contentEl.classList.add('wb-modal','wb-annotate-modal');
  node('p',this.contentEl,'wb-hint wb-annotate-source','来源：'+this.row.date+(this.row.time?' '+this.row.time:'')+' · '+recordExcerpt(this.row.text));
  const field=node('div',this.contentEl,'wb-field','批注内容');
  this.input=new RecordInput(this.plugin.app,this.plugin.data,field,{label:'批注内容',placeholder:'写下对这条记录的批注…',value:'',onChange:()=>this.sync(),onSubmit:()=>this.save?.click(),onPasteFiles:async files=>{
   this.receiving++;this.sync();try{return await saveRecordFiles(this.plugin,files);}catch(error){if(this.status)this.status.textContent=errorText(error);return undefined;}finally{this.receiving--;this.sync();}
  }});
  this.status=node('p',this.contentEl,'wb-form-status');this.status.setAttribute('role','status');this.status.setAttribute('aria-live','polite');
  const actions=node('div',this.contentEl,'wb-modal-actions');
  this.cancel=button(actions,'取消',()=>this.close(),'wb-text-button');
  this.save=button(actions,'批注',()=>void this.submit(),'wb-primary');this.save.dataset.wbFocus='record-annotate-save';
  this.modalEl.addEventListener('keydown',this.onKeyDown,true);
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.syncPrivacy(enabled));
  this.syncPrivacy(this.plugin.recordPrivacy);
  this.sync();this.focusTimer=window.setTimeout(()=>{if(!this.plugin.recordPrivacy)this.input?.inputEl.focus();},0);
 }
 private syncPrivacy(enabled:boolean){
  this.modalEl.classList.toggle('is-record-privacy',enabled);
  this.contentEl.classList.toggle('is-record-privacy',enabled);
  if(enabled&&this.contentEl.ownerDocument.activeElement===this.input?.inputEl)this.input?.inputEl.blur();
 }
 onClose(){window.clearTimeout(this.focusTimer);this.modalEl.removeEventListener('keydown',this.onKeyDown,true);this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.dismissGate();this.input?.destroy();this.input=undefined;this.contentEl.ownerDocument.querySelector<HTMLElement>('[data-wb-record="'+CSS.escape(this.row.path+'#'+this.row.line)+'"]')?.focus();}
 private sync(){if(!this.input?.value)this.dismissGate();if(this.save)this.save.disabled=this.busy||this.receiving>0||!this.input?.value.trim();if(this.cancel)this.cancel.disabled=this.busy||this.receiving>0;this.input?.setDisabled(this.busy);}
 private async submit(){
  if(this.busy||this.receiving||!this.input||this.input.isComposing||!this.input.value.trim()||!this.save)return;
  this.busy=true;this.dismissGate();this.sync();if(this.status)this.status.textContent='正在保存…';
  try{const result=await this.plugin.records.annotate(this.row,this.input.value);this.saved(result);this.finish();}
  catch(error){if(this.status)this.status.textContent=errorText(error)+'。草稿已保留。';this.busy=false;this.sync();this.input?.inputEl.focus({preventScroll:true});}
 }
}

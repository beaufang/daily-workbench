import { Modal } from 'obsidian';
import type HomePlugin from '../../main';
import type { AnnotationKind, PendingNoteQuote } from '../../note-annotations';
import type { RecordEntry } from '../../record-service';
import type { Target } from '../../settings';
import { renderAnnotationKindPicker } from '../annotation-kind';
import { button, errorText, modalGate, node } from '../dom';
import { saveRecordFiles } from '../record-files';
import { RecordInput } from '../record-input';

export interface NoteAnnotateResult {
 row:RecordEntry;
 target:Target;
 text:string;
 undo:()=>Promise<void>;
}

export class NoteAnnotateModal extends Modal {
 private input?:RecordInput;
 private status?:HTMLElement;
 private save?:HTMLButtonElement;
 private cancel?:HTMLButtonElement;
 private busy=false;
 private receiving=0;
 private finished=false;
 private kind?:AnnotationKind;
 private gate?:HTMLElement;
 private focusTimer?:number;
 private unbindPrivacy?:()=>void;
 private readonly onKeyDown=(event:KeyboardEvent)=>{
  if(!event.isComposing&&event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'){
   event.preventDefault();event.stopPropagation();
   this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);
  }
 };

 constructor(
  readonly plugin:HomePlugin,
  readonly quote:PendingNoteQuote,
  readonly saved:(result:NoteAnnotateResult)=>void,
  readonly options?:{fromHighlight?:boolean}
 ){super(plugin.app);this.kind=quote.kind;}

 close(){
  if(this.busy||this.receiving||this.input?.isComposing)return;
  if(!this.input?.value.trim()){this.finish();return;}
  if(this.gate){this.keepEditing();return;}
  this.gate=modalGate(this.contentEl,'放弃未保存的批注？',()=>this.finish(),()=>this.keepEditing(),'.wb-modal-actions');
 }

 private finish(){if(this.finished)return;this.finished=true;this.dismissGate();super.close();}
 private dismissGate(){this.gate?.remove();this.gate=undefined;}
 private keepEditing(){this.dismissGate();this.input?.inputEl.focus();}

 onOpen(){
  this.modalEl.classList.add('wb-modal-host','wb-annotate-modal','wb-note-annotate-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=this.plugin.t('noteAnnotateTitle');
  this.contentEl.classList.add('wb-modal','wb-annotate-modal','wb-note-annotate-modal');

  const sourceRow=node('div',this.contentEl,'wb-note-annotate-source');
  const sourceLabel='来源：[['+this.quote.noteName+(this.quote.heading?'#'+this.quote.heading:'')+']]';
  node('p',sourceRow,'wb-hint wb-annotate-source',sourceLabel);
  if(this.options?.fromHighlight)node('span',sourceRow,'wb-chip','高亮摘录');

  const preview=node('blockquote',this.contentEl,'wb-note-quote-preview',this.quote.quote);
  if(this.quote.quote.length>180||this.quote.quote.split('\n').length>4){
   preview.classList.add('is-clamped');
   const toggle=button(this.contentEl,'展开引文',()=>{
    const clamped=preview.classList.toggle('is-clamped');
    toggle.textContent=clamped?'展开引文':'收起引文';
   },'wb-text-button wb-note-quote-toggle');
   toggle.tabIndex=-1;
  }

  renderAnnotationKindPicker(this.contentEl,this.plugin,this.kind,next=>{this.kind=next;});

  const field=node('div',this.contentEl,'wb-field','批注内容');
  this.input=new RecordInput(this.plugin.app,this.plugin.data,field,{
   label:'批注内容',
   placeholder:this.plugin.t('noteAnnotatePlaceholder'),
   value:'',
   onChange:()=>this.sync(),
   onSubmit:()=>this.save?.click(),
   onPasteFiles:async files=>{
    this.receiving++;this.sync();
    try{return await saveRecordFiles(this.plugin,files);}
    catch(error){if(this.status)this.status.textContent=errorText(error);return undefined;}
    finally{this.receiving--;this.sync();}
   },
  });
  this.status=node('p',this.contentEl,'wb-form-status');
  this.status.setAttribute('role','status');
  this.status.setAttribute('aria-live','polite');
  const actions=node('div',this.contentEl,'wb-modal-actions');
  this.cancel=button(actions,'取消',()=>this.close(),'wb-text-button');
  this.save=button(actions,this.plugin.t('noteAnnotateAction'),()=>void this.submit(),'wb-primary');
  this.save.dataset.wbFocus='note-annotate-save';

  this.modalEl.addEventListener('keydown',this.onKeyDown,true);
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.syncPrivacy(enabled));
  this.syncPrivacy(this.plugin.recordPrivacy);
  this.sync();
  this.focusTimer=window.setTimeout(()=>{if(!this.plugin.recordPrivacy)this.input?.inputEl.focus();},0);
 }

 private syncPrivacy(enabled:boolean){
  this.modalEl.classList.toggle('is-record-privacy',enabled);
  this.contentEl.classList.toggle('is-record-privacy',enabled);
  if(enabled&&this.contentEl.ownerDocument.activeElement===this.input?.inputEl)this.input?.inputEl.blur();
 }

 onClose(){
  window.clearTimeout(this.focusTimer);
  this.modalEl.removeEventListener('keydown',this.onKeyDown,true);
  this.unbindPrivacy?.();
  this.unbindPrivacy=undefined;
  this.dismissGate();
  this.input?.destroy();
  this.input=undefined;
 }

 private sync(){
  if(!this.input?.value.trim())this.dismissGate();
  if(this.save)this.save.disabled=this.busy||this.receiving>0;
  if(this.cancel)this.cancel.disabled=this.busy||this.receiving>0;
  this.input?.setDisabled(this.busy);
 }

 private async submit(){
  if(this.busy||this.receiving||!this.input||this.input.isComposing||!this.save)return;
  this.busy=true;
  this.dismissGate();
  this.sync();
  if(this.status)this.status.textContent='正在保存…';
  try{
   const result=await this.plugin.records.annotateNote({
    notePath:this.quote.notePath,
    heading:this.quote.heading,
    quote:this.quote.quote,
    comment:this.input.value,
    ...(this.kind?{kind:this.kind}:{}),
    quoteMeta:this.quote.quoteMeta,
   });
   this.saved(result);
   this.finish();
  }catch(error){
   if(this.status)this.status.textContent=errorText(error)+'。草稿已保留。';
   this.busy=false;
   this.sync();
   this.input?.inputEl.focus({preventScroll:true});
  }
 }
}

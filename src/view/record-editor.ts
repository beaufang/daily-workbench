import type HomePlugin from '../main';
import { normalizeQueryText, replaceAnnotationComment, withQuoteKind, type AnnotationKind, type NoteAnnotation } from '../note-annotations';
import type { RecordEntry } from '../record-service';
import { SourceError } from '../source';
import type { RecordEditState } from '../record-edit-state';
import { renderAnnotationKindPicker } from './annotation-kind';
import { button, errorText, modalGate, node, shortcutHint } from './dom';
import { RecordInput } from './record-input';
import { saveRecordFiles } from './record-files';

interface RecordEditorOptions {annotation?:NoteAnnotation;saved:(row:RecordEntry,undo?:()=>Promise<void>)=>void;close:()=>void;changed?:()=>void;continuous?:boolean;state?:RecordEditState;escape?:boolean;seamless?:boolean}
export class RecordEditor {
 readonly el:HTMLElement;
 readonly input:RecordInput;
 private readonly status:HTMLElement;
 private readonly dirtyLabel:HTMLElement;
 private readonly save:HTMLButtonElement;
 private readonly cancel:HTMLButtonElement;
 private readonly reload:HTMLButtonElement;
 private gate?:HTMLElement;
 private busy=false;
 private receiving=0;
 private destroyed=false;
 private kind?:AnnotationKind;
 private kindPicker?:{el:HTMLElement;sync(next:AnnotationKind|undefined):void};
 private lastWrite?:{row:RecordEntry;undo:()=>Promise<void>};
 constructor(readonly plugin:HomePlugin,public row:RecordEntry,parent:HTMLElement,readonly options:RecordEditorOptions){
  const el=this.el=node('section',parent,'wb-record-editor'+(options.seamless?' is-seamless':''));el.setAttribute('aria-label','编辑记录');
  if(!options.seamless){const context=node('div',el,'wb-record-editor-context');node('span',context,'',row.date+(row.time?' '+row.time:''));node('span',context,'wb-record-editor-source',row.path);}
  const {annotation}=options;
  if(annotation){
   this.kind=annotation.kind;
   el.setAttribute('aria-label','编辑批注');
   node('blockquote',el,'wb-note-quote-preview is-clamped',normalizeQueryText(annotation.quote)||annotation.quote);
   this.kindPicker=renderAnnotationKindPicker(el,plugin,this.kind,next=>{this.kind=next;this.changed();},true);
  }
  const textLabel=node('div',el,'wb-field');if(!options.seamless)node('span',textLabel,'wb-field-label','内容');
  this.input=new RecordInput(plugin.app,plugin.data,textLabel,{label:annotation?'批注内容':'记录内容',placeholder:annotation?'写下你的想法…':undefined,value:options.state?.text??annotation?.comment??row.text,onChange:()=>this.changed(),onSubmit:()=>this.save.click(),onUndoWrite:()=>void this.undoLast(),onPasteFiles:async files=>{
   this.receiving++;this.sync();try{return await saveRecordFiles(plugin,files,this.row.path);}finally{this.receiving--;this.sync();}
  }});
  if(options.state)this.input.restoreAttachments(options.state.attachments);
  this.status=node('p',el,'wb-form-status');this.status.setAttribute('role','status');this.status.setAttribute('aria-live','polite');
  const actions=node('div',el,'wb-detail-actions');this.dirtyLabel=node('span',actions,'wb-dirty');
  this.reload=button(actions,'重新读取',()=>this.reread(),'wb-text-button');this.reload.hidden=true;
  this.cancel=button(actions,options.continuous?'结束编辑':'取消',()=>this.requestClose(),'wb-text-button');shortcutHint(actions);
  this.save=button(actions,'保存修改',()=>this.submit(),'wb-primary');this.save.dataset.wbFocus='record-save';
  if(options.escape!==false)el.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.isComposing&&!this.input.isComposing){event.preventDefault();event.stopPropagation();this.requestClose();}});
  this.sync();
 }
 get dirty(){return this.input.value!==(this.options.annotation?.comment??this.row.text)||(!!this.options.annotation&&this.kind!==this.options.annotation.kind);}
 get state():RecordEditState{return {row:{...this.row},text:this.input.value,attachments:this.input.attachmentPaths};}
 mount(parent:HTMLElement){parent.append(this.el);}
 focus(){if(!this.destroyed&&this.el.isConnected)this.input.inputEl.focus({preventScroll:true});}
 private changed(){this.status.textContent='';this.status.classList.remove('is-ok');if(!this.dirty)this.dismissGate();this.sync();this.options.changed?.();}
 private sync(){
  if(this.destroyed)return;
  this.dirtyLabel.textContent=this.dirty?'有未保存的修改':'';
  const empty=!this.input.value.trim();
  const kindChanged=!!this.options.annotation&&this.kind!==this.options.annotation.kind;
  if(this.options.annotation)this.save.textContent=empty&&this.options.annotation.comment?'仅保留引文':'保存批注';
  this.save.disabled=this.busy||this.receiving>0||!this.dirty||(!this.options.annotation?.comment&&!kindChanged&&empty);this.cancel.disabled=this.busy||this.receiving>0;this.reload.disabled=this.busy||this.receiving>0;
  this.input.setDisabled(this.busy);
 }
 requestClose(after=this.options.close){
  if(this.busy||this.receiving||this.input.isComposing)return;
  if(!this.dirty){after();return;}
  if(this.gate){this.dismissGate();this.focus();return;}
  this.gate=modalGate(this.el,'有未保存的修改',()=>{this.dismissGate();after();},()=>{this.dismissGate();this.focus();},'.wb-detail-actions');
 }
 private dismissGate(){this.gate?.remove();this.gate=undefined;}
 private async reread(){
  if(this.busy)return;this.busy=true;this.sync();
  try{const result=await this.plugin.records.reload(this.row);this.status.textContent=result.count===1?'正本仍可定位，草稿已保留，可以再次保存。':result.count>1?'日记中有相同记录，无法确定位置；请到原日记核对。':'原记录已被改动或删除，草稿已保留；请到原日记核对。';if(result.row)this.row=result.row;}
  catch(error){this.status.textContent=errorText(error)+'。草稿已保留。';}
  finally{this.busy=false;this.sync();}
 }
 private async submit(){
  if(this.save.disabled||this.input.isComposing||this.destroyed)return;
  this.busy=true;this.dismissGate();this.sync();this.status.textContent='正在保存…';this.status.classList.remove('is-ok');
  try{
   let undo:(()=>Promise<void>)|undefined;
   const previous=this.row;
   const text=this.options.annotation?replaceAnnotationComment(this.options.annotation,this.input.value):this.input.value;
   const quoteMeta=this.options.annotation?(withQuoteKind(previous.quoteMeta,this.kind)??null):undefined;
   const row=await this.plugin.records.edit(previous,{text,...(this.options.annotation?{quoteMeta}:{})},action=>{undo=action;});
   this.row=row;this.lastWrite=undo?{row:previous,undo}:undefined;
   if(this.destroyed)return;
   if(this.options.annotation){this.kind=row.quoteMeta?.kind;this.kindPicker?.sync(this.kind);}
   else this.input.commitValue(row.text);
   this.reload.hidden=true;this.status.textContent='已保存';this.status.classList.add('is-ok');this.options.changed?.();this.options.saved(row,undo);this.plugin.refresh();
  }catch(error){if(!this.destroyed){this.reload.hidden=!(error instanceof SourceError&&error.code==='stale');this.status.textContent=error instanceof SourceError&&error.code==='stale'?'正本已变化，草稿已保留；请重新读取或到原日记核对。':errorText(error)+'。草稿已保留。';}}
  finally{this.busy=false;this.sync();if(this.options.continuous)this.focus();}
 }
 private async undoLast(){
  const last=this.lastWrite;
  if(!last||this.busy||this.dirty||this.destroyed)return;
  this.lastWrite=undefined;this.busy=true;this.sync();
  try{
   await last.undo();
   if(this.destroyed)return;
   this.row=(await this.plugin.records.reload(last.row)).row??last.row;
   if(this.options.annotation){this.kind=this.row.quoteMeta?.kind;this.kindPicker?.sync(this.kind);}
   this.input.commitValue(this.row.text);
   this.status.textContent='已撤销记录修改';
   this.options.changed?.();this.options.saved(this.row);
   this.plugin.refresh();
  }catch(error){if(!this.destroyed)this.status.textContent=errorText(error);}
  finally{this.busy=false;this.sync();}
 }
 destroy(){this.destroyed=true;this.dismissGate();this.input.destroy();this.el.remove();}
}

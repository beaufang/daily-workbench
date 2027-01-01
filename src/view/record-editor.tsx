import { createRef, render } from 'preact';
import type HomePlugin from '../main';
import { normalizeQueryText, parseNoteAnnotation, replaceAnnotationComment, withQuoteKind, type AnnotationKind, type NoteAnnotation } from '../note-annotations';
import type { RecordEntry } from '../record-service';
import { SourceError } from '../source';
import type { RecordEditState } from '../record-edit-state';
import { AnnotationKindPicker } from './annotation-kind';
import { errorText, modKey, node, runAction } from './dom';
import { DiscardGate } from './discard-gate';
import { RecordInput } from './record-input';
import { saveRecordFiles } from './record-files';

interface RecordEditorOptions {
 annotation?:NoteAnnotation;
 saved:(row:RecordEntry,undo?:()=>Promise<void>)=>void;
 close:()=>void;
 changed?:()=>void;
 continuous?:boolean;
 state?:RecordEditState;
 escape?:boolean;
 seamless?:boolean;
}

export class RecordEditor {
 readonly el:HTMLElement;
 readonly input:RecordInput;
 private readonly field=createRef<HTMLDivElement>();
 private readonly save=createRef<HTMLButtonElement>();
 private status='';
 private ok=false;
 private stale=false;
 private discard?:()=>void;
 private busy=false;
 private receiving=0;
 private destroyed=false;
 private annotation?:NoteAnnotation;
 private kind?:AnnotationKind;
 private lastWrite?:{row:RecordEntry;annotation?:NoteAnnotation;undo:()=>Promise<void>};

 constructor(readonly plugin:HomePlugin,public row:RecordEntry,parent:HTMLElement,readonly options:RecordEditorOptions){
  const {annotation}=options;
  this.annotation=annotation;
  this.kind=annotation?.kind;
  this.el=node('section',parent,'wb-record-editor'+(options.seamless?' is-seamless':''));
  this.el.setAttribute('aria-label',annotation?'编辑批注':'编辑记录');
  this.draw(false,false);
  this.input=new RecordInput(plugin.app,plugin.data,this.field.current!,{
   label:annotation?'批注内容':'记录内容',placeholder:annotation?'写下你的想法…':undefined,
   value:options.state?.text??annotation?.comment??row.text,onChange:()=>this.changed(),
   onSubmit:()=>this.save.current?.click(),onUndoWrite:()=>void this.undoLast(),
   onPasteFiles:async files=>{
    this.receiving++;this.sync();
    try{return await saveRecordFiles(plugin,files,this.row.path);}
    finally{this.receiving--;this.sync();}
   }
  });
  if(options.state)this.input.restoreAttachments(options.state.attachments);
  if(options.escape!==false)this.el.addEventListener('keydown',event=>{
   if(event.key==='Escape'&&!event.isComposing&&!this.input.isComposing){
    event.preventDefault();event.stopPropagation();this.requestClose();
   }
  });
  this.sync();
 }
 get dirty(){return this.input.value!==(this.annotation?.comment??this.row.text)||(!!this.annotation&&this.kind!==this.annotation.kind);}
 get state():RecordEditState{return {row:{...this.row},text:this.input.value,attachments:this.input.attachmentPaths};}
 mount(parent:HTMLElement){parent.append(this.el);}
 focus(){if(!this.destroyed&&this.el.isConnected&&!this.plugin.recordPrivacy)this.input.inputEl.focus({preventScroll:true});}
 private changed(){
  this.status='';this.ok=false;
  if(!this.dirty)this.discard=undefined;
  this.sync();this.options.changed?.();
 }
 private sync(){
  if(this.destroyed)return;
  this.draw(this.dirty,!this.input.value.trim());
  this.input.setDisabled(this.busy);
 }
 private draw(dirty:boolean,empty:boolean){
  const {seamless,continuous}=this.options;
  const annotation=this.annotation;
  const locked=this.busy||this.receiving>0;
  const kindChanged=!!annotation&&this.kind!==annotation.kind;
  const disabled=locked||!dirty||(!annotation?.comment&&!kindChanged&&empty);
  const label=annotation?empty&&annotation.comment?'仅保留引文':'保存批注':'保存修改';
  render(<>
   {!seamless&&<div class="wb-record-editor-context">
    <span>{this.row.date+(this.row.time?' '+this.row.time:'')}</span><span class="wb-record-editor-source">{this.row.path}</span>
   </div>}
   {annotation&&<>
    <blockquote class="wb-note-quote-preview is-clamped">{normalizeQueryText(annotation.quote)||annotation.quote}</blockquote>
    <AnnotationKindPicker plugin={this.plugin} compact selected={this.kind} change={next=>{this.kind=next;this.changed();}}/>
   </>}
   <div ref={this.field} class="wb-field">{!seamless&&<span class="wb-field-label">内容</span>}</div>
   <p class={'wb-form-status'+(this.ok?' is-ok':'')} role="status" aria-live="polite">{this.status}</p>
   {this.discard&&<DiscardGate text="有未保存的修改" discard={()=>this.discard?.()} keep={()=>this.keepEditing()}/>}
   <div class="wb-detail-actions">
    <span class="wb-dirty">{dirty?'有未保存的修改':''}</span>
    <button type="button" class="wb-text-button" hidden={!this.stale} disabled={locked} onClick={()=>runAction(()=>this.reread())}>重新读取</button>
    <button type="button" class="wb-text-button" disabled={locked} onClick={()=>this.requestClose()}>{continuous?'结束编辑':'取消'}</button>
    <span class="wb-kbd-hint">{modKey()+' + Enter 保存'}</span>
    <button type="button" class="wb-primary" ref={this.save} data-wb-focus="record-save" disabled={disabled}
     onClick={()=>runAction(()=>this.submit())}>{label}</button>
   </div>
  </>,this.el);
 }
 requestClose(after=this.options.close){
  if(this.busy||this.receiving||this.input.isComposing)return;
  if(!this.dirty){after();return;}
  if(this.discard){this.keepEditing();return;}
  this.discard=()=>{this.discard=undefined;this.sync();after();};
  this.sync();
 }
 private keepEditing(){this.discard=undefined;this.sync();this.focus();}
 private async reread(){
  if(this.busy)return;
  this.busy=true;this.sync();
  try{
   const result=await this.plugin.records.reload(this.row);
   this.status=result.count===1?'正本仍可定位，草稿已保留，可以再次保存。':result.count>1?'日记中有相同记录，无法确定位置；请到原日记核对。':'原记录已被改动或删除，草稿已保留；请到原日记核对。';
   if(result.row)this.row=result.row;
  }catch(error){this.status=errorText(error)+'。草稿已保留。';}
  finally{this.busy=false;this.sync();}
 }
 private async submit(){
  if(this.busy||this.save.current?.disabled||this.input.isComposing||this.destroyed)return;
  this.busy=true;this.discard=undefined;this.status='正在保存…';this.ok=false;this.sync();
  try{
   let undo:(()=>Promise<void>)|undefined;
   const previous=this.row;
   const prevAnnotation=this.annotation;
   const text=prevAnnotation?replaceAnnotationComment(prevAnnotation,this.input.value):this.input.value;
   const quoteMeta=prevAnnotation?(withQuoteKind(previous.quoteMeta,this.kind)??null):undefined;
   const row=await this.plugin.records.edit(previous,{text,...(prevAnnotation?{quoteMeta}:{})},action=>{undo=action;});
   this.row=row;this.lastWrite=undo?{row:previous,annotation:prevAnnotation,undo}:undefined;
   if(this.destroyed)return;
   if(prevAnnotation){
    const reparsed=this.plugin.data&&this.plugin.workbench?parseNoteAnnotation(row,this.plugin.data,path=>this.plugin.workbench.isDaily(path)):null;
    this.annotation=reparsed??{...prevAnnotation,comment:this.input.value.trim(),kind:row.quoteMeta?.kind};
    this.kind=this.annotation.kind;
    this.input.commitValue(this.annotation.comment);
   }else this.input.commitValue(row.text);
   this.stale=false;this.status='已保存';this.ok=true;this.options.changed?.();this.options.saved(row,undo);this.plugin.refresh();
  }catch(error){
   if(this.destroyed)return;
   this.stale=error instanceof SourceError&&error.code==='stale';
   this.status=this.stale?'正本已变化，草稿已保留；请重新读取或到原日记核对。':errorText(error)+'。草稿已保留。';
  }finally{this.busy=false;this.sync();if(this.options.continuous)this.focus();}
 }
 private async undoLast(){
  const last=this.lastWrite;
  if(!last||this.busy||this.dirty||this.destroyed)return;
  this.lastWrite=undefined;this.busy=true;this.sync();
  try{
   await last.undo();
   if(this.destroyed)return;
   this.row=(await this.plugin.records.reload(last.row)).row??last.row;
   if(this.destroyed)return;
   if(this.annotation){
    const reparsed=this.plugin.data&&this.plugin.workbench?parseNoteAnnotation(this.row,this.plugin.data,path=>this.plugin.workbench.isDaily(path)):null;
    this.annotation=reparsed??last.annotation??this.annotation;
    this.kind=this.annotation.kind;
    this.input.commitValue(this.annotation.comment);
   }else this.input.commitValue(this.row.text);
   this.status='已撤销记录修改';
   this.options.changed?.();this.options.saved(this.row);
   this.plugin.refresh();
  }catch(error){if(!this.destroyed)this.status=errorText(error);}
  finally{this.busy=false;this.sync();}
 }
 destroy(){
  if(this.destroyed)return;
  this.destroyed=true;this.discard=undefined;
  this.input.destroy();render(null,this.el);this.el.remove();
 }
}

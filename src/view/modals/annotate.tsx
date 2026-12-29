import { createRef, type ComponentChildren } from 'preact';
import type HomePlugin from '../../main';
import type { AnnotationKind, PendingNoteQuote } from '../../note-annotations';
import { recordExcerpt, type RecordEntry } from '../../record-service';
import type { Target } from '../../settings';
import { AnnotationKindPicker } from '../annotation-kind';
import { errorText } from '../dom';
import { WorkbenchModal } from '../modal';
import { bindRecordPrivacy } from '../record-privacy';
import { RecordInput } from '../record-input';
import { saveRecordFiles } from '../record-files';
import { DiscardGate } from '../discard-gate';

export interface AnnotateResult {target:Target;text:string;undo:()=>Promise<void>}
export interface NoteAnnotateResult extends AnnotateResult {row:RecordEntry}

abstract class AnnotationModal<Result> extends WorkbenchModal {
 private input?:RecordInput;
 private receiving=0;
 private finished=false;
 private gate=false;
 private focusTimer?:number;
 private unbindPrivacy?:()=>void;
 private readonly field=createRef<HTMLDivElement>();
 constructor(readonly plugin:HomePlugin,readonly saved:(result:Result)=>void){super(plugin.app);}
 protected abstract source():ComponentChildren;
 protected abstract write(text:string):Promise<Result>;
 protected abstract readonly note:boolean;
 private focus(){
  if(!this.plugin.recordPrivacy)this.input?.inputEl.focus({preventScroll:true});
 }
 private finish(){
  if(this.finished)return;
  this.finished=true;super.close();
 }
 private keepEditing(){this.gate=false;this.update();this.focus();}
 close(){
  if(this.busy||this.receiving||this.input?.isComposing)return;
  if(!this.input?.value.trim()){this.finish();return;}
  if(this.gate){this.keepEditing();return;}
  this.gate=true;this.update();
 }
 private save(){
  const input=this.input;
  if(this.finished||this.busy||this.receiving||!input||input.isComposing)return;
  const text=input.value;
  this.gate=false;
  input.setDisabled(true);
  this.submit(()=>this.write(text),result=>{
   try{this.saved(result);}finally{this.finish();}
  });
 }
 protected onFailure(){this.error+='。草稿已保留。';this.update();this.input?.setDisabled(false);this.focus();}
 onOpen(){
  const classes=this.note?['wb-annotate-modal','wb-note-annotate-modal']:['wb-annotate-modal'];
  this.modalEl.classList.add(...classes);this.contentEl.classList.add(...classes);
  this.titleEl.classList.add('wb-modal-title');
  this.present(this.note?this.plugin.t('noteAnnotateTitle'):'批注记录',()=>{
   const locked=this.busy||this.receiving>0;
   return <>
    {this.source()}
    <div class="wb-field" ref={this.field}>批注内容</div>
    <p class="wb-form-status" role="status" aria-live="polite">{this.busy?'正在保存…':this.error}</p>
    {this.gate&&<DiscardGate text="放弃未保存的批注？" discard={()=>this.finish()} keep={()=>this.keepEditing()}/>}
    <div class="wb-modal-actions">
     <button type="button" class="wb-text-button" disabled={locked} onClick={()=>this.close()}>取消</button>
     <button type="button" class="wb-primary" disabled={locked} data-wb-focus={this.note?'note-annotate-save':'record-annotate-save'}
      onClick={()=>this.save()}>{this.note?this.plugin.t('noteAnnotateAction'):'批注'}</button>
    </div>
   </>;
  });
  this.input=new RecordInput(this.plugin.app,this.plugin.data,this.field.current!,{
   label:'批注内容',placeholder:this.note?this.plugin.t('noteAnnotatePlaceholder'):'写下对这条记录的批注（可选）…',value:'',
   onChange:text=>{if(this.gate&&!text.trim()){this.gate=false;this.update();}},
   onSubmit:()=>this.save(),
   onPasteFiles:async files=>{
    this.receiving++;this.update();
    try{return await saveRecordFiles(this.plugin,files);}
    catch(error){this.error=errorText(error);return undefined;}
    finally{this.receiving--;this.update();}
   }
  });
  this.input.setDisabled(false);
  this.unbindPrivacy=bindRecordPrivacy(this.plugin,[this.modalEl,this.contentEl]);
  this.focusTimer=window.setTimeout(()=>this.focus(),0);
 }
 protected dispose(){
  window.clearTimeout(this.focusTimer);
  this.unbindPrivacy?.();this.unbindPrivacy=undefined;
  this.input?.destroy();this.input=undefined;
 }
}

export class RecordAnnotateModal extends AnnotationModal<AnnotateResult> {
 protected readonly note=false;
 constructor(plugin:HomePlugin,readonly row:RecordEntry,saved:(result:AnnotateResult)=>void){super(plugin,saved);}
 protected source(){
  return <p class="wb-hint wb-annotate-source">{'来源：'+this.row.date+(this.row.time?' '+this.row.time:'')+' · '+recordExcerpt(this.row.text)}</p>;
 }
 protected write(text:string){return this.plugin.records.annotate(this.row,text);}
 protected dispose(){
  super.dispose();
  this.contentEl.ownerDocument.querySelector<HTMLElement>('[data-wb-record="'+CSS.escape(this.row.path+'#'+this.row.line)+'"]')?.focus();
 }
}

export class NoteAnnotateModal extends AnnotationModal<NoteAnnotateResult> {
 protected readonly note=true;
 private kind?:AnnotationKind;
 private expanded=false;
 constructor(plugin:HomePlugin,readonly quote:PendingNoteQuote,saved:(result:NoteAnnotateResult)=>void,readonly options?:{fromHighlight?:boolean}){
  super(plugin,saved);
  this.kind=quote.kind;
 }
 protected source(){
  const {quote,noteName,heading}=this.quote;
  const long=quote.length>180||quote.split('\n').length>4;
  return <>
   <div class="wb-note-annotate-source">
    <p class="wb-hint wb-annotate-source">{'来源：[['+noteName+(heading?'#'+heading:'')+']]'}</p>
    {this.options?.fromHighlight&&<span class="wb-chip">高亮摘录</span>}
   </div>
   <blockquote class={'wb-note-quote-preview'+(long&&!this.expanded?' is-clamped':'')}>{quote}</blockquote>
   {long&&<button type="button" class="wb-text-button wb-note-quote-toggle" tabIndex={-1}
    onClick={()=>{this.expanded=!this.expanded;this.update();}}>{this.expanded?'收起引文':'展开引文'}</button>}
   <AnnotationKindPicker plugin={this.plugin} selected={this.kind} change={next=>{this.kind=next;this.update();}}/>
  </>;
 }
 protected write(comment:string){
  const {notePath,heading,quote,quoteMeta}=this.quote;
  return this.plugin.records.annotateNote({notePath,heading,quote,comment,...(this.kind?{kind:this.kind}:{}),quoteMeta});
 }
}

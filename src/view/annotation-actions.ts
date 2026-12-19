import { Modal, Notice } from 'obsidian';
import type HomePlugin from '../main';
import { normalizeQueryText, type NoteAnnotation } from '../note-annotations';
import { button, icon, node } from './dom';
import { DeleteModal } from './modals/confirm';
import { RecordEditor } from './record-editor';
import { bindRecordPrivacy } from './record-privacy';
import type { UndoDeletion } from './session';

export function annotationNotice(plugin:HomePlugin,path:string,doc:Document,message:string,undo?:()=>Promise<void>){
 const fragment=doc.defaultView!.createFragment();
 const line=fragment.createSpan({text:message});
 if(undo){
  line.append('　');
  const revert=button(line,'撤销',async()=>{
   if(revert.disabled)return;
   revert.disabled=true;
   notice.hide();
   await undo();
   plugin.refresh(path);
  });
 }
 const notice=new Notice(fragment,10000);
}

export function deleteAnnotation(plugin:HomePlugin,ann:NoteAnnotation,doc:Document,deleted?:(result:UndoDeletion)=>void){
 const {row}=ann;
 new DeleteModal(plugin,{
  title:'删除这条批注？',
  target:host=>{
   host.classList.add('wb-delete-annotation');
   const meta=node('div',host,'wb-ann-delete-meta');
   icon(meta,'message-square');
   node('span',meta,'',row.date+' '+row.time);
   if(row.starred)icon(meta,'star');
   const preview=node('div',host,'wb-ann-delete-preview');
   const sync=(privateMode:boolean)=>{
    preview.empty();
    if(privateMode){node('span',preview,'wb-hint','隐私模式已隐藏引文和批注内容');return;}
    node('blockquote',preview,'wb-note-quote-preview is-clamped',normalizeQueryText(ann.quote)||ann.quote);
    if(ann.comment)node('div',preview,'wb-ann-delete-comment',normalizeQueryText(ann.comment)||'含附件');
   };
   sync(plugin.recordPrivacy);
   return plugin.onRecordPrivacy(sync);
  },
  hint:['将从当天日记移除这条'+(ann.comment?'引文和批注':'引文')+'。原文章、附件和其他记录保留。','删除后可立即撤销。'],
  remove:()=>plugin.records.remove(row),
  deleted:result=>{
   if(deleted)deleted(result);
   else annotationNotice(plugin,row.path,doc,'已删除批注',result.undo);
  }
 }).open();
}

export class AnnotationEditModal extends Modal {
 private editor?:RecordEditor;
 private unbind?:()=>void;
 constructor(private readonly plugin:HomePlugin,private readonly annotation:NoteAnnotation){super(plugin.app);}
 onOpen(){
  const {row,comment}=this.annotation;
  this.modalEl.classList.add('wb-modal-host','wb-annotate-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=comment?'编辑批注':'补充想法';
  this.contentEl.classList.add('wb-modal','wb-annotate-modal','wb-edit-annotation');
  this.editor=new RecordEditor(this.plugin,row,this.contentEl,{
   annotation:this.annotation,seamless:true,escape:false,
   close:()=>super.close(),
   saved:(_,undo)=>{
    annotationNotice(this.plugin,row.path,this.contentEl.ownerDocument,'已更新批注',undo);
    super.close();
   },
  });
  this.unbind=bindRecordPrivacy(this.plugin,[this.modalEl,this.contentEl]);
  if(!this.plugin.recordPrivacy)this.editor.focus();
 }
 close(){if(this.editor)this.editor.requestClose(()=>super.close());else super.close();}
 onClose(){this.unbind?.();this.editor?.destroy();this.editor=undefined;}
}

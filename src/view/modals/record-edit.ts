import { Modal, setTooltip } from 'obsidian';
import type { RecordEntry } from '../../record-service';
import type HomePlugin from '../../main';
import { RecordEditor } from '../record-editor';
import { button, icon, node, syncExpandButton } from '../dom';
import { renderFormatToolbar } from '../record-compose-parts';

export class RecordEditModal extends Modal {
 private editor?:RecordEditor;
 private focusTimer?:number;
 private head?:HTMLElement;
 private expand?:HTMLButtonElement;
 private popout?:HTMLButtonElement;
 private tools?:HTMLElement;
 private dest?:HTMLElement;
 private expanded=false;
 private bypassClose=false;
 private unbindPrivacy?:()=>void;
 constructor(readonly plugin:HomePlugin,readonly row:RecordEntry,readonly saved:(undo?:()=>Promise<void>)=>void){super(plugin.app);}
 close(){if(this.bypassClose||!this.editor)super.close();else this.editor.requestClose(()=>super.close());}
 onOpen(){
  this.titleEl.classList.add('wb-modal-title');this.titleEl.textContent='编辑记录';this.contentEl.classList.add('wb-modal');
  this.modalEl.classList.add('wb-record-modal');
  const head=this.head=this.titleEl.parentElement??this.contentEl;
  const popout=this.popout=button(head,'',()=>this.popOutToTab(),'wb-icon-button wb-record-expand wb-record-popout');
  icon(popout,'external-link');
  popout.setAttribute('aria-label','在标签页中深入编辑');
  setTooltip(popout,'在标签页中深入编辑');
  popout.dataset.wbFocus='record-edit-popout';
  popout.addEventListener('mousedown',event=>event.preventDefault());
  const expand=this.expand=button(head,'',()=>this.toggleExpand(),'wb-icon-button wb-record-expand');syncExpandButton(expand,false);
  expand.addEventListener('mousedown',event=>event.preventDefault());
  this.editor=new RecordEditor(this.plugin,this.row,this.contentEl,{escape:false,close:()=>super.close(),saved:(_row,undo)=>{this.saved(undo);super.close();}});
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.syncPrivacy(enabled));
  this.syncPrivacy(this.plugin.recordPrivacy);
  this.focusTimer=window.setTimeout(()=>{if(!this.plugin.recordPrivacy)this.editor?.focus();},0);
 }
 private syncPrivacy(enabled:boolean){
  this.modalEl.classList.toggle('is-record-privacy',enabled);
  this.contentEl.classList.toggle('is-record-privacy',enabled);
 }
 private async popOutToTab(){
  if(!this.editor)return;
  const state=this.editor.state;
  if(!this.plugin.data.allowed(state.row.path))return;
  const selection=this.editor.input.selection;
  await this.plugin.openRecordStudio({
   mode:'continuous',
   entry:state.row,
   text:state.text,
   attachments:state.attachments,
  },{newTab:true,selection});
  this.bypassClose=true;
  this.close();
 }
 private toggleExpand(){
  if(!this.editor||!this.head||!this.expand||!this.popout)return;
  this.expanded=!this.expanded;
  syncExpandButton(this.expand,this.expanded);
  this.modalEl.classList.toggle('wb-longform-modal',this.expanded);
  this.head.classList.toggle('wb-longform-head',this.expanded);
  this.contentEl.classList.toggle('wb-longform',this.expanded);
  this.contentEl.classList.toggle('home-workbench',this.expanded);
  if(this.expanded){
   this.tools=renderFormatToolbar(this.head,this.editor.input);this.head.insertBefore(this.tools,this.popout);
   const row=this.editor.row;
   const dest=this.dest=node('p',this.head,'wb-longform-dest');const destText=row.date+(row.time?' '+row.time:'')+' · '+row.path;dest.textContent=destText;dest.setAttribute('aria-label',destText);this.head.insertBefore(dest,this.popout);
   this.editor.input.setMarkdownEditing(true);
  }else{
   this.tools?.remove();this.tools=undefined;this.dest?.remove();this.dest=undefined;
   this.editor.input.setMarkdownEditing(false);
  }
 }
 onClose(){window.clearTimeout(this.focusTimer);this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.editor?.destroy();this.editor=undefined;}
}

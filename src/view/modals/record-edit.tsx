import { Modal, setTooltip } from 'obsidian';
import { createPortal, render } from 'preact';
import type { RecordEntry } from '../../record-service';
import type HomePlugin from '../../main';
import { RecordEditor } from '../record-editor';
import { runAction } from '../dom';
import { Icon } from '../modal';
import { bindRecordPrivacy, FormatToolbar } from '../record-compose-parts';

export class RecordEditModal extends Modal {
 private editor?:RecordEditor;
 private focusTimer?:number;
 private expanded=false;
 private opening=false;
 private unbindPrivacy?:()=>void;
 constructor(readonly plugin:HomePlugin,readonly row:RecordEntry,readonly saved:(undo?:()=>Promise<void>)=>void){super(plugin.app);}
 close(){if(!this.editor)super.close();else this.editor.requestClose(()=>super.close());}
 onOpen(){
  this.titleEl.classList.add('wb-modal-title');this.contentEl.classList.add('wb-modal');
  this.modalEl.classList.add('wb-record-modal');
  this.editor=new RecordEditor(this.plugin,this.row,this.contentEl,{escape:false,close:()=>super.close(),saved:(_row,undo)=>{this.saved(undo);super.close();}});
  this.header();
  this.unbindPrivacy=bindRecordPrivacy(this.plugin,[this.modalEl,this.contentEl]);
  this.focusTimer=window.setTimeout(()=>{if(!this.plugin.recordPrivacy)this.editor?.focus();},0);
 }
 private async popOutToTab(){
  const editor=this.editor;
  if(!editor||this.opening||editor.input.isComposing)return;
  const state=editor.state;
  if(!this.plugin.data.allowed(state.row.path))return;
  this.opening=true;
  try{
   await this.plugin.openRecordStudio({
    mode:'continuous',entry:state.row,text:state.text,attachments:state.attachments,
   },{newTab:true,selection:editor.input.selection});
   if(this.editor!==editor)return;
   const current=editor.state;
   if(current.text===state.text&&current.attachments.length===state.attachments.length&&current.attachments.every((path,i)=>path===state.attachments[i]))super.close();
  }finally{this.opening=false;}
 }
 private header(){
  if(!this.editor)return;
  const {row,input}=this.editor;
  const head=this.titleEl.parentElement??this.contentEl;
  const label='在标签页中深入编辑';
  const dest=row.date+(row.time?' '+row.time:'')+' · '+row.path;
  const expanded=this.expanded;
  this.modalEl.classList.toggle('wb-longform-modal',expanded);
  head.classList.toggle('wb-longform-head',expanded);
  this.contentEl.classList.toggle('wb-longform',expanded);
  this.contentEl.classList.toggle('home-workbench',expanded);
  render(<>编辑记录{createPortal(<>
   {expanded&&<><FormatToolbar input={input}/><p class="wb-longform-dest" aria-label={dest}>{dest}</p></>}
   <button type="button" class="wb-icon-button wb-record-expand wb-record-popout" data-wb-focus="record-edit-popout"
    aria-label={label} ref={el=>{if(el)setTooltip(el,label);}} onMouseDown={e=>e.preventDefault()}
    onClick={()=>runAction(()=>this.popOutToTab())}><Icon name="external-link"/></button>
   <button type="button" class="wb-icon-button wb-record-expand" aria-expanded={expanded} aria-label={expanded?'收起编辑':'展开编辑'}
    onMouseDown={e=>e.preventDefault()} onClick={()=>{this.expanded=!expanded;this.header();}}>
    <Icon name={expanded?'minimize-2':'maximize-2'}/>
   </button>
  </>,head)}</>,this.titleEl);
 }
 onClose(){
  window.clearTimeout(this.focusTimer);
  this.unbindPrivacy?.();this.unbindPrivacy=undefined;
  render(null,this.titleEl);
  this.editor?.destroy();this.editor=undefined;
 }
}

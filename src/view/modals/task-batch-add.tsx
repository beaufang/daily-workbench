import { Modal } from 'obsidian';
import { render } from 'preact';
import type HomePlugin from '../../main';
import type { WorkbenchService } from '../../workbench/service';
import { isNodeTarget, modalGate } from '../dom';
import { BatchAddForm } from '../batch-add/form';
import type { BatchAddHandle, BatchAddOptions } from '../batch-add/types';

export type { BatchAddOptions, BatchAddResultInfo } from '../batch-add/types';

export class BatchAddModal extends Modal {
 private handle:{current?:BatchAddHandle}={};
 private gate?:HTMLElement;
 private finished=false;
 private submitKeys?:(event:KeyboardEvent)=>void;
 private boundSubmitWin?:Window;
 private readonly escape=(event:KeyboardEvent)=>{
  if(event.key!=='Escape'||event.isComposing)return;
  event.preventDefault();event.stopPropagation();this.requestClose();
 };
 private readonly taskSource:WorkbenchService;

 constructor(readonly plugin:HomePlugin,private readonly options:BatchAddOptions){
  super(plugin.app);
  this.taskSource=options.source??plugin.workbench;
 }

 onClose(){
  this.contentEl.removeEventListener('keydown',this.escape,true);
  if(this.submitKeys)this.boundSubmitWin?.removeEventListener('keydown',this.submitKeys,true);
  this.boundSubmitWin=undefined;
  this.submitKeys=undefined;
  this.gate?.remove();
  this.gate=undefined;
  this.handle.current=undefined;
  render(null,this.contentEl);
 }

 close(){this.requestClose();}

 private requestClose(){
  if(this.handle.current?.isBusy())return;
  if(this.gate){
   this.gate.remove();
   this.gate=undefined;
   this.handle.current?.focusInput();
   return;
  }
  if(this.handle.current?.isDirty()){this.showGate();return;}
  this.finish();
 }

 private finish(){if(this.finished)return;this.finished=true;super.close();}

 private showGate(){
  if(this.gate)return;
  this.gate=modalGate(
   this.contentEl,
   '放弃未保存的批量任务？',
   ()=>{this.gate?.remove();this.gate=undefined;this.finish();},
   ()=>{this.gate?.remove();this.gate=undefined;this.handle.current?.focusInput();}
  );
 }

 onOpen(){
  this.modalEl.classList.add('wb-modal-host','wb-batch-add-modal');
  const el=this.contentEl;
  el.classList.add('wb-modal','wb-batch-add');
  this.titleEl.classList.add('wb-modal-title');
  const parent=this.options.parent;
  const childTerm=parent?(parent.depth===2?'孙任务':'子任务'):'任务';
  this.titleEl.textContent=this.options.modalTitle||(parent?'批量添加'+childTerm:'批量添加任务');

  render(<BatchAddForm
   plugin={this.plugin}
   options={this.options}
   taskSource={this.taskSource}
   handle={this.handle}
   requestClose={()=>this.requestClose()}
   onWritten={info=>{
    try{this.options.created?.(info);}
    finally{try{this.plugin.refresh();}finally{this.finish();}}
   }}
  />,el);

  el.addEventListener('keydown',this.escape,true);

  this.submitKeys=(event:KeyboardEvent)=>{
   if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.isComposing)return;
   const target=event.target;
   if(!isNodeTarget(target)||!el.contains(target))return;
   event.preventDefault();
   event.stopImmediatePropagation();
   this.handle.current?.submit();
  };
  this.boundSubmitWin=el.ownerDocument.defaultView??window;
  this.boundSubmitWin.addEventListener('keydown',this.submitKeys,true);
 }
}

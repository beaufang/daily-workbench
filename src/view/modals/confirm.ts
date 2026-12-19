import { Modal } from 'obsidian';
import type HomePlugin from '../../main';
import { button, errorText, node } from '../dom';
import type { UndoDeletion } from '../session';
interface DeleteOptions {title:string;target:string|((host:HTMLElement)=>()=>void);hint:string[];remove:()=>Promise<UndoDeletion>;deleted:(undo:UndoDeletion)=>void}
export class DeleteModal extends Modal {
 constructor(readonly plugin:HomePlugin,readonly options:DeleteOptions){super(plugin.app);}
 private unbind?:()=>void;
 private busy=false;
 close(){if(!this.busy)super.close();}
 onClose(){this.unbind?.();}
 onOpen(){
  this.modalEl.classList.add('wb-modal-host');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=this.options.title;
  this.contentEl.classList.add('wb-modal');
  const {target}=this.options;
  if(typeof target==='string')node('p',this.contentEl,'wb-delete-target',target);
  else this.unbind=target(this.contentEl);
  for(const hint of this.options.hint)node('p',this.contentEl,'wb-hint',hint);
  const status=node('p',this.contentEl,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',this.contentEl,'wb-modal-actions');
  const cancel=button(actions,'取消',()=>this.close());
  const confirm=button(actions,'确认删除',async()=>{
   if(this.busy)return;
   this.busy=confirm.disabled=cancel.disabled=true;
   try{
    const undo=await this.options.remove();
    this.options.deleted(undo);
    this.plugin.refresh();
    super.close();
   }catch(error){
    status.textContent=errorText(error);
    this.busy=confirm.disabled=cancel.disabled=false;
   }
  },'wb-danger');
  cancel.focus();
 }
}
export class ProposalModal extends Modal {
 private settled=false;
 constructor(readonly plugin:HomePlugin,readonly options:{title:string;body:string;hint?:string;confirm:string;danger?:boolean;onConfirm:()=>Promise<void>;onDismiss?:()=>Promise<void>}){super(plugin.app);}
 onOpen(){
  this.modalEl.classList.add('wb-modal-host');this.titleEl.classList.add('wb-modal-title');this.titleEl.textContent=this.options.title;const el=this.contentEl;el.classList.add('wb-modal');
  node('p',el,'wb-delete-target',this.options.body);if(this.options.hint)node('p',el,'wb-hint',this.options.hint);
  const status=node('p',el,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',el,'wb-modal-actions');
  const dismiss=button(actions,'先不',()=>this.close(),'wb-quiet');
  const confirm=button(actions,this.options.confirm,async()=>{if(confirm.disabled)return;confirm.disabled=true;dismiss.disabled=true;status.textContent='正在写入…';
   try{this.settled=true;await this.options.onConfirm();this.close();}catch(error){this.settled=false;status.textContent=errorText(error);confirm.disabled=false;dismiss.disabled=false;}},this.options.danger?'wb-danger':'wb-primary');
  dismiss.focus();
  this.onClose=()=>{if(!this.settled)void this.options.onDismiss?.();};
 }
}

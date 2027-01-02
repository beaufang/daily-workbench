import type { ComponentChildren } from 'preact';
import type HomePlugin from '../../main';
import { WorkbenchModal } from '../modal';
import type { UndoDeletion } from '../session';

interface DeleteOptions {
 title:string;
 target:string|((privateMode:boolean)=>ComponentChildren);
 hint:string[];
 confirm?:string;
 danger?:boolean;
 remove:()=>Promise<UndoDeletion>;
 deleted:(undo:UndoDeletion)=>void;
}

interface ProposalOptions {
 title:string;
 body:string;
 hint?:string;
 confirm:string;
 danger?:boolean;
 onConfirm:()=>Promise<void>;
 onDismiss?:()=>Promise<void>;
}

abstract class Confirmation extends WorkbenchModal {
 protected ask(title:string,body:()=>ComponentChildren,hints:string[],options:{proposal?:boolean;confirm:string;danger:boolean;accept:()=>void}){
  const {proposal,confirm,danger,accept}=options;
  this.titleEl.classList.add('wb-modal-title');
  this.present(title,()=><>
   {body()}
   {hints.map((hint,index)=><p key={index} class="wb-hint">{hint}</p>)}
   <p class="wb-form-status" role="status">{this.busy&&proposal?'正在写入…':this.error}</p>
   <div class="wb-modal-actions">
    <button type="button" class={proposal?'wb-quiet':''} disabled={this.busy} onClick={()=>this.close()}>{proposal?'先不':'取消'}</button>
    <button type="button" class={danger?'wb-danger':'wb-primary'} disabled={this.busy} onClick={accept}>{confirm}</button>
   </div>
  </>);
  this.contentEl.querySelector('button')?.focus();
 }
}

export class DeleteModal extends Confirmation {
 constructor(readonly plugin:HomePlugin,readonly options:DeleteOptions){super(plugin.app);}
 private unbind?:()=>void;
 protected dispose(){this.unbind?.();this.unbind=undefined;}
 onOpen(){
  const {title,target,hint,remove,deleted}=this.options;
  let hidden=this.plugin.recordPrivacy;
  if(typeof target==='function'){
   this.contentEl.classList.add('wb-delete-annotation');
   this.unbind=this.plugin.onRecordPrivacy(value=>{hidden=value;this.update();});
  }
  this.ask(title,()=>typeof target==='string'?<p class="wb-delete-target">{target}</p>:target(hidden),hint,{confirm:this.options.confirm??'确认删除',danger:this.options.danger??true,accept:()=>{
   this.submit(remove,undo=>{
    try{deleted(undo);this.plugin.refresh();}
    finally{this.close();}
   });
  }});
 }
}

export class ProposalModal extends Confirmation {
 private settled=false;
 constructor(readonly plugin:HomePlugin,readonly options:ProposalOptions){super(plugin.app);}
 onOpen(){
  const {title,body,hint,confirm,danger,onConfirm}=this.options;
  this.ask(title,()=><p class="wb-delete-target">{body}</p>,hint?[hint]:[],{proposal:true,confirm,danger:!!danger,accept:()=>{
   this.submit(onConfirm,()=>{this.settled=true;this.close();});
  }});
 }
 protected dispose(){if(!this.settled)void this.options.onDismiss?.();}
}

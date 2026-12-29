import { Modal, setIcon } from 'obsidian';
import { render, type ComponentChildren } from 'preact';
import { useCallback } from 'preact/hooks';
import { errorText, runAction } from './dom';

export function Icon({name}:{name:string}){
 const ref=useCallback((el:HTMLSpanElement|null)=>{if(el)setIcon(el,name);},[name]);
 return <span class="wb-icon" aria-hidden="true" ref={ref}/>;
}

export abstract class WorkbenchModal extends Modal {
 private content?:()=>ComponentChildren;
 protected busy=false;
 protected error='';

 protected present(title:ComponentChildren,content:()=>ComponentChildren,standardHost=true){
  if(standardHost)this.modalEl.classList.add('wb-modal-host');
  this.contentEl.classList.add('wb-modal');
  render(title,this.titleEl);
  this.content=content;
  this.update();
 }

 protected update(){
  if(this.content)render(this.content(),this.contentEl);
 }

 protected submit<T>(write:()=>Promise<T>,done:(value:T)=>void=()=>this.close()){
  if(this.busy||!this.content)return;
  this.busy=true;
  this.error='';
  this.update();
  runAction(async()=>{
   let result:T;
   try{result=await write();}
   catch(error){
    this.busy=false;
    this.error=errorText(error);
    this.update();
    if(this.content)this.onFailure();
    return;
   }
   this.busy=false;
   done(result);
  });
 }

 close(){if(!this.busy)super.close();}
 protected onFailure(){}
 protected dispose(){}
 onClose(){
  this.content=undefined;
  render(null,this.contentEl);
  render(null,this.titleEl);
  this.dispose();
 }
}

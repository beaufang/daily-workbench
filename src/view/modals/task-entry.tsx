import { Modal } from 'obsidian';
import { render, type ComponentChildren } from 'preact';
import type HomePlugin from '../../main';
import { isNodeTarget } from '../dom';

export interface TaskEntryHandle {
 isDirty:()=>boolean;
 isBusy:()=>boolean;
 focusInput:()=>void;
 submit:()=>void;
}

export abstract class TaskEntryModal extends Modal {
 protected readonly handle:{current?:TaskEntryHandle}={};
 private win?:Window;
 private gate=false;
 private finished=false;
 private form?:ComponentChildren;

 constructor(readonly plugin:HomePlugin,private readonly discard:string){
  super(plugin.app);
  (this as unknown as {hasInitialInputFocus?:boolean}).hasInitialInputFocus=false;
 }

 protected mount(title:string,form:ComponentChildren){
  this.modalEl.classList.add('wb-modal-host');
  this.contentEl.classList.add('wb-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=title;
  this.form=form;
  this.draw();
  this.contentEl.addEventListener('keydown',this.escape,true);
  this.win=this.contentEl.ownerDocument.defaultView??window;
  this.win.addEventListener('keydown',this.submitKeys,true);
 }

 private readonly escape=(event:KeyboardEvent)=>{
  if(event.defaultPrevented||event.key!=='Escape'||event.isComposing)return;
  event.preventDefault();event.stopPropagation();this.close();
 };

 private readonly submitKeys=(event:KeyboardEvent)=>{
  if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.isComposing)return;
  if(!isNodeTarget(event.target)||!this.contentEl.contains(event.target))return;
  event.preventDefault();event.stopImmediatePropagation();
  this.handle.current?.submit();
 };

 close(){
  if(this.handle.current?.isBusy())return;
  if(this.gate){this.keep();return;}
  if(!this.handle.current?.isDirty()){this.finish();return;}
  this.gate=true;
  this.draw();
  this.contentEl.querySelector<HTMLButtonElement>('.wb-modal-gate button:last-child')?.focus();
 }

 private draw(){
  render(<>{this.form}{this.gate&&<div class="wb-gate wb-modal-gate" role="group" aria-label={this.discard}>
   <span class="wb-gate-text">{this.discard}</span>
   <button type="button" class="wb-text-button wb-gate-confirm" onClick={()=>this.finish()}>放弃修改</button>
   <button type="button" class="wb-text-button" onClick={()=>this.keep()}>继续编辑</button>
  </div>}</>,this.contentEl);
 }

 private keep(){
  this.gate=false;
  this.draw();
  this.handle.current?.focusInput();
 }

 private finish(){
  if(this.finished)return;
  this.finished=true;
  super.close();
 }

 protected written(notify:()=>void){
  try{notify();}
  finally{try{this.plugin.refresh();}finally{this.finish();}}
 }

 onClose(){
  this.contentEl.removeEventListener('keydown',this.escape,true);
  this.win?.removeEventListener('keydown',this.submitKeys,true);
  this.win=undefined;
  this.form=undefined;
  this.handle.current=undefined;
  render(null,this.contentEl);
 }
}

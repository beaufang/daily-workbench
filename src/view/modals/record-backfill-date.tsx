import { createRef } from 'preact';
import type HomePlugin from '../../main';
import { calendarDay } from '../../capture-service';
import { WorkbenchModal } from '../modal';

export class RecordBackfillDateModal extends WorkbenchModal {
 private value:string;
 private readonly inputRef=createRef<HTMLInputElement>();
 private focusTimer?:number;

 constructor(
  readonly plugin:HomePlugin,
  private readonly today:string,
  initial:string,
  private readonly picked:(date:string)=>void
 ){
  super(plugin.app);
  this.value=initial;
 }

 private commit(){
  const valid=calendarDay(this.value);
  if(!valid){
   this.error='请选择有效日期（YYYY-MM-DD）';
   this.update();
   return;
  }
  if(valid>this.today){
   this.error='不能补记未来日期，请选择今天或之前的日期';
   this.update();
   return;
  }
  this.picked(valid);
  this.close();
 }

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-backfill-date-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.present(this.plugin.t('recordBackfillCustom'),()=> <>
   <label class="wb-field">选择写入日记的日期
    <input ref={this.inputRef} type="date" max={this.today} value={this.value}
     data-wb-focus="backfill-date-input"
     onInput={event=>{this.value=event.currentTarget.value;this.error='';this.update();}}
     onKeyDown={event=>{
      if(event.key==='Enter'&&!event.isComposing){event.preventDefault();this.commit();}
     }}/>
   </label>
   <p class={'wb-form-status'+(this.error?' is-error':'')} role="status">{this.error}</p>
   <div class="wb-modal-actions">
    <button type="button" class="wb-text-button" onClick={()=>this.close()}>取消</button>
    <button type="button" class="wb-primary" data-wb-focus="backfill-date-submit" onClick={()=>this.commit()}>确定</button>
   </div>
  </>);
  this.focusTimer=window.setTimeout(()=>this.inputRef.current?.focus({preventScroll:true}),0);
 }

 protected dispose(){
  window.clearTimeout(this.focusTimer);
 }
}

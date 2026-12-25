import { Modal } from 'obsidian';
import { calendarDate, calendarShiftParts, localCalendar } from '../../capture-service';
import type HomePlugin from '../../main';
import { staleTasks, type StaleTaskItem } from '../../workbench/triage';
import { button, errorText, icon, node } from '../dom';
import { openSource } from '../task-parts';
import { DueDateModal } from './pickers';

export interface TaskTriageHost {
 rememberUndo(undo:()=>Promise<void>):void;
 undo():Promise<void>;
 closed():void;
}

export class TaskTriageModal extends Modal {
 private items:StaleTaskItem[]=[];
 private skipped=new Set<string>();
 private busy=false;
 private closed=false;
 private handled=0;
 private message='';
 private messageTone:'ok'|'error'='ok';
 private hasUndo=false;

 constructor(readonly plugin:HomePlugin,private readonly host:TaskTriageHost){super(plugin.app);}

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-triage-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent='静置任务分拣';
  this.contentEl.classList.add('wb-modal','wb-triage');
  this.modalEl.addEventListener('keydown',this.keys,true);
  const loading=node('div',this.contentEl,'wb-loading');
  icon(loading,'loader');
  node('p',loading,'wb-hint','正在扫描静置任务…');
  void this.load();
 }

 close(){if(!this.busy)super.close();}
 onClose(){
  this.closed=true;
  this.modalEl.removeEventListener('keydown',this.keys,true);
  this.host.closed();
 }

 private keys=(event:KeyboardEvent)=>{
  if(this.busy||event.isComposing)return;
  const target=event.target as HTMLElement|null;
  if(target&&(target.tagName==='INPUT'||target.tagName==='TEXTAREA'||target.tagName==='SELECT'))return;
  if((event.ctrlKey||event.metaKey)&&!event.shiftKey&&!event.altKey&&event.key.toLowerCase()==='z'&&this.hasUndo){
   event.preventDefault();event.stopPropagation();void this.runUndo();return;
  }
  const current=this.currentItem();
  if(!current||event.ctrlKey||event.metaKey||event.altKey)return;
  if(event.key==='1'){event.preventDefault();void this.act('focus',current);}
  else if(event.key==='2'){event.preventDefault();void this.act('tomorrow',current);}
  else if(event.key==='d'||event.key==='D'){event.preventDefault();void this.act('due',current);}
  else if(event.key==='3'){event.preventDefault();void this.act('pause',current);}
  else if(event.key==='4'){event.preventDefault();void this.act('abandon',current);}
  else if(event.key===' '){event.preventDefault();this.skipped.add(current.row.id);this.draw();}
 };

 private currentItem(){
  return this.items.find(item=>!this.skipped.has(item.row.id));
 }

 private async load(redraw=true){
  try{
   const snapshot=await this.plugin.workbench.snapshot();
   if(this.closed)return;
   const today=calendarDate(localCalendar(this.plugin.capture.environment.now()));
   const days=Math.max(1,this.plugin.settings.staleDays||14);
   this.items=staleTasks(snapshot.items,today,days);
   if(redraw)this.draw();
  }catch(error){
   if(this.closed)return;
   this.contentEl.replaceChildren();
   node('p',this.contentEl,'wb-warning',errorText(error));
  }
 }

 private async runUndo(){
  if(this.busy||!this.hasUndo)return;
  this.busy=true;
  this.draw();
  try{
   await this.host.undo();
   if(this.closed)return;
   this.hasUndo=false;
   this.handled=Math.max(0,this.handled-1);
   this.message='已撤销上次分拣操作';
   this.messageTone='ok';
   await this.load(false);
  }catch(error){
   if(this.closed)return;
   this.message=errorText(error);
   this.messageTone='error';
  }finally{
   this.busy=false;
   if(!this.closed)this.draw();
  }
 }

 private async act(kind:'focus'|'tomorrow'|'due'|'pause'|'abandon',item:StaleTaskItem,explicitDue?:string){
  if(this.busy)return;
  if(kind==='due'&&!explicitDue){
   new DueDateModal(this.app,'',due=>{void this.act('due',item,due);}).open();
   return;
  }
  this.busy=true;
  this.message='';
  this.draw();
  try{
   const now=this.plugin.capture.environment.now();
   let res:{undo:()=>Promise<void>};
   let label='';
   if(kind==='focus'){
    res=await this.plugin.workbench.setFocused(item.row,true);
    label='已加入今日聚焦';
   }else if(kind==='tomorrow'){
    const tomorrow=calendarDate(calendarShiftParts(now,1));
    res=await this.plugin.workbench.edit(item.row,{...this.plugin.workbench.details(item.row),scheduled:tomorrow});
    label='已计划到明天（'+tomorrow+'）';
   }else if(kind==='due'){
    res=await this.plugin.workbench.edit(item.row,{...this.plugin.workbench.details(item.row),due:explicitDue||''});
    label='已设截止日 '+explicitDue;
   }else if(kind==='pause'){
    res=await this.plugin.workbench.setPaused(item.row,true);
    label='已移入暂停（以后再说）';
   }else{
    res=await this.plugin.workbench.setAbandoned(item.row,true);
    label='已优雅放弃';
   }
   if(this.closed)return;
   this.host.rememberUndo(res.undo);
   this.hasUndo=true;
   this.handled++;
   this.message=label;
   this.messageTone='ok';
   this.plugin.refresh();
   await this.load(false);
  }catch(error){
   if(this.closed)return;
   this.message=errorText(error);
   this.messageTone='error';
  }finally{
   this.busy=false;
   if(!this.closed)this.draw();
  }
 }

 private draw(){
  const el=this.contentEl;
  const doc=el.ownerDocument;
  const hadFocus=doc.activeElement&&this.modalEl.contains(doc.activeElement);
  el.replaceChildren();
  const remaining=this.items.filter(item=>!this.skipped.has(item.row.id));

  const header=node('div',el,'wb-triage-head');
  node('span',header,'wb-hint','已处理 '+this.handled+' 项 · 待分拣 '+remaining.length+' 项');
  if(this.hasUndo){
   const undoBtn=button(header,'撤销上次',()=>void this.runUndo(),'wb-text-button');
   undoBtn.disabled=this.busy;
  }

  if(this.message){
   const st=node('p',el,'wb-form-status'+(this.messageTone==='error'?' is-error':' is-ok'),this.message);
   st.setAttribute('role','status');
  }

  const restoreModalFocus=()=>{
   if(this.busy)return;
   const target=el.querySelector<HTMLElement>('.wb-triage-btn:not(:disabled), .wb-modal-actions button:not(:disabled)')??el;
   if(target===el)el.tabIndex=-1;
   if(!hadFocus||!doc.activeElement||doc.activeElement===doc.body||!this.modalEl.contains(doc.activeElement))target.focus({preventScroll:true});
  };

  const current=remaining[0];
  if(!current){
   const empty=node('div',el,'wb-empty wb-triage-empty');
   icon(empty,'sparkles');
   node('p',empty,'',this.handled?'这批静置任务已整理完毕！':'目前没有长期静置的无日期任务。');
   if(this.skipped.size){
    button(empty,'重新查看跳过的 '+this.skipped.size+' 项',()=>{this.skipped.clear();this.draw();},'wb-text-button');
   }
   const foot=node('div',el,'wb-modal-actions');
   button(foot,'关闭',()=>this.close(),'wb-primary');
   restoreModalFocus();
   return;
  }

  const card=node('div',el,'wb-triage-card');
  const meta=node('div',card,'wb-triage-meta');
  node('span',meta,'wb-chip',current.row.list);
  node('span',meta,'wb-chip is-warn','静置 '+current.ageDays+' 天');
  const openBtn=button(meta,'查看原日记',()=>{void openSource(this.plugin,current.row);},'wb-text-button');
  openBtn.disabled=this.busy;

  node('h3',card,'wb-triage-title',this.plugin.workbench.display(current.row));
  if(current.row.note){
   node('p',card,'wb-triage-note',current.row.note);
  }

  const actions=node('div',el,'wb-triage-actions');
  const makeBtn=(keyHint:string,label:string,iconName:string,cls:string,run:()=>void)=>{
   const b=button(actions,'',run,'wb-triage-btn '+cls);
   b.disabled=this.busy;
   icon(b,iconName);
   node('span',b,'',label);
   node('kbd',b,'wb-triage-kbd',keyHint);
   return b;
  };
  makeBtn('1','加入聚焦','star','is-accent',()=>void this.act('focus',current));
  makeBtn('2','排到明天','calendar-arrow-up','',()=>void this.act('tomorrow',current));
  makeBtn('D','选日期…','calendar-days','',()=>void this.act('due',current));
  makeBtn('3','以后再说','pause','',()=>void this.act('pause',current));
  makeBtn('4','优雅放弃','x-circle','is-danger',()=>void this.act('abandon',current));
  makeBtn('Space','先跳过','skip-forward','',()=>{this.skipped.add(current.row.id);this.draw();});
  restoreModalFocus();
 }
}

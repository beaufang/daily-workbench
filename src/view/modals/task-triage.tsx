import { Icon, WorkbenchModal } from '../modal';
import { calendarDate, calendarShiftParts, localCalendar } from '../../capture-service';
import type HomePlugin from '../../main';
import { staleTasks, type StaleTaskItem } from '../../workbench/triage';
import { errorText, runAction } from '../dom';
import { openSource } from '../task-parts';
import { DueDateModal } from './pickers';

export interface TaskTriageHost {
 rememberUndo(undo:()=>Promise<void>):void;
 undo():Promise<void>;
 closed():void;
}

const actions=[
 ['1','加入聚焦','star','is-accent','focus'],
 ['2','排到明天','calendar-arrow-up','','tomorrow'],
 ['D','选日期…','calendar-days','','due'],
 ['3','以后再说','pause','','pause'],
 ['4','优雅放弃','x-circle','is-danger','abandon'],
 ['Space','先跳过','skip-forward','','skip']
] as const;
type Action=typeof actions[number][4];

export class TaskTriageModal extends WorkbenchModal {
 private items:StaleTaskItem[]=[];
 private skipped=new Set<string>();
 private loading=true;
 private closed=false;
 private handled=0;
 private message='';
 private messageTone:'ok'|'error'='ok';
 private hasUndo=false;

 constructor(readonly plugin:HomePlugin,private readonly host:TaskTriageHost){super(plugin.app);}

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-triage-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.contentEl.classList.add('wb-modal','wb-triage');
  this.modalEl.addEventListener('keydown',this.keys,true);
  this.present('静置任务分拣',()=>this.contentView(),false);
  void this.load();
 }

 protected dispose(){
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
  const key=event.key===' '?'Space':event.key.toUpperCase();
  const match=actions.find(action=>action[0]===key);
  if(match){event.preventDefault();this.choose(match[4],current);}
 };

 private choose(action:Action,current:StaleTaskItem){
  if(action==='skip'){this.skipped.add(current.row.id);this.draw();}
  else void this.act(action,current);
 }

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
   this.loading=false;
   this.error='';
   if(redraw)this.draw();
  }catch(error){
   if(this.closed)return;
   this.error=errorText(error);this.update();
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

 private async act(kind:Exclude<Action,'skip'>,item:StaleTaskItem,explicitDue?:string){
  if(this.busy||this.closed)return;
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
  this.update();
  if(this.busy||this.error)return;
  const target=el.querySelector<HTMLElement>('.wb-triage-btn:not(:disabled), .wb-modal-actions button:not(:disabled)')??el;
  if(target===el)el.tabIndex=-1;
  if(!hadFocus||!doc.activeElement||doc.activeElement===doc.body||!this.modalEl.contains(doc.activeElement))target.focus({preventScroll:true});
 }

 private contentView(){
  if(this.error)return <p class="wb-warning">{this.error}</p>;
  if(this.loading)return <div class="wb-loading"><Icon name="loader"/><p class="wb-hint">正在扫描静置任务…</p></div>;
  const remaining=this.items.filter(item=>!this.skipped.has(item.row.id));
  const current=remaining[0];
  return <>
   <div class="wb-triage-head">
    <span class="wb-hint">{'已处理 '+this.handled+' 项 · 待分拣 '+remaining.length+' 项'}</span>
    {this.hasUndo&&<button type="button" class="wb-text-button" disabled={this.busy} onClick={()=>void this.runUndo()}>撤销上次</button>}
   </div>
   {this.message&&<p role="status" class={'wb-form-status'+(this.messageTone==='error'?' is-error':' is-ok')}>{this.message}</p>}
   {!current?<><div class="wb-empty wb-triage-empty">
    <Icon name="sparkles"/><p>{this.handled?'这批静置任务已整理完毕！':'目前没有长期静置的无日期任务。'}</p>
    {this.skipped.size>0&&<button type="button" class="wb-text-button" onClick={()=>{this.skipped.clear();this.draw();}}>{'重新查看跳过的 '+this.skipped.size+' 项'}</button>}
   </div><div class="wb-modal-actions"><button type="button" class="wb-primary" onClick={()=>this.close()}>关闭</button></div></>:<>
    <div class="wb-triage-card" key={current.row.id}>
     <div class="wb-triage-meta">
      <span class="wb-chip">{current.row.list}</span>
      <span class="wb-chip is-warn">{'静置 '+current.ageDays+' 天'}</span>
      <button type="button" class="wb-text-button" disabled={this.busy} onClick={()=>runAction(()=>openSource(this.plugin,current.row))}>查看原日记</button>
     </div>
     <h3 class="wb-triage-title">{this.plugin.workbench.display(current.row)}</h3>
     {current.row.note&&<p class="wb-triage-note">{current.row.note}</p>}
    </div>
    <div class="wb-triage-actions">
     {actions.map(([key,label,icon,cls,action])=><button key={action} type="button" class={'wb-triage-btn '+cls} disabled={this.busy} onClick={()=>this.choose(action,current)}>
      <Icon name={icon}/><span>{label}</span><kbd class="wb-triage-kbd">{key}</kbd>
     </button>)}
    </div>
   </>}
  </>;
 }
}

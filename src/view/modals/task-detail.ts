import { Menu, Modal } from 'obsidian';
import type HomePlugin from '../../main';
import type { RecordEntry } from '../../record-service';
import { SourceError } from '../../source';
import type { WorkbenchService } from '../../workbench/service';
import { subtreeProgress, subtreeSpentMinutes, unresolvedDescendants, type TaskState, type WorkbenchRecord } from '../../workbench/parse';
import { calendarDate, localCalendar } from '../../capture-service';
import { dueDisplay, formatSpentDuration, priorities, scheduledDisplay, SPENT_MAX_TOTAL } from '../../workbench/metadata';
import { formatRecurrenceLabel } from '../../workbench/recurrence';
import { parseQuickTask } from '../../workbench/scheduling';
import { descendants, sortSubtasks } from '../../workbench/tree';
import { button, copyText, errorText, icon, isNodeTarget, node, showMenuAt } from '../dom';
import type { ProgressKind } from '../../workbench/goal-checkins';
import { displayClock, type FocusState } from '../../workbench/focus-timer';
import { taskCaptureMenu, attachLinkSuggest, attachLinkTitlePaste, attachQuickTaskSuggest, attachTaskFormatKeys, canHostChildren, openSource, showMoveMenu, showTaskCopyMenu, showTaskDueMenu, showTaskPriorityMenu, showTaskRecurrenceMenu, showTaskScheduledMenu, structureReason } from '../task-parts';
import { formatTaskCopyText, type TaskCopyFormat } from '../../workbench/copy';
import { applyTaskTagEdits, taskTags, type TaskTagCount } from '../../workbench/tags';
import type { UndoDeletion } from '../session';
import { DeleteModal, ProposalModal } from './confirm';
import { NotePickerModal } from './pickers';
import { TaskTagModal } from './task-tags';

interface DetailHost {
 source?:WorkbenchService;
 readonly?:boolean;
 goalTitle?:string;
 openGoal?:(path:string,taskId:string)=>void;
 closed?:()=>void;
 mutated?:(message:string,undo?:UndoDeletion)=>void;
 openChild?:(row:WorkbenchRecord)=>void;
 batchAddSubtasks?:(row:WorkbenchRecord)=>void;
 logProgress?:(row:WorkbenchRecord,kind:ProgressKind)=>void;
 focusState?:()=>FocusState|null;
 requestFocus?:(row:WorkbenchRecord)=>void;
 runStage?:(row:WorkbenchRecord,stage:'pending'|'doing'|'done'|'paused'|'abandoned',write:(options?:{addSpentMinutes?:number})=>Promise<UndoDeletion>)=>Promise<UndoDeletion>;
 renderRelatedRecords?:(host:HTMLElement,row:WorkbenchRecord,open:(record:RecordEntry)=>void)=>void;
 revealRecord?:(row:RecordEntry)=>void;
 tagSuggestions?:()=>TaskTagCount[];
 copied?:(message:string,ok:boolean)=>void;
 undo?:()=>void;
}
const STAGE_LABELS:Record<'pending'|'doing'|'done'|'paused'|'abandoned',string>={pending:'待开始',doing:'进行中',done:'已完成',paused:'已暂停',abandoned:'已取消'};

export class DetailModal extends Modal {
 private host?:HTMLElement;
 private related?:HTMLElement;
 private built=false;
 private busy=false;
 private rebuilding=false;
 private finished=false;
 private syncState:'saved'|'saving'|'error'='saved';
 private opTail:Promise<unknown>=Promise.resolve();
 private flushQueued=false;
 private flushPromise?:Promise<boolean>;
 private error='';
 private conflict=false;
 private draftTitle:string;
 private draftReference:string;
 private draftNote:string;
 private draftChild='';
 private editingSpent=false;
 private draftSpent='';
 private subSuggest?:{justSelected():boolean;dismiss():void;dispose():void};
 private linkSuggests:{dispose():void}[]=[];
 constructor(readonly plugin:HomePlugin,public row:WorkbenchRecord,readonly lists:string[],readonly deleted:(undo:UndoDeletion)=>void,readonly options:DetailHost={}){
  super(plugin.app);
  this.draftTitle=row.title;this.draftReference=row.reference;this.draftNote=row.note;
 }
 private get source(){return this.options.source??this.plugin.workbench;}
 private get locked(){return !!this.options.readonly||!!this.row.problem||this.busy;}
 private get origin(){return this.source.goal?'原笔记':'原日记';}
 private get focusLabel(){return this.source.goal?'标记关注':'加入今日聚焦';}
 private get textDirty(){return this.draftTitle.trim()!==this.row.title||this.draftReference.trim()!==this.row.reference||this.draftNote.replace(/\r\n/g,'\n').trim()!==this.row.note;}
 private boundSubmitWin?:Window;
 mount(host:HTMLElement){this.host=host;this.contentEl.classList.remove('modal-content');host.append(this.contentEl);if(!this.built)this.onOpen();else{this.bindSubmitKeys();this.paintRelated();}
 }
 private bindSubmitKeys(){
  const win=this.contentEl.ownerDocument.defaultView??window;
  if(this.boundSubmitWin===win)return;
  this.boundSubmitWin?.removeEventListener('keydown',this.submitKeys,true);
  this.boundSubmitWin=win;
  win.addEventListener('keydown',this.submitKeys,true);
 }
 onOpen(){this.built=true;this.contentEl.addEventListener('keydown',this.keys);this.bindSubmitKeys();this.build();}
 onClose(){this.clearSuggests();this.contentEl.removeEventListener('keydown',this.keys);this.boundSubmitWin?.removeEventListener('keydown',this.submitKeys,true);this.boundSubmitWin=undefined;this.options.closed?.();}
 private clearSuggests(){
  this.subSuggest?.dispose();this.subSuggest=undefined;
  for(const suggest of this.linkSuggests.splice(0))suggest.dispose();
 }
 private submitKeys=(event:KeyboardEvent)=>{
  if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.isComposing)return;
  const target=event.target;
  if(!isNodeTarget(target)||!this.contentEl.contains(target))return;
  event.preventDefault();event.stopImmediatePropagation();void this.flushText();
 };
 close(){this.requestClose();}
 requestClose(after?:()=>void):boolean{
  if(this.busy||this.textDirty){
   void this.enqueue(async()=>{
    const ok=await this.saveDirtyText();
    if(ok&&!this.busy&&!this.textDirty&&!this.finished){this.finish();after?.();}
   });
   return false;
  }
  this.finish();after?.();return true;
 }
 dispose(){this.options.closed=undefined;this.finish();}
 async flushBeforeDispose():Promise<void>{
  await this.enqueue(async()=>{
   if(!this.finished&&this.textDirty&&!this.row.problem&&!this.options.readonly){
    await this.saveDirtyText();
   }
  }).catch(()=>undefined);
  this.dispose();
 }
 private finish(){if(this.finished)return;this.finished=true;this.editingSpent=false;this.draftSpent='';if(this.host){this.contentEl.remove();this.onClose();}else super.close();}
 private keys=(event:KeyboardEvent)=>{
  if(event.isComposing)return;
  const target=event.target;
  if(!this.busy&&this.options.undo&&(event.ctrlKey||event.metaKey)&&!event.shiftKey&&!event.altKey&&event.key.toLowerCase()==='z'&&isNodeTarget(target)&&target.instanceOf(HTMLElement)&&!target.closest('input,textarea,select,[contenteditable]')){
   event.preventDefault();event.stopPropagation();this.options.undo();return;
  }
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();this.requestClose();}
 };
 syncRow(next:WorkbenchRecord){
  if(this.busy)return;
  const keepTitle=this.draftTitle.trim()!==this.row.title;
  const keepRef=this.draftReference.trim()!==this.row.reference;
  const keepNote=this.draftNote.replace(/\r\n/g,'\n').trim()!==this.row.note;
  if(next.id!==this.row.id||next.path!==this.row.path){this.editingSpent=false;this.draftSpent='';}
  this.row=next;
  if(!keepTitle)this.draftTitle=next.title;
  if(!keepRef)this.draftReference=next.reference;
  if(!keepNote)this.draftNote=next.note;
  if(this.built&&!this.finished)this.build();
 }
 private paintSync(){
  const badge=this.contentEl.querySelector<HTMLElement>('.wb-insp-sync');if(!badge)return;
  badge.classList.toggle('is-saved',this.syncState==='saved');
  badge.classList.toggle('is-error',this.syncState==='error');
  badge.replaceChildren();
  icon(badge,this.syncState==='saving'?'loader':this.syncState==='error'?'alert-circle':'check');
  node('span',badge,'',this.syncState==='saving'?'正在同步…':this.syncState==='error'?'同步受阻':(this.source.goal?'已即时同步至目标笔记':'已即时同步至日记'));
 }
 private async refreshSelf(before:{title:string;reference:string;note:string}){
  const latest=(await this.source.snapshot()).byId.get(this.row.id);
  if(!latest)return;
  this.row=this.row.goalPath||this.options.goalTitle?{...latest,goalPath:this.row.goalPath,goalTitle:this.row.goalTitle??this.options.goalTitle}:latest;
  if(this.draftTitle===before.title)this.draftTitle=latest.title;
  if(this.draftReference===before.reference)this.draftReference=latest.reference;
  if(this.draftNote===before.note)this.draftNote=latest.note;
 }
 private enqueue<T>(fn:()=>Promise<T>):Promise<T>{
  const run=this.opTail.catch(()=>undefined).then(fn);
  this.opTail=run.catch(()=>undefined);
  return run;
 }
 private async performWrite(message:string,action:()=>Promise<UndoDeletion|void>,savingText=false):Promise<boolean>{
  if(this.finished||this.locked)return false;
  const before=savingText?{title:this.draftTitle,reference:this.draftReference,note:this.draftNote}:this.row;
  this.busy=true;this.syncState='saving';this.error='';this.conflict=false;this.paintSync();
  try{
   const undo=await action();
   await this.refreshSelf(before);
   this.syncState='saved';
   this.options.mutated?.(message,undo||undefined);
   return true;
  }catch(caught){
   this.syncState='error';
   this.error=caught instanceof SourceError&&caught.code==='stale'?'正本已变化，请重新读取后重试。':errorText(caught);
   this.conflict=caught instanceof SourceError&&(caught.code==='stale'||caught.code==='conflict');
   return false;
  }finally{
   this.busy=false;
   if(!this.finished)this.build();
  }
 }
 private async saveDirtyText():Promise<boolean>{
  if(this.finished||this.rebuilding)return false;
  if(!this.textDirty||this.row.problem||this.options.readonly)return true;
  const title=this.draftTitle.replace(/\s*[\r\n]+\s*/g,' ').trim();
  const reference=this.draftReference.trim();
  if(!title&&!reference){this.error='任务名称不能为空';this.syncState='error';if(!this.finished)this.build();return false;}
  const note=this.draftNote.replace(/\r\n/g,'\n').trim();
  const ok=await this.performWrite('已保存任务内容',()=>this.source.edit(this.row,{...this.source.details(this.row),title,reference,note}),true);
  return ok&&!this.textDirty;
 }
 private runInstant(message:string,action:()=>Promise<UndoDeletion|void>):Promise<boolean>{
  if(this.options.readonly||this.row.problem)return Promise.resolve(false);
  return this.enqueue(async()=>{
   if(this.finished||this.options.readonly||this.row.problem)return false;
   if(this.textDirty){
    const saved=await this.saveDirtyText();
    if(!saved)return false;
   }
   return this.performWrite(message,action,false);
  });
 }
 private flushText():Promise<boolean>{
  if(this.rebuilding||this.finished)return Promise.resolve(false);
  if(!this.busy&&!this.textDirty&&!this.flushQueued)return Promise.resolve(true);
  if(this.flushQueued&&this.flushPromise)return this.flushPromise;
  this.flushQueued=true;
  const run=this.enqueue(async()=>{
   this.flushQueued=false;
   this.flushPromise=undefined;
   return this.saveDirtyText();
  });
  this.flushPromise=run;
  return run;
 }
 private reload():Promise<void>{
  return this.enqueue(async()=>{
   if(this.finished||this.busy)return;
   this.busy=true;this.paintSync();
   try{
    const current=await this.source.reload(this.row);
    this.row=current;this.draftTitle=current.title;this.draftReference=current.reference;this.draftNote=current.note;
    this.error='';this.conflict=false;this.syncState='saved';
   }catch(caught){this.error=errorText(caught);this.syncState='error';}
   finally{this.busy=false;if(!this.finished)this.build();}
  });
 }
 private isOverlay(){
  if(!this.host)return true;
  const layout=this.host.closest<HTMLElement>('.wb-task-layout');
  return !!layout&&(layout.ownerDocument.defaultView??window).getComputedStyle(layout).getPropertyValue('--wb-detail-overlay').trim()==='1';
 }
 private runAfterFlush(after:()=>void,closeIfOverlay=true){
  if(closeIfOverlay&&this.isOverlay()){this.requestClose(after);return;}
  if(this.textDirty||this.busy){void this.flushText().then(ok=>{if(ok&&!this.finished)after();});return;}
  after();
 }
 private setStage(target:WorkbenchRecord,stage:'pending'|'doing'|'done'|'paused'|'abandoned'):Promise<UndoDeletion>{
  const write=(options?:{addSpentMinutes?:number})=>this.source.setStage(target,stage,options);
  return this.options.runStage?this.options.runStage(target,stage,write):write();
 }
 private completeRowWithGate(target:WorkbenchRecord,label:string){
  const next:TaskState=target.state==='done'?'pending':'done';
  const latest=()=>target.id===this.row.id?this.row:(this.row.children.find(child=>child.id===target.id)??target);
  if(next==='done'){
   const openSubs=unresolvedDescendants(target);
   if(openSubs.length){
    new ProposalModal(this.plugin,{
     title:'还有未完成子任务',
     body:'「'+(this.source.display(target)||label)+'」下还有 '+openSubs.length+' 项未完成子任务，确认仍然直接完成吗？',
     hint:'仅标记当前'+label+'为已完成，下属子任务状态保持不变。',
     confirm:'仍然完成',
     onConfirm:async()=>{
      await this.runInstant('已完成'+label,()=>this.setStage(latest(),'done'));
     }
    }).open();
    return;
   }
  }
  void this.runInstant(next==='done'?'已完成'+label:'已重新打开'+label,()=>this.setStage(latest(),next));
 }
 private stageMenu(anchor:HTMLElement){
  const menu=new Menu();
  for(const [value,label] of Object.entries(STAGE_LABELS) as ['pending'|'doing'|'done'|'paused'|'abandoned',string][]){
   menu.addItem(item=>item.setTitle(label).setChecked(this.row.state===value).onClick(()=>{
    if(this.row.state===value)return;
    if(value==='done'){this.completeRowWithGate(this.row,'任务');return;}
    void this.runInstant('状态已切换为「'+label+'」',()=>this.setStage(this.row,value));
   }));
  }
  showMenuAt(anchor,menu);
 }
 private priorityMenu(anchor:HTMLElement){
  showTaskPriorityMenu(anchor,this.row.priority,value=>{
   if(this.row.priority===value)return;
   void this.runInstant(value==='normal'?'已清除优先级':'优先级已设为「'+priorities[value].label+'」',()=>this.source.edit(this.row,{...this.source.details(this.row),priority:value}));
  });
 }
 private scheduledMenu(anchor:HTMLElement){
  showTaskScheduledMenu(anchor,this.app,this.row.scheduled,this.source.capture.environment.now(),'task',(scheduled,label)=>{
   void this.runInstant(scheduled?'计划日期已设为 '+label:'已清除计划日期',()=>this.source.edit(this.row,{...this.source.details(this.row),scheduled}));
  });
 }
 private dueMenu(anchor:HTMLElement){
  showTaskDueMenu(anchor,this.app,this.row.due,this.source.capture.environment.now(),'task',(due,label)=>{
   void this.runInstant(due?'截止日期已设为 '+label:'已清除截止日期',()=>this.source.edit(this.row,{...this.source.details(this.row),due}));
  });
 }
 private copyCurrent(format:TaskCopyFormat){
  const text=formatTaskCopyText([this.row],format,{
   display:row=>this.source.display(row),
   sanitizeInline:(raw,path)=>this.plugin.data.sanitize(raw,path).text,
  });
  void copyText(text).then(ok=>{
   const message=ok?(format==='plain'?'已复制任务文本':'已复制为 Markdown'):'复制失败';
   this.options.copied?.(message,ok);
  });
 }
 private openTagModal(){
  if(this.locked)return;
  const currentTags=taskTags(this.row);
  new TaskTagModal(this.app,{
   title:'设置标签',
   subtitle:this.source.display(this.row)||'未命名任务',
   mode:'single',
   initialTags:currentTags,
   suggestions:this.options.tagSuggestions?.()??[],
   onSave:async diff=>{
    const base=this.source.details(this.row);
    const next=applyTaskTagEdits(base,diff);
    if(!next.changed)return;
    await this.runInstant('已更新任务标签',()=>this.source.edit(this.row,{...base,title:next.title,note:next.note}));
   },
  }).open();
 }
 private paintRelated(){
  if(!this.related)return;
  const expanded=this.related.querySelector('details')?.open;
  this.related.replaceChildren();
  this.options.renderRelatedRecords?.(this.related,this.row,record=>this.runAfterFlush(()=>this.options.revealRecord?.(record)));
  this.related.hidden=!this.related.childElementCount;
  const details=this.related.querySelector('details');
  if(expanded&&details)details.open=true;
 }
 private paintFocusButton(btn?:HTMLElement|null){
  const target=btn??this.contentEl.querySelector<HTMLButtonElement>('[data-wb-focus="detail-focus-timer"]');
  if(!target)return;
  const active=this.options.focusState?.();
  const isThis=!!active&&active.phase!=='settling'&&active.taskPath===this.row.path&&active.taskId===this.row.id;
  const paused=isThis&&active.phase==='paused';
  target.classList.toggle('is-active',isThis);
  target.classList.toggle('is-paused',paused);
  target.setAttribute('aria-pressed',String(isThis));
  const label=isThis
   ?(paused?this.plugin.t('focusDetailPaused'):this.plugin.t('focusDetailActive').replace('{time}',displayClock(active,Date.now())))
   :this.plugin.t('focusTaskStart');
  target.replaceChildren();
  icon(target,'timer');
  node('span',target,'',label);
 }
 syncFocus(){
  if(!this.built||this.finished)return;
  this.paintFocusButton();
 }
 private build(){
  this.clearSuggests();
  const el=this.contentEl;
  const prevScroll=el.querySelector<HTMLElement>('.wb-detail-body')?.scrollTop??0;
  const focused=el.ownerDocument.activeElement;
  const active=focused?.instanceOf(HTMLElement)&&el.contains(focused)?focused.dataset.wbFocus:undefined;
  const selection=active&&(focused?.instanceOf(HTMLInputElement)||focused?.instanceOf(HTMLTextAreaElement))
   ? [focused.selectionStart,focused.selectionEnd,focused.selectionDirection] as const
   : undefined;
  this.rebuilding=true;
  el.replaceChildren();
  this.rebuilding=false;
  if(!this.host)this.modalEl.classList.add('wb-modal-host');
  el.classList.add('wb-modal');el.classList.toggle('wb-detail-editor',!!this.host);
  this.titleEl.textContent='任务详情';this.titleEl.classList.add('wb-modal-title');
  if(this.host){
   const head=node('header',el,'wb-detail-head');
   const syncEl=node('span',head,'wb-insp-sync');
   syncEl.setAttribute('role','status');syncEl.setAttribute('aria-live','polite');
   this.paintSync();
   const close=button(head,'',()=>this.requestClose(),'wb-icon-button');icon(close,'x');close.setAttribute('aria-label','关闭任务详情');close.dataset.wbFocus='detail-close';
  }
  const body=node('div',el,'wb-detail-body');
  const titleRow=node('div',body,'wb-insp-title-row');
  const check=button(titleRow,'',()=>this.completeRowWithGate(this.row,'任务'),'wb-checkbox-btn'+(this.row.state==='done'?' is-done':this.row.state==='doing'?' is-doing':this.row.state==='paused'?' is-paused':this.row.state==='abandoned'?' is-abandoned':''));
  check.disabled=this.locked;
  check.setAttribute('role','checkbox');
  check.setAttribute('aria-checked',String(this.row.state==='done'));
  check.setAttribute('aria-label',this.row.state==='done'?'重新打开任务':'完成任务');
  if(this.row.state==='done')icon(check,'check');else if(this.row.state==='paused')icon(check,'pause');else if(this.row.state==='abandoned')icon(check,'x');
  const name=node('textarea',titleRow,'wb-insp-title wb-detail-title');name.rows=1;name.setAttribute('aria-label','名称');name.value=this.draftTitle;name.dataset.wbFocus='detail-name';name.disabled=this.locked;
  this.linkSuggests.push(attachLinkSuggest(this.plugin,name));
  const grow=()=>{name.classList.add('wb-auto-grow','wb-auto-measure');const h=Math.min((name.scrollHeight||0)+2,160);name.classList.remove('wb-auto-measure');name.classList.toggle('is-overflow',(name.scrollHeight||0)+2>160);name.setCssProps({'--wb-auto-h':h+'px'});};
  name.addEventListener('input',()=>{this.draftTitle=name.value;grow();});
  name.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.ctrlKey&&!event.metaKey&&!event.isComposing){event.preventDefault();name.blur();}});
  name.addEventListener('paste',event=>{const text=event.clipboardData?.getData('text/plain');if(!text||!/\r?\n/.test(text))return;event.preventDefault();name.setRangeText(text.replace(/\s*[\r\n]+\s*/g,' '),name.selectionStart??name.value.length,name.selectionEnd??name.selectionStart??name.value.length,'end');name.dispatchEvent(new Event('input',{bubbles:true}));});
  name.addEventListener('blur',()=>{void this.flushText();});
  grow();

  const canFocus=!this.options.readonly&&!this.row.problem&&(this.row.state==='pending'||this.row.state==='doing')&&!!this.options.requestFocus;
  const quickRow=node('div',body,'wb-detail-quick-actions');
  if(this.options.logProgress&&!this.options.readonly){
   const progress=button(quickRow,'',()=>showMenuAt(progress,taskCaptureMenu(this.plugin,kind=>this.runAfterFlush(()=>this.options.logProgress?.(this.row,kind)))),'wb-insp-chip wb-log-progress');
   icon(progress,'notebook-pen');node('span',progress,'',this.plugin.t('taskCapture'));icon(progress,'chevron-down');
   progress.setAttribute('aria-haspopup','menu');
   progress.dataset.wbFocus='detail-progress';progress.disabled=this.locked;
  }
  if(canFocus){
   const focusBtn=button(quickRow,'',()=>this.runAfterFlush(()=>this.options.requestFocus?.(this.row),false),'wb-insp-chip wb-detail-focus-btn');
   focusBtn.dataset.wbFocus='detail-focus-timer';
   focusBtn.disabled=this.locked;
   this.paintFocusButton(focusBtn);
  }
  const copyBtn=button(quickRow,'',()=>this.runAfterFlush(()=>showTaskCopyMenu(copyBtn,format=>this.copyCurrent(format)),false),'wb-insp-chip wb-detail-copy-btn');
  icon(copyBtn,'copy');node('span',copyBtn,'','复制');icon(copyBtn,'chevron-down');
  copyBtn.setAttribute('aria-haspopup','menu');
  copyBtn.setAttribute('aria-label','复制任务');
  copyBtn.dataset.wbFocus='detail-copy';

  const props=node('div',body,'wb-insp-props');
  const addProp=(id:string,label:string)=>{
   const labelEl=node('span',props,'wb-insp-prop-label',label);labelEl.id='wb-insp-lbl-'+id;
   return {slot:node('div',props,'wb-insp-prop-val'),labelId:labelEl.id};
  };

  const stageProp=addProp('stage','阶段');
  const stageLabel=this.row.state in STAGE_LABELS?STAGE_LABELS[this.row.state as keyof typeof STAGE_LABELS]:'其他';
  const stageChip=button(stageProp.slot,'',()=>this.stageMenu(stageChip),'wb-insp-chip'+(this.row.state==='doing'?' is-active':''));
  icon(stageChip,this.row.state==='done'?'check':this.row.state==='doing'?'play':this.row.state==='paused'?'pause':this.row.state==='abandoned'?'ban':'circle');
  node('span',stageChip,'',stageLabel);stageChip.disabled=this.locked;stageChip.dataset.wbFocus='detail-stage';
  stageChip.setAttribute('aria-haspopup','menu');stageChip.setAttribute('aria-label','阶段：'+stageLabel);

  if(!this.source.goal){
  const listProp=addProp('list','清单');
  const listChip=button(listProp.slot,'',()=>showMoveMenu(listChip,this.lists.filter(item=>item!==this.row.list),target=>void this.runInstant('已移动到「'+target+'」',()=>this.source.move(this.row,target))),'wb-insp-chip');
  icon(listChip,'folder');node('span',listChip,'',this.row.list);const listReason=structureReason(this.row);listChip.disabled=!!this.row.problem||!!listReason||this.busy;listChip.dataset.wbFocus='detail-list';
  listChip.setAttribute('aria-haspopup','menu');listChip.setAttribute('aria-label',listReason?this.row.list+'，'+listReason:'清单：'+this.row.list);
  }else if((this.row.goalTitle??this.options.goalTitle)&&this.options.openGoal){
   const goalTitle=this.row.goalTitle??this.options.goalTitle!;
   const goalProp=addProp('goal',this.plugin.t('detailGoalLabel'));
   const goalChip=button(goalProp.slot,'',()=>this.requestClose(()=>this.options.openGoal!(this.row.path,this.row.id)),'wb-insp-chip wb-meta-goal');
   icon(goalChip,'target');node('span',goalChip,'',goalTitle);
   goalChip.dataset.wbFocus='detail-goal';
   goalChip.setAttribute('aria-label',this.plugin.t('openGoalDetail').replace('{title}',goalTitle));
  }

  const focusProp=addProp('focus',this.source.goal?'关注':'聚焦');
  const focusChip=button(focusProp.slot,'',()=>void this.runInstant(this.row.focused?'已取消关注':this.source.goal?'已关注':'已加入今日聚焦',()=>this.source.setFocused(this.row,!this.row.focused)),'wb-insp-chip'+(this.row.focused?' is-starred':''));
  icon(focusChip,'star');node('span',focusChip,'',this.row.focused?(this.source.goal?'已关注':'已加入今日聚焦'):this.focusLabel);focusChip.disabled=this.locked;focusChip.dataset.wbFocus='detail-focus';
  focusChip.setAttribute('aria-pressed',String(!!this.row.focused));
  focusChip.setAttribute('aria-label',this.source.goal?(this.row.focused?'已关注':'未关注'):'聚焦：'+(this.row.focused?'已加入今日聚焦':'未加入今日聚焦'));

  const pinProp=addProp('pin','置顶');
  const pinChip=button(pinProp.slot,'',()=>void this.runInstant(this.row.pinned?'已取消置顶':'已置顶任务',()=>this.source.setPinned(this.row,!this.row.pinned)),'wb-insp-chip'+(this.row.pinned?' is-active':''));
  icon(pinChip,this.row.pinned?'pin-off':'pin');node('span',pinChip,'',this.row.pinned?'已置顶':'置顶任务');pinChip.disabled=this.locked;pinChip.dataset.wbFocus='detail-pin';
  pinChip.setAttribute('aria-pressed',String(!!this.row.pinned));
  pinChip.setAttribute('aria-label','置顶：'+(this.row.pinned?'已置顶':'未置顶'));

  const today=calendarDate(localCalendar(this.source.capture.environment.now()));
  const schedProp=addProp('scheduled','计划日期');
  const schedInfo=this.row.scheduled?scheduledDisplay(this.row.scheduled,today,this.row.state==='done'):undefined;
  const schedText=schedInfo?schedInfo.text:'设置计划';
  const schedChip=button(schedProp.slot,'',()=>this.scheduledMenu(schedChip),'wb-insp-chip'+(schedInfo?' is-active':''));
  icon(schedChip,'calendar-clock');node('span',schedChip,'',schedText);schedChip.disabled=this.locked;schedChip.dataset.wbFocus='detail-scheduled';
  schedChip.setAttribute('aria-haspopup','menu');schedChip.setAttribute('aria-label','计划日期：'+schedText);

  const dueProp=addProp('due','截止日期');
  const dueInfo=this.row.due?dueDisplay(this.row.due,today,this.row.state==='done'):undefined;
  const dueText=dueInfo?dueInfo.text:'设置日期';
  const dueChip=button(dueProp.slot,'',()=>this.dueMenu(dueChip),'wb-insp-chip'+(dueInfo?dueInfo.level==='overdue'?' is-high':dueInfo.level==='today'?' is-starred':' is-active':''));
  icon(dueChip,'calendar');node('span',dueChip,'',dueText);dueChip.disabled=this.locked;dueChip.dataset.wbFocus='detail-due';
  dueChip.setAttribute('aria-haspopup','menu');dueChip.setAttribute('aria-label','截止日期：'+dueText);

  const recurrenceProp=addProp('recurrence','重复');
  const rule=this.row.recurrenceRule;
  const recurrenceText=rule?formatRecurrenceLabel(rule)+(rule.whenDone?' · 按完成日期':''):'设置重复';
  const recurrenceChip=button(recurrenceProp.slot,'',()=>{
   showTaskRecurrenceMenu(recurrenceChip,this.app,this.row.recurrence??'',(recurrence,message)=>{
    void this.runInstant(message,()=>this.source.edit(this.row,{...this.source.details(this.row),recurrence}));
   });
  },'wb-insp-chip'+(rule?' is-active':''));
  icon(recurrenceChip,'repeat');node('span',recurrenceChip,'',recurrenceText);
  recurrenceChip.disabled=this.locked;recurrenceChip.dataset.wbFocus='detail-recurrence';
  recurrenceChip.setAttribute('aria-haspopup','menu');recurrenceChip.setAttribute('aria-label',rule?'设置重复：'+recurrenceText:recurrenceText);

  if(rule||this.row.recurrenceSeriesId){
   const countProp=addProp('recurrence-count','累计完成');
   const count=this.row.recurrenceCompletions;
   const text=count!==undefined?count+' 次':this.row.recurrenceSeriesId?'暂不可用':'尚未开始统计';
   node('span',countProp.slot,'wb-hint',text).dataset.wbFocus='detail-recurrence-count';
  }

  const prioProp=addProp('priority','优先级');
  const prioHigh=this.row.priority==='highest'||this.row.priority==='high';
  const prioText=this.row.priority==='normal'?'未设置':priorities[this.row.priority].label+'优先级';
  const prioChip=button(prioProp.slot,'',()=>this.priorityMenu(prioChip),'wb-insp-chip'+(prioHigh?' is-high':this.row.priority==='medium'?' is-starred':this.row.priority!=='normal'?' is-active':''));
  icon(prioChip,'flag');node('span',prioChip,'',prioText);prioChip.disabled=this.locked;prioChip.dataset.wbFocus='detail-priority';
  prioChip.setAttribute('aria-haspopup','menu');prioChip.setAttribute('aria-label','优先级：'+prioText);

  const tagsProp=addProp('tags','标签');
  const tagsWrap=node('div',tagsProp.slot,'wb-insp-tags');
  const rowTags=taskTags(this.row);
  for(const tag of rowTags){
   const pill=button(tagsWrap,'',()=>{
    if(this.locked)return;
    const base=this.source.details(this.row);
    const next=applyTaskTagEdits(base,{remove:[tag]});
    if(!next.changed)return;
    void this.runInstant('已移除标签 '+tag,()=>this.source.edit(this.row,{...base,title:next.title,note:next.note}));
   },'wb-insp-tag-chip');
   node('span',pill,'',tag);
   if(!this.locked){const x=node('span',pill,'wb-insp-tag-x');icon(x,'x');}
   pill.disabled=this.locked;
   pill.setAttribute('aria-label',this.locked?tag:'移除标签 '+tag);
  }
  const tagAddBtn=button(tagsWrap,'',()=>this.runAfterFlush(()=>this.openTagModal(),false),'wb-insp-chip wb-insp-tag-add');
  icon(tagAddBtn,rowTags.length?'plus':'tag');
  node('span',tagAddBtn,'',rowTags.length?'标签':'添加标签');
  tagAddBtn.disabled=this.locked;
  tagAddBtn.dataset.wbFocus='detail-tags';
  tagAddBtn.setAttribute('aria-label',rowTags.length?'管理标签':'添加标签');

  const locale=this.plugin.resolvedLocale();
  const spentProp=addProp('spent',this.plugin.t('detailSpentLabel'));
  if(this.editingSpent&&!this.locked){
   const form=node('form',spentProp.slot,'wb-detail-spent-form');
   const input=node('input',form,'wb-detail-spent-input');
   input.type='number';input.min='0';input.max=String(SPENT_MAX_TOTAL);input.step='1';
   input.value=this.draftSpent;
   input.placeholder='0';
   input.setAttribute('aria-label',this.plugin.t('detailSpentLabel'));
   input.dataset.wbFocus='detail-spent-input';
   input.addEventListener('input',()=>{this.draftSpent=input.value;});
   const apply=()=>{
    const rawVal=input.value.trim();
    const parsed=rawVal===''?0:Math.max(0,Math.min(SPENT_MAX_TOTAL,Math.round(Number(rawVal))));
    if(!Number.isFinite(parsed)){this.editingSpent=false;this.build();return;}
    this.editingSpent=false;
    void this.runInstant(parsed>0?'已更新专注时长':'已清零专注时长',()=>this.source.setSpent(this.row,parsed));
   };
   const save=button(form,this.plugin.t('goalSave'),apply,'wb-review-pill is-accent');
   save.type='submit';
   save.dataset.wbFocus='detail-spent-save';
   const cancel=button(form,this.plugin.t('goalCancel'),()=>{this.editingSpent=false;this.draftSpent='';this.build();},'wb-text-button');
   cancel.dataset.wbFocus='detail-spent-cancel';
   form.addEventListener('submit',event=>{event.preventDefault();apply();});
   input.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.isComposing){event.preventDefault();event.stopPropagation();this.editingSpent=false;this.draftSpent='';this.build();}});
  }else{
   const spentText=this.row.spentMinutes>0?formatSpentDuration(this.row.spentMinutes,locale):this.plugin.t('detailSpentNone');
   const spentChip=button(spentProp.slot,'',()=>{
    const menu=new Menu();
    menu.addItem(item=>item.setTitle(this.plugin.t('detailSpentAdd15')).setIcon('plus').onClick(()=>void this.runInstant('已补记 15 分钟',()=>this.source.addSpent(this.row,15))));
    menu.addItem(item=>item.setTitle(this.plugin.t('detailSpentAdd30')).setIcon('plus').onClick(()=>void this.runInstant('已补记 30 分钟',()=>this.source.addSpent(this.row,30))));
    menu.addItem(item=>item.setTitle(this.plugin.t('detailSpentAdd60')).setIcon('plus').onClick(()=>void this.runInstant('已补记 1 小时',()=>this.source.addSpent(this.row,60))));
    menu.addSeparator();
    menu.addItem(item=>item.setTitle(this.plugin.t('detailSpentEdit')).setIcon('pencil').onClick(()=>{
     this.editingSpent=true;
     this.draftSpent=this.row.spentMinutes>0?String(this.row.spentMinutes):'';
     this.build();
     this.contentEl.querySelector<HTMLInputElement>('[data-wb-focus="detail-spent-input"]')?.focus();
    }));
    if(this.row.spentMinutes>0){
     menu.addItem(item=>item.setTitle(this.plugin.t('detailSpentClear')).setIcon('rotate-ccw').onClick(()=>void this.runInstant('已清零专注时长',()=>this.source.setSpent(this.row,0))));
    }
    showMenuAt(spentChip,menu);
   },'wb-insp-chip'+(this.row.spentMinutes>0?' is-active':''));
   icon(spentChip,'clock');node('span',spentChip,'',spentText);
   spentChip.disabled=this.locked;spentChip.dataset.wbFocus='detail-spent';
   spentChip.setAttribute('aria-haspopup','menu');
   spentChip.setAttribute('aria-label',this.plugin.t('detailSpentLabel')+'：'+spentText);
   if(this.row.spent){
    const tipLines:string[]=[];
    for(const day of Object.keys(this.row.spent.byDate).sort().reverse().slice(0,5))tipLines.push(`${day} · ${formatSpentDuration(this.row.spent.byDate[day],locale)}`);
    if(this.row.spent.base>0)tipLines.push((locale==='zh'?'更早 · ':'Earlier · ')+formatSpentDuration(this.row.spent.base,locale));
    if(tipLines.length)spentChip.setAttribute('title',tipLines.join('\n'));
   }
   const treeSpent=subtreeSpentMinutes(this.row);
   if(treeSpent>this.row.spentMinutes){
    node('span',spentProp.slot,'wb-hint',this.plugin.t('detailSpentSubtree').replace('{duration}',formatSpentDuration(treeSpent,locale)));
   }
  }

  const linkWrap=node('div',body,'wb-insp-section');
  node('div',linkWrap,'wb-insp-section-title','链接或笔记');
  const linkRow=node('div',linkWrap,'wb-field-row');
  const link=node('input',linkRow,'wb-insp-link');link.type='text';link.value=this.draftReference;link.placeholder='https://… 或 [[笔记]]';link.setAttribute('aria-label','链接或笔记');link.dataset.wbFocus='detail-link';link.disabled=this.locked;
  this.linkSuggests.push(attachLinkSuggest(this.plugin,link));attachTaskFormatKeys(this.app,link);attachTaskFormatKeys(this.app,name,link);
  link.addEventListener('input',()=>{this.draftReference=link.value;});
  link.addEventListener('blur',()=>{void this.flushText();});
  const pick=button(linkRow,'',()=>{void new NotePickerModal(this.plugin,path=>{void this.plugin.data.shortestLinkPath(path).then(target=>{this.draftReference='[['+target+']]';link.value=this.draftReference;void this.flushText();});}).load();},'wb-icon-button wb-pick');
  icon(pick,'file-search');pick.setAttribute('aria-label','选择笔记');pick.disabled=this.locked;

  const noteWrap=node('div',body,'wb-insp-section');
  node('div',noteWrap,'wb-insp-section-title','备注');
  const note=node('textarea',noteWrap,'wb-insp-note');note.value=this.draftNote;note.placeholder='补充背景、链接或上下文（失焦自动同步）…';note.setAttribute('aria-label','备注');note.dataset.wbFocus='detail-note';note.disabled=this.locked;
  attachLinkTitlePaste(note);attachTaskFormatKeys(this.app,note);
  note.addEventListener('input',()=>{this.draftNote=note.value;});
  note.addEventListener('blur',()=>{void this.flushText();});

  this.related=node('div',body,'wb-related-host');
  this.paintRelated();

  if(this.row.problem)node('p',body,'wb-warning',this.row.problem);
  if(this.error){
   const err=node('p',body,'wb-form-status',this.error);err.setAttribute('role','status');
   if(this.conflict)button(body,'重新读取',()=>void this.reload(),'wb-text-button');
  }

  if(this.row.depth<3){
   const childTerm=this.row.depth===2?'孙任务':'子任务';
   const subWrap=node('section',body,'wb-insp-section wb-subtask-section');
   const subHead=node('div',subWrap,'wb-insp-section-title');
   node('span',subHead,'wb-subtask-heading',childTerm);
   const activeChildren=this.row.children.filter(child=>child.state!=='abandoned');
   const doneCount=activeChildren.filter(child=>child.state==='done').length;
   const cancelledCount=this.row.children.length-activeChildren.length;
   const subProgress=subtreeProgress(this.row);
   const countLabel=cancelledCount?doneCount+' / '+activeChildren.length+' · 已取消 '+cancelledCount:subProgress.total&&subProgress.total!==activeChildren.length?subProgress.done+' / '+subProgress.total:doneCount+' / '+this.row.children.length;
   node('span',subHead,'wb-subtask-count',countLabel);
   if(!this.options.readonly&&canHostChildren(this.row)&&this.options.batchAddSubtasks){
    const batchSubBtn=button(subHead,'批量添加',()=>this.runAfterFlush(()=>this.options.batchAddSubtasks?.(this.row),false),'wb-text-button wb-subtask-batch-btn');
    batchSubBtn.dataset.wbFocus='detail-batch-add-sub';
    batchSubBtn.disabled=this.busy;
    batchSubBtn.setAttribute('aria-label','批量添加'+childTerm);
   }
   const listNode=node('div',subWrap,'wb-subtask-list');
   for(const child of sortSubtasks(this.row.children)){
    const index=this.row.children.findIndex(item=>item.id===child.id);
    const childName=this.source.display(child)||'未命名'+childTerm;
    const line=node('div',listNode,'wb-insp-sub-row'+(child.state==='done'?' is-done':child.state==='abandoned'?' is-abandoned':child.state==='paused'?' is-paused':''));line.dataset.wbId=child.id;
    const box=button(line,'',()=>this.completeRowWithGate(child,childTerm),'wb-checkbox-btn is-sm'+(child.state==='done'?' is-done':child.state==='doing'?' is-doing':child.state==='paused'?' is-paused':child.state==='abandoned'?' is-abandoned':''));
    box.disabled=!!child.problem||this.locked;
    box.setAttribute('role','checkbox');
    box.setAttribute('aria-checked',String(child.state==='done'));
    box.setAttribute('aria-label',(child.state==='done'?'重新打开':'完成')+childTerm+'：'+childName);
    if(child.state==='done')icon(box,'check');else if(child.state==='paused')icon(box,'pause');else if(child.state==='abandoned')icon(box,'x');
    const title=button(line,childName,()=>{
     if(this.options.openChild)this.requestClose(()=>this.options.openChild!(child));
    },'wb-insp-sub-title');title.disabled=!!child.problem;
    const reason=structureReason(this.row)||structureReason(child);
    if(!this.options.readonly&&!reason&&!child.problem){
     const acts=node('span',line,'wb-insp-sub-acts');
     if(index>0){const up=button(acts,'',()=>void this.runInstant('已上移'+childTerm,()=>this.source.reorderSibling(child,-1)),'wb-icon-button');icon(up,'arrow-up');up.setAttribute('aria-label','上移'+childTerm+'：'+childName);}
     if(index<this.row.children.length-1){const down=button(acts,'',()=>void this.runInstant('已下移'+childTerm,()=>this.source.reorderSibling(child,1)),'wb-icon-button');icon(down,'arrow-down');down.setAttribute('aria-label','下移'+childTerm+'：'+childName);}
     const del=button(acts,'',()=>new DeleteModal(this.plugin,{
      title:'删除'+childTerm,target:childName,
      hint:child.children.length?['下属任务与备注也会从'+this.origin+'移除。']:[],
      remove:()=>this.source.remove(child),
      deleted:undo=>{
       this.options.mutated?.('已删除'+childTerm,undo);
       void this.refreshSelf(this.row).then(()=>{if(!this.finished)this.build();});
      },
     }).open(),'wb-icon-button');icon(del,'x');del.setAttribute('aria-label','删除'+childTerm+'：'+childName);
    }
   }
   if(!this.options.readonly&&canHostChildren(this.row)){
    const addInput=node('input',subWrap,'wb-insp-sub-add');addInput.type='text';addInput.placeholder='添加'+childTerm+'…（!高 @明天 @进行中 *）';addInput.setAttribute('aria-label','添加'+childTerm);addInput.dataset.wbFocus='detail-add-sub';addInput.disabled=this.busy;
    addInput.value=this.draftChild;
    const suggest=attachQuickTaskSuggest(this.plugin,addInput,{
     now:()=>this.source.capture.environment.now(),
     today:()=>calendarDate(localCalendar(this.source.capture.environment.now())),
     tags:()=>this.options.tagSuggestions?.()??[],
    });
    this.subSuggest=suggest;
    attachTaskFormatKeys(this.plugin.app,addInput);
    attachLinkTitlePaste(addInput);
    addInput.addEventListener('input',()=>{this.draftChild=addInput.value;});
    addInput.addEventListener('keydown',event=>{
     if(event.key!=='Enter'||event.isComposing)return;
     if(suggest.justSelected())return;
     const raw=addInput.value.trim();if(!raw)return;
     const now=this.source.capture.environment.now();
     const parsed=parseQuickTask(raw,now,calendarDate(localCalendar(now)),[]);
     if(!parsed.title)return;
     suggest.dismiss();
     event.preventDefault();this.draftChild=addInput.value;
     void this.runInstant('已添加'+childTerm,async()=>{
      const change=await this.source.addSubtask(this.row,{
       title:parsed.title,priority:parsed.priority,due:parsed.due,scheduled:parsed.scheduled,focused:parsed.focused,pinned:parsed.pinned,state:parsed.state,recurrence:parsed.recurrence,
      });
      if(this.draftChild.trim()===raw)this.draftChild='';
      return change;
     });
    });
   }
  }

  const foot=node('footer',el,'wb-insp-foot');
  const source=button(foot,'',()=>this.requestClose(()=>void openSource(this.plugin,this.row)),'wb-text-button wb-modal-source');
  icon(source,'book-open');node('span',source,'',this.row.path);source.setAttribute('aria-label','打开'+this.origin+' '+this.row.path);
  const remove=button(foot,'',()=>new DeleteModal(this.plugin,{title:'删除任务',target:this.source.display(this.row),hint:[descendants(this.row).length?'任务与它下面的 '+descendants(this.row).length+' 条子任务将一起从'+this.origin+'移除。':'该任务及其备注将从'+this.origin+'移除。','可在当前工作台撤销最近一次操作。'],remove:()=>this.source.remove(this.row),deleted:undo=>{this.deleted(undo);this.finish();}}).open(),'wb-text-button wb-danger');
  icon(remove,'trash-2');node('span',remove,'','删除');remove.disabled=this.locked||!!this.row.blockedBy;

  if(prevScroll)body.scrollTop=prevScroll;
  if(active){
   const control=Array.from(el.querySelectorAll<HTMLElement>('[data-wb-focus]')).find(control=>control.dataset.wbFocus===active);
   control?.focus({preventScroll:true});
   if(selection&&selection[0]!==null&&selection[1]!==null&&(control?.instanceOf(HTMLInputElement)||control?.instanceOf(HTMLTextAreaElement))){
    control.setSelectionRange(selection[0],selection[1],selection[2]??undefined);
   }
  }
 }
}

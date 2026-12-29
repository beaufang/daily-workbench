import { createRef, render } from 'preact';
import { Chip, FocusButton, Property, SyncBadge, TaskCheck } from '../detail-parts';
import { Icon } from '../modal';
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
import { copyText, errorText, isNodeTarget, runAction, showMenuAt } from '../dom';
import type { ProgressKind } from '../../workbench/goal-checkins';
import type { FocusState } from '../../workbench/focus-timer';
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
 private get related(){return this.relatedHost.current;}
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
 onClose(){
  this.finished=true;this.releaseInputs?.();this.releaseInputs=undefined;
  if(this.headHost.current)render(null,this.headHost.current);
  if(this.quickHost.current)render(null,this.quickHost.current);
  if(this.related)render(null,this.related);
  render(null,this.contentEl);
  this.contentEl.removeEventListener('keydown',this.keys);this.boundSubmitWin?.removeEventListener('keydown',this.submitKeys,true);this.boundSubmitWin=undefined;this.options.closed?.();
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
  if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();event.stopPropagation();this.requestClose();}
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
  this.options.renderRelatedRecords?.(this.related,this.row,record=>this.runAfterFlush(()=>this.options.revealRecord?.(record)));
  this.related.hidden=!this.related.childElementCount;
  const details=this.related.querySelector('details');
  if(expanded&&details)details.open=true;
 }
 private properties(){
  const row=this.row;
  const today=calendarDate(localCalendar(this.source.capture.environment.now()));
  const stage=row.state in STAGE_LABELS?STAGE_LABELS[row.state as keyof typeof STAGE_LABELS]:'其他';
  const icon=row.state==='done'?'check':row.state==='doing'?'play':row.state==='paused'?'pause':row.state==='abandoned'?'ban':'circle';
  const reason=structureReason(row);
  const goalTitle=row.goalTitle??this.options.goalTitle;
  const focused=this.source.goal?'已关注':'已加入今日聚焦';
  const sched=row.scheduled?scheduledDisplay(row.scheduled,today,row.state==='done'):undefined;
  const scheduled=sched?.text??'设置计划';
  const due=row.due?dueDisplay(row.due,today,row.state==='done'):undefined;
  const deadline=due?.text??'设置日期';
  const rule=row.recurrenceRule;
  const recurrence=rule?formatRecurrenceLabel(rule)+(rule.whenDone?' · 按完成日期':''):'设置重复';
  const count=row.recurrenceCompletions;
  const high=row.priority==='highest'||row.priority==='high';
  const priority=row.priority==='normal'?'未设置':priorities[row.priority].label+'优先级';
  const tags=taskTags(row);
  return <div class="wb-insp-props">
   <Property name="stage" label="阶段">
    <Chip name="stage" icon={icon} text={stage} disabled={this.locked} menu label={'阶段：'+stage}
     tone={row.state==='doing'?' is-active':''} action={button=>this.stageMenu(button)}/>
   </Property>
   {!this.source.goal?<Property name="list" label="清单">
    <Chip name="list" icon="folder" text={row.list} menu disabled={this.locked||!!reason} label={reason?row.list+'，'+reason:'清单：'+row.list}
     action={button=>showMoveMenu(button,this.lists.filter(item=>item!==row.list),target=>void this.runInstant('已移动到「'+target+'」',()=>this.source.move(this.row,target)))}/>
   </Property>:goalTitle&&this.options.openGoal&&<Property name="goal" label={this.plugin.t('detailGoalLabel')}>
    <Chip name="goal" icon="target" text={goalTitle} tone=" wb-meta-goal" label={this.plugin.t('openGoalDetail').replace('{title}',goalTitle)}
     action={()=>this.requestClose(()=>this.options.openGoal!(this.row.path,this.row.id))}/>
   </Property>}
   <Property name="focus" label={this.source.goal?'关注':'聚焦'}>
    <Chip name="focus" icon="star" text={row.focused?focused:this.focusLabel} disabled={this.locked} pressed={!!row.focused}
     label={this.source.goal?(row.focused?'已关注':'未关注'):'聚焦：'+(row.focused?'已加入今日聚焦':'未加入今日聚焦')}
     tone={row.focused?' is-starred':''} action={()=>this.runInstant(row.focused?'已取消关注':focused,()=>this.source.setFocused(this.row,!this.row.focused))}/>
   </Property>
   <Property name="pin" label="置顶">
    <Chip name="pin" icon={row.pinned?'pin-off':'pin'} text={row.pinned?'已置顶':'置顶任务'} disabled={this.locked} pressed={!!row.pinned}
     label={'置顶：'+(row.pinned?'已置顶':'未置顶')} tone={row.pinned?' is-active':''}
     action={()=>this.runInstant(row.pinned?'已取消置顶':'已置顶任务',()=>this.source.setPinned(this.row,!this.row.pinned))}/>
   </Property>
   <Property name="scheduled" label="计划日期">
    <Chip name="scheduled" icon="calendar-clock" text={scheduled} menu label={'计划日期：'+scheduled} disabled={this.locked}
     tone={sched?' is-active':''} action={button=>this.scheduledMenu(button)}/>
   </Property>
   <Property name="due" label="截止日期">
    <Chip name="due" icon="calendar" text={deadline} menu label={'截止日期：'+deadline} disabled={this.locked}
     tone={due?due.level==='overdue'?' is-high':due.level==='today'?' is-starred':' is-active':''} action={button=>this.dueMenu(button)}/>
   </Property>
   <Property name="recurrence" label="重复">
    <Chip name="recurrence" icon="repeat" text={recurrence} menu label={rule?'设置重复：'+recurrence:recurrence} disabled={this.locked}
     tone={rule?' is-active':''} action={button=>showTaskRecurrenceMenu(button,this.app,row.recurrence??'',(recurrence,message)=>{
      void this.runInstant(message,()=>this.source.edit(this.row,{...this.source.details(this.row),recurrence}));
     })}/>
   </Property>
   {!!(rule||row.recurrenceSeriesId)&&<Property name="recurrence-count" label="累计完成">
    <span class="wb-hint" data-wb-focus="detail-recurrence-count">{count!==undefined?count+' 次':row.recurrenceSeriesId?'暂不可用':'尚未开始统计'}</span>
   </Property>}
   <Property name="priority" label="优先级">
    <Chip name="priority" icon="flag" text={priority} menu label={'优先级：'+priority} disabled={this.locked}
     tone={high?' is-high':row.priority==='medium'?' is-starred':row.priority!=='normal'?' is-active':''} action={button=>this.priorityMenu(button)}/>
   </Property>
   <Property name="tags" label="标签">
    <div class="wb-insp-tags">
     {tags.map(tag=><button type="button" key={tag} class="wb-insp-tag-chip" disabled={this.locked}
      aria-label={this.locked?tag:'移除标签 '+tag} onClick={()=>this.removeTag(tag)}>
      <span>{tag}</span>{!this.locked&&<span class="wb-insp-tag-x"><Icon name="x"/></span>}
     </button>)}
     <Chip name="tags" icon={tags.length?'plus':'tag'} text={tags.length?'标签':'添加标签'} tone=" wb-insp-tag-add" disabled={this.locked}
      label={tags.length?'管理标签':'添加标签'} action={()=>this.runAfterFlush(()=>this.openTagModal(),false)}/>
    </div>
   </Property>
   <Property name="spent" label={this.plugin.t('detailSpentLabel')}>{this.spent()}</Property>
  </div>;
 }
 private removeTag(tag:string){
  if(this.locked)return;
  void this.runInstant('已移除标签 '+tag,async()=>{
   const base=this.source.details(this.row);
   const next=applyTaskTagEdits(base,{remove:[tag]});
   if(next.changed)return this.source.edit(this.row,{...base,title:next.title,note:next.note});
  });
 }
 private spent(){
  const locale=this.plugin.resolvedLocale();
  const t=this.plugin.t.bind(this.plugin);
  if(this.editingSpent&&!this.locked){
   const cancel=()=>{this.editingSpent=false;this.draftSpent='';this.build();};
   const apply=()=>{
    if(!this.editingSpent)return;
    const raw=this.draftSpent.trim();
    const minutes=raw===''?0:Math.max(0,Math.min(SPENT_MAX_TOTAL,Math.round(Number(raw))));
    this.editingSpent=false;
    if(!Number.isFinite(minutes)){this.build();return;}
    void this.runInstant(minutes>0?'已更新专注时长':'已清零专注时长',()=>this.source.setSpent(this.row,minutes));
   };
   return <form class="wb-detail-spent-form" onSubmit={event=>{event.preventDefault();apply();}}>
    <input type="number" class="wb-detail-spent-input" min="0" max={SPENT_MAX_TOTAL} step="1" value={this.draftSpent}
     placeholder="0" aria-label={t('detailSpentLabel')} data-wb-focus="detail-spent-input" onInput={e=>{this.draftSpent=e.currentTarget.value;}}
     onKeyDown={e=>{if(e.key==='Escape'&&!e.isComposing){e.preventDefault();e.stopPropagation();cancel();}}}/>
    <button type="submit" class="wb-review-pill is-accent" data-wb-focus="detail-spent-save">{t('goalSave')}</button>
    <button type="button" class="wb-text-button" data-wb-focus="detail-spent-cancel" onClick={cancel}>{t('goalCancel')}</button>
   </form>;
  }
  const {spent,spentMinutes}=this.row;
  const text=spentMinutes>0?formatSpentDuration(spentMinutes,locale):t('detailSpentNone');
  const lines:string[]=[];
  if(spent){
   for(const day of Object.keys(spent.byDate).sort().reverse().slice(0,5))lines.push(day+' · '+formatSpentDuration(spent.byDate[day],locale));
   if(spent.base>0)lines.push((locale==='zh'?'更早 · ':'Earlier · ')+formatSpentDuration(spent.base,locale));
  }
  const total=subtreeSpentMinutes(this.row);
  return <>
   <Chip name="spent" icon="clock" text={text} title={lines.length?lines.join('\n'):undefined} label={t('detailSpentLabel')+'：'+text}
    tone={spentMinutes>0?' is-active':''} menu disabled={this.locked} action={button=>this.spentMenu(button)}/>
   {total>spentMinutes&&<span class="wb-hint">{t('detailSpentSubtree').replace('{duration}',formatSpentDuration(total,locale))}</span>}
  </>;
 }
 private spentMenu(spentChip:HTMLButtonElement){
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
 }
 private subtasks(){
  if(this.row.depth>=3)return null;
  const childTerm=this.row.depth===2?'孙任务':'子任务';
  const children=this.row.children;
  const active=children.filter(child=>child.state!=='abandoned');
  const done=active.filter(child=>child.state==='done').length;
  const cancelled=children.length-active.length;
  const progress=subtreeProgress(this.row);
  const count=cancelled?done+' / '+active.length+' · 已取消 '+cancelled:progress.total&&progress.total!==active.length?progress.done+' / '+progress.total:done+' / '+children.length;
  const canAdd=!this.options.readonly&&canHostChildren(this.row);
  const indices=new Map(children.map((item,index)=>[item.id,index]));
  return <section class="wb-insp-section wb-subtask-section">
   <div class="wb-insp-section-title">
    <span class="wb-subtask-heading">{childTerm}</span><span class="wb-subtask-count">{count}</span>
    {canAdd&&this.options.batchAddSubtasks&&<button type="button" class="wb-text-button wb-subtask-batch-btn"
     data-wb-focus="detail-batch-add-sub" disabled={this.busy} aria-label={'批量添加'+childTerm}
     onClick={()=>this.runAfterFlush(()=>this.options.batchAddSubtasks?.(this.row),false)}>批量添加</button>}
   </div>
   <div class="wb-subtask-list">{sortSubtasks(children).map(child=>{
    const index=indices.get(child.id)!;
    const name=this.source.display(child)||'未命名'+childTerm;
    const reason=structureReason(this.row)||structureReason(child);
    const move=(step:1|-1)=>{
     const action=(step===1?'下移':'上移')+childTerm;
     return <button type="button" class="wb-icon-button" aria-label={action+'：'+name}
      onClick={()=>void this.runInstant('已'+action,()=>this.source.reorderSibling(child,step))}><Icon name={step===1?'arrow-down':'arrow-up'}/></button>;
    };
    return <div key={child.id} data-wb-id={child.id}
     class={'wb-insp-sub-row'+(child.state==='done'||child.state==='abandoned'||child.state==='paused'?' is-'+child.state:'')}>
     <TaskCheck row={child} small disabled={!!child.problem||this.locked} label={(child.state==='done'?'重新打开':'完成')+childTerm+'：'+name}
      toggle={()=>this.completeRowWithGate(child,childTerm)}/>
     <button type="button" class="wb-insp-sub-title" disabled={!!child.problem}
      onClick={()=>{if(this.options.openChild)this.requestClose(()=>this.options.openChild!(child));}}>{name}</button>
     {!this.options.readonly&&!reason&&!child.problem&&<span class="wb-insp-sub-acts">
      {index>0&&move(-1)}{index<children.length-1&&move(1)}
      <button type="button" class="wb-icon-button" aria-label={'删除'+childTerm+'：'+name} onClick={()=>new DeleteModal(this.plugin,{
       title:'删除'+childTerm,target:name,hint:child.children.length?['下属任务与备注也会从'+this.origin+'移除。']:[],
       remove:()=>this.source.remove(child),
       deleted:undo=>{
        this.options.mutated?.('已删除'+childTerm,undo);
        runAction(async()=>{await this.refreshSelf(this.row);if(!this.finished)this.build();});
       },
      }).open()}><Icon name="x"/></button>
     </span>}
    </div>;
   })}</div>
   {canAdd&&<input type="text" ref={this.bindChild} class="wb-insp-sub-add" placeholder={'添加'+childTerm+'…（!高 @明天 @进行中 *）'}
    aria-label={'添加'+childTerm} data-wb-focus="detail-add-sub" value={this.draftChild} disabled={this.busy}
    onInput={e=>{this.draftChild=e.currentTarget.value;}}/>}
  </section>;
 }

 private readonly bindChild=(input:HTMLInputElement|null)=>{
  if(!input)return;
  const suggest=attachQuickTaskSuggest(this.plugin,input,{
   now:()=>this.source.capture.environment.now(),
   today:()=>calendarDate(localCalendar(this.source.capture.environment.now())),
   tags:()=>this.options.tagSuggestions?.()??[],
  });
  const stop=attachTaskFormatKeys(this.plugin.app,input);
  attachLinkTitlePaste(input);
  const keydown=(event:KeyboardEvent)=>{
   if(event.key!=='Enter'||event.isComposing||suggest.justSelected())return;
   const raw=input.value.trim();if(!raw)return;
   const now=this.source.capture.environment.now();
   const parsed=parseQuickTask(raw,now,calendarDate(localCalendar(now)),[]);
   if(!parsed.title)return;
   suggest.dismiss();
   event.preventDefault();this.draftChild=input.value;
   const childTerm=this.row.depth===2?'孙任务':'子任务';
   void this.runInstant('已添加'+childTerm,async()=>{
    const change=await this.source.addSubtask(this.row,{
     title:parsed.title,priority:parsed.priority,due:parsed.due,scheduled:parsed.scheduled,focused:parsed.focused,pinned:parsed.pinned,state:parsed.state,recurrence:parsed.recurrence,
    });
    if(this.draftChild.trim()===raw)this.draftChild='';
    return change;
   });
  };
  input.addEventListener('keydown',keydown);
  return ()=>{input.removeEventListener('keydown',keydown);suggest.dispose();stop();};
 };
 private readonly headHost=createRef<HTMLElement>();
 private readonly quickHost=createRef<HTMLDivElement>();
 private readonly name=createRef<HTMLTextAreaElement>();
 private readonly link=createRef<HTMLInputElement>();
 private readonly note=createRef<HTMLTextAreaElement>();
 private readonly relatedHost=createRef<HTMLDivElement>();
 private releaseInputs?:()=>void;

 private paintSync(){
  if(!this.headHost.current)return;
  render(<>
   <SyncBadge state={this.syncState} goal={!!this.source.goal}/>
   <button type="button" class="wb-icon-button" aria-label="关闭任务详情" data-wb-focus="detail-close" onClick={()=>this.requestClose()}><Icon name="x"/></button>
  </>,this.headHost.current);
 }
 syncFocus(){
  if(!this.quickHost.current)return;
  const canFocus=!this.options.readonly&&!this.row.problem&&(this.row.state==='pending'||this.row.state==='doing')&&!!this.options.requestFocus;
  render(<>
   {this.options.logProgress&&!this.options.readonly&&<button type="button" class="wb-insp-chip wb-log-progress"
    aria-haspopup="menu" data-wb-focus="detail-progress" disabled={this.locked}
    onClick={e=>showMenuAt(e.currentTarget,taskCaptureMenu(this.plugin,kind=>this.runAfterFlush(()=>this.options.logProgress?.(this.row,kind))))}>
    <Icon name="notebook-pen"/><span>{this.plugin.t('taskCapture')}</span><Icon name="chevron-down"/>
   </button>}
   {canFocus&&<FocusButton plugin={this.plugin} row={this.row} state={this.options.focusState}
    disabled={this.locked} start={()=>this.runAfterFlush(()=>this.options.requestFocus?.(this.row),false)}/>}
   <button type="button" class="wb-insp-chip wb-detail-copy-btn" aria-haspopup="menu" aria-label="复制任务" data-wb-focus="detail-copy"
    onClick={event=>{
     const button=event.currentTarget;
     this.runAfterFlush(()=>showTaskCopyMenu(button,format=>this.copyCurrent(format)),false);
    }}><Icon name="copy"/><span>复制</span><Icon name="chevron-down"/></button>
  </>,this.quickHost.current);
 }

 private grow(name:HTMLTextAreaElement){
  name.classList.add('wb-auto-grow','wb-auto-measure');
  const h=Math.min((name.scrollHeight||0)+2,160);
  name.classList.remove('wb-auto-measure');
  name.classList.toggle('is-overflow',(name.scrollHeight||0)+2>160);
  name.setCssProps({'--wb-auto-h':h+'px'});
 }
 private bindInputs(){
  const name=this.name.current!,link=this.link.current!,note=this.note.current!;
  this.grow(name);
  if(this.releaseInputs)return;
  const suggests=[attachLinkSuggest(this.plugin,name),attachLinkSuggest(this.plugin,link)];
  const stops=[attachTaskFormatKeys(this.app,link),attachTaskFormatKeys(this.app,name,link),attachTaskFormatKeys(this.app,note)];
  attachLinkTitlePaste(note);
  this.releaseInputs=()=>{
   for(const suggest of suggests)suggest.dispose();
   for(const stop of stops)stop();
  };
 }

 private pickNote(){
  const {path:sourcePath,id}=this.row;
  return new NotePickerModal(this.plugin,path=>runAction(async()=>{
   const target=await this.plugin.data.shortestLinkPath(path);
   if(this.finished||!this.link.current||this.row.path!==sourcePath||this.row.id!==id)return;
   this.draftReference='[['+target+']]';
   this.link.current.value=this.draftReference;
   await this.flushText();
  })).load();
 }

 private build(){
  if(this.finished)return;
  const el=this.contentEl;
  if(!this.host)this.modalEl.classList.add('wb-modal-host');
  el.classList.add('wb-modal');el.classList.toggle('wb-detail-editor',!!this.host);
  this.titleEl.textContent='任务详情';this.titleEl.classList.add('wb-modal-title');
  const {row}=this;
  const flush=()=>void this.flushText();
  this.rebuilding=true;
  try{
   render(<>
    {this.host&&<header class="wb-detail-head" ref={this.headHost}/>}
    <div class="wb-detail-body">
     <div class="wb-insp-title-row">
      <TaskCheck row={row} disabled={this.locked} label={row.state==='done'?'重新打开任务':'完成任务'} toggle={()=>this.completeRowWithGate(row,'任务')}/>
      <textarea class="wb-insp-title wb-detail-title" rows={1} aria-label="名称" ref={this.name}
       value={this.draftTitle} data-wb-focus="detail-name" disabled={this.locked}
       onInput={e=>{this.draftTitle=e.currentTarget.value;this.grow(e.currentTarget);}}
       onKeyDown={event=>{if(event.key==='Enter'&&!event.ctrlKey&&!event.metaKey&&!event.isComposing){event.preventDefault();event.currentTarget.blur();}}}
       onPaste={event=>{
        const text=event.clipboardData?.getData('text/plain');if(!text||!/\r?\n/.test(text))return;
        event.preventDefault();
        const input=event.currentTarget;
        input.setRangeText(text.replace(/\s*[\r\n]+\s*/g,' '),input.selectionStart,input.selectionEnd,'end');
        input.dispatchEvent(new input.ownerDocument.defaultView!.Event('input',{bubbles:true}));
       }} onBlur={flush}/>
     </div>
     <div class="wb-detail-quick-actions" ref={this.quickHost}/>
     {this.properties()}
     <div class="wb-insp-section">
      <div class="wb-insp-section-title">链接或笔记</div>
      <div class="wb-field-row">
       <input class="wb-insp-link" type="text" ref={this.link} value={this.draftReference} disabled={this.locked}
        placeholder="https://… 或 [[笔记]]" aria-label="链接或笔记" data-wb-focus="detail-link"
        onInput={e=>{this.draftReference=e.currentTarget.value;}} onBlur={flush}/>
       <button type="button" class="wb-icon-button wb-pick" aria-label="选择笔记" disabled={this.locked}
        onClick={()=>runAction(()=>this.pickNote())}><Icon name="file-search"/></button>
      </div>
     </div>
     <div class="wb-insp-section">
      <div class="wb-insp-section-title">备注</div>
      <textarea class="wb-insp-note" ref={this.note} value={this.draftNote} placeholder="补充背景、链接或上下文（失焦自动同步）…"
       aria-label="备注" data-wb-focus="detail-note" disabled={this.locked} onInput={e=>{this.draftNote=e.currentTarget.value;}} onBlur={flush}/>
     </div>
     <div class="wb-related-host" ref={this.relatedHost}/>
     {row.problem&&<p class="wb-warning">{row.problem}</p>}
     {this.error&&<p class="wb-form-status" role="status">{this.error}</p>}
     {this.error&&this.conflict&&<button type="button" class="wb-text-button" onClick={()=>void this.reload()}>重新读取</button>}
     {this.subtasks()}
    </div>
    <footer class="wb-insp-foot">
     <button type="button" class="wb-text-button wb-modal-source" aria-label={'打开'+this.origin+' '+row.path}
      onClick={()=>this.requestClose(()=>void openSource(this.plugin,this.row))}><Icon name="book-open"/><span>{row.path}</span></button>
     <button type="button" class="wb-text-button wb-danger" disabled={this.locked||!!row.blockedBy}
      onClick={()=>new DeleteModal(this.plugin,{title:'删除任务',target:this.source.display(this.row),
       hint:[descendants(this.row).length?'任务与它下面的 '+descendants(this.row).length+' 条子任务将一起从'+this.origin+'移除。':'该任务及其备注将从'+this.origin+'移除。','可在当前工作台撤销最近一次操作。'],
       remove:()=>this.source.remove(this.row),deleted:undo=>{this.deleted(undo);this.finish();}
      }).open()}><Icon name="trash-2"/><span>删除</span></button>
    </footer>
   </>,el);
  }finally{this.rebuilding=false;}
  this.paintSync();
  this.syncFocus();
  this.bindInputs();
  this.paintRelated();
 }
}

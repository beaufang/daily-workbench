import { ItemView, Platform, Scope, setTooltip, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type HomePlugin from './main';
import type { RecordRange } from './settings';
import type { BoardGroup, Priority } from './task-view-settings';
import type { WorkbenchRecord, WorkbenchSnapshot } from './workbench/parse';
import { dailyTaskSummary, type TaskScope } from './workbench/query';
import { projectGoalTasks, type LongTermGoal } from './workbench/long-term-goals';
import type { FocusState } from './workbench/focus-timer';
import { calendarDate, localCalendar } from './capture-service';
import type { RecordEntry, RecordSnapshot } from './record-service';
import type { ProgressKind } from './workbench/goal-checkins';
import { taskCapture, RelatedRecordIndex } from './related-records';
import { button, errorText, icon, isNodeTarget, modKey, node } from './view/dom';
import { syncPrivacyButton, maskPrivacyToast } from './view/record-compose-parts';
import { AddModal, type TaskDraft } from './view/modals/task-add';
import { ProposalModal } from './view/modals/confirm';
import { ShortcutsModal } from './view/modals/shortcuts';
import { DailyReviewModal } from './view/modals/daily-review';
import type { ReviewModalMode } from './workbench/period-review';
import { TaskTriageModal } from './view/modals/task-triage';
import { AgentTaskReviewModal } from './view/modals/agent-drafts';
import { openCustomShare } from './view/modals/share-note';
import { shareContent } from './share/content';
import { SANDBOX_DEFAULT_FOLDER, cleanupOnboardingSandbox, createOnboardingSandbox } from './workbench/onboarding-sandbox';
import { coreDailyConfig } from './features/capture';
import { openSettings as openObsidianSettings } from './feature-api';
import type { AgentTaskDraft } from './agent-gateway';
import { NavigationMenu } from './view/navigation-menu';
import type { NavId } from './navigation';
import { quickCheckin } from './view/modals/goal-checkin';
import { DailyPicker } from './view/daily-picker';
import { ViewSession, type UndoDeletion, type UndoEntry } from './view/session';
import { RecordsPane, recordErrorText } from './view/records-pane';
import { TasksPane } from './view/tasks-pane';
import { RenderQueue } from './view/render-queue';
import { type FlashTone } from './view/flash';
import { DEFAULT_SPLIT, MODES, MODE_LABELS, clampSplit, normalizeLayout, type WorkbenchLayout, type WorkspaceMode } from './workbench/layout';

export const HOME_VIEW='daily-workbench';
export type RenderTarget='shell'|'top'|'records'|'tasks';
const NARROW_WIDTH=920;
const DAY_CHECK_MS=300000;

function sameRecords(a:readonly RecordEntry[],b:readonly RecordEntry[]){
 return a.length===b.length&&a.every((row,i)=>row===b[i]||(row.path===b[i].path&&row.version===b[i].version&&row.line===b[i].line&&row.date===b[i].date&&row.ambiguous===b[i].ambiguous));
}

function formatTopDate(now:Date,locale:'zh'|'en'='zh'){
 if(locale==='en')return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',weekday:'short'}).format(now);
 const weekday='周'+'日一二三四五六'[now.getDay()];
 return (now.getMonth()+1)+'月'+now.getDate()+'日 '+weekday;
}

export class HomeView extends ItemView {
 private layoutTimer?:number;private dragCleanup?:()=>void;private dayKey?:string;
 private liveEl?:HTMLElement;private announceTimer?:number;
 private toastWrap?:HTMLElement;
 private readonly renders=new RenderQueue(current=>this.renderOnce(current));
 private dirtyTargets=new Set<RenderTarget>();
 private searchTargets=new Set<'records'|'tasks'>();
 private shellPage?:HTMLElement;private shellTop?:HTMLElement;private shellStudio?:HTMLElement;
 private shellOnboarding?:HTMLElement;private shellNarrow?:HTMLElement;
 private shellRecCol?:HTMLElement;private shellTaskCol?:HTMLElement;private shellHandle?:HTMLElement;
 private lastSoloRail=false;
 private lastRecordDate?:string;private relatedItems?:RecordEntry[];private relatedTasksSnap?:WorkbenchSnapshot;private relatedToday?:string;private goalsCache?:LongTermGoal[];private relatedGoalsSig?:string;
 private viewId=crypto.randomUUID();
 private readonly featureMenu:NavigationMenu;
 private readonly dailyPicker=new DailyPicker();
 private searchTimer?:number;private lastSearch:Partial<Record<'tasks'|'records',string>>={};private composing=0;private composingEl?:EventTarget|null;private searchHold=false;
 private readonly session=new ViewSession();
 private readonly records:RecordsPane;
 private readonly tasks:TasksPane;
 private relatedRecords?:RelatedRecordIndex;
 private dailyReview?:DailyReviewModal;
 private taskTriage?:TaskTriageModal;
 private agentTasks?:AgentTaskReviewModal;
 private onboardingActive=false;
 private sandboxBusy=false;
 private narrow=false;private narrowTab:'records'|'tasks'='records';private resizeObserver?:ResizeObserver;
 constructor(leaf:WorkspaceLeaf,readonly plugin:HomePlugin){
  super(leaf);
  this.scope=new Scope(this.app.scope);
  this.scope.register(['Mod'],'k',event=>{
   const target=event.target as HTMLElement|null;
   if(event.isComposing||this.hasOpenPopover()||target?.isContentEditable||target?.closest?.('input,textarea,select,[role="textbox"],.wb-detail-editor'))return;
   if(target!==this.contentEl.ownerDocument.body&&!this.contentEl.contains(target))return;
   event.preventDefault();event.stopPropagation();this.openNavigation();return false;
  });
  this.featureMenu=new NavigationMenu(plugin,this.contentEl,id=>this.navigate(id),()=>{
   for(const item of this.app.workspace.getLeavesOfType(HOME_VIEW)){
    if(item.view instanceof HomeView)void item.view.render(['shell','top']);
   }
  });
  this.session.setAnnouncer(message=>this.announce(message));
  this.session.attachMessage((text,tone)=>this.paintToast(text,tone));
  this.tasks=new TasksPane(plugin,this.session,{
   contentEl:this.contentEl,viewId:this.viewId,
   render:()=>this.render(['top','tasks']),scheduleSearchRender:()=>this.scheduleSearchRender('tasks'),
   switchView:(scope,focus)=>this.switchView(scope,focus),addTask:draft=>this.addTask(draft),
   openTagSearch:tag=>this.openTagSearch(tag),
   logProgress:(row,kind,focusMinutes,extraText)=>{return this.logProgress(row,kind,focusMinutes,extraText);},
   goalRecords:()=>this.records.recordError?undefined:this.records.recordCache,
   focusAfterRender:key=>{this.session.pendingFocus=key;},
   previewProgress:(el,row,text)=>this.records.previewProgress(el,row,text),
   goalProgress:async goal=>{
    const file=await this.plugin.data.shortestLinkPath(goal.path);
    if(!this.plugin.goals.owns(goal.path)||!file)return;
    const hadDraft=!!this.records.captureText.trim();
    this.ensureRecordsVisible();
    const target=this.plugin.data.resolveLink(file,goal.path)?.path===goal.path?file:goal.path+'|'+goal.title;
    await this.records.appendCapture('[['+target+']] ');
    if(hadDraft)this.notify(this.plugin.t('goalAppend'));
   },
   renderRelatedRecords:(host,row,open)=>{if(this.relatedRecords)this.records.renderTaskRecords(host,this.relatedRecords.forTask(row),open);},
   revealRecord:row=>{void this.revealRecord(row);},
   getBoardGroup:()=>this.ensureLayout().boardGroup,
   setBoardGroup:group=>this.setBoardGroup(group),
   isWideTasks:()=>this.ensureLayout().mode==='tasks',
   toggleWideTasks:()=>this.setMode(this.ensureLayout().mode==='tasks'?'dual':'tasks'),
   openTriage:()=>this.openTaskTriage(),
   activeRecordDate:()=>this.activeRecordDate(),
   promoteRecordDrop:(recordId,overrides)=>this.promoteRecordDrop(recordId,overrides),
   notify:(text,tone)=>this.notify(text,tone),
   notifyUndo:(text,undo)=>{this.session.undoAction={label:this.plugin.t('goalUndo'),run:undo};this.session.flash(text,'ok',undefined,true);}
  });
  this.records=new RecordsPane(plugin,this.session,{
   contentEl:this.contentEl,phone:()=>this.featureMenu.phone,
   isSoloRecords:()=>!this.narrow&&!this.featureMenu.phone&&this.ensureLayout().mode==='records',
   recordsRailCollapsed:()=>!!this.ensureLayout().recordsRailCollapsed,
   toggleRecordsRail:()=>{
    const layout=this.ensureLayout();
    if(layout.recordsRailCollapsed)delete layout.recordsRailCollapsed;
    else layout.recordsRailCollapsed=true;
    this.persistLayout();
    this.session.pendingFocus='records-rail-toggle';
    void this.render(['records']);
   },
   renderDaily:(host,now,today,records)=>this.renderDateGroup(host,now,today,records),
   render:()=>this.renderRecordsTrigger(),scheduleSearchRender:()=>this.scheduleSearchRender('records'),
   rowArrow:(event,controls)=>this.rowArrow(event,controls),openTagSearch:tag=>this.openTagSearch(tag),
   addTask:draft=>this.addTask(draft),promoteToTask:input=>this.promoteToTask(input),
   rescheduleTaskById:(id,due)=>this.rescheduleTaskById(id,due),
   linkedTasks:row=>this.relatedRecords?.forRecord(row),
   openLinkedTask:task=>this.openLinkedTask(task),
   toggleLinkedTask:task=>this.toggleLinkedTask(task),
   linkedTaskParent:task=>this.linkedTaskParent(task),
   notify:(text,tone)=>this.notify(text,tone)
  });
 }
 get pendingFocus(){return this.session.pendingFocus;}
 get renderQueued(){return this.renders.pending;}
 set pendingFocus(key:string|undefined){this.session.pendingFocus=key;}
 get message(){return this.session.message;}
 set message(value:string){this.session.message=value;}
 get rowError(){return this.session.rowError;}
 set rowError(value:{id:string;text:string}|undefined){this.session.rowError=value;}
 get selecting(){return this.session.selecting;}
 set selecting(value:Set<string>|undefined){this.session.selecting=value;}
 get selectAnchor(){return this.session.selectAnchor;}
 set selectAnchor(value:string|undefined){this.session.selectAnchor=value;}
 get clipboard(){return this.session.clipboard;}
 set clipboard(value:{id:string;name:string;path:string}|undefined){this.session.clipboard=value;}
 get gate(){return this.session.gate;}
 set gate(value:{id:string;kind:'confirm'|'offer'}|undefined){this.session.gate=value;}
 get echo(){return this.session.echo;}
 set echo(value:{key:string;index:number;text:string}|undefined){this.session.echo=value;}
 get undoAction(){return this.session.undoAction;}
 set undoAction(value:{label:string;run:()=>Promise<unknown>}|undefined){this.session.undoAction=value;}
 get recordUndo(){return this.session.recordUndo;}
 set recordUndo(value:UndoDeletion|undefined){this.session.recordUndo=value;}
 get collapsedSteps(){return this.session.collapsedSteps;}
 set collapsedSteps(value:Set<string>){this.session.collapsedSteps=value;}
 get stepAdd(){return this.session.stepAdd;}
 set stepAdd(value:string|undefined){this.session.stepAdd=value;}
 get quickError(){return this.session.quickError;}
 set quickError(value:string|undefined){this.session.quickError=value;}
 get recordText(){return this.records.recordText;}
 set recordText(value:string){this.records.recordText=value;}
 get recordRange(){return this.records.recordRange;}
 set recordRange(value:RecordRange){this.records.recordRange=value;}
 get recordLimit(){return this.records.recordLimit;}
 set recordLimit(value:number){this.records.recordLimit=value;}
 get recordMessage(){return this.records.recordMessage;}
 set recordMessage(value:string){this.records.recordMessage=value;}
 get expandedRecords(){return this.records.expandedRecords;}
 get taskScope(){return this.tasks.taskScope;}
 set taskScope(value:TaskScope){this.tasks.applyScope(value);}
 get taskViews(){return this.tasks.taskViews;}
 get filtersOpen(){return this.tasks.filtersOpen;}
 set filtersOpen(value:Record<string,boolean|undefined>){this.tasks.filtersOpen=value;}
 get searchOpen(){return this.tasks.searchOpen;}
 set searchOpen(value:Record<string,boolean|undefined>){this.tasks.searchOpen=value;}
 get mode():WorkspaceMode{return this.ensureLayout().mode;}
 set mode(value:WorkspaceMode){this.setMode(value);}
 get boardGroup():BoardGroup{return this.ensureLayout().boardGroup;}
 set boardGroup(value:BoardGroup){this.setBoardGroup(value);}
 taskView(key:string){return this.tasks.taskView(key);}
 getState(){return {capture:this.records.captureState()};}
 async setState(state:unknown,result:ViewStateResult){if(state&&typeof state==='object'&&'capture' in state)await this.records.restoreCaptureState(state.capture);await super.setState(state,result);}
 getViewType(){return HOME_VIEW;}
 getDisplayText(){return this.plugin.t('workbench');}
 getIcon(){return 'house';}
 private ensureLayout(){return this.plugin.settings.layout??=normalizeLayout(undefined);}
 private persistLayout(){window.clearTimeout(this.layoutTimer);this.layoutTimer=undefined;void this.plugin.savePrefs();}
 private scheduleLayoutSave(){window.clearTimeout(this.layoutTimer);this.layoutTimer=window.setTimeout(()=>{this.layoutTimer=undefined;void this.plugin.savePrefs();},300);}
 private onCompositionStart=(event:CompositionEvent)=>{this.composing++;this.composingEl=event.target;};
 private onCompositionEnd=()=>{this.composingEl=undefined;this.composing=Math.max(0,this.composing-1);if(!this.composing&&this.searchHold){this.searchHold=false;this.scheduleSearchRender();}};
 openTagSearch(tag:string){this.records.openTagSearch(tag);}
 openShortcuts(){new ShortcutsModal(this.app,this.plugin.resolvedLocale()).open();}
 rowArrow(event:KeyboardEvent,controls:()=>HTMLElement[]){this.tasks.rowArrow(event,controls);}
 notify(text:string,tone:FlashTone='ok'){this.session.flash(text,tone,undefined,false);}
 private setMode(next:WorkspaceMode){
  const layout=this.ensureLayout();if(layout.mode===next)return;
  layout.mode=next;if(next==='records'||next==='tasks')this.narrowTab=next;
  this.session.pendingFocus='mode-'+next;this.persistLayout();void this.render(['shell','top']);
 }
 private setBoardGroup(next:BoardGroup){
  const layout=this.ensureLayout();if(layout.boardGroup===next)return;
  layout.boardGroup=next;this.session.pendingFocus='board-group-'+next;this.persistLayout();void this.render(['tasks']);
 }
 private async promoteToTask(input:{title:string;note:string;source:string;focused?:boolean;list?:string;due?:string;state?:'pending'|'doing';priority?:Priority}){
  const target=input.list||this.tasks.addDestination;
  try{
   const focused=input.focused===undefined?this.tasks.addingFocused:input.focused;
   const added=await this.plugin.workbench.add(target,{title:input.title||'来自记录的任务',note:input.note,due:input.due,focused,state:input.state,priority:input.priority});
   this.tasks.highlightAdded(added.id);
   if(this.narrow)this.narrowTab='tasks';
   else if(this.ensureLayout().mode==='records')this.ensureLayout().mode='dual';
   this.session.undoAction={label:'撤销',run:added.undo};
   this.session.flash('已转为任务到「'+target+'」','ok',undefined,true);
   this.session.announce('已转为任务到「'+target+'」，可按 '+modKey()+'+Z 撤销');
   await this.render();
   return true;
  }catch(error){this.notify('转为任务失败：'+errorText(error),'error');return false;}
 }
 private async promoteRecordDrop(recordId:string,overrides?:{list?:string;due?:string;state?:'pending'|'doing';priority?:Priority}){
  const row=this.records.findRecordById(recordId);
  if(!row)return;
  try{
   const citation=await this.plugin.records.citation(row);
   const title=this.plugin.data.sanitize(row.text,row.path).text.split('\n').map(l=>l.trim()).find(Boolean)||'来自记录的任务';
   await this.promoteToTask({title:title.slice(0,80),note:'来源：'+citation.link,source:row.date+' '+row.time.slice(0,5),list:overrides?.list,due:overrides?.due,state:overrides?.state,priority:overrides?.priority});
  }catch(error){this.notify(errorText(error),'error');}
 }
 private async rescheduleTaskById(id:string,date:string){
  const row=this.tasks.findRow(id);
  if(!row||row.problem)return;
  if(row.scheduled||(row.due&&row.due>date))await this.tasks.applyScheduled(row,date);
  else await this.tasks.applyDue(row,date);
 }
 private openLinkedTask(task:WorkbenchRecord){
  this.ensureTasksVisible();
  this.tasks.openLinkedTask(task);
 }
 private async toggleLinkedTask(task:WorkbenchRecord){
  if(task.state!=='done'&&task.children.some(child=>child.state!=='done'&&child.state!=='abandoned'))this.ensureTasksVisible();
  await this.tasks.toggleLinkedTask(task);
 }
 private linkedTaskParent(task:WorkbenchRecord):string|undefined {
  if(!task.parentId)return undefined;
  const parent=this.tasks.findAncestor(task,task.parentId)??this.tasks.snapshotCache?.byId.get(task.parentId);
  if(!parent)return undefined;
  return this.plugin.workbench.display(parent)||undefined;
 }
 async onOpen(){
  this.renders.open();this.records.restoreRecordView();
  const live=node('div',this.containerEl,'wb-live');live.setAttribute('role','status');live.setAttribute('aria-live','polite');live.setAttribute('aria-atomic','true');this.liveEl=live;
  this.contentEl.addEventListener('keydown',this.viewKeys,true);
  this.contentEl.addEventListener('compositionstart',this.onCompositionStart,true);
  this.contentEl.addEventListener('compositionend',this.onCompositionEnd,true);
  this.watchWidth();this.registerInterval(window.setInterval(()=>this.checkDay(),DAY_CHECK_MS));
  await this.render();
 }
 private announce(message:string){const live=this.liveEl;if(!live)return;window.clearTimeout(this.announceTimer);live.textContent='';this.announceTimer=window.setTimeout(()=>{this.announceTimer=undefined;if(this.liveEl===live)live.textContent=message;},40);}
 private runLatestUndo(){
  const entry=this.session.peekUndo();
  if(!entry)return false;
  if(entry.kind==='records')void this.records.runRecordUndo();
  else void this.tasks.runUndo();
  return true;
 }
 private paintToast(text:string,tone:FlashTone){
  if(!text){this.lastToastKey='';this.toastWrap?.remove();this.toastWrap=undefined;return;}
  const shown=this.plugin.recordPrivacy?this.maskToastText(text):text;
  const hasUndo=this.session.undoVisible&&this.session.hasUndo;
  const key=`${this.session.messageSeq}|${shown}|${tone}|${hasUndo}`;
  if(this.toastWrap?.isConnected&&this.lastToastKey===key)return;
  this.lastToastKey=key;
  this.session.resumeMessage();
  const wrap=this.toastWrap?.isConnected?this.toastWrap:node('div',this.containerEl,'wb-toast-wrap');
  this.toastWrap=wrap;wrap.replaceChildren();
  const pill=node('div',wrap,'wb-toast is-visible'+(tone==='error'?' is-error':''));pill.setAttribute('role','status');
  pill.addEventListener('mouseenter',()=>this.session.pauseMessage());
  pill.addEventListener('mouseleave',()=>this.session.resumeMessage());
  pill.addEventListener('focusin',()=>this.session.pauseMessage());
  pill.addEventListener('focusout',()=>this.session.resumeMessage());
  icon(pill,tone==='error'?'alert-circle':'check-circle-2');
  setTooltip(node('span',pill,'wb-toast-text',shown),shown);
  if(hasUndo){
   const undoBtn=button(pill,this.plugin.t('toastUndo'),()=>{this.runLatestUndo();},'wb-toast-undo');
   undoBtn.setAttribute('aria-label',this.plugin.t('toastUndo'));
  }
  const close=button(pill,'',()=>{this.session.message='';},'wb-toast-close');icon(close,'x');close.setAttribute('aria-label',this.plugin.t('toastClose'));
 }
 private lastToastKey='';
 private maskToastText(text:string):string{return maskPrivacyToast(text);}
 syncPrivacyClass(){
  const enabled=this.plugin.recordPrivacy;
  const active=this.contentEl.ownerDocument.activeElement as HTMLElement|null;
  if(enabled&&active&&this.contentEl.contains(active)&&active.closest('.wb-record-input,.wb-capture-input'))active.blur();
  this.contentEl.querySelector<HTMLElement>('.wb-page')?.classList.toggle('is-record-privacy',enabled);
  const btn=this.contentEl.querySelector<HTMLButtonElement>('[data-wb-focus="record-privacy"]');
  if(btn)syncPrivacyButton(btn,enabled,this.plugin);
 }
 async onClose(){
  this.featureMenu.close(false);
  this.dailyReview?.close();
  this.taskTriage?.close();
  this.agentTasks?.close();
  this.session.setAnnouncer(()=>{});window.clearTimeout(this.announceTimer);this.announceTimer=undefined;this.liveEl?.remove();this.liveEl=undefined;
  this.lastToastKey='';this.toastWrap?.remove();this.toastWrap=undefined;
  this.renders.close();this.dirtyTargets.clear();this.searchTargets.clear();
  this.shellPage?.remove();this.shellPage=this.shellTop=this.shellOnboarding=this.shellNarrow=this.shellStudio=undefined;
  this.shellRecCol=this.shellHandle=this.shellTaskCol=undefined;this.lastSoloRail=false;this.relatedItems=undefined;this.relatedTasksSnap=undefined;this.relatedToday=undefined;this.goalsCache=undefined;this.relatedGoalsSig=undefined;this.relatedRecords=undefined;
  this.contentEl.removeEventListener('keydown',this.viewKeys,true);
  this.contentEl.removeEventListener('compositionstart',this.onCompositionStart,true);
  this.contentEl.removeEventListener('compositionend',this.onCompositionEnd,true);
  this.resizeObserver?.disconnect();this.resizeObserver=undefined;this.dailyPicker.dispose();window.clearTimeout(this.searchTimer);this.searchTimer=undefined;
  const layoutPending=this.layoutTimer!==undefined;window.clearTimeout(this.layoutTimer);this.layoutTimer=undefined;
  this.dragCleanup?.();this.dragCleanup=undefined;this.session.clear();
  await Promise.all([this.records.dispose(),this.tasks.dispose(),layoutPending?this.plugin.savePrefs():Promise.resolve()]);
 }
 private hasOpenPopover(){
  if(this.dailyPicker.isOpen||this.records.isCalendarOpen)return true;
  try{return !!this.contentEl.ownerDocument.querySelector('[popover]:popover-open');}
  catch{return false;}
 }
 private viewKeys=(event:KeyboardEvent)=>{
  if(!event.isComposing&&event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'){
   event.preventDefault();event.stopPropagation();
   this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);
   return;
  }
  if(this.featureMenu.isOpen||this.hasOpenPopover())return;
  const target=event.target as HTMLElement|null;
  if(target?.closest('.wb-detail-editor'))return;
  const editing=!!target&&(target.instanceOf(HTMLInputElement)||target.instanceOf(HTMLTextAreaElement)||target.isContentEditable);
  if(!editing&&!event.isComposing&&event.altKey&&!event.ctrlKey&&!event.metaKey&&(event.key==='['||event.key===']')){
   if(this.tasks.stepGoal(event.key==='['?-1:1)){event.preventDefault();return;}
  }
  if(event.key==='Escape'){
   if(editing)return;
   if(this.session.gate){event.preventDefault();this.session.gate=undefined;void this.render(['tasks']);return;}
   if(this.session.selecting){event.preventDefault();this.tasks.exitSelection();return;}
   if(this.tasks.exitFocusImmersive()){event.preventDefault();return;}
   return;
  }
  if(editing||event.isComposing||event.altKey)return;
  if(event.key==='?'&&!event.ctrlKey&&!event.metaKey){event.preventDefault();this.openShortcuts();return;}
  if(event.key.toLowerCase()==='z'&&(event.ctrlKey||event.metaKey)&&!event.shiftKey){
   if(this.runLatestUndo()){event.preventDefault();return;}
  }
  if(event.key==='/'&&!event.ctrlKey&&!event.metaKey&&this.focusPaneSearch(target))event.preventDefault();
  if(event.key.toLowerCase()==='n'&&!event.ctrlKey&&!event.metaKey&&this.focusQuickAdd())event.preventDefault();
 };
 private focusQuickAdd(){
  const input=this.contentEl.querySelector<HTMLInputElement>('[data-wb-focus="quick-add"]');
  if(!input||input.disabled||input.closest('[inert]')||!input.getClientRects().length)return false;
  input.focus();return true;
 }
 private focusPaneSearch(target:HTMLElement|null){
  const col=target?.closest('.wb-col')??this.contentEl.querySelector<HTMLElement>('.wb-col-tasks')??this.contentEl.querySelector<HTMLElement>('.wb-col-records');
  if(!col)return false;
  if(col.classList.contains('wb-col-tasks')){
   const box=col.querySelector<HTMLElement>('.wb-task-search-box');
   if(box&&!box.classList.contains('is-open')){box.querySelector<HTMLButtonElement>('.wb-search-toggle')?.click();return true;}
  }
  if(this.featureMenu.phone&&col.classList.contains('wb-col-records'))return this.records.focusSearch();
  const search=col.querySelector<HTMLInputElement>('input[type="search"]');
  if(!search||search.closest('[inert]')||!search.getClientRects().length)return false;
  search.focus();search.select();return true;
 }
 private switchView(scope:TaskScope,focus:string){
  this.tasks.taskScope=scope;this.session.gate=undefined;this.session.echo=undefined;this.session.selecting=undefined;this.session.selectAnchor=undefined;this.session.pendingFocus=focus;void this.render(['top','tasks']);
 }
 private loading(){const root=this.contentEl;root.classList.add('daily-workbench','home-workbench');const body=node('div',root,'wb-loading');icon(body,'loader');node('p',body,'wb-hint',this.plugin.t('loadingDaily'));}
 private ensureTasksVisible(){const layout=this.ensureLayout();if(layout.mode==='records')layout.mode='dual';this.narrowTab='tasks';this.persistLayout();}
 private ensureRecordsVisible(){
  const layout=this.ensureLayout();
  this.narrowTab='records';
  if(layout.mode==='tasks'){layout.mode='dual';this.persistLayout();}
 }
 async revealRecord(row:RecordEntry){
  this.ensureRecordsVisible();
  try{await this.records.revealRecord(row);}
  catch(error){this.notify(errorText(error),'error');}
 }
 private async logProgress(row:WorkbenchRecord,kind:ProgressKind,focusMins?:number,extraText?:string):Promise<boolean>{
  try{
   const {plugin}=this;
   const goal=plugin.goals.owns(row.path);
   const source=goal?plugin.goalTasks(row.path):plugin.workbench;
   const current=await source.reload(row);
   if(goal&&plugin.goals.taskFile(row.path).status(await plugin.data.read(row.path))!=='active')return false;
   const file=await plugin.data.shortestLinkPath(current.path);
   const reference=goal?null:await source.referenceTarget(current);
   const linked=reference&&(reference.kind==='note'||reference.kind==='heading')&&plugin.data.allowed(reference.path)
    ?await plugin.data.shortestLinkPath(reference.path):undefined;
   const duration=focusMins&&focusMins>0?plugin.t('focusDurationText').replace('{n}',String(focusMins)):undefined;
   const lead=taskCapture(kind,plugin.resolvedLocale(),file,source.sectionHeading(),source.display(current),linked,duration,extraText);
   const hadDraft=!!this.records.captureText.trim();
   this.ensureRecordsVisible();
   await this.records.appendCapture(lead);
   if(hadDraft)this.notify(plugin.t('captureAppended'));
   return true;
  }catch(error){this.notify(errorText(error),'error');return false;}
 }
 async revealFocusedTask(state:FocusState,options?:{immersive?:boolean}){
  this.ensureTasksVisible();
  await this.render(['shell','top','tasks']);
  await this.tasks.revealFocusedTask(state,options);
 }
 async logFocusedProgress(){
  await this.render(['top','tasks']);
  await this.tasks.logFocusedProgress();
 }
 private togglePulse(kind:'records'|'doing'|'completed'){
  if(kind==='records'){
   this.ensureRecordsVisible();
   this.records.toggleTodayRange();
  }else{
   this.ensureTasksVisible();
   this.tasks.togglePulse(kind);
  }
  this.session.pendingFocus='pulse-'+kind;
  if(kind==='records')void this.renderRecordsTrigger(true);
  else void this.render(['shell','top','tasks']);
 }
 private activeRecordDate(){return this.records.recordRange==='day'?this.records.recordDate:undefined;}
 private renderRecordsTrigger(shell=false){
  const targets:RenderTarget[]=['top','records'];
  if(shell)targets.push('shell');
  if(this.activeRecordDate()!==this.lastRecordDate)targets.push('tasks');
  return this.render(targets);
 }
 private searchQueryKey(target:'records'|'tasks'){
  if(target==='records')return this.records.recordText.trim().toLocaleLowerCase();
  const key=this.tasks.scopeKey;
  return key+':'+this.tasks.taskView(key).query.text.trim().toLocaleLowerCase();
 }
 private scheduleSearchRender(target?:'records'|'tasks'){
  if(target)this.searchTargets.add(target);
  window.clearTimeout(this.searchTimer);
  this.searchTimer=window.setTimeout(()=>{
   this.searchTimer=undefined;
   if(this.composing&&isNodeTarget(this.composingEl)&&this.composingEl.instanceOf(HTMLElement)&&this.composingEl.isConnected){this.searchHold=true;return;}
   this.composing=0;this.composingEl=undefined;this.searchHold=false;
   const targets=[...this.searchTargets].filter(key=>this.searchQueryKey(key)!==this.lastSearch?.[key]);
   this.searchTargets.clear();if(targets.length)void this.render(targets);
  },200);
 }
 render(targets?:readonly RenderTarget[]){
  for(const target of targets?.length?targets:['shell','top','records','tasks'] as const)this.dirtyTargets.add(target);
  return this.renders.request();
 }
 private checkDay(){if(this.dayKey===undefined)return;const today=calendarDate(localCalendar(this.plugin.workbench.capture.environment.now()));if(today!==this.dayKey)void this.render();}
 affects(path:string):boolean{
  return this.plugin.workbench.isDaily(path)||this.plugin.goals.owns(path);
 }
 openLongTermGoals(){this.ensureTasksVisible();this.tasks.openGoals();void this.render(['shell','top','tasks']);}
 async openProtocolView(view:'dual'|'records'|'tasks',date?:string){
  this.setMode(view);
  if(view==='tasks'||view==='dual'){
   const scope=this.tasks.taskScope;
   this.tasks.taskScope=scope;
  }
  if(date)this.records.selectDate(date);
  await this.render(['shell','top','records','tasks']);
 }
 renameGoal(from:string,to:string){this.tasks.renameGoal(from,to);}
 private async renderOnce(current:()=>boolean){
  if(!current())return;
  const dirty=this.dirtyTargets;this.dirtyTargets=new Set();
  const root=this.contentEl;
  if(!root.childElementCount)this.loading();
  const mount=!this.shellPage?.isConnected;
  const layout=this.ensureLayout();
  const effectiveMode:WorkspaceMode=this.narrow?this.narrowTab:layout.mode;
  const showRecords=effectiveMode!=='tasks',showTasks=effectiveMode!=='records';
  const soloRail=showRecords&&!this.narrow&&!this.featureMenu.phone&&effectiveMode==='records';
  if(mount||this.shellStudio?.dataset.wbMode!==effectiveMode)dirty.add('shell');
  if(showRecords&&(mount||!this.shellRecCol?.isConnected||soloRail!==this.lastSoloRail))dirty.add('records');
  if(showTasks&&(mount||!this.shellTaskCol?.isConnected||this.activeRecordDate()!==this.lastRecordDate))dirty.add('tasks');
  const paintTop=dirty.has('top')||dirty.has('shell');
  let renderRecordsNow=showRecords&&dirty.has('records');
  if(paintTop||(renderRecordsNow&&this.featureMenu.phone))this.dailyPicker.close(false);
  let snapshot=this.tasks.snapshotCache;let error='';
  let records=this.records.recordCache;let recordError=this.records.recordError;
  let goals=this.goalsCache;
  const draft=this.records.captureDraft();
  if(renderRecordsNow)this.records.syncCaptureTimer();
  const reads:Promise<unknown>[]=[];
  if(paintTop||dirty.has('tasks')||!snapshot){
   reads.push(this.plugin.workbench.snapshot().then(next=>{snapshot=next;},()=>{
    snapshot=undefined;error=this.plugin.t('errDailySourceUnavailable');
   }));
  }
  if(this.plugin.settings.projectGoalTasks&&(paintTop||dirty.has('tasks')||!this.goalsCache)){
   reads.push(this.plugin.goals.list().then(next=>{goals=next;},()=>{goals=[];}));
  }
  if(paintTop||dirty.has('records')||!records){
   reads.push(this.plugin.records.snapshot().then(next=>{records=next;recordError=undefined;},caught=>{recordError=recordErrorText(caught);}));
  }
  if(renderRecordsNow)reads.push(draft.select('daily'));
  await Promise.all(reads);
  if(renderRecordsNow)await this.records.readyToRender();
  if(!current())return;
  this.goalsCache=goals;
  const projectEnabled=this.plugin.settings.projectGoalTasks;
  const projected=projectEnabled?projectGoalTasks(snapshot?.items??[],goals??[]):[];
  const pulseItems=projected.length?[...(snapshot?.items??[]),...projected]:(snapshot?.items??[]);
  const goalsSig=(projectEnabled?'1|':'0|')+(goals??[]).filter(g=>g.status==='active').map(g=>g.path+':'+g.version.length+':'+g.pending+':'+g.doing+':'+g.done).join('|');
  const now=this.plugin.workbench.capture.environment.now();const today=calendarDate(localCalendar(now));this.dayKey=today;
  if(records&&(showRecords||this.tasks.detail)){
   const previous=this.relatedItems;
   if(!this.relatedRecords||!previous||!sameRecords(previous,records.items)||this.relatedTasksSnap!==snapshot||this.relatedToday!==today||this.relatedGoalsSig!==goalsSig){
    await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
    if(!current())return;
    const task=this.tasks.detail?.row;
    const before=task&&this.relatedRecords?.forTask(task);
    const prevRecordSig=this.relatedRecords?.recordLinksSignature()??'';
    this.relatedItems=records.items;this.relatedTasksSnap=snapshot;this.relatedToday=today;this.relatedGoalsSig=goalsSig;
    this.relatedRecords=new RelatedRecordIndex(records.items,this.plugin.data,pulseItems,today);
    if(task&&!dirty.has('tasks')){
     const after=this.relatedRecords.forTask(task);
     if(!before||before.ambiguous!==after.ambiguous||before.missing!==after.missing||!sameRecords(before.sources,after.sources)||!sameRecords(before.progress,after.progress))dirty.add('tasks');
    }
    if(showRecords&&!dirty.has('records')&&prevRecordSig!==this.relatedRecords.recordLinksSignature()){
     dirty.add('records');
     renderRecordsNow=true;
     this.records.syncCaptureTimer();
     await draft.select('daily');
     await this.records.readyToRender();
     if(!current())return;
    }
   }
  }else{this.relatedItems=undefined;this.relatedTasksSnap=undefined;this.relatedToday=undefined;this.relatedGoalsSig=undefined;this.relatedRecords=undefined;}
  if(snapshot&&snapshot!==this.tasks.snapshotCache){this.plugin.syncDiscoveredLists(snapshot.lists);this.tasks.snapshotCache=snapshot;}
  this.records.recordCache=records;this.records.recordError=recordError;
  const incomplete=!!snapshot?.failures;
  const renderTasksNow=showTasks&&dirty.has('tasks');
  const active=root.ownerDocument.activeElement as HTMLElement|null;
  const owner=[paintTop&&this.shellTop,dirty.has('shell')&&this.shellNarrow,renderRecordsNow&&this.shellRecCol,renderTasksNow&&this.shellTaskCol].find(el=>el&&el.contains(active));
  const focus=owner?active?.dataset.wbFocus:undefined;
  const caret=focus&&(active?.instanceOf(HTMLInputElement)||active?.instanceOf(HTMLTextAreaElement))?{start:active.selectionStart,end:active.selectionEnd,direction:active.selectionDirection}:null;
  const recScroll=renderRecordsNow?this.shellRecCol?.scrollTop??0:0;
  const taskScroll=renderTasksNow?this.shellTaskCol?.scrollTop??0:0;
  const boardWrap=renderTasksNow?this.shellTaskCol?.querySelector<HTMLElement>('.wb-kanban-wrap'):null;
  const boardScrollLeft=boardWrap?.scrollLeft??0;
  const colScrolls=new Map<string,number>();
  if(boardWrap){
   for(const col of Array.from(boardWrap.querySelectorAll<HTMLElement>('.wb-kanban-col'))){
    const colKey=col.dataset.wbCol;const colBody=col.querySelector<HTMLElement>('.wb-kcol-body');
    if(colKey&&colBody&&colBody.scrollTop)colScrolls.set(colKey,colBody.scrollTop);
   }
  }

  if(mount){
   root.querySelector('.wb-loading')?.remove();root.classList.add('daily-workbench','home-workbench');
   const page=node('div',root,'wb-page');this.shellPage=page;this.shellTop=node('header',page,'wb-top');
   this.shellOnboarding=node('div',page,'wb-onboarding-slot');this.shellNarrow=node('div',page,'wb-narrow-slot');
   this.shellStudio=node('main',page,'wb-studio');
   this.shellRecCol=this.shellHandle=this.shellTaskCol=undefined;
  }
  this.shellPage!.classList.toggle('is-record-privacy',this.plugin.recordPrivacy);
  const studio=this.shellStudio!;
  studio.dataset.wbMode=effectiveMode;studio.style.setProperty('--wb-split-ratio',layout.splitRatio+'%');
  if(paintTop){
   this.shellTop!.replaceChildren();this.renderTop(this.shellTop!,now,today,records,pulseItems,layout);
   this.shellOnboarding!.replaceChildren();this.renderOnboarding(this.shellOnboarding!,records,snapshot,error);
  }
  if(dirty.has('shell')){
   this.shellNarrow!.replaceChildren();if(this.narrow&&!this.featureMenu.phone)this.renderNarrowSwitch(this.shellNarrow!);
  }
  if(showRecords){
   this.shellRecCol??=node('div',studio,'wb-col wb-col-records');
   if(studio.firstElementChild!==this.shellRecCol)studio.prepend(this.shellRecCol);
   this.shellRecCol.classList.toggle('is-solo',effectiveMode==='records');
  }else if(this.shellRecCol){
   this.records.unmount();
   this.shellRecCol.remove();this.shellRecCol=undefined;this.lastSoloRail=false;
  }
  if(effectiveMode==='dual'){
   this.shellHandle??=this.renderSeam(studio,layout);
   if(this.shellRecCol!.nextElementSibling!==this.shellHandle)this.shellRecCol!.after(this.shellHandle);
   this.shellHandle.setAttribute('aria-valuenow',String(Math.round(layout.splitRatio)));
  }else if(this.shellHandle){this.dragCleanup?.();this.shellHandle.remove();this.shellHandle=undefined;}
  if(showTasks){
   this.shellTaskCol??=node('div',studio,'wb-col wb-col-tasks');
   if(this.shellTaskCol.parentElement!==studio)studio.append(this.shellTaskCol);
   this.shellTaskCol.classList.toggle('is-solo',effectiveMode==='tasks');
  }else if(this.shellTaskCol){
   this.tasks.unmount();this.shellTaskCol.remove();this.shellTaskCol=undefined;
  }
  const jobs:Promise<unknown>[]=[];
  if(renderRecordsNow){
   this.lastSoloRail=soloRail;
   this.lastSearch={...this.lastSearch,records:this.searchQueryKey('records')};
   this.records.beforeRender();this.records.recordRender?.unload();this.records.recordRender=undefined;
   this.shellRecCol!.replaceChildren();jobs.push(this.records.renderRecords(this.shellRecCol!,records,today,now,draft,current));
  }
  if(renderTasksNow){
   this.lastSearch={...this.lastSearch,tasks:this.searchQueryKey('tasks')};this.lastRecordDate=this.activeRecordDate();
   this.records.closeRefCard();this.tasks.unmount();this.shellTaskCol!.replaceChildren();
   jobs.push(this.tasks.renderTasks(this.shellTaskCol!,snapshot,error,today,'tasks',current));
  }
  await Promise.all(jobs);
  if(!current())return;
  if(renderRecordsNow){this.records.syncRecords();this.shellRecCol!.scrollTop=recScroll;}
  if(renderTasksNow){
   this.shellTaskCol!.scrollTop=taskScroll;
   const nextBoard=this.shellTaskCol?.querySelector<HTMLElement>('.wb-kanban-wrap');
   if(nextBoard){
    if(boardScrollLeft)nextBoard.scrollLeft=boardScrollLeft;
    if(colScrolls.size){
     for(const col of Array.from(nextBoard.querySelectorAll<HTMLElement>('.wb-kanban-col'))){
      const savedTop=col.dataset.wbCol?colScrolls.get(col.dataset.wbCol):undefined;
      const colBody=savedTop?col.querySelector<HTMLElement>('.wb-kcol-body'):null;
      if(colBody&&savedTop)colBody.scrollTop=savedTop;
     }
    }
   }
  }
  if(focus&&owner&&(!root.ownerDocument.activeElement||root.ownerDocument.activeElement===root.ownerDocument.body||owner.contains(root.ownerDocument.activeElement))){
   const matched=Array.from(owner.querySelectorAll<HTMLElement>('[data-wb-focus]')).find(el=>el.dataset.wbFocus===focus);
   if(matched&&!matched.isContentEditable)matched.focus({preventScroll:true});
   if(caret&&(matched?.instanceOf(HTMLInputElement)||matched?.instanceOf(HTMLTextAreaElement))){try{matched.setSelectionRange(caret.start??0,caret.end??caret.start??0,caret.direction??undefined);}catch{void 0;}}
   if(matched?.instanceOf(HTMLTextAreaElement)&&!matched.closest('.wb-detail-editor'))this.records.grow(matched);
  }
  const focused=root.ownerDocument.activeElement;
  if(renderRecordsNow&&!this.plugin.recordPrivacy&&(focused===root.ownerDocument.body||this.shellRecCol?.contains(focused)))this.records.restoreInputFocus();
  const pending=this.session.pendingFocus;this.session.pendingFocus=undefined;
  if(pending){
   const target=Array.from(root.querySelectorAll<HTMLElement>('[data-wb-focus]')).find(el=>el.dataset.wbFocus===pending);
   if(target)target.focus({preventScroll:true});
   else if(incomplete)this.session.pendingFocus=pending;
  }else if(renderTasksNow&&this.session.quickFocusUntil>Date.now()&&(!root.ownerDocument.activeElement||root.ownerDocument.activeElement===root.ownerDocument.body)){
   root.querySelector<HTMLElement>('[data-wb-focus="quick-add"]')?.focus({preventScroll:true});
  }
  if(this.session.message)this.paintToast(this.session.message,this.session.messageTone);
 }

 private renderSeam(studio:HTMLElement,layout:WorkbenchLayout){
  const handle=node('div',studio,'wb-handle');
  handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');
  handle.setAttribute('aria-label',this.plugin.t('splitSeamAria'));
  handle.setAttribute('aria-valuenow',String(Math.round(layout.splitRatio)));
  handle.addEventListener('pointerdown',event=>this.seamDrag(event,studio,handle));
  handle.addEventListener('keydown',event=>this.seamKey(event,studio,handle));
  handle.addEventListener('dblclick',event=>{event.preventDefault();this.resetSeam(studio,handle);});
  return handle;
 }
 private resetSeam(studio:HTMLElement,handle:HTMLElement){
  const layout=this.ensureLayout();layout.splitRatio=DEFAULT_SPLIT;
  studio.style.setProperty('--wb-split-ratio',DEFAULT_SPLIT+'%');
  handle.setAttribute('aria-valuenow',String(DEFAULT_SPLIT));
  this.scheduleLayoutSave();
 }
 private seamDrag(event:PointerEvent,studio:HTMLElement,handle:HTMLElement){
  if(event.button!==0)return;
  const rect=studio.getBoundingClientRect();if(rect.width<=0)return;
  const doc=handle.ownerDocument;const win=doc.defaultView??window;
  const layout=this.ensureLayout();const startX=event.clientX;const startRatio=layout.splitRatio;let last=startRatio;
  event.preventDefault();
  const move=(moveEvent:PointerEvent)=>{
   const delta=((moveEvent.clientX-startX)/rect.width)*100;
   last=clampSplit(startRatio+delta);
   studio.style.setProperty('--wb-split-ratio',last+'%');
   handle.setAttribute('aria-valuenow',String(Math.round(last)));
  };
  const up=()=>{
   win.removeEventListener('pointermove',move);win.removeEventListener('pointerup',up);win.removeEventListener('pointercancel',up);
   doc.body.classList.remove('wb-resizing','wb-resizing-col');this.dragCleanup=undefined;
   layout.splitRatio=last;studio.style.setProperty('--wb-split-ratio',last+'%');
   if(last!==startRatio)this.persistLayout();
  };
  doc.body.classList.add('wb-resizing','wb-resizing-col');
  win.addEventListener('pointermove',move);win.addEventListener('pointerup',up);win.addEventListener('pointercancel',up);
  this.dragCleanup=up;
 }
 private seamKey(event:KeyboardEvent,studio:HTMLElement,handle:HTMLElement){
  if((event.key==='Enter'||event.key==='Home')&&!event.altKey&&!event.ctrlKey&&!event.metaKey){event.preventDefault();this.resetSeam(studio,handle);return;}
  const dir=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0;if(!dir)return;
  event.preventDefault();const layout=this.ensureLayout();
  layout.splitRatio=clampSplit(layout.splitRatio+dir*(event.shiftKey?5:1.5));
  studio.style.setProperty('--wb-split-ratio',layout.splitRatio+'%');
  handle.setAttribute('aria-valuenow',String(Math.round(layout.splitRatio)));
  this.scheduleLayoutSave();
 }
 private watchWidth(){
  let phone=this.featureMenu.phone;
  if(phone||this.contentEl.clientWidth>0){
   this.narrow=phone||this.contentEl.clientWidth<=NARROW_WIDTH;
   const mode=this.ensureLayout().mode;
   if(this.narrow&&(mode==='records'||mode==='tasks'))this.narrowTab=mode;
  }
  if(typeof ResizeObserver==='undefined')return;
  this.resizeObserver=new ResizeObserver(entries=>{
   const width=entries[0]?.contentRect.width??this.contentEl.clientWidth;if(width<=0)return;
   const nextPhone=this.featureMenu.phone;
   const narrow=nextPhone||width<=NARROW_WIDTH;
   const phoneChanged=phone!==nextPhone;
   if(narrow===this.narrow&&!phoneChanged)return;
   phone=nextPhone;
   this.narrow=narrow;
   const mode=this.ensureLayout().mode;
   if(narrow&&(mode==='records'||mode==='tasks'))this.narrowTab=mode;
   void this.render(phoneChanged?['shell','top','records']:['shell','top']);
  });
  this.resizeObserver.observe(this.contentEl);
 }
 openNavigation(){if(!this.featureMenu.isOpen)this.featureMenu.toggle();}
 private navigate(id:NavId){
  switch(id){
   case 'daily':case 'weekly':return this.openDailyReview(id);
   case 'checkin':return quickCheckin(this.plugin);
   case 'triage':return this.openTaskTriage();
   case 'settings':return this.plugin.openSettings();
   case 'studio':return this.plugin.openRecordStudio();
   case 'vault':case 'history':case 'random':case 'highlights':
    return this.records.openReview(id,()=>this.ensureRecordsVisible());
   case 'goals':case 'board':{
    const mode=this.ensureLayout().mode,tab=this.narrowTab;
    const rec=this.shellRecCol?.scrollTop??0,task=this.shellTaskCol?.scrollTop??0;
    const fromRecords=this.narrow?tab==='records':mode==='records';
    this.tasks.navigate(id,fromRecords,()=>{
     this.ensureTasksVisible();
     void this.render(['shell','top','tasks']);
    },async()=>{
     this.narrowTab=tab;this.ensureLayout().mode=mode;this.persistLayout();
     await this.render(['shell','top','tasks']);
     if(this.shellRecCol)this.shellRecCol.scrollTop=rec;
     if(this.shellTaskCol)this.shellTaskCol.scrollTop=task;
    });
   }
  }
 }
 private renderNarrowSwitch(page:HTMLElement){
  const bar=node('nav',page,'wb-narrow-switch');bar.setAttribute('aria-label',this.plugin.t('narrowSwitchAria'));
  for(const [id,label] of [['records',this.plugin.t('modeRecords')],['tasks',this.plugin.t('modeTasks')]] as const){
   const b=button(bar,label,()=>{if(this.narrowTab===id)return;this.narrowTab=id;void this.render(['shell','top']);},'wb-narrow-tab'+(this.narrowTab===id?' is-active':''));
   b.setAttribute('aria-pressed',String(this.narrowTab===id));b.dataset.wbFocus='narrow-'+id;
  }
  return bar;
 }
 private renderPrivacy(right:HTMLElement){
  const privacyBtn=button(right,'',()=>this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy),'wb-icon-button wb-top-privacy wb-privacy-toggle');
  privacyBtn.dataset.wbFocus='record-privacy';
  privacyBtn.addEventListener('mousedown',event=>event.preventDefault());
  syncPrivacyButton(privacyBtn,this.plugin.recordPrivacy,this.plugin);
 }
 private renderDateGroup(left:HTMLElement,now:Date,today:string,records:RecordSnapshot|undefined){
  const t=(key:Parameters<HomePlugin['t']>[0])=>this.plugin.t(key);
  const dateText=formatTopDate(now,this.plugin.resolvedLocale());
  const dateGroup=node('div',left,'wb-date-group');
  const daily=button(dateGroup,'',()=>this.plugin.openDaily(),'wb-today-btn');
  icon(daily,'calendar-days');node('span',daily,'wb-today-label',this.featureMenu.phone?(this.plugin.resolvedLocale()==='zh'?'今日日记':'Today'):dateText);
  daily.dataset.wbFocus='daily';setTooltip(daily,t('topDailyTooltip').replace('{date}',dateText));
  const dailyMore=node('button',dateGroup,'wb-icon-button wb-daily-more');dailyMore.type='button';dailyMore.dataset.wbFocus='daily-more';dailyMore.setAttribute('aria-haspopup','dialog');dailyMore.setAttribute('aria-expanded','false');dailyMore.setAttribute('aria-label',t('topDailyPickerLabel'));icon(dailyMore,'chevron-down');
  const noteDates=new Set<string>(records?.dates??(records?.items??[]).map(item=>item.date));
  dailyMore.addEventListener('click',()=>{
   this.dailyPicker.toggle({host:this.shellPage!,anchor:dailyMore,today,noteDates,onPick:date=>this.plugin.openDaily(date)});
  });
 }
 private renderTop(top:HTMLElement,now:Date,today:string,records:RecordSnapshot|undefined,pulseItems:readonly WorkbenchRecord[],layout:WorkbenchLayout){
  const t=(key:Parameters<HomePlugin['t']>[0])=>this.plugin.t(key);
  if(this.narrow&&this.featureMenu.phone){
   const bar=this.renderNarrowSwitch(top);
   this.featureMenu.renderPins(bar);
   const recordsActive=this.narrowTab==='records';
   const action=button(bar,'',()=>{
    if(recordsActive)this.records.focusSearch();
    else this.plugin.actions.get('capture')?.action();
   },'wb-icon-button wb-phone-action');
   icon(action,recordsActive?'search':'pencil');
   action.dataset.wbFocus=recordsActive?'records-search-toggle':'capture';
   action.setAttribute('aria-label',recordsActive?(this.plugin.resolvedLocale()==='zh'?'搜索记录':'Search records'):t('quickCapture'));
   this.renderPrivacy(bar);
   this.featureMenu.renderTrigger(bar);
   return;
  }
  const left=node('div',top,'wb-top-left');
  this.renderDateGroup(left,now,today,records);

  const todayRecs=(records?.items??[]).filter(item=>item.date===today&&this.plugin.data.allowed(item.path)).length;
  const summary=dailyTaskSummary([...pulseItems],today);
  const done=summary.completed.length;
  const total=done+summary.focus.length;
  const pulse=node('div',left,'wb-pulse');
  pulse.setAttribute('role','group');pulse.setAttribute('aria-label',t('topPulseAria'));
  const pulseButton=(kind:'records'|'doing'|'completed',iconName:string,prefix:string,value:string,label:string,pressed:boolean,emphasis=false)=>{
   const control=button(pulse,'',()=>this.togglePulse(kind),'wb-pulse-item'+(emphasis?' is-doing':''));
   icon(control,iconName);
   node('span',control,'wb-pulse-label',prefix);
   node('span',control,'wb-pulse-num',value);
   control.dataset.wbFocus='pulse-'+kind;
   control.setAttribute('aria-pressed',String(pressed));
   control.setAttribute('aria-label',label);
  };
  const todayRecords=this.records.recordRange==='today';
  const doingOnly=this.tasks.pulseActive('doing');
  const completedOnly=this.tasks.pulseActive('completed');
  pulseButton('records','pen-line',t('topPulseLogged'),String(todayRecs),t('topPulseLoggedLabel').replace('{n}',String(todayRecs)).replace('{action}',t(todayRecords?'topPulseLoggedShowAll':'topPulseLoggedTodayOnly')),todayRecords);
  pulseButton('doing','play',t('topPulseDoing'),String(summary.doing),t('topPulseDoingLabel').replace('{n}',String(summary.doing)).replace('{action}',t(doingOnly?'topPulseDoingShowPending':'topPulseDoingShowOnly')),doingOnly,summary.doing>0);
  pulseButton('completed','check-circle-2',t('topPulseDone'),done+'/'+total,t('topPulseDoneLabel').replace('{d}',String(done)).replace('{t}',String(total)).replace('{action}',t(completedOnly?'topPulseDoneReturnFocus':'topPulseDoneViewCompleted')),completedOnly);

  const center=node('div',top,'wb-mode-switch');center.setAttribute('role','group');center.setAttribute('aria-label',t('topModeSwitchAria'));
  const modeText:Record<WorkspaceMode,string>={dual:t('modeDual'),records:t('modeRecords'),tasks:t('modeTasks')};
  for(const mode of MODES){
   const active=layout.mode===mode;
   const item=button(center,modeText[mode]||MODE_LABELS[mode],()=>this.setMode(mode),'wb-mode-btn'+(active?' is-active':''));
   item.dataset.wbFocus='mode-'+mode;item.setAttribute('aria-pressed',String(active));
  }

  const right=node('div',top,'wb-top-right');
  this.featureMenu.renderPins(right);this.featureMenu.renderTrigger(right);
  const review=button(right,'',()=>this.openDailyReview('daily'),'wb-quiet wb-labeled wb-top-review');
  icon(review,'calendar-check-2');node('span',review,'wb-label-text',this.plugin.resolvedLocale()==='zh'?'收口':'Wrap up');review.setAttribute('aria-label',t('dailyReview'));if(!Platform.isMobile)setTooltip(review,t('dailyReview')+' · '+t('topReviewDesc').replace('{label}',t('weeklyReview')));review.dataset.wbFocus='daily-review';
  review.addEventListener('contextmenu',event=>{event.preventDefault();this.openDailyReview('weekly');});
  const captureAction=this.plugin.actions.get('capture');
  if(captureAction&&(layout.mode==='tasks'||(this.narrow&&this.narrowTab==='tasks'))){
   const recall=button(right,'',()=>captureAction.action(),'wb-quiet wb-labeled');
   icon(recall,'pencil');node('span',recall,'wb-label-text',t('quickCapture'));
   recall.setAttribute('aria-label',t('quickCapture'));recall.dataset.wbFocus='capture';
  }
  this.renderPrivacy(right);
  const shortcutsBtn=button(right,'',()=>this.openShortcuts(),'wb-icon-button wb-top-shortcuts');
  icon(shortcutsBtn,'keyboard');shortcutsBtn.setAttribute('aria-label',t('topShortcutsLabel'));shortcutsBtn.dataset.wbFocus='shortcuts';
 }
 private addTask(draft?:TaskDraft){
  const list=draft?.list||this.tasks.addDestination;
  new AddModal(this.plugin,list,draft,info=>{
   if(info.goalPath){
    const message=this.plugin.t('goalQuickAdded').replace('{title}',info.list).replace('{task}',info.title||'未命名任务');
    this.session.undoAction={label:'撤销',run:info.undo};
    this.session.flash(message,'ok',undefined,true);
    this.session.announce(message);
    void this.render(['top','tasks']);
    return;
   }
   this.tasks.created(info.id,info.list,info.title||'未命名任务');
   this.session.undoAction={label:'撤销',run:info.undo};
   this.session.flash(this.session.message,'ok',undefined,true);
  },draft?.focused??this.tasks.addingFocused).open();
 }
 private renderOnboarding(page:HTMLElement,records:RecordSnapshot|undefined,snapshot:WorkbenchSnapshot|undefined,error:string){
  if(this.plugin.settings.onboardingDismissed)return;
  const daily=coreDailyConfig(this.plugin.app,this.plugin.settings.dailySource);
  const dailyUsable=!!daily&&(!daily.folder.path||this.plugin.data.allowed(daily.folder.path))&&(!daily.template||this.plugin.data.allowed(daily.template.path));
  const emptyVault=(records?.items.length??0)===0&&(snapshot?.items.length??0)===0;
  const sandbox=this.plugin.settings.onboardingSandbox;
  if(dailyUsable&&!error&&!emptyVault&&!sandbox&&!this.onboardingActive)return;
  if(emptyVault||sandbox)this.onboardingActive=true;
  const compact=this.featureMenu.phone&&dailyUsable&&!error&&!sandbox;
  const card=node('section',page,'wb-onboarding');
  card.setAttribute('aria-label',this.plugin.t('onboardingTitle'));
  const head=node('div',card,'wb-onboarding-head');
  const titleWrap=node('div',head,'wb-onboarding-title-wrap');
  icon(titleWrap,'sparkles');
  if(compact){
   const expand=button(titleWrap,this.plugin.t('onboardingTitle'),()=>{
    const collapsed=card.classList.toggle('is-compact');
    expand.setAttribute('aria-expanded',String(!collapsed));
   },'wb-text-button');
   icon(expand,'chevron-down');expand.setAttribute('aria-expanded','false');
   card.classList.add('is-compact');
  }else node('span',titleWrap,'wb-label',this.plugin.t('onboardingTitle'));
  node('span',titleWrap,'wb-hint',this.plugin.t('onboardingLead'));
  const dismiss=button(head,this.plugin.t('onboardingDismiss'),()=>{
   this.plugin.settings.onboardingDismissed=true;
   this.onboardingActive=false;
   void this.plugin.save();
  },'wb-text-button');
  dismiss.dataset.wbFocus='onboarding-dismiss';

  if(!dailyUsable||error){
   const openParen=this.plugin.resolvedLocale()==='zh'?'（':' (';
   const closeParen=this.plugin.resolvedLocale()==='zh'?'）':')';
   const steps=node('div',card,'wb-onboarding-steps');
   const s1=node('div',steps,'wb-onboarding-step'+(dailyUsable?' is-done':''));
   icon(s1,dailyUsable?'check-circle-2':'circle');
   const folderLabel=daily?daily.folder.path||this.plugin.t('vaultRoot'):'';
   node('span',s1,'',daily?(dailyUsable?this.plugin.t('onboardingStepDaily')+openParen+folderLabel+closeParen:this.plugin.t('onboardingExcluded').replace('{folder}',folderLabel)):this.plugin.t('onboardingStepDaily'));
   if(!daily)button(s1,this.plugin.t('onboardingOpenDaily'),()=>openObsidianSettings(this.plugin.app,'daily-notes'),'wb-text-button');
   else if(!dailyUsable)button(s1,this.plugin.t('onboardingCheckExclude'),()=>this.plugin.openSettings(),'wb-text-button');
   const s2=node('div',steps,'wb-onboarding-step is-done');
   icon(s2,'check-circle-2');
   node('span',s2,'',this.plugin.t('onboardingStepSections')+openParen+'## '+this.plugin.settings.sections.records+' / ## '+this.plugin.settings.sections.workbench+closeParen);
   button(s2,this.plugin.t('onboardingOpenSettings'),()=>this.plugin.openSettings(),'wb-text-button');
  }

  const hasRecord=(records?.items.length??0)>0;
  const hasAnnotation=!!records?.items.some(row=>row.text.includes('<!-- wb:quote')||/^>\s+/m.test(row.text)&&/^\[\[[^\]\r\n]+#/.test(row.text.trim()));
  const hasTask=(snapshot?.items.length??0)>0;
  const hasGoal=(this.goalsCache?.length??0)>0;
  const checklist=node('div',card,'wb-onboarding-checklist');

  const c1=node('div',checklist,'wb-onboarding-step'+(hasRecord?' is-done':''));
  icon(c1,hasRecord?'check-circle-2':'circle');
  node('span',c1,'',this.plugin.t('onboardingCheck1'));
  if(!hasRecord){
   const goRec=button(c1,this.plugin.t('onboardingGoCapture'),()=>{
    this.ensureRecordsVisible();
    const input=this.contentEl.querySelector<HTMLElement>('[data-wb-focus="capture-input"]');
    input?.focus();
   },'wb-text-button');
   goRec.dataset.wbFocus='onboarding-go-capture';
  }

  const c2=node('div',checklist,'wb-onboarding-step'+(hasTask||hasAnnotation?' is-done':''));
  icon(c2,hasTask||hasAnnotation?'check-circle-2':'circle');
  node('span',c2,'',this.plugin.t('onboardingCheck2'));
  const goSide=button(c2,this.plugin.t('onboardingGoSidebar'),()=>void this.plugin.openRecordSidebar(),'wb-text-button');
  goSide.dataset.wbFocus='onboarding-go-sidebar';

  const step3Done=this.plugin.onboardingSharedPreviewed||hasGoal;
  const c3=node('div',checklist,'wb-onboarding-step'+(step3Done?' is-done':''));
  icon(c3,step3Done?'check-circle-2':'circle');
  node('span',c3,'',this.plugin.t('onboardingCheck3'));
  const goShare=button(c3,this.plugin.t('onboardingGoShare'),()=>{
   const sample=shareContent(
    this.plugin.resolvedLocale()==='zh'
     ?'# 把每一天，过成一条线\n\n> 好工具不会抢走你的注意力，而是让散落的想法顺着同一天流成一条线。\n\n写下此刻，再让它自然长成任务、批注和回顾。'
     :'# Turn each day into one line\n\n> Good tools never steal your focus; they let scattered thoughts flow through the same day.\n\nCapture now, then let ideas grow into tasks, annotations, and reviews.',
    {title:this.plugin.resolvedLocale()==='zh'?'把每一天，过成一条线':'One continuous daily flow'}
   );
   openCustomShare(this.plugin,{
    path:'',
    title:sample.title,
    blocks:sample.blocks,
    annotation:false,
    recordSensitive:false,
   });
  },'wb-text-button');
  goShare.dataset.wbFocus='onboarding-go-share';
  const goGoals=button(c3,this.plugin.t('onboardingGoGoals'),()=>void this.plugin.openLongTermGoals(),'wb-text-button');
  goGoals.dataset.wbFocus='onboarding-go-goals';

  const bar=node('div',card,'wb-onboarding-sandbox');
  if(!sandbox){
   node('span',bar,'wb-hint',this.plugin.t('onboardingSandboxLabel').replace('{folder}',SANDBOX_DEFAULT_FOLDER));
   const createBtn=button(bar,this.plugin.t('onboardingSandboxCreate'),()=>{
    new ProposalModal(this.plugin,{
     title:this.plugin.t('onboardingSandboxConfirmTitle'),
     body:this.plugin.t('onboardingSandboxConfirmBody').replace('{folder}',SANDBOX_DEFAULT_FOLDER),
     confirm:this.plugin.t('onboardingSandboxConfirmBtn'),
     onConfirm:async()=>{
      if(this.sandboxBusy)return;
      this.sandboxBusy=true;
      try{
       const today=calendarDate(localCalendar(this.plugin.capture.environment.now()));
       const created=await createOnboardingSandbox({
        data:this.plugin.data,
        records:this.plugin.records,
        settings:this.plugin.settings,
        today,
       });
       this.plugin.settings.onboardingSandbox=created.state;
       this.onboardingActive=true;
       await this.plugin.save();
       this.notify(this.plugin.t('onboardingSandboxCreated'));
      }catch(caught){
       this.notify(errorText(caught),'error');
      }finally{
       this.sandboxBusy=false;
      }
     },
    }).open();
   },'wb-primary');
   createBtn.disabled=!dailyUsable||!!error||this.sandboxBusy;
   createBtn.dataset.wbFocus='onboarding-sandbox-create';
  }else{
   node('span',bar,'wb-hint',this.plugin.t('onboardingSandboxLabel').replace('{folder}',sandbox.folder));
   const acts=node('div',bar,'wb-onboarding-sandbox-actions');
   const article=sandbox.files[0]?.path;
   if(article){
    const openArt=button(acts,this.plugin.t('onboardingSandboxOpenArticle'),()=>void this.plugin.openTarget({kind:'note',path:article}),'wb-text-button');
    openArt.dataset.wbFocus='onboarding-sandbox-article';
   }
   if(sandbox.goalPath){
    const openGoal=button(acts,this.plugin.t('onboardingSandboxOpenGoal'),()=>void this.plugin.openTarget({kind:'note',path:sandbox.goalPath!}),'wb-text-button');
    openGoal.dataset.wbFocus='onboarding-sandbox-goal';
   }
   const cleanBtn=button(acts,this.plugin.t('onboardingSandboxClean'),async()=>{
    if(this.sandboxBusy)return;
    this.sandboxBusy=true;
    cleanBtn.disabled=true;
    try{
     const res=await cleanupOnboardingSandbox({
      data:this.plugin.data,
      records:this.plugin.records,
      settings:this.plugin.settings,
      state:sandbox,
     });
     delete this.plugin.settings.onboardingSandbox;
     await this.plugin.save();
     const parts:string[]=[];
     if(res.deleted.length)parts.push(this.plugin.t('onboardingSandboxCleaned').replace('{n}',String(res.deleted.length)));
     if(res.preserved.length){
      const names=res.preserved.map(item=>item.path.split('/').pop()||item.path).join('、');
      parts.push(this.plugin.t('onboardingSandboxPreserved').replace('{n}',String(res.preserved.length)).replace('{names}',names));
     }
     this.notify(parts.join('；')||this.plugin.t('onboardingSandboxCleaned').replace('{n}','0'),res.preserved.length?'error':'ok');
    }catch(caught){
     this.notify(errorText(caught),'error');
    }finally{
     this.sandboxBusy=false;
     if(cleanBtn.isConnected)cleanBtn.disabled=false;
    }
   },'wb-danger');
   cleanBtn.disabled=this.sandboxBusy;
   cleanBtn.dataset.wbFocus='onboarding-sandbox-clean';
  }
 }
 openDailyReview(mode:ReviewModalMode='daily',anchorDate?:string){
  if(this.dailyReview)return;
  const modalUndos:UndoEntry[]=[];
  this.dailyReview=new DailyReviewModal(this.plugin,{
   returnWeekly:anchor=>this.openDailyReview('weekly',anchor),
   openGoal:goal=>{
    this.ensureTasksVisible();
    this.tasks.selectGoal(goal.path,goal.status!=='active','goal-switch');
    void this.render(['shell','top','tasks']);
   },
   promote:async record=>{
    const prev=this.session.peekUndo();
    const ok=await this.records.promote(record,false,false);
    const next=this.session.peekUndo();
    if(ok&&next&&next!==prev)modalUndos.push(next);
    return ok;
   },
   openTriage:()=>this.openTaskTriage(),
   rememberUndo:undo=>{
    this.session.undoAction={label:'撤销',run:undo};
    const entry=this.session.peekUndo();
    if(entry)modalUndos.push(entry);
    this.session.flash('已更新待收尾任务','ok',undefined,true);
    void this.render();
   },
   undo:async()=>{
    const entry=modalUndos.at(-1);
    if(!entry)throw Error('没有可撤销的操作。');
    try{await entry.run();modalUndos.pop();this.session.removeUndo(entry);this.session.flash('已撤销');this.session.announce('已撤销');}
    finally{await this.render();}
   },
   closed:()=>{
    modalUndos.length=0;
    this.dailyReview=undefined;
    const trigger=this.contentEl.querySelector<HTMLElement>('[data-wb-focus="daily-review"]');
    trigger?.focus({preventScroll:true});
   },
  },mode,anchorDate);
  this.dailyReview.open();
 }
 openTaskTriage(){
  if(this.taskTriage)return;
  const modalUndos:UndoEntry[]=[];
  this.taskTriage=new TaskTriageModal(this.plugin,{
   rememberUndo:undo=>{
    this.session.undoAction={label:'撤销',run:undo};
    const entry=this.session.peekUndo();
    if(entry)modalUndos.push(entry);
    this.session.flash('已处理静置任务','ok',undefined,true);
    void this.render(['top','tasks']);
   },
   undo:async()=>{
    const entry=modalUndos.pop();
    if(!entry)throw Error('没有可撤销的操作。');
    this.session.removeUndo(entry);
    try{await entry.run();this.session.flash('已撤销');this.session.announce('已撤销');}
    finally{await this.render(['top','tasks']);}
   },
   closed:()=>{
    modalUndos.length=0;
    this.taskTriage=undefined;
    void this.render(['top','tasks']);
   },
  });
  this.taskTriage.open();
 }
 async openRecordReview(mode:'history'|'random'|'highlights'='random'){
  this.ensureRecordsVisible();
  await this.render();
  this.records.openReview(mode);
 }
 openAgentTaskReview(drafts:readonly AgentTaskDraft[]){
  if(this.agentTasks)throw Error('请先处理当前的任务草稿。');
  this.agentTasks=new AgentTaskReviewModal(this.plugin,drafts,(count,undo)=>{
   this.ensureTasksVisible();
   const message='已写入 '+count+' 项任务';
   this.session.undoAction={label:'撤销',run:undo};
   this.session.flash(message,'ok',undefined,true);this.session.announce(message);
   void this.render();
  },()=>{this.agentTasks=undefined;});
  this.agentTasks.open();
 }
 async stageAgentRecord(text:string){
  this.ensureRecordsVisible();
  await this.records.stageAgentDraft(text);
 }
 afterListedAdd(info:{list:string;title:string}){
  this.tasks.taskScope={scope:'list',list:info.list};this.session.message='已创建到「'+info.list+'」：'+(info.title||'未命名任务');this.session.pendingFocus='quick-add';this.plugin.refresh();void this.render();
 }
 afterBatchAdd(info:{list:string;goalPath?:string;ids:string[];total:number;undo:()=>Promise<void>}){
  const message=info.goalPath
   ?this.plugin.t('goalBatchAdded').replace('{title}',info.list).replace('{n}',String(info.total))
   :`已批量添加 ${info.total} 条任务`;
  if(!info.goalPath)this.tasks.taskScope={scope:'list',list:info.list};
  this.session.undoAction={label:'撤销',run:info.undo};
  this.session.flash(message,'ok',undefined,true);
  this.session.announce(message);
  this.session.pendingFocus='quick-add';
  this.plugin.refresh();
  void this.render();
 }
 async focusTask(kind:'search'|'today'){
  this.ensureTasksVisible();
  if(kind==='today')this.tasks.taskScope={scope:'smart',smart:'today'};
  else this.tasks.searchOpen[this.tasks.scopeKey]=true;
  this.session.pendingFocus=kind==='search'?'search':'smart-due';
  await this.render();
 }
}

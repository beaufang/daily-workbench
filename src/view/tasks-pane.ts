import { statusSlot } from '../workbench/status-slot';
import { navigationPrefs } from '../navigation';
import { Component, MarkdownRenderer, Menu, Notice, Platform, Scope, setTooltip } from 'obsidian';
import { calendarDate, localCalendar } from '../capture-service';
import type HomePlugin from '../main';
import { demoteEmbeds } from '../record-render';
import type { RecordEntry } from '../record-service';
import { normalizeTag } from '../markdown-tokens';
import { hardenRendered, inlinePreview, markHits } from '../render-safe';
import { readLists, visibleLists } from '../workbench/lists';
import { dueDisplay, formatSpentDuration, priorities, scheduledDisplay, shortDate } from '../workbench/metadata';
import { ancestorTrail, dailyTaskSummary, focusBoardRows, queryRecords, smartRows, splitCompleted, splitStates, subtreeDue, taskHasTag, topLevelRows, viewKey, weekStartOf, type SmartKind, type TaskScope } from '../workbench/query';
import { BOARD_GROUPS, emptyQuery, emptyTaskView, TASK_PAGE, type BoardGroup, type CompletedRange, type Priority, type TaskFilterState, type TaskViewState, type WorkbenchQuery } from '../task-view-settings';
import { BOARD_GROUP_LABELS } from '../workbench/layout';
import { GOAL_TASK_SECTION, subtreeProgress, subtreeSpentMinutes, unresolvedDescendants, type WorkbenchRecord, type WorkbenchSnapshot } from '../workbench/parse';
import { projectGoalTasks, taskKey, type GoalStatus, type LongTermGoal } from '../workbench/long-term-goals';
import { activeElapsedMs, clampCountdownMinutes, convertFocusToGoalMetric, DEFAULT_COUNTDOWN_MINUTES, displayClock, FOCUS_PRESETS, focusMinutes, focusProgressRatio, focusTaskKey, MAX_COUNTDOWN_MINUTES, MAX_MANUAL_SPENT_MINUTES, MIN_COUNTDOWN_MINUTES, needsSpentConfirm, pendingSpentDelta, SETTLE_MIN_MS, shouldSettleOnStop, type FocusState } from '../workbench/focus-timer';
import { currentCheckin, type ProgressKind } from '../workbench/goal-checkins';
import type { WorkbenchService } from '../workbench/service';
import { maxRelativeDepth } from '../workbench/structure';
import { descendants, scopedDescendants, sortSubtasks, walk } from '../workbench/tree';
import { applyTaskBatch } from '../workbench/batch';
import { formatTaskCopyText, type TaskCopyFormat } from '../workbench/copy';
import { applyTaskTagEdits, collectScopeTags, taskTags, type TaskTagCount } from '../workbench/tags';
import { parseQuickTask, scheduleColumns, taskScheduleBucket } from '../workbench/scheduling';
import { formatRecurrenceLabel, parseRecurrenceRule } from '../workbench/recurrence';
import { staleTasks, taskAgeDays, taskOriginDate } from '../workbench/triage';
import { completeVaultTask, scanVaultTasks } from '../workbench/vault-tasks';
import { coreDailyConfig } from '../features/capture';
import { accessibleName, button, copyText, docId, errorText, icon, isNodeTarget, modKey, neighborKey, node, recoveryNotice, ringStep, showMenuAt, staleItems } from './dom';
import { DeleteModal, ProposalModal } from './modals/confirm';
import { DetailModal } from './modals/task-detail';
import { AddModal, type TaskDraft } from './modals/task-add';
import { BatchAddModal } from './modals/task-batch-add';
import { TaskTagModal } from './modals/task-tags';
import { GoalRecoveryModal } from './modals/goal-recovery';
import { GoalNameModal } from './modals/goal-name';
import { GoalPanel, type GoalPanelHost } from './goal-panel';
import { GoalFolderPickerModal } from './modals/pickers';
import type { ViewSession } from './session';
import { addSubmenuItem, taskCaptureMenu, attachLinkTitlePaste, attachQuickTaskSuggest, attachTaskFormatKeys, canHostChildren, fillTaskCopyMenu, openSource, showMoveMenu, showTaskCopyMenu, showTaskDueMenu, showTaskPriorityMenu, showTaskRecurrenceMenu, showTaskScheduledMenu, structureReason, type QuickTaskParentOption } from './task-parts';
import { TaskHoverCard } from './task-hover-card';
import { DeferredSave } from './deferred-save';
import { FlashText } from './flash';

interface TasksShell extends Omit<GoalPanelHost,'addGoalTask'|'batchAddGoalTasks'> {
 contentEl:HTMLElement;
 viewId:string;
 scheduleSearchRender():void;
 switchView(scope:TaskScope,focus:string):void;
 addTask(draft?:TaskDraft):void;
 openTagSearch(tag:string):void;
 logProgress(row:WorkbenchRecord,kind:ProgressKind,focusMinutes?:number,extraText?:string):Promise<boolean>|void;
 renderRelatedRecords(host:HTMLElement,row:WorkbenchRecord,open:(record:RecordEntry)=>void):void;
 getBoardGroup():BoardGroup;
 setBoardGroup(group:BoardGroup):void;
 isWideTasks():boolean;
 toggleWideTasks():void;
 openTriage?():void;
 activeRecordDate?():string|undefined;
 promoteRecordDrop?(recordId:string,overrides?:{list?:string;due?:string;state?:'pending'|'doing';priority?:Priority}):Promise<void>;
}
type BatchState=TaskFilterState;
const STATE_LABELS:Record<TaskFilterState,string>={active:'未完成',doing:'仅进行中',done:'已完成',abandoned:'已取消',paused:'已暂停'};
const SORT_LABELS:Record<WorkbenchQuery['sort'],string>={source:'按记录日期',manual:'按原日记顺序',completed:'按完成日期',due:'按截止日期',priority:'按优先级',title:'按名称'};
const DATE_LABELS:Record<WorkbenchQuery['date'],string>={all:'全部日期',overdue:'已逾期',dated:'有日期',undated:'无日期'};
const PRIORITY_SHORT:Record<Priority,string>={highest:'最高',high:'高',medium:'中',normal:'无',low:'低',lowest:'最低'};
interface BatchView{list:HTMLElement;bar:HTMLElement;count:HTMLElement;selectAll:HTMLButtonElement;actions:HTMLElement;progress:HTMLElement;state:BatchState}
interface QuickDefaults {list?:string;priority?:Priority;due?:string;scheduled?:string;focused?:boolean;pinned?:boolean;state?:'pending'|'doing';recurrence?:string}
interface QuickDraft {title:string;due:string;scheduled?:string;priority:Priority;parentId?:string;goalPath?:string}
interface BoardColumn{key:string;title:string;tone:string;rows:WorkbenchRecord[];addDefaults:QuickDefaults}

function insertMetaSeparators(metadata:HTMLElement){
 if(!metadata.childElementCount){metadata.remove();return;}
 const doc=metadata.ownerDocument;
 for(const item of Array.from(metadata.children).slice(1)){
  const sep=doc.defaultView!.createSpan('wb-meta-sep');
  sep.setAttribute('aria-hidden','true');sep.textContent='·';item.before(sep);
 }
}

export class TasksPane {
 private dailyScope:TaskScope={scope:'smart',smart:'focus'};
 get taskScope(){return this.dailyScope;}
 set taskScope(scope:TaskScope){
  if(this.goalsOpen)this.leaveGoals();
  this.dailyScope=scope;
 }
 goalsOpen=false;
 private goalSelection?:string;
 private archivedGoals=false;
 private activeGoal?:LongTermGoal;
 private goalSource?:WorkbenchService;
 private goalDisplay:'list'|'board'='list';
 private goalsCache:LongTermGoal[]=[];
 private readonly goalPanel:GoalPanel;
 private goalFilterText='';
 private goalFilterComposing=false;
 private goalFilterTimer?:number;
 private unsubscribeFocusTick?:()=>void;
 private focusImmersive=false;
 private pendingFocusSwitch?:WorkbenchRecord;
 private overviewScroll=0;
 private resumeLastGoal=false;
 get scopeKey(){return this.goalSelection?'goal:'+this.goalSelection:viewKey(this.taskScope);}
 private get focusAction(){return this.goalsOpen?'标记关注':'加入今日聚焦';}
 private isPhoneGoalPinned(){
  const phone=Platform.isPhone||!!this.shell.contentEl.closest('.is-phone');
  return phone&&navigationPrefs(this.plugin.settings.navigation).pins[0]==='goals';
 }
 private get originLabel(){return this.goalsOpen?'原笔记':'原日记';}
 private originOf(row?:WorkbenchRecord){return this.goalsOpen||row?.goalPath?'原笔记':'原日记';}
 private openProjectedGoal(row:WorkbenchRecord){if(row.goalPath)this.selectGoal(row.goalPath,false,'title-'+row.id);}
 private get goalReadOnly(){return !!this.activeGoal&&this.activeGoal.status!=='active';}
 private sourceFor(row:WorkbenchRecord){
  if(this.goalSource?.goal?.path===row.path)return this.goalSource;
  return this.plugin.goals.owns(row.path)?this.plugin.goalTasks(row.path):this.plugin.workbench;
 }
 private get taskSource(){return this.goalSource??this.plugin.workbench;}
 detail?:DetailModal;
 private quickTarget='';
 private dailyDraft:QuickDraft={title:'',due:'',priority:'normal'};
 private goalDrafts=new Map<string,QuickDraft>();
 private get quickDraft(){
  if(!this.goalSelection)return this.dailyDraft;
  let draft=this.goalDrafts.get(this.goalSelection);
  if(!draft){draft={title:'',due:'',priority:'normal'};this.goalDrafts.set(this.goalSelection,draft);}
  return draft;
 }
 private set quickDraft(draft:QuickDraft){
  if(this.goalSelection)this.goalDrafts.set(this.goalSelection,draft);
  else this.dailyDraft=draft;
 }
 private createdReceipt?:{id:string;list:string};
 private justAddedId?:string;
 private justAddedTimer?:number;
 private readonly receiptFlash=new FlashText(0);
 private detailObserver?:ResizeObserver;
 private detailScope?:Scope;
 private detailReturnId?:string;
 private renderAbort?:AbortController;
 private boardAddCol?:string;
 private boardDrafts=new Map<string,string>();
 private boardDragId?:string;
 private taskDragId?:string;
 private dailyDisplay:'list'|'board'='list';
 private get viewDisplay(){return this.goalsOpen?this.goalDisplay:this.dailyDisplay;}
 private set viewDisplay(value:'list'|'board'){if(this.goalsOpen)this.goalDisplay=value;else this.dailyDisplay=value;}
 applyScope(value:TaskScope){
  if(value.scope==='smart'&&value.smart==='board'){this.taskScope={scope:'smart',smart:'all'};this.viewDisplay='board';}
  else{this.taskScope=value;this.viewDisplay='list';}
 }
 private filterPopup?:HTMLElement;
 private filterAnchor?:HTMLElement;
 private filterClean?:()=>void;
 private readonly hoverCard:TaskHoverCard;
 get addDestination(){return this.quickTarget||this.taskScope.list||visibleLists(readLists(this.plugin.settings))[0]?.name||'工作';}
 get addingFocused(){return !this.goalsOpen&&this.taskScope.scope==='smart'&&this.taskScope.smart==='focus';}
 created(id:string,list:string,title:string){this.quickDraft={title:'',due:'',priority:'normal'};this.createdReceipt={id,list};this.receiptFlash.set(id);this.highlightAdded(id);this.session.message='已创建到「'+list+'」：'+title;this.session.announce(this.session.message);}
 highlightAdded(id:string){
  this.justAddedId=id;window.clearTimeout(this.justAddedTimer);
  this.justAddedTimer=window.setTimeout(()=>{this.justAddedTimer=undefined;this.justAddedId=undefined;this.shell.contentEl.querySelectorAll('.wb-item.is-just-added,.wb-subtask.is-just-added,.wb-kcard.is-just-added').forEach(el=>el.classList.remove('is-just-added'));},2200);
 }
 taskViews=new Map<string,TaskViewState>();
 taskRender?:Component;
 snapshotCache?:WorkbenchSnapshot;
 renderCache=new Map<string,HTMLElement>();
 private pendingDetailRow?:WorkbenchRecord;
 filtersOpen:Record<string,boolean|undefined>={};
 searchOpen:Record<string,boolean|undefined>={};
 taskOrder:string[]=[];
 rowIndex=new Map<string,WorkbenchRecord>();
 rowByKey=new Map<string,WorkbenchRecord>();
 findRow(idOrKey:string){return this.rowByKey.get(idOrKey)??this.rowIndex.get(idOrKey);}
 findRowByRecord(row:Pick<WorkbenchRecord,'path'|'id'>){return this.rowByKey.get(taskKey(row))??this.rowIndex.get(row.id);}
 findAncestor(row:WorkbenchRecord,ancestorId:string){return this.rowByKey.get(row.path+'\0'+ancestorId)??this.rowIndex.get(ancestorId);}
 private batch?:BatchView;
 private scopeTags:TaskTagCount[]=[];
 private readonly preferences=new DeferredSave(()=>this.plugin.savePrefs());
 constructor(readonly plugin:HomePlugin,readonly session:ViewSession,readonly shell:TasksShell){
  this.goalPanel=new GoalPanel(plugin,{...shell,addGoalTask:(goal,openModal)=>this.addGoalTask(goal,openModal),batchAddGoalTasks:goal=>this.batchAddGoalTasks(goal)},apply=>{
   if(this.session.batchBusy||this.session.quickAdding||this.session.busy.size)return;
   const change=()=>{this.closeFilterPopup(false);this.dropSelection();apply();void this.shell.render();};
   if(this.detail)this.detail.requestClose(change);else change();
  });
  this.hoverCard=new TaskHoverCard(this.plugin,this.shell.contentEl);
  this.receiptFlash.attach(text=>{if(!text){this.createdReceipt=undefined;this.shell.contentEl.querySelector('.wb-tasks .wb-create-receipt')?.remove();}});
 }
 private activeGoals(){return this.peerGoals(this.goalsCache,false).filter(goal=>goal.status==='active');}
 private activeDraftGoal():LongTermGoal|undefined{
  if(this.goalsOpen||this.quickDraft.parentId||!this.quickDraft.goalPath)return undefined;
  const found=this.activeGoals().find(goal=>goal.path===this.quickDraft.goalPath);
  if(!found)this.quickDraft.goalPath=undefined;
  return found;
 }
 private addGoalTask(goal:LongTermGoal,openModal=false){
  if(goal.status!=='active')return;
  if(!openModal&&!this.goalsOpen&&this.viewDisplay==='list'){
   this.quickDraft.goalPath=goal.path;
   this.quickDraft.parentId=undefined;
   this.session.pendingFocus='quick-add';
   void this.shell.render();
   return;
  }
  const draft:TaskDraft={
   title:'',note:'',source:'',
   modalTitle:this.plugin.t('goalAddTaskTo').replace('{title}',goal.title),
   hint:this.plugin.t('goalQuickTarget').replace('{title}',goal.title),
  };
  new AddModal(this.plugin,GOAL_TASK_SECTION.heading,draft,info=>{
   const message=this.plugin.t('goalQuickAdded').replace('{title}',goal.title).replace('{task}',info.title||'未命名任务');
   this.session.undoAction={label:'撤销',run:info.undo};
   this.session.flash(message,'ok',undefined,true);
   this.session.announce(message);
   void this.shell.render();
  },false,this.plugin.goalTasks(goal.path)).open();
 }
 private batchAddGoalTasks(goal:LongTermGoal){
  if(goal.status!=='active')return;
  new BatchAddModal(this.plugin,{
   list:GOAL_TASK_SECTION.heading,
   goalPath:goal.path,
   source:this.plugin.goalTasks(goal.path),
   modalTitle:this.plugin.t('goalBatchAddTaskTo').replace('{title}',goal.title),
   created:info=>{
    const message=this.plugin.t('goalBatchAdded').replace('{title}',goal.title).replace('{n}',String(info.total));
    if(this.goalsOpen&&this.goalSelection===goal.path&&info.ids[0])this.highlightAdded(info.ids[0]);
    this.session.undoAction={label:'撤销',run:info.undo};
    this.session.flash(message,'ok',undefined,true);
    this.session.announce(message);
    void this.shell.render();
   },
  }).open();
 }
 openBatchAdd(options?:{list?:string;goalPath?:string;focused?:boolean}){
  if(this.goalsOpen&&this.activeGoal){
   if(this.activeGoal.status==='active')this.batchAddGoalTasks(this.activeGoal);
   return;
  }
  const targetList=options?.list||this.addDestination;
  new BatchAddModal(this.plugin,{
   list:targetList,
   goalPath:options?.goalPath,
   focused:options?.focused??this.addingFocused,
   created:info=>{
    if(info.goalPath){
     const message=this.plugin.t('goalBatchAdded').replace('{title}',info.list).replace('{n}',String(info.total));
     this.session.undoAction={label:'撤销',run:info.undo};
     this.session.flash(message,'ok',undefined,true);
     this.session.announce(message);
     void this.shell.render();
     return;
    }
    const message=`已批量添加 ${info.total} 条任务`;
    if(info.ids[0])this.highlightAdded(info.ids[0]);
    this.session.undoAction={label:'撤销',run:info.undo};
    this.session.flash(message,'ok',undefined,true);
    this.session.announce(message);
    void this.shell.render();
   },
  }).open();
 }
 private openBatchSubtaskAdd(row:WorkbenchRecord){
  if(row.depth>=3||row.problem||row.blockedBy)return;
  const childTerm=row.depth===2?'孙任务':'子任务';
  new BatchAddModal(this.plugin,{
   list:row.list,
   parent:row,
   source:this.sourceFor(row),
   created:info=>{
    this.session.collapsedSteps.delete(row.id);
    if(info.ids[0])this.highlightAdded(info.ids[0]);
    this.afterRowChange(row,`已批量添加 ${info.total} 条${childTerm}`,info.undo,'title-'+(info.ids[0]??row.id));
    void this.shell.render();
   },
  }).open();
 }
 private clearFocusTick(){this.unsubscribeFocusTick?.();this.unsubscribeFocusTick=undefined;}
 private clearGoalFilterTimer(){window.clearTimeout(this.goalFilterTimer);this.goalFilterTimer=undefined;}
 private clearSourceSession(){
  this.clearFocusTick();
  this.dropSelection();this.session.clipboard=undefined;this.session.gate=undefined;this.session.echo=undefined;
  this.session.stepAdd=undefined;this.session.rowError=undefined;this.session.crossDrag=undefined;
  this.session.quickError=undefined;this.session.quickFocusUntil=0;this.boardAddCol=undefined;this.boardDragId=undefined;this.taskDragId=undefined;
  this.receiptFlash.clear();this.detailReturnId=undefined;
 }
 private leaveGoals(){
  this.goalPanel.reset();
  this.goalsOpen=false;this.goalSelection=undefined;this.activeGoal=undefined;this.goalSource=undefined;this.resumeLastGoal=false;
  const prev=this.detail;this.detail=undefined;this.pendingDetailRow=undefined;
  if(prev)void prev.flushBeforeDispose();
  this.clearSourceSession();
 }
 private rememberGoal(path?:string){
  if(this.plugin.settings.lastGoalPath===path)return;
  this.plugin.settings.lastGoalPath=path;
  this.preferences.schedule();
 }
 private peerGoals(goals:LongTermGoal[],archived=this.archivedGoals){
  const rows=goals.filter(goal=>archived?goal.status==='completed'||goal.status==='abandoned':goal.status==='active'||goal.status==='invalid');
  rows.sort((a,b)=>(archived?(b.closedOn??'').localeCompare(a.closedOn??''):Number(b.pinned)-Number(a.pinned))||a.title.localeCompare(b.title,'zh-CN'));
  return rows;
 }
 private navReturn?:{label:string;back:()=>void};
 navigate(destination:'board'|'goals',fromRecords:boolean,show:()=>void,restore:()=>Promise<void>){
  if(this.session.batchBusy||this.session.quickAdding||this.session.busy.size)return;
  const apply=()=>{
   const goals=this.goalsOpen,goal=this.goalSelection,archived=this.archivedGoals,display=this.dailyDisplay;
   const scope=this.taskScope;
   const unchanged=destination==='goals'?goals:!goals&&display==='board';
   const back=()=>{
    this.navReturn=undefined;
    this.dailyDisplay=display;
    if(goals)this.selectGoal(goal,archived);
    else this.taskScope=scope;
    void restore();
   };
   if(!this.navReturn&&(fromRecords||!unchanged)){
    const label=fromRecords?'记录':goals?'目标':display==='board'?'看板':scope.scope==='smart'&&scope.smart==='focus'?'今日聚焦':scope.scope==='smart'&&scope.smart==='due'?'排期':'任务';
    this.navReturn={label:this.plugin.resolvedLocale()==='zh'?'返回'+label:'Back',back};
   }
   if(!unchanged){
    if(destination==='goals')this.openGoals();
    else{
     if(goals)this.leaveGoals();
     this.dropSelection();this.dailyDisplay='board';
    }
   }
   show();
  };
  if(this.detail)this.detail.requestClose(apply);else apply();
 }
 openGoals(preferList=false){
  if(!preferList&&this.goalsOpen&&this.goalSelection){
   this.resumeLastGoal=false;
   this.selectGoal(undefined,this.archivedGoals,'long-term-goals');
   return;
  }
  const last=!preferList?this.plugin.settings.lastGoalPath:undefined;
  const cachedActive=last?this.goalsCache.find(item=>item.path===last&&item.status==='active'):undefined;
  if(cachedActive){
   this.resumeLastGoal=false;
   this.selectGoal(cachedActive.path,false,'long-term-goals');
   return;
  }
  this.resumeLastGoal=!preferList&&!!last;
  this.selectGoal(undefined,false,'long-term-goals');
 }
 stepGoal(delta:-1|1):boolean{
  if(!this.goalsOpen||!this.goalSelection)return false;
  const peers=this.peerGoals(this.goalsCache,this.archivedGoals);
  if(peers.length<2)return false;
  const idx=peers.findIndex(item=>item.path===this.goalSelection);
  if(idx<0)return false;
  const next=peers[ringStep(idx,delta>0,peers.length)];
  if(!next||next.path===this.goalSelection)return false;
  this.selectGoal(next.path,this.archivedGoals,'goal-switch');
  return true;
 }
 renameGoal(from:string,to:string){
  const last=this.plugin.settings.lastGoalPath;
  if(last&&(last===from||last.startsWith(from+'/')))this.rememberGoal(to+last.slice(from.length));
  const path=this.goalSelection;
  if(!path||!(path===from||path.startsWith(from+'/')))return;
  const next=to+path.slice(from.length);
  const draft=this.goalDrafts.get(path);
  if(draft){this.goalDrafts.delete(path);this.goalDrafts.set(next,draft);}
  this.detail?.dispose();this.detail=undefined;this.clearSourceSession();
  this.goalSelection=next;this.goalSource=this.plugin.goalTasks(next);
 }
 selectGoal(goal?:string,archived=this.archivedGoals,focus=goal?'goal-back':'long-term-goals'){
  if(this.session.batchBusy||this.session.quickAdding||this.session.busy.size)return;
  const apply=()=>{
   this.closeFilterPopup(false);
   if(this.pendingDetailRow&&this.pendingDetailRow.path!==goal)this.pendingDetailRow=undefined;
   const col=this.shell.contentEl.querySelector<HTMLElement>('.wb-col-tasks');
   if(!this.goalsOpen||this.archivedGoals!==archived)this.overviewScroll=0;
   else if(!this.goalSelection&&goal)this.overviewScroll=col?.scrollTop??0;
   this.goalPanel.reset();
   this.goalsOpen=true;this.goalSelection=goal;this.archivedGoals=archived;
   if(goal)this.resumeLastGoal=false;
   if(goal&&!archived)this.rememberGoal(goal);
   this.activeGoal=undefined;this.goalSource=goal?this.plugin.goalTasks(goal):undefined;
   this.clearSourceSession();
   this.session.pendingFocus=focus;
   void this.shell.render().then(()=>{
    if(col?.isConnected&&this.goalsOpen&&this.goalSelection===goal)col.scrollTop=goal?0:this.overviewScroll;
   });
  };
  if(this.detail)this.detail.requestClose(apply);else apply();
 }
 private openNewGoalModal(){
  new GoalNameModal(this.plugin,(path,archived,created)=>{
   this.goalFilterText='';
   this.selectGoal(path,archived,created?'quick-add':'goal-back');
  }).open();
 }
 private async openGoalTabMenu(anchor:HTMLElement,event?:MouseEvent){
  const goals=await this.plugin.goals.list().catch(()=>this.goalsCache.filter(goal=>this.plugin.goals.owns(goal.path)));
  this.goalsCache=goals;
  const active=this.peerGoals(goals,false);
  const archived=this.peerGoals(goals,true);
  const menu=new Menu();
  if(active.length){
   for(const item of active){
    const count=item.pending?item.pending+' 项待办':item.total?'已完成':'空';
    menu.addItem(entry=>entry.setTitle(item.title+' · '+count).setChecked(this.goalsOpen&&this.goalSelection===item.path).onClick(()=>this.selectGoal(item.path,false,'goal-switch')));
   }
  }else{
   menu.addItem(entry=>entry.setTitle('暂无进行中的目标').setDisabled(true));
  }
  this.goalPanel.quickMenu(menu,active);
  menu.addSeparator();
  menu.addItem(entry=>entry.setTitle('新建目标…').setIcon('plus').onClick(()=>this.openNewGoalModal()));
  menu.addItem(entry=>entry.setTitle('管理全部目标'+(archived.length?'（含 '+archived.length+' 个归档）':'')).setIcon('target').onClick(()=>{this.resumeLastGoal=false;this.selectGoal(undefined,false,'long-term-goals');}));
  showMenuAt(anchor,menu,event);
 }
 private async setGoalStatus(goal:LongTermGoal,status:GoalStatus){
  const apply=async()=>{
   await this.plugin.goals.setStatus(goal,status);
   if(status!=='active'&&this.plugin.settings.lastGoalPath===goal.path)this.rememberGoal(undefined);
   else if(status==='active'&&this.goalSelection===goal.path)this.rememberGoal(goal.path);
   if(this.goalSelection===goal.path)this.archivedGoals=status!=='active';
   else if(!this.goalSelection)this.session.pendingFocus=this.archivedGoals?'goals-active':'goals-archive';
   this.dropSelection();
   this.shell.notify(status==='active'?'已重新开启目标':status==='completed'?'已完成目标':'已废弃目标');
   void this.shell.render();
  };
  if(this.detail)this.detail.requestClose(()=>void apply().catch(error=>this.shell.notify(errorText(error),'error')));
  else await apply();
 }
 private renderGoalBar(parent:HTMLElement,goal:LongTermGoal){
  if(!goal.total)return;
  const pct=Math.round((goal.done/goal.total)*100);
  const wrap=node('div',parent,'wb-goal-progress');
  const track=node('span',wrap,'wb-goal-bar');
  const fill=node('span',track,'wb-goal-bar-fill');
  fill.setCssProps({'--wb-bar':pct+'%'});
  node('span',wrap,'wb-goal-ratio',goal.done+'/'+goal.total);
  setTooltip(wrap,'已完成 '+goal.done+' / '+goal.total+' 项任务（'+pct+'%）');
 }
 private renderGoalList(panel:HTMLElement,goals:LongTermGoal[],error:string,today:string){
  const folder=this.plugin.goals.folder;
  if(error){recoveryNotice(panel,error,{retry:()=>this.shell.render(),settings:()=>this.plugin.openSettings()});return;}
  const chooseFolder=()=>void new GoalFolderPickerModal(this.plugin,path=>{
   void this.plugin.setGoalFolder(path).catch(error=>this.shell.notify(errorText(error),'error'));
  }).load();
  const recoveryButton=(parent:HTMLElement)=>{
   const recover=button(parent,'找回已有目标',()=>new GoalRecoveryModal(this.plugin,archived=>{
    this.goalFilterText='';this.resumeLastGoal=false;this.overviewScroll=0;
    this.selectGoal(undefined,archived,archived?'goals-archive':'goals-active');
   },chooseFolder).open(),'wb-text-button');
   recover.dataset.wbFocus='goal-recover';recover.setAttribute('aria-haspopup','dialog');
  };
  if(!this.plugin.data.allowed(folder)&&!goals.length){
   const empty=node('div',panel,'wb-empty');node('p',empty,'','当前目标目录不可用。');
   const actions=node('div',empty,'wb-empty-actions');
   recoveryButton(actions);
   const choose=button(actions,'选择目录',chooseFolder,'wb-primary');choose.dataset.wbFocus='goal-folder';
   choose.setAttribute('aria-haspopup','dialog');
   return;
  }
  const activeRows=this.peerGoals(goals,false);
  const archivedRows=this.peerGoals(goals,true);
  const tools=node('div',panel,'wb-goal-heading wb-goal-list-head');
  const lead=node('div',tools,'wb-goal-crumb');
  node('h3',lead,'',this.archivedGoals?'归档目标':'长期目标');
  const seg=node('div',lead,'wb-goal-seg');seg.setAttribute('role','group');seg.setAttribute('aria-label','目标状态');
  const activeTab=button(seg,'',()=>{if(this.archivedGoals)this.selectGoal(undefined,false,'goals-active');},'wb-goal-seg-btn'+(!this.archivedGoals?' is-active':''));
  node('span',activeTab,'','进行中');node('span',activeTab,'wb-tab-count',String(activeRows.length));
  activeTab.dataset.wbFocus='goals-active';activeTab.setAttribute('aria-pressed',String(!this.archivedGoals));
  const archiveTab=button(seg,'',()=>{if(!this.archivedGoals)this.selectGoal(undefined,true,'goals-archive');},'wb-goal-seg-btn'+(this.archivedGoals?' is-active':''));
  node('span',archiveTab,'','归档');node('span',archiveTab,'wb-tab-count',String(archivedRows.length));
  archiveTab.dataset.wbFocus='goals-archive';archiveTab.setAttribute('aria-pressed',String(this.archivedGoals));

  const actions=node('div',tools,'wb-goal-actions');
  const choose=button(actions,'',chooseFolder,'wb-icon-button');
  icon(choose,'folder-open');choose.dataset.wbFocus='goal-folder';
  choose.setAttribute('aria-label','选择目标目录');setTooltip(choose,'选择目标目录');
  choose.setAttribute('aria-haspopup','dialog');
  const create=button(actions,'新建目标',()=>this.openNewGoalModal(),'wb-primary');
  create.dataset.wbFocus='goal-create';

  const baseRows=this.archivedGoals?archivedRows:activeRows;
  if(!baseRows.length){
   const empty=node('div',panel,'wb-empty');
   icon(empty,this.archivedGoals?'archive':'target');
   node('p',empty,'',this.archivedGoals?'暂无归档目标。':'暂无进行中的目标。');
   node('p',empty,'wb-hint','当前目录：'+folder);
   const links=node('div',empty,'wb-empty-actions');
   if(!this.archivedGoals)button(links,'＋ 新建目标',()=>this.openNewGoalModal(),'wb-text-button');
   recoveryButton(links);
   return;
  }
  const needle=this.goalFilterText.trim().toLocaleLowerCase();
  if(baseRows.length>=5||needle){
   const filterWrap=node('div',panel,'wb-goal-filter');
   icon(filterWrap,'search');
   const filterInput=node('input',filterWrap,'wb-goal-filter-input');
   filterInput.type='search';filterInput.placeholder='筛选目标…';filterInput.setAttribute('aria-label','筛选目标');
   filterInput.value=this.goalFilterText;filterInput.dataset.wbFocus='goal-list-filter';
   filterInput.addEventListener('compositionstart',()=>{this.goalFilterComposing=true;});
   filterInput.addEventListener('compositionend',()=>{this.goalFilterComposing=false;this.goalFilterText=filterInput.value;this.clearGoalFilterTimer();void this.shell.render();});
   filterInput.addEventListener('input',()=>{
    this.goalFilterText=filterInput.value;
    if(this.goalFilterComposing)return;
    this.clearGoalFilterTimer();
    this.goalFilterTimer=window.setTimeout(()=>{this.goalFilterTimer=undefined;if(!this.goalFilterComposing)void this.shell.render();},180);
   });
   filterInput.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.isComposing&&this.goalFilterText){event.preventDefault();this.clearGoalFilterTimer();this.goalFilterText='';void this.shell.render();}});
  }
  const rows=needle?baseRows.filter(goal=>goal.title.toLocaleLowerCase().includes(needle)):baseRows;
  if(!rows.length){
   const empty=node('div',panel,'wb-empty');
   node('p',empty,'','没有匹配「'+this.goalFilterText.trim()+'」的目标。');
   button(empty,'清除筛选',()=>{this.goalFilterText='';void this.shell.render();},'wb-text-button');
   return;
  }
  const dates=this.goalPanel.progressDates(today);
  const list=node('ul',panel,'wb-goal-list');
  for(const goal of rows){
   const row=node('li',list,'wb-goal-row');
   const pick=button(row,'',()=>this.selectGoal(goal.path,this.archivedGoals,'goal-switch'),'wb-goal-pick');
   pick.dataset.wbGoalPath=goal.path;
   this.goalPanel.overview(pick,row,goal,today,dates.get(goal.path));
   this.renderGoalMenu(row,goal,true);
  }
  recoveryButton(node('div',panel,'wb-goal-recover-link'));
 }
 private openGoalSwitchPopover(anchor:HTMLElement,current:LongTermGoal,goals:LongTermGoal[]){
  const activeRows=this.peerGoals(goals,false);
  const archivedRows=this.peerGoals(goals,true);
  this.openTaskPopup(anchor,'wb-goal-switch-popup','切换目标',popup=>{
   const searchWrap=node('div',popup,'wb-goal-switch-search-wrap');
   icon(searchWrap,'search');
   const input=node('input',searchWrap,'wb-goal-switch-search');
   input.type='search';input.placeholder='搜索或切换目标…';input.setAttribute('aria-label','搜索或切换目标');
   const listHost=node('div',popup,'wb-goal-switch-list');
   let selectedIdx=0;
   let visibleButtons:HTMLButtonElement[]=[];
   const syncActive=()=>{
    visibleButtons.forEach((btn,i)=>btn.classList.toggle('is-highlighted',i===selectedIdx));
    visibleButtons[selectedIdx]?.scrollIntoView({block:'nearest'});
   };
   const paint=(query:string)=>{
    listHost.replaceChildren();
    visibleButtons=[];
    const needle=query.trim().toLocaleLowerCase();
    const match=(item:LongTermGoal)=>!needle||item.title.toLocaleLowerCase().includes(needle);
    const activeMatched=activeRows.filter(match);
    const archivedMatched=archivedRows.filter(match);
    const appendGroup=(label:string,items:LongTermGoal[],archived:boolean)=>{
     if(!items.length)return;
     node('div',listHost,'wb-goal-switch-group',label+' · '+items.length);
     for(const item of items){
      const isCurrent=item.path===current.path;
      const btn=button(listHost,'',()=>{
       this.closeFilterPopup(false);
       if(!isCurrent)this.selectGoal(item.path,archived,'goal-switch');
      },'wb-goal-switch-item'+(isCurrent?' is-current':''));
      btn.dataset.wbGoalPath=item.path;
      const checkSlot=node('span',btn,'wb-goal-switch-check');
      if(isCurrent)icon(checkSlot,'check');
      const info=node('div',btn,'wb-goal-switch-info');
      node('span',info,'wb-goal-switch-name',item.title);
      const sub=item.status==='active'?(item.total?item.done+'/'+item.total+' · ':'')+item.pending+' 项待办':(item.status==='completed'?'已完成':'已废弃')+(item.closedOn?' · '+item.closedOn:'');
      node('span',info,'wb-goal-switch-meta',sub);
      visibleButtons.push(btn);
     }
    };
    appendGroup('进行中',activeMatched,false);
    appendGroup('已归档',archivedMatched,true);
    if(!visibleButtons.length){
     node('p',listHost,'wb-goal-switch-empty','没有匹配的目标');
    }else{
     const curIdx=visibleButtons.findIndex(btn=>btn.classList.contains('is-current'));
     selectedIdx=needle||curIdx<0?0:curIdx;
     syncActive();
    }
   };
   input.addEventListener('input',()=>paint(input.value));
   input.addEventListener('keydown',event=>{
    if(event.isComposing)return;
    if(event.key==='ArrowDown'&&visibleButtons.length){event.preventDefault();selectedIdx=ringStep(selectedIdx,true,visibleButtons.length);syncActive();}
    else if(event.key==='ArrowUp'&&visibleButtons.length){event.preventDefault();selectedIdx=ringStep(selectedIdx,false,visibleButtons.length);syncActive();}
    else if(event.key==='Enter'&&visibleButtons[selectedIdx]){event.preventDefault();visibleButtons[selectedIdx].click();}
   });
   paint('');
   const foot=node('div',popup,'wb-goal-switch-foot');
   const addBtn=button(foot,'',()=>{this.closeFilterPopup(false);this.openNewGoalModal();},'wb-tfp-act');
   icon(addBtn,'plus');node('span',addBtn,'',this.plugin.t('goalCreate'));addBtn.dataset.wbFocus='goal-quick-create';
   const allBtn=button(foot,'',()=>{this.closeFilterPopup(false);this.selectGoal(undefined,this.archivedGoals,'long-term-goals');},'wb-tfp-act');
   icon(allBtn,'layout-list');node('span',allBtn,'','全部目标');
   (input.ownerDocument.defaultView??window).requestAnimationFrame(()=>input.focus({preventScroll:true}));
  },'left');
 }
 private renderGoalHeading(panel:HTMLElement,goal:LongTermGoal,goals:LongTermGoal[],today:string){
  const head=node('div',panel,'wb-goal-heading');
  const crumb=node('div',head,'wb-goal-crumb');
  const back=button(crumb,'',()=>{this.resumeLastGoal=false;this.selectGoal(undefined,this.archivedGoals,'long-term-goals');},'wb-text-button wb-goal-back');
  back.dataset.wbFocus='goal-back';
  icon(back,'chevron-left');
  node('span',back,'','目标');
  const switcher=button(crumb,'',()=>this.openGoalSwitchPopover(switcher,goal,goals),'wb-goal-switch');
  switcher.dataset.wbFocus='goal-switch';
  switcher.setAttribute('aria-haspopup','dialog');switcher.setAttribute('aria-expanded','false');
  switcher.setAttribute('aria-label','切换目标：'+goal.title);
  switcher.setAttribute('aria-description',this.plugin.t('goalSwitchQuick')+' · Alt+[ / Alt+]');
  node('h3',switcher,'',goal.title);
  icon(switcher,'chevron-down');
  this.renderGoalBar(crumb,goal);
  head.dataset.wbGoalStatus=goal.status;
  const actions=node('div',head,'wb-goal-actions');
  this.goalPanel.actions(actions,goal,today);
  if(this.goalReadOnly){
   node('span',actions,'wb-goal-count',goal.status==='invalid'?'状态无效':goal.status==='completed'?'已完成':'已废弃');
   if(goal.status!=='invalid'){
    const reopen=button(actions,'',()=>void this.setGoalStatus(goal,'active').catch(error=>this.shell.notify(errorText(error),'error')),'wb-pill-trigger wb-goal-reopen');
    icon(reopen,'rotate-ccw');node('span',reopen,'','重新开启');
   }
  }
  const openNote=button(actions,'',()=>void this.plugin.openTarget({kind:'note',path:goal.path}),'wb-icon-button');
  icon(openNote,'file-text');openNote.setAttribute('aria-label','打开原笔记');setTooltip(openNote,'打开原笔记');
  this.renderGoalMenu(actions,goal);
  this.goalPanel.render(panel,goal,today,this.renderAbort!.signal);
 }
 private renderGoalMenu(parent:HTMLElement,goal:LongTermGoal,inList=false){
  const menu=button(parent,'',()=>{
   const change=(status:GoalStatus)=>void this.setGoalStatus(goal,status).catch(error=>this.shell.notify(errorText(error),'error'));
   const items=new Menu();
   items.addItem(item=>item.setTitle('打开原笔记').setIcon('file-text').onClick(()=>this.plugin.openTarget({kind:'note',path:goal.path})));
   if(goal.status==='active'){
    this.goalPanel.toggleMenu(items,goal,this.goalsCache);
    items.addItem(item=>item.setTitle('完成目标').setIcon('check').onClick(()=>change('completed')));
    items.addItem(item=>item.setTitle('废弃目标').setIcon('archive').onClick(()=>change('abandoned')));
   }else if(goal.status!=='invalid')items.addItem(item=>item.setTitle('重新开启目标').setIcon('rotate-ccw').onClick(()=>change('active')));
   if(this.plugin.settings.linkedGoalPaths.includes(goal.path)&&!goal.path.startsWith(this.plugin.goals.folder+'/')){
    items.addSeparator();
    items.addItem(item=>item.setTitle('解除关联，保留笔记').setIcon('unlink').onClick(async()=>{
     try{
      await this.plugin.setGoalLink(goal.path,false);
      if(this.goalSelection===goal.path)this.selectGoal(undefined,this.archivedGoals);
      this.shell.notify('已解除关联，原笔记仍保留');
     }catch(error){this.shell.notify(errorText(error),'error');}
    }));
   }
   showMenuAt(menu,items);
  },'wb-icon-button');
  icon(menu,'ellipsis');
  menu.dataset.wbFocus=inList?'goal-menu-'+encodeURIComponent(goal.path):'goal-menu';
  const label=inList?goal.title+'的目标操作':'目标操作';
  menu.setAttribute('aria-label',label);setTooltip(menu,label);
  menu.setAttribute('aria-haspopup','menu');
 }
 private clearDetailScope(){if(this.detailScope){this.plugin.app.keymap.popScope(this.detailScope);this.detailScope=undefined;}}
 dispose(){
  this.closeFilterPopup(false);
  this.boardDragId=undefined;this.taskDragId=undefined;this.goalFilterComposing=false;
  this.focusImmersive=false;this.pendingFocusSwitch=undefined;
  this.clearGoalFilterTimer();this.clearFocusTick();
  window.clearTimeout(this.justAddedTimer);this.justAddedTimer=undefined;
  this.hoverCard.dispose();this.receiptFlash.clear();this.receiptFlash.dispose();
  this.detailObserver?.disconnect();this.detailObserver=undefined;this.clearDetailScope();
  this.renderAbort?.abort();this.renderAbort=undefined;
  this.detail?.dispose();this.detail=undefined;
  this.taskRender?.unload();this.taskRender=undefined;this.renderCache.clear();
  return this.preferences.flush();
 }
 unmount(){
  this.closeFilterPopup(false);
  this.boardDragId=undefined;this.taskDragId=undefined;this.goalFilterComposing=false;
  this.clearGoalFilterTimer();this.clearFocusTick();
  this.detailObserver?.disconnect();this.detailObserver=undefined;this.clearDetailScope();this.batch=undefined;
  this.renderAbort?.abort();this.renderAbort=undefined;
  this.hoverCard.close();
  this.taskRender?.unload();this.taskRender=undefined;
 }
 retryTasks(){this.plugin.data.invalidate();this.plugin.workbench.resetIndex();this.renderCache.clear();this.session.message='正在重新读取…';this.session.announce('正在重新读取');void this.shell.render();}
 async renderTasks(page:HTMLElement,snapshot:WorkbenchSnapshot|undefined,error:string,today:string,paneId:string|undefined,current:()=>boolean){
  if(!current())return;
  if(snapshot)this.snapshotCache=snapshot;
  const staleView=staleItems(snapshot,this.snapshotCache,error,path=>this.plugin.data.allowed(path));
  snapshot=staleView.snapshot;
  const daily=snapshot;const goalMode=this.goalsOpen;const requestedGoal=this.goalSelection;
  let goals:LongTermGoal[]=[];let goalError='';let goal:LongTermGoal|undefined;
  if(goalMode){
   try{
    goals=await this.plugin.goals.list();
    this.goalsCache=goals;
    let targetPath=requestedGoal;
    if(!targetPath&&this.resumeLastGoal){
     this.resumeLastGoal=false;
     const last=this.plugin.settings.lastGoalPath;
     const resumed=last?goals.find(item=>item.path===last&&item.status==='active'):undefined;
     if(resumed){
      targetPath=resumed.path;
      this.goalSelection=resumed.path;
      this.goalSource=this.plugin.goalTasks(resumed.path);
     }
    }
    goal=goals.find(item=>item.path===targetPath);
    await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
    snapshot=goal&&this.goalPanel.tasks?await this.goalSource?.snapshot():undefined;
   }catch(caught){goalError=errorText(caught);snapshot=undefined;}
   if(!current()||!this.goalsOpen||(requestedGoal&&this.goalSelection!==requestedGoal))return;
   if(this.activeGoal?.status!==goal?.status&&this.detail){this.detail.dispose();this.detail=undefined;}
   this.activeGoal=goal;
   if(!goal&&!goalError){this.goalSelection=undefined;this.goalSource=undefined;}
  }else{
   goals=await this.plugin.goals.list(false).catch(()=>[]);
   if(!current()||this.goalsOpen)return;
   this.goalsCache=goals;
  }
  this.renderAbort=new AbortController();
  const layout=node('section',page,'wb-tasks wb-task-layout');layout.classList.toggle('wb-has-detail',!!this.detail);page.closest('.wb-col-tasks')?.classList.toggle('is-has-detail',!!this.detail);
  const panel=node('div',layout,'wb-task-main');const controlsId=paneId?'wb-pane-body-'+paneId:'wb-task-panel-'+this.shell.viewId;
  const lists=goalMode?[{name:GOAL_TASK_SECTION.heading,hidden:false}]:visibleLists(readLists(this.plugin.settings));
  let selectedList=goalMode?GOAL_TASK_SECTION.heading:this.taskScope.list||'';
  if(selectedList&&!lists.some(list=>list.name===selectedList)){selectedList='';this.taskScope={scope:'smart',smart:'focus'};}
  const scope:TaskScope=goalMode?{scope:'smart',smart:'all'}:this.taskScope;
  const key=this.scopeKey;const view=this.taskView(key);
  const kind=scope.scope==='list'?'all':scope.smart;
  const isBoard=kind==='board'||this.viewDisplay==='board';
  const scopeTab:SmartKind=kind==='today'||kind==='overdue'?'due':kind==='board'?'all':kind;
  const activeOnly=kind==='today'||kind==='overdue';
  if(activeOnly&&view.state!=='active'&&view.state!=='doing'){view.state='active';view.limit=TASK_PAGE;if(view.query.sort==='completed')view.query.sort='source';this.dropSelection();this.rememberView(key,view);}
  const flat=scope.scope==='smart'&&(view.state!=='active'||(kind!=='all'&&kind!=='focus'));
  layout.dataset.wbTaskView=isBoard?'board':kind;
  const all=snapshot?.items||[];
  const dailyAll=daily?.items||[];
  const projectEnabled=this.plugin.settings.projectGoalTasks;
  const includeGoalsInAll=projectEnabled&&!!this.plugin.settings.layout.includeGoalTasks;
  const projectedGoals=!goalMode&&projectEnabled?projectGoalTasks(dailyAll,goals):[];
  const projectedForCounts=projectEnabled&&!this.taskScope.list?projectGoalTasks(dailyAll,goals):[];
  const showGoalsInAll=includeGoalsInAll||(!isBoard&&view.state==='done'&&view.range==='today'&&projectEnabled);
  const scoped=goalMode?(selectedList?all.filter(row=>row.list===selectedList):all):selectedList?dailyAll.filter(row=>row.list===selectedList):(kind==='all'&&!showGoalsInAll)?dailyAll:[...dailyAll,...projectedGoals];
  const isActiveRow=(row:WorkbenchRecord)=>row.problem||(row.state!=='done'&&row.state!=='abandoned'&&row.state!=='paused');
  const activeByList=new Map<string,number>();
  this.rowIndex=new Map<string,WorkbenchRecord>();
  this.rowByKey=new Map<string,WorkbenchRecord>();
  if(goalMode){
   for(const item of all)for(const record of walk(item)){this.rowByKey.set(taskKey(record),record);this.rowIndex.set(record.id,record);if(record.depth<=3&&isActiveRow(record))activeByList.set(item.list,(activeByList.get(item.list)??0)+1);}
  }else{
   for(const item of dailyAll)for(const record of walk(item)){this.rowByKey.set(taskKey(record),record);this.rowIndex.set(record.id,record);if(record.depth<=3&&isActiveRow(record))activeByList.set(item.list,(activeByList.get(item.list)??0)+1);}
   for(const item of projectedGoals)for(const record of walk(item)){this.rowByKey.set(taskKey(record),record);if(!this.rowIndex.has(record.id))this.rowIndex.set(record.id,record);}
  }
  const pending=this.pendingDetailRow;
  if(pending&&((goalMode&&this.goalSelection===pending.path&&this.activeGoal)||(!goalMode&&!this.plugin.goals.owns(pending.path)))){
   this.pendingDetailRow=undefined;
   const target=this.findRowByRecord(pending)??pending;
   this.openDetailEditor(target);
   this.highlightAdded(target.id);
   layout.classList.toggle('wb-has-detail',!!this.detail);
   page.closest('.wb-col-tasks')?.classList.toggle('is-has-detail',!!this.detail);
  }
  if(snapshot&&!snapshot.failures&&this.detail){
   const latest=this.findRowByRecord(this.detail.row);
   if(!latest){this.detail.dispose();this.detail=undefined;layout.classList.remove('wb-has-detail');page.closest('.wb-col-tasks')?.classList.remove('is-has-detail');}
   else if(latest.version!==this.detail.row.version||latest.recurrenceCompletions!==this.detail.row.recurrenceCompletions)this.detail.syncRow(latest);
  }
  if(snapshot&&!snapshot.failures&&this.createdReceipt&&!this.rowIndex.has(this.createdReceipt.id))this.createdReceipt=undefined;
  if(snapshot&&!snapshot.failures&&this.session.stepAdd&&!canHostChildren(this.rowIndex.get(this.session.stepAdd)))this.session.stepAdd=undefined;
  if(this.session.gate&&!this.rowIndex.has(this.session.gate.id))this.session.gate=undefined;

  if(this.focusImmersive){
   const activeFocus=this.plugin.focus.state;
   const focusRow=activeFocus&&activeFocus.phase!=='settling'?this.findFocusRow(activeFocus):undefined;
   const focusValid=!!activeFocus&&activeFocus.phase!=='settling'&&!!focusRow&&!focusRow.problem&&(focusRow.state==='pending'||focusRow.state==='doing')&&(!this.plugin.goals.owns(focusRow.path)||this.goalsCache.some(item=>item.path===focusRow.path&&item.status==='active'));
   if(focusValid&&focusRow){
    this.renderImmersiveFocus(panel,activeFocus,focusRow,today);
    return;
   }
   this.focusImmersive=false;
  }

  const allFlat=smartRows(scoped,'all',today);
  const allStates=splitStates(allFlat);
  const focusStates=splitStates(smartRows(scoped,'focus',today));
  const scopeStates=kind==='focus'?focusStates:splitStates(kind==='all'?scoped:smartRows(scoped,kind,today));
  let activeTreeRows=scopeStates.active;
  if(kind==='all'&&scope.scope==='smart'){
   const included=new Set<string>();
   for(const root of activeTreeRows)for(const node of walk(root))included.add(node.id);
   const extras:WorkbenchRecord[]=[];
   for(const root of scoped){
    if(isActiveRow(root))continue;
    for(const node of scopedDescendants(root)){
     if(!isActiveRow(node)||included.has(node.id))continue;
     extras.push(node);
     for(const desc of walk(node))included.add(desc.id);
    }
   }
   if(extras.length)activeTreeRows=[...activeTreeRows,...extras];
  }
  const split=kind==='all'&&scope.scope==='smart'?{...allStates,active:activeTreeRows}:scopeStates;
  const sourceRows=kind==='focus'&&!flat?topLevelRows(split.active):split[view.state];
  const scopeTags=collectScopeTags(sourceRows,!flat);
  this.scopeTags=scopeTags;
  const query=kind==='due'&&view.query.sort==='source'?{...view.query,sort:'due' as const}:view.query;
  const visibleRows=queryRecords(sourceRows,query,today,row=>this.searchText(row),(row,tag)=>
   flat?taskHasTag(row,tag):[...walk(row)].some(node=>node.depth<=3&&taskHasTag(node,tag)),!flat);
  if(kind==='focus'&&view.query.sort==='source'){
   const bucket=(row:WorkbenchRecord)=>row.pinned?0:row.state==='doing'?1:row.due&&row.due<today?2:row.due===today?3:4;
   visibleRows.sort((a,b)=>bucket(a)-bucket(b));
  }
  const done=view.state==='done'?splitCompleted(visibleRows,view.range,today,weekStartOf(today)):undefined;
  const listed=done?done.dated:visibleRows;const shown=listed.slice(0,Math.max(TASK_PAGE,view.limit));this.taskOrder=shown.map(row=>'title-'+row.id);
  const dailyBase=dailyAll.filter(row=>!this.taskScope.list||row.list===this.taskScope.list);
  const combinedBase=projectedForCounts.length?[...dailyBase,...projectedForCounts]:dailyBase;
  const smartCounts:Record<SmartKind,number>={
   focus:splitStates(smartRows(combinedBase,'focus',today)).active.length,
   all:splitStates(smartRows(includeGoalsInAll?combinedBase:dailyBase,'all',today)).active.length,
   due:splitStates(smartRows(combinedBase,'due',today)).active.length,
   today:splitStates(smartRows(combinedBase,'today',today)).active.length,
   overdue:splitStates(smartRows(combinedBase,'overdue',today)).active.length,
   board:splitStates(smartRows(includeGoalsInAll?combinedBase:dailyBase,'all',today)).active.length
  };
  const choose=(value:SmartKind,list=goalMode?this.taskScope.list||'':selectedList)=>{
   this.navReturn=undefined;
   if(value==='board'){this.viewDisplay='board';if(scopeTab==='due'&&this.shell.getBoardGroup()!=='due')this.shell.setBoardGroup('due');this.changeScope(this.taskScope,'smart-board');return;}
   if(this.viewDisplay==='board'&&value==='due'&&this.shell.getBoardGroup()!=='due')this.shell.setBoardGroup('due');
   this.changeScope(value==='all'&&list?{scope:'list',list}:{scope:'smart',smart:value,...(list?{list}:{})},'smart-'+value);
  };
  const setDisplay=(next:'list'|'board')=>{
   if((next==='board')===isBoard)return;
   this.navReturn=undefined;
   this.viewDisplay=next;
   if(!goalMode&&next==='list'&&this.taskScope.scope==='smart'&&this.taskScope.smart==='board'){
    this.changeScope(selectedList?{scope:'list',list:selectedList}:{scope:'smart',smart:'all'},'display-list');
    return;
   }
   if(next==='board'&&scopeTab==='due'&&this.shell.getBoardGroup()!=='due')this.shell.setBoardGroup('due');
   this.dropSelection();this.session.pendingFocus=next==='board'?'smart-board':'display-list';void this.shell.render();
  };

  const origin=this.navReturn;
  if(origin){
   const back=button(panel,'',()=>{
    if(this.session.batchBusy||this.session.quickAdding||this.session.busy.size)return;
    if(this.detail)this.detail.requestClose(origin.back);else origin.back();
   },'wb-nav-back');
   icon(back,'arrow-left');node('span',back,'',origin.label);
  }
  const head=node('div',panel,'wb-task-head');
  const nav=node('div',head,'wb-task-nav');
  const tabs=node('div',nav,'wb-task-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','任务范围');
  const tabDefs:[SmartKind,string][]=[['focus','今日聚焦'],['due','排期'],['all','全部任务']];
  for(const [value,label] of tabDefs){
   const active=!goalMode&&scopeTab===value;
   const tab=button(tabs,'',()=>choose(value),'wb-task-tab'+(active?' is-active':''));
   tab.setAttribute('role','tab');
   tab.dataset.wbFocus='smart-'+value;tab.id='wb-smart-tab-'+this.shell.viewId+'-'+value;
   tab.setAttribute('aria-selected',String(active));tab.setAttribute('aria-controls',controlsId);tab.tabIndex=active?0:-1;
   node('span',tab,'',label);
   const c=smartCounts[value];if(c||value==='all')node('span',tab,'wb-tab-count',String(c));
   tab.setAttribute('aria-label',label+'：未完成 '+smartCounts[value]+' 项');
  }
  const goalsTab=button(tabs,'',()=>this.openGoals(true),'wb-task-tab'+(goalMode?' is-active':'')+(this.isPhoneGoalPinned()?' is-phone-dup-goal':''));
  node('span',goalsTab,'','目标');
  const activeGoalCount=this.goalsCache.filter(item=>item.status==='active').length;
  if(activeGoalCount)node('span',goalsTab,'wb-tab-count',String(activeGoalCount));
  goalsTab.dataset.wbFocus='long-term-goals';goalsTab.id='wb-smart-tab-'+this.shell.viewId+'-goals';
  goalsTab.setAttribute('role','tab');goalsTab.setAttribute('aria-selected',String(goalMode));goalsTab.setAttribute('aria-controls',controlsId);
  setTooltip(goalsTab,'目标'+(activeGoalCount?'：进行中 '+activeGoalCount+' 个':'')+' · 打开总览，右键快速切换目标');
  goalsTab.addEventListener('contextmenu',event=>{event.preventDefault();void this.openGoalTabMenu(goalsTab,event);});
  goalsTab.tabIndex=goalMode?0:-1;
  tabs.addEventListener('keydown',event=>{
   if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
   const items=Array.from(tabs.querySelectorAll<HTMLButtonElement>('button:not(.is-phone-dup-goal)'));const idx=items.indexOf(event.target as HTMLButtonElement);if(idx<0)return;event.preventDefault();
   const next=event.key==='Home'?0:event.key==='End'?items.length-1:ringStep(idx,event.key==='ArrowRight',items.length);items[next].focus();
  });

  if(goalMode&&!goal){this.renderGoalList(panel,goals,goalError,today);return;}
  if(goal){
   this.renderGoalHeading(panel,goal,goals,today);
   if(!this.goalPanel.tasks)return;
  }
  const tools=node('div',head,'wb-task-tools');
  if(!goalMode){
  const listBtn=button(tools,'',()=>{
   const menu=new Menu();
   menu.addItem(item=>item.setTitle('全部清单 · '+all.reduce((s,r)=>s+[...walk(r)].filter(x=>x.depth<=3&&isActiveRow(x)).length,0)).setChecked(!selectedList).onClick(()=>choose(scopeTab,'')));
   if(lists.length)menu.addSeparator();
   for(const list of lists)menu.addItem(item=>item.setTitle(list.name+' · '+(activeByList.get(list.name)??0)).setChecked(selectedList===list.name).onClick(()=>choose(scopeTab,list.name)));
   showMenuAt(listBtn,menu);
  },'wb-pill-trigger wb-list-trigger'+(selectedList?' is-filtered':''));
  listBtn.dataset.wbFocus='list-summary';listBtn.setAttribute('aria-haspopup','menu');listBtn.setAttribute('aria-label','清单筛选：'+(selectedList||'全部清单'));
  node('span',listBtn,'',selectedList||'全部清单');icon(listBtn,'chevron-down');
  }

  if(!isBoard&&scopeTab==='all'){
   const doneOn=view.state==='done';
   const doneBtn=button(tools,'',()=>{
    this.applyTaskState(key,view,doneOn?'active':'done');
    this.session.pendingFocus='done-toggle';
    void this.shell.render();
   },'wb-pill-trigger wb-done-toggle'+(doneOn?' is-filtered':''));
   icon(doneBtn,'check-circle-2');
   node('span',doneBtn,'wb-done-toggle-label','已完成');
   node('span',doneBtn,'wb-tab-count',String(split.done.length));
   doneBtn.dataset.wbFocus='done-toggle';
   doneBtn.setAttribute('aria-pressed',String(doneOn));
   doneBtn.setAttribute('aria-label',doneOn?'返回未完成任务':'查看已完成任务（'+split.done.length+'）');
  }
  if(!goalMode&&scopeTab==='all'&&!selectedList&&projectEnabled&&activeGoalCount>0){
   const includeOn=!!this.plugin.settings.layout.includeGoalTasks;
   const incBtn=button(tools,'',()=>{
    const layoutSettings=this.plugin.settings.layout;
    if(includeOn)delete layoutSettings.includeGoalTasks;
    else layoutSettings.includeGoalTasks=true;
    this.preferences.schedule();
    this.session.pendingFocus='all-goals-toggle';
    void this.shell.render();
   },'wb-pill-trigger wb-goal-include-toggle'+(includeOn?' is-filtered':''));
   icon(incBtn,'target');
   node('span',incBtn,'',this.plugin.t('allIncludeGoalTasks'));
   incBtn.dataset.wbFocus='all-goals-toggle';
   incBtn.setAttribute('aria-pressed',String(includeOn));
   setTooltip(incBtn,this.plugin.t('allIncludeGoalTasksTip'));
  }

  const recordDate=goalMode?undefined:this.shell.activeRecordDate?.();
  if(this.session.daySlice!==recordDate)this.session.daySlice=undefined;
  const stale=staleTasks(dailyAll,today,this.plugin.settings.staleDays);
  if(!goalMode&&!isBoard&&view.state==='active'&&(kind==='all'||kind==='focus')&&!this.session.daySlice&&stale.length&&this.plugin.settings.staleDismissedDate!==today&&this.shell.openTriage){
   const message=stale.length+' 项无日期任务已静置超过 '+this.plugin.settings.staleDays+' 天';
   const label='静置任务提醒：'+stale.length+' 项';
   const btn=button(tools,'',()=>this.openTaskPopup(btn,'wb-stale-popover',label,popup=>{
    node('div',popup,'wb-stale-text',message);
    const actions=node('div',popup,'wb-stale-actions');
    button(actions,'快速分拣',()=>{this.closeFilterPopup(true);this.shell.openTriage!();},'wb-primary').dataset.wbFocus='tasks-triage';
    button(actions,'今日不再提醒',()=>{
     this.plugin.settings.staleDismissedDate=today;this.preferences.schedule();this.closeFilterPopup(false);
     this.session.pendingFocus='filters-toggle';this.shell.notify('今日不再提醒静置任务');void this.shell.render();
    },'wb-text-button').dataset.wbFocus='tasks-stale-dismiss';
   }),'wb-stale-trigger');
   icon(btn,'clock');node('span',btn,'wb-stale-count',String(stale.length));btn.dataset.wbFocus='tasks-stale';
   btn.setAttribute('aria-haspopup','dialog');btn.setAttribute('aria-expanded','false');
   setTooltip(btn,message+'，点击分拣或暂缓');
  }
  if(this.session.selecting){
   const exit=button(tools,'退出多选',()=>this.exitSelection(),'wb-batch-exit');
   exit.dataset.wbFocus='batch-toggle';
  }

  const searchExpanded=this.searchOpen[key]??!!view.query.text;
  const searchWrap=node('div',tools,'wb-search-box wb-task-search-box'+(searchExpanded?' is-open':''));
  head.classList.toggle('has-search-open',searchExpanded);
  tools.classList.toggle('has-search-open',searchExpanded);
  const setSearchOpen=(open:boolean)=>{
   this.searchOpen[key]=open;searchWrap.classList.toggle('is-open',open);head.classList.toggle('has-search-open',open);tools.classList.toggle('has-search-open',open);searchTrigger.setAttribute('aria-expanded',String(open));
   if(open)search.focus({preventScroll:true});
  };
  const searchTrigger=button(searchWrap,'',()=>setSearchOpen(!searchWrap.classList.contains('is-open')),'wb-icon-button wb-search-toggle');
  icon(searchTrigger,'search');searchTrigger.dataset.wbFocus='search-toggle';setTooltip(searchTrigger,'搜索任务（/）');
  searchTrigger.setAttribute('aria-expanded',String(searchExpanded));
  const search=node('input',searchWrap,'wb-search');search.type='search';search.placeholder='搜索任务…';search.setAttribute('aria-label','搜索任务');search.value=view.query.text;search.dataset.wbFocus='search';
  search.addEventListener('input',()=>{view.query.text=search.value;view.limit=TASK_PAGE;this.dropSelection();this.rememberView(key,view);this.shell.scheduleSearchRender();});
  search.addEventListener('keydown',event=>{if(event.key!=='Escape'||event.isComposing)return;event.preventDefault();if(view.query.text){view.query.text='';view.limit=TASK_PAGE;this.rememberView(key,view);}else{setSearchOpen(false);searchTrigger.focus();return;}void this.shell.render();});
  searchWrap.addEventListener('focusout',event=>{if(isNodeTarget(event.relatedTarget)&&!searchWrap.contains(event.relatedTarget)&&!view.query.text)setSearchOpen(false);});

  const filterAdjusted=(!isBoard&&view.state!=='active')||!!view.query.text.trim()||!!view.query.tag||view.query.priority!=='all'||view.query.date!=='all'||(!isBoard&&view.query.sort!==(view.state==='done'?'completed':'source'));
  const filterBtn=button(tools,'',()=>this.toggleFilterPopover(filterBtn,key,view,split,isBoard,activeOnly,shown,goalMode?0:stale.length,scopeTags),'wb-pill-trigger wb-icon-button wb-filter-trigger'+(filterAdjusted?' is-filtered':''));
  icon(filterBtn,'sliders-horizontal');filterBtn.dataset.wbFocus='filters-toggle';filterBtn.setAttribute('aria-haspopup','dialog');filterBtn.setAttribute('aria-expanded','false');setTooltip(filterBtn,'筛选、状态与排序');

  const display=node('div',tools,'wb-display-switch');display.setAttribute('role','group');display.setAttribute('aria-label','视图方式');
  const listMode=button(display,'',()=>setDisplay('list'),'wb-display-btn'+(!isBoard?' is-active':''));
  icon(listMode,'list');setTooltip(listMode,'列表视图');listMode.dataset.wbFocus='display-list';listMode.setAttribute('aria-pressed',String(!isBoard));
  const boardMode=button(display,'',()=>setDisplay('board'),'wb-display-btn'+(isBoard?' is-active':''));
  icon(boardMode,'kanban');setTooltip(boardMode,'看板视图');boardMode.dataset.wbFocus='smart-board';boardMode.setAttribute('aria-pressed',String(isBoard));

  if(!goalMode)this.goalPanel.shortcuts(panel,this.peerGoals(goals,false),today,this.renderAbort.signal,path=>{
   if(path)this.selectGoal(path,false,'goal-switch');else this.openGoals(true);
  });
  if(!goalMode&&!projectEnabled&&kind==='focus'&&!selectedList&&view.state==='active'&&!this.session.daySlice){
   const focused=goals.filter(item=>item.status==='active').flatMap(goal=>(goal.focusedTasks??[]).map(task=>({goal,task})));
   if(focused.length){
    const links=node('div',panel,'wb-goal-focus');
    node('span',links,'wb-hint',this.plugin.t('reviewGoalFocus'));
    for(const {goal,task} of focused){
     const text=goal.title+' · '+this.plugin.data.sanitize(task.title,goal.path).text;
     button(links,text,()=>this.selectGoal(goal.path,false,'title-'+task.id),'wb-text-button');
    }
   }
  }
  const readError=goalMode?goalError:error;
  if(readError)recoveryNotice(panel,readError,{stale:!goalMode&&staleView.stale,retry:()=>this.retryTasks(),settings:()=>this.plugin.openSettings()});
  if(!snapshot)return;
  if(snapshot.failures)node('p',panel,'wb-warning',snapshot.failures+' 份日记暂时读取失败，当前列表可能不完整。请刷新后重试。');
  const bands=panel.ownerDocument.defaultView!.createDiv();
  if(this.session.clipboard){
   const clipBar=node('div',bands,'wb-clip-banner');
   node('span',clipBar,'wb-clipboard','已剪切：'+this.session.clipboard.name+'（在目标任务「⋯」菜单粘贴）');
   button(clipBar,'取消剪切',()=>{this.session.clipboard=undefined;this.shell.notify('已取消剪切');void this.shell.render();},'wb-text-button');
  }

  this.renderFilterChips(bands,key,view,isBoard);
  this.renderNowBar(bands);
  if(recordDate){
   let doneOnDay=0,createdOnDay=0;
   for(const root of all)for(const r of walk(root)){
    if(r.depth>3||r.problem)continue;
    if(r.state==='done'&&r.completed===recordDate)doneOnDay++;
    if(taskOriginDate(r)===recordDate)createdOnDay++;
   }
   const sliceOn=this.session.daySlice===recordDate;
   const sliceBar=node('div',bands,'wb-day-slice-bar'+(sliceOn?' is-active':''));
   icon(sliceBar,'calendar-days');
   node('span',sliceBar,'wb-day-slice-text',recordDate.slice(5)+' · 当日完成 '+doneOnDay+' / 新增 '+createdOnDay);
   const toggleSlice=button(sliceBar,sliceOn?this.plugin.t('daySliceExit'):this.plugin.t('daySlice'),()=>{
    this.session.daySlice=sliceOn?undefined:recordDate;
    void this.shell.render();
   },'wb-text-button');
   toggleSlice.dataset.wbFocus='tasks-day-slice';
  }
  const strips={
   now:bands.querySelector<HTMLElement>('.wb-now-bar'),clipboard:bands.querySelector<HTMLElement>('.wb-clip-banner'),
   daySlice:bands.querySelector<HTMLElement>('.wb-day-slice-bar'),filters:bands.querySelector<HTMLElement>('.wb-filter-chips')
  };
  const {primary,overflow}=statusSlot({now:!!strips.now,clipboard:!!strips.clipboard,daySlice:!!strips.daySlice,filters:!!strips.filters});
  if(primary){
   const slot=node('div',panel,'wb-task-status-slot');const band=strips[primary]!;slot.append(band);
   if(overflow.length){
    const more=button(band.querySelector('.wb-now-actions')??band,'+'+overflow.length,()=>this.openTaskPopup(more,'wb-slot-overflow-popup','更多任务状态',popup=>{
     for(const key of overflow){
      const el=strips[key]!;
      if(el.classList.contains('wb-now-bar')&&this.plugin.focus.state&&this.plugin.focus.state.phase!=='settling'){
       const elapsed=el.querySelector<HTMLElement>('.wb-now-elapsed');
       if(elapsed)elapsed.textContent=displayClock(this.plugin.focus.state,Date.now());
      }
      popup.append(el);
     }
    }),'wb-slot-overflow');
    more.dataset.wbFocus='slot-overflow';more.setAttribute('aria-haspopup','dialog');more.setAttribute('aria-expanded','false');
    setTooltip(more,'更多任务状态（'+overflow.length+'）');
   }
  }
  if(kind==='due'||kind==='today'||kind==='overdue'){
   const dates=node('div',panel,'wb-date-scopes');dates.setAttribute('role','group');dates.setAttribute('aria-label','排期范围');
   for(const [value,label] of [['due','全部排期'],['today','今天到期'],['overdue','已逾期']] as [SmartKind,string][]){
    const b=button(dates,'',()=>choose(value),'wb-sub-pill'+(kind===value?' is-active':''));
    node('span',b,'',label);node('span',b,'wb-tab-count',String(smartCounts[value]));
    b.dataset.wbFocus=value==='due'?'smart-due-range':'smart-'+value;b.setAttribute('aria-pressed',String(kind===value));b.setAttribute('aria-controls',controlsId);
   }
  }
  if(!isBoard&&view.state==='done'){
   const rangeRow=node('div',panel,'wb-date-scopes');rangeRow.setAttribute('role','group');rangeRow.setAttribute('aria-label','完成时间范围');
   for(const [value,label] of [['today','今天完成'],['week','本周完成'],['all','全部完成']] as [CompletedRange,string][]){
    const b=button(rangeRow,label,()=>{if(view.range===value)return;view.range=value;view.limit=TASK_PAGE;this.dropSelection();this.rememberView(key,view);void this.shell.render();},'wb-sub-pill'+(view.range===value?' is-active':''));
    b.setAttribute('aria-pressed',String(view.range===value));b.dataset.wbFocus='done-'+value;
   }
  }

  const component=new Component();component.load();this.taskRender=component;
  const now=this.plugin.workbench.capture.environment.now();

  const wip=this.wipWarning(goalMode?all:(projectedGoals.length?[...dailyAll,...projectedGoals]:dailyAll),today);
  if(isBoard){
   const boardListBase=goalMode?all:(selectedList?dailyAll:(scopeTab==='focus'||scopeTab==='due'||includeGoalsInAll)?[...dailyAll,...projectedGoals]:dailyAll);
   this.renderBoard(panel,scoped,boardListBase,lists,view,today,now,selectedList,wip,scopeTab);
  }else{
   if(!this.goalReadOnly)this.quickAddRow(panel,goalMode?selectedList:this.quickTarget||selectedList||lists[0]?.name||'',today,now);
   const list=node('div',panel,'wb-list');list.id='wb-task-panel-'+this.shell.viewId;list.setAttribute('role','group');accessibleName(list,'任务列表');
   if(!goalMode){
   list.addEventListener('dragover',event=>{
    const types=Array.from(event.dataTransfer?.types??[]);
    if(!types.includes('application/x-wb-record')&&this.session.crossDrag?.kind!=='record')return;
    event.preventDefault();list.classList.add('is-drop-target');
   });
   list.addEventListener('dragleave',event=>{if(isNodeTarget(event.relatedTarget)&&list.contains(event.relatedTarget))return;list.classList.remove('is-drop-target');});
   list.addEventListener('drop',event=>{
    list.classList.remove('is-drop-target');
    const recId=event.dataTransfer?.getData('application/x-wb-record')||(this.session.crossDrag?.kind==='record'?this.session.crossDrag.key:'');
    if(!recId||!this.shell.promoteRecordDrop)return;
    event.preventDefault();this.session.crossDrag=undefined;
    void this.shell.promoteRecordDrop(recId,{list:selectedList||undefined});
   });
   }
   const activeSlice=this.session.daySlice;
   const sliceBase=goalMode?all:dailyAll;
   const sliceRows=activeSlice?sliceBase.flatMap(root=>[...walk(root)]).filter(r=>r.depth<=3&&!r.problem&&((r.state==='done'&&r.completed===activeSlice)||taskOriginDate(r)===activeSlice)):undefined;
   const activeShown=sliceRows??shown;
   const rowView={smart:!!sliceRows||scope.scope==='smart',flat:!!sliceRows||flat,query:view.query.text};
   if(this.createdReceipt){
    const receipt=this.createdReceipt;const visible=activeShown.some(row=>row.id===receipt.id||(!rowView.flat&&descendants(row).some(child=>child.id===receipt.id)));
    if(!visible){const echo=node('div',list,'wb-create-receipt');node('span',echo,'','已添加到「'+(this.activeGoal?.title??receipt.list)+'」，当前筛选未显示这项任务。');button(echo,'查看任务',()=>this.showCreated(receipt.id,receipt.list),'wb-text-button');button(echo,'关闭',()=>this.receiptFlash.clear(),'wb-text-button');}
   }
   if(sliceRows){
    if(!sliceRows.length){
     const empty=node('div',list,'wb-empty');icon(empty,'calendar');
     node('p',empty,'',activeSlice+' 当日没有创建或完成的任务。');
     button(empty,this.plugin.t('daySliceExit'),()=>{this.session.daySlice=undefined;void this.shell.render();},'wb-text-button');
    }else{
     for(const row of sliceRows){await this.renderRow(list,row,component,today,rowView);if(!current()||this.taskRender!==component)return;}
    }
   }else if(!visibleRows.length){
    const empty=node('div',list,'wb-empty');icon(empty,view.state==='done'?'check':view.state==='paused'?'pause':kind==='focus'?'star':'leaf');
    const labels:Record<SmartKind,string>={focus:'今日聚焦还是空的。标记星标、开始进行或设置今天截止的任务会出现在这里。',all:'没有未完成的任务。',due:'没有设置截止日期的任务。',today:'今天没有到期的未完成任务。',overdue:'没有已逾期的未完成任务。',board:'暂无任务。'};
    let scopeLabel=labels[kind];
    if(scope.scope==='list'){const st=(!scoped.length&&view.state==='active')?'':STATE_LABELS[view.state]+'的';scopeLabel='「'+selectedList+'」还没有'+st+'任务。';}
    else if(view.state!=='active')scopeLabel='当前范围没有'+STATE_LABELS[view.state]+'的任务。';
    const text=view.query.text.trim();
    node('p',empty,'',sourceRows.length?(text?'搜索「'+text+'」没有匹配。':'没有符合筛选条件的任务。'):scopeLabel);
    if(sourceRows.length)button(empty,'清除全部筛选',()=>this.clearTaskFilters(key,view),'wb-text-button');
    else if(kind==='focus'&&view.state==='active')button(empty,'查看全部任务',()=>choose('all'),'wb-text-button');
    else if(view.state==='active')button(empty,'＋ 添加任务',()=>this.shell.addTask(),'wb-text-button');
   }else if(!listed.length){
    const empty=node('div',list,'wb-empty');icon(empty,'check');
    node('p',empty,'',view.range==='today'?'今天还没有完成的任务。':view.range==='week'?'本周还没有完成的任务。':'还没有记录完成日期的任务。');
    if(view.range!=='all')button(empty,'查看全部完成',()=>{view.range='all';void this.shell.render();},'wb-text-button');
   }
   const scheduleGroupNames:Record<string,string>={overdue:'已逾期',today:'今天',tomorrow:'明天',week:'本周内',later:'以后',none:'无日期'};
   const showGroupHeads=(kind==='focus'&&view.query.sort==='source')||(kind==='due'&&(view.query.sort==='source'||view.query.sort==='due'));
   let group='';
   if(!sliceRows)for(const row of shown){
    if(showGroupHeads){
     const label=row.pinned?'已置顶':kind==='focus'?(row.state==='doing'?'进行中':row.due&&row.due<today?'已逾期':row.due===today?'今天到期':row.scheduled&&row.scheduled<=today?'今日计划':'已关注'):(scheduleGroupNames[taskScheduleBucket(row,today)]??'以后');
     if(label!==group){
      const headEl=node('div',list,'wb-task-group');
      node('span',headEl,'wb-task-group-dot'+(label==='已置顶'?' is-pinned':label==='已逾期'?' is-overdue':label==='进行中'?' is-doing':label==='已关注'?' is-focus':''));
      node('span',headEl,'',label);
      if(label==='进行中'&&wip)node('span',headEl,'wb-wip-hint',wip);
      group=label;
     }
    }
    await this.renderRow(list,row,component,today,{...rowView,inDoingGroup:showGroupHeads&&group==='进行中'});if(!current()||this.taskRender!==component)return;
   }
   if(!sliceRows&&listed.length>shown.length){
    const more=button(list,'',()=>{view.limit=shown.length+TASK_PAGE;this.rememberView(key,view);this.session.pendingFocus=listed.length>view.limit?'tasks-more':'title-'+listed[Math.min(view.limit,listed.length)-1].id;void this.shell.render();},'wb-load-more');
    more.dataset.wbFocus='tasks-more';icon(more,'chevron-down');node('span',more,'','继续加载 · 已显示 '+shown.length+' / '+listed.length);
   }
   if(this.session.selecting)this.renderBatchBar(panel,list,view.state);
   if(listed.length||visibleRows.length!==sourceRows.length){
    const footer=node('footer',panel,'wb-footer');const footerInfo=node('span',footer,'wb-footer-info');
    if(visibleRows.length!==sourceRows.length)node('span',footerInfo,'wb-state-summary','筛选后 '+visibleRows.length+' / '+sourceRows.length);
    node('span',footerInfo,'wb-list-count',listed.length?(flat?'共 '+listed.length+' 项':listed.length+' 项根任务'):'');
   }
   if(done?.undated.length){const legacy=node('details',panel,'wb-legacy wb-done-undated');node('summary',legacy,'','完成日期未知 · '+done.undated.length);let ready=false;legacy.addEventListener('toggle',()=>{if(!legacy.open||ready)return;ready=true;node('p',legacy,'wb-hint','这些任务早于完成日期记录，不补造日期，仍可在这里找到。');for(const row of done.undated)void this.renderRow(legacy,row,component,today,rowView);});}
   if(!goalMode&&kind==='all'&&view.state==='active'&&this.plugin.settings.vaultTasks.enabled&&!activeSlice){
    this.renderVaultTasks(panel,current,component);
   }
  }

  if(goal)this.goalPanel.history(panel,goal,this.renderAbort.signal);
  if(this.detail&&current()){
   const detail=node('aside',layout,'wb-task-detail');detail.setAttribute('aria-label','任务详情');this.detail.mount(detail);
   const moveTab=(event:KeyboardEvent)=>{
    if(event.defaultPrevented||event.key!=='Tab'||!panel.inert||event.ctrlKey||event.metaKey||event.altKey)return true;
    const controls=Array.from(detail.querySelectorAll<HTMLElement>('button,input,textarea,select,a[href],[tabindex]')).filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&el.getClientRects().length>0);
    const active=detail.ownerDocument.activeElement;if(!controls.length||!detail.contains(active))return true;
    const index=controls.findIndex(control=>control===active);const next=index<0?(event.shiftKey?controls.length-1:0):ringStep(index,!event.shiftKey,controls.length);
    event.preventDefault();event.stopPropagation();controls[next]?.focus();return false;
   };
   const sync=()=>{
    if(!page.isConnected)return;
    layout.style.setProperty('--wb-detail-height',Math.max(220,page.clientHeight)+'px');
    const overlay=(layout.ownerDocument.defaultView??window).getComputedStyle(layout).getPropertyValue('--wb-detail-overlay').trim()==='1';
    panel.inert=overlay;detail.setAttribute('role',overlay?'dialog':'region');
    if(overlay){panel.setAttribute('aria-hidden','true');detail.setAttribute('aria-modal','true');}
    else{panel.removeAttribute('aria-hidden');detail.removeAttribute('aria-modal');}
    if(overlay&&!this.detailScope){const sc=new Scope(this.plugin.app.scope);sc.register([],'Tab',moveTab);sc.register(['Shift'],'Tab',moveTab);this.plugin.app.keymap.pushScope(sc);this.detailScope=sc;}
    else if(!overlay)this.clearDetailScope();
    if(overlay&&panel.contains(panel.ownerDocument.activeElement))detail.querySelector<HTMLElement>('[data-wb-focus="detail-name"]')?.focus();
   };
   sync();this.detailObserver=new ResizeObserver(sync);this.detailObserver.observe(page);
  }else if(this.detailReturnId){
   const pending=this.session.pendingFocus;
   if(!pending||pending.startsWith('source-')||pending==='title-'+this.detailReturnId){
    const titles=Array.from(panel.querySelectorAll<HTMLElement>('.wb-item-title,.wb-subtask-title,.wb-kcard-title'));
    const neighbor=pending?.startsWith('source-')?'title-'+pending.slice(7):undefined;
    const target=titles.find(el=>el.dataset.wbFocus==='title-'+this.detailReturnId)??titles.find(el=>el.dataset.wbFocus===neighbor)??titles[0];
    this.session.pendingFocus=target?.dataset.wbFocus??'quick-add';
   }
   this.detailReturnId=undefined;
  }
 }

 private closeFilterPopup(restoreFocus=false){
  const anchor=this.filterAnchor;
  this.filterClean?.();this.filterClean=undefined;
  const popup=this.filterPopup;
  this.filterPopup=undefined;this.filterAnchor=undefined;
  if(popup){try{popup.hidePopover();}catch{void 0;}popup.remove();}
  anchor?.setAttribute('aria-expanded','false');
  if(restoreFocus&&anchor?.isConnected)anchor.focus({preventScroll:true});
 }

 private toggleFilterPopover(anchor:HTMLElement,key:string,view:TaskViewState,split:ReturnType<typeof splitStates>,isBoard:boolean,activeOnly:boolean,shown:WorkbenchRecord[],staleCount:number,scopeTags:readonly TaskTagCount[]){
  this.openTaskPopup(anchor,'wb-task-filter-popup','筛选、状态与排序',popup=>{
   const section=(title:string)=>{
    const sec=node('div',popup,'wb-tfp-sec');
    node('div',sec,'wb-tfp-title',title);
    return node('div',sec,'wb-tfp-pills');
   };
   const pill=(parent:HTMLElement,label:string,active:boolean,onClick:()=>void)=>{
    const b=button(parent,label,()=>{this.closeFilterPopup(false);onClick();},'wb-tfp-pill'+(active?' is-active':''));
    b.setAttribute('aria-pressed',String(active));
    return b;
   };

   if(!isBoard){
    const row=section('状态');
    for(const value of ['active','doing','done','paused','abandoned'] as TaskFilterState[]){
     if(activeOnly&&value!=='active'&&value!=='doing')continue;
     pill(row,STATE_LABELS[value]+' · '+split[value].length,view.state===value,()=>{this.applyTaskState(key,view,value);void this.shell.render();});
    }
   }
   const prioRow=section('优先级');
   const prioItems:[WorkbenchQuery['priority'],string][]=[['all','全部'],['highest','最高'],['high','高'],['medium','中'],['normal','普通'],['low','低'],['lowest','最低']];
   for(const [value,label] of prioItems){
    pill(prioRow,label,view.query.priority===value,()=>{view.query.priority=value;view.limit=TASK_PAGE;this.dropSelection();this.rememberView(key,view);void this.shell.render();});
   }
   const dateRow=section('日期');
   for(const [value,label] of Object.entries(DATE_LABELS) as [WorkbenchQuery['date'],string][]){
    pill(dateRow,label,view.query.date===value,()=>{view.query.date=value;view.limit=TASK_PAGE;this.dropSelection();this.rememberView(key,view);void this.shell.render();});
   }
   if(scopeTags.length||view.query.tag){
    const tagRow=section('标签');
    const tagItems=[...scopeTags];
    if(view.query.tag&&!tagItems.some(item=>item.tag===view.query.tag)){
     tagItems.unshift({tag:view.query.tag,count:0});
    }
    const maxCompact=10;
    const renderTagPills=(expanded:boolean)=>{
     tagRow.replaceChildren();
     pill(tagRow,'全部',!view.query.tag,()=>{delete view.query.tag;view.limit=TASK_PAGE;this.dropSelection();this.rememberView(key,view);void this.shell.render();});
     const visible=expanded?tagItems:tagItems.slice(0,maxCompact);
     for(const item of visible){
      const label=item.count>0?item.tag+' · '+item.count:item.tag;
      const b=pill(tagRow,label,view.query.tag===item.tag,()=>{
       if(view.query.tag===item.tag)delete view.query.tag;
       else view.query.tag=item.tag;
       view.limit=TASK_PAGE;this.dropSelection();this.rememberView(key,view);void this.shell.render();
      });
      b.classList.add('wb-tfp-tag-pill');
     }
     if(!expanded&&tagItems.length>maxCompact){
      const more=button(tagRow,'展开全部 ('+tagItems.length+')',()=>renderTagPills(true),'wb-tfp-pill wb-tfp-more');
      more.setAttribute('aria-expanded','false');
     }
    };
    renderTagPills(false);
   }
   if(!isBoard){
    const sortRow=section('排序');
    for(const [value,label] of Object.entries(SORT_LABELS) as [WorkbenchQuery['sort'],string][]){
     pill(sortRow,this.goalsOpen&&value==='manual'?'按笔记顺序':label,view.query.sort===value,()=>{view.query.sort=value;view.limit=TASK_PAGE;this.rememberView(key,view);void this.shell.render();});
    }
   }

   const foot=node('div',popup,'wb-tfp-foot');
   if(!this.goalReadOnly&&!isBoard&&!this.session.selecting&&shown.length){
    const b=button(foot,'',()=>{this.closeFilterPopup(false);this.session.selecting=new Set();this.session.selectAnchor=undefined;this.session.pendingFocus='select-'+shown[0].id;void this.shell.render();},'wb-tfp-act');
    b.dataset.wbFocus='batch-toggle';icon(b,'check-square');node('span',b,'','批量选择任务');
   }
   if(staleCount&&this.shell.openTriage){
    button(foot,this.plugin.t('triage')+' ('+staleCount+')',()=>{this.closeFilterPopup(true);this.shell.openTriage!();},'wb-tfp-act').dataset.wbFocus='filter-triage';
   }
   const reload=button(foot,'',()=>{this.closeFilterPopup(false);this.retryTasks();},'wb-tfp-act');
   icon(reload,'refresh-cw');node('span',reload,'',this.goalsOpen?'重新读取目标':'重新读取日记');
  });
 }
 private openTaskPopup(anchor:HTMLElement,className:string,label:string,fill:(popup:HTMLElement)=>void,align:'left'|'right'='right'){
  if(this.filterPopup){const same=anchor===this.filterAnchor;this.closeFilterPopup(false);if(same)return;}
  const doc=anchor.ownerDocument;
  const popup=node('div',doc.body,className);
  popup.setAttribute('popover','manual');
  popup.setAttribute('role','dialog');
  popup.setAttribute('aria-modal','true');
  popup.setAttribute('aria-label',label);
  popup.tabIndex=-1;
  this.filterPopup=popup;this.filterAnchor=anchor;
  anchor.setAttribute('aria-expanded','true');

  fill(popup);
  popup.showPopover();
  const win=doc.defaultView??window;
  const place=()=>{
   if(!popup.isConnected||!anchor.isConnected)return;
   const margin=8;const gap=6;
   const rect=anchor.getBoundingClientRect();
   const w=popup.offsetWidth||312;const h=popup.offsetHeight||280;
   const preferred=align==='left'?rect.left:rect.right-w;
   const left=Math.min(Math.max(margin,preferred),Math.max(margin,win.innerWidth-w-margin));
   let top=rect.bottom+gap;
   if(top+h>win.innerHeight-margin&&rect.top-h-gap>=margin)top=rect.top-h-gap;
   if(top+h>win.innerHeight-margin)top=Math.max(margin,win.innerHeight-h-margin);
   popup.style.left=Math.round(left)+'px';popup.style.top=Math.round(top)+'px';
  };
  place();
  const onPointer=(event:PointerEvent)=>{
   const target=event.target;
   if(isNodeTarget(target)&&(popup.contains(target)||anchor.contains(target)))return;
   this.closeFilterPopup(false);
  };
  const onKey=(event:KeyboardEvent)=>{
   if(event.key==='Escape'&&!event.isComposing){event.preventDefault();event.stopPropagation();this.closeFilterPopup(true);return;}
   if(event.key==='Tab'){
    const focusables=Array.from(popup.querySelectorAll<HTMLElement>('input:not(:disabled),button:not(:disabled),[tabindex]:not([tabindex="-1"])')).filter(el=>el.offsetParent!==null);
    if(!focusables.length)return;
    const idx=focusables.indexOf(doc.activeElement as HTMLElement);
    if(idx<0){event.preventDefault();(event.shiftKey?focusables[focusables.length-1]:focusables[0]).focus({preventScroll:true});return;}
    const first=focusables[0],last=focusables[focusables.length-1];
    if(event.shiftKey&&doc.activeElement===first){event.preventDefault();last.focus({preventScroll:true});}
    else if(!event.shiftKey&&doc.activeElement===last){event.preventDefault();first.focus({preventScroll:true});}
   }
  };
  const onResize=()=>this.closeFilterPopup(true);
  doc.addEventListener('pointerdown',onPointer,true);
  doc.addEventListener('keydown',onKey,true);
  win.addEventListener('resize',onResize);
  this.filterClean=()=>{doc.removeEventListener('pointerdown',onPointer,true);doc.removeEventListener('keydown',onKey,true);win.removeEventListener('resize',onResize);};
  popup.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)')?.focus({preventScroll:true});
 }

 private wipWarning(items:WorkbenchRecord[],today:string){
  const limit=this.plugin.settings.wipLimit;
  if(!limit)return '';
  const {doing}=dailyTaskSummary(items,today);
  return doing>limit?'同时进行中 '+doing+' 项，建议先收口':'';
 }
 private renderBoard(panel:HTMLElement,scoped:WorkbenchRecord[],all:WorkbenchRecord[],lists:{name:string}[],view:TaskViewState,today:string,now:Date,selectedList:string,wip:string,scopeTab:SmartKind){
  const selectedGroup=this.shell.getBoardGroup();
  const group=this.goalsOpen&&selectedGroup==='list'?'stage':selectedGroup;
  const bar=node('div',panel,'wb-board-bar');
  const seg=node('div',bar,'wb-board-group-seg');seg.setAttribute('role','group');seg.setAttribute('aria-label','看板分组方式');
  for(const value of this.goalsOpen?BOARD_GROUPS.filter(value=>value!=='list'):BOARD_GROUPS){
   const b=button(seg,BOARD_GROUP_LABELS[value],()=>{if(group!==value)this.shell.setBoardGroup(value);},'wb-board-group-btn'+(group===value?' is-active':''));
   b.setAttribute('aria-pressed',String(group===value));b.dataset.wbFocus='board-group-'+value;
  }
  const wide=this.shell.isWideTasks();
  const wideBtn=button(bar,'',()=>this.shell.toggleWideTasks(),'wb-pill-trigger wb-board-wide');
  wideBtn.setAttribute('aria-pressed',String(wide));
  icon(wideBtn,wide?'minimize-2':'maximize-2');
  node('span',wideBtn,'',wide?'回到双栏':'宽屏看板');
  wideBtn.dataset.wbFocus='board-wide';

  const baseSource=group==='list'?all:scoped;
  const flatNodes=scopeTab==='focus'?focusBoardRows(baseSource,today):scopeTab==='due'?smartRows(baseSource,'board',today).filter(row=>!row.goalPath||!!row.due||!!row.scheduled):smartRows(baseSource,'board',today);
  const filtered=queryRecords(flatNodes,view.query,today,row=>this.searchText(row));
  const columns:BoardColumn[]=[];
  const defaultList=selectedList||lists[0]?.name||'工作';
  if(group==='stage'){
   const pending=filtered.filter(row=>row.state==='pending'||!!row.problem);
   const doing=filtered.filter(row=>!row.problem&&row.state==='doing');
   const doneRows=filtered.filter(row=>!row.problem&&row.state==='done').slice(0,24);
   const paused=filtered.filter(row=>!row.problem&&row.state==='paused');
   columns.push({key:'pending',title:'待开始',tone:'pending',rows:pending,addDefaults:{list:defaultList,state:'pending',focused:scopeTab==='focus'}});
   columns.push({key:'doing',title:'进行中',tone:'doing',rows:doing,addDefaults:{list:defaultList,state:'doing',focused:scopeTab==='focus'}});
   columns.push({key:'done',title:'已完成',tone:'done',rows:doneRows,addDefaults:{list:defaultList,state:'pending'}});
   if(paused.length)columns.push({key:'paused',title:'已暂停',tone:'paused',rows:paused,addDefaults:{list:defaultList,state:'pending'}});
  }else if(group==='list'){
   const open=filtered.filter(row=>row.problem||row.state==='pending'||row.state==='doing');
   const listNames=lists.map(item=>item.name);
   for(const row of open)if(!row.goalPath&&!listNames.includes(row.list))listNames.push(row.list);
   for(const name of listNames){
    columns.push({key:name,title:name,tone:name===selectedList?'doing':'pending',rows:open.filter(row=>!row.goalPath&&row.list===name),addDefaults:{list:name,state:'pending',focused:scopeTab==='focus'}});
   }
   const goalRows=open.filter(row=>!!row.goalPath);
   if(goalRows.length)columns.push({key:'__goals__',title:this.plugin.t('goalBoardColumn'),tone:'doing',rows:goalRows,addDefaults:{}});
  }else if(group==='due'){
   const open=filtered.filter(row=>row.problem||row.state==='pending'||row.state==='doing');
   const buckets=new Map<string,WorkbenchRecord[]>();
   for(const row of open){
    const key=taskScheduleBucket(row,today);
    const entries=buckets.get(key);
    if(entries)entries.push(row);else buckets.set(key,[row]);
   }
   for(const column of scheduleColumns(now,today)){
    const rows=buckets.get(column.key)??[];
    if(column.key==='week'&&column.due===undefined&&!rows.length)continue;
    columns.push({...column,rows,addDefaults:{list:defaultList,due:column.due,focused:scopeTab==='focus'}});
   }
  }else{
   const open=filtered.filter(row=>row.problem||row.state==='pending'||row.state==='doing');
   columns.push({key:'high',title:'高优先级',tone:'high',rows:open.filter(row=>row.priority==='highest'||row.priority==='high'),addDefaults:{list:defaultList,priority:'high',focused:scopeTab==='focus'}});
   columns.push({key:'medium',title:'中优先级',tone:'medium',rows:open.filter(row=>row.priority==='medium'),addDefaults:{list:defaultList,priority:'medium',focused:scopeTab==='focus'}});
   columns.push({key:'low',title:'低优先级',tone:'low',rows:open.filter(row=>row.priority==='low'||row.priority==='lowest'),addDefaults:{list:defaultList,priority:'low',focused:scopeTab==='focus'}});
   columns.push({key:'normal',title:'普通',tone:'pending',rows:open.filter(row=>row.priority==='normal'),addDefaults:{list:defaultList,priority:'normal',focused:scopeTab==='focus'}});
  }

  const wrap=node('div',panel,'wb-kanban-wrap');wrap.dataset.wbBoardGroup=group;
  for(const col of columns){
   const colEl=node('section',wrap,'wb-kanban-col');colEl.dataset.wbCol=col.key;
   const colHead=node('header',colEl,'wb-kcol-head');
   const titleWrap=node('div',colHead,'wb-kcol-title');
   node('span',titleWrap,'wb-kcol-dot is-'+col.tone);
   node('h4',titleWrap,'',col.title);
   node('span',colHead,'wb-kcol-count',String(col.rows.length));
   if(group==='stage'&&col.key==='doing'&&wip)node('div',colEl,'wb-wip-hint',wip);
   const body=node('div',colEl,'wb-kcol-body');
   const canSchedule=(group!=='due'||col.addDefaults.due!==undefined)&&(group!=='list'||col.key!=='__goals__');
   const canDropRecord=canSchedule&&(group!=='stage'||(col.key!=='done'&&col.key!=='paused'));
   colEl.addEventListener('dragover',event=>{
    const recDrag=Array.from(event.dataTransfer?.types??[]).includes('application/x-wb-record')||this.session.crossDrag?.kind==='record';
    if(this.goalReadOnly||(recDrag&&(this.goalsOpen||!canDropRecord))||(!this.boardDragId&&!recDrag)||!canSchedule)return;
    event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect=recDrag?'copy':'move';colEl.classList.add('is-drag-over');
   });
   colEl.addEventListener('dragleave',event=>{if(isNodeTarget(event.relatedTarget)&&colEl.contains(event.relatedTarget))return;colEl.classList.remove('is-drag-over');});
   colEl.addEventListener('drop',event=>{
    event.preventDefault();colEl.classList.remove('is-drag-over');
    const recId=event.dataTransfer?.getData('application/x-wb-record')||(this.session.crossDrag?.kind==='record'?this.session.crossDrag.key:'');
    if(recId&&!this.goalsOpen&&this.shell.promoteRecordDrop&&canDropRecord){
     this.session.crossDrag=undefined;
     void this.shell.promoteRecordDrop(recId,{list:col.addDefaults.list,due:col.addDefaults.due,state:col.addDefaults.state,priority:col.addDefaults.priority});
     return;
    }
    const id=event.dataTransfer?.getData('application/x-wb-board-task')||this.boardDragId;this.boardDragId=undefined;
    if(!id||!canSchedule||this.goalReadOnly)return;
    const row=this.findRow(id);if(!row)return;
    void this.handleBoardDrop(row,group,col);
   });
   if(!col.rows.length){
    const empty=canSchedule?'拖入任务卡片到此处':col.key==='overdue'?'没有逾期任务':'本周剩余日期已在今天和明天列';
    node('div',body,'wb-kcol-empty',empty);
   }else{
    for(const row of col.rows)this.renderKanbanCard(body,row,group,today,columns);
   }
   if(!this.goalReadOnly&&canSchedule&&col.key!=='done'&&col.key!=='paused'){
    if(this.boardAddCol===col.key){
     const form=node('div',colEl,'wb-kcol-add-form');
     const input=node('input',form,'wb-kcol-add-input');input.type='text';input.placeholder=this.goalsOpen?'输入任务名称…（!高 @明天 @进行中 *）':'输入任务名称…（#清单 !高 @明天 *）';input.dataset.wbFocus='board-add-'+col.key;
     const draftKey=this.scopeKey+':'+group+':'+col.key;
     input.value=this.boardDrafts.get(draftKey)??'';
     input.disabled=this.session.quickAdding;
     input.setAttribute('aria-label',col.title+'列添加任务');
     const boardSuggest=attachQuickTaskSuggest(this.plugin,input,{
      now:()=>this.plugin.workbench.capture.environment.now(),
      today:()=>calendarDate(localCalendar(this.plugin.workbench.capture.environment.now())),
      lists:this.goalsOpen?undefined:()=>this.quickListOptions(),
      tags:()=>this.availableTaskTags(),
     });
     this.taskRender?.register(()=>boardSuggest.dispose());
     attachTaskFormatKeys(this.plugin.app,input);
     attachLinkTitlePaste(input);
     input.addEventListener('input',()=>this.boardDrafts.set(draftKey,input.value));
     this.quickPreview(form,input,today,()=>this.quickValues(input.value,now,today,col.addDefaults));
     input.addEventListener('keydown',event=>{
      if(event.isComposing)return;
      if(event.key==='Escape'){event.preventDefault();boardSuggest.dismiss();this.boardAddCol=undefined;void this.shell.render();}
      else if(event.key==='Enter'){if(boardSuggest.justSelected())return;boardSuggest.dismiss();event.preventDefault();void this.submitBoardAdd(input,col,draftKey);}
     });
     input.addEventListener('blur',()=>{if(!input.value.trim()){this.boardAddCol=undefined;void this.shell.render();}});
    }else{
     const addBtn=button(colEl,'',()=>{this.boardAddCol=col.key;this.session.pendingFocus='board-add-'+col.key;void this.shell.render();},'wb-kcol-add');
     icon(addBtn,'plus');node('span',addBtn,'','添加任务');
    }
   }
  }
 }

 private renderKanbanCard(parent:HTMLElement,row:WorkbenchRecord,group:BoardGroup,today:string,columns:BoardColumn[]){
  const cardFocusing=this.isActivelyFocusing(row);
  const cardFocusPaused=cardFocusing&&this.plugin.focus.state?.phase==='paused';
  const card=node('article',parent,'wb-kcard'+(row.state==='done'?' is-done':row.state==='doing'?' is-doing':row.state==='paused'?' is-paused':'')+(row.pinned?' is-pinned':'')+(cardFocusing?' is-focusing':'')+(this.detail?.row.id===row.id?' is-selected':'')+(this.justAddedId===row.id?' is-just-added':''));
  card.dataset.wbId=row.id;
  if(!Platform.isMobile){
   card.draggable=!this.goalReadOnly&&!row.problem;
   card.addEventListener('dragstart',event=>{
    const dragKey=taskKey(row);
    this.boardDragId=dragKey;card.classList.add('is-dragging');event.dataTransfer?.setData('application/x-wb-board-task',dragKey);
    if(!this.goalsOpen){this.session.crossDrag={kind:'task',id:dragKey};event.dataTransfer?.setData('application/x-wb-task',dragKey);}
    if(event.dataTransfer)event.dataTransfer.effectAllowed='move';
   });
   card.addEventListener('dragend',()=>{this.boardDragId=undefined;if(this.session.crossDrag?.kind==='task')this.session.crossDrag=undefined;card.classList.remove('is-dragging');this.shell.contentEl.querySelectorAll('.wb-kanban-col.is-drag-over').forEach(el=>el.classList.remove('is-drag-over'));});
  }
  if(row.parentId){
   const trail=ancestorTrail(row,id=>this.findAncestor(row,id));
   if(trail.text){
    const eyebrow=node('div',card,'wb-kcard-eyebrow');
    const crumb=node('span',eyebrow,'wb-ancestor-chip',trail.text);setTooltip(crumb,trail.full);
   }
  }
  const top=node('div',card,'wb-kcard-top');
  this.checkbox(top,row);
  const name=this.plugin.workbench.display(row)||'未命名任务';
  const title=button(top,name,()=>this.details(row),'wb-kcard-title');
  title.dataset.wbFocus='title-'+row.id;
  title.addEventListener('keydown',event=>this.rowKey(event,title,row));
  if(row.pinned){
   const pin=node('span',top,'wb-kcard-pin');icon(pin,'pin');setTooltip(pin,'已置顶');
   node('span',pin,'wb-visually-hidden','已置顶');
  }
  if(row.focused){
   const label=this.goalsOpen?'已关注':'今日聚焦';
   const star=node('span',top,'wb-kcard-star');icon(star,'star');setTooltip(star,label);
   node('span',star,'wb-visually-hidden',label);
  }
  const menu=button(top,'',()=>this.rowMenu(menu,row,{board:{group,columns}}),'wb-icon-button wb-kcard-menu');
  menu.tabIndex=-1;
  icon(menu,'ellipsis');menu.setAttribute('aria-label','更多操作 '+name);
  const meta=node('div',card,'wb-kcard-meta');
  if(cardFocusing){
   const focusState=this.plugin.focus.state!;
   const focusBadge=button(meta,'',()=>this.requestFocus(row),'wb-badge wb-badge-focusing'+(cardFocusPaused?' is-paused':''));
   focusBadge.tabIndex=-1;focusBadge.dataset.wbFocus='focus-live-'+row.id;
   icon(focusBadge,'timer');
   node('span',focusBadge,'wb-badge-focusing-time',cardFocusPaused?this.plugin.t('focusStatusPaused'):displayClock(focusState,Date.now()));
   setTooltip(focusBadge,this.plugin.t(cardFocusPaused?'focusResume':'focusImmersive'));
  }
  if(group!=='stage'&&row.state==='doing')node('span',meta,'wb-badge wb-badge-doing','进行中');
  if((group!=='list'||!!row.goalPath)&&!this.goalsOpen)this.renderListBadge(meta,row);
  if(group!=='priority'&&row.priority!=='normal')node('span',meta,'wb-badge wb-badge-prio wb-priority-'+row.priority,PRIORITY_SHORT[row.priority]);
  if(row.scheduled){
   const info=scheduledDisplay(row.scheduled,today,row.state==='done');
   const sameDay=!!row.due&&row.scheduled===row.due;
   node('span',meta,'wb-badge wb-badge-sched'+(row.state!=='done'&&row.scheduled<today?' wb-sched-past':' wb-sched-'+info.level),sameDay?'计划同日':(info.phrase||info.text));
  }
  if(row.due){const info=dueDisplay(row.due,today,row.state==='done');node('span',meta,'wb-badge wb-badge-due wb-due-'+info.level+(info.level==='overdue'?' is-overdue':''),info.phrase||info.text);}
  this.renderRecurrence(meta,row,'wb-badge');
  if(row.spentMinutes>0&&!cardFocusing){
   const spentBadge=node('span',meta,'wb-badge wb-badge-spent');
   icon(spentBadge,'clock');
   node('span',spentBadge,'',formatSpentDuration(row.spentMinutes,this.plugin.resolvedLocale(),true));
   setTooltip(spentBadge,this.spentTooltip(row));
  }
  const progress=subtreeProgress(row);
  if(progress.total)node('span',meta,'wb-kcard-sub',progress.done+'/'+progress.total);
  if(!meta.childElementCount)meta.remove();
  card.addEventListener('keydown',event=>this.rowArrow(event,()=>Array.from(card.querySelectorAll<HTMLElement>('.wb-checkbox,.wb-kcard-title,.wb-kcard-menu,button.wb-meta-list')).filter(el=>!(el as HTMLButtonElement).disabled)));
  card.addEventListener('click',event=>{const target=event.target as HTMLElement;if(target.closest('button,a'))return;this.details(row);});
  card.addEventListener('contextmenu',event=>{event.preventDefault();this.rowMenu(card,row,{event,board:{group,columns}});});
 }

 private async handleBoardDrop(row:WorkbenchRecord,group:BoardGroup,col:BoardColumn){
  if(row.problem||this.session.busy.has(row.id))return;
  const targetKey=col.key;
  if(group==='stage'){
   const stage=targetKey as 'pending'|'doing'|'done'|'paused';
   if(row.state===stage)return;
   if(stage==='done'){await this.toggleCheckbox(row,true);return;}
   await this.mutateStage(row,stage);
  }else if(group==='list'){
   if(row.goalPath||targetKey==='__goals__'){this.shell.notify(this.plugin.t('goalMoveListBlocked'),'error');return;}
   if(row.list===targetKey&&!row.parentId)return;
   await this.mutateMove(row,targetKey);
  }else if(group==='due'){
   const due=col.addDefaults.due;
   const today=calendarDate(localCalendar(this.plugin.capture.environment.now()));
   if(due==='')await this.applyDates(row,'','');
   else if(due!==undefined&&taskScheduleBucket(row,today)!==targetKey){
    if(row.scheduled||(row.due&&row.due>due))await this.applyScheduled(row,due);
    else await this.applyDue(row,due);
   }
  }else{
   const prio=targetKey as Priority;
   const current=row.priority==='highest'?'high':row.priority==='lowest'?'low':row.priority;
   if(current===prio)return;
   await this.applyPriority(row,prio);
  }
 }

 private async submitBoardAdd(input:HTMLInputElement,col:BoardColumn,draftKey:string){
  const raw=input.value.trim();
  if(!raw){this.boardAddCol=undefined;await this.shell.render();return;}
  if(this.session.quickAdding)return;
  const now=this.plugin.workbench.capture.environment.now();
  const today=calendarDate(localCalendar(now));
  const {title,list,due,scheduled,priority,focused,pinned,state,recurrence}=this.quickValues(raw,now,today,col.addDefaults);
  if(!title){this.shell.notify('请填写任务名称。','error');return;}
  this.session.quickAdding=true;input.disabled=true;
  try{
   const added=await this.taskSource.add(list,{title,due,scheduled,priority,focused,pinned,state,recurrence});
   this.highlightAdded(added.id);this.boardAddCol=undefined;this.boardDrafts.delete(draftKey);
   this.session.undoAction={label:'撤销',run:added.undo};
   const message='已添加到「'+(this.activeGoal?.title??list)+'」：'+title;
   this.session.flash(message,'ok',undefined,true);this.session.announce(message);
  }catch(error){this.shell.notify('添加失败：'+errorText(error),'error');}
  finally{this.session.quickAdding=false;await this.shell.render();}
 }

 private changeScope(scope:TaskScope,focus:string){if(this.goalsOpen&&(this.session.quickAdding||this.session.batchBusy||this.session.busy.size))return;const apply=()=>{this.quickTarget=scope.list||'';this.boardAddCol=undefined;this.shell.switchView(scope,focus);};if(this.detail){this.detail.requestClose(apply);return;}apply();}
 private clearTaskFilters(key:string,view:TaskViewState){this.filtersOpen[key]=false;view.state='active';view.query={...emptyQuery(),sort:'source'};view.range='all';view.limit=TASK_PAGE;this.dropSelection();this.rememberView(key,view);void this.shell.render();}
 private renderFilterChips(parent:HTMLElement,key:string,view:TaskViewState,isBoard:boolean){
  const chips:{text:string;clear:()=>void}[]=[];
  if(!isBoard&&view.state!=='active')chips.push({text:'状态：'+STATE_LABELS[view.state],clear:()=>{this.applyTaskState(key,view,'active');}});
  if(view.query.text.trim())chips.push({text:'搜索：'+view.query.text,clear:()=>{view.query.text='';}});
  if(view.query.tag)chips.push({text:'标签 '+view.query.tag,clear:()=>{delete view.query.tag;}});
  if(view.query.priority!=='all')chips.push({text:'优先级：'+priorities[view.query.priority].label,clear:()=>{view.query.priority='all';}});
  if(view.query.date!=='all')chips.push({text:'日期：'+DATE_LABELS[view.query.date],clear:()=>{view.query.date='all';}});
  if(!isBoard&&view.query.sort!==(view.state==='done'?'completed':'source'))chips.push({text:'排序：'+(this.goalsOpen&&view.query.sort==='manual'?'按笔记顺序':SORT_LABELS[view.query.sort]),clear:()=>{view.query.sort=view.state==='done'?'completed':'source';}});
  if(!chips.length)return;
  const row=node('div',parent,'wb-filter-chips');
  for(const chip of chips){
   const control=button(row,'',()=>{chip.clear();view.limit=TASK_PAGE;this.dropSelection();this.rememberView(key,view);void this.shell.render();},'wb-filter-chip');
   node('span',control,'',chip.text);icon(control,'x');control.setAttribute('aria-label','清除'+chip.text);
  }
 }

 private cacheInline(key:string,host:HTMLElement){
  if(!key)return;
  this.renderCache.set(key,host);
  if(this.renderCache.size>400){const oldest=this.renderCache.keys().next();if(!oldest.done)this.renderCache.delete(oldest.value);}
 }
 async renderInline(key:string,text:string,path:string,component:Component,inline=false,highlight='',doc=this.shell.contentEl.ownerDocument):Promise<HTMLElement>{
  const cacheKey=highlight?'':`${key}#${this.plugin.data.treeVersion}:${this.plugin.data.policyVersion}@${docId(doc)}`;
  if(cacheKey){const cached=this.renderCache.get(cacheKey);if(cached)return cached;}
  const host=doc.defaultView!.createSpan('wb-inline');host.addClass('wb-md');
  if(!inline&&!highlight&&!/(?:[*_`~[#<\\&$]|==|%%|https?:\/\/|www\.)/i.test(text)){
   host.textContent=text;
   this.cacheInline(cacheKey,host);
   return host;
  }
  try{
   const tmp=doc.defaultView!.createDiv();await MarkdownRenderer.render(this.plugin.app,demoteEmbeds(text),tmp,path,component);
   if(this.taskRender!==component)return host;
   if((text.includes('[[')||text.includes(']('))&&!this.plugin.data.hasLinkCandidates()){
    await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
    if(this.taskRender!==component)return host;
   }
   hardenRendered(tmp,(raw,sourcePath)=>this.plugin.data.resolveInteractiveLink(raw,sourcePath),path,{tags:true,openTag:(tag,shift)=>this.filterByTag(tag,shift),open:target=>{void this.plugin.openTarget(target).catch(error=>new Notice(errorText(error)));},create:target=>{void this.plugin.openOrCreateLink(target,path).catch(error=>new Notice(errorText(error)));},decorateUnresolved:(anchor,target)=>{setTooltip(anchor,this.plugin.t('unresolvedLinkCreate').replace('{name}',target.path.replace(/\.md$/i,'')));}});
   if(inline)host.append(inlinePreview(tmp));else host.append(...Array.from(tmp.childNodes));
   if(highlight)markHits(host,highlight);
  }catch{host.textContent=text;}
  if(this.taskRender!==component)return host;
  this.cacheInline(cacheKey,host);
  return host;
 }
 private filterByTag(value:string,shift:boolean){
  const tag=normalizeTag(value);
  if(!tag)return;
  if(shift){this.shell.openTagSearch(tag);return;}
  const key=this.scopeKey;
  const view=this.taskView(key);
  if(view.query.tag===tag)delete view.query.tag;
  else view.query.tag=tag;
  view.limit=TASK_PAGE;
  this.dropSelection();
  this.rememberView(key,view);
  this.session.pendingFocus='filters-toggle';
  void this.shell.render();
 }
 private async linkifyTitle(content:HTMLElement,row:WorkbenchRecord):Promise<HTMLElement>{
  const links=Array.from(content.querySelectorAll('a'));
  if(links.length){
   for(const link of links){
    const destination=link.getAttribute('aria-label');
    if(!destination||!link.textContent?.trim())continue;
    link.removeAttribute('aria-label');
    link.setAttribute('aria-description',destination);
   }
   return content;
  }
  const reference=row.reference?.trim();if(!reference)return content;
  const target=await this.plugin.workbench.referenceTarget(row);
  if(!target)return content;
  const anchor=content.ownerDocument.defaultView!.createEl('a');
  if(target.kind==='url')anchor.href=target.path;else anchor.dataset.href=target.path;
  anchor.classList.add(target.kind==='url'?'external-link':'internal-link','wb-record-link');
  anchor.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();void this.plugin.openTarget(target).catch(error=>new Notice(errorText(error)));});
  anchor.append(content);
  return anchor;
 }
 private async renderRowSignals(body:HTMLElement,main:HTMLElement,row:WorkbenchRecord,today:string,name:string,needle:string,component:Component,{smart=false,flat=false,nested=false,inDoingGroup=false}:{smart?:boolean;flat?:boolean;nested?:boolean;inDoingGroup?:boolean}){
  const locked=!!row.problem||this.goalReadOnly;
  const badges=node('div',main,'wb-task-badges');
  const metadata=node('div',body,'wb-row-metadata');
  const rowFocusing=this.isActivelyFocusing(row);
  if(rowFocusing){
   const focusState=this.plugin.focus.state!;
   const focusPaused=focusState.phase==='paused';
   const focusBadge=button(badges,'',()=>this.requestFocus(row),'wb-badge wb-badge-focusing'+(focusPaused?' is-paused':''));
   focusBadge.tabIndex=-1;focusBadge.dataset.wbFocus='focus-live-'+row.id;
   icon(focusBadge,'timer');
   node('span',focusBadge,'wb-badge-focusing-time',focusPaused?this.plugin.t('focusStatusPaused'):displayClock(focusState,Date.now()));
   setTooltip(focusBadge,this.plugin.t(focusPaused?'focusResume':'focusImmersive'));
  }
  if(row.state==='doing'&&!inDoingGroup){
   const doingBadge=button(metadata,'',()=>void this.mutateStage(row,'pending'),'wb-meta-doing');
   doingBadge.tabIndex=-1;doingBadge.disabled=locked||this.session.busy.has(row.id);doingBadge.setAttribute('aria-label','进行中，点击退出进行中');
   node('span',doingBadge,'wb-doing-dot');node('span',doingBadge,'','进行中');
  }
  if(smart&&!this.goalsOpen)this.renderListBadge(metadata,row);
  if(!nested&&(flat||row.parentId)){const trail=ancestorTrail(row,id=>this.findAncestor(row,id));if(trail.text){const crumb=node('span',metadata,'wb-ancestor-chip',trail.text);setTooltip(crumb,trail.full);}}
  this.progressRow(metadata,row,needle,flat);
  this.renderRecurrence(metadata,row);
  if(row.spentMinutes>0&&!rowFocusing){
   const spentEl=node('span',metadata,'wb-meta-spent');
   icon(spentEl,'clock');
   node('span',spentEl,'',formatSpentDuration(row.spentMinutes,this.plugin.resolvedLocale(),true));
   setTooltip(spentEl,this.spentTooltip(row));
  }
  if(row.scheduled){
   const schedInfo=scheduledDisplay(row.scheduled,today,row.state==='done');
   const urgent=row.state!=='done'&&(row.scheduled<=today||schedInfo.level==='tomorrow');
   const host=urgent?badges:metadata;
   const cls=(urgent?'wb-badge wb-badge-sched':'wb-meta-sched')+(row.state!=='done'&&row.scheduled<today?' wb-sched-past':' wb-sched-'+schedInfo.level);
   const sameDay=!!row.due&&row.scheduled===row.due;
   const label=sameDay?'计划同日':(schedInfo.phrase||schedInfo.text);
   const schedEl:HTMLElement=locked?node('span',host,cls,label):button(host,label,()=>this.showScheduledMenu(schedEl,row),cls);
   schedEl.tabIndex=-1;setTooltip(schedEl,locked?schedInfo.title:'计划日期：'+schedInfo.title+'，点击修改');
   if(!locked)schedEl.dataset.wbFocus='sched-'+row.id;
  }
  if(row.due){
   const dueInfo=dueDisplay(row.due,today,row.state==='done');
   const urgent=['overdue','today','tomorrow'].includes(dueInfo.level);
   const host=urgent?badges:metadata;
   const cls=(urgent?'wb-badge wb-badge-due':'wb-meta-due')+' wb-due-'+dueInfo.level+(dueInfo.level==='overdue'?' is-overdue':'');
   const dueEl:HTMLElement=locked?node('span',host,cls,dueInfo.phrase||dueInfo.text):button(host,dueInfo.phrase||dueInfo.text,()=>this.showDueMenu(dueEl,row),cls);
   dueEl.tabIndex=-1;setTooltip(dueEl,locked?dueInfo.title:'截止日期：'+dueInfo.title+'，点击改期');
   if(!locked)dueEl.dataset.wbFocus='date-'+row.id;
  }
  if(row.priority!=='normal'){
   const high=row.priority==='high'||row.priority==='highest';
   const prioBtn=button(high?badges:metadata,PRIORITY_SHORT[row.priority]+(high?'':'优'),()=>this.showPriorityMenu(prioBtn,row),(high?'wb-badge wb-badge-prio':'wb-meta-prio')+' wb-priority-'+row.priority);
   prioBtn.tabIndex=-1;prioBtn.disabled=locked||this.session.busy.has(row.id);prioBtn.dataset.wbFocus='priority-'+row.id;
   prioBtn.setAttribute('aria-label',priorities[row.priority].label+'优先级，点击修改');
  }
  if(row.pinned){
   const pin=button(badges,'',()=>this.togglePinned(row),'wb-badge-pin is-pinned');
   icon(pin,'pin');pin.tabIndex=-1;pin.dataset.wbFocus='pin-'+row.id;pin.setAttribute('aria-pressed','true');pin.setAttribute('aria-label','取消置顶：'+name);pin.disabled=locked||this.session.busy.has(row.id);
  }
  if(row.focused){
   const star=button(badges,'',()=>this.toggleFocused(row),'wb-badge-star is-starred');
   icon(star,'star');star.tabIndex=-1;star.dataset.wbFocus='focus-'+row.id;star.setAttribute('aria-pressed','true');star.setAttribute('aria-label','取消关注：'+name);star.disabled=locked||this.session.busy.has(row.id);
  }
  if(!badges.childElementCount)badges.remove();
  this.subtreeDueNotes(metadata,row,today);
  if(row.state==='done'&&row.completed){const el=node('span',metadata,'wb-completed','完成 '+shortDate(row.completed,today));setTooltip(el,'完成于 '+row.completed);}
  if(row.state==='abandoned'&&row.cancelled){const el=node('span',metadata,'wb-cancelled','取消 '+shortDate(row.cancelled,today));setTooltip(el,'取消于 '+row.cancelled);}
  if(row.state==='paused'&&row.paused){const el=node('span',metadata,'wb-paused','暂停 '+shortDate(row.paused,today));setTooltip(el,'暂停于 '+row.paused);}
  if(row.state==='pending'&&!row.due&&!row.scheduled&&!row.focused&&this.plugin.settings.staleDays>0){
   const age=taskAgeDays(row,today);
   if(age!==null&&age>=this.plugin.settings.staleDays){
    const ageEl=node('span',metadata,'wb-task-age',age+'天前');
    setTooltip(ageEl,'已静置 '+age+' 天，未设截止日期');
   }
  }
  if(row.note){const note=node('span',metadata,'wb-note-preview');setTooltip(note,this.plugin.data.sanitize(row.note,row.path).text);if(needle&&row.note.toLocaleLowerCase().includes(needle))note.classList.add('is-hit');const renderedNote=await this.renderInline('n:'+row.path+':'+row.id+'@'+row.version,row.note,row.path,component,true,needle,note.ownerDocument);if(this.taskRender!==component)return;note.append(renderedNote);}
  insertMetaSeparators(metadata);
 }
 private renderListBadge(parent:HTMLElement,row:WorkbenchRecord){
  if(row.goalPath&&row.goalTitle){
   const badge=button(parent,'',()=>this.openProjectedGoal(row),'wb-meta-list wb-meta-goal');
   icon(badge,'target');node('span',badge,'',row.goalTitle);
   badge.tabIndex=0;badge.disabled=this.session.busy.has(row.id);
   badge.dataset.wbFocus='task-goal-'+row.id;
   badge.setAttribute('aria-label',this.plugin.t('openGoalDetail').replace('{title}',row.goalTitle));
   setTooltip(badge,this.plugin.t('openGoalDetail').replace('{title}',row.goalTitle));
   return;
  }
  const reason=row.problem||structureReason(row);
  if(reason){setTooltip(node('span',parent,'wb-meta-list',row.list),reason);return;}
  const badge=button(parent,row.list,()=>this.showListMoveMenu(badge,row),'wb-meta-list');
  badge.tabIndex=0;badge.disabled=this.session.busy.has(row.id);
  badge.dataset.wbFocus='task-list-'+row.id;
  badge.setAttribute('aria-haspopup','menu');
  badge.setAttribute('aria-label','更改清单，当前为 '+row.list);
  setTooltip(badge,row.parentId?'更改清单，将移出原上层任务':'更改清单');
  icon(badge,'chevron-down');
 }
 private renderHoverActions(parent:HTMLElement,row:WorkbenchRecord,name:string,locked:boolean,menuClass:string){
  const hoverActs=node('div',parent,'wb-row-hover-actions');hoverActs.dataset.wbTaskActions='';
  const open=row.state==='pending'||row.state==='doing';
  if(this.canAddChildren(row)&&this.session.stepAdd!==row.id)this.stepAddEntry(hoverActs,row);
  if(open&&!locked&&!this.isActivelyFocusing(row)){
   const focusAct=button(hoverActs,'',()=>this.requestFocus(row),'wb-row-act-btn wb-focus-act-btn');
   icon(focusAct,'timer');focusAct.tabIndex=-1;focusAct.setAttribute('aria-label',this.plugin.t('focusTaskStart'));
   setTooltip(focusAct,this.plugin.t('focusTaskStart'));
   focusAct.dataset.wbFocus='focus-start-'+row.id;
  }
  const info=button(hoverActs,'',()=>this.rowMenu(info,row,{locked}),'wb-row-act-btn '+menuClass);icon(info,'ellipsis');info.tabIndex=-1;info.setAttribute('aria-label','更多操作：'+name);info.disabled=locked;info.dataset.wbFocus='source-'+row.id;
 }
 private async renderRow(list:HTMLElement,row:WorkbenchRecord,component:Component,today:string,{smart,flat,query,inDoingGroup=false}:{smart:boolean;flat:boolean;query:string;inDoingGroup?:boolean}){
  if(this.taskRender!==component)return;
  const selectable=!!this.session.selecting&&!row.problem;
  const needle=query.trim().toLocaleLowerCase();
  const stateCls=(row.state==='done'?' is-done':'')+(row.state==='doing'?' is-doing':'')+(row.state==='abandoned'?' is-abandoned':'')+(row.state==='paused'?' is-paused':'')+(row.pinned?' is-pinned':'')+(this.isActivelyFocusing(row)?' is-focusing':'');
  const section=node('article',list,'wb-item'+stateCls+(selectable&&this.session.selecting!.has(row.id)?' is-selected':'')+(this.justAddedId===row.id?' is-just-added':''));
  section.dataset.wbId=row.id;section.classList.toggle('is-detail-selected',this.detail?.row.id===row.id);this.depthTrack(section,flat?1:row.depth);
  const top=node('div',section,'wb-row');
  this.attachTaskDrag(top,row,section);
  const name=this.plugin.workbench.display(row)||'未命名任务';
  if(!flat)this.foldSlot(top,row,needle);
  if(this.session.selecting)this.selectBox(top,row);else this.checkbox(top,row);
  const body=node('div',top,'wb-row-body');
  const mainLine=node('div',body,'wb-row-main');
  const titleSlot=node('div',mainLine,'wb-row-title-slot');
  const title=node('div',titleSlot,'wb-item-title');
  title.setAttribute('role','button');title.tabIndex=0;
  title.addEventListener('click',event=>{const target=event.target as HTMLElement;if(target.closest('a'))return;this.details(row);});
  accessibleName(title,'任务详情：'+name);
  this.bindHover(title,row,name);
  const renderedTitle=await this.renderInline('t:'+row.path+':'+row.id+'@'+row.version,row.title,row.path,component,false,needle,title.ownerDocument);if(this.taskRender!==component)return;
  title.append(await this.linkifyTitle(renderedTitle,row));if(this.taskRender!==component)return;
  title.addEventListener('keydown',event=>this.rowKey(event,title,row));
  title.dataset.wbFocus='title-'+row.id;

  this.renderHoverActions(titleSlot,row,name,!!row.problem||this.goalReadOnly,'wb-source-button');
  await this.renderRowSignals(body,mainLine,row,today,name,needle,component,{smart,flat,inDoingGroup});
  if(this.taskRender!==component)return;

  const gate=this.session.gate?.id===row.id?this.gateConfig(row):undefined;
  if(gate)this.renderGate(section,row,gate);
  if(row.problem)node('p',section,'wb-warning wb-row-warning',row.problem);
  if(this.session.rowError?.id===row.id){const alert=node('p',section,'wb-warning wb-row-warning',this.session.rowError.text);alert.id='wb-row-error-'+row.id;alert.setAttribute('role','alert');}
  if(row.children.length&&!flat&&!this.foldClosed(row,needle)){
   const tree=this.visibleTree(row,needle);
   if(tree.length){const steps=node('div',section,'wb-subtasks');steps.setAttribute('role','group');accessibleName(steps,'子任务');for(const child of tree){await this.renderSubtask(steps,child,component,today,needle);if(this.taskRender!==component)return;}}
  }
  if(this.session.stepAdd===row.id)this.stepAddInput(section,row);
  if(this.session.rowError?.id===row.id){const alert=section.querySelector<HTMLElement>('.wb-row-warning[id]');if(alert)for(const control of Array.from(section.querySelectorAll<HTMLElement>('.wb-checkbox,.wb-item-title,.wb-source-button,.wb-step-entry,.wb-step-input')))control.setAttribute('aria-describedby',alert.id);}
  section.addEventListener('keydown',event=>this.rowArrow(event,()=>this.rowControls(section)));
  section.addEventListener('contextmenu',event=>{const target=event.target as HTMLElement;if(target.closest('.wb-subtask,a,.tag,button,[contenteditable],input,textarea,.wb-check-hit'))return;event.preventDefault();this.rowMenu(section,row,{event});});
 }
 rowControls(section:HTMLElement){
  const selector='.wb-row :is(.wb-checkbox,.wb-step-toggle,.wb-item-title,.wb-row-act-btn,.wb-badge,.wb-badge-star,.wb-badge-pin),.wb-row-metadata :is(button.wb-step-progress,button.wb-meta-list,button.wb-meta-doing,button.wb-meta-sched,button.wb-meta-due,button.wb-meta-prio),.wb-subtask :is(.wb-checkbox,.wb-step-toggle,.wb-subtask-title,.wb-row-act-btn,.wb-badge,.wb-badge-star,.wb-badge-pin,button.wb-step-progress)';
  return Array.from(section.querySelectorAll<HTMLElement>(selector)).filter(el=>!(el as HTMLButtonElement).disabled&&!el.hasAttribute('aria-hidden'));
 }
 depthTrack(el:HTMLElement,depth:number){el.dataset.wbDepth=String(depth);el.style.setProperty('--wb-depth',String(depth));}
 subtreeHit(row:WorkbenchRecord,needle:string){return !!needle&&descendants(row).some(child=>this.searchText(child).toLocaleLowerCase().includes(needle));}
 foldClosed(row:WorkbenchRecord,needle:string){return this.session.collapsedSteps.has(row.id)&&!this.subtreeHit(row,needle);}
 toggleFold(row:WorkbenchRecord,focus:string){if(this.session.collapsedSteps.has(row.id))this.session.collapsedSteps.delete(row.id);else this.session.collapsedSteps.add(row.id);this.session.pendingFocus=focus;void this.shell.render();}
 visibleTree(root:WorkbenchRecord,needle:string){
  const out:WorkbenchRecord[]=[];
  const push=(entry:WorkbenchRecord)=>{
   for(const child of sortSubtasks(entry.children)){out.push(child);if(this.foldClosed(child,needle))continue;push(child);}
  };
  push(root);return out;
 }
 bindHover(el:HTMLElement,row:WorkbenchRecord,name:string){const signal=this.renderAbort?.signal;if(signal)this.hoverCard.bind(el,signal,row,name);}
 pendingProblems(row:WorkbenchRecord){return descendants(row).filter(child=>!!child.problem).length;}
 canAddChildren(row:WorkbenchRecord){return !this.goalReadOnly&&canHostChildren(row);}
 foldSlot(parent:HTMLElement,row:WorkbenchRecord,needle:string){
  const slot=node('span',parent,'wb-fold-slot');
  if(!row.children.length)return;
  const closed=this.foldClosed(row,needle);
  const progress=subtreeProgress(row);const problems=this.pendingProblems(row);
  const toggle=button(slot,'',()=>this.toggleFold(row,'steps-toggle-'+row.id),'wb-step-toggle'+(closed?' is-collapsed':''));
  toggle.tabIndex=-1;toggle.dataset.wbFocus='steps-toggle-'+row.id;toggle.setAttribute('aria-expanded',String(!closed));
  toggle.setAttribute('aria-label','子任务 '+(progress.total?progress.done+'/'+progress.total+'，':'')+(closed?'展开':'折叠')+(problems?'；含 '+problems+' 项待处理':''));
  icon(toggle,closed?'chevron-right':'chevron-down');
  if(problems)node('span',toggle,'wb-fold-warn','!');
 }
 progressRow(parent:HTMLElement,row:WorkbenchRecord,needle:string,flat=false){
  const progress=subtreeProgress(row);if(!progress.total)return;
  const cancelled=scopedDescendants(row).filter(child=>child.state==='abandoned').length;
  const tip='子任务进度 '+progress.done+'/'+progress.total+(cancelled?'（另有 '+cancelled+' 项已取消）':'');
  if(flat){const readout=node('span',parent,'wb-step-progress wb-step-readout');setTooltip(readout,tip);icon(readout,'git-branch');node('span',readout,'wb-step-count',progress.done+'/'+progress.total);return;}
  const closed=this.foldClosed(row,needle);
  const el=button(parent,'',()=>this.toggleFold(row,'steps-count-'+row.id),'wb-step-progress'+(closed?' is-collapsed':''));
  el.tabIndex=-1;el.dataset.wbFocus='steps-count-'+row.id;
  el.setAttribute('aria-label',tip+'，点击'+(closed?'展开':'折叠'));
  icon(el,'git-branch');node('span',el,'wb-step-count',progress.done+'/'+progress.total);
 }
 subtreeDueNotes(parent:HTMLElement,row:WorkbenchRecord,today:string){
  if(this.taskScope.scope!=='list')return;
  const notes:['today'|'overdue',string,string][]=[['today','今天到期','wb-due-today'],['overdue','已逾期','wb-due-overdue is-overdue']];
  for(const [kind,label,className] of notes){
   const due=subtreeDue(row,kind,today);if(!due.length)continue;
   const note=node('span',parent,'wb-subtask-due-note '+className,due.length+' 项子任务'+label);
   setTooltip(note,(note.textContent??'')+'：'+due.map(item=>this.plugin.workbench.display(item)||'未命名任务').join('、'));
  }
 }
 async renderSubtask(parent:HTMLElement,row:WorkbenchRecord,component:Component,today:string,needle:string){
  if(this.taskRender!==component)return;
  if(row.depth>3){this.renderLimitRow(parent,row);return;}
  const locked=!!row.problem||this.goalReadOnly;
  const stateCls=(row.state==='done'?' is-done':'')+(row.state==='doing'?' is-doing':'')+(row.state==='abandoned'?' is-abandoned':'')+(row.state==='paused'?' is-paused':'')+(row.pinned?' is-pinned':'')+(this.isActivelyFocusing(row)?' is-focusing':'');
  const item=node('div',parent,'wb-subtask'+stateCls+(this.justAddedId===row.id?' is-just-added':''));
  item.dataset.wbId=row.id;this.depthTrack(item,row.depth);
  this.attachTaskDrag(item,row,item);
  this.foldSlot(item,row,needle);
  if(this.session.selecting)this.selectBox(item,row);else this.checkbox(item,row,locked);
  const name=this.plugin.workbench.display(row)||'未命名任务';
  const body=node('div',item,'wb-row-body');
  const mainLine=node('div',body,'wb-row-main');
  const titleSlot=node('div',mainLine,'wb-row-title-slot');
  const title=node('div',titleSlot,'wb-subtask-title');title.setAttribute('role','button');title.tabIndex=-1;
  accessibleName(title,'任务详情：'+name);
  title.addEventListener('click',event=>{const target=event.target as HTMLElement;if(target.closest('a'))return;this.details(row);});
  this.bindHover(title,row,name);
  const renderedTitle=await this.renderInline('t:'+row.path+':'+row.id+'@'+row.version,row.title,row.path,component,false,needle,title.ownerDocument);if(this.taskRender!==component)return;
  title.append(await this.linkifyTitle(renderedTitle,row));if(this.taskRender!==component)return;
  title.addEventListener('keydown',event=>this.rowKey(event,title,row));
  title.dataset.wbFocus='title-'+row.id;

  this.renderHoverActions(titleSlot,row,name,locked,'wb-step-menu');
  await this.renderRowSignals(body,mainLine,row,today,name,needle,component,{nested:true});
  if(this.taskRender!==component)return;

  if(row.problem)node('p',item,'wb-warning wb-row-warning',row.problem);
  if(this.session.rowError?.id===row.id){const alert=node('p',item,'wb-warning wb-row-warning',this.session.rowError.text);alert.id='wb-row-error-'+row.id;alert.setAttribute('role','alert');}
  const gate=this.session.gate?.id===row.id?this.gateConfig(row):undefined;
  if(gate)this.renderGate(item,row,gate);
  if(this.session.stepAdd===row.id)this.stepAddInput(item,row);
  item.addEventListener('keydown',event=>this.rowArrow(event,()=>this.rowControls(item)));
  item.addEventListener('contextmenu',event=>{const target=event.target as HTMLElement;if(target.closest('a,.tag,button,[contenteditable],input,textarea,.wb-check-hit'))return;event.preventDefault();this.rowMenu(item,row,{event,locked});});
 }
 renderLimitRow(parent:HTMLElement,row:WorkbenchRecord){
  const item=node('div',parent,'wb-subtask wb-limit-row');item.dataset.wbId=row.id;this.depthTrack(item,row.depth);
  item.setAttribute('aria-disabled','true');
  node('span',item,'wb-check-spacer');
  node('span',item,'wb-limit-title',this.plugin.workbench.display(row)||'未命名任务');
  node('p',item,'wb-warning wb-row-warning',row.problem||'超出三层上限，请在'+this.originOf(row)+'中处理');
  const repair=button(item,'打开原文修复',()=>this.plugin.openTarget({kind:'note',path:row.path,line:row.line}),'wb-text-button wb-format-repair');
  setTooltip(repair,'打开'+this.originOf(row)+'，调整任务缩进至三层以内');
 }
 rowArrow(event:KeyboardEvent,controls:()=>HTMLElement[]){
  const key=event.key;if(key!=='ArrowLeft'&&key!=='ArrowRight')return;
  if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
  const target=event.target as HTMLElement;
  const textual=target.instanceOf(HTMLTextAreaElement)||target.isContentEditable||(target.instanceOf(HTMLInputElement)&&target.type!=='checkbox'&&target.type!=='radio');
  if(textual)return;
  const ring=controls();if(ring.length<2)return;
  const index=ring.indexOf(target);if(index<0)return;
  event.preventDefault();
  ring[ringStep(index,key==='ArrowRight',ring.length)].focus();
 }

 private checkSubtaskDrop(source:WorkbenchRecord,target:WorkbenchRecord):{ok:true}|{ok:false;reason?:string}{
  if(this.goalReadOnly)return {ok:false};
  if(source.problem||target.problem)return {ok:false,reason:'请先在'+this.originOf(source)+'处理异常任务'};
  if(Boolean(source.goalPath)!==Boolean(target.goalPath)||(source.goalPath&&source.goalPath!==target.goalPath))return {ok:false,reason:this.plugin.t(source.goalPath?'goalDropBlockedFromGoal':'goalDropBlockedToGoal')};
  if(source.id===target.id||source.parentId===target.id)return {ok:false};
  for(const entry of walk(source))if(entry.id===target.id)return {ok:false};
  if(source.blockedBy)return {ok:false,reason:'先重新打开上层的 '+source.blockedBy};
  if(target.blockedBy)return {ok:false,reason:'先重新打开上层的 '+target.blockedBy};
  if(target.depth>=3)return {ok:false,reason:'孙任务不能再添加子任务'};
  if(target.depth+1+maxRelativeDepth(source)>3)return {ok:false,reason:'拖入后会有第四层'};
  return {ok:true};
 }
 private clearTaskDragClasses(){
  this.shell.contentEl.querySelectorAll<HTMLElement>('.is-dragging,.is-subtask-drop-target,.is-subtask-drop-invalid').forEach(el=>{
   el.classList.remove('is-dragging','is-subtask-drop-target','is-subtask-drop-invalid');
   delete el.dataset.wbDropHint;
  });
 }
 private attachTaskDrag(el:HTMLElement,row:WorkbenchRecord,dragVisual:HTMLElement=el){
  if(Platform.isMobile||this.goalReadOnly||row.problem||this.session.selecting)return;
  el.draggable=true;
  el.addEventListener('dragstart',event=>{
   const origin=event.target as HTMLElement|null;
   if(origin?.closest('input,textarea,[contenteditable]')){event.preventDefault();return;}
   event.stopPropagation();
   const dragKey=taskKey(row);
   this.taskDragId=dragKey;
   dragVisual.classList.add('is-dragging');
   event.dataTransfer?.setData('application/x-wb-task',dragKey);
   if(!this.goalsOpen)this.session.crossDrag={kind:'task',id:dragKey};
   if(event.dataTransfer)event.dataTransfer.effectAllowed='move';
  });
  el.addEventListener('dragend',event=>{
   event.stopPropagation();
   this.taskDragId=undefined;
   if(this.session.crossDrag?.kind==='task')this.session.crossDrag=undefined;
   this.clearTaskDragClasses();
  });
  el.addEventListener('dragover',event=>{
   const dragId=this.taskDragId||(this.session.crossDrag?.kind==='task'?this.session.crossDrag.id:'');
   if(!dragId)return;
   const source=this.findRow(dragId);
   if(!source)return;
   event.stopPropagation();
   const check=this.checkSubtaskDrop(source,row);
   if(!check.ok){
    el.classList.remove('is-subtask-drop-target');
    if(check.reason){el.classList.add('is-subtask-drop-invalid');el.dataset.wbDropHint=check.reason;}
    else{el.classList.remove('is-subtask-drop-invalid');delete el.dataset.wbDropHint;}
    return;
   }
   event.preventDefault();
   if(event.dataTransfer)event.dataTransfer.dropEffect='move';
   el.classList.remove('is-subtask-drop-invalid');
   el.classList.add('is-subtask-drop-target');
   el.dataset.wbDropHint=row.depth===2?'加入孙任务':'加入子任务';
  });
  el.addEventListener('dragleave',event=>{
   if(isNodeTarget(event.relatedTarget)&&el.contains(event.relatedTarget))return;
   el.classList.remove('is-subtask-drop-target','is-subtask-drop-invalid');
   delete el.dataset.wbDropHint;
  });
  el.addEventListener('drop',event=>{
   const dragId=event.dataTransfer?.getData('application/x-wb-task')||this.taskDragId||(this.session.crossDrag?.kind==='task'?this.session.crossDrag.id:'');
   if(!dragId)return;
   const source=this.findRow(dragId);
   this.taskDragId=undefined;
   if(this.session.crossDrag?.kind==='task')this.session.crossDrag=undefined;
   this.clearTaskDragClasses();
   if(!source)return;
   const check=this.checkSubtaskDrop(source,row);
   if(!check.ok){
    if(check.reason){event.preventDefault();event.stopPropagation();this.shell.notify(check.reason,'error');}
    return;
   }
   event.preventDefault();
   event.stopPropagation();
   void this.dropAsSubtask(source,row);
  });
 }
 private async dropAsSubtask(source:WorkbenchRecord,target:WorkbenchRecord){
  if(this.session.busy.has(source.id)||this.session.busy.has(target.id))return;
  this.session.busy.add(source.id);this.session.busy.add(target.id);this.session.rowError=undefined;
  const sourceName=this.plugin.workbench.display(source)||'任务';
  const targetName=this.plugin.workbench.display(target)||'任务';
  try{
   const token=await this.sourceFor(source).moveToParent(source,target);
   await this.revealRow(source.id,this.sourceFor(source));
   this.highlightAdded(source.id);
   this.afterRowChange(target,'已将「'+sourceName+'」加入「'+targetName+'」的子任务',()=>token.undo(),'title-'+source.id);
  }catch(error){this.failRow(target.id,error);}
  finally{this.session.busy.delete(source.id);this.session.busy.delete(target.id);await this.shell.render();}
 }
 private quickListOptions(){
  if(this.goalsOpen)return [];
  const counts=new Map<string,number>();
  for(const row of this.rowIndex.values()){
   if(row.depth<=3&&(row.problem||(row.state!=='done'&&row.state!=='abandoned'&&row.state!=='paused'))){
    counts.set(row.list,(counts.get(row.list)??0)+1);
   }
  }
  return visibleLists(readLists(this.plugin.settings)).map(list=>({name:list.name,count:counts.get(list.name)??0}));
 }
 private hostableParents():QuickTaskParentOption[]{
  const selectedList=this.goalsOpen?'':this.taskScope.list||'';
  const rows=[...this.rowByKey.values()].filter(row=>this.canAddChildren(row)&&(row.state==='pending'||row.state==='doing'));
  const score=(row:WorkbenchRecord)=>(selectedList&&row.list===selectedList?0:1)*10+(row.state==='doing'?0:row.focused?1:row.pinned?2:3)+(row.depth-1)*0.5;
  rows.sort((a,b)=>score(a)-score(b)||b.path.localeCompare(a.path)||a.line-b.line);
  return rows.map(row=>{
   const title=this.plugin.workbench.display(row)||'未命名任务';
   const parent=row.parentId?this.findAncestor(row,row.parentId):undefined;
   const parentTitle=parent?this.plugin.workbench.display(parent)||'未命名任务':'';
   const meta=row.parentId?parentTitle+' · 孙任务':row.goalTitle?row.goalTitle+' · 目标子任务':this.goalsOpen?'子任务':row.list+' · 子任务';
   return {id:taskKey(row),title,meta,depth:row.depth};
  });
 }

 stepAddEntry(parent:HTMLElement,row:WorkbenchRecord){
  const entry=button(parent,'',()=>{this.session.stepAdd=row.id;this.session.collapsedSteps.delete(row.id);this.session.rowError=undefined;this.session.pendingFocus='step-add-'+row.id;void this.shell.render();},'wb-row-act-btn wb-step-entry');icon(entry,'plus');entry.tabIndex=-1;
  entry.dataset.wbFocus='step-add-entry-'+row.id;entry.setAttribute('aria-label','添加子任务：'+(this.plugin.workbench.display(row)||'任务'));
 }
 stepAddInput(parent:HTMLElement,row:WorkbenchRecord){
  const now=this.plugin.workbench.capture.environment.now();
  const today=calendarDate(localCalendar(now));
  const wrap=node('div',parent,'wb-step-add');
  const bar=node('div',wrap,'wb-step-add-bar');
  const input=node('input',bar,'wb-step-input');input.type='text';input.placeholder='输入子任务…（!高 @明天 @进行中 *）';input.setAttribute('aria-label','添加子任务：'+(this.plugin.workbench.display(row)||'任务'));input.dataset.wbFocus='step-add-'+row.id;input.disabled=this.session.busy.has(row.id);
  const suggest=attachQuickTaskSuggest(this.plugin,input,{
   now:()=>this.plugin.workbench.capture.environment.now(),
   today:()=>calendarDate(localCalendar(this.plugin.workbench.capture.environment.now())),
  });
  this.taskRender?.register(()=>suggest.dispose());
  attachTaskFormatKeys(this.plugin.app,input);
  attachLinkTitlePaste(input);
  const close=()=>{
   if(this.session.busy.has(row.id))return;
   suggest.dismiss();this.session.stepAdd=undefined;this.session.rowError=undefined;
   this.session.pendingFocus='title-'+row.id;void this.shell.render();
  };
  const submit=(keepOpen:boolean)=>{
   if(!input.value.trim()){close();return;}
   suggest.dismiss();
   const pending=this.submitStepAdd(row,input,keepOpen);
   sync();void pending.finally(sync);
  };
  const save=button(bar,'添加',()=>submit(false),'wb-primary');
  save.dataset.wbFocus='step-save-'+row.id;setTooltip(save,'添加并收起（Enter）');
  const more=button(bar,'添加并继续',()=>submit(true),'wb-text-button');
  more.dataset.wbFocus='step-more-'+row.id;setTooltip(more,'添加并继续输入（Shift+Enter）');
  const cancel=button(bar,'',close,'wb-icon-button');icon(cancel,'x');
  cancel.dataset.wbFocus='step-cancel-'+row.id;cancel.setAttribute('aria-label','取消添加子任务（Esc）');
  const sync=()=>{save.disabled=more.disabled=input.disabled||!input.value.trim();cancel.disabled=input.disabled;};
  input.addEventListener('input',sync);sync();
  this.quickPreview(wrap,input,today,()=>this.quickValues(input.value,now,today,{list:row.list},undefined,false),undefined,row);
  input.addEventListener('keydown',event=>{
   if(event.isComposing)return;
   if(event.key==='Enter'){if(suggest.justSelected())return;event.preventDefault();submit(event.shiftKey);}
   else if(event.key==='Escape'){event.preventDefault();close();}
  });
 }
 private async submitStepAdd(row:WorkbenchRecord,input:HTMLInputElement,keepOpen:boolean){
  const raw=input.value.trim();
  if(this.session.busy.has(row.id))return;
  const now=this.plugin.workbench.capture.environment.now();
  const today=calendarDate(localCalendar(now));
  const {title,due,scheduled,priority,focused,pinned,state,recurrence}=this.quickValues(raw,now,today,{list:row.list},undefined,false);
  if(!title){this.failRow(row.id,Error('请填写子任务名称'));if(input.isConnected)input.focus();return;}
  this.session.busy.add(row.id);this.session.rowError=undefined;input.disabled=true;
  try{
   const change=await this.sourceFor(row).addSubtask(row,{title,due,scheduled,priority,focused,pinned,state,recurrence});
   this.highlightAdded(change.id);
   const active=this.session.stepAdd===row.id;
   if(active&&!keepOpen)this.session.stepAdd=undefined;
   this.afterRowChange(row,'已添加子任务：'+title,change.undo,active?(keepOpen?'step-add-':'title-')+row.id:this.session.pendingFocus);
  }
  catch(error){this.failRow(row.id,error);this.session.busy.delete(row.id);input.disabled=false;if(input.isConnected)input.focus();return;}
  this.session.busy.delete(row.id);await this.shell.render();
 }
 private quickValues(raw:string,now:Date,today:string,defaults:QuickDefaults,selected?:{due:string;scheduled?:string;priority:Priority;parentId?:string;goalPath?:string},allowList=true){
  const lists=!allowList||this.goalsOpen?[]:visibleLists(readLists(this.plugin.settings)).map(list=>list.name);
  const parsed=parseQuickTask(raw,now,today,lists);
  const priority=parsed.priority??(selected&&selected.priority!=='normal'?selected.priority:defaults.priority??'normal');
  const state=parsed.state??defaults.state??'pending';
  const recurrence=parsed.recurrence??defaults.recurrence;
  const parent=selected?.parentId?this.findRow(selected.parentId):undefined;
  const validParent=parent&&this.canAddChildren(parent)?parent:undefined;
  const goal=allowList&&!this.goalsOpen&&!validParent&&!parsed.list&&selected?.goalPath
   ?this.activeGoals().find(item=>item.path===selected.goalPath):undefined;
  const scheduled=parsed.scheduled??(selected?.scheduled||defaults.scheduled||'');
  return {
   title:parsed.title,list:validParent?.list??parsed.list??defaults.list??this.addDestination,
   goal,
   due:parsed.due??(selected?.due||defaults.due||''),scheduled,priority,
   focused:parsed.focused??defaults.focused??false,
   pinned:parsed.pinned??defaults.pinned??false,
   state,recurrence,parent:validParent,
   show:!!(parsed.list||parsed.priority||parsed.due||parsed.scheduled||parsed.focused||parsed.pinned||parsed.state||parsed.recurrence||validParent||goal)
  };
 }
 private quickPreview(parent:HTMLElement,input:HTMLInputElement,today:string,values:()=>ReturnType<TasksPane['quickValues']>,onUpdate?:(result:ReturnType<TasksPane['quickValues']>)=>void,fixedParent?:WorkbenchRecord){
  const preview=node('div',parent,'wb-quick-preview');
  preview.id='wb-preview-'+this.shell.viewId+'-'+encodeURIComponent(input.dataset.wbFocus??'quick');
  input.setAttribute('aria-describedby',preview.id);
  preview.setAttribute('aria-live','polite');
  const update=()=>{
   const result=values();
   onUpdate?.(result);
   const hasToken=result.show&&(!fixedParent||!!(result.due||result.scheduled||result.priority!=='normal'||result.focused||result.pinned||result.state==='doing'||result.recurrence));
   preview.hidden=!hasToken;
   preview.replaceChildren();
   if(!hasToken)return;
   const targetParent=fixedParent??result.parent;
   if(targetParent){
    const name=this.plugin.workbench.display(targetParent)||'未命名任务';
    node('span',preview,'wb-qp-pill is-parent','作为「'+name+'」的'+(targetParent.depth===2?'孙任务':'子任务'));
   }else if(result.goal){
    node('span',preview,'wb-qp-pill is-goal',this.plugin.t('goalQuickTarget').replace('{title}',result.goal.title));
   }else{
    node('span',preview,'wb-qp-pill','写入 '+(this.activeGoal?.title??result.list));
   }
   if(result.scheduled)node('span',preview,'wb-qp-pill is-scheduled','计划 '+shortDate(result.scheduled,today));
   if(result.due)node('span',preview,'wb-qp-pill is-due','截止 '+shortDate(result.due,today));
   if(result.priority!=='normal')node('span',preview,'wb-qp-pill is-prio-'+result.priority,priorities[result.priority].label+'优先级');
   if(result.state==='doing')node('span',preview,'wb-qp-pill is-doing','进行中');
   if(result.focused)node('span',preview,'wb-qp-pill is-focus',this.goalsOpen?'关注':'聚焦');
   if(result.pinned)node('span',preview,'wb-qp-pill is-pin','置顶');
   if(result.recurrence){
    const rule=parseRecurrenceRule(result.recurrence);
    node('span',preview,'wb-qp-pill is-recur','重复 '+(rule?formatRecurrenceLabel(rule):result.recurrence));
   }
  };
  input.addEventListener('input',update);
  update();
  return update;
 }
 quickAddRow(parent:HTMLElement,target:string,today:string,now:Date){
  if(this.quickDraft.parentId){const existing=this.findRow(this.quickDraft.parentId);if(!existing||!this.canAddChildren(existing))this.quickDraft.parentId=undefined;}
  const draftGoal=this.activeDraftGoal();
  const activeGoals=this.goalsOpen?[]:this.activeGoals();
  const wrap=node('div',parent,'wb-quick-add');
  const mark=node('span',wrap,'wb-quick-add-icon');icon(mark,'plus');mark.setAttribute('aria-hidden','true');
  const parentChip=node('span',wrap,'wb-quick-parent');
  const parentChipText=node('span',parentChip,'wb-quick-parent-text');
  const parentClear=button(parentChip,'',()=>{
   this.quickDraft.parentId=undefined;syncParentChip();refreshPreview();input.focus({preventScroll:true});
  },'wb-quick-parent-clear');
  icon(parentClear,'x');parentClear.setAttribute('aria-label','取消加入子任务');
  const input=node('input',wrap,'wb-quick-input');input.type='text';
  const defaultPlaceholder=this.goalsOpen?'添加目标任务…':target?(this.addingFocused?'添加任务到今日聚焦…':'添加任务到「'+target+'」…'):draftGoal?'':'请先配置日记来源';
  input.placeholder=draftGoal?this.plugin.t('goalQuickTarget').replace('{title}',draftGoal.title)+'…':defaultPlaceholder;
  input.value=this.quickDraft.title;input.disabled=(!target&&!draftGoal)||this.session.quickAdding;input.dataset.wbFocus='quick-add';
  let refreshPreview=()=>undefined as void;
  const syncParentChip=()=>{
   const host=this.quickDraft.parentId?this.findRow(this.quickDraft.parentId):undefined;
   const active=host&&this.canAddChildren(host)?host:undefined;
   if(!active&&this.quickDraft.parentId)this.quickDraft.parentId=undefined;
   parentChip.hidden=!active;
   if(active){
    const title=this.plugin.workbench.display(active)||'未命名任务';
    parentChipText.textContent='↳ '+title;
    setTooltip(parentChip,'将作为「'+title+'」的'+(active.depth===2?'孙任务':'子任务')+'创建，点击 × 取消');
   }
   if(listChip)listChip.hidden=!!active;
  };
  const suggest=attachQuickTaskSuggest(this.plugin,input,{
   now:()=>this.plugin.workbench.capture.environment.now(),
   today:()=>calendarDate(localCalendar(this.plugin.workbench.capture.environment.now())),
   lists:this.goalsOpen?undefined:()=>this.quickListOptions(),
   goals:this.goalsOpen?undefined:()=>this.activeGoals().map(goal=>({path:goal.path,title:goal.title,detail:this.plugin.t('goalSuggestDetail').replace('{n}',String(goal.pending))})),
   tags:()=>this.availableTaskTags(),
   onPickGoal:picked=>{
    this.quickDraft.goalPath=picked.path;
    this.quickDraft.parentId=undefined;
    this.quickDraft.title=input.value;
    syncParentChip();
    refreshPreview();
   },
   parents:()=>this.hostableParents(),
   onPickParent:picked=>{
    this.quickDraft.parentId=picked.id;
    this.quickDraft.goalPath=undefined;
    this.quickDraft.title=input.value;
    syncParentChip();
    refreshPreview();
   },
  });
  this.taskRender?.register(()=>suggest.dispose());
  attachTaskFormatKeys(this.plugin.app,input);
  attachLinkTitlePaste(input);
  input.setAttribute('aria-label',draftGoal?this.plugin.t('goalQuickTarget').replace('{title}',draftGoal.title)+'：Enter 添加，Esc 离开':target?'添加任务到「'+(this.activeGoal?.title??target)+'」：Enter 添加，Esc 离开':'请先设置日记来源');
  input.addEventListener('input',()=>{this.quickDraft.title=input.value;});
  input.addEventListener('keydown',event=>{
   if(event.isComposing)return;
   if(event.key==='Backspace'&&!input.value&&this.quickDraft.parentId){
    event.preventDefault();this.quickDraft.parentId=undefined;syncParentChip();refreshPreview();return;
   }
   if(event.key==='Backspace'&&!input.value&&!this.goalsOpen&&this.quickDraft.goalPath){
    event.preventDefault();this.quickDraft.goalPath=undefined;refreshPreview();return;
   }
   if(event.key==='Enter'){if(suggest.justSelected())return;suggest.dismiss();event.preventDefault();void this.submitQuickAdd(input,target);}
   else if(event.key==='Escape'){event.preventDefault();suggest.dismiss();input.blur();}
  });

  const chips=node('div',wrap,'wb-quick-chips');
  const lists=visibleLists(readLists(this.plugin.settings));
  const listChip=this.goalsOpen?undefined:button(chips,'',()=>{
   const menu=new Menu();
   const currentGoal=this.activeDraftGoal();
   for(const list of lists)menu.addItem(item=>item.setTitle(list.name).setChecked(!currentGoal&&list.name===target).onClick(()=>{this.quickTarget=list.name;this.quickDraft.goalPath=undefined;this.session.pendingFocus='quick-add';void this.shell.render();}));
   if(activeGoals.length){
    menu.addSeparator();
    for(const goal of activeGoals)menu.addItem(item=>item.setTitle(goal.title).setIcon('target').setChecked(currentGoal?.path===goal.path).onClick(()=>{this.quickDraft.goalPath=goal.path;this.quickDraft.parentId=undefined;this.session.pendingFocus='quick-add';void this.shell.render();}));
   }
   if(listChip)showMenuAt(listChip,menu);
  },'wb-quick-chip');
  const listChipIcon=listChip?node('span',listChip,'wb-quick-chip-icon'):undefined;
  let lastChipIcon:'folder'|'target'|''='';
  const syncListChipIcon=(kind:'folder'|'target')=>{
   if(!listChipIcon||lastChipIcon===kind)return;
   lastChipIcon=kind;
   listChipIcon.replaceChildren();
   icon(listChipIcon,kind);
  };
  const listChipLabel=listChip?node('span',listChip,'',draftGoal?.title||target||'清单'):undefined;
  if(listChip){syncListChipIcon(draftGoal?'target':'folder');listChip.dataset.wbFocus='quick-list';listChip.disabled=this.session.quickAdding||(!lists.length&&!activeGoals.length);listChip.setAttribute('aria-haspopup','menu');listChip.setAttribute('aria-label',draftGoal?this.plugin.t('goalQuickTarget').replace('{title}',draftGoal.title):'目标清单：'+(target||'未选择'));}

  const formatQuickDate=(due:string,scheduled?:string)=>due&&scheduled?shortDate(scheduled,today)+'→'+shortDate(due,today):due?'截止 '+shortDate(due,today):scheduled?'计划 '+shortDate(scheduled,today):'日期';
  const formatQuickDateAria=(due:string,scheduled?:string)=>due&&scheduled?'计划 '+shortDate(scheduled,today)+'，截止 '+shortDate(due,today):due?'截止日期：'+shortDate(due,today):scheduled?'计划日期：'+shortDate(scheduled,today):'日期：未设置（可设截止或计划日期）';
  const dueChip=button(chips,'',()=>{
   showTaskDueMenu(dueChip,this.plugin.app,this.quickDraft.due,now,'draft',due=>{
    this.quickDraft.due=due;this.session.pendingFocus='quick-add';void this.shell.render();
   },{
    current:this.quickDraft.scheduled,
    select:scheduled=>{this.quickDraft.scheduled=scheduled||undefined;this.session.pendingFocus='quick-add';void this.shell.render();}
   });
  },'wb-quick-chip'+((this.quickDraft.due||this.quickDraft.scheduled)?' is-set':''));
  icon(dueChip,'calendar');const dueChipLabel=node('span',dueChip,'',formatQuickDate(this.quickDraft.due,this.quickDraft.scheduled));dueChip.dataset.wbFocus='quick-due';dueChip.disabled=this.session.quickAdding;dueChip.setAttribute('aria-haspopup','menu');dueChip.setAttribute('aria-label',formatQuickDateAria(this.quickDraft.due,this.quickDraft.scheduled));

  const prioChip=button(chips,'',()=>{
   showTaskPriorityMenu(prioChip,this.quickDraft.priority,value=>{this.quickDraft.priority=value;this.session.pendingFocus='quick-add';void this.shell.render();});
  },'wb-quick-chip'+(this.quickDraft.priority!=='normal'?' is-set':''));
  icon(prioChip,'flag');const prioChipLabel=node('span',prioChip,'',this.quickDraft.priority==='normal'?'优先级':PRIORITY_SHORT[this.quickDraft.priority]);prioChip.dataset.wbFocus='quick-prio';prioChip.disabled=this.session.quickAdding;prioChip.setAttribute('aria-haspopup','menu');prioChip.setAttribute('aria-label','优先级：'+(this.quickDraft.priority==='normal'?'未设置':priorities[this.quickDraft.priority].label));

  const values=()=>this.quickValues(input.value,now,today,{list:target,focused:this.addingFocused},this.quickDraft);
  const fullBtn=button(chips,'',()=>{
   const current=values();
   const draft:TaskDraft={
    ...current,goalPath:current.goal?.path,note:'',source:'',modalTitle:'添加任务',
    hint:current.parent?'作为所选父任务的子任务创建。':current.goal?this.plugin.t('goalQuickTarget').replace('{title}',current.goal.title):this.goalsOpen?'任务写入当前目标。':'任务写入所选清单。',
   };
   const source=current.parent?this.sourceFor(current.parent):current.goal?undefined:this.goalSource;
   if(source)new AddModal(this.plugin,current.list,draft,info=>{
    if(this.goalSource===source||current.parent){this.quickDraft={title:'',due:'',priority:'normal'};this.highlightAdded(info.id);}
    this.session.undoAction={label:'撤销',run:info.undo};
    this.session.flash('已添加：'+info.title,'ok',undefined,true);
    void this.shell.render();
   },draft.focused,source).open();
   else this.shell.addTask(draft);
  },'wb-icon-button wb-quick-full');
  icon(fullBtn,'maximize-2');fullBtn.setAttribute('aria-label','打开完整表单');
  const batchBtn=button(chips,'',()=>{
   const current=values();
   this.openBatchAdd({list:current.list||target,goalPath:current.goal?.path,focused:current.focused});
  },'wb-icon-button wb-quick-batch');
  icon(batchBtn,'list-plus');batchBtn.dataset.wbFocus='quick-batch-add';batchBtn.setAttribute('aria-label','批量添加任务');batchBtn.disabled=this.session.quickAdding;
  syncParentChip();
  refreshPreview=this.quickPreview(parent,input,today,values,result=>{
   if(listChip&&listChipLabel){
    if(result.goal){
     syncListChipIcon('target');
     listChipLabel.textContent=result.goal.title;
     listChip.classList.add('is-set','is-goal');
     listChip.setAttribute('aria-label',this.plugin.t('goalQuickTarget').replace('{title}',result.goal.title));
     input.placeholder=this.plugin.t('goalQuickTarget').replace('{title}',result.goal.title)+'…（!高 @明天 *）';
    }else{
     syncListChipIcon('folder');
     listChipLabel.textContent=result.list||'清单';
     listChip.classList.remove('is-goal');
     listChip.classList.toggle('is-set',!!result.list&&result.list!==target);
     listChip.setAttribute('aria-label','目标清单：'+(result.list||'未选择'));
     input.placeholder=defaultPlaceholder;
    }
   }
   dueChipLabel.textContent=formatQuickDate(result.due,result.scheduled);
   dueChip.classList.toggle('is-set',!!(result.due||result.scheduled));
   dueChip.setAttribute('aria-label',formatQuickDateAria(result.due,result.scheduled));
   prioChipLabel.textContent=result.priority==='normal'?'优先级':PRIORITY_SHORT[result.priority];
   prioChip.classList.toggle('is-set',result.priority!=='normal');
   prioChip.setAttribute('aria-label','优先级：'+(result.priority==='normal'?'未设置':priorities[result.priority].label));
  });

  if(this.session.quickError){const error=node('p',parent,'wb-warning wb-quick-add-warning',this.session.quickError);error.setAttribute('role','alert');}
 }
 async submitQuickAdd(input:HTMLInputElement,target:string){
  const draftGoal=this.activeDraftGoal();
  const raw=input.value.trim();this.quickDraft.title=input.value;if(!raw||(!target&&!draftGoal)||this.session.quickAdding)return;
  const now=this.plugin.workbench.capture.environment.now();
  const today=calendarDate(localCalendar(now));
  const {title,list,goal,due,scheduled,priority,focused,pinned,state,recurrence,parent}=this.quickValues(raw,now,today,{list:target,focused:this.addingFocused},this.quickDraft);
  if(!title){
   this.session.quickError='请填写任务名称。';
   this.session.pendingFocus='quick-add';
   await this.shell.render();
   return;
  }
  this.session.quickAdding=true;this.session.quickError=undefined;input.disabled=true;
  const source=parent?this.sourceFor(parent):goal?this.plugin.goalTasks(goal.path):this.taskSource;
  const goalTitle=goal?.title??this.activeGoal?.title;
  try{
   if(parent){
    const added=await source.addSubtask(parent,{title,due,scheduled,priority,focused,pinned,state,recurrence});
    await this.revealRow(added.id,source);
    if(this.taskSource===source){
     this.createdReceipt={id:added.id,list:parent.list};this.receiptFlash.set(added.id);this.highlightAdded(added.id);
     this.quickDraft={title:'',due:'',priority:'normal'};if(!this.goalsOpen)this.quickTarget=target;
    }else this.highlightAdded(added.id);
    const parentName=this.plugin.workbench.display(parent)||'任务';
    this.session.undoAction={label:'撤销',run:added.undo};
    this.session.flash('已添加到「'+parentName+'」子任务：'+title,'ok',undefined,true);
    this.session.announce(this.session.message);
    this.session.quickFocusUntil=Date.now()+1500;
   }else if(goal){
    const added=await source.add(GOAL_TASK_SECTION.heading,{title,due,scheduled,priority,focused,pinned,state,recurrence});
    this.highlightAdded(added.id);
    this.quickDraft={title:'',due:'',priority:'normal'};
    const message=this.plugin.t('goalQuickAdded').replace('{title}',goal.title).replace('{task}',title);
    this.session.undoAction={label:'撤销',run:added.undo};
    this.session.flash(message,'ok',undefined,true);
    this.session.announce(message);
    this.session.quickFocusUntil=Date.now()+1500;
   }else{
    const added=await source.add(list,{title,due,scheduled,priority,focused,pinned,state,recurrence});
    if(this.taskSource===source){
     this.createdReceipt={id:added.id,list};this.receiptFlash.set(added.id);this.highlightAdded(added.id);
     this.quickDraft={title:'',due:'',priority:'normal'};if(!this.goalsOpen)this.quickTarget=target;
    }
    this.session.undoAction={label:'撤销',run:added.undo};
    this.session.flash('已创建到「'+(goalTitle??list)+'」：'+title,'ok',undefined,true);
    this.session.announce(this.session.message);
    this.session.quickFocusUntil=Date.now()+1500;
   }
  }catch(error){const text='没有添加成功：'+errorText(error)+'。输入已保留。';if(this.taskSource===source||goal)this.session.quickError=text;else this.shell.notify(text,'error');}
  finally{this.session.quickAdding=false;if(this.taskSource===source||goal)this.session.pendingFocus='quick-add';await this.shell.render();}
 }
 private showCreated(id:string,list:string){
  const show=()=>{const row=this.rowIndex.get(id);if(!row){this.session.message='任务已不在当前快照，请刷新后重试';this.session.announce(this.session.message);void this.shell.render();return;}if(!this.goalsOpen)this.taskScope={scope:'list',list};const key=this.scopeKey;this.taskViews.set(key,emptyTaskView());this.rememberView(key,this.taskView(key));this.receiptFlash.clear();this.details(row);};
  if(this.detail){this.detail.requestClose(show);return;}show();
 }
 private async toggleFocused(row:WorkbenchRecord){
  if(this.session.busy.has(row.id))return;this.session.busy.add(row.id);this.session.rowError=undefined;
  try{const token=await this.sourceFor(row).setFocused(row,!row.focused);this.afterRowChange(row,(row.focused?'已取消关注：':this.goalsOpen?'已关注：':'已加入今日聚焦：')+(this.plugin.workbench.display(row)||'任务'),()=>token.undo());}
  catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
 }
 private async togglePinned(row:WorkbenchRecord){
  if(this.session.busy.has(row.id))return;this.session.busy.add(row.id);this.session.rowError=undefined;
  try{const token=await this.sourceFor(row).setPinned(row,!row.pinned);this.afterRowChange(row,(row.pinned?'已取消置顶：':'已置顶：')+(this.plugin.workbench.display(row)||'任务'),()=>token.undo(),'title-'+row.id);}
  catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
 }

 checkbox(parent:HTMLElement,row:WorkbenchRecord,locked=false){
  const done=row.state==='done';
  const cls='wb-checkbox wb-checkbox-btn'+(done?' is-done':row.state==='doing'?' is-doing':row.state==='paused'?' is-paused':row.state==='abandoned'?' is-abandoned':'');
  const box=node('button',parent,cls);box.type='button';
  box.addEventListener('click',event=>{
   if(box.disabled)return;
   if(event.shiftKey&&!row.problem&&!this.session.selecting&&!box.closest('.wb-kanban-wrap')){
    event.preventDefault();
    this.session.selecting=new Set([row.id]);this.session.selectAnchor=row.id;this.session.pendingFocus='select-'+row.id;
    void this.shell.render();return;
   }
   box.disabled=true;void this.toggleCheckbox(row,!done);
  });
  box.setAttribute('role','checkbox');box.setAttribute('aria-checked',row.state==='unknown'?'mixed':String(done));
  box.tabIndex=-1;box.setAttribute('aria-label',(done?'重新打开：':row.state==='paused'?'恢复：':'完成：')+(this.plugin.workbench.display(row)||'任务'));
  box.disabled=locked||!!row.problem||this.goalReadOnly||this.session.busy.has(row.id);box.dataset.wbFocus='check-'+row.id;
  if(done)icon(box,'check');else if(row.state==='paused')icon(box,'pause');else if(row.state==='abandoned')icon(box,'x');
 }
 async toggleCheckbox(row:WorkbenchRecord,done:boolean){
  if(this.session.busy.has(row.id))return;
  const source=this.sourceFor(row);
  let current:WorkbenchRecord|undefined;
  this.session.busy.add(row.id);
  try{current=(await source.snapshot()).byId.get(row.id);}
  catch{this.session.busy.delete(row.id);await this.shell.render();return;}
  finally{this.session.busy.delete(row.id);}
  if(!current){await this.shell.render();return;}
  if(current.state==='paused'){await this.mutatePaused(current,false);return;}
  const open=unresolvedDescendants(current);
  if(done&&open.length){
   const name=this.plugin.workbench.display(current)||'任务';
   this.session.gate={id:current.id,kind:'confirm'};this.session.pendingFocus='gate-confirm-'+current.id;this.session.announce('完成「'+name+'」前需确认：还有 '+open.length+' 项子任务未完成。按 Esc 取消。');await this.shell.render();return;
  }
  if(done&&current.parentId){await this.mutate(current,true);await this.proposeCompletion(current.parentId,source);return;}
  await this.mutate(current,done);
 }

 async proposeCompletion(parentId:string,source=this.taskSource){
  try{const parent=(await source.snapshot()).byId.get(parentId);
   const progress=parent?subtreeProgress(parent):undefined;
   if(!parent||parent.problem||(parent.state!=='pending'&&parent.state!=='doing')||!progress!.total||progress!.done<progress!.total)return;
   const name=this.plugin.workbench.display(parent)||'任务';
   this.session.gate={id:parentId,kind:'offer'};this.session.pendingFocus='gate-confirm-'+parentId;this.session.announce('子任务已全部完成，确认完成「'+name+'」？');await this.shell.render();
  }catch{void 0;}
 }

 openLinkedTask(row:WorkbenchRecord){
  const isGoal=this.plugin.goals.owns(row.path);
  const open=()=>{
   if(isGoal){
    if(!this.goalsOpen||this.goalSelection!==row.path){
     this.pendingDetailRow=row;
     this.selectGoal(row.path,false,'title-'+row.id);
     return;
    }
   }else if(this.goalsOpen){
    this.leaveGoals();
   }
   this.highlightAdded(row.id);
   this.details(row);
  };
  if(this.detail&&this.detail.row.id!==row.id)this.detail.requestClose(open);
  else open();
 }

 async toggleLinkedTask(row:WorkbenchRecord){
  if(row.problem||row.state==='abandoned'||row.state==='unknown')return;
  const isGoal=this.plugin.goals.owns(row.path);
  if(isGoal){
   const status=this.plugin.goals.taskFile(row.path).status(await this.plugin.data.read(row.path).catch(()=>''));
   if(status!=='active')return;
  }
  const done=row.state!=='done';
  if(done&&unresolvedDescendants(row).length){
   if(isGoal&&(!this.goalsOpen||this.goalSelection!==row.path))this.selectGoal(row.path,false);
   else if(!isGoal&&this.goalsOpen)this.leaveGoals();
  }
  await this.toggleCheckbox(row,done);
 }

 private openDetailEditor(row:WorkbenchRecord){
  const lists=this.goalsOpen?[]:visibleLists(readLists(this.plugin.settings)).map(list=>list.name);
  if(!lists.includes(row.list))lists.push(row.list);
  const editor=new DetailModal(this.plugin,row,lists,undo=>{this.afterRowChange(row,'已删除：'+(this.plugin.workbench.display(row)||'任务'),()=>undo.undo(),undefined,true);void this.shell.render();},{
   closed:()=>{if(this.detail===editor){this.detail=undefined;this.detailReturnId=row.id;}void this.shell.render();},
   mutated:(message,undo)=>{
    if(undo)this.offerUndo(message,()=>undo.undo());
    else this.shell.notify(message);
    void this.shell.render();
   },
   openChild:child=>this.details(child),
   batchAddSubtasks:task=>this.openBatchSubtaskAdd(task),
   source:this.sourceFor(row),readonly:this.goalReadOnly,
   goalTitle:row.goalTitle,
   openGoal:row.goalPath?(path,id)=>this.selectGoal(path,false,'title-'+id):undefined,
   logProgress:this.goalReadOnly?undefined:(task,kind)=>{void this.shell.logProgress(task,kind);},
   focusState:()=>this.plugin.focus.state,
   requestFocus:task=>this.requestFocus(task),
   runStage:(task,stage,write)=>this.withFocusStageTransition(task,stage,write),
   renderRelatedRecords:(host,task,open)=>this.shell.renderRelatedRecords(host,task,open),
   revealRecord:record=>this.shell.revealRecord(record),
   tagSuggestions:()=>this.availableTaskTags(),
   copied:(message,ok)=>{
    this.shell.notify(message,ok?'ok':'error');
    if(ok)this.session.announce(message);
   },
   undo:()=>void this.runUndo()
  });this.detail=editor;this.detailReturnId=undefined;this.session.pendingFocus='detail-name';
 }

 details(row:WorkbenchRecord){
  if(this.detail){if(this.detail.row.id===row.id)return;this.detail.requestClose(()=>this.details(row));return;}
  this.openDetailEditor(row);void this.shell.render();
 }

 private showListMoveMenu(anchor:HTMLElement,row:WorkbenchRecord){
  const names=visibleLists(readLists(this.plugin.settings)).map(list=>list.name).filter(name=>name!==row.list);
  showMoveMenu(anchor,names,name=>void this.mutateMove(row,name));
 }
 private showStructureMenu(anchor:HTMLElement,row:WorkbenchRecord){
  const menu=new Menu();
  if(row.depth<3)this.structureItem(menu,'添加子任务','plus',row,undefined,()=>{this.session.gate=undefined;this.session.stepAdd=row.id;this.session.collapsedSteps.delete(row.id);this.session.rowError=undefined;this.session.pendingFocus='step-add-'+row.id;void this.shell.render();});
  if(row.depth<3)this.structureItem(menu,row.depth===2?'批量添加孙任务…':'批量添加子任务…','list-plus',row,undefined,()=>this.openBatchSubtaskAdd(row));
  const order=this.siblingOrder(row);
  this.structureItem(menu,'提升一级','indent-decrease',row,row.parentId?undefined:'根任务已经在最外层了',()=>void this.structure(row,'promote'));
  this.structureItem(menu,'降为子任务','indent-increase',row,this.demoteBlock(row),()=>void this.structure(row,'demote'));
  menu.addSeparator();
  this.structureItem(menu,'上移','arrow-up',row,order.index<=0?'已经在最前面':undefined,()=>void this.structure(row,'up'));
  this.structureItem(menu,'下移','arrow-down',row,order.index<0||order.index>=order.count-1?'已经在最后面':undefined,()=>void this.structure(row,'down'));
  menu.addSeparator();
  this.structureItem(menu,'剪切','scissors',row,undefined,()=>this.cutRow(row));
  if(!this.goalsOpen&&!row.goalPath)this.structureItem(menu,'移动到清单','folder-input',row,undefined,()=>this.showListMoveMenu(anchor,row));
  showMenuAt(anchor,menu);
 }
 private showColumnMoveMenu(anchor:HTMLElement,row:WorkbenchRecord,board:{group:BoardGroup;columns:BoardColumn[]}){
  const menu=new Menu();
  for(const col of board.columns){
   if(board.group==='due'&&col.addDefaults.due===undefined)continue;
   const current=col.rows.some(item=>item.path===row.path&&item.id===row.id);
   const blocked=board.group==='list'&&(!!row.goalPath||col.key==='__goals__');
   menu.addItem(item=>item.setTitle(col.title).setChecked(current).setDisabled(current||blocked||!!row.problem).onClick(()=>void this.handleBoardDrop(row,board.group,col)));
  }
  showMenuAt(anchor,menu);
 }
 private availableTaskTags():TaskTagCount[] {
  const merged=new Map<string,number>();
  for(const item of this.scopeTags)merged.set(item.tag,item.count);
  const allRows=[...this.rowByKey.values()];
  for(const item of collectScopeTags(allRows,false)){
   if(!merged.has(item.tag))merged.set(item.tag,item.count);
  }
  return [...merged.entries()].map(([tag,count])=>({tag,count}));
 }
 private async copyTasks(rows:WorkbenchRecord[],format:TaskCopyFormat){
  if(!rows.length)return;
  const text=formatTaskCopyText(rows,format,{
   display:row=>this.plugin.workbench.display(row),
   sanitizeInline:(raw,path)=>this.plugin.data.sanitize(raw,path).text,
  });
  const ok=await copyText(text);
  if(!ok){this.shell.notify('复制失败','error');return;}
  const message=rows.length===1
   ?(format==='plain'?'已复制任务文本':'已复制为 Markdown')
   :(format==='plain'?'已复制 '+rows.length+' 条任务文本':'已复制 '+rows.length+' 条任务为 Markdown');
  this.shell.notify(message,'ok');
  this.session.announce(message);
 }
 private openTaskTagModal(row:WorkbenchRecord){
  if(this.session.busy.has(row.id)||this.session.batchBusy)return;
  new TaskTagModal(this.plugin.app,{
   title:'设置标签',
   subtitle:this.plugin.workbench.display(row)||'未命名任务',
   mode:'single',
   initialTags:taskTags(row),
   suggestions:this.availableTaskTags(),
   onSave:async diff=>{
    const source=this.sourceFor(row);
    const base=source.details(row);
    const next=applyTaskTagEdits(base,diff);
    if(!next.changed)return;
    this.session.busy.add(row.id);this.session.rowError=undefined;
    try{
     const change=await source.edit(row,{...base,title:next.title,note:next.note});
     this.afterRowChange(row,'已更新任务标签',()=>change.undo(),'title-'+row.id);
    }finally{
     this.session.busy.delete(row.id);
     await this.shell.render();
    }
   },
  }).open();
 }
 private openBatchTagModal(rows:WorkbenchRecord[]){
  if(!rows.length||this.session.batchBusy)return;
  new TaskTagModal(this.plugin.app,{
   title:'批量设置标签（'+rows.length+' 项）',
   subtitle:'对已选中的 '+rows.length+' 条任务统一添加或移除标签',
   mode:'batch',
   initialTags:[],
   presentTags:collectScopeTags(rows,false),
   suggestions:this.availableTaskTags(),
   onSave:async diff=>{
    await this.batchTags(rows,diff);
   },
  }).open();
 }
 batchTags(rows:WorkbenchRecord[],diff:{add:string[];remove:string[]}){
  return this.runBatch(rows,async(row,collect)=>{
   const source=this.sourceFor(row);
   const base=source.details(row);
   const next=applyTaskTagEdits(base,diff);
   if(!next.changed)return;
   const change=await source.edit(row,{...base,title:next.title,note:next.note});
   collect(change.undo);
  });
 }
 rowMenu(anchor:HTMLElement,row:WorkbenchRecord,options:{event?:MouseEvent;locked?:boolean;board?:{group:BoardGroup;columns:BoardColumn[]}}={}){
  const menu=new Menu();const locked=!!options.locked||!!row.problem;
  if(this.goalReadOnly){
   addSubmenuItem(menu,anchor,{
    title:'复制',icon:'copy',
    fill:sub=>fillTaskCopyMenu(sub,format=>void this.copyTasks([row],format)),
   });
   menu.addItem(item=>item.setTitle('打开原笔记').setIcon('file-text').onClick(()=>{void openSource(this.plugin,row).catch(error=>new Notice(errorText(error)));}));
   showMenuAt(anchor,menu,options.event);return;
  }
  menu.addItem(item=>item.setTitle('编辑详情').setIcon('pencil').onClick(()=>this.details(row)));
  addSubmenuItem(menu,anchor,{
   title:this.plugin.t('taskCapture'),icon:'notebook-pen',disabled:locked,
   fill:sub=>taskCaptureMenu(this.plugin,kind=>{void this.shell.logProgress(row,kind);},sub),
  });
  if((row.state==='pending'||row.state==='doing')&&!locked){
   const focusingThis=this.isActivelyFocusing(row);
   if(focusingThis){
    const paused=this.plugin.focus.state?.phase==='paused';
    addSubmenuItem(menu,anchor,{
     title:'专注中',icon:'timer',
     fill:sub=>{
      sub.addItem(item=>item.setTitle(this.plugin.t(paused?'focusResume':'focusPause')).setIcon(paused?'play':'pause').onClick(()=>this.plugin.focus.togglePause()));
      sub.addItem(item=>item.setTitle(this.plugin.t('focusImmersive')).setIcon('maximize-2').onClick(()=>this.requestFocus(row,{openImmersive:true})));
      sub.addItem(item=>item.setTitle(this.plugin.t('nowStop')).setIcon('square').onClick(()=>void this.stopCurrentFocus()));
     },
    });
   }else{
    menu.addItem(item=>item.setTitle(this.plugin.t('focusTaskStart')).setIcon('timer').onClick(()=>this.requestFocus(row)));
   }
  }
  if(row.state==='pending'||row.state==='doing'){
   menu.addItem(item=>item.setTitle(row.state==='doing'?'退出进行中':'标记为进行中').setIcon(row.state==='doing'?'pause':'play').setDisabled(locked).onClick(()=>void this.mutateStage(row,row.state==='doing'?'pending':'doing')));
  }
  menu.addItem(item=>item.setTitle(row.focused?'取消关注':this.focusAction).setIcon('star').setDisabled(locked).onClick(()=>this.toggleFocused(row)));
  menu.addSeparator();
  addSubmenuItem(menu,anchor,{
   title:'复制',icon:'copy',
   fill:sub=>fillTaskCopyMenu(sub,format=>void this.copyTasks([row],format)),
  });
  const rowTags=taskTags(row);
  addSubmenuItem(menu,anchor,{
   title:'排期与属性',icon:'sliders-horizontal',disabled:locked,
   fill:sub=>{
    sub.addItem(item=>item.setTitle(row.scheduled?'改计划日期':'设置计划日期').setIcon('calendar-clock').setDisabled(locked).onClick(()=>this.showScheduledMenu(anchor,row)));
    sub.addItem(item=>item.setTitle(row.due?'改截止日期':'设置截止日期').setIcon('calendar').setDisabled(locked).onClick(()=>this.showDueMenu(anchor,row)));
    sub.addItem(item=>item.setTitle(row.priority==='normal'?'设置优先级':'优先级：'+priorities[row.priority].label).setIcon('flag').setDisabled(locked).onClick(()=>this.showPriorityMenu(anchor,row)));
    sub.addItem(item=>item.setTitle(rowTags.length?'标签：'+rowTags.slice(0,2).join(' ')+(rowTags.length>2?'…':''):'设置标签').setIcon('tag').setDisabled(locked).onClick(()=>this.openTaskTagModal(row)));
    sub.addItem(item=>item.setTitle('设置重复').setIcon('repeat').setDisabled(locked).onClick(()=>this.showRecurrenceMenu(anchor,row)));
    sub.addSeparator();
    sub.addItem(item=>item.setTitle(row.pinned?'取消置顶':'置顶任务').setIcon(row.pinned?'pin-off':'pin').setDisabled(locked).onClick(()=>this.togglePinned(row)));
   },
  });
  if(options.board){
   menu.addItem(item=>item.setTitle('移至列…').setIcon('columns-3').setDisabled(locked).onClick(()=>this.showColumnMoveMenu(anchor,row,options.board!)));
  }
  menu.addItem(item=>item.setTitle('层级与移动…').setIcon('git-branch').setDisabled(locked).onClick(()=>this.showStructureMenu(anchor,row)));
  const clip=this.session.clipboard;
  if(clip)this.structureItem(menu,'粘贴为子任务','corner-down-left',row,this.pasteBlock(row,clip,'child'),()=>void this.pasteRow(row,'child'));
  if(clip)this.structureItem(menu,'粘贴为兄弟','corner-down-right',row,this.pasteBlock(row,clip,'sibling'),()=>void this.pasteRow(row,'sibling'));
  if(!options.board&&!row.problem&&!this.session.selecting){
   menu.addItem(item=>item.setTitle('批量选择').setIcon('check-square').onClick(()=>{
    this.session.selecting=new Set([row.id]);this.session.selectAnchor=row.id;this.session.pendingFocus='select-'+row.id;void this.shell.render();
   }));
  }
  menu.addSeparator();
  if(row.state==='abandoned')menu.addItem(item=>item.setTitle('重新打开').setIcon('rotate-ccw').setDisabled(!!row.problem).onClick(()=>void this.mutateAbandoned(row,false)));
  else if(row.state==='done')menu.addItem(item=>item.setTitle('重新打开').setIcon('rotate-ccw').setDisabled(!!row.problem).onClick(()=>void this.mutate(row,false)));
  else if(row.state==='paused')menu.addItem(item=>item.setTitle('恢复').setIcon('rotate-ccw').setDisabled(!!row.problem).onClick(()=>void this.mutatePaused(row,false)));
  else{
   addSubmenuItem(menu,anchor,{
    title:'暂停或取消',icon:'pause',disabled:!!row.problem,
    fill:sub=>{
     sub.addItem(item=>item.setTitle('暂停').setIcon('pause').setDisabled(!!row.problem).onClick(()=>void this.mutatePaused(row,true)));
     sub.addItem(item=>item.setTitle('取消').setIcon('x-circle').setDisabled(!!row.problem).onClick(()=>void this.mutateAbandoned(row,true)));
    },
   });
  }
  menu.addItem(item=>item.setTitle('打开'+this.originOf(row)).setIcon('file-text').onClick(()=>{void openSource(this.plugin,row).catch(error=>new Notice(errorText(error)));}));
  menu.addSeparator();
  menu.addItem(item=>item.setTitle(row.blockedBy?'删除 · '+structureReason(row):'删除').setIcon('trash-2').setDisabled(!!row.problem||!!row.blockedBy).onClick(()=>new DeleteModal(this.plugin,{title:'删除任务',target:this.plugin.workbench.display(row),hint:[descendants(row).length?'任务与它下面的 '+descendants(row).length+' 条子任务（含孙任务）将一起从'+this.originOf(row)+'移除。':'该任务及其附属备注将从'+this.originOf(row)+'移除。','可在当前工作台撤销最近一次操作；插件重载或日记继续编辑后，需从笔记历史恢复。'],remove:()=>this.sourceFor(row).remove(row),deleted:undo=>{this.afterRowChange(row,'已删除：'+(this.plugin.workbench.display(row)||'任务'),()=>undo.undo(),undefined,true);void this.shell.render();}}).open()));
  showMenuAt(anchor,menu,options.event);
 }
 structureItem(menu:Menu,title:string,iconName:string,row:WorkbenchRecord,blocked:string|undefined,run:()=>void){
  const reason=row.problem??(structureReason(row)||blocked);
  menu.addItem(item=>{item.setTitle(reason?title+' · '+reason:title).setIcon(iconName).onClick(run);if(reason)item.setDisabled(true);});
 }
 siblingOrder(row:WorkbenchRecord){
  const parent=row.parentId?this.findAncestor(row,row.parentId):undefined;
  const siblings=parent?parent.children:[...this.rowByKey.values()].filter(item=>row.goalPath?!item.parentId&&item.path===row.path:!item.parentId&&!item.goalPath&&item.list===row.list);
  const index=siblings.findIndex(sibling=>sibling.id===row.id);
  return {index,count:siblings.length,previous:index>0?siblings[index-1]:undefined};
 }
 demoteBlock(row:WorkbenchRecord){
  if(row.depth>=3)return '孙任务不能再降级';
  const order=this.siblingOrder(row);
  if(order.index<=0)return '没有上一个兄弟';
  if(order.previous&&order.previous.depth+1+maxRelativeDepth(row)>3)return '降级后会有第四层';
  return undefined;
 }
 pasteBlock(row:WorkbenchRecord,clip:{id:string;name:string;path:string},mode:'child'|'sibling'){
  if(clip.path!==row.path)return row.goalPath||this.plugin.goals.owns(clip.path)?'暂不支持跨笔记粘贴':'剪切的任务在另一篇日记里';
  if(clip.id===row.id)return '不能粘贴到它自己下面';
  const source=this.rowByKey.get(clip.path+'\0'+clip.id)??this.rowIndex.get(clip.id);
  if(source&&[...walk(source)].some(entry=>entry.id===row.id))return '不能粘贴到它自己的子任务里';
  if(mode==='child'&&row.depth>=3)return '孙任务不能再添加子任务';
  const depth=mode==='child'?row.depth+1:row.parentId?(this.findAncestor(row,row.parentId)?.depth??0)+1:1;
  if(source&&depth+maxRelativeDepth(source)>3)return '粘贴后会有第四层';
  return undefined;
 }

 private offerUndo(text:string,run:()=>Promise<unknown>,persistent=false){
  this.session.undoAction={label:'撤销',run};
  this.session.flash(text,'ok',persistent?0:undefined,true);
  this.session.announce(text+'。可按 '+modKey()+'+Z 撤销。');
 }
 afterRowChange(row:WorkbenchRecord,text:string,run:()=>Promise<unknown>,focus?:string,persistent=false){
  this.offerUndo(text,run,persistent);
  const rootId=row.ancestors[0]??row.id;
  if(focus)this.session.pendingFocus=focus;
  else if(row.parentId){
   const parent=this.findAncestor(row,row.parentId);
   const siblings=parent?.children.map(child=>'title-'+child.id)??[];
   this.session.pendingFocus=neighborKey(siblings,'title-'+row.id)??'title-'+row.parentId;
  }
  else if(this.taskOrder.length)this.session.pendingFocus=neighborKey(this.taskOrder,'title-'+rootId);
 }
 private failRow(id:string,error:unknown){const text=errorText(error);this.session.rowError={id,text};this.shell.notify(text,'error');this.session.announce(text);}
 async runUndo(){
  const action=this.session.undoAction;if(!action)return;this.session.undoAction=undefined;this.session.echo=undefined;
  try{await action.run();this.shell.notify('已撤销');this.session.announce('已撤销');}
  catch(error){this.session.flash(errorText(error),'error');this.session.announce(this.session.message);}
  await this.shell.render();
 }
 showPriorityMenu(anchor:HTMLElement,row:WorkbenchRecord){
  showTaskPriorityMenu(anchor,row.priority,value=>void this.applyPriority(row,value));
 }
 async applyPriority(row:WorkbenchRecord,priority:Priority){
  if(row.priority===priority||this.session.busy.has(row.id))return;this.session.busy.add(row.id);this.session.rowError=undefined;
  try{
   const source=this.sourceFor(row);
   const token=await source.edit(row,{...source.details(row),priority});
   this.afterRowChange(row,priority==='normal'?'已清除优先级':'优先级已设为「'+priorities[priority].label+'」',()=>token.undo(),'title-'+row.id);
  }catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
 }
 showScheduledMenu(anchor:HTMLElement,row:WorkbenchRecord){
  showTaskScheduledMenu(anchor,this.plugin.app,row.scheduled,this.plugin.workbench.capture.environment.now(),'task',date=>void this.applyScheduled(row,date));
 }
 async applyScheduled(row:WorkbenchRecord,scheduled:string){
  if(this.session.busy.has(row.id))return;this.session.busy.add(row.id);this.session.rowError=undefined;
  try{
   const source=this.sourceFor(row);
   const token=await source.edit(row,{...source.details(row),scheduled});
   const text=scheduled?'计划日期已设为 '+shortDate(scheduled,calendarDate(localCalendar(this.plugin.workbench.capture.environment.now()))):'计划日期已清除';
   this.afterRowChange(row,text,()=>token.undo(),'title-'+row.id);
  }catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
 }
 async applyDates(row:WorkbenchRecord,scheduled:string,due:string){
  if(this.session.busy.has(row.id))return;this.session.busy.add(row.id);this.session.rowError=undefined;
  try{
   const source=this.sourceFor(row);
   const token=await source.edit(row,{...source.details(row),scheduled,due});
   const today=calendarDate(localCalendar(this.plugin.workbench.capture.environment.now()));
   const text=due||scheduled?'日期已更新为 '+(scheduled||due?shortDate(scheduled||due,today):''):'已清除日期';
   this.afterRowChange(row,text,()=>token.undo(),'title-'+row.id);
  }catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
 }
 showDueMenu(anchor:HTMLElement,row:WorkbenchRecord){
  showTaskDueMenu(anchor,this.plugin.app,row.due,this.plugin.workbench.capture.environment.now(),'task',due=>void this.applyDue(row,due));
 }
 async applyDue(row:WorkbenchRecord,due:string){
  if(this.session.busy.has(row.id))return;this.session.busy.add(row.id);this.session.rowError=undefined;
  try{
   const source=this.sourceFor(row);
   const token=await source.edit(row,{...source.details(row),due});
   const text=due?'截止日期已设为 '+shortDate(due,calendarDate(localCalendar(this.plugin.workbench.capture.environment.now()))):'截止日期已清除';
   this.afterRowChange(row,text,()=>token.undo(),'title-'+row.id);
  }catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
 }
 private showRecurrenceMenu(anchor:HTMLElement,row:WorkbenchRecord){
  showTaskRecurrenceMenu(anchor,this.plugin.app,row.recurrence??'',(recurrence,message)=>void this.applyRecurrence(row,recurrence,message));
 }
 private async applyRecurrence(row:WorkbenchRecord,recurrence:string,message:string){
  if(this.session.busy.has(row.id))return;
  this.session.busy.add(row.id);this.session.rowError=undefined;
  try{
   const source=this.sourceFor(row);
   const change=await source.edit(row,{...source.details(row),recurrence});
   this.afterRowChange(row,message,change.undo,'title-'+row.id);
  }catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
 }
 private renderRecurrence(parent:HTMLElement,row:WorkbenchRecord,extra=''){
  if(!row.recurrenceRule)return;
  const badge=node('span',parent,'wb-meta-recur wb-badge-recur'+(extra?' '+extra:''));
  icon(badge,'repeat');node('span',badge,'',formatRecurrenceLabel(row.recurrenceRule));
  setTooltip(badge,'重复规则：'+row.recurrenceRule.raw);
 }
 rowKey(event:KeyboardEvent,title:HTMLElement,row:WorkbenchRecord){
  const key=event.key;if(event.isComposing)return;
  const mod=event.ctrlKey||event.metaKey;
  if(!this.goalReadOnly&&mod&&(key==='['||key===']')){event.preventDefault();void this.structure(row,key==='['?'promote':'demote');return;}
  if(mod&&(key==='ArrowUp'||key==='ArrowDown')){event.preventDefault();this.jumpRow(title,row,key==='ArrowUp'?'parent':'child');return;}
  if(!this.goalReadOnly&&event.altKey&&(key==='ArrowUp'||key==='ArrowDown')){event.preventDefault();void this.structure(row,key==='ArrowUp'?'up':'down');return;}
  if(key!=='Enter'&&key!=='ArrowDown'&&key!=='ArrowUp'&&key!==' '&&key!=='Spacebar'&&key!=='Escape'&&key!=='p'&&key!=='P'&&key!=='d'&&key!=='D'&&key!=='w'&&key!=='W'&&key!=='t'&&key!=='T'&&key!=='a'&&key!=='A'&&key!=='f'&&key!=='F'&&key!=='s'&&key!=='S'&&key!=='z'&&key!=='Z'&&key!=='['&&key!==']')return;
  if(event.altKey||mod)return;
  if(key==='['||key===']'){if(!row.children.length)return;event.preventDefault();const closed=this.foldClosed(row,'');if(key==='['?!closed:closed)this.toggleFold(row,'steps-toggle-'+row.id);return;}
  if(key==='p'||key==='P'){if(row.problem||this.goalReadOnly)return;event.preventDefault();this.showPriorityMenu(title,row);return;}
  if(key==='w'||key==='W'){if(row.problem||this.goalReadOnly)return;event.preventDefault();this.showScheduledMenu(title,row);return;}
  if(key==='d'||key==='D'){if(row.problem||this.goalReadOnly)return;event.preventDefault();this.showDueMenu(title,row);return;}
  if(key==='t'||key==='T'){if(row.problem||this.goalReadOnly)return;event.preventDefault();void this.togglePinned(row);return;}
  if(key==='a'||key==='A'){if(!this.canAddChildren(row))return;event.preventDefault();this.session.gate=undefined;this.session.stepAdd=row.id;this.session.collapsedSteps.delete(row.id);this.session.rowError=undefined;this.session.pendingFocus='step-add-'+row.id;void this.shell.render();return;}
  if(key==='f'||key==='F'){if(row.problem||this.goalReadOnly)return;event.preventDefault();void this.toggleFocused(row);return;}
  if(key==='s'||key==='S'){if(row.problem||this.goalReadOnly||(row.state!=='pending'&&row.state!=='doing'))return;event.preventDefault();void this.mutateStage(row,row.state==='doing'?'pending':'doing');return;}
  if(key==='z'||key==='Z'){if(row.problem||this.goalReadOnly||(row.state!=='pending'&&row.state!=='doing'))return;event.preventDefault();this.requestFocus(row);return;}
  if(key==='Enter'){event.preventDefault();this.details(row);return;}
  if(key==='Escape'){title.blur();return;}
  const board=title.closest('.wb-kanban-wrap');
  const list=title.closest('.wb-list');
  if(!list&&!board)return;
  if(key===' '||key==='Spacebar'){
   event.preventDefault();
   const host=title.closest('.wb-kcard')??title.closest('.wb-subtask')??title.closest('.wb-item');
   const box=host?.querySelector<HTMLButtonElement>('.wb-checkbox');
   if(box&&!box.disabled)box.click();
   return;
  }
  event.preventDefault();
  if(board){
   const col=title.closest('.wb-kanban-col');
   const titles=Array.from((col??board).querySelectorAll<HTMLElement>('.wb-kcard-title'));
   const next=titles[titles.indexOf(title)+(key==='ArrowDown'?1:-1)];
   if(next)next.focus();
   return;
  }
  const titles=Array.from(list!.querySelectorAll<HTMLElement>('.wb-item-title, .wb-subtask-title'));
  const next=titles[titles.indexOf(title)+(key==='ArrowDown'?1:-1)];
  if(next)next.focus();
 }
 gateConfig(row:WorkbenchRecord){
  if(!this.session.gate||row.problem||(row.state!=='pending'&&row.state!=='doing'))return undefined;
  if(this.session.gate.kind==='confirm'){
   const open=unresolvedDescendants(row);
   const completable=open.filter(item=>!item.problem&&item.state!=='unknown');
   return open.length?{text:'还有 '+open.length+' 项子任务未完成',confirm:'仍然完成',allOpen:completable.length===open.length?completable:undefined}:undefined;
  }
  const progress=subtreeProgress(row);
  return progress.total&&progress.done>=progress.total?{text:'子任务已全部完成（'+progress.done+'/'+progress.total+'）',confirm:'完成任务'}:undefined;
 }
 renderGate(parent:HTMLElement,row:WorkbenchRecord,config:{text:string;confirm:string;allOpen?:WorkbenchRecord[]}){
  const strip=node('div',parent,'wb-gate');strip.setAttribute('role','group');strip.setAttribute('aria-label',config.text);
  node('span',strip,'wb-gate-text',config.text);
  const confirm=button(strip,config.confirm,async()=>{const offer=this.session.gate?.kind==='offer';this.session.gate=undefined;if(await this.mutate(row,true)&&offer&&row.parentId)await this.proposeCompletion(row.parentId,this.sourceFor(row));},'wb-text-button wb-gate-confirm');confirm.dataset.wbFocus='gate-confirm-'+row.id;
  if(config.allOpen?.length){
   const completeAll=button(strip,'连同子任务完成',async()=>{
    this.session.gate=undefined;
    await this.completeSubtree(row,config.allOpen!);
   },'wb-text-button wb-gate-all');
   completeAll.dataset.wbFocus='gate-all-'+row.id;
  }
  button(strip,'先不',()=>{this.session.gate=undefined;this.session.pendingFocus='check-'+row.id;void this.shell.render();},'wb-text-button');
  strip.addEventListener('keydown',event=>{if(event.key!=='Escape')return;event.preventDefault();this.session.gate=undefined;this.session.pendingFocus='check-'+row.id;void this.shell.render();});
 }
 private async completeSubtree(row:WorkbenchRecord,open:WorkbenchRecord[]){
  if(this.session.busy.has(row.id)||this.session.batchBusy)return;
  const targets=[...open,row];
  this.session.batchBusy=true;this.session.rowError=undefined;
  const prevFocus=targets.some(item=>this.isFocusedTask(item))?this.plugin.focus.state:undefined;
  const prevImmersive=this.focusImmersive;
  const prevPending=this.pendingFocusSwitch;
  const now=Date.now();
  const autoDelta=prevFocus&&prevFocus.phase!=='settling'&&!needsSpentConfirm(prevFocus,now)?pendingSpentDelta(prevFocus,now):0;
  const today=calendarDate(localCalendar(this.plugin.capture.environment.now()));
  let loggedFocused=false;
  if(prevFocus){this.plugin.focus.complete();this.focusImmersive=false;this.pendingFocusSwitch=undefined;}
  try{
   const result=await applyTaskBatch(targets,async(item,remember)=>{
    const latest=(await this.sourceFor(item).snapshot()).byId.get(item.id);
    if(!latest||latest.state==='done'||latest.state==='abandoned')return;
    const isFocused=!!prevFocus&&focusTaskKey(prevFocus)===taskKey(latest);
    const opts=isFocused&&autoDelta>0?{addSpentMinutes:autoDelta}:undefined;
    const change=await this.sourceFor(latest).setStage(latest,'done',opts);
    if(opts)loggedFocused=true;
    remember(change.undo);
   },()=>{});
   if(loggedFocused&&autoDelta>0&&prevFocus){
    this.plugin.focus.markSpentLogged((prevFocus.spentLogged??0)+autoDelta,today);
   }
   const name=this.plugin.workbench.display(row)||'任务';
   if(result.undo){
    this.afterRowChange(row,'已完成「'+name+'」及 '+open.length+' 项子任务',result.undo,'title-'+row.id);
   }else if(prevFocus){
    this.plugin.focus.restoreState(prevFocus);
    this.focusImmersive=prevImmersive;
    this.pendingFocusSwitch=prevPending;
   }
   if(result.failed.length)this.failRow(row.id,result.failed[0].error);
  }finally{this.session.batchBusy=false;await this.shell.render();}
 }
 exitSelection(){this.session.selecting=undefined;this.session.selectAnchor=undefined;this.session.pendingFocus='filters-toggle';void this.shell.render();}
 selectBox(parent:HTMLElement,row:WorkbenchRecord){
  const hit=node('label',parent,'wb-check-hit');
  const state=this.taskView(this.scopeKey).state;
  const allowed=state==='active'?(row.state==='pending'||row.state==='doing'):state==='doing'?row.state==='doing':row.state===state;
  const box=node('input',hit,'wb-checkbox wb-select-box');box.type='checkbox';box.checked=!!this.session.selecting?.has(row.id);box.disabled=!!row.problem||!allowed;box.tabIndex=-1;
  box.setAttribute('aria-label','选择：'+(this.plugin.workbench.display(row)||'任务'));box.dataset.wbFocus='select-'+row.id;
  box.addEventListener('click',event=>this.toggleSelect(row.id,event.shiftKey,box.checked));
 }
 batchBoxes(){const list=this.batch?.list;if(!list?.isConnected)return [];return Array.from(list.querySelectorAll<HTMLInputElement>('.wb-select-box')).filter(box=>!box.disabled);}
 batchChosen(){const set=this.session.selecting;if(!set)return [];return this.batchBoxes().map(box=>box.dataset.wbFocus!.slice('select-'.length)).filter(id=>set.has(id)).map(id=>this.rowIndex.get(id)).filter((row):row is WorkbenchRecord=>!!row);}
 toggleSelect(id:string,range:boolean,checked:boolean){
  const set=this.session.selecting;if(!set)return;
  const order=this.batchBoxes().map(box=>box.dataset.wbFocus!.slice('select-'.length));
  const from=range&&this.session.selectAnchor?order.indexOf(this.session.selectAnchor):-1;const to=order.indexOf(id);
  if(from>=0&&to>=0)for(let i=Math.min(from,to);i<=Math.max(from,to);i++){if(checked)set.add(order[i]);else set.delete(order[i]);}
  else if(checked)set.add(id);else set.delete(id);
  this.session.selectAnchor=id;this.syncSelection();
 }
 selectAll(){
  const set=this.session.selecting;if(!set)return;
  const ids=this.batchBoxes().map(box=>box.dataset.wbFocus!.slice('select-'.length));
  if(ids.length&&ids.every(id=>set.has(id)))set.clear();else for(const id of ids)set.add(id);
  this.session.selectAnchor=undefined;this.syncSelection();
 }
 syncSelection(){
  const batch=this.batch;if(!batch||!batch.list.isConnected){this.batch=undefined;return;}
  const set=this.session.selecting;if(!set)return;
  const boxes=this.batchBoxes();
  for(const box of boxes){const on=set.has(box.dataset.wbFocus!.slice('select-'.length));box.checked=on;box.closest<HTMLElement>('.wb-item, .wb-subtask')?.classList.toggle('is-selected',on);}
  const chosen=boxes.filter(box=>set.has(box.dataset.wbFocus!.slice('select-'.length))).length;
  batch.count.textContent='已选 '+chosen+' 项';
  batch.selectAll.textContent=boxes.length&&chosen===boxes.length?'取消全选':'全选本页';
  this.renderBatchActions(batch,chosen);
  this.syncBatchProgress();
 }
 renderBatchActions(batch:BatchView,chosenCount:number){
  batch.actions.replaceChildren();
  if(!chosenCount)return;
  const state=batch.state;
  if(state==='active'||state==='doing'){
   button(batch.actions,'完成',()=>void this.batchState(this.batchChosen(),true),'wb-text-button');
   button(batch.actions,'暂停',()=>void this.batchPause(this.batchChosen()),'wb-text-button');
   button(batch.actions,'取消',()=>void this.batchAbandon(this.batchChosen()),'wb-text-button');
   const sched=button(batch.actions,'设计划日',()=>{
    const picked=this.batchChosen();
    const dates=new Set(picked.map(row=>row.scheduled));
    const current=dates.size===1?picked[0]?.scheduled:undefined;
    showTaskScheduledMenu(sched,this.plugin.app,current,this.plugin.capture.environment.now(),'batch',date=>void this.batchScheduled(picked,date));
   },'wb-text-button');sched.dataset.wbFocus='batch-scheduled';
   const due=button(batch.actions,'改期',()=>{
    const picked=this.batchChosen();
    const dates=new Set(picked.map(row=>row.due));
    const current=dates.size===1?picked[0]?.due:undefined;
    showTaskDueMenu(due,this.plugin.app,current,this.plugin.capture.environment.now(),'batch',date=>void this.batchDue(picked,date));
   },'wb-text-button');due.dataset.wbFocus='batch-due';
   const focus=this.batchChosen().some(row=>!row.focused);
   const toggle=button(batch.actions,focus?this.focusAction:'取消关注',()=>this.batchFocus(this.batchChosen(),focus),'wb-text-button');
   toggle.dataset.wbFocus='batch-focus';
   const pin=this.batchChosen().some(row=>!row.pinned);
   const pinToggle=button(batch.actions,pin?'置顶':'取消置顶',()=>this.batchPin(this.batchChosen(),pin),'wb-text-button');
   pinToggle.dataset.wbFocus='batch-pin';
  }
  else button(batch.actions,state==='paused'?'恢复':'重新打开',()=>void this.batchReopen(this.batchChosen(),state),'wb-text-button');
  const copyBtn=button(batch.actions,'复制',()=>{
   const picked=this.batchChosen();
   showTaskCopyMenu(copyBtn,format=>void this.copyTasks(picked,format),picked.length);
  },'wb-text-button wb-batch-copy');
  copyBtn.dataset.wbFocus='batch-copy';
  copyBtn.setAttribute('aria-haspopup','menu');
  const tagBtn=button(batch.actions,'标签',()=>this.openBatchTagModal(this.batchChosen()),'wb-text-button wb-batch-tags');
  tagBtn.dataset.wbFocus='batch-tags';
  if(!this.goalsOpen&&this.batchChosen().some(row=>!row.goalPath)){const move=button(batch.actions,'移动到清单',()=>{const chosen=this.batchChosen().filter(row=>!row.goalPath);showMoveMenu(move,visibleLists(readLists(this.plugin.settings)).map(list=>list.name).filter(name=>!chosen.some(row=>row.list===name)),name=>void this.batchMove(chosen,name));},'wb-text-button');}
  button(batch.actions,'删除',()=>this.confirmBatchDelete(this.batchChosen()),'wb-text-button wb-batch-danger');
  for(const control of Array.from(batch.actions.querySelectorAll('button')))control.disabled=this.session.batchBusy;
 }
 syncBatchProgress(){
  const batch=this.batch;if(!batch||!batch.bar.isConnected)return;
  const progress=this.session.batchProgress;
  batch.progress.hidden=!progress;
  batch.progress.textContent=progress?'正在处理 '+progress.done+'/'+progress.total:'';
  batch.bar.setAttribute('aria-busy',String(!!this.session.batchBusy));
  for(const control of Array.from(batch.actions.querySelectorAll('button')))control.disabled=!!this.session.batchBusy;
 }
 renderBatchBar(parent:HTMLElement,list:HTMLElement,state:BatchState){
  const bar=node('div',parent,'wb-batch');bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','批量操作');
  const count=node('span',bar,'wb-batch-count','已选 0 项');
  const selectAll=button(bar,'全选本页',()=>this.selectAll(),'wb-text-button');selectAll.dataset.wbFocus='select-all';
  const actions=node('div',bar,'wb-batch-actions');
  const progress=node('span',bar,'wb-batch-progress');progress.hidden=true;progress.dataset.wbFocus='batch-progress';
  node('span',bar,'wb-batch-spacer');
  button(bar,'退出选择',()=>this.exitSelection(),'wb-text-button');
  this.batch={list,bar,count,selectAll,actions,progress,state};
  this.syncSelection();
 }
 batchState(rows:WorkbenchRecord[],done:boolean){return this.runBatch(rows,async(row,collect)=>collect((await this.sourceFor(row).setCompleted(row,done)).undo));}
 batchAbandon(rows:WorkbenchRecord[]){return this.runBatch(rows,async(row,collect)=>collect((await this.sourceFor(row).setAbandoned(row,true)).undo));}
 batchReopen(rows:WorkbenchRecord[],state:'done'|'abandoned'|'paused'){
  return this.runBatch(rows,async(row,collect)=>{
   const service=this.sourceFor(row);
   const change=state==='done'?await service.setCompleted(row,false):state==='paused'?await service.setPaused(row,false):await service.setAbandoned(row,false);
   collect(change.undo);
  });
 }
 batchPause(rows:WorkbenchRecord[]){return this.runBatch(rows,async(row,collect)=>collect((await this.sourceFor(row).setPaused(row,true)).undo));}
 batchScheduled(rows:WorkbenchRecord[],scheduled:string){
  return this.runBatch(rows,async(row,collect)=>{
   if(row.scheduled===scheduled)return;
   const source=this.sourceFor(row);
   const change=await source.edit(row,{...source.details(row),scheduled});
   collect(change.undo);
  });
 }
 batchDue(rows:WorkbenchRecord[],due:string){
  return this.runBatch(rows,async(row,collect)=>{
   if(row.due===due)return;
   const source=this.sourceFor(row);
   const change=await source.edit(row,{...source.details(row),due});
   collect(change.undo);
  });
 }
 batchFocus(rows:WorkbenchRecord[],focused:boolean){
  return this.runBatch(rows,async(row,collect)=>{
   if(row.focused===focused)return;
   const change=await this.sourceFor(row).setFocused(row,focused);
   collect(change.undo);
  });
 }
 batchPin(rows:WorkbenchRecord[],pinned:boolean){
  return this.runBatch(rows,async(row,collect)=>{
   if(row.pinned===pinned)return;
   const change=await this.sourceFor(row).setPinned(row,pinned);
   collect(change.undo);
  });
 }
 batchMove(rows:WorkbenchRecord[],name:string){
  const moved=new Set<string>();
  return this.runBatch(rows,async(row,collect)=>{
   if(row.goalPath)throw Error(this.plugin.t('goalMoveListBlocked'));
   if(row.list===name||row.ancestors.some(id=>moved.has(id)))return;
   const change=await this.sourceFor(row).move(row,name);
   moved.add(row.id);
   collect(change.undo);
  });
 }
 confirmBatchDelete(rows:WorkbenchRecord[]){
  const tops=rows.filter(row=>!row.ancestors.some(id=>rows.some(other=>other.id===id)));
  const count=tops.reduce((total,row)=>total+[...walk(row)].length,0);
  new ProposalModal(this.plugin,{title:'删除任务？',body:'已选中的 '+tops.length+' 项任务将连同子任务与备注一起从'+this.originLabel+'移除，共 '+count+' 条。',hint:'删除先确认；可在当前工作台撤销最近一次操作，插件重载或日记继续编辑后需从笔记历史恢复。',confirm:'删除 '+count+' 条',danger:true,onConfirm:async()=>{await this.runBatch(tops,async(row,collect)=>{const undo=await this.sourceFor(row).remove(row);collect(()=>undo.undo());},true);},onDismiss:async()=>{await this.shell.render();}}).open();
 }
 async runBatch(rows:WorkbenchRecord[],run:(row:WorkbenchRecord,collect:(undo:()=>Promise<void>)=>void)=>Promise<void>,persistent=false){
  if(!rows.length||this.session.batchBusy)return;
  this.session.batchBusy=true;this.session.rowError=undefined;
  const total=rows.length;const milestones=new Set<number>();for(const part of [.25,.5,.75]){const at=Math.ceil(total*part);if(at>0&&at<total)milestones.add(at);}
  this.session.batchProgress={done:0,total};this.syncBatchProgress();this.session.announce('开始批量处理 '+total+' 项');
  const result=await applyTaskBatch(rows,async(row,remember)=>{
   if(this.session.busy.has(row.id))throw Error('任务正在写入，请重试。');
   this.session.busy.add(row.id);
   try{await run(row,remember);}
   finally{this.session.busy.delete(row.id);}
  },processed=>{
   this.session.batchProgress={done:processed,total};this.syncBatchProgress();
   if(milestones.delete(processed))this.session.announce('正在处理 '+processed+'/'+total);
  });
  this.session.batchBusy=false;this.session.batchProgress=undefined;
  this.session.echo=undefined;
  if(result.undo)this.session.undoAction={label:'撤销',run:result.undo};
  const {changed,failed}=result;
  const failures=failed.map(({row,error})=>(this.plugin.workbench.display(row)||'任务')+'（'+errorText(error)+'）');
  const summary='已处理 '+changed.length+' 项'+(failures.length?'，以下任务未处理：'+failures.join('、'):'');
  this.session.flash(summary,failed.length?'error':'ok',persistent?0:undefined,!!result.undo);
  this.session.announce(summary);
  this.session.rowError=failed.length?{id:failed[0].row.id,text:errorText(failed[0].error)}:undefined;
  this.session.selecting=failed.length?new Set(failed.map(({row})=>row.id)):undefined;
  this.session.pendingFocus=failed.length?'select-'+failed[0].row.id:'filters-toggle';
  await this.shell.render();
 }
 async structure(row:WorkbenchRecord,kind:'promote'|'demote'|'up'|'down'){
  if(this.session.busy.has(row.id))return;this.session.busy.add(row.id);this.session.rowError=undefined;
  const name=this.plugin.workbench.display(row)||(row.parentId?'子任务':'任务');
  const label=kind==='promote'?'已提升一级：':kind==='demote'?'已降为子任务：':kind==='up'?'已上移：':'已下移：';
  try{
   const token=kind==='promote'?await this.sourceFor(row).promote(row):kind==='demote'?await this.sourceFor(row).demote(row):await this.sourceFor(row).reorderSibling(row,kind==='up'?-1:1);
   if(!row.parentId&&(kind==='up'||kind==='down')){const key=this.scopeKey;const view=this.taskView(key);view.query.sort='manual';this.rememberView(key,view);}
   await this.revealRow(row.id,this.sourceFor(row));
   this.afterRowChange(row,label+name,()=>token.undo(),'title-'+row.id);
  }catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
 }
 cutRow(row:WorkbenchRecord){this.session.clipboard={id:row.id,name:this.plugin.workbench.display(row)||'未命名任务',path:row.path};this.shell.notify('已剪切：'+this.session.clipboard.name);this.session.announce('已剪切：'+this.session.clipboard.name);this.session.pendingFocus='title-'+row.id;void this.shell.render();}
 async pasteRow(target:WorkbenchRecord,mode:'child'|'sibling'){
  const clip=this.session.clipboard;if(!clip)return;
  let source=this.rowByKey.get(clip.path+'\0'+clip.id)??this.rowIndex.get(clip.id);
  if(!source)try{source=(await this.taskSource.snapshot()).byId.get(clip.id);}catch{source=undefined;}
  if(!source){this.session.clipboard=undefined;this.session.rowError={id:target.id,text:'剪切的任务已不在日记中，请重新选择'};this.session.announce('剪切的任务已不在日记中，请重新选择');await this.shell.render();return;}
  if(this.session.busy.has(target.id))return;this.session.busy.add(target.id);this.session.rowError=undefined;
  const name=this.plugin.workbench.display(source)||'任务';
  try{
   const token=await this.sourceFor(source).paste(source,target,mode);this.session.clipboard=undefined;
   await this.revealRow(source.id,this.sourceFor(source));
   this.afterRowChange(target,(mode==='child'?'已粘贴为子任务：':'已粘贴为兄弟：')+name,()=>token.undo(),'title-'+source.id);
  }catch(error){this.failRow(target.id,error);}
  finally{this.session.busy.delete(target.id);await this.shell.render();}
 }
 async revealRow(id:string,source=this.taskSource){
  try{const row=(await source.snapshot()).byId.get(id);this.session.collapsedSteps.delete(id);for(const ancestor of row?.ancestors??[])this.session.collapsedSteps.delete(ancestor);}catch{void 0;}
 }
 jumpRow(title:HTMLElement,row:WorkbenchRecord,where:'parent'|'child'){
  const target=where==='parent'?(row.parentId?this.findAncestor(row,row.parentId):undefined):row.children[0];
  if(!target)return;
  if(where==='child')this.session.collapsedSteps.delete(row.id);
  const host=title.closest('.wb-list')??this.shell.contentEl;
  const el=Array.from(host.querySelectorAll<HTMLElement>('[data-wb-focus]')).find(candidate=>candidate.dataset.wbFocus==='title-'+target.id);
  if(el)el.focus({preventScroll:true});
  else{this.session.pendingFocus='title-'+target.id;void this.shell.render();}
 }
 async mutateMove(row:WorkbenchRecord,name:string){
  if(this.session.busy.has(row.id))return;this.session.busy.add(row.id);this.session.rowError=undefined;
  try{const token=await this.sourceFor(row).move(row,name);this.afterRowChange(row,'已移到「'+name+'」：'+(this.plugin.workbench.display(row)||'任务'),()=>token.undo(),'title-'+row.id);}
  catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
 }
 async mutateStage(row:WorkbenchRecord,target:'pending'|'doing'|'done'|'paused'){
  if(this.session.busy.has(row.id))return false;this.session.busy.add(row.id);this.session.rowError=undefined;
  const name=this.plugin.workbench.display(row)||'任务';
  const labels={pending:'待开始',doing:'进行中',done:'已完成',paused:'已暂停'};
  let ok=false;
  try{
   const token=await this.withFocusStageTransition(row,target,opts=>this.sourceFor(row).setStage(row,target,opts));ok=true;
   this.afterRowChange(row,'已移至「'+labels[target]+'」：'+name,()=>token.undo(),'title-'+row.id);
  }catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
  return ok;
 }
 async mutate(row:WorkbenchRecord,done:boolean){
  if(this.session.busy.has(row.id))return false;this.session.busy.add(row.id);this.session.rowError=undefined;
  const name=this.plugin.workbench.display(row)||(row.parentId?'子任务':'任务');
  const text=(done?'已完成':'已重新打开')+'：'+name;
  let ok=false;
  try{
   const stage=done?'done':'pending';
   const token=await this.withFocusStageTransition(row,stage,opts=>this.sourceFor(row).setStage(row,stage,opts));ok=true;
   this.afterRowChange(row,text,()=>token.undo());
  }catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
  return ok;
 }
 async mutateAbandoned(row:WorkbenchRecord,abandoned:boolean){
  if(this.session.busy.has(row.id))return;this.session.busy.add(row.id);this.session.rowError=undefined;
  const name=this.plugin.workbench.display(row)||'任务';
  const text=(abandoned?'已取消':'已重新打开')+'：'+name;
  let ok=false;
  try{
   const change=await this.sourceFor(row).setAbandoned(row,abandoned);ok=true;
   if(abandoned&&this.isFocusedTask(row)){this.plugin.focus.clear();this.focusImmersive=false;this.pendingFocusSwitch=undefined;}
   this.afterRowChange(row,text,change.undo);
  }catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
  if(ok&&abandoned&&row.parentId)await this.proposeCompletion(row.parentId,this.sourceFor(row));
 }
 async mutatePaused(row:WorkbenchRecord,paused:boolean){
  if(this.session.busy.has(row.id))return;this.session.busy.add(row.id);this.session.rowError=undefined;
  const name=this.plugin.workbench.display(row)||'任务';
  const text=(paused?'已暂停':'已恢复')+'：'+name;
  try{
   const change=await this.sourceFor(row).setPaused(row,paused);
   if(paused&&this.isFocusedTask(row)){this.plugin.focus.clear();this.focusImmersive=false;this.pendingFocusSwitch=undefined;}
   this.afterRowChange(row,text,change.undo);
  }catch(error){this.failRow(row.id,error);}
  finally{this.session.busy.delete(row.id);await this.shell.render();}
 }
 searchText(row:WorkbenchRecord){
  const texts=[row.list,row.goalTitle??'',row.text];for(const entry of walk(row))texts.push(entry.title+' '+entry.reference+' '+entry.note);
  const preview=this.plugin.data.sanitize(texts.join(' '),row.path);
  return preview.text+' '+preview.links.map(link=>link.path).join(' ');
 }

 rememberView(key:string,view:TaskViewState){
  this.plugin.settings.taskViews[key]={query:{...view.query},state:view.state,range:view.range,limit:view.limit};
  this.preferences.schedule();
 }
 dropSelection(){this.batch=undefined;if(!this.session.selecting)return;this.session.selecting=undefined;this.session.selectAnchor=undefined;}
 taskView(key:string){let view=this.taskViews.get(key);if(!view){const stored=this.plugin.settings.taskViews[key];view=stored?{query:{...stored.query},state:stored.state,range:stored.range,limit:stored.limit}:emptyTaskView();this.taskViews.set(key,view);}return view;}
 pulseActive(kind:'doing'|'completed'){
  if(this.goalsOpen||this.viewDisplay==='board')return false;
  const scope=this.taskScope;
  if(scope.scope!=='smart'||scope.list)return false;
  const view=this.taskView(viewKey(scope));
  return kind==='doing'?scope.smart==='focus'&&view.state==='doing':scope.smart==='all'&&view.state==='done'&&view.range==='today';
 }
 togglePulse(kind:'doing'|'completed'){
  const active=this.pulseActive(kind);
  const smart=kind==='completed'&&!active?'all':'focus';
  this.taskScope={scope:'smart',smart};
  this.viewDisplay='list';
  this.dropSelection();
  const key=this.scopeKey;
  const view=this.taskView(key);
  if(!active){view.query={...emptyQuery(),sort:view.query.sort};}
  this.applyTaskState(key,view,active?'active':kind==='doing'?'doing':'done');
  if(smart==='all')view.range='today';
  this.rememberView(key,view);
 }
 applyTaskState(key:string,view:TaskViewState,value:TaskFilterState){
  if(view.state===value)return;view.state=value;view.limit=TASK_PAGE;
  if(value==='done'){if(view.query.date==='overdue')view.query.date='all';if(view.query.sort==='source')view.query.sort='completed';}
  else if(value==='abandoned'||value==='paused'){if(view.query.date==='overdue')view.query.date='all';if(view.query.sort==='completed')view.query.sort='source';}
  else if(view.query.sort==='completed')view.query.sort='source';
  this.session.echo=undefined;this.session.selecting=undefined;this.session.gate=undefined;this.rememberView(key,view);
  this.session.pendingFocus='filters-toggle';
 }
 private isFocusedTask(row:Pick<WorkbenchRecord,'path'|'id'>):boolean {
  const active=this.plugin.focus.state;
  return !!active&&focusTaskKey(active)===taskKey(row);
 }
 private spentTooltip(row:WorkbenchRecord):string {
  const locale=this.plugin.resolvedLocale();
  const lines=[this.plugin.t('focusSpentCumulative').replace('{duration}',formatSpentDuration(row.spentMinutes,locale))];
  const spent=row.spent;
  if(spent){
   const dates=Object.keys(spent.byDate).sort().reverse().slice(0,5);
   for(const date of dates)lines.push(`${date} · ${formatSpentDuration(spent.byDate[date],locale)}`);
   if(spent.base>0)lines.push(locale==='zh'?`更早 · ${formatSpentDuration(spent.base,'zh')}`:`Earlier · ${formatSpentDuration(spent.base,'en')}`);
  }
  const treeTotal=subtreeSpentMinutes(row);
  if(treeTotal>row.spentMinutes)lines.push(this.plugin.t('detailSpentSubtree').replace('{duration}',formatSpentDuration(treeTotal,locale)));
  return lines.join('\n');
 }
 private async withFocusStageTransition<T>(rows:WorkbenchRecord|WorkbenchRecord[],stage:'pending'|'doing'|'done'|'paused'|'abandoned',write:(options?:{addSpentMinutes?:number})=>Promise<T>):Promise<T>{
  const list=Array.isArray(rows)?rows:[rows];
  const matched=list.some(item=>this.isFocusedTask(item));
  if(stage==='done'&&matched){
   const prevFocus=this.plugin.focus.state;
   const prevImmersive=this.focusImmersive;
   const prevPending=this.pendingFocusSwitch;
   const now=Date.now();
   const delta=prevFocus&&prevFocus.phase!=='settling'?pendingSpentDelta(prevFocus,now):0;
   const tooLong=!!prevFocus&&prevFocus.phase!=='settling'&&needsSpentConfirm(prevFocus,now);
   const autoDelta=delta>0&&!tooLong?delta:0;
   const today=calendarDate(localCalendar(this.plugin.capture.environment.now()));
   this.plugin.focus.complete();
   this.focusImmersive=false;
   this.pendingFocusSwitch=undefined;
   try{
    const result=await write(autoDelta>0?{addSpentMinutes:autoDelta}:undefined);
    if(autoDelta>0&&prevFocus){
     this.plugin.focus.markSpentLogged((prevFocus.spentLogged??0)+autoDelta,today);
    }
    return result;
   }
   catch(error){
    if(prevFocus){
     this.plugin.focus.restoreState(prevFocus);
     this.focusImmersive=prevImmersive;
     this.pendingFocusSwitch=prevPending;
    }
    throw error;
   }
  }
  const result=await write();
  if((stage==='paused'||stage==='abandoned')&&matched){
   this.plugin.focus.clear();
   this.focusImmersive=false;
   this.pendingFocusSwitch=undefined;
  }
  return result;
 }
 private isActivelyFocusing(row:Pick<WorkbenchRecord,'path'|'id'>):boolean {
  const active=this.plugin.focus.state;
  return !!active&&active.phase!=='settling'&&focusTaskKey(active)===taskKey(row);
 }
 exitFocusImmersive():boolean {
  if(!this.focusImmersive&&!this.pendingFocusSwitch)return false;
  this.focusImmersive=false;
  this.pendingFocusSwitch=undefined;
  void this.shell.render();
  return true;
 }
 private bindFocusTick(){
  this.clearFocusTick();
  this.unsubscribeFocusTick=this.plugin.focus.subscribeTick(state=>{
   if(this.plugin.focus.state?.phase!=='running'){this.clearFocusTick();return;}
   const now=Date.now();
   const clock=displayClock(state,now);
   const pct=(focusProgressRatio(state,now)*100).toFixed(1)+'%';
   for(const el of Array.from(this.shell.contentEl.querySelectorAll<HTMLElement>('.wb-now-elapsed,.wb-badge-focusing-time,.wb-focus-canvas-clock'))){
    if(el.classList.contains('is-settling'))continue;
    el.textContent=clock;
   }
   for(const fill of Array.from(this.shell.contentEl.querySelectorAll<HTMLElement>('.wb-now-progress-fill,.wb-focus-canvas-fill'))){
    fill.style.width=pct;
   }
   this.detail?.syncFocus();
  });
 }
 private findFocusRow(state:FocusState):WorkbenchRecord|undefined {
  const key=focusTaskKey(state);
  const direct=this.rowByKey.get(key);
  if(direct)return direct;
  const cachedDaily=this.snapshotCache?.byId.get(state.taskId);
  if(cachedDaily&&cachedDaily.path===state.taskPath)return cachedDaily;
  const goal=this.goalsCache.find(item=>item.path===state.taskPath&&item.status==='active');
  if(goal?.tasks){
   for(const root of goal.tasks)for(const row of walk(root)){
    if(row.id===state.taskId)return {...row,goalPath:goal.path,goalTitle:goal.title};
   }
  }
  return undefined;
 }
 private findFocusGoal(state:FocusState):LongTermGoal|undefined {
  const path=state.goalPath??state.taskPath;
  return this.goalsCache.find(item=>item.path===path&&item.status==='active');
 }
 async revealFocusedTask(state:FocusState,options?:{immersive?:boolean}){
  if(options?.immersive&&state.phase!=='settling'){
   this.focusImmersive=true;
   this.pendingFocusSwitch=undefined;
   await this.shell.render();
   return;
  }
  this.focusImmersive=false;
  const isGoal=!!state.goalPath||this.plugin.goals.owns(state.taskPath);
  if(isGoal){
   if(!this.goalsOpen&&this.findRow(focusTaskKey(state))){
    this.highlightAdded(state.taskId);
    this.session.pendingFocus='title-'+state.taskId;
    await this.shell.render();
    return;
   }
   this.selectGoal(state.taskPath,false,'title-'+state.taskId);
   this.highlightAdded(state.taskId);
   await this.shell.render();
   return;
  }
  if(this.goalsOpen)this.leaveGoals();
  const row=this.findFocusRow(state);
  if(row)await this.revealRow(row.id,this.sourceFor(row));
  this.highlightAdded(state.taskId);
  this.session.pendingFocus='title-'+state.taskId;
  await this.shell.render();
  if(!this.shell.contentEl.querySelector('[data-wb-focus="title-'+state.taskId+'"]')){
   this.taskScope={scope:'smart',smart:'all'};
   this.viewDisplay='list';
   this.session.pendingFocus='title-'+state.taskId;
   await this.shell.render();
  }
 }
 async logFocusedProgress(){
  const active=this.plugin.focus.state;
  if(!active)return;
  const row=this.findFocusRow(active);
  if(!row||row.problem)return;
  const now=Date.now();
  const mins=activeElapsedMs(active,now)>=SETTLE_MIN_MS?focusMinutes(active,now):undefined;
  const ok=await this.shell.logProgress(row,'progress',mins);
  if(ok&&active.phase==='settling')this.plugin.focus.markProgressLogged();
 }
 private beginFocusOn(row:WorkbenchRecord,openImmersive=false){
  this.pendingFocusSwitch=undefined;
  this.focusImmersive=openImmersive;
  const title=this.plugin.workbench.display(row)||'未命名任务';
  this.plugin.focus.start({taskId:row.id,taskPath:row.path,title,goalPath:row.goalPath});
 }
 private requestFocus(row:WorkbenchRecord,options?:{openImmersive?:boolean}){
  if(this.goalReadOnly||row.problem||(row.state!=='pending'&&row.state!=='doing'))return;
  const active=this.plugin.focus.state;
  if(active&&focusTaskKey(active)===taskKey(row)){
   this.pendingFocusSwitch=undefined;
   if(active.phase==='paused'){
    this.plugin.focus.resume();
    if(options?.openImmersive){this.focusImmersive=true;void this.shell.render();}
    return;
   }
   if(active.phase==='settling'){
    this.focusImmersive=!!options?.openImmersive;
    this.plugin.focus.restart();
    return;
   }
   this.focusImmersive=true;
   void this.shell.render();
   return;
  }
  if(active&&active.phase!=='settling'&&shouldSettleOnStop(active,Date.now())){
   this.pendingFocusSwitch=row;
   this.focusImmersive=false;
   void this.shell.render();
   return;
  }
  this.beginFocusOn(row,!!options?.openImmersive);
 }
 private async stopCurrentFocus(){
  this.pendingFocusSwitch=undefined;
  this.focusImmersive=false;
  const next=this.plugin.focus.stop();
  if(next)await this.plugin.commitFocusSpent(next);
  await this.shell.render();
 }
 private openFocusTimerPopover(anchor:HTMLElement,active:FocusState){
  this.openTaskPopup(anchor,'wb-now-timer-popup',this.plugin.t('focusTimerSwitch'),popup=>{
   const swBtn=button(popup,this.plugin.t('focusModeStopwatch'),()=>{
    this.closeFilterPopup(false);
    this.plugin.focus.switchMode('stopwatch');
   },'wb-tfp-pill'+(active.mode==='stopwatch'?' is-active':''));
   swBtn.dataset.wbFocus='now-mode-stopwatch';
   node('span',popup,'wb-hint',this.plugin.t('focusModeCountdown'));
   const presetWrap=node('div',popup,'wb-now-timer-presets');
   const currentMin=active.mode==='countdown'?Math.round(active.durationMs/60_000):0;
   for(const mins of FOCUS_PRESETS){
    const b=button(presetWrap,this.plugin.t('focusPresetMin').replace('{n}',String(mins)),()=>{
     this.closeFilterPopup(false);
     this.plugin.focus.switchMode('countdown',mins);
    },'wb-tfp-pill'+(active.mode==='countdown'&&currentMin===mins?' is-active':''));
    b.dataset.wbFocus='now-preset-'+mins;
   }
   const customForm=node('form',popup,'wb-now-timer-custom');
   const input=node('input',customForm,'wb-now-custom-input');
   input.type='number';input.min=String(MIN_COUNTDOWN_MINUTES);input.max=String(MAX_COUNTDOWN_MINUTES);input.step='1';
   input.value=String(currentMin||DEFAULT_COUNTDOWN_MINUTES);
   input.placeholder=this.plugin.t('focusCustomPlaceholder');
   input.setAttribute('aria-label',this.plugin.t('focusCustomPlaceholder'));
   input.dataset.wbFocus='now-custom-min';
   const applyCustom=()=>{
    const parsed=clampCountdownMinutes(input.valueAsNumber);
    this.closeFilterPopup(false);
    this.plugin.focus.switchMode('countdown',parsed);
   };
   const submit=button(customForm,this.plugin.t('focusCustomStart'),applyCustom,'wb-review-pill is-accent');
   submit.type='submit';
   submit.dataset.wbFocus='now-custom-start';
   customForm.addEventListener('submit',event=>{event.preventDefault();applyCustom();});
   if(active.mode==='countdown'){
    const extBtn=button(popup,this.plugin.t('focusExtend5'),()=>{
     this.closeFilterPopup(false);
     this.plugin.focus.extend(5);
    },'wb-tfp-pill wb-now-extend-pill');
    extBtn.dataset.wbFocus='now-extend-5';
   }
   node('span',popup,'wb-hint',this.plugin.t('focusHabitMemoryHint'));
  },'left');
 }
 private renderImmersiveFocus(panel:HTMLElement,active:FocusState,row:WorkbenchRecord,today:string){
  this.clearFocusTick();
  const component=new Component();component.load();this.taskRender=component;
  const now=Date.now();
  const paused=active.phase==='paused';
  const wrap=node('section',panel,'wb-focus-canvas');
  wrap.setAttribute('role','region');
  wrap.setAttribute('aria-label',this.plugin.t('focusImmersive'));

  const top=node('div',wrap,'wb-focus-canvas-top');
  const back=button(top,'',()=>{this.focusImmersive=false;void this.shell.render();},'wb-review-pill');
  icon(back,'arrow-left');node('span',back,'',this.plugin.t('focusCanvasBack'));
  back.dataset.wbFocus='focus-exit-immersive';

  const topRight=node('div',top,'wb-focus-canvas-top-right');
  const stageLabel=row.state==='doing'?'状态：进行中':'状态：待开始';
  const stageBtn=button(topRight,'',()=>void this.mutateStage(row,row.state==='doing'?'pending':'doing'),'wb-focus-canvas-stage'+(row.state==='doing'?' is-doing':''));
  if(row.state==='doing')node('span',stageBtn,'wb-doing-dot');
  node('span',stageBtn,'',stageLabel);
  stageBtn.dataset.wbFocus='focus-canvas-stage';
  stageBtn.disabled=this.session.busy.has(row.id);
  setTooltip(stageBtn,this.plugin.t('focusCanvasStageTip'));

  const detailBtn=button(topRight,'',()=>{this.details(row);},'wb-text-button');
  detailBtn.dataset.wbFocus='focus-canvas-detail';
  detailBtn.textContent=this.plugin.t('focusCanvasDetail');

  const body=node('div',wrap,'wb-focus-canvas-body');
  const eyebrow=node('div',body,'wb-focus-canvas-eyebrow');
  if(row.goalTitle){
   const g=node('span',eyebrow,'wb-now-origin');
   icon(g,'target');node('span',g,'',row.goalTitle);
  }else{
   node('span',eyebrow,'',row.list);
  }
  if(row.scheduled){
   const s=scheduledDisplay(row.scheduled,today,false);
   node('span',eyebrow,'','· '+(s.phrase||s.text));
  }
  if(row.due){
   const d=dueDisplay(row.due,today,false);
   node('span',eyebrow,'','· '+(d.phrase||d.text));
  }
  node('h2',body,'wb-focus-canvas-title',this.plugin.workbench.display(row)||'未命名任务');

  const clockBox=node('div',body,'wb-focus-canvas-clock-box'+(paused?' is-paused':''));
  node('div',clockBox,'wb-focus-canvas-clock',displayClock(active,now));
  const modeText=active.mode==='countdown'
   ?this.plugin.t('focusPresetMin').replace('{n}',String(Math.round(active.durationMs/60_000)))+' · '+this.plugin.t('focusModeCountdown')
   :this.plugin.t('focusModeStopwatch');
  const stateText=paused?this.plugin.t('focusStatusPaused'):this.plugin.t('focusCanvasRunning');
  const cumText=row.spentMinutes>0?' · '+this.plugin.t('focusSpentCumulative').replace('{duration}',formatSpentDuration(row.spentMinutes,this.plugin.resolvedLocale())):'';
  node('div',clockBox,'wb-focus-canvas-sub',`${modeText} · ${stateText}${cumText}`);
  if(active.mode==='countdown'){
   const track=node('div',clockBox,'wb-focus-canvas-track');
   const fill=node('div',track,'wb-focus-canvas-fill');
   fill.style.width=(focusProgressRatio(active,now)*100).toFixed(1)+'%';
  }
  const controls=node('div',clockBox,'wb-focus-canvas-controls');
  const pauseBtn=button(controls,'',()=>{this.plugin.focus.togglePause();},'wb-review-pill wb-now-pause');
  icon(pauseBtn,paused?'play':'pause');
  node('span',pauseBtn,'',this.plugin.t(paused?'focusResume':'focusPause'));
  pauseBtn.dataset.wbFocus='now-pause';
  if(active.mode==='countdown'){
   const extBtn=button(controls,this.plugin.t('focusExtend5'),()=>{this.plugin.focus.extend(5);},'wb-review-pill');
   extBtn.dataset.wbFocus='now-extend-5';
  }
  const modeBtn=button(controls,'',()=>this.openFocusTimerPopover(modeBtn,active),'wb-review-pill wb-now-timer-btn');
  icon(modeBtn,active.mode==='countdown'?'hourglass':'timer');
  node('span',modeBtn,'',this.plugin.t('focusTimerSwitch'));
  modeBtn.dataset.wbFocus='now-timer-mode';
  modeBtn.setAttribute('aria-haspopup','dialog');
  modeBtn.setAttribute('aria-expanded','false');
  const doneBtn=button(controls,'',()=>{void this.toggleCheckbox(row,true);},'wb-review-pill is-accent');
  icon(doneBtn,'check');node('span',doneBtn,'',this.plugin.t('focusSettleDone'));
  doneBtn.dataset.wbFocus='now-done';
  const stopBtn=button(controls,this.plugin.t('nowStop'),()=>{void this.stopCurrentFocus();},'wb-text-button');
  stopBtn.dataset.wbFocus='now-stop';

  if(row.children.length){
   const subSec=node('div',body,'wb-focus-canvas-section');
   const progress=subtreeProgress(row);
   const subHead=node('div',subSec,'wb-focus-canvas-sec-head');
   node('span',subHead,'','子任务');
   node('span',subHead,'wb-hint',`${progress.done}/${progress.total}`);
   const subList=node('div',subSec,'wb-focus-canvas-subs');
   for(const child of sortSubtasks(row.children)){
    const line=node('div',subList,'wb-focus-canvas-sub'+(child.state==='done'?' is-done':''));
    this.checkbox(line,child,!!child.problem||this.goalReadOnly);
    node('span',line,'wb-focus-canvas-sub-title',this.plugin.workbench.display(child)||'未命名子任务');
   }
  }
  if(row.note.trim()){
   const noteSec=node('div',body,'wb-focus-canvas-section');
   const noteHead=node('div',noteSec,'wb-focus-canvas-sec-head');
   node('span',noteHead,'','任务备注');
   node('p',noteSec,'wb-focus-canvas-note',this.plugin.data.sanitize(row.note,row.path).text);
  }

  const capSec=node('div',body,'wb-focus-canvas-section');
  const capHead=node('div',capSec,'wb-focus-canvas-sec-head');
  node('span',capHead,'',this.plugin.t('focusCanvasNoteTitle'));
  const capForm=node('form',capSec,'wb-focus-canvas-capture');
  const input=node('input',capForm,'wb-focus-canvas-input');
  input.type='text';
  input.placeholder=this.plugin.t('focusCanvasNotePlaceholder');
  input.setAttribute('aria-label',this.plugin.t('focusCanvasNoteTitle'));
  input.dataset.wbFocus='focus-canvas-note';
  const logBtn=button(capForm,this.plugin.t('nowProgress'),async()=>{
   const text=input.value.trim();
   const cur=Date.now();
   const mins=activeElapsedMs(active,cur)>=SETTLE_MIN_MS?focusMinutes(active,cur):undefined;
   const ok=await this.shell.logProgress(row,'progress',mins,text||undefined);
   if(ok){
    input.value='';
    this.shell.notify(this.plugin.t('focusCanvasLogged'));
   }
  },'wb-review-pill is-accent');
  logBtn.type='submit';
  logBtn.dataset.wbFocus='focus-canvas-log';
  capForm.addEventListener('submit',event=>{event.preventDefault();logBtn.click();});

  if(active.phase==='running')this.bindFocusTick();
 }
 private renderNowBar(parent:HTMLElement){
  this.clearFocusTick();
  const active=this.plugin.focus.state;
  if(!active)return;
  const row=this.findFocusRow(active);
  const isGoalTask=!!active.goalPath||this.plugin.goals.owns(active.taskPath);
  const allowDone=active.phase==='settling'&&!!active.completedDuringFocus;
  if(this.goalReadOnly||!row||row.problem||(row.state!=='doing'&&row.state!=='pending'&&!(allowDone&&row.state==='done'))){
   const cacheReady=isGoalTask?this.goalsCache.length>0||this.goalsOpen:!!this.snapshotCache;
   if(cacheReady&&!this.goalReadOnly&&!(row&&this.session.busy.has(row.id)))this.plugin.focus.clear();
   return;
  }
  const now=Date.now();
  const pendingNext=this.pendingFocusSwitch;
  if(pendingNext&&active.phase!=='settling'){
   const mins=focusMinutes(active,now);
   const guardBar=node('div',parent,'wb-now-bar is-guard');
   guardBar.setAttribute('role','region');guardBar.setAttribute('aria-label',this.plugin.t('focusSwitchGuardLabel'));
   const left=node('div',guardBar,'wb-now-left');
   const text=this.plugin.t('focusSwitchGuardText')
    .replace('{current}',this.plugin.workbench.display(row)||active.title||'未命名任务')
    .replace('{n}',String(mins))
    .replace('{next}',this.plugin.workbench.display(pendingNext)||'未命名任务');
   node('span',left,'wb-now-guard-text',text);
   const acts=node('div',guardBar,'wb-now-actions');
   const settleFirst=button(acts,this.plugin.t('focusSwitchSettleFirst'),()=>{
    this.pendingFocusSwitch=undefined;
    const next=this.plugin.focus.stop(true);
    if(next)void this.plugin.commitFocusSpent(next);
   },'wb-review-pill');
   settleFirst.dataset.wbFocus='now-guard-settle';
   const doSwitch=button(acts,this.plugin.t('focusSwitchNow'),()=>{
    const target=pendingNext;
    const prev=active;
    const curNow=Date.now();
    const delta=pendingSpentDelta(prev,curNow);
    const tooLong=needsSpentConfirm(prev,curNow);
    this.pendingFocusSwitch=undefined;
    this.beginFocusOn(target);
    if(delta>0&&!tooLong){
     const prevTitle=this.plugin.workbench.display(row)||prev.title||'未命名任务';
     void this.plugin.logDetachedFocusSpent(prev,delta).then(res=>{
      if(!res)return;
      const message=this.plugin.t('focusSpentSwitchLogged').replace('{title}',prevTitle).replace('{n}',String(res.logged));
      if(this.shell.notifyUndo)this.shell.notifyUndo(message,res.undo);
      else this.shell.notify(message);
     });
    }else if(delta>0&&tooLong){
     this.shell.notify(this.plugin.t('focusSpentSwitchTooLong'));
    }
   },'wb-review-pill is-accent');
   doSwitch.dataset.wbFocus='now-guard-switch';
   const cancel=button(acts,this.plugin.t('focusSwitchCancel'),()=>{
    this.pendingFocusSwitch=undefined;
    void this.shell.render();
   },'wb-text-button');
   cancel.dataset.wbFocus='now-guard-cancel';
   return;
  }
  const settling=active.phase==='settling';
  const paused=active.phase==='paused';
  const bar=node('div',parent,'wb-now-bar'+(paused?' is-paused':'')+(settling?' is-settling':''));
  bar.dataset.wbStartedAt=String(active.startedAt);
  bar.setAttribute('role','region');bar.setAttribute('aria-label',this.plugin.t('nowWorking'));
  const left=node('div',bar,'wb-now-left');
  if(settling)icon(left,'check-circle-2');
  else node('span',left,'wb-focus-dot'+(paused?' is-paused':''));
  if(paused)node('span',left,'wb-now-paused-badge',this.plugin.t('focusStatusPaused'));
  const title=button(left,this.plugin.workbench.display(row)||'未命名任务',()=>this.details(row),'wb-now-title');
  title.dataset.wbFocus='now-title';
  title.setAttribute('aria-description',this.plugin.t('nowWorking'));
  if(row.goalTitle){
   const origin=node('span',left,'wb-now-origin');
   icon(origin,'target');node('span',origin,'',row.goalTitle);
  }
  const acts=node('div',bar,'wb-now-actions');
  if(settling){
   const locale=this.plugin.resolvedLocale();
   const mins=focusMinutes(active,now);
   if(active.spentNeedsConfirm){
    const dur=formatSpentDuration(mins,locale);
    node('span',left,'wb-now-elapsed is-settling',this.plugin.t('focusSpentConfirmPrompt').replace('{duration}',dur));
    const input=node('input',acts,'wb-now-custom-input wb-now-spent-input');
    input.type='number';input.min='1';input.max=String(MAX_MANUAL_SPENT_MINUTES);input.step='1';
    input.value=String(Math.min(MAX_MANUAL_SPENT_MINUTES,mins));
    input.setAttribute('aria-label',this.plugin.t('detailSpentLabel'));
    input.dataset.wbFocus='now-settle-spent-input';
    const confirm=button(acts,this.plugin.t('focusSpentConfirmApply'),()=>{
     const rawVal=Math.round(input.valueAsNumber);
     const chosen=Number.isFinite(rawVal)&&rawVal>0?Math.min(MAX_MANUAL_SPENT_MINUTES,rawVal):Math.min(MAX_MANUAL_SPENT_MINUTES,mins);
     confirm.disabled=true;
     void (async()=>{
      try{
       await this.plugin.commitFocusSpent(active,{overrideMinutes:chosen,ignoreConfirm:true});
      }catch(error){
       confirm.disabled=false;
       this.shell.notify(errorText(error),'error');
      }
     })();
    },'wb-review-pill is-accent');
    confirm.dataset.wbFocus='now-settle-spent-confirm';
    input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();confirm.click();}});
    const skip=button(acts,this.plugin.t('focusSpentConfirmSkip'),()=>{this.plugin.focus.markSpentUndone();},'wb-text-button');
    skip.dataset.wbFocus='now-settle-spent-skip';
    return;
   }
   const logged=active.spentLogged??0;
   const displayMins=logged>0?logged:mins;
   let settleText='';
   if(logged>0){
    const key=active.completedDuringFocus?'focusSpentSettledCompleted':active.expired?'focusSpentSettledExpired':'focusSpentSettled';
    settleText=this.plugin.t(key).replace('{n}',String(logged));
    if(row.spentMinutes>logged){
     settleText+=' · '+this.plugin.t('focusSpentWithTotal').replace('{duration}',formatSpentDuration(row.spentMinutes,locale));
    }
   }else if(active.spentDismissed){
    settleText=this.plugin.t('focusSpentDismissed').replace('{n}',String(mins));
   }else{
    const msgKey=active.completedDuringFocus?'focusSettlingCompleted':active.expired?'focusSettlingExpired':'focusSettlingElapsed';
    settleText=this.plugin.t(msgKey).replace('{n}',String(mins));
   }
   node('span',left,'wb-now-elapsed is-settling',settleText);
   if(logged>0){
    const undoSpentBtn=button(acts,this.plugin.t('focusSpentDiscard'),()=>{
     undoSpentBtn.disabled=true;
     void (async()=>{
      try{await this.plugin.undoFocusSpent();}
      catch(error){undoSpentBtn.disabled=false;this.shell.notify(errorText(error),'error');}
     })();
    },'wb-text-button');
    undoSpentBtn.dataset.wbFocus='now-settle-undo-spent';
   }
   const progBtn=button(acts,this.plugin.t(active.progressLogged?'focusSettleProgressDone':'focusSettleProgress'),()=>{
    void (async()=>{
     const ok=await this.shell.logProgress(row,'progress',displayMins);
     if(ok)this.plugin.focus.markProgressLogged();
    })();
   },'wb-review-pill'+(active.progressLogged?' is-done':''));
   progBtn.dataset.wbFocus='now-settle-progress';
   const goal=this.findFocusGoal(active);
   const converted=goal?.checkinEnabled?convertFocusToGoalMetric(activeElapsedMs(active,now),goal.metric):null;
   if(goal&&converted){
    const checkinBtn=button(acts,this.plugin.t(active.checkinLogged?'focusSettleCheckinDone':'focusSettleCheckin')+' ('+converted.label+')',()=>{
     if(active.checkinLogged)return;
     checkinBtn.disabled=true;
     void (async()=>{
      try{
       await this.plugin.waitForFocusSpent();
       const freshGoal=(await this.plugin.goals.list()).find(item=>item.path===goal.path);
       if(!freshGoal||freshGoal.status!=='active'||!freshGoal.checkinEnabled)throw Error('目标已归档或未开启打卡');
       const freshConv=convertFocusToGoalMetric(activeElapsedMs(active,Date.now()),freshGoal.metric);
       if(!freshConv)throw Error('目标指标不支持时长换算');
       const note=(this.plugin.workbench.display(row)||active.title).replace(/[\r\n\u2028\u2029]+/g,' ').trim().slice(0,120);
       const entry=await this.plugin.goals.addCheckin(freshGoal,{
        ...currentCheckin(this.plugin.capture.environment.now()),
        metric:freshConv.metric,
        note,
       });
       this.plugin.focus.markCheckinLogged();
       const text=this.plugin.t('focusCheckinSuccess').replace('{goal}',freshGoal.title).replace('{label}',freshConv.label);
       const undo=async()=>{await this.plugin.goals.removeCheckin(freshGoal,entry);await this.shell.render();};
       if(this.shell.notifyUndo)this.shell.notifyUndo(text,undo);
       else this.shell.notify(text);
       this.plugin.refresh(freshGoal.path);
      }catch(error){
       checkinBtn.disabled=false;
       this.shell.notify(errorText(error),'error');
      }
     })();
    },'wb-review-pill'+(active.checkinLogged?' is-done':''));
    checkinBtn.dataset.wbFocus='now-settle-checkin';
    checkinBtn.disabled=!!active.checkinLogged;
   }
   if(!active.completedDuringFocus&&row.state==='pending'){
    const markDoingBtn=button(acts,this.plugin.t('focusSettleMarkDoing'),()=>{void this.mutateStage(row,'doing');},'wb-review-pill');
    markDoingBtn.dataset.wbFocus='now-settle-doing';
   }
   if(!active.completedDuringFocus&&row.state!=='done'){
    const doneBtn=button(acts,this.plugin.t('focusSettleDone'),()=>{void this.toggleCheckbox(row,true);},'wb-review-pill is-accent');
    doneBtn.dataset.wbFocus='now-settle-done';
    const againBtn=button(acts,'',()=>{this.plugin.focus.restart();},'wb-review-pill');
    icon(againBtn,'rotate-ccw');node('span',againBtn,'',this.plugin.t('focusSettleAgain'));
    againBtn.dataset.wbFocus='now-settle-again';
   }
   const clearBtn=button(acts,this.plugin.t('focusSettleClear'),()=>{
    this.pendingFocusSwitch=undefined;
    this.focusImmersive=false;
    this.plugin.focus.clear();
   },'wb-text-button');
   clearBtn.dataset.wbFocus='now-settle-clear';
   return;
  }
  const timerBtn=button(acts,'',()=>this.openFocusTimerPopover(timerBtn,active),'wb-now-timer-btn');
  timerBtn.dataset.wbFocus='now-timer-mode';
  timerBtn.setAttribute('aria-haspopup','dialog');
  timerBtn.setAttribute('aria-expanded','false');
  setTooltip(timerBtn,this.plugin.t('focusTimerSwitch'));
  icon(timerBtn,active.mode==='countdown'?'hourglass':'timer');
  node('span',timerBtn,'wb-now-elapsed',displayClock(active,now));
  const pauseBtn=button(acts,'',()=>{this.plugin.focus.togglePause();},'wb-review-pill wb-now-pause');
  icon(pauseBtn,paused?'play':'pause');
  pauseBtn.setAttribute('aria-label',this.plugin.t(paused?'focusResume':'focusPause'));
  setTooltip(pauseBtn,this.plugin.t(paused?'focusResume':'focusPause'));
  pauseBtn.dataset.wbFocus='now-pause';
  const immBtn=button(acts,'',()=>{this.focusImmersive=true;void this.shell.render();},'wb-review-pill wb-now-immersive');
  icon(immBtn,'maximize-2');node('span',immBtn,'',this.plugin.t('focusImmersiveShort'));
  immBtn.dataset.wbFocus='now-immersive';
  setTooltip(immBtn,this.plugin.t('focusImmersive'));
  const progBtn=button(acts,this.plugin.t('taskCapture')+' ▾',()=>showMenuAt(progBtn,taskCaptureMenu(this.plugin,kind=>{
   const cur=Date.now();
   const mins=activeElapsedMs(active,cur)>=SETTLE_MIN_MS?focusMinutes(active,cur):undefined;
   void this.shell.logProgress(row,kind,mins);
  })),'wb-review-pill');
  progBtn.dataset.wbFocus='now-progress';
  progBtn.setAttribute('aria-haspopup','menu');
  const doneBtn=button(acts,this.plugin.t('nowDone'),()=>{void this.toggleCheckbox(row,true);},'wb-review-pill is-accent');
  doneBtn.dataset.wbFocus='now-done';
  const stopBtn=button(acts,this.plugin.t('nowStop'),()=>{void this.stopCurrentFocus();},'wb-text-button');
  stopBtn.dataset.wbFocus='now-stop';
  if(active.mode==='countdown'){
   const track=node('div',bar,'wb-now-progress');
   const fill=node('div',track,'wb-now-progress-fill');
   fill.style.width=(focusProgressRatio(active,now)*100).toFixed(1)+'%';
  }
  if(active.phase==='running')this.bindFocusTick();
 }
 private renderVaultTasks(parent:HTMLElement,current:()=>boolean,component:Component){
  const details=node('details',parent,'wb-legacy wb-vault-tasks');
  const summary=node('summary',details,'wb-vault-tasks-summary',this.plugin.t('vaultTasks')+(this.plugin.resolvedLocale()==='zh'?'（展开加载）':''));
  let loaded=false;
  details.addEventListener('toggle',()=>{
   if(!details.open||loaded)return;
   loaded=true;
   const body=node('div',details,'wb-vault-tasks-body');
   node('p',body,'wb-hint','正在扫描日记之外的允许目录…');
   const dailyRoot=coreDailyConfig(this.plugin.app,this.plugin.settings.dailySource)?.folder.path;
   void scanVaultTasks(this.plugin.data,dailyRoot,this.plugin.settings.vaultTasks.folders,undefined,(path,text)=>this.plugin.goals.isGoalNote(path,text),path=>this.plugin.workbench.isDaily(path)).then(result=>{
    if(!current()||this.taskRender!==component||!body.isConnected)return;
    summary.textContent=this.plugin.t('vaultTasks')+' · '+result.items.length+(result.truncated?'+':'');
    body.replaceChildren();
    if(!result.items.length){node('p',body,'wb-hint','日记之外的允许笔记中暂无未完成复选框。');return;}
    const byFile=new Map<string,typeof result.items>();
    for(const item of result.items){
     const group=byFile.get(item.path);
     if(group)group.push(item);else byFile.set(item.path,[item]);
    }
    for(const [path,entries] of byFile){
     const fileGroup=node('div',body,'wb-vault-task-group');
     const fileHead=button(fileGroup,path.replace(/\.md$/i,''),()=>{void this.plugin.openTarget({kind:'note',path});},'wb-vault-task-file');
     setTooltip(fileHead,'打开笔记 '+path);
     for(const entry of entries){
      const rowEl=node('div',fileGroup,'wb-vault-task-row');
      const box=button(rowEl,'',async()=>{
       box.disabled=true;
       try{
        const res=await completeVaultTask(this.plugin.data,entry);
        this.session.undoAction={label:'撤销',run:res.undo};
        this.session.flash('已完成库内笔记任务','ok',undefined,true);
        rowEl.remove();
       }catch(error){
        box.disabled=false;
        this.shell.notify(errorText(error),'error');
       }
      },'wb-checkbox wb-checkbox-btn is-sm');
      const clean=this.plugin.data.sanitize(entry.text,entry.path).text;
      box.setAttribute('role','checkbox');box.setAttribute('aria-checked','false');box.setAttribute('aria-label','完成 '+clean);
      const label=button(rowEl,clean,()=>{void this.plugin.openTarget({kind:'note',path:entry.path,line:entry.line});},'wb-vault-task-text');
      setTooltip(label,clean+'，定位原笔记第 '+(entry.line+1)+' 行');
     }
    }
   }).catch(error=>{
    if(!body.isConnected)return;
    body.replaceChildren();
    node('p',body,'wb-warning',errorText(error));
   });
  });
 }
}

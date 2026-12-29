import { registerShare } from './view/modals/share-note';
import { MarkdownView, Platform, Plugin, PluginSettingTab, Notice, TFile, TFolder, getLanguage, moment, parseYaml, stringifyYaml, type App, type Editor, type ObsidianProtocolData, type SettingDefinitionItem } from 'obsidian';
import { HomeDataService } from './data-service';
import { normalizePath } from './source';
import { applyViewState, defaultSettings, legacyViewSnapshot, normalizeHistory, restoreSettings, sharedSettingsSnapshot, viewStateSnapshot, type HomeSettings, type LegacyViewSnapshot, type OpenHistory, type Target, type WorkbenchTheme } from './settings';
import { obsidianStore } from './obsidian-store';
import { HomeView, HOME_VIEW } from './home-view';
import { AddModal } from './view/modals/task-add';
import { BatchAddModal } from './view/modals/task-batch-add';
import { AnnotationRangeModal, offerAnnotationUpdate } from './view/modals/annotation-range';
import { quickCheckin } from './view/modals/goal-checkin';
import type { FeatureHost } from './feature-api';
import { openSettings as openSettingsTab } from './feature-api';
import { registerFeatures } from './features';
import { disposeHomeSettings, renderHomeSettings } from './settings-view';
import { WorkbenchService } from './workbench/service';
import { mergeDiscovered, readLists, visibleLists, writeLists } from './workbench/lists';
import { RecordService, type RecordEntry } from './record-service';
import { DistillService } from './distill-service';
import { msg, resolveLocale, type MessageKey, type ResolvedLocale } from './i18n';
import { captureService, periodicNoteConfig } from './features/capture';
import type { CaptureService } from './capture-service';
import { registerWorkbenchIds } from './workbench/editor';
import { RECORD_SIDEBAR_VIEW, RecordSidebarView } from './view/record-sidebar';
import { RECORD_EDITOR_VIEW, RecordEditorView } from './view/record-editor-view';
import { RECORD_STUDIO_VIEW, RecordStudioView } from './view/record-studio-view';
import type { RecordStudioState } from './record-studio-state';
import type { RecordSelection } from './view/record-input';
import { RecordDrag } from './view/record-drag';
import { recordEditState } from './record-edit-state';
import { WorkbenchAgentGateway, type WorkbenchAgentApi } from './agent-gateway';
import { DEFAULT_GOAL_FOLDER, LongTermGoals } from './workbench/long-term-goals';
import { PeriodNoteService } from './workbench/period-notes';
import type { ReviewModalMode } from './workbench/period-review';
import { FOCUS_PREF_STORAGE_KEY, FOCUS_STORAGE_KEY, FocusTimer, focusTaskKey, MAX_MANUAL_SPENT_MINUTES, needsSpentConfirm, pendingSpentDelta, type FocusState } from './workbench/focus-timer';
import type { WorkbenchRecord } from './workbench/parse';
import { calendarDate, localCalendar } from './capture-service';
import { walk } from './workbench/tree';
import { FocusStatusBar, playSoftChime } from './view/focus-status';
import { NoteAnnotationManager } from './note-annotation-overlay';
import { projectMarkdown, rawRangeToProjected, extractReadingSelectionContext, extractSelectionContext, type NoteAnnotation, type PendingNoteQuote } from './note-annotations';
import { NoteAnnotateModal, type NoteAnnotateResult } from './view/modals/annotate';
import { PROTOCOL_ACTION, ProtocolDispatcher, type ProtocolResult } from './protocol';

const LOCAL_GOAL_FOLDER='daily-workbench:goal-folder';
const FOLLOW_OBSIDIAN_THEME='wb-follow-obsidian';
type MomentApi=((input?:unknown,format?:string,strict?:boolean)=>{isValid():boolean;format(fmt:string):string})&{locale():string};
const parseMoment=moment as unknown as MomentApi;

export default class HomePlugin extends Plugin implements FeatureHost {
 settings:HomeSettings=defaultSettings();data!:HomeDataService;
 workbench!:WorkbenchService;capture!:CaptureService;records!:RecordService;distill!:DistillService;
 goals!:LongTermGoals;
 periodNotes!:PeriodNoteService;
 focus!:FocusTimer;
 private focusStatusBar?:FocusStatusBar;
 private focusSpentTail:Promise<unknown>=Promise.resolve();
 agentApi!:WorkbenchAgentApi;
 noteAnnotations!:NoteAnnotationManager;
 protocol!:ProtocolDispatcher;
 onboardingSharedPreviewed=false;
 actions=new Map<string,{label:string;action:()=>unknown}>();
 private dailyAction?:(date?:string)=>Promise<void>;
 private settingsWriteTail:Promise<void>=Promise.resolve();
 private historyWriteTail:Promise<void>=Promise.resolve();
 private viewWriteTail:Promise<void>=Promise.resolve();
 private pendingLegacyViews:LegacyViewSnapshot|'copied'|null=null;
 private indexFingerprint='';
 private readonly privacyListeners=new Set<(enabled:boolean)=>void>();
 private readonly themeBodies=new Set<HTMLElement>();
 private readonly creatingLinks=new Map<string,Promise<void>>();
 recordDrag!:RecordDrag;
 get recordPrivacy():boolean{return !!this.settings.recordPrivacy;}
 onRecordPrivacy(listener:(enabled:boolean)=>void):()=>void{
  this.privacyListeners.add(listener);
  return ()=>this.privacyListeners.delete(listener);
 }
 setRecordPrivacy(next:boolean){
  const enabled=!!next;
  if(enabled){
   const selector='.wb-record-input,.wb-capture-input,.wb-studio-input,.wb-agent-preview';
   for(const body of this.themeBodies){
    const active=body.ownerDocument.activeElement as HTMLElement|null;
    if(active?.closest(selector))active.blur();
   }
   const active=window.document.activeElement as HTMLElement|null;
   if(active?.closest(selector))active.blur();
  }
  const changed=this.settings.recordPrivacy!==enabled;
  this.settings.recordPrivacy=enabled;
  for(const listener of this.privacyListeners)listener(enabled);
  for(const leaf of this.app.workspace.getLeavesOfType(HOME_VIEW)){
   if(leaf.view instanceof HomeView)leaf.view.syncPrivacyClass();
  }
  if(changed)void this.savePrefs();
 }
 resolvedLocale():ResolvedLocale{return resolveLocale(getLanguage?.()??parseMoment.locale());}
 t(key:MessageKey):string{return msg(this.resolvedLocale(),key);}
 private currentIndexFingerprint(){return JSON.stringify({sections:this.settings.sections,dailySource:this.settings.dailySource});}
 private registerTheme(){
  const workspace=this.app.workspace;
  const mainBody=workspace.containerEl.ownerDocument.body;
  const add=(body:HTMLElement)=>{
   this.themeBodies.add(body);
   body.classList.toggle(FOLLOW_OBSIDIAN_THEME,mainBody.classList.contains(FOLLOW_OBSIDIAN_THEME));
  };
  add(mainBody);
  workspace.iterateAllLeaves(leaf=>add(leaf.view.containerEl.ownerDocument.body));
  this.syncTheme();
  this.registerEvent(workspace.on('window-open',win=>add(win.doc.body)));
  this.registerEvent(workspace.on('window-close',win=>this.themeBodies.delete(win.doc.body)));
  this.register(()=>{for(const body of this.themeBodies)body.classList.remove(FOLLOW_OBSIDIAN_THEME);this.themeBodies.clear();});
 }
 private syncTheme(){
  for(const body of this.themeBodies)body.classList.toggle(FOLLOW_OBSIDIAN_THEME,this.settings.theme==='obsidian');
 }
 async onload(){
  const raw=await this.loadData() as Partial<HomeSettings>|null;
  this.settings=restoreSettings(raw);
  this.registerTheme();
  this.indexFingerprint=this.currentIndexFingerprint();
  const stored=await this.readHistory();
  const legacy=!stored&&this.settings.history.length>0;
  if(stored)this.settings.history=stored;
  const viewState=await this.readViewState();
  if(viewState)applyViewState(this.settings,viewState);
  else this.pendingLegacyViews=legacyViewSnapshot(raw);
  this.data=new HomeDataService(obsidianStore(this.app),this.settings);this.data.updateSettings(this.settings);
  if(legacy){void this.persistHistory();void this.save();}
  else if(stored&&Array.isArray(raw?.history))void this.save();
  if(this.pendingLegacyViews)void this.savePrefs().catch(()=>new Notice(this.t('errLegacyPrefMigration')));
  this.capture=captureService(this);this.workbench=new WorkbenchService(this.data,this.capture,{id:()=>`wb-${crypto.randomUUID()}`,isDaily:(relative,format)=>relative.endsWith('.md')&&parseMoment(relative.slice(0,-3),format,true).isValid()});
  this.goals=new LongTermGoals(this.data,{parse:parseYaml,stringify:stringifyYaml},path=>this.workbench.isDaily(path),()=>this.t('goalSection'));
 this.periodNotes=new PeriodNoteService(this.data,{
  config:(period,override)=>periodicNoteConfig(this.app,period,override),
  formatDate:(date,format)=>parseMoment(date,'YYYY-MM-DD',true).format(format),
 });
  const localFolder:unknown=this.app.loadLocalStorage(LOCAL_GOAL_FOLDER);
  if(typeof localFolder==='string')this.goals.localFolder=normalizePath(localFolder)??undefined;
  this.records=new RecordService(this.data,this.capture,{isDaily:(relative,format)=>relative.endsWith('.md')&&parseMoment(relative.slice(0,-3),format,true).isValid(),date:(relative,format)=>{const parsed=parseMoment(relative.replace(/\.md$/i,''),format,true);return parsed.isValid()?parsed.format('YYYY-MM-DD'):null;}});
  this.distill=new DistillService(this.data,this.records,this.capture);
  this.focus=new FocusTimer({
   now:()=>Date.now(),
   setInterval:(fn,ms)=>window.setInterval(fn,ms),
   clearInterval:id=>window.clearInterval(id),
   load:()=>{const value:unknown=this.app.loadLocalStorage(FOCUS_STORAGE_KEY);return value;},
   save:value=>this.app.saveLocalStorage(FOCUS_STORAGE_KEY,value),
   loadPref:()=>{const value:unknown=this.app.loadLocalStorage(FOCUS_PREF_STORAGE_KEY);return value;},
   savePref:value=>this.app.saveLocalStorage(FOCUS_PREF_STORAGE_KEY,value),
   onExpire:state=>this.handleFocusExpire(state),
   onChange:state=>this.handleFocusChange(state),
   onTick:state=>this.focusStatusBar?.tick(state,Date.now()),
  });
  if(!Platform.isMobile)this.focusStatusBar=new FocusStatusBar(this);
  this.focus.restore();
  this.focusStatusBar?.update(this.focus.state,Date.now());
  const agentGateway=new WorkbenchAgentGateway(this,async drafts=>{
   (await this.agentHome()).openAgentTaskReview(drafts);
  },async text=>{
   await (await this.agentHome()).stageAgentRecord(text);
  });
  this.agentApi=agentGateway.api;
  this.register(()=>agentGateway.dispose());
  this.protocol=new ProtocolDispatcher({
   enabled:()=>this.settings.protocolEnabled,
   now:()=>this.capture.environment.now(),
   defaultList:()=>visibleLists(readLists(this.settings))[0]?.name||readLists(this.settings)[0]?.name||'工作',
   data:this.data,
   capture:this.capture,
   records:this.records,
   workbench:this.workbench,
   goals:this.goals,
   goalTasks:path=>this.goalTasks(path),
   openView:async(view,date)=>{
    if(view==='studio'){await this.openRecordStudio();return;}
    if(view==='goals'){await this.openLongTermGoals();return;}
    if(view==='review'){await this.openRecordReview('random');return;}
    if(view==='daily'||view==='weekly'||view==='monthly'||view==='yearly'){await this.openDailyReview(view,date);return;}
    await this.openHome();
    await (await this.agentHome()).openProtocolView(view,date);
   },
   afterWrite:async(op,path,silent)=>{
    this.refresh(path);
    if(silent)return;
    if(op==='checkin')await this.openLongTermGoals();
    else await this.openHome();
   },
   notify:message=>{new Notice(message);},
  });
  this.registerObsidianProtocolHandler(PROTOCOL_ACTION,params=>{void this.handleProtocol(params);});
  registerShare(this);
  registerFeatures(this);this.registerView(HOME_VIEW,leaf=>new HomeView(leaf,this));
  this.registerView(RECORD_SIDEBAR_VIEW,leaf=>new RecordSidebarView(leaf,this));
  this.registerView(RECORD_EDITOR_VIEW,leaf=>new RecordEditorView(leaf,this));
  this.registerView(RECORD_STUDIO_VIEW,leaf=>new RecordStudioView(leaf,this));this.recordDrag=new RecordDrag(this);
  this.noteAnnotations=new NoteAnnotationManager(this);
  this.registerEditorExtension(this.noteAnnotations.editorExtension());
  this.registerMarkdownPostProcessor((el,ctx)=>this.noteAnnotations.decorateReadingView(el,ctx));
  this.registerEvent(this.app.workspace.on('editor-menu',(menu,editor,info)=>{
   const file=info.file;
   if(!file||!/\.md$/i.test(file.path)||!this.data.allowed(file.path)||this.workbench.isDaily(file.path))return;
   if(!editor.somethingSelected())return;
   menu.addItem(item=>item.setTitle(this.t('menuAnnotateToWorkbench')).setIcon('message-square').onClick(()=>void this.annotateFromEditor(editor,file)));
   if(this.noteAnnotations.hasSnapshot()&&!this.noteAnnotations.hasForNote(file.path))return;
   const path=file.path,source=editor.getValue(),doc=activeDocument;
   const start=editor.posToOffset(editor.getCursor('from')),end=editor.posToOffset(editor.getCursor('to'));
   if(!source.slice(start,end).trim())return;
   menu.addItem(item=>item.setTitle(this.t('menuUpdateAnnotation')).setIcon('text-select').onClick(event=>{
    const {projFrom:from,projTo:to}=rawRangeToProjected(projectMarkdown(source),start,end);
    const position='clientX' in event&&event.clientX?{x:event.clientX,y:event.clientY}:undefined;
    void offerAnnotationUpdate(this,path,source,{from,to},doc,position);
   }));
  }));
  this.addCommand({id:'annotate-selection',name:this.t('noteAnnotateCommand'),callback:()=>void this.pickActiveNoteSelection()});
  this.addCommand({id:'long-term-goals',name:this.t('cmdLongTermGoals'),callback:()=>void this.openLongTermGoals()});
  this.addCommand({id:'goal-quick-checkin',name:this.t('goalQuick'),callback:()=>void quickCheckin(this)});
  this.addCommand({id:'open-record-sidebar',name:this.t('cmdOpenRecordSidebar'),callback:()=>void this.openRecordSidebar()});
  this.addCommand({id:'open-record-studio',name:this.t('recordStudioOpen'),callback:()=>void this.openRecordStudio()});
  this.addCommand({id:'toggle-record-privacy',name:this.t('cmdToggleRecordPrivacy'),callback:()=>{this.setRecordPrivacy(!this.recordPrivacy);new Notice(this.t(this.recordPrivacy?'recordPrivacyEnabled':'recordPrivacyDisabled'));}});
  this.addCommand({id:'open-navigation',name:this.resolvedLocale()==='zh'?'搜索工作台功能':'Search Workbench features',callback:async()=>{
   const current=this.app.workspace.getActiveViewOfType(HomeView);
   if(current){current.openNavigation();return;}
   await this.openHome();
   (await this.agentHome()).openNavigation();
  }});
  this.addCommand({id:'open-home',name:this.t('cmdOpenHome'),callback:()=>void this.openHome()});
  this.addCommand({id:'add-task',name:this.t('cmdAddTask'),callback:()=>void this.addTaskFromCommand()});
  this.addCommand({id:'batch-add-tasks',name:this.t('cmdBatchAddTasks'),callback:()=>void this.batchAddTasksFromCommand()});
  this.addCommand({id:'task-search',name:this.t('cmdTaskSearch'),callback:()=>void this.focusTask('search')});
  this.addCommand({id:'tasks-due-today',name:this.t('cmdTasksDueToday'),callback:()=>void this.focusTask('today')});
  this.addCommand({id:'daily-review',name:this.t('cmdDailyReview'),callback:()=>void this.openDailyReview('daily')});
  this.addCommand({id:'weekly-review',name:this.t('cmdWeeklyReview'),callback:()=>void this.openDailyReview('weekly')});
  this.addCommand({id:'monthly-review',name:this.t('cmdMonthlyReview'),callback:()=>void this.openDailyReview('monthly')});
  this.addCommand({id:'yearly-review',name:this.t('cmdYearlyReview'),callback:()=>void this.openDailyReview('yearly')});
  this.addCommand({id:'task-triage',name:this.t('cmdTaskTriage'),callback:()=>void this.openTaskTriage()});
  this.addCommand({id:'record-review',name:this.t('cmdRecordReview'),callback:()=>void this.openRecordReview()});
  this.addCommand({id:'highlight-review',name:this.t('reviewHighlightCommand'),callback:()=>void this.openRecordReview('highlights')});
  this.addCommand({id:'shortcuts',name:this.t('cmdShortcuts'),callback:()=>void this.openShortcuts()});
  this.addCommand({id:'focus-toggle-pause',name:this.t('cmdFocusTogglePause'),callback:()=>{
   const active=this.focus.state;
   if(!active||active.phase==='settling'){new Notice(this.t('focusNoActive'));return;}
   this.focus.togglePause();
  }});
  this.addCommand({id:'focus-reveal',name:this.t('cmdFocusReveal'),callback:()=>{
   if(!this.focus.state){new Notice(this.t('focusNoActive'));return;}
   void this.revealFocusedTask();
  }});
  this.addCommand({id:'focus-stop',name:this.t('cmdFocusStop'),callback:()=>{
   if(!this.focus.state){new Notice(this.t('focusNoActive'));return;}
   void this.stopFocusedFromStatus();
  }});
  this.addRibbonIcon('house',this.t('cmdOpenHome'),()=>void this.openHome());this.addSettingTab(new HomeSettingsTab(this.app,this));
  this.registerEvent(this.app.vault.on('modify',file=>{if(this.data.allowed(file.path)){this.data.invalidateContent(file.path);this.workbench.markDirty(file.path);this.records.markDirty(file.path);this.refresh(file.path);}}));
  this.registerEvent(this.app.vault.on('create',file=>{if(this.data.allowed(file.path)){this.data.invalidate(file.path);this.workbench.markDirty(file.path);this.records.markDirty(file.path);this.refresh(file.path);}}));
  registerWorkbenchIds(this);
  this.registerEvent(this.app.vault.on('rename',(file,oldPath)=>{const changed=this.data.onRename(oldPath,file.path);this.workbench.dropPath(oldPath);this.workbench.markDirty(file.path);this.records.dropPath(oldPath);this.records.markDirty(file.path);if(this.focus.state?.taskPath===oldPath)this.focus.syncTask({taskPath:file.path,...(this.focus.state.goalPath===oldPath?{goalPath:file.path}:{})});for(const leaf of this.app.workspace.getLeavesOfType(HOME_VIEW))if(leaf.view instanceof HomeView)leaf.view.renameGoal(oldPath,file.path);if(changed)void this.save();else if(this.workbench.isDaily(oldPath)||this.workbench.isDaily(file.path)||this.records.isDaily(oldPath)||this.records.isDaily(file.path)||this.goals.owns(oldPath)||this.goals.owns(file.path))this.refresh();}));
  this.registerEvent(this.app.vault.on('delete',file=>{const changed=this.data.onDelete(file.path);this.workbench.dropPath(file.path);this.records.dropPath(file.path);if(this.focus.state?.taskPath===file.path)this.focus.clear();if(changed)void this.save();else if(this.workbench.isDaily(file.path)||this.records.isDaily(file.path)||this.goals.owns(file.path))this.refresh();}));
  this.registerEvent(this.app.workspace.on('file-open',file=>{if(file&&this.data.allowed(file.path)){this.data.recordOpen(file.path);void this.persistHistory();}}));
  this.app.workspace.onLayoutReady(()=>{
   this.app.workspace.detachLeavesOfType('daily-workbench-long-term-goals');
   void this.validateFocusTask();
   if(this.settings.openOnStartup)void this.openHome();
  });
 }
 private handleFocusExpire(state:FocusState){
  new Notice(this.t('focusExpiredNotice').replace('{title}',state.title||'未命名任务'));
  if(this.settings.focusChime)playSoftChime();
  void this.commitFocusSpent(state);
 }
 waitForFocusSpent():Promise<void>{
  return this.focusSpentTail.then(()=>undefined,()=>undefined);
 }
 private enqueueFocusSpent<T>(fn:()=>Promise<T>):Promise<T>{
  const run=this.focusSpentTail.catch(()=>undefined).then(fn);
  this.focusSpentTail=run.catch(()=>undefined);
  return run;
 }
 private async locateFocusRow(state:Pick<FocusState,'taskId'|'taskPath'|'goalPath'>):Promise<{source:WorkbenchService;row:WorkbenchRecord}|null>{
  if(!this.data.allowed(state.taskPath))return null;
  const isGoal=!!state.goalPath||this.goals.owns(state.taskPath);
  if(isGoal){
   const source=this.goalTasks(state.taskPath);
   const text=await this.data.read(state.taskPath);
   if(this.goals.taskFile(state.taskPath).status(text)!=='active')return null;
   const snap=await source.snapshot();
   const row=snap.byId.get(state.taskId);
   if(!row||row.path!==state.taskPath||row.problem)return null;
   return {source,row};
  }
  const snap=await this.workbench.snapshot();
  const row=snap.byId.get(state.taskId);
  if(!row||row.path!==state.taskPath||row.problem)return null;
  return {source:this.workbench,row};
 }
 commitFocusSpent(expected?:FocusState|null,options?:{overrideMinutes?:number;ignoreConfirm?:boolean}):Promise<{logged:number;total:number;date:string}|null>{
  return this.enqueueFocusSpent(async()=>{
   const cur=this.focus.state;
   if(!cur||cur.phase!=='settling')return null;
   if(expected&&(cur.startedAt!==expected.startedAt||focusTaskKey(cur)!==focusTaskKey(expected)))return null;
   const now=Date.now();
   if(!options?.ignoreConfirm&&(cur.spentNeedsConfirm||needsSpentConfirm(cur,now)))return null;
   const override=options?.overrideMinutes;
   const delta=override!==undefined&&Number.isFinite(override)&&override>0
    ?Math.max(1,Math.min(MAX_MANUAL_SPENT_MINUTES,Math.round(override)))
    :pendingSpentDelta(cur,now);
   if(delta<=0)return null;
   try{
    const found=await this.locateFocusRow(cur);
    if(!found)return null;
    const today=calendarDate(localCalendar(this.capture.environment.now()));
    const res=await found.source.addSpent(found.row,delta,today);
    const after=this.focus.state;
    if(after&&after.phase==='settling'&&after.startedAt===cur.startedAt&&focusTaskKey(after)===focusTaskKey(cur)){
     const totalLogged=override!==undefined?delta:(cur.spentLogged??0)+delta;
     this.focus.markSpentLogged(totalLogged,today);
    }
    this.refresh(found.row.path);
    return {logged:delta,total:res.spent?.total??delta,date:today};
   }catch(error){
    if(options?.ignoreConfirm)throw error;
    return null;
   }
  });
 }
 logDetachedFocusSpent(prev:FocusState,minutes:number):Promise<{logged:number;total:number;undo:()=>Promise<void>}|null>{
  const delta=Math.max(1,Math.min(MAX_MANUAL_SPENT_MINUTES,Math.round(minutes)));
  return this.enqueueFocusSpent(async()=>{
   try{
    const found=await this.locateFocusRow(prev);
    if(!found)return null;
    const today=calendarDate(localCalendar(this.capture.environment.now()));
    const res=await found.source.addSpent(found.row,delta,today);
    this.refresh(found.row.path);
    return {
     logged:delta,
     total:res.spent?.total??delta,
     undo:async()=>{await res.undo();this.refresh(found.row.path);},
    };
   }catch{
    return null;
   }
  });
 }
 undoFocusSpent():Promise<boolean>{
  return this.enqueueFocusSpent(async()=>{
   const cur=this.focus.state;
   if(!cur?.spentLogged||cur.spentLogged<=0)return false;
   const found=await this.locateFocusRow(cur);
   if(!found)return false;
   await found.source.addSpent(found.row,-cur.spentLogged,cur.spentLoggedDate);
   const after=this.focus.state;
   if(after&&after.startedAt===cur.startedAt&&focusTaskKey(after)===focusTaskKey(cur)){
    this.focus.markSpentUndone();
   }
   this.refresh(found.row.path);
   return true;
  });
 }
 private handleFocusChange(state:FocusState|null){
  this.focusStatusBar?.update(state,Date.now());
  for(const leaf of this.app.workspace.getLeavesOfType(HOME_VIEW)){
   if(leaf.view instanceof HomeView)void leaf.view.render(['tasks']);
  }
 }
 async validateFocusTask(){
  const state=this.focus.state;
  if(!state)return;
  if(!this.data.allowed(state.taskPath)){this.focus.clear();return;}
  try{
   const isGoal=this.goals.owns(state.taskPath);
   if(isGoal){
    const goals=await this.goals.list();
    const goal=goals.find(item=>item.path===state.taskPath);
    if(!goal||goal.status!=='active'){this.focus.clear();return;}
    let foundTitle:string|undefined;
    let valid=false;
    const allowDone=state.phase==='settling'&&!!state.completedDuringFocus;
    for(const root of goal.tasks??[])for(const row of walk(root)){
     if(row.id===state.taskId&&!row.problem&&(row.state==='pending'||row.state==='doing'||(allowDone&&row.state==='done'))){
      valid=true;foundTitle=this.workbench.display(row)||state.title;
     }
    }
    if(!valid){this.focus.clear();return;}
    this.focus.syncTask({title:foundTitle,goalPath:goal.path});
   }else{
    const allowDone=state.phase==='settling'&&!!state.completedDuringFocus;
    const snap=await this.workbench.snapshot();
    const row=snap.byId.get(state.taskId);
    if(!row||row.path!==state.taskPath||row.problem||(row.state!=='pending'&&row.state!=='doing'&&!(allowDone&&row.state==='done'))){
     if(!snap.failures)this.focus.clear();
     return;
    }
    this.focus.syncTask({title:this.workbench.display(row)||state.title});
   }
   const cur=this.focus.state;
   if(cur&&cur.phase==='settling'&&!cur.spentNeedsConfirm&&!cur.spentDismissed&&pendingSpentDelta(cur,Date.now())>0){
    await this.commitFocusSpent(cur);
   }
  }catch{void 0;}
 }
 async revealFocusedTask(options?:{immersive?:boolean}){
  const state=this.focus.state;
  if(!state)return;
  await this.openHome();
  const home=await this.agentHome();
  await home.revealFocusedTask(state,options);
 }
 async logFocusedProgressFromStatus(){
  const state=this.focus.state;
  if(!state)return;
  await this.openHome();
  const home=await this.agentHome();
  await home.logFocusedProgress();
 }
 async stopFocusedFromStatus(){
  const state=this.focus.state;
  if(!state)return;
  const next=this.focus.stop();
  if(next){
   await this.commitFocusSpent(next);
   await this.revealFocusedTask();
  }
 }
 async openHome(){let leaf=this.app.workspace.getLeavesOfType(HOME_VIEW)[0];if(!leaf){leaf=this.app.workspace.getLeaf('tab');await leaf.setViewState({type:HOME_VIEW,active:true});}await this.app.workspace.revealLeaf(leaf);}
 handleProtocol(params:ObsidianProtocolData):Promise<ProtocolResult>{return this.protocol.handle(params);}
 async openLongTermGoals(){
  await this.openHome();
  (await this.agentHome()).openLongTermGoals();
 }
 async setGoalLink(path:string,link:boolean){
  const archived=link&&await this.goals.validateLink(path);
  if(!link||!this.goals.owns(path)){
   await this.persistSettings(false,{goalLink:{path,link}});
   this.refresh();
  }
  return archived;
 }
 async setGoalFolder(path:string,scope:'shared'|'local'='shared'){
  const folder=normalizePath(path);
  if(!folder||!this.data.allowed(folder))throw Error(this.t('errGoalFolderInvalid'));
  const entry=await this.data.stat(folder);
  const available=entry?entry.folder:scope==='shared'&&folder===DEFAULT_GOAL_FOLDER;
  if(!available)throw Error(this.t('errGoalFolderMissing'));
  if(scope==='local'){
   this.app.saveLocalStorage(LOCAL_GOAL_FOLDER,folder);
   this.goals.localFolder=folder;
  }else{
   await this.persistSettings(false,{longTermGoalsFolder:folder===DEFAULT_GOAL_FOLDER?'':folder});
   if(this.goals.localFolder){
    this.app.saveLocalStorage(LOCAL_GOAL_FOLDER,null);
    this.goals.localFolder=undefined;
   }
  }
  this.refresh();
 }
 goalTasks(path:string){return new WorkbenchService(this.data,this.capture,this.workbench.environment,this.goals.taskFile(path));}
 private async agentHome(){
  let leaf=this.app.workspace.getLeavesOfType(HOME_VIEW)[0];
  if(!leaf){await this.openHome();leaf=this.app.workspace.getLeavesOfType(HOME_VIEW)[0];}
  await leaf?.loadIfDeferred();
  if(!(leaf?.view instanceof HomeView))throw Error(this.t('errAgentViewMissing'));
  return leaf.view;
 }
 async openRecordSidebar(){
  let leaf=this.app.workspace.getLeavesOfType(RECORD_SIDEBAR_VIEW)[0];
  if(!leaf){leaf=this.app.workspace.getRightLeaf(false)??this.app.workspace.getLeaf('tab');await leaf.setViewState({type:RECORD_SIDEBAR_VIEW,active:true});}
  await this.app.workspace.revealLeaf(leaf);
 }
 async openRecordEditor(row:RecordEntry){
  if(!this.data.allowed(row.path))return;
  let leaf=this.app.workspace.getLeavesOfType(RECORD_EDITOR_VIEW).find(leaf=>{const state=recordEditState(leaf.view.getState());return state?.row.path===row.path&&state.row.version===row.version;});
  if(Platform.isMobile){
   if(!leaf){leaf=this.app.workspace.getLeaf('tab');await leaf.setViewState({type:RECORD_EDITOR_VIEW,state:{row,text:row.text,attachments:[]},active:true});}
   await this.app.workspace.revealLeaf(leaf);
   return;
  }
  if(!leaf){leaf=this.app.workspace.getRightLeaf(true)??this.app.workspace.getLeaf('tab');await leaf.setViewState({type:RECORD_EDITOR_VIEW,state:{row,text:row.text,attachments:[]},active:false});}
  this.app.workspace.rightSplit.expand();await this.app.workspace.revealLeaf(leaf);
 }
 async openRecordStudio(initial?:Partial<RecordStudioState>,options?:{newTab?:boolean;selection?:RecordSelection|null}){
  if(initial?.entry&&!this.data.allowed(initial.entry.path))return;
  const leaves=this.app.workspace.getLeavesOfType(RECORD_STUDIO_VIEW);
  let leaf=initial?.entry&&!options?.newTab
   ?leaves.find(item=>{const st=item.view.getState() as Partial<RecordStudioState>|undefined;return st?.entry?.path===initial.entry!.path&&st?.entry?.version===initial.entry!.version;})
   :undefined;
  const hasPayload=!!(initial?.entry||initial?.text?.trim()||initial?.attachments?.length||initial?.topic);
  if(!leaf&&!options?.newTab){
   if(hasPayload){
    leaf=leaves.find(item=>{const st=item.view.getState() as Partial<RecordStudioState>|undefined;return !st?.entry&&!(st?.text||'').trim()&&!(st?.attachments?.length)&&!st?.topic;});
   }else{
    leaf=leaves[0];
   }
  }
  const state:RecordStudioState={
   text:initial?.text??'',
   attachments:initial?.attachments??[],
   mode:initial?.mode??'continuous',
   ...(initial?.topic?{topic:initial.topic}:{}),
   ...(initial?.entry?{entry:initial.entry}:{}),
   ...(initial?.preview?{preview:true}:{}),
  };
  const created=!leaf;
  if(!leaf){
   leaf=this.app.workspace.getLeaf('tab');
   await leaf.setViewState({type:RECORD_STUDIO_VIEW,state:{...state},active:true});
  }
  await leaf.loadIfDeferred();
  if(leaf.view instanceof RecordStudioView&&hasPayload&&(created||!leaf.view.isDirty)){
   leaf.view.applyInitial(state,options?.selection);
  }
  await this.app.workspace.revealLeaf(leaf);
 }
 async openShortcuts(){await this.openHome();const leaf=this.app.workspace.getLeavesOfType(HOME_VIEW)[0];if(leaf?.view instanceof HomeView)leaf.view.openShortcuts();}
 async openDailyReview(mode:ReviewModalMode='daily',anchorDate?:string){await this.openHome();const leaf=this.app.workspace.getLeavesOfType(HOME_VIEW)[0];if(leaf?.view instanceof HomeView)leaf.view.openDailyReview(mode,anchorDate);}
 async openTaskTriage(){await this.openHome();const leaf=this.app.workspace.getLeavesOfType(HOME_VIEW)[0];if(leaf?.view instanceof HomeView)leaf.view.openTaskTriage();}
 async openRecordReview(mode:'history'|'random'|'highlights'='random'){
  await this.openHome();
  const leaf=this.app.workspace.getLeavesOfType(HOME_VIEW)[0];
  await leaf?.loadIfDeferred();
  if(leaf?.view instanceof HomeView)await leaf.view.openRecordReview(mode);
 }
 async addTaskFromCommand(){
  const lists=visibleLists(readLists(this.settings));
  if(!lists.length){new Notice(this.t('errNoVisibleList'));return;}
  new AddModal(this,lists[0].name,undefined,info=>{
   for(const leaf of this.app.workspace.getLeavesOfType(HOME_VIEW)){const view=leaf.view;if(view instanceof HomeView)view.afterListedAdd(info);}
  }).open();
 }
 async batchAddTasksFromCommand(){
  const lists=visibleLists(readLists(this.settings));
  if(!lists.length){new Notice(this.t('errNoVisibleList'));return;}
  new BatchAddModal(this,{
   list:lists[0].name,
   created:info=>{
    for(const leaf of this.app.workspace.getLeavesOfType(HOME_VIEW)){const view=leaf.view;if(view instanceof HomeView)view.afterBatchAdd(info);}
   },
  }).open();
 }
 async focusTask(kind:'search'|'today'){
  await this.openHome();
  for(const leaf of this.app.workspace.getLeavesOfType(HOME_VIEW)){if(leaf.view instanceof HomeView)void leaf.view.focusTask(kind);}
 }
 openSettings(){openSettingsTab(this.app,this.manifest.id);}
 markOnboardingShared(){
  if(this.onboardingSharedPreviewed)return;
  this.onboardingSharedPreviewed=true;
  for(const leaf of this.app.workspace.getLeavesOfType(HOME_VIEW)){
   if(leaf.view instanceof HomeView)void leaf.view.render(['shell']);
  }
 }
 async openDaily(date?:string){if(this.dailyAction)await this.dailyAction(date);else new Notice(this.t('errDailyNotConfigured'));}
 private historyFile(){return this.app.vault.configDir+'/plugins/'+this.manifest.id+'/history.json';}
 private async readHistory():Promise<OpenHistory[]|null>{try{const file=this.historyFile();if(!await this.app.vault.adapter.exists(file))return null;return normalizeHistory(JSON.parse(await this.app.vault.adapter.read(file)));}catch{return null;}}
 private persistHistory(){const snapshot=structuredClone(this.settings.history);const write=this.historyWriteTail.catch(()=>{}).then(()=>this.app.vault.adapter.write(this.historyFile(),JSON.stringify(snapshot)));this.historyWriteTail=write;return write;}
 private viewStateFile(){return this.app.vault.configDir+'/plugins/'+this.manifest.id+'/view-state.json';}
 private async readViewState():Promise<unknown>{try{const file=this.viewStateFile();if(!await this.app.vault.adapter.exists(file))return null;return JSON.parse(await this.app.vault.adapter.read(file)) as unknown;}catch{return null;}}
 private persistSettings(cleanupOnly=false,overrides:Partial<Pick<HomeSettings,'theme'|'longTermGoalsFolder'>>&{goalLink?:{path:string;link:boolean}}={}){
  const write=this.settingsWriteTail.catch(()=>{}).then(async()=>{
   const pending=this.pendingLegacyViews;
   if(cleanupOnly&&pending!=='copied')return;
   const snapshot=sharedSettingsSnapshot(this.settings);
   const data=pending==='copied'?snapshot:{...snapshot,...pending};
   data.theme=overrides.theme??this.settings.theme;
   data.longTermGoalsFolder=overrides.longTermGoalsFolder??this.settings.longTermGoalsFolder;
   if(overrides.goalLink){
    const {path,link}=overrides.goalLink;
    const paths=new Set(this.settings.linkedGoalPaths);
    if(link)paths.add(path);else paths.delete(path);
    data.linkedGoalPaths=[...paths];
   }
   await this.saveData(data);
   if(overrides.goalLink&&data.linkedGoalPaths)this.settings.linkedGoalPaths=data.linkedGoalPaths;
   if(overrides.theme!==undefined){this.settings.theme=overrides.theme;this.syncTheme();}
   if(overrides.longTermGoalsFolder!==undefined)this.settings.longTermGoalsFolder=overrides.longTermGoalsFolder;
   if(pending==='copied')this.pendingLegacyViews=null;
  });
  this.settingsWriteTail=write;
  return write;
 }
 setTheme(theme:WorkbenchTheme){return this.persistSettings(false,{theme});}
 reconcileIndex(){
  const policyChanged=this.data.updateSettings(this.settings);
  const nextIndex=this.currentIndexFingerprint();
  const indexChanged=nextIndex!==this.indexFingerprint;
  if(policyChanged||indexChanged){this.indexFingerprint=nextIndex;this.workbench.resetIndex();this.records.resetIndex();}
 }
 async save(){this.reconcileIndex();await this.persistSettings();void this.persistHistory();this.refresh();}
 onunload(){this.focus?.dispose();this.focusStatusBar?.dispose();this.focusStatusBar=undefined;this.recordDrag?.end();this.noteAnnotations?.dispose();}
 async savePrefs(){
  const snapshot=viewStateSnapshot(this.settings);
  const write=this.viewWriteTail.catch(()=>{}).then(async()=>{
   await this.app.vault.adapter.write(this.viewStateFile(),JSON.stringify(snapshot));
   if(this.pendingLegacyViews){
    this.pendingLegacyViews='copied';
    void this.persistSettings(true).catch(()=>new Notice(this.t('errViewStateRetry')));
   }
  });
  this.viewWriteTail=write;
  return write;
 }
 syncDiscoveredLists(names:string[]){const lists=mergeDiscovered(this.settings,names);if(!lists)return;writeLists(this.settings,lists);void this.save();}
 refresh(path?:string){
  for(const leaf of this.app.workspace.getLeavesOfType(HOME_VIEW)){if(leaf.view instanceof HomeView&&(path===undefined||leaf.view.affects(path)))void leaf.view.render();}
  for(const leaf of this.app.workspace.getLeavesOfType(RECORD_SIDEBAR_VIEW)){if(leaf.view instanceof RecordSidebarView)leaf.view.refreshHistory(path);}
  this.noteAnnotations?.invalidate(path);
 }
 refreshNoteAnnotations(path?:string){
  this.noteAnnotations?.refreshDisplay();
  if(path)this.noteAnnotations?.invalidate(path);
 }
 adjustAnnotation(annotation:NoteAnnotation){new AnnotationRangeModal(this,annotation).open();}
 async jumpToNoteAnnotation(annotation:NoteAnnotation){
  await this.noteAnnotations.jumpToAnnotation(annotation);
 }
 async revealAnnotationInHome(row:RecordEntry){
  if(!this.data.allowed(row.path)||!this.records.isDaily(row.path)){new Notice(this.t('errSourceUnavailable'));return;}
  await this.openHome();
  const home=await this.agentHome();
  await home.revealRecord(row);
 }
 async revealAnnotationInSidebar(notePath:string,recordId:string){
  await this.openRecordSidebar();
  const leaf=this.app.workspace.getLeavesOfType(RECORD_SIDEBAR_VIEW)[0];
  if(!leaf)return;
  await leaf.loadIfDeferred();
  if(leaf.view instanceof RecordSidebarView){
   await leaf.view.focusAnnotationCard(recordId,notePath);
  }
 }
 async pickActiveNoteSelection(){
  const pending=await this.captureSelectionFromActiveView();
  if(!pending)return;
  await this.annotateNoteSelection(pending);
 }
 private async annotateFromEditor(editor:Editor,file:TFile){
  if(!this.data.allowed(file.path)||this.workbench.isDaily(file.path)){new Notice(this.t('noteAnnotateNoFile'));return;}
  if(!editor.somethingSelected()){new Notice(this.t('noteAnnotateNoSelection'));return;}
  const from=editor.posToOffset(editor.getCursor('from'));
  const to=editor.posToOffset(editor.getCursor('to'));
  const extracted=extractSelectionContext(editor.getValue(),Math.min(from,to),Math.max(from,to));
  if(!extracted){new Notice(this.t('noteAnnotateNoSelection'));return;}
  await this.annotateNoteSelection({
   notePath:file.path,
   noteName:file.basename,
   ...(extracted.heading?{heading:extracted.heading}:{}),
   quote:extracted.quote,
   ...(extracted.quoteMeta?{quoteMeta:extracted.quoteMeta}:{}),
   from:Math.min(from,to),
   to:Math.max(from,to),
  });
 }
 private async captureSelectionFromActiveView():Promise<PendingNoteQuote|null>{
  let view=this.app.workspace.getActiveViewOfType(MarkdownView);
  if(!view){
   const active=this.app.workspace.getActiveFile();
   if(active){
    const leaf=this.app.workspace.getLeavesOfType('markdown').find(item=>item.view instanceof MarkdownView&&item.view.file?.path===active.path);
    if(leaf?.view instanceof MarkdownView)view=leaf.view;
   }
  }
  const file=view?.file;
  if(!view||!file||!/\.md$/i.test(file.path)||!this.data.allowed(file.path)||this.workbench.isDaily(file.path)){
   new Notice(this.t('noteAnnotateNoFile'));
   return null;
  }
  if(view.getMode()==='source'){
   const editor=view.editor;
   if(!editor.somethingSelected()){new Notice(this.t('noteAnnotateNoSelection'));return null;}
   const from=editor.posToOffset(editor.getCursor('from'));
   const to=editor.posToOffset(editor.getCursor('to'));
   const extracted=extractSelectionContext(editor.getValue(),Math.min(from,to),Math.max(from,to));
   if(!extracted){new Notice(this.t('noteAnnotateNoSelection'));return null;}
   return {
    notePath:file.path,
    noteName:file.basename,
    ...(extracted.heading?{heading:extracted.heading}:{}),
    quote:extracted.quote,
    ...(extracted.quoteMeta?{quoteMeta:extracted.quoteMeta}:{}),
    from:Math.min(from,to),
    to:Math.max(from,to),
   };
  }
  const doc=view.containerEl.ownerDocument;
  const sel=doc.getSelection();
  const selectedText=sel?.toString().trim()??'';
  if(!selectedText){new Notice(this.t('noteAnnotateNoSelection'));return null;}
  const previewEl=view.previewMode?.containerEl??view.contentEl;
  const headingHint=this.readingSelectionHeading(sel,previewEl);
  let source='';
  try{source=await this.data.read(file.path);}
  catch{new Notice(this.t('errReadNoteFailed'));return null;}
  const extracted=extractReadingSelectionContext(source,selectedText,headingHint);
  if(!extracted){new Notice(this.t('noteAnnotateNoSelection'));return null;}
  return {
   notePath:file.path,
   noteName:file.basename,
   ...(extracted.heading?{heading:extracted.heading}:{}),
   quote:extracted.quote,
   ...(extracted.quoteMeta?{quoteMeta:extracted.quoteMeta}:{}),
   ...(extracted.from!==undefined?{from:extracted.from}:{}),
   ...(extracted.to!==undefined?{to:extracted.to}:{}),
  };
 }
 private readingSelectionHeading(sel:Selection|null,container:HTMLElement):string|undefined {
  if(!sel?.anchorNode||!container.contains(sel.anchorNode))return undefined;
  let lastHeading:string|undefined;
  for(const el of Array.from(container.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'))){
   const pos=el.compareDocumentPosition(sel.anchorNode);
   if(pos&Node.DOCUMENT_POSITION_FOLLOWING){
    const text=el.textContent?.replace(/^#+\s*/,'').trim();
    if(text)lastHeading=text;
   }
  }
  return lastHeading;
 }
 async annotateNoteSelection(pending:PendingNoteQuote,options?:{preferModal?:boolean;fromHighlight?:boolean;onSaved?:(result:NoteAnnotateResult)=>void}){
  if(!options?.preferModal){
   const sidebarLeaf=this.app.workspace.getLeavesOfType(RECORD_SIDEBAR_VIEW).find(leaf=>{
    if(!(leaf.view instanceof RecordSidebarView))return false;
    const root=leaf.getRoot();
    if(root===this.app.workspace.rightSplit&&this.app.workspace.rightSplit.collapsed)return false;
    if(root===this.app.workspace.leftSplit&&this.app.workspace.leftSplit.collapsed)return false;
    return true;
   });
   if(sidebarLeaf&&sidebarLeaf.view instanceof RecordSidebarView){
    await this.app.workspace.revealLeaf(sidebarLeaf);
    await sidebarLeaf.view.stageQuote(pending);
    return;
   }
  }
  new NoteAnnotateModal(this,pending,result=>{
   this.refresh();
   new Notice(this.t('noteAnnotateSaved'));
   options?.onSaved?.(result);
  },{fromHighlight:options?.fromHighlight}).open();
 }
 registerAction(id:string,label:string,action:()=>unknown){this.actions.set(id,{label,action});}
 registerCommand(id:string,name:string,callback:()=>unknown){this.addCommand({id,name,callback:()=>void callback()});}
 registerDaily(action:(date?:string)=>Promise<void>){this.dailyAction=action;}
 button(parent:HTMLElement,label:string,action:()=>unknown){const el=parent.createEl('button');el.type='button';el.textContent=label;el.addEventListener('click',()=>{try{void Promise.resolve(action()).catch(()=>new Notice(this.t('errActionFailed')));}catch{new Notice(this.t('errActionFailed'));}});return el;}
 text(parent:HTMLElement,text:string,className?:string){const el=parent.createEl('p');el.textContent=text;if(className)el.className=className;return el;}
 async openOrCreateLink(target:Target,sourcePath:string){
  if(target.kind!=='note'&&target.kind!=='heading'){await this.openTarget(target);return;}
  await this.data.ensureLinkCandidates().catch(()=>undefined);
  const rawLink=target.path.replace(/\.md$/i,'')+(target.heading?'#'+target.heading:'');
  const resolved=this.data.resolveLink(rawLink,sourcePath);
  if(resolved&&(resolved.kind==='note'||resolved.kind==='heading')){
   const existing=this.app.vault.getAbstractFileByPath(resolved.path);
   if(existing instanceof TFile){await this.openTarget(resolved);return;}
  }
  const rawPath=normalizePath(target.path);
  if(!rawPath||!/\.md$/i.test(rawPath)||!this.data.allowed(rawPath)){new Notice(this.t('errSourceUnavailable'));return;}
  if(!rawPath.includes('/')&&this.data.hasAmbiguousBasename(rawPath)){new Notice(this.t('errLinkAmbiguous'));return;}
  let fullPath=rawPath;
  if(!rawPath.includes('/')){
   const parent=this.app.fileManager.getNewFileParent(sourcePath,rawPath);
   const rawParent=parent&&!parent.isRoot()?parent.path:'';
   const parentPath=rawParent&&rawParent!=='/'?normalizePath(rawParent):'';
   if(rawParent&&rawParent!=='/'&&!parentPath){new Notice(this.t('errSourceUnavailable'));return;}
   const joined=normalizePath(parentPath?parentPath+'/'+rawPath:rawPath);
   if(!joined){new Notice(this.t('errSourceUnavailable'));return;}
   fullPath=joined;
  }
  if(!this.data.allowed(fullPath)){new Notice(this.t('errSourceUnavailable'));return;}
  const pending=this.creatingLinks.get(fullPath);
  if(pending){await pending;return;}
  const job=(async()=>{
   let file=this.app.vault.getAbstractFileByPath(fullPath);
   if(file instanceof TFolder){new Notice(this.t('errSourceUnavailable'));return;}
   if(!(file instanceof TFile)){
    const slash=fullPath.lastIndexOf('/');
    if(slash>0){
     const segments=fullPath.slice(0,slash).split('/');
     for(let i=1;i<=segments.length;i++){
      const dir=segments.slice(0,i).join('/');
      if(!this.data.allowed(dir)){new Notice(this.t('errSourceUnavailable'));return;}
      const entry=await this.data.stat(dir);
      if(entry&&!entry.folder){new Notice(this.t('errSourceUnavailable'));return;}
      if(!entry)await this.data.mkdir(dir);
     }
    }
    await this.data.create(fullPath,'');
    file=this.app.vault.getAbstractFileByPath(fullPath);
    if(file instanceof TFile)this.refresh();
   }
   if(!(file instanceof TFile)){new Notice(this.t('errSourceMissing'));return;}
   const leaf=this.app.workspace.getLeaf(false);
   await leaf.openFile(file,{active:true});
  })();
  this.creatingLinks.set(fullPath,job);
  try{await job;}
  finally{if(this.creatingLinks.get(fullPath)===job)this.creatingLinks.delete(fullPath);}
 }
 async openTarget(target:Target){
  if(target.kind==='daily'){await this.openDaily();return;}
  if(target.kind==='url'){if(/^https?:\/\//i.test(target.path))window.open(target.path,'_blank','noopener');else new Notice(this.t('errHttpOnly'));return;}
  if(target.kind==='command'){const commands=(this.app as App&{commands:{commands:Record<string,unknown>;executeCommandById(id:string):boolean}}).commands;if(commands.commands[target.path])commands.executeCommandById(target.path);else new Notice(this.t('errCommandUnavailable'));return;}
  if(!this.data.allowed(target.path)){new Notice(this.t('errSourceUnavailable'));return;}
  if(target.kind==='folder'){const folder=this.app.vault.getAbstractFileByPath(normalizePath(target.path)!);const explorer=this.app.workspace.getLeavesOfType('file-explorer')[0];const view=explorer?.view as unknown as {revealInFolder?:(folder:TFolder)=>void};if(folder instanceof TFolder&&view?.revealInFolder){view.revealInFolder(folder);await this.app.workspace.revealLeaf(explorer);}else new Notice(this.t('errFolderUnavailable'));return;}
  let path=normalizePath(target.path)!;let file=this.app.vault.getAbstractFileByPath(path);
  if(!(file instanceof TFile)){try{const recovered=await this.data.reopenPath(path);if(recovered&&recovered!==path){path=recovered;file=this.app.vault.getAbstractFileByPath(path);}}catch{void 0;}}
  if(!(file instanceof TFile)){new Notice(this.t('errSourceMissing'));return;}
  const leaf=this.app.workspace.getLeaf(false);if(target.line!==undefined)await leaf.openFile(file,{eState:{line:target.line}});else await this.app.workspace.openLinkText(path+(target.heading?'#'+target.heading:''),'',false);
 }
}
class HomeSettingsTab extends PluginSettingTab {
 constructor(app:App,readonly plugin:HomePlugin){super(app,plugin);}
 private paint(){renderHomeSettings(this.containerEl,this.plugin,()=>this.paint());}
 getSettingDefinitions():SettingDefinitionItem[]{return [];}
 display(){this.paint();}
 hide(){disposeHomeSettings(this.containerEl);}
}

import { Menu, Notice } from 'obsidian';
import { render, type ComponentChildren } from 'preact';
import { openCustomShare, openShare } from './modals/share-note';
import { buildRecordCollectionShareCard, buildRecordThreadShareCard } from '../share/cards';
import { CaptureDraft, RecordTimeError, calendarDate, calendarShiftParts, composeRecord, localCalendar } from '../capture-service';
import type HomePlugin from '../main';
import { RecordMarkdown } from './record-renderer';
import { collectRecordThread, recordId, recordKey, recordTimeline, type AnnotationMeta, type RecordFacetCounts } from '../record-timeline';
import { ANNOTATION_KINDS, extractReadingSelectionContext, extractSelectionContext, parseNoteAnnotation, stripHighlightMarks, type AnnotationKind, type NoteAnnotation } from '../note-annotations';
import { annotationSources, recordExcerpt, scanRecords, type RecordEntry, type RecordSnapshot } from '../record-service';
import { demoteRecordBlockHeadings, firstHighlightSpan, parseRecordQuery } from '../record-search';
import type { RecordLinkedTasks, RelatedRecords } from '../related-records';
import { countRecordDates, recordInRange } from '../record-calendar';
import { normalizeTag, type RecordLinkFilter } from '../markdown-tokens';
import { recordMentionPaths, recordTopics } from '../record-topics';
import { MAX_SAVED_RECORD_FILTERS, RECORD_PAGE, normalizeRecordView, type RecordAnnotationKindFilter, type RecordDistillFilter, type RecordKindFilter, type RecordRange, type SavedRecordFilter, type Target } from '../settings';
import { SourceError } from '../source';
import type { WorkbenchRecord } from '../workbench/parse';
import { annotationKindLabel } from './annotation-kind';
import { copyText, errorText, isNodeTarget, modKey, node, ringStep, showMenuAt } from './dom';
import { bindMobileBack, popoverBottomLimit } from './popover-host';
import { deleteAnnotation } from './annotation-actions';
import { DeleteModal } from './modals/confirm';
import { RecordAnnotateModal, NoteAnnotateModal } from './modals/annotate';
import { RecordBackfillDateModal } from './modals/record-backfill-date';
import { RecordBatchTagModal } from './modals/record-batch-tag';
import { RecordEditModal } from './modals/record-edit';
import { RecordComposeModal } from './modals/record-compose';
import { RecordDistillModal } from './modals/record-distill';
import { RecordReviewModal, type RecordReviewMode } from './modals/record-review';
import { RecordThreadModal } from './modals/record-thread';
import { AgentRecordReviewModal } from './modals/agent-drafts';
import { recordDraftState } from '../record-draft';
import type { TaskDraft } from './modals/task-add';
import type { UndoDeletion, UndoEntry, ViewSession } from './session';
import { DeferredSave } from './deferred-save';
import { RecordInput, type RecordSelection } from './record-input';
import { RecordEditor } from './record-editor';
import { RecordRefCard, TaskHoverCard } from './hover-card';
import { RecordTopicsPopover } from './record-topic-menu';
import { mountSoloRecordsRail, renderRecordCalendarBody, type SoloRailOptions, type SoloRailState } from './record-solo-rail';
import { saveRecordFiles } from './record-files';
import { FEEDBACK_MS, FlashText, type FlashTone } from './flash';
import { RecordBatchBar, RecordCaptureInner, RecordErrorBanner, RecordFilterChips, RecordReceipt, RecordThreadBar, RecordToolbar } from './record-controls';
import { RecordTimeline, TaskRelatedRecords } from './record-items';
import { buildMonthBuckets, flattenTimelineGroups, RECORD_VIRTUAL_THRESHOLD, type MonthBucket } from './record-window';

interface RecordsShell {
 phone():boolean;
 isSoloRecords():boolean;
 recordsRailCollapsed():boolean;
 toggleRecordsRail():void;
 renderDaily(host:HTMLElement,now:Date,today:string,records:RecordSnapshot|undefined):void;
 contentEl:HTMLElement;
 render():Promise<void>;
 scheduleSearchRender():void;
 rowArrow(event:KeyboardEvent,controls:()=>HTMLElement[]):void;
 openTagSearch(tag:string):void;
 addTask(draft?:TaskDraft):void;
 promoteToTask(input:{title:string;note:string;source:string;focused?:boolean;list?:string;due?:string}):Promise<boolean>;
 rescheduleTaskById?(id:string,due:string):Promise<void>;
 linkedTasks?(row:RecordEntry):RecordLinkedTasks|undefined;
 openLinkedTask?(task:WorkbenchRecord):void;
 toggleLinkedTask?(task:WorkbenchRecord):Promise<void>;
 linkedTaskParent?(task:WorkbenchRecord):string|undefined;
 notify(text:string,tone?:FlashTone):void;
}

const CAPTURE_FLASH=FEEDBACK_MS;
const RECORD_CLAMP_LINES=12;
const RECORD_CLAMP_SHOWN=6;
const RECORD_HIGHLIGHT_MS=1600;
const AMBIGUOUS_CITATION='日记内有同名时间标题，已使用日记链接。';

export function recordErrorText(error:unknown){
 if(error instanceof SourceError&&(error.code==='missing'||error.code==='forbidden'))return {text:'记录来源尚未就绪。请启用核心日记，并允许访问配置的日记目录。',source:true};
 return {text:'记录读取失败，请重试。',source:false};
}
function shiftedNeighborKeyBeforeDelete(shown:RecordEntry[],row:RecordEntry){
 const index=shown.findIndex(entry=>recordKey(entry)===recordKey(row));
 const next=index<0?undefined:shown[index+1]??shown[index-1];if(!next)return undefined;
 const blank=next.path===row.path&&next.line>row.lastLine+1?1:0;
 const shift=next.path===row.path&&next.line>row.lastLine?row.lastLine-row.line+1+blank:0;
 return recordKey({path:next.path,line:next.line-shift});
}
function captureTargetLabel(target:Target|undefined){if(!target)return '';const name=target.path.split('/').pop()!.replace(/\.md$/i,'');return '写入 '+name+' 日记的「'+(target.heading||'记录')+'」章节';}
export class RecordsPane {
 captureText='';captureMessage='';captureError='';captureTimer?:number;draft?:CaptureDraft;captureDate?:string;
 recordText='';recordRange:RecordRange='all';recordDate?:string;recordTags:string[]=[];recordNote?:string;recordStarred=false;recordLink?:RecordLinkFilter;recordKind?:RecordKindFilter;recordAnnKind?:RecordAnnotationKindFilter;recordDistill?:RecordDistillFilter;recordSortOrder:'desc'|'asc'='desc';recordLimit=RECORD_PAGE;recordMessage='';recordCache?:RecordSnapshot;recordError?:{text:string;source:boolean};
 private review?:RecordReviewModal;
 private agentDraft?:AgentRecordReviewModal;
 calendarOpen=false;calendarMonth?:string;
 get isCalendarOpen(){return this.calendarOpen;}
 private calendarFocusPending=false;
 private calendarDismiss?:()=>void;
 private calendarMode:'days'|'months'='days';
 private calendarYear?:number;
 private saveLayoutTimer?:number;
 private readonly feedbackFlash=new FlashText();
 get recordFeedback(){return this.feedbackFlash.text;}
 set recordFeedback(value:string){if(value)this.feedbackFlash.set(value);else this.feedbackFlash.clear();}
 private sayFeedback(text:string,tone:FlashTone='ok'){this.feedbackFlash.set(text,tone);this.shell.notify(text,tone);this.session.announce(text);}
 readonly expandedRecords=new Set<string>();
 readonly expandedAnnotations=new Set<string>();
 readonly expandedRecordTasks=new Set<string>();
 readonly expandedDoneRecordTasks=new Set<string>();
 recordOrder:string[]=[];
 private readonly markdown:RecordMarkdown;
 private readonly preferences=new DeferredSave(()=>this.plugin.savePrefs());
 private captureHost?:HTMLElement;
 private captureInput?:RecordInput;
 private captureExpanded=false;
 private captureExpanding=false;
 private captureSubmitting=false;
 private composeModal?:RecordComposeModal;
 private captureAttachments:string[]=[];
 private createdRecord?:{target:Target;text:string};
 private readonly receiptFlash=new FlashText(0);
 recordShown:RecordEntry[]=[];
 private inlineEditor?:RecordEditor;
 private inlineSource?:RecordEntry;
 private mountedHost?:HTMLElement;
 private paintRecordsColumn?:()=>void;
 private readonly refCard:RecordRefCard;
 private readonly taskHoverCard:TaskHoverCard;
 private recordTasksAbort?:AbortController;
 private readonly topicsPopover:RecordTopicsPopover;
 private readonly railState:SoloRailState={calendarMode:'days',allTags:false,allNotes:false,savingFilter:false,confirmDelete:''};
 private navEpoch=0;
 private lastFacets:RecordFacetCounts={annotation:0,annKinds:{quote:0,question:0,disagree:0,action:0,none:0},reply:0,quote:0,attachment:0,task:0,taskOpen:0,distilled:0,undistilled:0};
 private lastMeta?:AnnotationMeta;
 private lastToday='';
 private activeJumpMonth?:string;
 private pendingJumpMonth?:string;
 private scrollToVirtualIndex?:number;
 private scrollToken=0;

 constructor(readonly plugin:HomePlugin,readonly session:ViewSession,readonly shell:RecordsShell){
  this.markdown=new RecordMarkdown(
   plugin,
   (tag,shift)=>{if(shift){this.openTagSearch(tag);return;}this.filterByTag(tag);},
   (row,title)=>{void this.promoteInlineTodo(row,title);}
  );
  this.refCard=new RecordRefCard(this.plugin,this.shell.contentEl);
  this.taskHoverCard=new TaskHoverCard(this.plugin,this.shell.contentEl);
  this.topicsPopover=new RecordTopicsPopover(this.plugin,this.shell.contentEl);
  this.receiptFlash.attach(text=>{if(!text){this.createdRecord=undefined;this.paintRecordsColumn?.();}});
 }
 private clearSaveLayout(){window.clearTimeout(this.saveLayoutTimer);this.saveLayoutTimer=undefined;}
 private scheduleSaveLayout(){
  this.clearSaveLayout();
  this.saveLayoutTimer=window.setTimeout(()=>{this.saveLayoutTimer=undefined;this.plugin.app.workspace.requestSaveLayout();},250);
 }
 private flushSaveLayout(){
  if(this.saveLayoutTimer===undefined)return;
  this.clearSaveLayout();
  this.plugin.app.workspace.requestSaveLayout();
 }
 private clearInlineEditor(){
  this.inlineEditor?.destroy();
  this.inlineEditor=undefined;
  this.inlineSource=undefined;
 }
 private unmountTree(){
  this.paintRecordsColumn=undefined;
  if(this.mountedHost){render(null,this.mountedHost);this.mountedHost=undefined;}
 }
 dispose(){
  this.navEpoch++;this.topicsPopover.dispose();this.review?.close();this.agentDraft?.close();
  this.calendarDismiss?.();this.calendarDismiss=undefined;
  this.captureAttachments=this.captureInput?.attachmentPaths??this.captureAttachments;
  this.composeModal?.close();this.composeModal=undefined;
  this.clearInlineEditor();this.unmountTree();
  if(this.captureHost){render(null,this.captureHost);this.captureHost.remove();this.captureHost=undefined;}
  this.refCard.dispose();this.taskHoverCard.dispose();
  this.recordTasksAbort?.abort();this.recordTasksAbort=undefined;
  this.receiptFlash.clear();this.receiptFlash.dispose();
  this.clearCaptureTimer();this.flushSaveLayout();
  this.captureInput?.destroy();this.captureInput=undefined;
  this.markdown.clear();this.markdown.detach();
  this.feedbackFlash.dispose();
  return this.preferences.flush();
 }
 unmount(){
  this.topicsPopover.close(false);this.closeCalendar();this.refCard.close();this.taskHoverCard.close();
  this.recordTasksAbort?.abort();this.recordTasksAbort=undefined;
  this.unmountTree();this.flushSaveLayout();
  this.markdown.detach();
 }
 readyToRender(){return Promise.all([this.captureInput?.readyToRender(),this.inlineEditor?.input.readyToRender()]);}
 closeRefCard(){this.refCard.close();this.taskHoverCard.close();}
 previewProgress(row:RecordEntry,text:string){return this.refCard.events(row,row.date+' '+row.time,text);}
 beforeRender(){
  this.refCard.close();this.taskHoverCard.close();
  this.recordTasksAbort?.abort();this.recordTasksAbort=undefined;
  this.captureInput?.beforeRender();this.inlineEditor?.input.beforeRender();
  this.unmountTree();this.markdown.detach();
 }
 restoreInputFocus(){
  if(this.captureInput){
   if(this.shell.contentEl.contains(this.captureInput.inputEl)||this.composeModal?.contentEl.contains(this.captureInput.inputEl))this.captureInput.restoreFocus();
   else this.captureInput.inputEl.blur();
  }
  if(this.inlineEditor&&this.shell.contentEl.contains(this.inlineEditor.el))this.inlineEditor.input.restoreFocus();
 }
 captureState(){return {text:this.captureText,attachments:this.captureInput?.attachmentPaths??this.captureAttachments};}
 async restoreCaptureState(value:unknown){
  const state=recordDraftState(value);await this.captureInput?.readyToRender();
  this.captureText=state.text;this.captureAttachments=state.attachments;this.captureExpanded=!!state.text;
  if(this.captureInput){this.captureInput.value=state.text;this.captureInput.restoreAttachments(state.attachments);}
 }
 async appendCapture(text:string,mode:'append'|'replace'='append'){
  await this.captureInput?.readyToRender();
  if(this.captureDraft().busy)throw Error('记录正在保存，请稍后再试。');
  await this.shell.render();
  await this.captureInput?.readyToRender();
  if(!this.captureInput||this.captureDraft().busy)throw Error('记录框暂不可用，请稍后再试。');
  const draft=this.captureInput.value;
  if(mode==='replace')this.captureInput.replace(text);
  else this.captureInput.append((draft&&!draft.endsWith('\n')?'\n':'')+text);
 }
 async stageAgentDraft(text:string){
  if(this.agentDraft)throw Error('请先处理当前的 Agent 记录草稿。');
  await this.captureInput?.readyToRender();
  if(this.captureDraft().busy)throw Error('记录正在保存，请稍后再试。');
  if(!this.captureText.trim()){await this.appendCapture(text);return;}
  this.agentDraft=new AgentRecordReviewModal(this.plugin,text,(draft,mode)=>this.appendCapture(draft,mode),()=>{this.agentDraft=undefined;});
  this.agentDraft.open();
 }
 async promote(row:RecordEntry,full=false,focused?:boolean){
  try{
   const citation=await this.plugin.records.citation(row);
   const draft:TaskDraft={
    title:recordExcerpt(this.plugin.data.sanitize(row.text,row.path).text),
    note:'来源：'+citation.link,source:row.date+' '+row.time.slice(0,5),
    ...(focused===undefined?{}:{focused})
   };
   if(full){
    if(!citation.exact)draft.hint=AMBIGUOUS_CITATION;
    await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
    const mentions=recordMentionPaths(row,this.plugin.data);
    if(mentions.length){
     const goals=await this.plugin.goals.list(false).catch(()=>[]);
     const matched=goals.filter(goal=>goal.status==='active'&&mentions.includes(goal.path));
     if(matched.length===1){
      draft.goalPath=matched[0].path;
      if(citation.exact)draft.hint=this.plugin.t('goalPromoteDetected').replace('{title}',matched[0].title);
     }
    }
    this.shell.addTask(draft);
   }else{
    const created=await this.shell.promoteToTask(draft);
    if(created&&!citation.exact)new Notice(AMBIGUOUS_CITATION);
    return created;
   }
  }catch(error){this.sayFeedback(errorText(error),'error');}
  return false;
 }
 private captureRoot(){return this.composeModal?.contentEl??this.shell.contentEl;}
 private async openCaptureInStudio(selection?:RecordSelection|null){
  await this.captureInput?.readyToRender();
  const text=this.captureText;
  const attachments=this.captureInput?.attachmentPaths??[...this.captureAttachments];
  await this.plugin.openRecordStudio({text,attachments,mode:'continuous'},{selection});
  if(text||attachments.length){
   this.clearCaptureTimer();
   this.captureText='';this.captureAttachments=[];this.captureError='';this.captureMessage='';this.captureExpanded=false;
   if(this.captureInput){this.captureInput.value='';this.captureInput.restoreAttachments([]);}
   this.paintCapture();
   this.clearSaveLayout();
   this.plugin.app.workspace.requestSaveLayout();
  }
 }
 private async expandCapture(){
  if(this.composeModal){this.composeModal.close();return;}
  if(this.captureExpanding||!this.captureInput||!this.captureHost)return;
  this.captureExpanding=true;
  try{
   await this.captureInput.readyToRender();
   const capture=this.captureHost;
   const selection=this.captureInput.selection;this.captureInput.beforeRender();
   this.composeModal=new RecordComposeModal(this.plugin,capture,this.captureInput,()=>{
    this.composeModal=undefined;this.paintCapture();
    this.clearSaveLayout();this.plugin.app.workspace.requestSaveLayout();
   },selection,popSelection=>void this.openCaptureInStudio(popSelection));
   this.paintCapture();
   this.composeModal.open();
   if(!this.plugin.recordPrivacy)this.captureInput.restoreFocus();
  }finally{this.captureExpanding=false;}
 }
 captureDraft(){return this.draft??(this.draft=new CaptureDraft(this.plugin.capture));}
 clearCaptureTimer(){window.clearTimeout(this.captureTimer);this.captureTimer=undefined;}
 syncCaptureTimer(){
  if(!this.captureMessage||this.captureError){this.clearCaptureTimer();return;}
  if(this.captureTimer===undefined)this.captureTimer=window.setTimeout(()=>{
   this.captureTimer=undefined;this.captureMessage='';
   if(!this.captureError)this.paintCapture();
  },CAPTURE_FLASH);
 }
 async capture(){
  const draft=this.captureDraft();if(draft.busy||this.captureSubmitting||this.captureInput?.isComposing)return;
  if(!this.captureText.trim()){this.captureError='先输入要记录的内容';this.captureMessage='';await this.shell.render();return;}
  const demoted=demoteRecordBlockHeadings(this.captureText);
  const content=demoted.text;
  if(demoted.demoted>0)new Notice(this.plugin.t('recordHeadingDemoted'));
  const backfillDate=this.captureDate;
  const target=backfillDate?await this.plugin.capture.previewAt('daily',backfillDate).catch(()=>undefined):draft.target;
  this.captureSubmitting=true;this.paintCapture(draft);this.captureInput?.setDisabled(true);
  let ok=false;
  let undoWrite:(()=>Promise<void>)|undefined;
  let writtenTarget=target;
  let errText='';
  try{
   if(backfillDate){
    const created=await this.plugin.records.create(content,backfillDate);
    ok=true;
    undoWrite=created.undo;
    writtenTarget=created.target;
   }else{
    draft.input=content;
    ok=await draft.submit();
    draft.input='';
    undoWrite=draft.undo;
   }
  }catch(error){
   ok=false;
   errText=errorText(error)+'，输入已保留。';
  }finally{this.captureSubmitting=false;}
  if(ok){
   this.receiptFlash.clear();
   const heading=this.plugin.records.sectionHeading();
   if(writtenTarget){
    this.plugin.records.markDirty(writtenTarget.path);
    const [saved]=scanRecords('## '+heading+'\n'+composeRecord(content,'00:00')+'\n',writtenTarget.path,'',heading);
    if(saved){this.createdRecord={target:writtenTarget,text:saved.text};this.receiptFlash.set('created');}
   }
   if(this.shell.phone())this.captureExpanded=false;
   this.clearCaptureTimer();this.captureText='';this.captureAttachments=[];this.captureDate=undefined;
   if(this.captureInput)this.captureInput.value='';
   this.clearSaveLayout();this.plugin.app.workspace.requestSaveLayout();
   this.captureError='';this.captureMessage=backfillDate?'已补记 '+backfillDate.slice(5):'已记录';
   const writtenPath=writtenTarget?.path;
   this.rememberRecordUndo(undoWrite?async()=>{await undoWrite();if(writtenPath)this.plugin.records.markDirty(writtenPath);}:undefined,backfillDate?'已补记到 '+backfillDate+' 日记':'已写入今日日记');
  }else{
   this.clearCaptureTimer();this.captureMessage='';
   this.captureError=errText||(draft.error instanceof RecordTimeError?draft.error.message+'，输入已保留。':draft.error?.code==='conflict'?'正本或目标已变化，输入已保留。':'写入或配置不可用，输入已保留。');
  }
  this.session.announce(this.captureError||this.captureMessage);
  await this.shell.render();
  if(!ok||!this.shell.phone()||this.composeModal)this.captureRoot().querySelector<HTMLElement>('[data-wb-focus="capture-input"]')?.focus();
 }
 grow(input:HTMLElement){
  const max=240;input.classList.add('wb-auto-grow','wb-auto-measure');
  const height=Math.min(Math.max(62,(input.scrollHeight||0)+2),max);
  input.classList.remove('wb-auto-measure');
  input.classList.toggle('is-overflow',(input.scrollHeight||0)+2>max);
  input.setCssProps({'--wb-auto-h':height+'px'});
 }
 filterByTag(tag:string){
  const normalized=normalizeTag(tag);
  if(!normalized)return;
  this.recordTags=this.recordTags.includes(normalized)?this.recordTags.filter(value=>value!==normalized):[...this.recordTags,normalized];
  this.refreshTopics();
 }
 private refreshTopics(){this.recordLimit=RECORD_PAGE;this.rememberRecordView();void this.shell.render();}
 openReview(mode:RecordReviewMode='random',showRecords?:()=>void){
  if(this.review){this.review.showMode(mode);return;}
  this.topicsPopover.close(false);
  const modalUndos:UndoEntry[]=[];
  const trackSessionUndo=(undo:()=>Promise<void>,message:string)=>{
   this.rememberRecordUndo(undo,message);
   const top=this.session.peekUndo();
   if(top)modalUndos.push(top);
  };
  this.review=new RecordReviewModal(this.plugin,{
   annotate:(row,onSaved)=>this.annotateFrom(row,()=>{
    const top=this.session.peekUndo();
    if(top&&modalUndos.at(-1)!==top)modalUndos.push(top);
    onSaved();
   }),
   annotateHighlight:(item,onSaved)=>void this.annotateHighlightFrom(item,()=>{
    const top=this.session.peekUndo();
    if(top&&modalUndos.at(-1)!==top)modalUndos.push(top);
    onSaved();
   }),
   promote:async row=>{
    const prev=this.session.peekUndo();
    const ok=await this.promote(row);
    const next=this.session.peekUndo();
    if(ok&&next&&next!==prev)modalUndos.push(next);
    return ok;
   },
   distill:(rows,onSaved)=>this.distillRecords(rows,onSaved),
   promoteVaultNote:async note=>{
    const link=await this.plugin.data.shortestLinkPath(note.path).catch(()=>note.name);
    const prev=this.session.peekUndo();
    const ok=await this.shell.promoteToTask({title:'阅读并整理 [['+link+']]',note:'待消化笔记：[['+link+']]',source:note.name,focused:false});
    const next=this.session.peekUndo();
    if(ok&&next&&next!==prev)modalUndos.push(next);
    return ok;
   },
   stageVaultNote:async note=>{
    showRecords?.();
    const link=await this.plugin.data.shortestLinkPath(note.path).catch(()=>note.name);
    await this.appendCapture('[['+link+']]：');
   },
   rememberUndo:(undo,message)=>trackSessionUndo(undo,message),
   undo:async()=>{
    const entry=modalUndos.at(-1);
    if(!entry)throw Error('没有可撤销的操作。');
    try{await entry.run();modalUndos.pop();this.session.removeUndo(entry);this.session.flash('已撤销');this.session.announce('已撤销');}
    finally{await this.shell.render();}
   },
   reveal:row=>{showRecords?.();void this.revealRecord(row);},
   closed:()=>{
    modalUndos.length=0;
    this.review=undefined;
    this.shell.contentEl.querySelector<HTMLElement>('[data-wb-focus="records-review"]')?.focus({preventScroll:true});
   }
  },mode);
  this.review.open();
 }
 distillRecords(rows:readonly RecordEntry[],onSaved?:(path:string)=>void,threadMode=false){
  if(!rows.length)return;
  new RecordDistillModal(this.plugin,rows,{
   onDistilled:res=>{
    this.session.recordSelecting=undefined;
    this.rememberRecordUndo(res.undo,this.plugin.recordPrivacy?'已沉淀到笔记':'已沉淀到 '+res.path.replace(/\.md$/i,''));
    onSaved?.(res.path);
    void this.shell.render();
   }
  },threadMode).open();
 }
 private openRecordThread(root:RecordEntry){
  if(!this.lastMeta)return;
  const thread=collectRecordThread(root,this.lastMeta);
  new RecordThreadModal(this.plugin,thread,{
   onAddReply:target=>this.annotateFrom(target),
   onDistillThread:rows=>this.distillRecords(rows,undefined,true),
   onShareThread:(head,replies)=>this.shareThreadCards(head,replies),
   onReveal:row=>{void this.revealRecord(row);},
  }).open();
 }
 private distillThread(root:RecordEntry){
  if(!this.lastMeta)return;
  const thread=collectRecordThread(root,this.lastMeta);
  this.distillRecords(thread,undefined,true);
 }
 private shareThread(root:RecordEntry){
  if(!this.lastMeta)return;
  const thread=collectRecordThread(root,this.lastMeta);
  this.shareThreadCards(thread[0],thread.slice(1));
 }
 private shareThreadCards(root:RecordEntry,replies:readonly RecordEntry[]){
  openCustomShare(this.plugin,buildRecordThreadShareCard(root,replies,{
   path:root.path,
   title:recordExcerpt(this.plugin.data.sanitize(root.text,root.path).text)||this.plugin.t('recordThreadTitle'),
   sanitize:row=>this.plugin.data.sanitize(row.text,row.path).text,
   locale:this.plugin.resolvedLocale(),
  }));
 }
 private async promoteInlineTodo(row:RecordEntry,title:string){
  try{
   const citation=await this.plugin.records.citation(row);
   const created=await this.shell.promoteToTask({
    title,
    note:'来源：'+citation.link,
    source:row.date+' '+row.time.slice(0,5),
   });
   if(created&&!citation.exact)new Notice(AMBIGUOUS_CITATION);
  }catch(error){this.sayFeedback(errorText(error),'error');}
 }
 private openAnnKindMenu(anchor:HTMLElement,row:RecordEntry,noteAnn:NoteAnnotation){
  const menu=new Menu();
  for(const k of ANNOTATION_KINDS){
   menu.addItem(item=>item.setTitle(annotationKindLabel(this.plugin,k)).setChecked(noteAnn.kind===k).onClick(()=>void this.updateRecordAnnKind(row,noteAnn.kind===k?undefined:k)));
  }
  if(noteAnn.kind){
   menu.addSeparator();
   menu.addItem(item=>item.setTitle(this.plugin.t('recordAnnKindClear')).setIcon('x').onClick(()=>void this.updateRecordAnnKind(row,undefined)));
  }
  showMenuAt(anchor,menu);
 }
 private async updateRecordAnnKind(row:RecordEntry,kind:AnnotationKind|undefined){
  try{
   const result=await this.plugin.records.setAnnotationKind(row,kind);
   const msg=kind?'已标记批注意图：'+annotationKindLabel(this.plugin,kind):'已清除批注意图';
   this.rememberRecordUndo(result.undo,msg);
   this.plugin.refresh(row.path);
   await this.shell.render();
  }catch(error){this.sayFeedback(errorText(error),'error');}
 }
 private async batchStarRecords(rows:readonly RecordEntry[],starred:boolean){
  try{
   const result=await this.plugin.records.batchSetStarred(rows,starred);
   if(!result.count){this.sayFeedback(starred?'所选记录均已标星':'所选记录均未标星');return;}
   this.session.recordSelecting=undefined;
   this.rememberRecordUndo(result.undo,starred?`已为 ${result.count} 条记录添加星标`:`已取消 ${result.count} 条记录星标`);
   await this.shell.render();
  }catch(error){this.sayFeedback(errorText(error),'error');}
 }
 private openBatchTagModal(rows:readonly RecordEntry[],allRecords:readonly RecordEntry[]){
  const existingTags=recordTopics(allRecords,this.plugin.data).tags.map(([tag])=>tag);
  new RecordBatchTagModal(this.plugin,rows.length,existingTags,async tag=>{
   const result=await this.plugin.records.batchAddTag(rows,tag);
   this.session.recordSelecting=undefined;
   if(!result.count){this.sayFeedback('所选记录均已包含 '+result.tag);await this.shell.render();return;}
   this.rememberRecordUndo(result.undo,`已为 ${result.count} 条记录添加 ${result.tag}`);
   await this.shell.render();
  }).open();
 }
 private confirmMergeRecords(rows:readonly RecordEntry[]){
  if(rows.length<2)return;
  const sorted=[...rows].sort((a,b)=>a.date!==b.date?(a.date<b.date?-1:1):a.time!==b.time?(a.time<b.time?-1:1):a.line-b.line);
  const first=sorted[0];
  new DeleteModal(this.plugin,{
   title:`合并 ${rows.length} 条记录`,
   target:`将 ${rows.length} 条碎片按时间顺序合并到 ${first.date} ${first.time.slice(0,5)}`,
   hint:['被合并记录的正文将按时间顺序拼接到最早的一条，星标与已沉淀标记会一并保留。','被合并的其余记录会从原日记移除，操作完成后支持立即撤销。'],
   confirm:'确认合并',
   danger:false,
   remove:async()=>{
    const res=await this.plugin.records.mergeRecords(rows);
    return {undo:res.undo};
   },
   deleted:undo=>{
    this.session.recordSelecting=undefined;
    this.rememberRecordUndo(undo.undo,`已合并 ${rows.length} 条记录`);
    void this.shell.render();
   }
  }).open();
 }
 private openBackfillMenu(anchor:HTMLElement){
  const now=this.plugin.capture.environment.now();
  const today=calendarDate(localCalendar(now));
  const yesterday=calendarDate(calendarShiftParts(now,-1));
  const twoDays=calendarDate(calendarShiftParts(now,-2));
  const viewingPast=this.recordRange==='day'&&this.recordDate&&this.recordDate<today?this.recordDate:undefined;
  const menu=new Menu();
  if(viewingPast&&viewingPast!==yesterday&&viewingPast!==twoDays){
   menu.addItem(item=>item.setTitle('当前浏览日（'+viewingPast.slice(5)+'）').setChecked(this.captureDate===viewingPast).onClick(()=>{this.captureDate=viewingPast;this.paintCapture();}));
  }
  menu.addItem(item=>item.setTitle(this.plugin.t('recordBackfillYesterday')+'（'+yesterday.slice(5)+'）').setChecked(this.captureDate===yesterday).onClick(()=>{this.captureDate=yesterday;this.paintCapture();}));
  menu.addItem(item=>item.setTitle(this.plugin.t('recordBackfillTwoDays')+'（'+twoDays.slice(5)+'）').setChecked(this.captureDate===twoDays).onClick(()=>{this.captureDate=twoDays;this.paintCapture();}));
  menu.addItem(item=>item.setTitle(this.plugin.t('recordBackfillCustom')+'…').setIcon('calendar').onClick(()=>{
   new RecordBackfillDateModal(this.plugin,today,this.captureDate??viewingPast??yesterday,picked=>{
    this.captureDate=picked===today?undefined:picked;
    this.paintCapture();
   }).open();
  }));
  if(this.captureDate){
   menu.addSeparator();
   menu.addItem(item=>item.setTitle(this.plugin.t('recordBackfillToday')).setIcon('rotate-ccw').onClick(()=>{this.captureDate=undefined;this.paintCapture();}));
  }
  showMenuAt(anchor,menu);
 }
 async toggleRecordStar(row:RecordEntry){
  try{
   const result=await this.plugin.records.setStarred(row,!row.starred);
   this.rememberRecordUndo(result.undo,row.starred?'已取消星标':'已添加星标');
   await this.shell.render();
  }catch(error){this.sayFeedback(errorText(error),'error');}
 }
 private openTopics(anchor:HTMLElement,records:readonly RecordEntry[]){
  this.closeCalendar();
  return this.topicsPopover.toggle(anchor,records,{
   getTags:()=>this.recordTags,getNote:()=>this.recordNote,getStarred:()=>this.recordStarred,getLink:()=>this.recordLink,
   getKind:()=>this.recordKind,getAnnKind:()=>this.recordAnnKind,getDistill:()=>this.recordDistill,getFacets:()=>this.lastFacets,
   tagSelected:tag=>this.filterByTag(tag),
   noteSelected:path=>{
    if(!this.plugin.data.allowed(path))return;
    this.recordNote=this.recordNote===path?undefined:path;
    this.refreshTopics();
   },
   starredToggled:()=>{this.recordStarred=!this.recordStarred;this.refreshTopics();},
   linkSelected:kind=>{this.recordLink=kind;this.refreshTopics();},
   kindSelected:kind=>{
    this.recordKind=kind;
    if(kind!=='annotation')this.recordAnnKind=undefined;
    this.refreshTopics();
   },
   annKindSelected:annKind=>{
    this.recordKind='annotation';
    this.recordAnnKind=annKind;
    this.refreshTopics();
   },
   distillSelected:distill=>{this.recordDistill=distill;this.refreshTopics();},
   filterSelected:filter=>this.applySavedFilter(filter),
   save:name=>this.saveFilter(name),
   remove:name=>this.removeFilter(name)
  });
 }
 private readonly linkFilterLabel=(kind:RecordLinkFilter):string=>this.plugin.t(kind==='web'?'recordLinkWeb':kind==='wiki'?'recordLinkWiki':'recordLinkAny');
 private async persistFilters(next:SavedRecordFilter[]){
  const previous=this.plugin.settings.savedRecordFilters;
  this.plugin.settings.savedRecordFilters=next;
  try{await this.plugin.save();}
  catch(error){
   if(this.plugin.settings.savedRecordFilters===next)this.plugin.settings.savedRecordFilters=previous;
   throw error;
  }
 }
 private async saveFilter(name:string){
  const saved=this.plugin.settings.savedRecordFilters;
  if(saved.length>=MAX_SAVED_RECORD_FILTERS)throw Error('最多保存 8 个常用筛选器。');
  if(saved.some(filter=>filter.name.toLocaleLowerCase()===name.toLocaleLowerCase()))throw Error('已有同名筛选器，请换个名称。');
  const note=this.recordNote&&this.plugin.data.allowed(this.recordNote)?this.recordNote:undefined;
  const next={
   name,text:this.recordText,tags:[...this.recordTags],range:this.recordRange,date:this.recordDate,note,
   ...(this.recordStarred?{starred:true}:{}),
   ...(this.recordLink?{link:this.recordLink}:{}),
   ...(this.recordKind?{kind:this.recordKind}:{}),
   ...(this.recordKind==='annotation'&&this.recordAnnKind?{annKind:this.recordAnnKind}:{}),
   ...(this.recordDistill?{distill:this.recordDistill}:{}),
  };
  await this.persistFilters([...saved,next]);
  this.sayFeedback('已保存筛选器「'+name+'」');
 }
 private async removeFilter(name:string){
  try{
   await this.persistFilters(this.plugin.settings.savedRecordFilters.filter(filter=>filter.name!==name));
   this.sayFeedback('已删除筛选器「'+name+'」');
  }catch(error){this.sayFeedback(errorText(error),'error');}
 }
 private applySavedFilter(filter:SavedRecordFilter){
  if(filter.note&&!this.plugin.data.allowed(filter.note))return;
  this.recordText=filter.text;this.recordTags=[...filter.tags];this.recordNote=filter.note;
  this.recordRange=filter.range;this.recordDate=filter.date;this.recordStarred=!!filter.starred;this.recordLink=filter.link;
  this.recordKind=filter.kind;this.recordAnnKind=filter.kind==='annotation'?filter.annKind:undefined;this.recordDistill=filter.distill;
  this.session.pendingFocus='records-topics';
  this.refreshTopics();
 }
 findRecordById(id:string):RecordEntry|undefined{
  return this.recordShown.find(row=>recordId(row)===id)??this.recordCache?.items.find(row=>recordId(row)===id);
 }
 focusSearch(){
  const search=this.shell.contentEl.querySelector<HTMLInputElement>('.wb-record-search');
  if(!search||search.closest('[inert]'))return false;
  this.closeCalendar();this.topicsPopover.close(false);
  search.parentElement?.classList.add('is-open');
  search.focus();search.select();search.scrollIntoView({block:'nearest'});
  return true;
 }

 private ensureCaptureHost(doc:Document){
  if(this.captureHost&&this.captureHost.ownerDocument!==doc){
   render(null,this.captureHost);this.captureHost.remove();this.captureHost=undefined;
  }
  if(!this.captureHost)this.captureHost=doc.defaultView!.createDiv('wb-capture');
  return this.captureHost;
 }

 private readonly mountCaptureField=(field:HTMLDivElement|null)=>{
  if(!field)return;
  const phone=this.shell.phone();
  if(!this.captureInput){
   this.captureInput=new RecordInput(this.plugin.app,this.plugin.data,field,{
    label:'快速记录',
    placeholder:phone?(this.plugin.resolvedLocale()==='zh'?'记点什么…':'Write a note…'):'此刻，想记点什么？（支持 #标签、[[双链、@快捷）',
    value:this.captureText,
    onChange:text=>{this.captureText=text;this.captureError='';this.captureMessage='';this.clearCaptureTimer();this.paintCapture();this.scheduleSaveLayout();},
    onSubmit:()=>this.captureRoot().querySelector<HTMLButtonElement>('[data-wb-focus="capture-submit"]')?.click(),
    onPasteFiles:files=>this.savePastedFiles(files),
    onUndoWrite:()=>void this.runRecordUndo()
   });
   this.captureInput.restoreAttachments(this.captureAttachments);
   const input=this.captureInput.inputEl;
   input.classList.add('wb-capture-input');
   input.dataset.wbFocus='capture-input';
   input.addEventListener('focus',()=>{this.captureExpanded=true;this.paintCapture();});
   input.addEventListener('blur',()=>{if(!this.captureText.trim()){this.captureExpanded=false;this.paintCapture();}});
  }else this.captureInput.mount(field);
  this.captureInput.inputEl.classList.add('wb-capture-input');
  this.captureInput.inputEl.dataset.wbFocus='capture-input';
  this.captureInput.value=this.captureText;
  this.captureInput.setDisabled(this.captureDraft().busy);
 };

 private paintCapture(draft=this.captureDraft()){
  const capture=this.captureHost;
  if(!capture)return;
  const phone=this.shell.phone();
  capture.classList.toggle('is-focused',this.captureExpanded||(phone&&!!(this.captureText||this.captureError)));
  const today=this.lastToday||calendarDate(localCalendar(this.plugin.capture?.environment.now()??new Date()));
  const suggestedBackfillDate=!this.captureDate&&this.recordRange==='day'&&this.recordDate&&this.recordDate<today?this.recordDate:undefined;
  const targetLabel=this.captureDate?'补记到 '+this.captureDate+' 日记的「'+this.plugin.records.sectionHeading()+'」章节':captureTargetLabel(draft.target);
  const submitDisabled=!this.captureText.trim()||(!this.captureDate&&(!!draft.error||!draft.target))||draft.busy||this.captureSubmitting;
  render(<RecordCaptureInner plugin={this.plugin} phone={phone} expanded={!!this.composeModal}
   captureError={this.captureError} captureMessage={this.captureMessage} target={draft.target}
   targetLabel={targetLabel} captureDate={this.captureDate} suggestedBackfillDate={suggestedBackfillDate} submitDisabled={submitDisabled} mountField={this.mountCaptureField}
   onSnippet={snippet=>this.captureInput?.insertSnippet(snippet)}
   onFiles={files=>this.captureInput?.receiveFiles(files)}
   onOpenBackfill={anchor=>this.openBackfillMenu(anchor)}
   onClearBackfill={()=>{this.captureDate=undefined;this.paintCapture();}}
   onUseSuggestedBackfill={suggestedBackfillDate?()=>{this.captureDate=suggestedBackfillDate;this.paintCapture();}:undefined}
   onExpand={()=>void this.expandCapture()}
   onStudio={()=>void this.openCaptureInStudio(this.captureInput?.selection)}
   onSubmit={()=>void this.capture()}/>,capture);
  if(this.captureInput){
   if(this.captureInput.value!==this.captureText)this.captureInput.value=this.captureText;
   this.captureInput.setDisabled(draft.busy);
  }
 }

 async renderRecords(page:HTMLElement,records:RecordSnapshot|undefined,today:string,now:Date,draft:CaptureDraft,current:()=>boolean){
  if(!current())return;
  this.draft=draft;
  this.lastToday=today;
  this.markdown.prune();
  const allRecords=(records?.items??[]).filter(record=>this.plugin.data.allowed(record.path));
  if(this.recordNote&&!this.plugin.data.allowed(this.recordNote))this.recordNote=undefined;
  const phone=this.shell.phone();
  const solo=!phone&&this.shell.isSoloRecords();
  const railCollapsed=solo&&this.shell.recordsRailCollapsed();
  const calendarCounts=countRecordDates(allRecords);
  if(allRecords.length&&(solo||this.recordNote||records)){
   await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
   if(!current())return;
  }

  const {items,shown,groups,meta,facets}=recordTimeline(allRecords,this,today,now,this.plugin.data,path=>this.plugin.workbench.isDaily(path),row=>this.shell.linkedTasks?.(row));
  this.lastFacets=facets;
  this.lastMeta=meta;
  this.recordShown=shown;
  this.recordOrder=shown.map(recordKey);
  const monthBuckets=buildMonthBuckets(items,today);
  const virtualized=shown.length>=RECORD_VIRTUAL_THRESHOLD;
  const flatItems=virtualized?flattenTimelineGroups(groups,recordId):[];
  if(this.pendingJumpMonth){
   const targetYm=this.pendingJumpMonth;
   this.pendingJumpMonth=undefined;
   this.activeJumpMonth=targetYm;
   if(virtualized){
    const idx=flatItems.findIndex(item=>item.kind==='day'&&item.group.date.startsWith(targetYm));
    if(idx>=0){this.scrollToVirtualIndex=idx;this.scrollToken++;}
   }
  }
  const pinnedVirtualIndices:number[]=[];
  if(virtualized){
   if(this.inlineSource){
    const idx=flatItems.findIndex(item=>item.kind==='row'&&this.isInlineRow(item.row));
    if(idx>=0)pinnedVirtualIndices.push(idx);
   }
   if(this.scrollToVirtualIndex!==undefined&&this.scrollToVirtualIndex>=0&&this.scrollToVirtualIndex<flatItems.length){
    pinnedVirtualIndices.push(this.scrollToVirtualIndex);
   }
  }
  let markdownNodes=new Map<string,HTMLElement>();
  let showReceipt=false;
  if(records){

   const receipt=this.createdRecord;
   if(receipt){
    const exists=allRecords.some(row=>row.path===receipt.target.path&&row.text===receipt.text);
    const visible=shown.some(row=>row.path===receipt.target.path&&row.text===receipt.text);
    if(!exists||visible)this.receiptFlash.clear();
    else showReceipt=true;
   }

   this.recordTasksAbort?.abort();
   this.recordTasksAbort=new AbortController();
   let initialBuildRows=shown;
   if(virtualized){
    const pick=new Set<RecordEntry>(shown.slice(0,32));
    if(this.scrollToVirtualIndex!==undefined){
     const start=Math.max(0,this.scrollToVirtualIndex-10);
     const end=Math.min(flatItems.length,this.scrollToVirtualIndex+24);
     for(let i=start;i<end;i++){
      const item=flatItems[i];
      if(item?.kind==='row')pick.add(item.row);
     }
    }
    initialBuildRows=[...pick];
   }
   const nodes=await this.markdown.build(initialBuildRows,meta,this.recordText,page.ownerDocument,current);
   if(!nodes||!current())return;
   markdownNodes=nodes;
  }

  const captureHost=this.ensureCaptureHost(page.ownerDocument);
  this.paintCapture(draft);
  const railOptions:SoloRailOptions|undefined=solo&&!railCollapsed?{
   plugin:this.plugin,allRecords,facets,counts:calendarCounts,today,
   range:this.recordRange,date:this.recordDate,text:this.recordText,tags:this.recordTags,
   note:this.recordNote,starred:this.recordStarred,link:this.recordLink,kind:this.recordKind,annKind:this.recordAnnKind,distill:this.recordDistill,state:this.railState,
   onToggleCollapse:()=>this.shell.toggleRecordsRail(),
   onResetFilters:()=>{this.clearRecordFilters();void this.shell.render();},
   onSelectRange:value=>{this.recordRange=value;this.recordDate=undefined;this.recordLimit=RECORD_PAGE;this.rememberRecordView();void this.shell.render();},
   onToggleStarred:()=>{this.recordStarred=!this.recordStarred;this.refreshTopics();},
   onSelectLink:kind=>{this.recordLink=kind;this.refreshTopics();},
   onSelectKind:kind=>{this.recordKind=kind;if(kind!=='annotation')this.recordAnnKind=undefined;this.refreshTopics();},
   onSelectAnnKind:annKind=>{this.recordKind='annotation';this.recordAnnKind=annKind;this.refreshTopics();},
   onSelectDistill:distill=>{this.recordDistill=distill;this.refreshTopics();},
   onSelectTag:tag=>this.filterByTag(tag),
   onSelectNote:path=>{if(!this.plugin.data.allowed(path))return;this.recordNote=this.recordNote===path?undefined:path;this.refreshTopics();},
   onPickDate:date=>this.jumpToDate(date,true),
   onApplySaved:filter=>this.applySavedFilter(filter),
   onSaveFilter:name=>this.saveFilter(name),
   onRemoveFilter:name=>this.removeFilter(name),
   onOpenReview:mode=>this.openReview(mode),
   onDropTask:this.shell.rescheduleTaskById?(taskId,date)=>{this.session.crossDrag=undefined;void this.shell.rescheduleTaskById!(taskId,date);}:undefined,
   activeCrossDragTaskId:()=>this.session.crossDrag?.kind==='task'?this.session.crossDrag.id:'',
  }:undefined;

  const hasActiveFilters=!!this.recordText.trim()||this.recordTags.length>0||!!this.recordNote||this.recordStarred||!!this.recordLink||!!this.recordKind||!!this.recordDistill||this.recordRange!=='all';
  let toolsEl:HTMLDivElement|null=null;

  const mountColumn=(col:HTMLElement|null)=>{
   if(!col)return;
   if(!phone){
    if(col.firstElementChild!==captureHost)col.prepend(captureHost);
    this.composeModal?.mount(captureHost);
   }
  };
  const mountPhoneCompose=(wrap:HTMLDivElement|null)=>{
   if(!wrap)return;
   wrap.replaceChildren(captureHost);
   this.shell.renderDaily(wrap,now,today,records);
   this.composeModal?.mount(captureHost);
  };
  const mountRail=railOptions?(el:HTMLElement|null)=>{if(el)return mountSoloRecordsRail(el,railOptions);}:undefined;

  const handleVisibleRows=(visibleRows:RecordEntry[])=>{
   if(!virtualized||!records)return;
   void this.markdown.buildMissing(visibleRows,markdownNodes,meta,this.recordText,page.ownerDocument,current).then(added=>{
    if(added&&current()&&this.mountedHost===page){
     paintColumn();
     this.syncRecords();
    }
   });
  };
  const jumpToMonth=(bucket:MonthBucket)=>{
   this.activeJumpMonth=bucket.month;
   const needed=Math.max(this.recordLimit,bucket.firstIndex+RECORD_PAGE);
   if(needed>this.recordLimit||items.length>=RECORD_VIRTUAL_THRESHOLD){
    this.recordLimit=Math.max(needed,items.length>=RECORD_VIRTUAL_THRESHOLD?items.length:needed);
    this.pendingJumpMonth=bucket.month;
    this.rememberRecordView(true);
    void this.shell.render().then(()=>{
     if(!virtualized){
      const el=this.shell.contentEl.querySelector<HTMLElement>(`.wb-day [data-wb-record]`);
      const targetDay=Array.from(this.shell.contentEl.querySelectorAll<HTMLElement>('.wb-day')).find(sec=>sec.querySelector<HTMLElement>('[data-wb-record]')?.dataset.wbRecord?.includes(bucket.month));
      (targetDay??el)?.scrollIntoView({block:'start'});
     }
    });
    return;
   }
   const targetDay=Array.from(this.shell.contentEl.querySelectorAll<HTMLElement>('.wb-day')).find(sec=>sec.querySelector<HTMLElement>('[data-wb-record]')?.dataset.wbRecord?.includes(bucket.month));
   targetDay?.scrollIntoView({block:'start'});
   paintColumn();
  };

  const paintColumn=()=>{
   if(this.mountedHost!==page)return;
   const selectedRows=this.session.recordSelecting?items.filter(row=>this.session.recordSelecting!.has(recordId(row))):[];
   const allStarred=selectedRows.length>0&&selectedRows.every(row=>!!row.starred);
   const canMerge=selectedRows.length>=2&&selectedRows.length<=20&&selectedRows.every(row=>!row.ambiguous&&!row.quoteMeta&&!meta.noteAnnotations.has(recordKey(row)));
   const detachedEditor=!!this.inlineEditor&&(!records||!shown.some(row=>this.isInlineRow(row)));
   const receiptActive=showReceipt&&!!this.createdRecord;
   const showThread=!!(records&&this.recordNote);
   const column:ComponentChildren=<section class="wb-records-col" ref={mountColumn}>
    {phone&&<div class="wb-phone-compose" ref={mountPhoneCompose}/>}
    <RecordToolbar plugin={this.plugin} phone={phone} solo={solo} railCollapsed={railCollapsed}
     recordText={this.recordText} pendingSearchFocus={this.session.pendingFocus==='records-search'}
     recordRange={this.recordRange} recordDate={this.recordDate} calendarOpen={this.calendarOpen}
     recordLink={this.recordLink} linkLabel={this.linkFilterLabel}
     topicsActive={this.recordTags.length>0||!!this.recordNote||this.recordStarred||!!this.recordKind||!!this.recordDistill||(phone&&!!this.recordLink)}
     topicsOpen={this.topicsPopover.open} selectActive={!!this.session.recordSelecting}
     toolsRef={el=>{toolsEl=el;}}
     onToggleRail={()=>this.shell.toggleRecordsRail()}
     onSearchInput={value=>{this.recordText=value;this.recordLimit=RECORD_PAGE;this.rememberRecordView();this.shell.scheduleSearchRender();}}
     onSearchClear={()=>{this.recordText='';this.recordLimit=RECORD_PAGE;this.rememberRecordView();this.session.pendingFocus='records-search';void this.shell.render();}}
     onSelectRange={value=>{this.recordRange=value;this.recordDate=undefined;this.recordLimit=RECORD_PAGE;this.rememberRecordView();void this.shell.render();}}
     onToggleCalendar={()=>{if(this.calendarOpen)this.closeCalendar();else this.openCalendar();}}
     onOpenReview={mode=>this.openReview(mode)}
     onToggleLink={()=>{this.recordLink=this.recordLink?undefined:'web';this.session.pendingFocus='records-link';this.refreshTopics();}}
     onOpenTopics={anchor=>void this.openTopics(anchor,allRecords)}
     onToggleSelect={()=>{this.session.recordSelecting=this.session.recordSelecting?undefined:new Set();void this.shell.render();}}/>
    <RecordFilterChips plugin={this.plugin} recordLink={this.recordLink} linkLabel={this.linkFilterLabel}
     recordKind={this.recordKind} recordAnnKind={this.recordAnnKind} recordDistill={this.recordDistill}
     recordStarred={this.recordStarred} recordTags={this.recordTags} recordNote={showThread?undefined:this.recordNote}
     recordRange={this.recordRange} recordDate={this.recordDate}
     onSelectLink={kind=>{this.recordLink=kind;this.session.pendingFocus=kind?'records-link-chip':(phone?'records-topics':'records-link');this.refreshTopics();}}
     onSelectKind={kind=>{this.recordKind=kind;if(kind!=='annotation')this.recordAnnKind=undefined;this.session.pendingFocus=kind?'records-kind-chip':'records-topics';this.refreshTopics();}}
     onSelectAnnKind={annKind=>{this.recordKind='annotation';this.recordAnnKind=annKind;this.session.pendingFocus='records-kind-chip';this.refreshTopics();}}
     onSelectDistill={distill=>{this.recordDistill=distill;this.session.pendingFocus=distill?'records-distill-chip':'records-topics';this.refreshTopics();}}
     onClearStarred={()=>{this.recordStarred=false;this.refreshTopics();}}
     onRemoveTag={tag=>{this.session.pendingFocus='records-topics';this.filterByTag(tag);}}
     onClearNote={()=>{this.recordNote=undefined;this.session.pendingFocus='records-topics';this.refreshTopics();}}
     onClearDate={()=>{this.recordRange='all';this.recordDate=undefined;if(this.session.daySlice)this.session.daySlice=undefined;this.rememberRecordView();void this.shell.render();}}/>
    <RecordErrorBanner recordError={this.recordError} records={records} onRetry={()=>this.retryRecords()} onSettings={()=>this.plugin.openSettings()}/>
    {showThread&&<RecordThreadBar plugin={this.plugin} notePath={this.recordNote!} items={items} sortOrder={this.recordSortOrder}
     onToggleOrder={()=>{this.recordSortOrder=this.recordSortOrder==='asc'?'desc':'asc';this.rememberRecordView();void this.shell.render();}}
     onOpenNote={()=>{void this.plugin.openTarget({kind:'note',path:this.recordNote!});}}
     onShare={()=>{
      const noteName=this.recordNote!.replace(/\.md$/i,'').split('/').pop()||this.recordNote!;
      openCustomShare(this.plugin,buildRecordCollectionShareCard(items,{
       path:items[0].path,title:noteName,sanitize:row=>this.plugin.data.sanitize(row.text,row.path).text,locale:this.plugin.resolvedLocale(),
      }));
     }}
     onDistill={()=>this.distillRecords(items)}
     onClose={()=>{this.recordNote=undefined;this.session.pendingFocus='records-topics';this.refreshTopics();}}/>}
    {receiptActive&&this.createdRecord&&<RecordReceipt onShow={()=>void this.showCreatedRecord(this.createdRecord!)} onClose={()=>this.receiptFlash.clear()}/>}
    <RecordTimeline plugin={this.plugin} phone={phone} hasRecords={!!records} hasAnyItems={!!records?.items.length}
     hasActiveFilters={hasActiveFilters} totalFiltered={items.length} shownCount={shown.length} groups={groups}
     monthBuckets={monthBuckets} activeJumpMonth={this.activeJumpMonth} virtualized={virtualized}
     pinnedVirtualIndices={pinnedVirtualIndices} scrollToVirtualIndex={this.scrollToVirtualIndex} scrollToken={this.scrollToken}
     meta={meta}
     markdownNodes={markdownNodes} selecting={this.session.recordSelecting} busyIds={this.session.busy}
     expandedAnnotations={this.expandedAnnotations} expandedRecordTasks={this.expandedRecordTasks}
     expandedDoneRecordTasks={this.expandedDoneRecordTasks} inlineEditor={this.inlineEditor}
     isInlineRow={row=>this.isInlineRow(row)} detachedEditor={detachedEditor} refCard={this.refCard}
     taskHoverCard={this.taskHoverCard} hoverSignal={this.recordTasksAbort?.signal}
     linkedTasks={this.shell.linkedTasks?row=>this.shell.linkedTasks!(row):undefined} canToggleTask={!!this.shell.toggleLinkedTask}
     onToggleTask={this.shell.toggleLinkedTask?task=>void this.shell.toggleLinkedTask!(task):undefined}
     onOpenTask={this.shell.openLinkedTask?task=>this.shell.openLinkedTask!(task):undefined}
     linkedTaskParent={this.shell.linkedTaskParent?task=>this.shell.linkedTaskParent!(task):undefined}
     onToggleSelect={(id,checked)=>{if(checked)this.session.recordSelecting?.add(id);else this.session.recordSelecting?.delete(id);void this.shell.render();}}
     onDragStart={(event,row,id)=>{
      this.session.crossDrag={kind:'record',key:id};
      event.dataTransfer?.setData('application/x-wb-record',id);
      this.plugin.recordDrag.start(event,row);
     }}
     onDragEnd={()=>{if(this.session.crossDrag?.kind==='record')this.session.crossDrag=undefined;}}
     onToggleStar={row=>void this.toggleRecordStar(row)}
     onPromote={row=>void this.promote(row)}
     onMenu={(anchor,row,article,link,noteAnn)=>this.recordMenu(anchor,row,article,link,noteAnn)}
     onOpenAnnKindMenu={(anchor,row,noteAnn)=>this.openAnnKindMenu(anchor,row,noteAnn)}
     onOpenRefSource={link=>void this.showRecordRow(rows=>annotationSources(link,rows),'原记录已删除，无法跳转。')}
     onOpenDistilled={(target,sourcePath)=>{const resolved=this.plugin.data.resolveLink(target,sourcePath);if(resolved)void this.plugin.openTarget(resolved);}}
     onOpenAmbiguous={row=>void this.plugin.openTarget({kind:'note',path:row.path,line:row.line})}
     onToggleAnnotations={foldKey=>{if(this.expandedAnnotations.has(foldKey))this.expandedAnnotations.delete(foldKey);else this.expandedAnnotations.add(foldKey);void this.shell.render();}}
     onJumpAnnotation={entry=>void this.showRecordRow(rows=>rows.filter(candidate=>candidate.path===entry.path&&candidate.heading===entry.heading&&candidate.text===entry.text),'该批注已不存在，请刷新后重试。')}
     onOpenThread={root=>this.openRecordThread(root)}
     onDistillThread={root=>this.distillThread(root)}
     onShareThread={root=>this.shareThread(root)}
     onToggleTasksFold={foldKey=>{if(this.expandedRecordTasks.has(foldKey))this.expandedRecordTasks.delete(foldKey);else this.expandedRecordTasks.add(foldKey);void this.shell.render();}}
     onToggleDoneTasksFold={(foldKey,open)=>{if(open)this.expandedDoneRecordTasks.add(foldKey);else this.expandedDoneRecordTasks.delete(foldKey);void this.shell.render();}}
     onToggleClamp={(article,row)=>{const id=recordId(row);if(this.expandedRecords.has(id))this.expandedRecords.delete(id);else this.expandedRecords.add(id);this.syncRecordClamp(article);}}
     onRowKey={(event,article,row)=>this.recordRowKey(event,article,row)}
     onEditInline={(article,row)=>this.editInline(article,row)}
     onClearFilters={()=>{this.clearRecordFilters();void this.shell.render();}}
     onLoadMore={()=>{this.recordLimit+=RECORD_PAGE;this.rememberRecordView();void this.shell.render();}}
     onShowAll={()=>{this.recordLimit=Math.max(this.recordLimit,items.length);this.rememberRecordView();void this.shell.render();}}
     onJumpMonth={bucket=>jumpToMonth(bucket)}
     onVisibleRows={handleVisibleRows}/>
    {records&&this.session.recordSelecting&&<RecordBatchBar plugin={this.plugin} selectedCount={selectedRows.length}
     allStarred={allStarred} canMerge={canMerge}
     onSelectAll={()=>{for(const r of items.slice(0,this.recordLimit))this.session.recordSelecting!.add(recordId(r));void this.shell.render();}}
     onBatchStar={()=>void this.batchStarRecords(selectedRows,!allStarred)}
     onBatchTag={()=>this.openBatchTagModal(selectedRows,allRecords)}
     onBatchMerge={()=>this.confirmMergeRecords(selectedRows)}
     onShare={()=>{
      if(!selectedRows.length)return;
      openCustomShare(this.plugin,buildRecordCollectionShareCard(selectedRows,{
       path:selectedRows[0].path,title:this.plugin.resolvedLocale()==='zh'?'记录合集':'Record collection',
       sanitize:row=>this.plugin.data.sanitize(row.text,row.path).text,locale:this.plugin.resolvedLocale(),
      }));
     }}
     onDistill={()=>this.distillRecords(selectedRows)}
     onExit={()=>{this.session.recordSelecting=undefined;void this.shell.render();}}/>}
   </section>;

   render(solo?(
    <div class={'wb-records-solo-shell'+(railCollapsed?' is-rail-collapsed':'')}>
     {mountRail&&<aside class="wb-records-rail" aria-label={this.plugin.t('railAria')} ref={mountRail}/>}
     {column}
    </div>
   ):column,page);
  };

  this.mountedHost=page;
  this.paintRecordsColumn=paintColumn;
  paintColumn();

  if(this.calendarOpen&&toolsEl){
   this.renderCalendar(toolsEl,calendarCounts,today);
   if(this.calendarFocusPending){
    this.calendarFocusPending=false;
    (toolsEl as HTMLElement).querySelector<HTMLElement>('.wb-calendar-day[tabindex="0"]')?.focus({preventScroll:true});
   }
  }
 }

 private openCalendar(){this.topicsPopover.close(false);this.calendarOpen=true;this.calendarFocusPending=true;this.calendarMonth=undefined;this.calendarMode='days';this.calendarYear=undefined;this.session.pendingFocus='records-calendar-day';void this.shell.render();}
 private closeCalendar(focusToggle=false){
  if(!this.calendarOpen)return;
  this.calendarOpen=false;this.calendarFocusPending=false;this.calendarMonth=undefined;this.calendarMode='days';this.calendarYear=undefined;
  this.calendarDismiss?.();this.calendarDismiss=undefined;
  const tools=this.shell.contentEl.querySelector<HTMLElement>('.wb-record-tools');
  const popup=tools?.querySelector<HTMLElement>('.wb-calendar-popup');
  if(popup){render(null,popup);popup.remove();}
  const toggle=tools?.querySelector<HTMLButtonElement>('.wb-record-calendar');
  if(toggle){toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','打开记录日历');}
  if(focusToggle)toggle?.focus();
 }
 private clearRecordFilters(){this.recordText='';this.recordTags=[];this.recordNote=undefined;this.recordStarred=false;this.recordLink=undefined;this.recordKind=undefined;this.recordAnnKind=undefined;this.recordDistill=undefined;this.recordSortOrder='desc';this.recordRange='all';this.recordDate=undefined;this.recordLimit=RECORD_PAGE;this.activeJumpMonth=undefined;this.scrollToVirtualIndex=undefined;this.rememberRecordView();}
 toggleTodayRange(){
  this.recordRange=this.recordRange==='today'?'all':'today';
  this.recordDate=undefined;this.recordLimit=RECORD_PAGE;this.rememberRecordView();
 }
 selectDate(date:string){
  this.recordRange='day';this.recordDate=date;this.recordLimit=RECORD_PAGE;
  this.railState.calendarMonth=date.slice(0,7);this.railState.calendarYear=+date.slice(0,4);
  this.closeCalendar();this.rememberRecordView();
 }
 private jumpToDate(date:string,fromRail=false){
  const same=this.recordRange==='day'&&this.recordDate===date;
  this.recordRange=same?'all':'day';this.recordDate=same?undefined:date;this.recordLimit=RECORD_PAGE;
  this.railState.calendarMonth=date.slice(0,7);this.railState.calendarYear=+date.slice(0,4);
  if(!fromRail)this.closeCalendar();
  this.rememberRecordView();
  this.session.pendingFocus=fromRail?'rail-calendar-day':'records-calendar';
  void this.shell.render();
 }
 private renderCalendar(host:HTMLElement,counts:Map<string,number>,today:string,focusedDate?:string){
  this.calendarDismiss?.();this.calendarDismiss=undefined;
  const prevPopup=host.querySelector<HTMLElement>('.wb-calendar-popup');
  if(prevPopup){render(null,prevPopup);prevPopup.remove();}
  const month=this.calendarMonth??(this.recordRange==='day'&&this.recordDate?this.recordDate.slice(0,7):today.slice(0,7));
  const year=this.calendarYear??+month.slice(0,4);
  this.calendarYear=year;
  const popup=node('div',host,'wb-calendar-popup');
  popup.setAttribute('role','dialog');popup.setAttribute('aria-modal','true');popup.setAttribute('aria-label','记录日历');popup.setAttribute('popover','manual');popup.tabIndex=-1;
  renderRecordCalendarBody({
   host:popup,counts,today,selectedDate:this.recordRange==='day'?this.recordDate:undefined,
   focusKey:'records-calendar-day',focusedDate,state:{month,mode:this.calendarMode,year},
   onStateChange:(next,nextFocusDate,nextSelector)=>{
    this.calendarMonth=next.month;this.calendarMode=next.mode;this.calendarYear=next.year;
    this.renderCalendar(host,counts,today,nextFocusDate);
    if(nextSelector)host.querySelector<HTMLElement>(nextSelector)?.focus({preventScroll:true});
   },
   onPickDate:date=>this.jumpToDate(date),
   onDropTask:this.shell.rescheduleTaskById?(taskId,date)=>{this.session.crossDrag=undefined;void this.shell.rescheduleTaskById!(taskId,date);}:undefined,
   activeCrossDragTaskId:()=>this.session.crossDrag?.kind==='task'?this.session.crossDrag.id:'',
  });
  popup.showPopover();
  const doc=host.ownerDocument;const viewport=doc.defaultView!;const gap=8;
  const position=()=>{
   const trigger=host.querySelector<HTMLElement>('.wb-record-calendar');
   if(!trigger)return;
   const anchor=trigger.getBoundingClientRect();const box=popup.getBoundingClientRect();
   const bottomLimit=popoverBottomLimit(doc,viewport,gap);
   popup.style.left=Math.max(gap,Math.min(anchor.right-box.width,viewport.innerWidth-box.width-gap))+'px';
   const below=anchor.bottom+gap;const above=anchor.top-box.height-gap;
   popup.style.top=Math.max(gap,Math.min(below+box.height<=bottomLimit?below:above,bottomLimit-box.height))+'px';
  };position();
  const keydown=(event:KeyboardEvent)=>{
   if(event.isComposing)return;
   if(event.key==='Escape'){event.stopPropagation();this.closeCalendar(true);return;}
   if(event.key==='Tab'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&popup.contains(doc.activeElement)){
    const controls=Array.from(popup.querySelectorAll<HTMLElement>('button,input,select,[tabindex]')).filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&el.getClientRects().length>0);
    if(!controls.length)return;
    const idx=controls.indexOf(doc.activeElement as HTMLElement);
    event.preventDefault();
    controls[idx<0?(event.shiftKey?controls.length-1:0):ringStep(idx,!event.shiftKey,controls.length)].focus();
   }
  };
  this.shell.contentEl.addEventListener('keydown',keydown,true);
  const dismiss=(event:PointerEvent)=>{const target=event.target as Node|null;if(!target)return;const toggle=host.querySelector('.wb-record-calendar');if(toggle?.contains(target)||popup.contains(target))return;this.closeCalendar();};
  doc.addEventListener('pointerdown',dismiss,true);
  const scroll=(event:Event)=>{if(isNodeTarget(event.target)&&popup.contains(event.target))return;this.closeCalendar();};
  const resize=()=>this.closeCalendar();
  const observer=new ResizeObserver(position);observer.observe(host);
  doc.addEventListener('scroll',scroll,true);viewport.addEventListener('resize',resize);
  const unbindBack=bindMobileBack(this.plugin.app,doc,()=>this.closeCalendar(false));
  this.calendarDismiss=()=>{unbindBack();observer.disconnect();doc.removeEventListener('pointerdown',dismiss,true);doc.removeEventListener('scroll',scroll,true);viewport.removeEventListener('resize',resize);this.shell.contentEl.removeEventListener('keydown',keydown,true);};
 }
 private async locateRecordRow(snapshot:RecordSnapshot,row:RecordEntry,reset:boolean,token:number){
  if(token!==this.navEpoch)return undefined;
  this.recordText='';this.recordTags=[];this.recordNote=undefined;this.recordLink=undefined;this.recordStarred=false;this.recordKind=undefined;this.recordAnnKind=undefined;this.recordDistill=undefined;
  if(reset){this.recordRange='all';this.recordDate=undefined;}
  const idx=snapshot.items.indexOf(row);
  const pos=idx<0?0:(this.recordSortOrder==='asc'?snapshot.items.length-1-idx:idx);
  this.recordLimit=Math.max(RECORD_PAGE,Math.ceil((pos+1)/RECORD_PAGE)*RECORD_PAGE);
  this.rememberRecordView(true);this.session.pendingFocus=recordKey(row);
  await this.shell.render();
  if(token!==this.navEpoch)return undefined;
  const target=Array.from(this.shell.contentEl.querySelectorAll<HTMLElement>('.wb-record')).find(el=>el.dataset.wbRecord===recordId(row));
  target?.scrollIntoView({block:'center'});
  return target;
 }
 private async showCreatedRecord(receipt:{target:Target;text:string}){
  const token=++this.navEpoch;
  const snapshot=await this.plugin.records.snapshot();
  if(token!==this.navEpoch)return;
  const matches=snapshot.items.filter(row=>row.path===receipt.target.path&&row.text===receipt.text);
  if(matches.length!==1){await this.plugin.openTarget(receipt.target);if(token!==this.navEpoch)return;this.receiptFlash.clear();this.session.announce('已打开来源日记，请在记录章节查看。');await this.shell.render();return;}
  const row=matches[0];const changed=!!this.recordText||!!this.recordTags.length||!!this.recordNote||!!this.recordLink||this.recordStarred||!!this.recordKind||!!this.recordDistill||this.recordRange!=='all';
  this.receiptFlash.clear();await this.locateRecordRow(snapshot,row,true,token);
  if(token!==this.navEpoch)return;
  this.session.announce(changed?'已清除筛选条件，定位到新记录。':'已定位到新记录。');
 }
 annotateFrom(row:RecordEntry,onSaved?:()=>void){
  new RecordAnnotateModal(this.plugin,row,result=>{
   this.receiptFlash.clear();this.createdRecord={target:result.target,text:result.text};this.receiptFlash.set('created');
   this.recordMessage='';this.rememberRecordUndo(result.undo,'已添加批注');
   this.session.announce('已添加批注');
   this.session.pendingFocus=recordKey(row);
   onSaved?.();
   void this.shell.render();
  }).open();
 }
 private async annotateHighlightFrom(item:{path:string;offset:number;text:string},onSaved?:()=>void){
  try{
   const raw=await this.plugin.data.read(item.path);
   const closeAt=raw.indexOf('==',item.offset+2);
   const extracted=(closeAt>=0?extractSelectionContext(raw,item.offset,closeAt+2):null)??extractReadingSelectionContext(raw,stripHighlightMarks(item.text));
   const noteName=item.path.replace(/\.md$/i,'').split('/').pop()||item.path;
   new NoteAnnotateModal(this.plugin,{
    notePath:item.path,noteName,
    ...(extracted?.heading?{heading:extracted.heading}:{}),
    quote:extracted?.quote||stripHighlightMarks(item.text),
    ...(extracted?.quoteMeta?{quoteMeta:extracted.quoteMeta}:{}),
   },result=>{
    this.receiptFlash.clear();this.createdRecord={target:result.target,text:result.text};this.receiptFlash.set('created');
    this.recordMessage='';this.rememberRecordUndo(result.undo,this.plugin.t('noteAnnotateSaved'));
    this.session.announce(this.plugin.t('noteAnnotateSaved'));
    onSaved?.();
    void this.shell.render();
   },{fromHighlight:true}).open();
  }catch(error){this.sayFeedback(errorText(error),'error');}
 }
 async revealRecord(row:RecordEntry){
  await this.showRecordRow(rows=>{
   const matching=rows.filter(item=>item.path===row.path&&item.heading===row.heading);
   return matching.length>1?matching.filter(item=>item.version===row.version&&item.line===row.line):matching;
  },'目标记录已不存在。');
 }
 renderTaskRecords(host:HTMLElement,related:RelatedRecords,open:(record:RecordEntry)=>void){
  if(!related.sources.length&&!related.progress.length&&!related.missing&&!related.ambiguous){
   render(null,host);
   return;
  }
  render(<TaskRelatedRecords plugin={this.plugin} related={related} refCard={this.refCard} open={open}/>,host);
 }
 private async showRecordRow(select:(rows:RecordEntry[])=>RecordEntry[],missing:string){
  const token=++this.navEpoch;
  const snapshot=await this.plugin.records.snapshot();
  if(token!==this.navEpoch)return;
  const matches=select(snapshot.items);
  if(!matches.length){this.session.announce(missing);return;}
  if(matches.length>1){this.session.announce('目标记录存在多个匹配，请到日记中核对。');return;}
  const row=matches[0];
  const now=this.plugin.capture.environment.now();const today=calendarDate(localCalendar(now));
  const weekStart=calendarDate(calendarShiftParts(now,-6));const monthStart=calendarDate(calendarShiftParts(now,-29));
  const outOfRange=!recordInRange(row,this.recordRange,this.recordDate,today,weekStart,monthStart);
  const changed=outOfRange||!!this.recordText||!!this.recordTags.length||!!this.recordNote||!!this.recordLink||this.recordStarred||!!this.recordKind||!!this.recordDistill;
  const target=await this.locateRecordRow(snapshot,row,outOfRange,token);
  if(token!==this.navEpoch)return;
  if(target){target.classList.add('wb-record-highlight');window.setTimeout(()=>target.classList.remove('wb-record-highlight'),RECORD_HIGHLIGHT_MS);}
  this.session.announce(changed?'已调整筛选条件，定位到目标记录。':'已定位到目标记录。');
 }
 retryRecords(){this.plugin.data.invalidate();this.plugin.records.resetIndex();this.markdown.clear();this.session.announce('正在重新读取记录');void this.shell.render();}
 private isInlineRow(row:RecordEntry){const source=this.inlineSource;return !!source&&source.path===row.path&&source.version===row.version&&source.line===row.line;}
 private editInline(article:HTMLElement,row:RecordEntry){
  if(this.inlineEditor&&this.isInlineRow(row)){this.inlineEditor.focus();return;}
  const open=()=>{
   const body=article.querySelector<HTMLElement>('.wb-record-body');if(!body)return;
   this.clearInlineEditor();
   this.inlineSource={...row};
   const finish=(savedRow?:RecordEntry)=>{
    const wasCurrent=this.inlineSource?.path===row.path&&this.inlineSource?.line===row.line&&this.inlineSource?.version===row.version;
    if(!wasCurrent)return;
    this.clearInlineEditor();
    if(savedRow){this.session.pendingFocus=recordKey(savedRow);void this.shell.render();return;}
    if(this.paintRecordsColumn&&this.mountedHost?.isConnected){
     this.paintRecordsColumn();
     this.syncRecords();
     const restored=Array.from(this.mountedHost.querySelectorAll<HTMLElement>('.wb-record')).find(el=>el.dataset.wbRecord===recordId(row));
     restored?.focus({preventScroll:true});
    }else{
     this.session.pendingFocus=recordKey(row);
     void this.shell.render();
    }
   };
   const annotation=parseNoteAnnotation(row,this.plugin.data,path=>this.plugin.workbench.isDaily(path));
   const container=article.ownerDocument.defaultView!.createDiv();
   this.inlineEditor=new RecordEditor(this.plugin,row,container,{
    annotation,
    close:()=>finish(),
    saved:(current,undo)=>{this.rememberRecordUndo(undo,'已保存记录修改');finish(current);},
    seamless:true
   });
   if(this.paintRecordsColumn&&this.mountedHost?.isConnected){
    this.paintRecordsColumn();
    this.inlineEditor?.focus();
   }else void this.shell.render().then(()=>{this.inlineEditor?.focus();});
  };
  if(this.inlineEditor)this.inlineEditor.requestClose(open);else open();
 }
 private savePastedFiles(files:File[]){
  return saveRecordFiles(this.plugin,files).then(text=>{if(text){this.clearCaptureTimer();this.captureMessage='';this.captureError='';this.paintCapture();}return text;});
 }
 private recordRowKey(event:KeyboardEvent,article:HTMLElement,row:RecordEntry){
  const key=event.key;if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
  if(key!=='ArrowUp'&&key!=='ArrowDown'&&key!=='ArrowLeft'&&key!=='ArrowRight'&&key!=='Escape'&&key!=='Enter')return;
  const target=event.target as HTMLElement|null;
  if(target&&(target.instanceOf(HTMLInputElement)||target.instanceOf(HTMLTextAreaElement)||target.isContentEditable))return;
  if(key==='Enter'){if(target?.closest('a,button,[contenteditable]'))return;event.preventDefault();this.editInline(article,row);return;}
  if(key==='Escape'){article.blur();return;}
  if(key==='ArrowLeft'||key==='ArrowRight'){this.shell.rowArrow(event,()=>[article,...this.recordControls(article)]);return;}
  const host=article.closest('.wb-records')??article.closest('.wb-records-scroll');if(!host)return;
  const rows=Array.from(host.querySelectorAll<HTMLElement>('.wb-record'));const next=rows[rows.indexOf(article)+(key==='ArrowDown'?1:-1)];
  event.preventDefault();if(next)next.focus();
 }
 private recordControls(section:HTMLElement){
  return Array.from(section.querySelectorAll<HTMLElement>('a,button')).filter(el=>!(el as HTMLButtonElement).disabled&&!el.hasAttribute('aria-hidden')&&!el.hidden);
 }
 syncRecords(){
  const column=this.shell.contentEl.querySelector<HTMLElement>('.wb-records-col');if(!column)return;
  this.syncClampBatch(Array.from(column.querySelectorAll<HTMLElement>('.wb-record')));
 }
 private syncRecordClamp(article:HTMLElement){this.syncClampBatch([article]);}
 private syncClampBatch(articles:HTMLElement[]){
  if(!articles.length)return;
  const win=articles[0].ownerDocument.defaultView??window;
  const items:{id:string;text:HTMLElement;more:HTMLButtonElement;long:boolean;open:boolean}[]=[];
  for(const article of articles){
   const id=article.dataset.wbRecord;const text=article.querySelector<HTMLElement>('.wb-record-text');const more=article.querySelector<HTMLButtonElement>('.wb-record-more');
   if(!id||!text||!more)continue;
   text.classList.remove('is-clamped');
   items.push({id,text,more,long:false,open:false});
  }
  for(const item of items){
   const lineHeight=parseFloat(win.getComputedStyle(item.text).lineHeight)||0;
   const long=lineHeight>0&&item.text.getBoundingClientRect().height>RECORD_CLAMP_LINES*lineHeight+1;
   item.long=long;
   if(long)item.open=this.expandedRecords.has(item.id)||this.hitBelowClamp(item.text,RECORD_CLAMP_SHOWN*lineHeight);
  }
  for(const item of items){
   item.more.hidden=!item.long;
   if(!item.long){item.more.setAttribute('aria-expanded','true');continue;}
   item.text.style.setProperty('--wb-clamp-shown',String(RECORD_CLAMP_SHOWN));
   item.text.classList.toggle('is-clamped',!item.open);
   item.more.setAttribute('aria-expanded',String(item.open));
   item.more.textContent=item.open?'收起':'展开全文';
  }
 }
 private hitBelowClamp(text:HTMLElement,clampHeight:number){
  const terms=parseRecordQuery(this.recordText).include;if(!terms.length)return false;
  const doc=text.ownerDocument;
  const walker=doc.createTreeWalker(text,NodeFilter.SHOW_TEXT);let current:Text|null;
  while((current=walker.nextNode() as Text|null)){
   const span=firstHighlightSpan(current.data,terms);if(!span)continue;
   const range=doc.createRange();range.setStart(current,span.start);range.setEnd(current,Math.min(current.data.length,span.end));
   if(range.getBoundingClientRect().top-text.getBoundingClientRect().top>=clampHeight)return true;
  }
  return false;
 }
 openTagSearch(tag:string){
  const host=this.plugin.app as unknown as {internalPlugins?:{plugins?:Record<string,{instance?:{openGlobalSearch?:(query:string)=>void}}>}};
  host.internalPlugins?.plugins?.['global-search']?.instance?.openGlobalSearch?.('tag:'+tag);
 }
 private recordMenu(anchor:HTMLElement,row:RecordEntry,article:HTMLElement,link?:{file:string;anchor:string},noteAnn?:NoteAnnotation){
  const menu=new Menu();
  menu.addItem(item=>item.setTitle(row.starred?this.plugin.t('unstar'):this.plugin.t('starAdd')).setIcon('star').onClick(()=>void this.toggleRecordStar(row)));
  menu.addItem(item=>item.setTitle(this.plugin.t('distill')).setIcon('sparkles').onClick(()=>this.distillRecords([row])));
  menu.addItem(item=>item.setTitle(this.plugin.t('shareImage')).setIcon('image').onClick(()=>openShare(this.plugin,row.path,row.text,{annotation:link?'record':noteAnn?'note':undefined})));
  menu.addItem(item=>item.setTitle('编辑内容').setIcon('pencil').onClick(()=>this.editInline(article,row)));
  menu.addItem(item=>item.setTitle('弹窗长文编辑').setIcon('maximize-2').onClick(()=>new RecordEditModal(this.plugin,row,undo=>{this.rememberRecordUndo(undo,'已保存记录修改');}).open()));
  menu.addItem(item=>item.setTitle('在标签页中深入编辑').setIcon('external-link').onClick(()=>{void this.plugin.openRecordStudio({mode:'continuous',entry:row,text:row.text,attachments:[]},{newTab:true}).catch(error=>new Notice(errorText(error)));}));
  menu.addItem(item=>item.setTitle('批注').setIcon('message-square').onClick(()=>this.annotateFrom(row)));
  const replies=this.lastMeta?.annotationIndex.get(row.path+'#'+row.heading);
  if(replies?.length){
   menu.addItem(item=>item.setTitle(this.plugin.t('recordThreadView')+'（'+(replies.length+1)+'）').setIcon('git-branch').onClick(()=>this.openRecordThread(row)));
  }
  if(link)menu.addItem(item=>item.setTitle('跳转到原记录').setIcon('corner-up-left').onClick(()=>{void this.showRecordRow(rows=>annotationSources(link,rows),'原记录已删除，无法跳转。');}));
  if(noteAnn)menu.addItem(item=>item.setTitle(this.plugin.t('recordAnnKindSet')+'…').setIcon('tag').onClick(()=>this.openAnnKindMenu(anchor,row,noteAnn)));
  if(noteAnn)menu.addItem(item=>item.setTitle('调整批注范围…').setIcon('text-select').onClick(()=>this.plugin.adjustAnnotation(noteAnn)));
  if(noteAnn)menu.addItem(item=>item.setTitle('定位原文片段').setIcon('locate-fixed').onClick(()=>void this.plugin.jumpToNoteAnnotation(noteAnn)));
  menu.addItem(item=>item.setTitle('在侧边栏编辑').setIcon('panel-right').onClick(()=>{void this.plugin.openRecordEditor(row).catch(error=>new Notice(errorText(error)));}));
  if(this.shell.phone())menu.addItem(item=>item.setTitle(this.plugin.t('recordQuickPromote')).setIcon('list-todo').onClick(()=>{void this.promote(row);}));
  menu.addItem(item=>item.setTitle('转为任务（完整表单）').setIcon('plus').onClick(()=>{void this.promote(row,true);}));
  menu.addSeparator();
  menu.addItem(item=>item.setTitle('复制文本').setIcon('copy').onClick(async()=>{if(await copyText(row.text))this.sayFeedback('已复制');else this.sayFeedback('复制失败','error');}));
  menu.addItem(item=>item.setTitle('复制引用').setIcon('link').onClick(async()=>{
   try{
    const citation=await this.plugin.records.citation(row);
    if(await copyText(citation.link))this.sayFeedback(citation.exact?'已复制引用':AMBIGUOUS_CITATION);
    else this.sayFeedback('复制失败','error');
   }catch(error){this.sayFeedback(errorText(error),'error');}
  }));
  menu.addItem(item=>item.setTitle('打开所在日记').setIcon('book-open').onClick(()=>{void this.plugin.openTarget({kind:'note',path:row.path,line:row.line}).catch(error=>new Notice(errorText(error)));}));
  menu.addSeparator();
  menu.addItem(item=>item.setTitle(noteAnn?'删除批注':'删除').setIcon('trash-2').onClick(()=>{
   const focus=shiftedNeighborKeyBeforeDelete(this.recordShown,row);
   const deleted=(undo:UndoDeletion)=>{
    this.session.recordUndo=undo;
    this.recordMessage=noteAnn?'已删除批注':'已删除记录';
    this.session.flash(this.recordMessage,'ok',undefined,true);
    this.session.announce(this.recordMessage+'，可按 '+modKey()+'+Z 撤销');
    this.session.pendingFocus=focus;
    void this.shell.render();
   };
   if(noteAnn){deleteAnnotation(this.plugin,noteAnn,article.ownerDocument,deleted);return;}
   new DeleteModal(this.plugin,{
    title:'删除记录',target:this.plugin.recordPrivacy?row.date+' '+row.time.slice(0,5)+' 的记录':row.text.split('\n')[0],
    hint:['该记录将从原日记移除。','可在当前工作台撤销最近一次删除；插件重载或日记继续编辑后，需从日记历史恢复。'],
    remove:()=>this.plugin.records.remove(row),deleted
   }).open();
  }));
  showMenuAt(anchor,menu);
 }
 private rememberRecordUndo(undo:(()=>Promise<void>)|undefined,message:string){
  this.recordMessage='';
  if(undo)this.session.recordUndo={undo};
  this.session.flash(message,'ok',undefined,!!undo);
 }
 async runRecordUndo(){
  const action=this.session.recordUndo;if(!action)return;
  const message=this.recordMessage?'已撤销删除':'已撤销';
  this.session.recordUndo=undefined;this.recordMessage='';
  try{await action.undo();this.receiptFlash.clear();this.shell.notify(message);this.session.announce(message);}
  catch(error){this.shell.notify(errorText(error),'error');this.session.announce(errorText(error));}
  await this.shell.render();
 }
 rememberRecordView(keepNav=false){
  if(!keepNav)this.navEpoch++;
  this.plugin.settings.recordView=normalizeRecordView({
   text:this.recordText,range:this.recordRange,limit:this.recordLimit,tags:this.recordTags,note:this.recordNote,
   starred:this.recordStarred||undefined,link:this.recordLink,
   kind:this.recordKind,annKind:this.recordKind==='annotation'?this.recordAnnKind:undefined,distill:this.recordDistill,
   order:this.recordSortOrder==='asc'?'asc':undefined
  });
  this.preferences.schedule();
 }
 restoreRecordView(){
  this.navEpoch++;
  const saved=normalizeRecordView(this.plugin.settings.recordView);
  this.recordText=saved.text;this.recordRange=saved.range;this.recordLimit=saved.limit;this.recordDate=undefined;
  this.recordTags=saved.tags??[];this.recordNote=saved.note;this.recordStarred=!!saved.starred;this.recordLink=saved.link;
  this.recordKind=saved.kind;this.recordAnnKind=saved.kind==='annotation'?saved.annKind:undefined;this.recordDistill=saved.distill;
  this.recordSortOrder=saved.order??'desc';
 }
}

import { openShare } from './modals/share-note';
import { Component, MarkdownRenderer, Menu, Notice, Platform, setTooltip, TFile } from 'obsidian';
import { CaptureDraft, RecordTimeError, calendarDate, calendarShiftParts, composeRecord, localCalendar } from '../capture-service';
import type HomePlugin from '../main';
import { demoteEmbeds, extractImageEmbeds, IMAGE_TOKEN_PATTERN } from '../record-render';
import { extractReadingSelectionContext, extractSelectionContext, parseNoteAnnotation, stripHighlightMarks, type NoteAnnotation } from '../note-annotations';
import { annotationSources, parseAnnotationLink, recordExcerpt, scanRecords, type RecordEntry, type RecordSnapshot } from '../record-service';
import type { RecordLinkedTasks, RelatedRecords } from '../related-records';
import { calendarGrid, countRecordDates, recordInRange, shiftMonth } from '../record-calendar';
import { hasTag, markdownTags, matchesRecordLinkFilter, normalizeTag, type RecordLinkFilter } from '../markdown-tokens';
import { recordMentionPaths } from '../record-topics';
import { hardenRendered, hitPosition, markHits } from '../render-safe';
import { MAX_SAVED_RECORD_FILTERS, RECORD_PAGE, RECORD_RANGES, RECORD_RANGE_LABELS, normalizeRecordView, type RecordRange, type SavedRecordFilter, type Target } from '../settings';
import { SourceError } from '../source';
import { dueDisplay, shortDate } from '../workbench/metadata';
import type { WorkbenchRecord } from '../workbench/parse';
import type { Priority } from '../task-view-settings';
import { button, copyText, docId, errorText, icon, isNodeTarget, modKey, node, ringStep, showMenuAt, syncExpandButton } from './dom';
import { deleteAnnotation } from './annotation-actions';
import { DeleteModal } from './modals/confirm';
import { RecordAnnotateModal } from './modals/record-annotate';
import { NoteAnnotateModal } from './modals/note-annotate';
import { RecordEditModal } from './modals/record-edit';
import { RecordComposeModal } from './modals/record-compose';
import { RecordDistillModal } from './modals/record-distill';
import { RecordReviewModal, type RecordReviewMode } from './modals/record-review';
import { AgentRecordReviewModal } from './modals/agent-drafts';
import { recordDraftState } from '../record-draft';
import type { TaskDraft } from './modals/task-add';
import type { UndoDeletion, UndoEntry, ViewSession } from './session';
import { DeferredSave } from './deferred-save';
import { RecordInput, type RecordSelection } from './record-input';
import { RecordEditor } from './record-editor';
import { RecordRefCard } from './record-hover-card';
import { TaskHoverCard } from './task-hover-card';
import { RecordTopicsPopover } from './record-topic-menu';
import { saveRecordFiles } from './record-files';
import { FEEDBACK_MS, FlashText, type FlashTone } from './flash';

interface RecordsShell {
 phone():boolean;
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
const LINKED_PRIORITY_SHORT:Record<Priority,string>={highest:'最高',high:'高',medium:'中',normal:'',low:'低',lowest:'最低'};
const CAPTURE_FLASH=FEEDBACK_MS;
const RECORD_CLAMP_LINES=12;const RECORD_CLAMP_SHOWN=6;
const RECORD_HIGHLIGHT_MS=1600;
export function recordErrorText(error:unknown){
 if(error instanceof SourceError&&(error.code==='missing'||error.code==='forbidden'))return {text:'记录来源尚未就绪。请启用核心日记，并允许访问配置的日记目录。',source:true};
 return {text:'记录读取失败，请重试。',source:false};
}
const recordId=(row:Pick<RecordEntry,'path'|'line'>)=>row.path+'#'+row.line;
const recordKey=(row:Pick<RecordEntry,'path'|'line'>)=>'record-menu-'+recordId(row);
const recordPartKey=(row:Pick<RecordEntry,'path'|'line'>,part:string)=>recordKey(row)+':'+part;
function shiftedNeighborKeyBeforeDelete(shown:RecordEntry[],row:RecordEntry){
 const index=shown.findIndex(entry=>recordKey(entry)===recordKey(row));
 const next=index<0?undefined:shown[index+1]??shown[index-1];if(!next)return undefined;
 const blank=next.path===row.path&&next.line>row.lastLine+1?1:0;
 const shift=next.path===row.path&&next.line>row.lastLine?row.lastLine-row.line+1+blank:0;
 return recordKey({path:next.path,line:next.line-shift});
}
function draftTitle(text:string){return recordExcerpt(text);}
interface AnnotationMeta {annotationIndex:Map<string,RecordEntry[]>;annotationLinks:Map<string,{file:string;anchor:string}>;annotationMissing:Set<string>;annotationSource:Map<string,RecordEntry>;noteAnnotations:Map<string,NoteAnnotation>}
const AMBIGUOUS_CITATION='日记内有同名时间标题，已使用日记链接。';
function captureTargetLabel(target:Target|undefined){if(!target)return '';const name=target.path.split('/').pop()!.replace(/\.md$/i,'');return '写入 '+name+' 日记的「'+(target.heading||'记录')+'」章节';}
function dayParts(date:string,today:string,now:Date){
 const yesterday=calendarDate(calendarShiftParts(now,-1));const [,month,day]=date.split('-');const medium=(+month)+'月'+(+day)+'日';
 const label=date.slice(0,4)===today.slice(0,4)?medium:date.slice(0,4)+'年'+medium;
 const weekday='周'+'日一二三四五六'[new Date(date+'T00:00:00').getDay()];
 const rel=date===today?'今天':date===yesterday?'昨天':'';
 return {rel,sub:label+' '+weekday};
}
function heatLevel(count:number):string{
 if(count>=6)return 'is-heat-4';
 if(count>=4)return 'is-heat-3';
 if(count>=2)return 'is-heat-2';
 if(count>=1)return 'is-heat-1';
 return '';
}
export class RecordsPane {
 captureText='';captureMessage='';captureError='';captureTimer?:number;draft?:CaptureDraft;
 recordText='';recordRange:RecordRange='all';recordDate?:string;recordTags:string[]=[];recordNote?:string;recordStarred=false;recordLink?:RecordLinkFilter;recordSortOrder:'desc'|'asc'='desc';recordLimit=RECORD_PAGE;recordMessage='';recordRender?:Component;recordCache?:RecordSnapshot;recordError?:{text:string;source:boolean};
 private review?:RecordReviewModal;
 private agentDraft?:AgentRecordReviewModal;
 calendarOpen=false;calendarMonth?:string;
 get isCalendarOpen(){return this.calendarOpen;}
 private calendarFocusPending=false;
 private calendarDismiss?:()=>void;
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
 private readonly recordMarkup=new Map<string,{path:string;node:HTMLElement}>();
 private readonly preferences=new DeferredSave(()=>this.plugin.savePrefs());
 private captureInput?:RecordInput;
 private captureExpanded=false;
 private captureExpanding=false;
 private composeModal?:RecordComposeModal;
 private captureAttachments:string[]=[];
 private createdRecord?:{target:Target;text:string};
 private readonly receiptFlash=new FlashText(0);
 recordShown:RecordEntry[]=[];
 private inlineEditor?:RecordEditor;
 private inlineSource?:RecordEntry;
 private inlinePrev?:{article:HTMLElement;body:HTMLElement;children:ChildNode[];tabIndex:number;draggable:boolean};
 private readonly refCard:RecordRefCard;
 private readonly taskHoverCard:TaskHoverCard;
 private recordTasksAbort?:AbortController;
 private readonly topicsPopover:RecordTopicsPopover;
 private navEpoch=0;
 constructor(readonly plugin:HomePlugin,readonly session:ViewSession,readonly shell:RecordsShell){this.refCard=new RecordRefCard(this.plugin,this.shell.contentEl);this.taskHoverCard=new TaskHoverCard(this.plugin,this.shell.contentEl);this.topicsPopover=new RecordTopicsPopover(this.plugin,this.shell.contentEl);this.receiptFlash.attach(text=>{if(!text){this.createdRecord=undefined;this.shell.contentEl.querySelector('.wb-record-receipt')?.remove();}});}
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
 private restoreInlinePrev(){
  const prev=this.inlinePrev;this.inlinePrev=undefined;
  if(!prev||!prev.article.isConnected||!prev.body.isConnected)return;
  prev.body.replaceChildren(...prev.children);
  prev.article.classList.remove('is-editing');
  prev.article.tabIndex=prev.tabIndex;
  prev.article.draggable=prev.draggable;
 }
 dispose(){this.navEpoch++;this.topicsPopover.dispose();this.review?.close();this.agentDraft?.close();this.calendarDismiss?.();this.calendarDismiss=undefined;this.captureAttachments=this.captureInput?.attachmentPaths??this.captureAttachments;this.composeModal?.close();this.composeModal=undefined;this.clearInlineEditor();this.inlinePrev=undefined;this.refCard.dispose();this.taskHoverCard.dispose();this.recordTasksAbort?.abort();this.recordTasksAbort=undefined;this.receiptFlash.clear();this.receiptFlash.dispose();this.clearCaptureTimer();this.flushSaveLayout();this.captureInput?.destroy();this.captureInput=undefined;this.recordMarkup.clear();this.recordRender?.unload();this.recordRender=undefined;this.feedbackFlash.dispose();return this.preferences.flush();}
 unmount(){
  this.topicsPopover.close(false);this.closeCalendar();this.refCard.close();this.taskHoverCard.close();this.recordTasksAbort?.abort();this.recordTasksAbort=undefined;
  this.inlinePrev=undefined;this.flushSaveLayout();
  this.recordRender?.unload();this.recordRender=undefined;
 }
 readyToRender(){return Promise.all([this.captureInput?.readyToRender(),this.inlineEditor?.input.readyToRender()]);}
 closeRefCard(){this.refCard.close();this.taskHoverCard.close();}
 previewProgress(el:HTMLElement,row:RecordEntry,text:string){this.refCard.bind(el,row,row.date+' '+row.time,text);}
 beforeRender(){this.inlinePrev=undefined;this.refCard.close();this.taskHoverCard.close();this.recordTasksAbort?.abort();this.recordTasksAbort=undefined;this.captureInput?.beforeRender();this.inlineEditor?.input.beforeRender();}
 restoreInputFocus(){if(this.captureInput){if(this.shell.contentEl.contains(this.captureInput.inputEl)||this.composeModal?.contentEl.contains(this.captureInput.inputEl))this.captureInput.restoreFocus();else this.captureInput.inputEl.blur();}if(this.inlineEditor&&this.shell.contentEl.contains(this.inlineEditor.el))this.inlineEditor.input.restoreFocus();}
 captureState(){return {text:this.captureText,attachments:this.captureInput?.attachmentPaths??this.captureAttachments};}
 async restoreCaptureState(value:unknown){
  const state=recordDraftState(value);await this.captureInput?.readyToRender();this.captureText=state.text;this.captureAttachments=state.attachments;this.captureExpanded=!!state.text;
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
    title:draftTitle(this.plugin.data.sanitize(row.text,row.path).text),
    note:'来源：'+citation.link,source:row.date+' '+row.time.slice(0,5),
    ...(focused===undefined?{}:{focused})
   };
   if(full){
    if(!citation.exact)draft.hint=AMBIGUOUS_CITATION;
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
   this.captureText='';
   this.captureAttachments=[];
   this.captureError='';
   this.captureMessage='';
   this.captureExpanded=false;
   if(this.captureInput){
    this.captureInput.value='';
    this.captureInput.restoreAttachments([]);
   }
   this.syncCaptureExpanded();
   this.syncCaptureSubmit();
   this.clearSaveLayout();
   this.plugin.app.workspace.requestSaveLayout();
  }
 }
 private async expandCapture(){
  if(this.composeModal){this.composeModal.close();return;}
  if(this.captureExpanding||!this.captureInput)return;
  this.captureExpanding=true;
  try{
   await this.captureInput.readyToRender();const capture=this.shell.contentEl.querySelector<HTMLElement>('.wb-capture');if(!capture)return;
   const toggle=capture.querySelector<HTMLButtonElement>('[data-wb-focus="capture-expand"]');
   const selection=this.captureInput.selection;this.captureInput.beforeRender();
   this.composeModal=new RecordComposeModal(this.plugin,capture,this.captureInput,()=>{this.composeModal=undefined;const current=this.shell.contentEl.querySelector<HTMLButtonElement>('[data-wb-focus="capture-expand"]');if(current)syncExpandButton(current,false);this.clearSaveLayout();this.plugin.app.workspace.requestSaveLayout();},selection,popSelection=>void this.openCaptureInStudio(popSelection));
   if(toggle)syncExpandButton(toggle,true);this.composeModal.open();if(!this.plugin.recordPrivacy)this.captureInput.restoreFocus();
  }finally{this.captureExpanding=false;}
 }
 captureDraft(){return this.draft??(this.draft=new CaptureDraft(this.plugin.capture));}
 clearCaptureTimer(){window.clearTimeout(this.captureTimer);this.captureTimer=undefined;}
 syncCaptureTimer(){
  if(!this.captureMessage||this.captureError){this.clearCaptureTimer();return;}
  if(this.captureTimer===undefined)this.captureTimer=window.setTimeout(()=>{this.captureTimer=undefined;this.captureMessage='';const status=this.captureRoot().querySelector<HTMLElement>('.wb-capture-status');if(status&&!this.captureError){status.textContent=modKey()+' + Enter';status.classList.remove('is-ok');status.removeAttribute('aria-label');}},CAPTURE_FLASH);
 }
 async capture(submit:HTMLButtonElement){
  const draft=this.captureDraft();if(draft.busy||this.captureInput?.isComposing)return;
  if(!this.captureText.trim()){this.captureError='先输入要记录的内容';this.captureMessage='';await this.shell.render();return;}
  const content=this.captureText;const target=draft.target;
  draft.input=content;submit.disabled=true;this.captureInput?.setDisabled(true);const ok=await draft.submit();draft.input='';
   if(ok){
    this.receiptFlash.clear();
    const heading=this.plugin.records.sectionHeading();
    if(target){
     this.plugin.records.markDirty(target.path);
     const [saved]=scanRecords('## '+heading+'\n'+composeRecord(content,'00:00')+'\n',target.path,'',heading);
     if(saved){this.createdRecord={target,text:saved.text};this.receiptFlash.set('created');}
    }
   if(this.shell.phone())this.captureExpanded=false;
   this.clearCaptureTimer();this.captureText='';this.captureAttachments=[];if(this.captureInput)this.captureInput.value='';this.clearSaveLayout();this.plugin.app.workspace.requestSaveLayout();this.captureError='';this.captureMessage='已记录';
   const undoWrite=draft.undo;const writtenPath=target?.path;
   this.rememberRecordUndo(undoWrite?async()=>{await undoWrite();if(writtenPath)this.plugin.records.markDirty(writtenPath);}:undefined,'已写入今日日记');
  }else{this.clearCaptureTimer();this.captureMessage='';this.captureError=draft.error instanceof RecordTimeError?draft.error.message+'，输入已保留。':draft.error?.code==='conflict'?'正本或目标已变化，输入已保留。':'写入或配置不可用，输入已保留。';}
  this.session.announce(this.captureError||this.captureMessage);
  await this.shell.render();
  if(!ok||!this.shell.phone()||this.composeModal)this.captureRoot().querySelector<HTMLElement>('[data-wb-focus="capture-input"]')?.focus();
 }
 grow(input:HTMLElement){const max=240;input.classList.add('wb-auto-grow','wb-auto-measure');const height=Math.min(Math.max(62,(input.scrollHeight||0)+2),max);input.classList.remove('wb-auto-measure');input.classList.toggle('is-overflow',(input.scrollHeight||0)+2>max);input.setCssProps({'--wb-auto-h':height+'px'});}
 private syncCaptureSubmit(){
  const submit=this.captureRoot().querySelector<HTMLButtonElement>('[data-wb-focus="capture-submit"]');if(!submit)return;
  const draft=this.captureDraft();submit.disabled=!this.captureText.trim()||!!draft.error||!draft.target||draft.busy;
 }
 private syncCaptureExpanded(){this.shell.contentEl.querySelector<HTMLElement>('.wb-capture')?.classList.toggle('is-focused',this.captureExpanded);}
 filterByTag(tag:string){
  const normalized=normalizeTag(tag);
  if(!normalized)return;
  this.recordTags=this.recordTags.includes(normalized)?this.recordTags.filter(value=>value!==normalized):[...this.recordTags,normalized];
  this.refreshTopics();
 }
 private refreshTopics(){
  this.recordLimit=RECORD_PAGE;
  this.rememberRecordView();
  void this.shell.render();
 }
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
   annotate:(row,onSaved)=>this.annotateFrom(row,onSaved),
   annotateHighlight:(item,onSaved)=>void this.annotateHighlightFrom(item,onSaved),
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
    const entry=modalUndos.pop();
    if(!entry)throw Error('没有可撤销的操作。');
    this.session.removeUndo(entry);
    try{await entry.run();this.session.flash('已撤销');this.session.announce('已撤销');}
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
 distillRecords(rows:readonly RecordEntry[],onSaved?:(path:string)=>void){
  if(!rows.length)return;
  new RecordDistillModal(this.plugin,rows,{
   onDistilled:res=>{
    this.session.recordSelecting=undefined;
    this.rememberRecordUndo(res.undo,this.plugin.recordPrivacy?'已沉淀到笔记':'已沉淀到 '+res.path.replace(/\.md$/i,''));
    onSaved?.(res.path);
    void this.shell.render();
   }
  }).open();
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
   tagSelected:tag=>this.filterByTag(tag),
   noteSelected:path=>{
    if(!this.plugin.data.allowed(path))return;
    this.recordNote=this.recordNote===path?undefined:path;
    this.refreshTopics();
   },
   starredToggled:()=>{
    this.recordStarred=!this.recordStarred;
    this.refreshTopics();
   },
   linkSelected:kind=>{
    this.recordLink=kind;
    this.refreshTopics();
   },
   filterSelected:filter=>this.applySavedFilter(filter),
   save:name=>this.saveFilter(name),
   remove:name=>this.removeFilter(name)
  });
 }
 private linkFilterLabel(kind:RecordLinkFilter):string {
  return this.plugin.t(kind==='web'?'recordLinkWeb':kind==='wiki'?'recordLinkWiki':'recordLinkAny');
 }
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
  const next={name,text:this.recordText,tags:[...this.recordTags],range:this.recordRange,date:this.recordDate,note,...(this.recordStarred?{starred:true}:{}),...(this.recordLink?{link:this.recordLink}:{})};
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
 async renderRecords(page:HTMLElement,records:RecordSnapshot|undefined,today:string,now:Date,draft:CaptureDraft,current:()=>boolean){
  if(!current())return;
  this.pruneRecordMarkup();
  const allRecords=(records?.items??[]).filter(record=>this.plugin.data.allowed(record.path));
  if(this.recordNote&&!this.plugin.data.allowed(this.recordNote))this.recordNote=undefined;
  const column=node('section',page,'wb-records-col');
  const phone=this.shell.phone();
  const compose=phone?node('div',column,'wb-phone-compose'):column;
  this.renderCapture(compose,draft);
  if(phone)this.shell.renderDaily(compose,now,today,records);
  const tools=node('div',column,'wb-record-tools');
  const searchBox=node('div',tools,'wb-search-box');
  icon(searchBox,'search');
  const search=node('input',searchBox,'wb-search wb-record-search');search.type='search';search.placeholder='搜索记录、标签或双链…';search.setAttribute('aria-label','搜索记录');search.value=this.recordText;search.dataset.wbFocus='records-search';
  if(phone){
   searchBox.classList.toggle('is-open',!!this.recordText||this.session.pendingFocus==='records-search');
   search.enterKeyHint='search';
   search.addEventListener('blur',()=>{if(!this.recordText)searchBox.classList.remove('is-open');});
  }
  const clearSearch=button(searchBox,'',()=>{this.recordText='';this.recordLimit=RECORD_PAGE;this.rememberRecordView();this.session.pendingFocus='records-search';void this.shell.render();},'wb-search-clear');icon(clearSearch,'x');clearSearch.hidden=!this.recordText;clearSearch.setAttribute('aria-label','清除搜索');
  search.addEventListener('input',()=>{this.recordText=search.value;clearSearch.hidden=!search.value;this.recordLimit=RECORD_PAGE;this.rememberRecordView();this.shell.scheduleSearchRender();});
  search.addEventListener('keydown',event=>{if(event.key!=='Escape'||event.isComposing)return;event.preventDefault();if(this.recordText){this.recordText='';clearSearch.hidden=true;this.recordLimit=RECORD_PAGE;this.rememberRecordView();void this.shell.render();}else search.blur();});
  const rangeLabel=this.recordRange==='day'&&this.recordDate?this.recordDate.slice(5):RECORD_RANGE_LABELS[this.recordRange];
  const rangeBtn=button(tools,'',()=>{
   const menu=new Menu();
   for(const value of RECORD_RANGES){menu.addItem(item=>item.setTitle(RECORD_RANGE_LABELS[value]).setChecked(this.recordRange===value).onClick(()=>{this.recordRange=value;this.recordDate=undefined;this.recordLimit=RECORD_PAGE;this.rememberRecordView();void this.shell.render();}));}
   showMenuAt(rangeBtn,menu);
  },'wb-pill-trigger wb-record-range'+(this.recordRange!=='all'?' is-filtered':''));
  node('span',rangeBtn,'',rangeLabel);icon(rangeBtn,'chevron-down');rangeBtn.dataset.wbFocus='records-range';rangeBtn.setAttribute('aria-label','时间范围：'+rangeLabel);rangeBtn.setAttribute('aria-haspopup','menu');
  const calendarCounts=countRecordDates(allRecords);
  const calendarToggle=button(tools,'',()=>{if(this.calendarOpen)this.closeCalendar();else this.openCalendar();},'wb-pill-trigger wb-icon-button wb-record-calendar'+(this.recordRange==='day'?' is-filtered':''));
  calendarToggle.dataset.wbFocus='records-calendar';calendarToggle.setAttribute('aria-haspopup','dialog');icon(calendarToggle,'calendar');
  calendarToggle.setAttribute('aria-expanded',String(this.calendarOpen));calendarToggle.setAttribute('aria-label',this.calendarOpen?'关闭记录日历':'打开记录日历');
  const review=button(tools,'',()=>this.openReview(),'wb-pill-trigger wb-record-review-button');
  icon(review,'history');node('span',review,'wb-review-btn-label','回顾');
  review.dataset.wbFocus='records-review';review.setAttribute('aria-haspopup','dialog');review.setAttribute('aria-label','回顾');
  const linkActive=!!this.recordLink;
  if(!phone){
   const linkBtn=button(tools,'',()=>{
    this.recordLink=this.recordLink?undefined:'web';
    this.session.pendingFocus='records-link';
    this.refreshTopics();
   },'wb-pill-trigger wb-icon-button wb-record-link-filter'+(linkActive?' is-filtered':''));
   icon(linkBtn,'link');
   const linkTip=this.recordLink?this.linkFilterLabel(this.recordLink)+'（点击取消）':this.plugin.t('recordLinkToggle');
   linkBtn.setAttribute('aria-label',linkTip);setTooltip(linkBtn,linkTip);
   linkBtn.setAttribute('aria-pressed',String(linkActive));linkBtn.dataset.wbFocus='records-link';
  }
  const topicsActive=this.recordTags.length>0||!!this.recordNote||this.recordStarred||(phone&&linkActive);
  const topics=button(tools,'',()=>void this.openTopics(topics,allRecords),'wb-pill-trigger wb-icon-button wb-record-topics'+(topicsActive?' is-filtered':''));
  icon(topics,phone?'sliders-horizontal':'hash');topics.setAttribute('aria-label',phone?'筛选标签、笔记、星标或链接':'主题标签与常用筛选器');
  topics.setAttribute('aria-haspopup','dialog');topics.setAttribute('aria-expanded',String(this.topicsPopover.open));topics.dataset.wbFocus='records-topics';
  const selectActive=!!this.session.recordSelecting;
  const selectBtn=button(tools,'',()=>{
   this.session.recordSelecting=selectActive?undefined:new Set();
   void this.shell.render();
  },'wb-pill-trigger wb-icon-button wb-record-select-toggle'+(selectActive?' is-filtered':''));
  icon(selectBtn,'check-square');setTooltip(selectBtn,selectActive?'退出多选合成':'多选记录合成笔记');selectBtn.setAttribute('aria-pressed',String(selectActive));selectBtn.dataset.wbFocus='records-select';
  if(this.calendarOpen){
   this.renderCalendar(tools,calendarCounts,today);
   if(this.calendarFocusPending){this.calendarFocusPending=false;tools.querySelector<HTMLElement>('.wb-calendar-day[tabindex="0"]')?.focus({preventScroll:true});}
  }

  const chips=node('div',column,'wb-filter-chips');
  if(this.recordLink){
   const currentLink=this.recordLink;
   const group=node('span',chips,'wb-filter-chip-group');
   const switchBtn=button(group,'',()=>{
    const menu=new Menu();
    for(const mode of ['web','wiki','any'] as const){
     menu.addItem(item=>item.setTitle(this.linkFilterLabel(mode)).setChecked(currentLink===mode).onClick(()=>{
      if(this.recordLink===mode)return;
      this.recordLink=mode;
      this.session.pendingFocus='records-link-chip';
      this.refreshTopics();
     }));
    }
    menu.addSeparator();
    menu.addItem(item=>item.setTitle(this.plugin.t('recordLinkClear')).setIcon('x').onClick(()=>{
     this.recordLink=undefined;
     this.session.pendingFocus=phone?'records-topics':'records-link';
     this.refreshTopics();
    }));
    showMenuAt(switchBtn,menu);
   },'wb-filter-chip wb-filter-chip-main');
   icon(switchBtn,'link');
   node('span',switchBtn,'',this.linkFilterLabel(currentLink));
   icon(switchBtn,'chevron-down');
   switchBtn.dataset.wbFocus='records-link-chip';
   switchBtn.setAttribute('aria-haspopup','menu');
   switchBtn.setAttribute('aria-label','切换链接筛选类型：'+this.linkFilterLabel(currentLink));
   const clearLink=button(group,'',()=>{
    this.recordLink=undefined;
    this.session.pendingFocus=phone?'records-topics':'records-link';
    this.refreshTopics();
   },'wb-filter-chip wb-filter-chip-clear');
   icon(clearLink,'x');
   clearLink.setAttribute('aria-label',this.plugin.t('recordLinkClear'));
  }
  if(this.recordStarred){
   const chip=button(chips,'',()=>{this.recordStarred=false;this.refreshTopics();},'wb-filter-chip');
   icon(chip,'star');node('span',chip,'',this.plugin.t('starredOnly'));icon(chip,'x');chip.setAttribute('aria-label','清除仅星标筛选');
  }
  for(const tag of this.recordTags){
   const chip=button(chips,'',()=>{
    this.session.pendingFocus='records-topics';
    this.filterByTag(tag);
   },'wb-filter-chip');
   node('span',chip,'',tag);icon(chip,'x');chip.setAttribute('aria-label','清除标签筛选 '+tag);
  }
  if(this.recordNote){
   const note=this.recordNote;
   const label=note.split('/').pop()!.replace(/\.md$/i,'');
   const chip=button(chips,'',()=>{
    this.recordNote=undefined;
    this.session.pendingFocus='records-topics';
    this.refreshTopics();
   },'wb-filter-chip');
   node('span',chip,'','提及 '+label);icon(chip,'x');chip.setAttribute('aria-label','清除提及筛选 '+label);
  }
  if(this.recordRange==='day'&&this.recordDate){
   const chip=button(chips,'',()=>{this.recordRange='all';this.recordDate=undefined;if(this.session.daySlice)this.session.daySlice=undefined;this.rememberRecordView();void this.shell.render();},'wb-filter-chip');
   node('span',chip,'','日期：'+this.recordDate.slice(5));icon(chip,'x');chip.setAttribute('aria-label','退出指定日期视图');
  }

  if(this.recordError)this.renderRecordError(column,records);
  else if(records?.failures){const warn=node('div',column,'wb-record-error');node('p',warn,'wb-warning',`${records.failures} 份日记暂时读取失败，当前记录可能不完整。`);button(warn,'重试读取',()=>{this.retryRecords();},'wb-text-button');}
  const box=node('section',column,'wb-records');
  if(!records){if(this.inlineEditor)this.inlineEditor.mount(box);this.recordOrder=[];this.recordShown=[];return;}
  const weekStart=calendarDate(calendarShiftParts(now,-6));const monthStart=calendarDate(calendarShiftParts(now,-29));
  const query=this.recordText.trim().toLocaleLowerCase();
  const queryTag=query.startsWith('#')?normalizeTag(query):'';
  const tags=queryTag?[...this.recordTags,queryTag]:this.recordTags;
  const noteFilter=this.recordNote;
  if(noteFilter)await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
  if(!current())return;
  const items=allRecords.filter(record=>{
   if(!recordInRange(record,this.recordRange,this.recordDate,today,weekStart,monthStart))return false;
   if(this.recordStarred&&!record.starred)return false;
   if(this.recordLink&&!matchesRecordLinkFilter(record.text,this.recordLink))return false;
   if(tags.length){
    const recordTags=markdownTags(record.text);
    if(!tags.every(tag=>hasTag(recordTags,tag)))return false;
   }
   if(noteFilter&&!recordMentionPaths(record,this.plugin.data).includes(noteFilter))return false;
   if(query&&!queryTag&&!this.plugin.data.sanitize(record.text,record.path).text.toLocaleLowerCase().includes(query))return false;
   return true;
  });
  if(this.recordSortOrder==='asc')items.reverse();
  if(this.recordNote){
   const thread=node('div',column,'wb-thread-bar');
   box.before(thread);
   const noteName=this.recordNote.replace(/\.md$/i,'').split('/').pop()||this.recordNote;
   const left=node('div',thread,'wb-thread-info');
   icon(left,'book-open');
   node('strong',left,'wb-thread-title',noteName);
   node('span',left,'wb-hint',items.length+' 条跨天记录');
   const right=node('div',thread,'wb-thread-actions');
   const orderBtn=button(right,this.plugin.t(this.recordSortOrder==='asc'?'threadOrderAsc':'threadOrderDesc'),()=>{
    this.recordSortOrder=this.recordSortOrder==='asc'?'desc':'asc';
    this.rememberRecordView();
    void this.shell.render();
   },'wb-text-button');
   orderBtn.dataset.wbFocus='records-thread-order';
   button(right,'打开笔记',()=>{void this.plugin.openTarget({kind:'note',path:this.recordNote!});},'wb-text-button');
   if(items.length){
    const synth=button(right,'合成/沉淀',()=>this.distillRecords(items),'wb-review-pill');
    synth.dataset.wbFocus='records-thread-distill';
   }
  }
  if(this.session.recordSelecting){
   const selectedRows=items.filter(row=>this.session.recordSelecting!.has(recordId(row)));
   const bar=node('div',column,'wb-record-batch-bar');
   box.before(bar);
   node('span',bar,'wb-hint','已选 '+selectedRows.length+' 条记录');
   const actions=node('div',bar,'wb-thread-actions');
   button(actions,'全选当前',()=>{for(const r of items.slice(0,this.recordLimit))this.session.recordSelecting!.add(recordId(r));void this.shell.render();},'wb-text-button');
   const synth=button(actions,'合成笔记（'+selectedRows.length+'）',()=>this.distillRecords(selectedRows),'wb-primary');
   synth.disabled=!selectedRows.length;
   synth.dataset.wbFocus='records-batch-distill';
   button(actions,'退出多选',()=>{this.session.recordSelecting=undefined;void this.shell.render();},'wb-text-button');
  }
  const shown=items.slice(0,this.recordLimit);this.recordOrder=shown.map(recordKey);this.recordShown=shown;
  if(this.inlineEditor&&!shown.some(row=>this.isInlineRow(row)))this.inlineEditor.mount(box);
  const receipt=this.createdRecord;
  if(receipt){
   const exists=allRecords.some(row=>row.path===receipt.target.path&&row.text===receipt.text);
   const visible=shown.some(row=>row.path===receipt.target.path&&row.text===receipt.text);
   if(!exists||visible){this.receiptFlash.clear();}
   else{
    const notice=node('div',column,'wb-create-receipt wb-record-receipt');box.before(notice);
    notice.setAttribute('role','status');node('span',notice,'','已记录，当前条件下不可见。');
    const show=button(notice,'查看记录',()=>this.showCreatedRecord(receipt),'wb-text-button');show.dataset.wbFocus='records-show-created';
    button(notice,'关闭',()=>this.receiptFlash.clear(),'wb-text-button');
   }
  }
  if(allRecords.length)await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
  if(!current())return;
  const dayCounts=new Map<string,number>();for(const record of items)dayCounts.set(record.date,(dayCounts.get(record.date)||0)+1);
  const annotationIndex=new Map<string,RecordEntry[]>();const annotationLinks=new Map<string,{file:string;anchor:string}>();const annotationMissing=new Set<string>();const annotationSource=new Map<string,RecordEntry>();const noteAnnotations=new Map<string,NoteAnnotation>();
  const sourcesByFull=new Map<string,RecordEntry[]>();
  const sourcesByShort=new Map<string,RecordEntry[]>();
  for(const record of allRecords){
   const base=record.path.replace(/\.md$/i,'');
   const slash=base.lastIndexOf('/');
   const short=slash<0?base:base.slice(slash+1);
   const fullKey=base+'#'+record.heading;
   const fullList=sourcesByFull.get(fullKey);if(fullList)fullList.push(record);else sourcesByFull.set(fullKey,[record]);
   const shortKey=short+'#'+record.heading;
   const shortList=sourcesByShort.get(shortKey);if(shortList)shortList.push(record);else sourcesByShort.set(shortKey,[record]);
  }
  const isDaily=(p:string)=>this.plugin.workbench.isDaily(p);
  for(const record of allRecords){
   const noteAnn=parseNoteAnnotation(record,this.plugin.data,isDaily);
   if(noteAnn){noteAnnotations.set(recordKey(record),noteAnn);continue;}
   const link=parseAnnotationLink(record.text);if(!link)continue;
   annotationLinks.set(recordKey(record),link);
   const target=link.file.replace(/\.md$/i,'');
   const sources=(target.includes('/')?sourcesByFull:sourcesByShort).get(target+'#'+link.anchor)??[];
   if(!sources.length){annotationMissing.add(recordKey(record));continue;}
   annotationSource.set(recordKey(record),sources[0]);
   for(const source of sources){const key=source.path+'#'+source.heading;const list=annotationIndex.get(key);if(list)list.push(record);else annotationIndex.set(key,[record]);}
  }
  const recordMeta={today,annotationIndex,annotationLinks,annotationMissing,annotationSource,noteAnnotations};
  const groups=new Map<string,RecordEntry[]>();for(const record of shown){const group=groups.get(record.date);if(group)group.push(record);else groups.set(record.date,[record]);}
  const component=new Component();component.load();this.recordRender=component;
  this.recordTasksAbort?.abort();
  this.recordTasksAbort=new AbortController();
  const renderDay=async(date:string,rows:RecordEntry[])=>{
   if(!current()||this.recordRender!==component)return;
   const group=node('section',box,'wb-day');const head=node('header',group,'wb-day-head');
   const h3=node('h3',head);const parts=dayParts(date,today,now);
   if(parts.rel){h3.append(parts.rel);node('span',h3,'wb-day-sub',parts.sub);}else h3.textContent=parts.sub;
   node('span',head,'wb-day-count',`${dayCounts.get(date)||0} 条`);
   const list=node('div',group,'wb-day-list');
   for(const row of rows){await this.renderRecord(list,row,component,recordMeta);if(!current()||this.recordRender!==component)return;}
  };
  const leadDate=this.recordRange==='day'&&this.recordDate?this.recordDate:today;
  if(groups.has(leadDate)||this.recordRange==='day')await renderDay(leadDate,groups.get(leadDate)||[]);
  if(!current()||this.recordRender!==component)return;
  if(!items.length){
   const empty=node('div',box,'wb-empty');icon(empty,records.items.length?'search':'leaf');node('p',empty,'',!records.items.length?'还没有记录。此刻想到什么，就先记下来。':'没有符合筛选条件的记录。');
   const actions=node('div',empty,'wb-empty-actions');
   if(query||this.recordTags.length||this.recordNote||this.recordStarred||this.recordLink||this.recordRange!=='all')button(actions,'清除全部条件',()=>{this.clearRecordFilters();void this.shell.render();},'wb-text-button');
  }
  else for(const [date,rows] of groups)if(date!==leadDate){await renderDay(date,rows);if(!current()||this.recordRender!==component)return;}
  if(items.length>shown.length){const more=button(box,'',()=>{this.recordLimit+=RECORD_PAGE;this.rememberRecordView();void this.shell.render();},'wb-load-more');more.dataset.wbFocus='records-more';node('span',more,'',`继续加载 · 已显示 ${shown.length} / ${items.length}`);icon(more,'chevron-down');}
 }
 private calendarMode:'days'|'months'='days';
 private calendarYear?:number;
 private openCalendar(){this.topicsPopover.close(false);this.calendarOpen=true;this.calendarFocusPending=true;this.calendarMonth=undefined;this.calendarMode='days';this.calendarYear=undefined;this.session.pendingFocus='records-calendar-day';void this.shell.render();}
 private closeCalendar(focusToggle=false){
  if(!this.calendarOpen)return;
  this.calendarOpen=false;this.calendarFocusPending=false;this.calendarMonth=undefined;this.calendarMode='days';this.calendarYear=undefined;
  this.calendarDismiss?.();this.calendarDismiss=undefined;
  const tools=this.shell.contentEl.querySelector<HTMLElement>('.wb-record-tools');
  tools?.querySelector('.wb-calendar-popup')?.remove();
  const toggle=tools?.querySelector<HTMLButtonElement>('.wb-record-calendar');
  if(toggle){toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','打开记录日历');}
  if(focusToggle)toggle?.focus();
 }
 private clearRecordFilters(){this.recordText='';this.recordTags=[];this.recordNote=undefined;this.recordStarred=false;this.recordLink=undefined;this.recordSortOrder='desc';this.recordRange='all';this.recordDate=undefined;this.recordLimit=RECORD_PAGE;this.rememberRecordView();}
 toggleTodayRange(){
  this.recordRange=this.recordRange==='today'?'all':'today';
  this.recordDate=undefined;
  this.recordLimit=RECORD_PAGE;
  this.rememberRecordView();
 }
 private jumpToDate(date:string){
  const same=this.recordRange==='day'&&this.recordDate===date;
  this.recordRange=same?'all':'day';this.recordDate=same?undefined:date;this.recordLimit=RECORD_PAGE;
  this.closeCalendar();this.rememberRecordView();this.session.pendingFocus='records-calendar';void this.shell.render();
 }
 private renderCalendar(host:HTMLElement,counts:Map<string,number>,today:string,focusedDate?:string){
  this.calendarDismiss?.();this.calendarDismiss=undefined;
  host.querySelector('.wb-calendar-popup')?.remove();
  const month=this.calendarMonth??(this.recordRange==='day'&&this.recordDate?this.recordDate.slice(0,7):today.slice(0,7));
  const [year,monthNumber]=[+month.slice(0,4),+month.slice(5,7)];
  if(this.calendarYear===undefined)this.calendarYear=year;
  const popup=node('div',host,'wb-calendar-popup');popup.setAttribute('role','dialog');popup.setAttribute('aria-modal','true');popup.setAttribute('aria-label','记录日历');popup.setAttribute('popover','manual');popup.tabIndex=-1;
  const head=node('div',popup,'wb-calendar-head');
  if(this.calendarMode==='days'){
   const previous=button(head,'',()=>{this.calendarMonth=shiftMonth(month,-1);this.calendarYear=+this.calendarMonth.slice(0,4);this.renderCalendar(host,counts,today);host.querySelector<HTMLButtonElement>('[aria-label="上个月"]')?.focus();},'wb-icon-button wb-calendar-nav');icon(previous,'chevron-left');previous.setAttribute('aria-label','上个月');
   const ym=button(head,'',()=>{this.calendarMode='months';this.calendarYear=year;this.renderCalendar(host,counts,today);host.querySelector<HTMLButtonElement>('.wb-calendar-ym')?.focus();},'wb-calendar-ym');
   node('span',ym,'wb-calendar-title',year+'年'+monthNumber+'月');icon(ym,'chevron-down');ym.setAttribute('aria-label','切换年份和月份');
   const next=button(head,'',()=>{this.calendarMonth=shiftMonth(month,1);this.calendarYear=+this.calendarMonth.slice(0,4);this.renderCalendar(host,counts,today);host.querySelector<HTMLButtonElement>('[aria-label="下个月"]')?.focus();},'wb-icon-button wb-calendar-nav');icon(next,'chevron-right');next.setAttribute('aria-label','下个月');
   const back=button(head,'回到本月',()=>{this.calendarMonth=today.slice(0,7);this.calendarYear=+today.slice(0,4);this.renderCalendar(host,counts,today);host.querySelector<HTMLButtonElement>('[aria-label="回到本月"]')?.focus();},'wb-text-button wb-calendar-today');back.setAttribute('aria-label','回到本月');
   const grid=node('div',popup,'wb-calendar-grid');
   for(const name of '一二三四五六日')node('span',grid,'wb-calendar-weekday',name);
   const cells=calendarGrid(year,monthNumber);
   const selected=this.recordRange==='day'?this.recordDate:undefined;
   const focusDate=focusedDate??(cells.some(cell=>cell.date===selected)?selected:cells.some(cell=>cell.date===today)?today:month+'-01');
   for(const cell of cells){
    const count=counts.get(cell.date)||0;
    const label=+cell.date.slice(5,7)+'月'+(+cell.date.slice(8))+'日'+(count?'，'+count+' 条记录':'，无记录');
    const heat=heatLevel(count);
    const day=button(grid,'',()=>this.jumpToDate(cell.date),'wb-calendar-day'+(heat?' '+heat:''));
    day.textContent=String(+cell.date.slice(8));day.setAttribute('aria-label',label);day.dataset.date=cell.date;day.tabIndex=cell.date===focusDate?0:-1;
    if(cell.date===focusDate)day.dataset.wbFocus='records-calendar-day';
    day.setAttribute('aria-pressed',String(cell.date===selected));
    if(cell.outside)day.classList.add('is-outside');
    if(cell.date===today){day.classList.add('is-today');day.setAttribute('aria-current','date');}
    if(this.recordRange==='day'&&this.recordDate===cell.date)day.classList.add('is-active');
    day.addEventListener('dragover',event=>{
     const types=Array.from(event.dataTransfer?.types??[]);
     if(!types.includes('application/x-wb-task')&&this.session.crossDrag?.kind!=='task')return;
     event.preventDefault();day.classList.add('is-drop-target');
    });
    day.addEventListener('dragleave',()=>day.classList.remove('is-drop-target'));
    day.addEventListener('drop',event=>{
     day.classList.remove('is-drop-target');
     const taskId=event.dataTransfer?.getData('application/x-wb-task')||(this.session.crossDrag?.kind==='task'?this.session.crossDrag.id:'');
     if(!taskId||!this.shell.rescheduleTaskById)return;
     event.preventDefault();this.session.crossDrag=undefined;
     void this.shell.rescheduleTaskById(taskId,cell.date);
    });
   }
   grid.addEventListener('keydown',event=>{
    if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
    const current=event.target as HTMLElement;const date=current.dataset.date;if(!date)return;
    if(event.key==='PageUp'||event.key==='PageDown'){
     event.preventDefault();event.stopPropagation();
     const step=(event.key==='PageUp'?-1:1)*(event.shiftKey?12:1);
     const nextMonth=shiftMonth(date.slice(0,7),step);
     const maxDay=new Date(Date.UTC(+nextMonth.slice(0,4),+nextMonth.slice(5,7),0)).getUTCDate();
     const target=nextMonth+'-'+String(Math.min(+date.slice(8),maxDay)).padStart(2,'0');
     this.calendarMonth=nextMonth;this.calendarYear=+nextMonth.slice(0,4);this.renderCalendar(host,counts,today,target);host.querySelector<HTMLElement>('.wb-calendar-day[tabindex="0"]')?.focus({preventScroll:true});
     return;
    }
    if(event.shiftKey)return;
    const index=cells.findIndex(cell=>cell.date===date);
    const delta=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:event.key==='ArrowUp'?-7:event.key==='ArrowDown'?7:event.key==='Home'?-(index%7):event.key==='End'?6-index%7:undefined;
    if(delta===undefined)return;event.preventDefault();event.stopPropagation();
    const [y,m,d]=date.split('-').map(Number);const target=new Date(Date.UTC(y,m-1,d+delta,12)).toISOString().slice(0,10);
    const match=grid.querySelector<HTMLButtonElement>('[data-date="'+target+'"]');
    if(match){for(const day of Array.from(grid.querySelectorAll<HTMLElement>('.wb-calendar-day')))day.tabIndex=day===match?0:-1;match.focus({preventScroll:true});}
    else{this.calendarMonth=target.slice(0,7);this.calendarYear=+target.slice(0,4);this.renderCalendar(host,counts,today,target);host.querySelector<HTMLElement>('.wb-calendar-day[tabindex="0"]')?.focus({preventScroll:true});}
   });
  }else{
   const activeYear=this.calendarYear;
   const prevYear=button(head,'',()=>{this.calendarYear=activeYear-1;this.renderCalendar(host,counts,today);host.querySelector<HTMLButtonElement>('[aria-label="上一年"]')?.focus();},'wb-icon-button wb-calendar-nav');icon(prevYear,'chevron-left');prevYear.setAttribute('aria-label','上一年');
   const ym=button(head,'',()=>{this.calendarMode='days';this.renderCalendar(host,counts,today);host.querySelector<HTMLButtonElement>('.wb-calendar-ym')?.focus();},'wb-calendar-ym is-open');
   node('span',ym,'wb-calendar-title',activeYear+'年');icon(ym,'chevron-up');ym.setAttribute('aria-label','返回日期网格');
   const nextYear=button(head,'',()=>{this.calendarYear=activeYear+1;this.renderCalendar(host,counts,today);host.querySelector<HTMLButtonElement>('[aria-label="下一年"]')?.focus();},'wb-icon-button wb-calendar-nav');icon(nextYear,'chevron-right');nextYear.setAttribute('aria-label','下一年');
   const thisYear=button(head,'今年',()=>{this.calendarYear=+today.slice(0,4);this.renderCalendar(host,counts,today);},'wb-text-button wb-calendar-today');thisYear.setAttribute('aria-label','回到今年');
   const months=node('div',popup,'wb-calendar-months');months.setAttribute('role','group');months.setAttribute('aria-label',activeYear+'年月份');
   const monthCounts=new Map<string,number>();
   for(const [d,c] of counts)monthCounts.set(d.slice(0,7),(monthCounts.get(d.slice(0,7))??0)+c);
   const todayMonth=today.slice(0,7);
   for(let m=1;m<=12;m++){
    const key=activeYear+'-'+String(m).padStart(2,'0');
    const c=monthCounts.get(key)??0;
    const cell=button(months,'',()=>{this.calendarMonth=key;this.calendarMode='days';this.renderCalendar(host,counts,today,key===todayMonth?today:key+'-01');host.querySelector<HTMLElement>('.wb-calendar-day[tabindex="0"]')?.focus({preventScroll:true});},'wb-calendar-month'+(key===month?' is-active':'')+(key===todayMonth?' is-today':'')+(c?' has-note':''));
    node('span',cell,'',m+'月');
    if(c){const dot=node('i',cell,'wb-daily-dot');dot.setAttribute('aria-hidden','true');}
    cell.dataset.month=key;cell.setAttribute('aria-label',`${activeYear}年${m}月${c?'，'+c+' 条记录':''}`);
   }
  }
  const legend=node('div',popup,'wb-calendar-legend');node('span',legend,'','记录密度');
  const scale=node('span',legend,'wb-calendar-scale');
  for(const cls of ['','is-heat-1','is-heat-2','is-heat-3','is-heat-4'])node('i',scale,'wb-calendar-swatch'+(cls?' '+cls:''));
  popup.showPopover();
  const doc=host.ownerDocument;const viewport=doc.defaultView!;const gap=8;
  const position=()=>{
   const trigger=host.querySelector<HTMLElement>('.wb-record-calendar');
   if(!trigger)return;
   const anchor=trigger.getBoundingClientRect();const box=popup.getBoundingClientRect();
   popup.style.left=Math.max(gap,Math.min(anchor.right-box.width,viewport.innerWidth-box.width-gap))+'px';
   const below=anchor.bottom+gap;const above=anchor.top-box.height-gap;
   popup.style.top=Math.max(gap,Math.min(below+box.height<=viewport.innerHeight-gap?below:above,viewport.innerHeight-box.height-gap))+'px';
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
  this.calendarDismiss=()=>{observer.disconnect();doc.removeEventListener('pointerdown',dismiss,true);doc.removeEventListener('scroll',scroll,true);viewport.removeEventListener('resize',resize);this.shell.contentEl.removeEventListener('keydown',keydown,true);};
 }
 private async locateRecordRow(snapshot:RecordSnapshot,row:RecordEntry,reset:boolean,token:number){
  if(token!==this.navEpoch)return undefined;
  this.recordText='';this.recordTags=[];this.recordNote=undefined;this.recordLink=undefined;this.recordStarred=false;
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
  const row=matches[0];const changed=!!this.recordText||!!this.recordTags.length||!!this.recordNote||!!this.recordLink||this.recordStarred||this.recordRange!=='all';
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
    notePath:item.path,
    noteName,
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
  }catch(error){
   this.sayFeedback(errorText(error),'error');
  }
 }
 async revealRecord(row:RecordEntry){
  await this.showRecordRow(rows=>{
   const matching=rows.filter(item=>item.path===row.path&&item.heading===row.heading);
   return matching.length>1?matching.filter(item=>item.version===row.version&&item.line===row.line):matching;
  },'目标记录已不存在。');
 }
 renderTaskRecords(host:HTMLElement,related:RelatedRecords,open:(record:RecordEntry)=>void){
  if(!related.sources.length&&!related.progress.length&&!related.missing&&!related.ambiguous)return;
  const section=node('section',host,'wb-insp-section wb-related-records');
  node('div',section,'wb-insp-section-title','关联记录');
  const card=(parent:HTMLElement,record:RecordEntry)=>{
   const stamp=record.date+' '+record.time.slice(0,5);
   const text=this.plugin.data.sanitize(record.text,record.path).text;
   const snippet=recordExcerpt(text.replace(/\r?\n/g,' '))||'记录';
   const entry=button(parent,'',()=>open(record),'wb-related-record');
   entry.dataset.wbFocus='related-'+recordId(record);
   const top=node('span',entry,'wb-related-top');
   node('span',top,'wb-related-time',stamp);
   icon(top,'arrow-up-right');
   node('span',entry,'wb-related-summary',snippet);
   this.refCard.bind(entry,record,stamp,text);
  };
  if(related.sources.length||related.missing||related.ambiguous){
   node('div',section,'wb-related-label','来源记录');
   for(const record of related.sources)card(section,record);
   if(related.missing)node('p',section,'wb-hint','来源记录已不存在');
   if(related.ambiguous)node('p',section,'wb-hint','原日记内有同名时间标题，请打开日记核对。');
  }
  if(related.progress.length){
   node('div',section,'wb-related-label','进展记录');
   for(const record of related.progress.slice(0,5))card(section,record);
   const rest=related.progress.slice(5);
   if(rest.length){
    const details=node('details',section);
    node('summary',details,'wb-related-more','展开全部（'+related.progress.length+' 条）');
    for(const record of rest)card(details,record);
   }
  }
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
  const changed=outOfRange||!!this.recordText||!!this.recordTags.length||!!this.recordNote||!!this.recordLink||this.recordStarred;
  const target=await this.locateRecordRow(snapshot,row,outOfRange,token);
  if(token!==this.navEpoch)return;
  if(target){target.classList.add('wb-record-highlight');window.setTimeout(()=>target.classList.remove('wb-record-highlight'),RECORD_HIGHLIGHT_MS);}
  this.session.announce(changed?'已调整筛选条件，定位到目标记录。':'已定位到目标记录。');
 }
 private renderCapture(list:HTMLElement,draft:CaptureDraft){
  const capture=node('div',list,'wb-capture');
  capture.classList.toggle('is-focused',this.captureExpanded||(this.shell.phone()&&!!(this.captureText||this.captureError)));
  const body=node('div',capture,'wb-capture-body');
  const field=node('div',body,'wb-capture-field');
  if(!this.captureInput){
   this.captureInput=new RecordInput(this.plugin.app,this.plugin.data,field,{label:'快速记录',placeholder:this.shell.phone()?(this.plugin.resolvedLocale()==='zh'?'记点什么…':'Write a note…'):'此刻，想记点什么？（支持 #标签、[[双链、@快捷）',value:this.captureText,onChange:text=>{this.captureText=text;this.captureError='';this.captureMessage='';this.clearCaptureTimer();this.syncCaptureSubmit();this.scheduleSaveLayout();},onSubmit:()=>this.captureRoot().querySelector<HTMLButtonElement>('[data-wb-focus="capture-submit"]')?.click(),onPasteFiles:files=>this.savePastedFiles(files),onUndoWrite:()=>void this.runRecordUndo()});
   this.captureInput.restoreAttachments(this.captureAttachments);
   const input=this.captureInput.inputEl;
   input.addEventListener('focus',()=>{this.captureExpanded=true;this.syncCaptureExpanded();});
   input.addEventListener('blur',()=>{if(!this.captureText.trim()){this.captureExpanded=false;this.syncCaptureExpanded();}});
  }
  else this.captureInput.mount(field);
  const input=this.captureInput.inputEl;input.classList.add('wb-capture-input');input.dataset.wbFocus='capture-input';this.captureInput.value=this.captureText;this.captureInput.setDisabled(draft.busy);
  const bar=node('div',body,'wb-capture-bar');
  const toolGroup=node('div',bar,'wb-capture-tools');
  const tool=(iconName:string,label:string,run:()=>void)=>{const b=button(toolGroup,'',run,'wb-icon-button wb-capture-tool');icon(b,iconName);b.setAttribute('aria-label',label);b.addEventListener('mousedown',event=>event.preventDefault());return b;};
  tool('hash','插入 #标签',()=>this.captureInput?.insertSnippet('#'));
  tool('link','插入 [[双链]]',()=>this.captureInput?.insertSnippet('[['));
  tool('at-sign','插入 @快捷双链',()=>this.captureInput?.insertSnippet('@'));
  if(this.shell.phone()){
   const picker=node('input',toolGroup);picker.type='file';picker.multiple=true;picker.hidden=true;
   picker.addEventListener('change',()=>{
    const files=Array.from(picker.files??[]);picker.value='';
    if(files.length)this.captureInput?.receiveFiles(files);
   });
   tool('paperclip','添加附件',()=>picker.click());
  }
  const expand=button(toolGroup,'',()=>void this.expandCapture(),'wb-icon-button wb-capture-tool wb-capture-expand');expand.dataset.wbFocus='capture-expand';expand.setAttribute('aria-haspopup','dialog');expand.addEventListener('mousedown',event=>event.preventDefault());syncExpandButton(expand,!!this.composeModal);
  const studio=button(toolGroup,'',()=>void this.openCaptureInStudio(this.captureInput?.selection),'wb-icon-button wb-capture-tool wb-capture-studio');icon(studio,'external-link');studio.dataset.wbFocus='capture-studio';studio.setAttribute('aria-label',this.plugin.t('recordStudioOpen'));setTooltip(studio,this.plugin.t('recordStudioOpen'));studio.addEventListener('mousedown',event=>event.preventDefault());

  const right=node('div',bar,'wb-capture-right');
  const statusText=this.captureError||this.captureMessage||modKey()+' + Enter';
  const captureStatus=node('span',right,'wb-capture-status',statusText);captureStatus.classList.toggle('is-error',!!this.captureError);captureStatus.classList.toggle('is-ok',!this.captureError&&!!this.captureMessage);if(this.captureError||this.captureMessage)setTooltip(captureStatus,statusText);
  const submit=button(right,'记录',()=>void this.capture(submit),'wb-primary');submit.dataset.wbFocus='capture-submit';submit.disabled=!this.captureText.trim()||!!draft.error||!draft.target||draft.busy;
  const targetLabel=captureTargetLabel(draft.target);
  if(targetLabel){
   setTooltip(submit,'记录 · '+targetLabel);
   submit.setAttribute('aria-description',targetLabel);
  }
  if(!draft.target)node('p',capture,'wb-capture-dest','目标未配置或不可用：请在设置中允许日记目录。');
  this.composeModal?.mount(capture);
 }
 renderRecordError(parent:HTMLElement,records:RecordSnapshot|undefined){
  const warn=node('div',parent,'wb-record-error');
  node('p',warn,'wb-warning',this.recordError?.text||'记录读取失败，请重试。');
  if(records)node('p',warn,'wb-hint','以下是上次成功读取的记录，可能不完整。');
  button(warn,'重试读取',()=>{this.retryRecords();},'wb-text-button');
  if(this.recordError?.source)button(warn,'设置来源',()=>this.plugin.openSettings(),'wb-text-button');
 }
 retryRecords(){this.plugin.data.invalidate();this.plugin.records.resetIndex();this.recordMarkup.clear();this.session.announce('正在重新读取记录');void this.shell.render();}
 private pruneRecordMarkup(){
  for(const [key,entry] of this.recordMarkup)if(!this.plugin.data.allowed(entry.path))this.recordMarkup.delete(key);
 }
 private rememberRecordMarkup(key:string,path:string,el:HTMLElement){
  this.recordMarkup.set(key,{path,node:el});
  if(this.recordMarkup.size>400){const oldest=this.recordMarkup.keys().next();if(!oldest.done)this.recordMarkup.delete(oldest.value);}
 }
 private async renderRecord(list:HTMLElement,row:RecordEntry,component:Component,meta:AnnotationMeta&{today:string}){
  if(this.recordRender!==component)return;
  const id=recordId(row);
  const article=node('article',list,'wb-record'+(row.starred?' is-starred':''));article.dataset.wbRecord=id;
  article.tabIndex=0;article.dataset.wbFocus=recordKey(row);
  const firstLine=draftTitle(row.text);article.setAttribute('aria-label',row.time+' '+firstLine);
  if(this.session.recordSelecting){
   article.classList.add('has-check');
   const box=node('input',article,'wb-record-check');
   box.type='checkbox';
   box.checked=this.session.recordSelecting.has(id);
   box.setAttribute('aria-label','选择记录：'+firstLine);
   box.addEventListener('change',()=>{
    if(box.checked)this.session.recordSelecting?.add(id);
    else this.session.recordSelecting?.delete(id);
    void this.shell.render();
   });
  }
  const time=node('span',article,'wb-record-time',row.time.slice(0,5));setTooltip(time,row.time);
  const mark=node('span',article,'wb-record-mark');mark.setAttribute('aria-hidden','true');
  const body=node('div',article,'wb-record-body');
  if(this.inlineEditor&&this.isInlineRow(row)){article.classList.add('is-editing');article.tabIndex=-1;this.inlineEditor.mount(body);return;}
  if(!Platform.isMobile){
   article.draggable=true;
   article.addEventListener('pointerdown',event=>{const t=event.target as HTMLElement|null;if(t?.closest('.wb-record-text'))article.draggable=false;});
   article.addEventListener('pointerup',()=>{article.draggable=true;});
   article.addEventListener('mouseleave',()=>{article.draggable=true;});
   article.addEventListener('dragstart',event=>{
    this.session.crossDrag={kind:'record',key:id};
    event.dataTransfer?.setData('application/x-wb-record',id);
    this.plugin.recordDrag.start(event,row);
   });
   article.addEventListener('dragend',()=>{if(this.session.crossDrag?.kind==='record')this.session.crossDrag=undefined;});
  }

  const actions=node('div',body,'wb-rec-actions');
  const act=(iconName:string,label:string,run:()=>unknown,extra='')=>{const b=button(actions,'',run,'wb-rec-act-btn'+(extra?' '+extra:''));icon(b,iconName);b.tabIndex=-1;b.setAttribute('aria-label',label);return b;};
  act('star',row.starred?this.plugin.t('unstar'):this.plugin.t('starAdd'),()=>void this.toggleRecordStar(row),row.starred?'is-starred':'');
  if(!this.shell.phone()){
   act('sparkles',this.plugin.t('distill'),()=>this.distillRecords([row]));
   act('pencil','原位编辑（或双击正文）',()=>this.editInline(article,row));
   act('message-square','添加批注',()=>this.annotateFrom(row));
   const promoteBtn=act('list-todo',this.plugin.t('recordQuickPromote'),()=>this.promote(row));
   promoteBtn.setAttribute('aria-description',this.plugin.t('recordQuickPromoteTip'));
  }
  const menu=act('ellipsis','记录操作：'+firstLine,()=>this.recordMenu(menu,row,article,meta.annotationLinks.get(recordKey(row)),meta.noteAnnotations.get(recordKey(row))),'wb-record-menu');
  menu.dataset.wbFocus=recordPartKey(row,'menu');

  const needle=this.recordText.trim();
  const rowKey=recordKey(row);
  const refLink=meta.annotationLinks.get(rowKey);
  const refSource=refLink?meta.annotationSource.get(rowKey):undefined;
  const noteAnn=meta.noteAnnotations.get(rowKey);
  if(refSource&&refLink)this.annotationRefBadge(body,refLink,refSource,meta.today);
  else if(noteAnn)this.noteAnnotationRefBadge(body,noteAnn);
  const cut=row.text.indexOf('\n');
  const inner=(refSource||noteAnn)?(cut>=0?row.text.slice(cut+1):''):row.text;
  const cacheKey=needle?'':'r:'+row.path+':'+id+'@'+row.version+(refSource?'|ref':'')+(noteAnn?'|noteref':'')+'#'+this.plugin.data.treeVersion+':'+this.plugin.data.policyVersion+'@'+docId(body.ownerDocument);
  const cached=cacheKey?this.recordMarkup.get(cacheKey):undefined;
  if(cached&&cached.path===row.path)body.append(cached.node);
  else{
   const content=node('div',body,'wb-record-text');
   const extracted=extractImageEmbeds(inner);
   try{await MarkdownRenderer.render(this.plugin.app,demoteEmbeds(extracted.text),content,row.path,component);if(this.recordRender!==component){content.remove();return;}hardenRendered(content,(raw,sourcePath)=>this.plugin.data.resolveInteractiveLink(raw,sourcePath),row.path,{tags:true,openTag:tag=>this.filterByTag(tag),open:target=>{void this.plugin.openTarget(target).catch(error=>new Notice(errorText(error)));},create:target=>{void this.plugin.openOrCreateLink(target,row.path).catch(error=>new Notice(errorText(error)));},decorateUnresolved:(anchor,target)=>{setTooltip(anchor,this.plugin.t('unresolvedLinkCreate').replace('{name}',target.path.replace(/\.md$/i,'')));},tabbableLinks:false});
    this.insertRecordImages(content,extracted.images,row.path);
    this.attachCodeCopyButtons(content);
    markHits(content,this.recordText);
    if(cacheKey)this.rememberRecordMarkup(cacheKey,row.path,content);}
   catch{if(this.recordRender!==component){content.remove();return;}content.textContent=inner;if(cacheKey)this.rememberRecordMarkup(cacheKey,row.path,content);}
  }
  if(this.recordRender!==component)return;
  if(row.distilled?.length){
   const strip=node('div',body,'wb-record-distilled');
   for(const target of row.distilled){
    const label=target.split('/').pop()||target;
    const pill=button(strip,'',()=>{
     const resolved=this.plugin.data.resolveLink(target,row.path);
     if(resolved)void this.plugin.openTarget(resolved);
    },'wb-distilled-badge');
    icon(pill,'sparkles');
    node('span',pill,'','已沉淀 → '+label);
   }
  }
  if(this.recordRender!==component)return;
  const linkedTasks=this.shell.linkedTasks?.(row);
  if(linkedTasks?.total)this.renderRecordLinkedTasks(body,row,linkedTasks,meta.today);
  if(row.ambiguous){
   const warning=node('div',body,'wb-record-format-warning');
   node('span',warning,'wb-hint','时间标题重复。请在日记中为各条记录补充不同的秒数。');
   button(warning,'打开原文修复',()=>this.plugin.openTarget({kind:'note',path:row.path,line:row.line}),'wb-text-button');
  }
  if(meta.annotationMissing.has(rowKey))node('div',body,'wb-hint','原记录已删除');
  const foldKey=row.path+'#'+row.heading;
  const annotations=meta.annotationIndex.get(foldKey);
  if(annotations?.length){
   const wrap=node('div',body,'wb-record-annotations');
   const open=this.expandedAnnotations.has(foldKey);
   const toggle=button(wrap,'',()=>{if(this.expandedAnnotations.has(foldKey))this.expandedAnnotations.delete(foldKey);else this.expandedAnnotations.add(foldKey);void this.shell.render();},'wb-ann-toggle');
   icon(toggle,'message-square');node('span',toggle,'',annotations.length+' 条批注');
   toggle.setAttribute('aria-expanded',String(open));
   if(open){
    const thread=node('div',wrap,'wb-ann-items');
    for(const entry of annotations){
     const stamp=(entry.date===meta.today?'今天':entry.date.slice(5))+' '+entry.time.slice(0,5);
     const comment=entry.text.split('\n').slice(1).join('\n').trim();
     const item=button(thread,'',()=>{void this.showRecordRow(rows=>rows.filter(candidate=>candidate.path===entry.path&&candidate.heading===entry.heading&&candidate.text===entry.text),'该批注已不存在，请刷新后重试。');},'wb-ann-item');
     node('span',item,'wb-ann-item-time',stamp);node('span',item,'wb-ann-item-text',comment?recordExcerpt(comment):'仅引用');
     item.setAttribute('aria-description','跳转到这条批注');
     if(comment)this.refCard.bind(item,entry,stamp,comment);
    }
   }
  }
  const more=button(body,'展开全文',()=>{const id=recordId(row);if(this.expandedRecords.has(id))this.expandedRecords.delete(id);else this.expandedRecords.add(id);this.syncRecordClamp(article);},'wb-text-button wb-record-more');more.hidden=true;more.tabIndex=-1;more.dataset.wbFocus=recordPartKey(row,'more');
  article.addEventListener('keydown',event=>this.recordRowKey(event,article,row));
  if(!Platform.isMobile)article.addEventListener('dblclick',event=>{const target=event.target as HTMLElement|null;if(target?.closest('a,button,img,[contenteditable],.wb-record-editor'))return;event.preventDefault();this.editInline(article,row);});
 }
 private renderRecordLinkedTasks(body:HTMLElement,row:RecordEntry,linked:RecordLinkedTasks,today:string){
  const foldKey=recordId(row);
  const signal=this.recordTasksAbort?.signal;
  const multi=linked.total>1;
  const wrap=node('div',body,'wb-record-tasks'+(multi?' is-multi':' is-single'));
  const renderTaskRow=(parent:HTMLElement,entry:RecordLinkedTasks['items'][number])=>{
   const {task,relation}=entry;
   const done=task.state==='done';
   const abandoned=task.state==='abandoned';
   const paused=task.state==='paused';
   const doing=task.state==='doing';
   const item=node('div',parent,'wb-rec-task-row'+(done?' is-done':doing?' is-doing':paused?' is-paused':abandoned?' is-abandoned':''));
   const displayName=this.plugin.workbench.display(task)||'未命名任务';
   const check=button(item,'',()=>{
    if(!this.shell.toggleLinkedTask||check.disabled)return;
    check.disabled=true;
    void this.shell.toggleLinkedTask(task);
   },'wb-rec-task-check'+(done?' is-done':doing?' is-doing':paused?' is-paused':abandoned?' is-abandoned':''));
   check.type='button';
   check.tabIndex=-1;
   check.setAttribute('role','checkbox');
   check.setAttribute('aria-checked',task.state==='unknown'?'mixed':String(done));
   check.setAttribute('aria-label',(done?'重新打开：':paused?'恢复：':'完成：')+displayName);
   check.disabled=!!task.problem||abandoned||task.state==='unknown'||this.session.busy.has(task.id)||!this.shell.toggleLinkedTask;
   if(done)icon(check,'check');
   else if(paused)icon(check,'pause');
   else if(abandoned)icon(check,'x');
   const openBtn=button(item,'',()=>{this.shell.openLinkedTask?.(task);},'wb-rec-task-open');
   openBtn.tabIndex=-1;
   openBtn.setAttribute('aria-label','查看任务详情：'+displayName);
   openBtn.setAttribute('aria-description',relation==='derived'?this.plugin.t('recordTaskDerived'):this.plugin.t('recordTaskMentioned'));
   const main=node('span',openBtn,'wb-rec-task-main');
   const parentName=this.shell.linkedTaskParent?.(task);
   if(parentName)node('span',main,'wb-rec-task-parent',parentName+' ›');
   node('span',main,'wb-rec-task-title',displayName);
   const hasMeta=(relation==='mentioned')||(!!task.due&&!done&&!abandoned)||(task.priority!=='normal'&&!done&&!abandoned);
   if(hasMeta){
    const meta=node('span',openBtn,'wb-rec-task-meta');
    if(relation==='mentioned')node('span',meta,'wb-rec-task-rel',this.plugin.t('recordTaskMentioned'));
    if(task.due&&!done&&!abandoned){
     const due=dueDisplay(task.due,today,false);
     const compactDue=due.level==='today'?'今天':due.level==='tomorrow'?'明天':due.level==='overdue'?due.phrase.replace(/^已/,''):shortDate(task.due,today);
     node('span',meta,'wb-rec-task-due wb-due-'+due.level+(due.level==='overdue'?' is-overdue':''),compactDue);
    }
    if(task.priority!=='normal'&&!done&&!abandoned){
     node('span',meta,'wb-rec-task-prio wb-priority-'+task.priority,LINKED_PRIORITY_SHORT[task.priority]);
    }
   }
   if(signal)this.taskHoverCard.bind(openBtn,signal,task,displayName);
  };
  if(!multi){
   renderTaskRow(wrap,linked.items[0]);
   return;
  }
  const open=this.expandedRecordTasks.has(foldKey);
  const toggle=button(wrap,'',()=>{
   if(this.expandedRecordTasks.has(foldKey))this.expandedRecordTasks.delete(foldKey);
   else this.expandedRecordTasks.add(foldKey);
   void this.shell.render();
  },'wb-rec-tasks-toggle'+(open?' is-open':'')+(linked.done===linked.total?' is-all-done':''));
  toggle.tabIndex=-1;
  toggle.setAttribute('aria-expanded',String(open));
  toggle.dataset.wbFocus=recordPartKey(row,'tasks');
  icon(toggle,'list-checks');
  node('span',toggle,'wb-rec-tasks-count',this.plugin.t('recordLinkedCount').replace('{n}',String(linked.total)));
  if(linked.doing>0)node('span',toggle,'wb-rec-tasks-pill is-doing',this.plugin.t('recordTasksDoing').replace('{n}',String(linked.doing)));
  if(linked.overdue>0)node('span',toggle,'wb-rec-tasks-pill is-overdue',this.plugin.t('recordTasksOverdue').replace('{n}',String(linked.overdue)));
  node('span',toggle,'wb-rec-tasks-progress',linked.done===linked.total?this.plugin.t('recordTasksDoneAll'):linked.done+'/'+linked.total);
  icon(toggle,open?'chevron-down':'chevron-right');
  if(!open)return;
  const listEl=node('div',wrap,'wb-rec-tasks-list');
  const activeItems=linked.items.filter(entry=>entry.task.state!=='done'&&entry.task.state!=='abandoned');
  const closedItems=linked.items.filter(entry=>entry.task.state==='done'||entry.task.state==='abandoned');
  const collapseClosed=linked.items.length>5&&closedItems.length>0&&!this.expandedDoneRecordTasks.has(foldKey);
  const visible=collapseClosed?(activeItems.length?activeItems:linked.items.slice(0,4)):linked.items;
  const hiddenCount=linked.items.length-visible.length;
  for(const entry of visible)renderTaskRow(listEl,entry);
  if(hiddenCount>0){
   const moreBtn=button(listEl,this.plugin.t('recordTasksShowMore').replace('{n}',String(hiddenCount)),()=>{
    this.expandedDoneRecordTasks.add(foldKey);
    void this.shell.render();
   },'wb-text-button wb-rec-tasks-more');
   moreBtn.tabIndex=-1;
  }else if(linked.items.length>5&&closedItems.length>0&&this.expandedDoneRecordTasks.has(foldKey)){
   const lessBtn=button(listEl,this.plugin.t('recordTasksHideMore'),()=>{
    this.expandedDoneRecordTasks.delete(foldKey);
    void this.shell.render();
   },'wb-text-button wb-rec-tasks-more');
   lessBtn.tabIndex=-1;
  }
 }
 private annotationRefBadge(host:HTMLElement,link:{file:string;anchor:string},source:RecordEntry,today:string){
  const stamp=source.date===today?source.time.slice(0,5):source.date.slice(5)+' '+source.time.slice(0,5);
  const excerpt=recordExcerpt(source.text);
  const badge=button(host,'',()=>{void this.showRecordRow(rows=>annotationSources(link,rows),'原记录已删除，无法跳转。');},'wb-record-annref');
  badge.tabIndex=-1;
  icon(badge,'corner-up-left');node('span',badge,'wb-record-annref-time',stamp);node('span',badge,'wb-record-annref-src',excerpt);
  badge.setAttribute('aria-description','跳转到原记录');
  this.refCard.bind(badge,source,stamp);
 }
 private noteAnnotationRefBadge(host:HTMLElement,ann:NoteAnnotation){
  const name=ann.notePath.replace(/\.md$/i,'').split('/').pop()||ann.notePath;
  const badge=button(host,'',()=>void this.plugin.jumpToNoteAnnotation(ann),'wb-record-annref wb-record-noteref');
  badge.tabIndex=-1;
  icon(badge,'quote');
  node('span',badge,'wb-record-noteref-title',name);
  if(ann.heading)node('span',badge,'wb-record-annref-src',ann.heading);
  icon(badge,'arrow-up-right');
  badge.setAttribute('aria-description','跳转到原文章片段');
  setTooltip(badge,'打开文章并定位到批注片段：'+ann.notePath+(ann.heading?' #'+ann.heading:''));
 }
 private isInlineRow(row:RecordEntry){const source=this.inlineSource;return !!source&&source.path===row.path&&source.version===row.version&&source.line===row.line;}
 private editInline(article:HTMLElement,row:RecordEntry){
  if(this.inlineEditor&&this.isInlineRow(row)){this.inlineEditor.focus();return;}
  const open=()=>{
   const body=article.querySelector<HTMLElement>('.wb-record-body');if(!body)return;
   const prevNodes=Array.from(body.childNodes);
   const prevTabIndex=article.tabIndex;const prevDraggable=article.draggable;
   this.clearInlineEditor();
   this.restoreInlinePrev();
   this.inlinePrev={article,body,children:prevNodes,tabIndex:prevTabIndex,draggable:prevDraggable};
   this.inlineSource={...row};
   body.replaceChildren();article.classList.add('is-editing');article.tabIndex=-1;article.draggable=false;
   const finish=(savedRow?:RecordEntry)=>{
    const wasCurrent=this.inlineSource?.path===row.path&&this.inlineSource?.line===row.line&&this.inlineSource?.version===row.version;
    if(!wasCurrent)return;
    this.clearInlineEditor();
    if(savedRow){this.inlinePrev=undefined;this.session.pendingFocus=recordKey(savedRow);void this.shell.render();return;}
    if(this.inlinePrev?.article===article&&article.isConnected){this.restoreInlinePrev();article.focus({preventScroll:true});}
    else{this.inlinePrev=undefined;this.session.pendingFocus=recordKey(row);void this.shell.render();}
   };
   const annotation=parseNoteAnnotation(row,this.plugin.data,path=>this.plugin.workbench.isDaily(path));
   this.inlineEditor=new RecordEditor(this.plugin,row,body,{annotation,close:()=>finish(),saved:(current,undo)=>{this.rememberRecordUndo(undo,'已保存记录修改');finish(current);},seamless:true});this.inlineEditor.focus();
  };
  if(this.inlineEditor)this.inlineEditor.requestClose(open);else open();
 }
 private savePastedFiles(files:File[]){
  return saveRecordFiles(this.plugin,files).then(text=>{if(text){this.clearCaptureTimer();this.captureMessage='';this.captureError='';}return text;});
 }
 private insertRecordImages(content:HTMLElement,images:string[],sourcePath:string){
  const walker=content.ownerDocument.createTreeWalker(content,NodeFilter.SHOW_TEXT);const hits:Text[]=[];
  for(let current=walker.nextNode() as Text|null;current;current=walker.nextNode() as Text|null)if(/\uE000\d+\uE001/.test(current.data))hits.push(current);
  for(const current of hits)this.replaceImageTokens(current,images,sourcePath);
 }
 private replaceImageTokens(textNode:Text,images:string[],sourcePath:string){
  const data=textNode.data;IMAGE_TOKEN_PATTERN.lastIndex=0;if(!IMAGE_TOKEN_PATTERN.test(data))return;
  const fragment=textNode.ownerDocument.defaultView!.createFragment();let cursor=0;let match:RegExpExecArray|null;
  IMAGE_TOKEN_PATTERN.lastIndex=0;
  while((match=IMAGE_TOKEN_PATTERN.exec(data))){
   if(match.index>cursor)fragment.append(data.slice(cursor,match.index));
   const raw=images[+match[1]];
   if(raw!==undefined)this.recordImage(raw,sourcePath,fragment);
   cursor=IMAGE_TOKEN_PATTERN.lastIndex;
  }
  if(cursor<data.length)fragment.append(data.slice(cursor));
  textNode.replaceWith(fragment);
 }
 private recordImage(raw:string,sourcePath:string,fragment:DocumentFragment){
  const link=raw.split('#')[0].trim();if(!link)return;
  const file=this.plugin.app.metadataCache.getFirstLinkpathDest(link,sourcePath);
  if(!(file instanceof TFile)||!this.plugin.data.allowed(file.path))return;
  const image=fragment.createEl('img');
  image.className='wb-record-image';image.src=this.plugin.app.vault.getResourcePath(file);image.alt=file.name;image.setAttribute('role','button');image.setAttribute('aria-label','打开图片：'+file.name);image.tabIndex=0;image.draggable=false;image.loading='lazy';
  const openImg=(event:Event)=>{event.preventDefault();event.stopPropagation();void this.plugin.openTarget({kind:'note',path:file.path}).catch(error=>new Notice(errorText(error)));};
  image.addEventListener('click',openImg);
  image.addEventListener('keydown',event=>{if((event.key==='Enter'||event.key===' ')&&!event.isComposing)openImg(event);});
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
 private syncRecordClamp(article:HTMLElement){
  this.syncClampBatch([article]);
 }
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
  const needle=this.recordText.trim().toLocaleLowerCase();if(!needle)return false;
  const doc=text.ownerDocument;
  const walker=doc.createTreeWalker(text,NodeFilter.SHOW_TEXT);let current:Text|null;
  while((current=walker.nextNode() as Text|null)){
   const at=hitPosition(current.data,needle);if(at<0)continue;
   const range=doc.createRange();range.setStart(current,at);range.setEnd(current,Math.min(current.data.length,at+needle.length));
   return range.getBoundingClientRect().top-text.getBoundingClientRect().top>=clampHeight;
  }
  return false;
 }
 openTagSearch(tag:string){
  const host=this.plugin.app as unknown as {internalPlugins?:{plugins?:Record<string,{instance?:{openGlobalSearch?:(query:string)=>void}}>}};
  host.internalPlugins?.plugins?.['global-search']?.instance?.openGlobalSearch?.('tag:'+tag);
 }
 private attachCodeCopyButtons(content:HTMLElement){
  for(const pre of Array.from(content.querySelectorAll<HTMLElement>('pre'))){
   if(pre.querySelector('.wb-code-copy'))continue;
   pre.classList.add('wb-code-block');
   const btn=button(pre,this.plugin.t('copyCode'),async()=>{
    const code=pre.querySelector('code')?.textContent??pre.textContent??'';
    if(await copyText(code)){
     btn.textContent=this.plugin.t('copied');
     window.setTimeout(()=>{if(btn.isConnected)btn.textContent=this.plugin.t('copyCode');},1400);
    }
   },'wb-code-copy');
   btn.tabIndex=-1;
   btn.setAttribute('aria-label','复制代码块');
  }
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
  if(link)menu.addItem(item=>item.setTitle('跳转到原记录').setIcon('corner-up-left').onClick(()=>{void this.showRecordRow(rows=>annotationSources(link,rows),'原记录已删除，无法跳转。');}));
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
  this.plugin.settings.recordView=normalizeRecordView({text:this.recordText,range:this.recordRange,limit:this.recordLimit,tags:this.recordTags,note:this.recordNote,starred:this.recordStarred||undefined,link:this.recordLink,order:this.recordSortOrder==='asc'?'asc':undefined});
  this.preferences.schedule();
 }
 restoreRecordView(){
  this.navEpoch++;
  const saved=normalizeRecordView(this.plugin.settings.recordView);
  this.recordText=saved.text;this.recordRange=saved.range;this.recordLimit=saved.limit;this.recordDate=undefined;
  this.recordTags=saved.tags??[];this.recordNote=saved.note;this.recordStarred=!!saved.starred;this.recordLink=saved.link;this.recordSortOrder=saved.order??'desc';
 }
}

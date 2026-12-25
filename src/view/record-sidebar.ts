import { ItemView, Menu, Platform, setTooltip, TFile, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type HomePlugin from '../main';
import { CaptureDraft, RecordTimeError, calendarDate, calendarShiftParts, localCalendar } from '../capture-service';
import {
 isAnnotationKind,
 locateAnnotationInPrepared,
 parseNoteAnnotation,
 prepareNoteSource,
 sortLocatedAnnotations,
 type LocatedAnnotation,
 type NoteAnnotation,
 type PendingNoteQuote,
} from '../note-annotations';
import { RECORD_INPUT_HEIGHT_MAX, RECORD_INPUT_HEIGHT_MIN, recordDraftState, type RecordDraftState } from '../record-draft';
import { recordExcerpt, type RecordEntry } from '../record-service';
import { recordMentionPaths } from '../record-topics';
import { evaluateNoteFrontmatter, updateVaultNoteDigest } from '../review-frontmatter';
import { deleteAnnotation, annotationNotice } from './annotation-actions';
import { renderAnnotationKindBadge, renderAnnotationKindPicker } from './annotation-kind';
import { button, errorText, icon, modKey, node, showMenuAt } from './dom';
import { RecordEditor } from './record-editor';
import { maskPrivacyToast } from './record-compose-parts';
import { NoteAnnotationSynthesisModal } from './modals/record-distill';
import { openCustomShare } from './modals/share-note';
import { buildAnnotationDeckShareCard } from '../share/cards';
import { RecordEditModal } from './modals/record-edit';
import { RecordInput } from './record-input';
import { saveRecordFiles } from './record-files';
import { FlashText } from './flash';

export const RECORD_SIDEBAR_VIEW='daily-workbench-record';
export class RecordSidebarView extends ItemView {
 private state:RecordDraftState={text:'',attachments:[]};
 private input?:RecordInput;
 private submitButton?:HTMLButtonElement;
 private retryButton?:HTMLButtonElement;
 private status?:HTMLElement;
 private resizer?:HTMLElement;
 private contextWrap?:HTMLElement;
 private digestWrap?:HTMLElement;
 private quoteWrap?:HTMLElement;
 private historyWrap?:HTMLElement;
 private activeNotePath?:string;
 private pendingQuote?:PendingNoteQuote;
 private digestSeq=0;
 private digestBusy=false;
 private lastDigestUndo?:{path:string;undo:()=>Promise<void>};
 private historyExpanded=true;
 private historyLimit=24;
 private historySort:'recent'|'document'='recent';
 private historyRenderSeq=0;
 private focusedRecordId?:string;
 private focusClearTimer?:number;
 private saveLayoutTimer?:number;
 private lastAnnotationUndo?:()=>Promise<void>;
 private annotationBusy=false;
 private submitting=false;
 private inlineEditor?:RecordEditor;
 private inlineSource?:RecordEntry;
 private inlinePrev?:{card:HTMLElement;children:ChildNode[]};
 private dragCleanup?:()=>void;
 private readonly draft:CaptureDraft;
 private receiving=0;
 private closed=true;
 private unbindPrivacy?:()=>void;
 private lastWrittenPath?:string;
 private readonly onKeyDown=(event:KeyboardEvent)=>{
  if(!event.isComposing&&event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'){
   event.preventDefault();event.stopPropagation();
   this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);
  }
 };
 private readonly feedback=new FlashText();
 constructor(leaf:WorkspaceLeaf,readonly plugin:HomePlugin){super(leaf);this.draft=new CaptureDraft(plugin.capture);}
 getViewType(){return RECORD_SIDEBAR_VIEW;}
 getDisplayText(){return this.plugin.t('recordSidebarTitle');}
 getIcon(){return 'square-pen';}
 override getState(){
  return {
   text:this.input?.value??this.state.text,
   attachments:this.input?.attachmentPaths??[...this.state.attachments],
   height:this.state.height,
   ...(this.pendingQuote?{pendingQuote:this.pendingQuote}:{}),
  };
 }
 override async setState(value:unknown,result:ViewStateResult){
  if(value&&typeof value==='object'&&('text' in value||'attachments' in value||'pendingQuote' in value)){
   this.state=recordDraftState(value);
   const rawQuote=(value as {pendingQuote?:unknown}).pendingQuote;
   this.pendingQuote=this.validPendingQuote(rawQuote);
   await this.input?.readyToRender();
   if(this.input){this.input.value=this.state.text;this.input.restoreAttachments(this.state.attachments);this.applyHeight(this.state.height);}
   this.paintQuote();
  }
  this.sync();await super.setState(this.getState(),result);
 }
 private validPendingQuote(raw:unknown):PendingNoteQuote|undefined {
  if(!raw||typeof raw!=='object')return undefined;
  const q=raw as Partial<PendingNoteQuote>;
  if(typeof q.notePath!=='string'||typeof q.noteName!=='string'||typeof q.quote!=='string'||!q.quote.trim())return undefined;
  if(!this.plugin.data.allowed(q.notePath)||this.plugin.workbench.isDaily(q.notePath))return undefined;
  return {
   notePath:q.notePath,
   noteName:q.noteName,
   ...(typeof q.heading==='string'&&q.heading?{heading:q.heading}:{}),
   quote:q.quote,
   ...(isAnnotationKind(q.kind)?{kind:q.kind}:{}),
   ...(q.quoteMeta?{quoteMeta:q.quoteMeta}:{}),
  };
 }
 async onOpen(){
  this.closed=false;const el=this.contentEl;el.replaceChildren();el.classList.add('daily-workbench','home-workbench','wb-record-sidebar');
  el.addEventListener('keydown',this.onKeyDown,true);
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.syncPrivacy(enabled));
  this.syncPrivacy(this.plugin.recordPrivacy);
  const form=node('section',el,'wb-sidebar-composer');node('h2',form,'wb-sidebar-title','随手记录');
  this.contextWrap=node('div',form,'wb-sidebar-context');
  this.digestWrap=node('div',form,'wb-sidebar-digest-host');
  this.quoteWrap=node('div',form,'wb-sidebar-quote-host');
  const field=node('div',form,'wb-sidebar-field');
  this.input=new RecordInput(this.app,this.plugin.data,field,{label:'侧边栏记录内容',placeholder:'边读边记，支持双链与标签…',value:this.state.text,
   onChange:()=>{this.feedback.clear();this.changed();this.sync();},onSubmit:()=>this.submitButton?.click(),
   onUndoWrite:()=>void this.undoRecord(),
   onPasteFiles:async files=>{this.receiving++;this.sync();try{return await saveRecordFiles(this.plugin,files);}finally{this.receiving--;this.sync();}}
  });this.input.restoreAttachments(this.state.attachments);
  this.resizer=node('div',field,'wb-sidebar-resizer');this.resizer.tabIndex=0;
  this.resizer.setAttribute('role','separator');this.resizer.setAttribute('aria-orientation','horizontal');
  this.resizer.setAttribute('aria-label','调整记录框高度：拖动、双击或按上下方向键移动，Shift 加速，Home 恢复默认');
  this.resizer.addEventListener('pointerdown',event=>this.resizeDrag(event));
  this.resizer.addEventListener('keydown',event=>this.resizeKey(event));
  this.resizer.addEventListener('dblclick',event=>{event.preventDefault();this.resetHeight();});
  this.applyHeight(this.state.height);
  const bar=node('div',form,'wb-sidebar-actions');
  const toolGroup=node('div',bar,'wb-capture-tools');
  const tool=(iconName:string,label:string,run:()=>void)=>{const b=button(toolGroup,'',run,'wb-icon-button wb-capture-tool');icon(b,iconName);b.setAttribute('aria-label',label);b.addEventListener('mousedown',event=>event.preventDefault());return b;};
  tool('hash','插入 #标签',()=>this.input?.insertSnippet('#'));
  tool('link','插入 [[双链]]',()=>this.input?.insertSnippet('[['));
  tool('at-sign','插入 @快捷双链',()=>this.input?.insertSnippet('@'));
  this.status=node('span',bar,'wb-sidebar-status','正在计算写入位置…');this.status.setAttribute('role','status');this.status.setAttribute('aria-live','polite');
  this.feedback.attach(()=>this.sync());
  this.submitButton=button(bar,'记录',()=>this.submit(),'wb-primary');this.submitButton.dataset.wbFocus='sidebar-submit';
  this.retryButton=button(form,'重试写入位置',()=>this.selectTarget(),'wb-text-button');this.retryButton.hidden=true;
  this.historyWrap=node('section',el,'wb-sidebar-history');
  this.registerEvent(this.app.workspace.on('file-open',file=>this.updateActiveNote(file)));
  this.registerEvent(this.app.workspace.on('active-leaf-change',()=>this.updateActiveNote(this.app.workspace.getActiveFile())));
  this.registerEvent(this.app.metadataCache.on('changed',file=>{if(!this.closed&&file.path===this.activeNotePath)void this.paintDigestBar();}));
  this.updateActiveNote(this.app.workspace.getActiveFile());
  this.paintQuote();
  void this.selectTarget();
 }
 async stageQuote(quote:PendingNoteQuote){
  this.pendingQuote=quote;
  this.paintQuote();
  this.sync();
  this.changed();
  await this.input?.readyToRender();
  if(!this.closed&&!this.plugin.recordPrivacy)this.input?.inputEl.focus();
 }
 async focusAnnotationCard(recordId:string,notePath?:string){
  if(notePath&&/\.md$/i.test(notePath)&&this.plugin.data.allowed(notePath)&&!this.plugin.workbench.isDaily(notePath)&&notePath!==this.activeNotePath){
   if(this.inlineEditor&&!this.inlineEditor.dirty)this.closeInlineEditor();
   this.activeNotePath=notePath;
   this.lastDigestUndo=undefined;
   this.historyLimit=24;
   this.paintContext();
   void this.paintDigestBar();
  }
  this.historyExpanded=true;
  this.focusedRecordId=recordId;
  window.clearTimeout(this.focusClearTimer);
  await this.paintHistory();
  if(this.closed||!this.historyWrap)return;
  const card=this.historyWrap.querySelector<HTMLElement>('[data-wb-history-record="'+CSS.escape(recordId)+'"]');
  if(card){
   card.scrollIntoView({block:'center'});
   card.classList.add('is-focused-ann');
   this.focusClearTimer=window.setTimeout(()=>{
    if(card.isConnected)card.classList.remove('is-focused-ann');
    if(this.focusedRecordId===recordId)this.focusedRecordId=undefined;
   },1800);
  }
 }
 private paintQuote(){
  const host=this.quoteWrap;
  if(!host)return;
  host.replaceChildren();
  const quote=this.pendingQuote;
  if(this.input){
   this.input.inputEl.dataset.placeholder=quote?this.plugin.t('noteAnnotatePlaceholder'):'边读边记，支持双链与标签…';
   this.input.inputEl.setAttribute('placeholder',this.input.inputEl.dataset.placeholder);
  }
  if(!quote){
   if(this.submitButton)this.submitButton.textContent='记录';
   return;
  }
  const box=node('div',host,'wb-sidebar-quote');
  const head=node('div',box,'wb-sidebar-quote-head');
  const label=node('span',head,'wb-sidebar-quote-source');
  icon(label,'quote');
  node('span',label,'','批注 [['+quote.noteName+(quote.heading?'#'+quote.heading:'')+']]');
  const dismiss=button(head,'',()=>{
   this.pendingQuote=undefined;
   this.paintQuote();
   this.sync();
   this.changed();
   this.input?.inputEl.focus();
  },'wb-icon-button wb-sidebar-quote-dismiss');
  icon(dismiss,'x');
  dismiss.setAttribute('aria-label','移除引文');
  setTooltip(dismiss,'移除引文');
  node('blockquote',box,'wb-sidebar-quote-body',recordExcerpt(quote.quote)||quote.quote);
  renderAnnotationKindPicker(box,this.plugin,quote.kind,next=>{
   if(!this.pendingQuote)return;
   if(next)this.pendingQuote.kind=next;
   else delete this.pendingQuote.kind;
   this.changed();
  },true);
  if(this.submitButton)this.submitButton.textContent='批注';
 }
 refreshHistory(path?:string){
  if(this.closed)return;
  if(path===undefined||path===this.activeNotePath)void this.paintDigestBar();
  if(path!==undefined&&!this.plugin.workbench.isDaily(path)&&!this.plugin.records.isDaily(path)&&path!==this.activeNotePath)return;
  void this.paintHistory();
 }
 private isInlineRow(row:RecordEntry){
  const source=this.inlineSource;
  return !!source&&source.path===row.path&&source.version===row.version&&source.line===row.line;
 }
 private closeInlineEditor(){
  this.inlineEditor?.destroy();
  this.inlineEditor=undefined;
  this.inlineSource=undefined;
 }
 private updateActiveNote(file:TFile|null){
  if(this.closed)return;
  const path=file&&/\.md$/i.test(file.path)&&this.plugin.data.allowed(file.path)&&!this.plugin.workbench.isDaily(file.path)?file.path:undefined;
  if(path===this.activeNotePath&&this.contextWrap?.childElementCount)return;
  if(path!==this.activeNotePath){
   if(this.inlineEditor&&!this.inlineEditor.dirty)this.closeInlineEditor();
   this.historyLimit=24;
   this.inlinePrev=undefined;
   this.lastDigestUndo=undefined;
  }
  this.activeNotePath=path;
  this.paintContext();
  void this.paintDigestBar();
  void this.paintHistory();
 }
 private async paintDigestBar(){
  const host=this.digestWrap;
  if(!host)return;
  const seq=++this.digestSeq;
  const path=this.activeNotePath;
  const rule=this.plugin.settings.reviewFrontmatter;
  if(!path||!rule.enabled||!this.plugin.data.allowed(path)){
   host.replaceChildren();
   return;
  }
  try{
   const fm=await this.plugin.data.metadata(path).catch(()=>({}));
   if(this.closed||this.activeNotePath!==path||this.digestSeq!==seq)return;
   const today=calendarDate(localCalendar(this.plugin.capture.environment.now()));
   const info=evaluateNoteFrontmatter(fm,rule,today);
   host.replaceChildren();
   if(info.state==='untracked')return;
   const bar=node('div',host,'wb-sidebar-digest is-state-'+info.state);
   const stateLabel=info.state==='digested'
    ?this.plugin.t('vaultReviewDigested')
    :info.state==='deferred'&&info.deferredUntil
     ?this.plugin.t('vaultReviewDeferred').replace('{d}',info.deferredUntil)
     :this.plugin.t('vaultReviewFilterUndigested');
   node('span',bar,'wb-sidebar-digest-state',stateLabel);
   const actions=node('div',bar,'wb-sidebar-digest-actions');
   const runAction=(label:string,focus:string,action:{kind:'digest'}|{kind:'undigest'}|{kind:'defer';days:number},primary=false)=>{
    const btn=button(actions,label,()=>void this.mutateDigest(path,action),'wb-text-button'+(primary?' is-primary':''));
    btn.dataset.wbFocus=focus;
    btn.disabled=this.digestBusy;
   };
   if(info.state==='undigested'){
    runAction(this.plugin.t('vaultReviewDigest'),'sidebar-digest-done',{kind:'digest'},true);
    if(rule.deferProperty)runAction(this.plugin.t('vaultReviewDefer7'),'sidebar-digest-defer',{kind:'defer',days:7});
   }else if(info.state==='deferred'){
    runAction(this.plugin.t('vaultReviewDigest'),'sidebar-digest-done',{kind:'digest'},true);
    runAction(this.plugin.t('vaultReviewUndigest'),'sidebar-digest-restore',{kind:'undigest'});
   }else{
    runAction(this.plugin.t('vaultReviewUndigest'),'sidebar-digest-restore',{kind:'undigest'});
   }
   if(this.lastDigestUndo?.path===path){
    const undoBtn=button(actions,this.plugin.t('toastUndo'),()=>void this.undoDigest(),'wb-text-button');
    undoBtn.dataset.wbFocus='sidebar-digest-undo';
    undoBtn.disabled=this.digestBusy;
   }
  }catch{
   if(!this.closed&&this.activeNotePath===path&&this.digestSeq===seq)host.replaceChildren();
  }
 }
 private async mutateDigest(path:string,action:{kind:'digest'}|{kind:'undigest'}|{kind:'defer';days:number}){
  if(this.digestBusy||this.activeNotePath!==path)return;
  this.digestBusy=true;
  const rule=this.plugin.settings.reviewFrontmatter;
  void this.paintDigestBar();
  try{
   const until=action.kind==='defer'?calendarDate(calendarShiftParts(this.plugin.capture.environment.now(),action.days)):'';
   const req=action.kind==='defer'?{kind:'defer' as const,until}:action;
   const res=await updateVaultNoteDigest(this.plugin.data,path,rule,req);
   if(this.closed)return;
   this.lastDigestUndo={path,undo:res.undo};
   const msg=action.kind==='digest'
    ?this.plugin.t('vaultReviewMarkedDone').replace('{prop}',rule.property).replace('{val}',String(res.writtenValue??'done'))
    :action.kind==='defer'
     ?this.plugin.t('vaultReviewDeferredMsg').replace('{d}',until)
     :this.plugin.t('vaultReviewRestored');
   this.feedback.set(msg);
   annotationNotice(this.plugin,path,this.contentEl.ownerDocument,msg,async()=>{
    await res.undo();
    if(this.lastDigestUndo?.undo===res.undo)this.lastDigestUndo=undefined;
    void this.paintDigestBar();
   });
  }catch(error){
   if(!this.closed)this.sync(errorText(error));
  }finally{
   this.digestBusy=false;
   if(!this.closed)void this.paintDigestBar();
  }
 }
 private async undoDigest(){
  const entry=this.lastDigestUndo;
  if(!entry||this.digestBusy)return;
  this.digestBusy=true;
  try{
   await entry.undo();
   if(this.lastDigestUndo===entry)this.lastDigestUndo=undefined;
   if(!this.closed){
    this.feedback.set(this.plugin.t('toastUndo'));
    this.plugin.refresh(entry.path);
   }
  }catch(error){
   if(!this.closed)this.sync(errorText(error));
  }finally{
   this.digestBusy=false;
   if(!this.closed)void this.paintDigestBar();
  }
 }
 private paintContext(){
  const host=this.contextWrap;
  if(!host)return;
  host.replaceChildren();
  if(!this.activeNotePath)return;
  const name=this.activeNotePath.replace(/\.md$/i,'').split('/').pop()||this.activeNotePath;
  const on=this.plugin.settings.sidebarLinkActive;
  const pill=button(host,'',()=>{
   this.plugin.settings.sidebarLinkActive=!this.plugin.settings.sidebarLinkActive;
   void this.plugin.save();
   this.paintContext();
  },'wb-sidebar-context-pill'+(on?' is-active':''));
  pill.setAttribute('aria-pressed',String(on));
  pill.setAttribute('aria-label',on?'关闭自动带入当前笔记双链':'开启自动带入当前笔记双链');
  pill.setAttribute('aria-description',this.plugin.t('sidebarLinkActive'));
  icon(pill,on?'link-2':'link-2-off');
  node('span',pill,'',on?'关联 [['+name+']]':'未关联 '+name);
  const pick=button(host,'',()=>void this.plugin.pickActiveNoteSelection(),'wb-sidebar-quote-pick');
  icon(pick,'quote');
  node('span',pick,'','引用选区');
  pick.setAttribute('aria-label','引用当前选中的文章片段');
  setTooltip(pick,'将当前文章选中文本放入批注框');
 }
 private paintHistoryCardMeta(card:HTMLElement,row:RecordEntry,editing:boolean,noteAnn?:NoteAnnotation){
  const meta=node('div',card,'wb-sidebar-history-meta');
  const stamp=row.date+' '+row.time.slice(0,5);
  if(!editing&&noteAnn){
   const home=button(meta,'',()=>this.plugin.revealAnnotationInHome(row),'wb-sidebar-history-date wb-ann-home');
   node('span',home,'',stamp);icon(home,'arrow-up-right');
   home.setAttribute('aria-label','在工作台查看 · '+stamp);
   setTooltip(home,'在工作台查看 · '+row.time);
  }else setTooltip(node('span',meta,'wb-sidebar-history-date',stamp),row.time);
  const actions=node('div',meta,'wb-sidebar-history-actions');
  const act=(iconName:string,label:string,run:()=>unknown)=>{
   const btn=button(actions,'',run,'wb-icon-button wb-sidebar-history-act');
   icon(btn,iconName);
   btn.setAttribute('aria-label',label);
   setTooltip(btn,label);
   return btn;
  };
  if(!editing&&noteAnn){
   act('pencil',noteAnn.comment?'编辑批注':'补充想法',()=>this.editHistoryItem(card,row,noteAnn));
   act('text-select','调整批注范围',()=>this.plugin.adjustAnnotation(noteAnn));
   const more=act('ellipsis','更多批注操作',()=>{
    const menu=new Menu();
    menu.addItem(item=>item.setTitle('定位原文片段').setIcon('locate-fixed').onClick(()=>this.plugin.jumpToNoteAnnotation(noteAnn)));
    menu.addItem(item=>item.setTitle('编辑完整记录').setIcon('maximize-2').onClick(()=>this.editHistoryModal(row)));
    menu.addItem(item=>item.setTitle('打开所在日记').setIcon('book-open').onClick(()=>this.plugin.openTarget({kind:'note',path:row.path,line:row.line})));
    showMenuAt(more,menu);
   });
   more.setAttribute('aria-haspopup','menu');
   act('trash-2','删除批注',()=>deleteAnnotation(this.plugin,noteAnn,card.ownerDocument)).classList.add('wb-ann-delete');
   return;
  }
  if(!editing){
   act('pencil','原位编辑（或双击）',()=>this.editHistoryItem(card,row));
   act('maximize-2','弹窗长文编辑',()=>this.editHistoryModal(row));
  }
  act('book-open','打开所在日记',()=>this.plugin.openTarget({kind:'note',path:row.path,line:row.line}));
 }
 private restoreInlinePrev(){
  const prev=this.inlinePrev;this.inlinePrev=undefined;
  if(!prev||!prev.card.isConnected)return;
  prev.card.replaceChildren(...prev.children);
  prev.card.classList.remove('is-editing');
 }
 private editHistoryItem(card:HTMLElement,row:RecordEntry,annotation?:NoteAnnotation){
  if(this.inlineEditor&&this.isInlineRow(row)){this.inlineEditor.focus();return;}
  const open=()=>{
   const prevChildren=Array.from(card.childNodes);
   this.closeInlineEditor();
   this.restoreInlinePrev();
   this.inlinePrev={card,children:prevChildren};
   this.inlineSource={...row};
   card.replaceChildren();
   card.classList.add('is-editing');
   this.paintHistoryCardMeta(card,row,true);
   const finish=(saved=false)=>{
    const wasCurrent=this.inlineSource?.path===row.path&&this.inlineSource?.line===row.line&&this.inlineSource?.version===row.version;
    if(!wasCurrent)return;
    this.closeInlineEditor();
    if(saved){this.inlinePrev=undefined;this.feedback.set('已保存记录修改');void this.paintHistory();return;}
    if(this.inlinePrev?.card===card&&card.isConnected){this.restoreInlinePrev();return;}
    this.inlinePrev=undefined;
    void this.paintHistory();
   };
   this.inlineEditor=new RecordEditor(this.plugin,row,card,{
    close:()=>finish(false),
    annotation,
    saved:(_,undo)=>{
     if(annotation)annotationNotice(this.plugin,row.path,card.ownerDocument,'已更新批注',undo);
     finish(true);
    },
    seamless:true,
   });
   this.inlineEditor.focus();
  };
  if(this.inlineEditor)this.inlineEditor.requestClose(open);
  else open();
 }
 private editHistoryModal(row:RecordEntry){
  const open=()=>{
   new RecordEditModal(this.plugin,row,()=>{
    this.feedback.set('已保存记录修改');
    void this.paintHistory();
   }).open();
  };
  if(this.inlineEditor&&this.isInlineRow(row)){
   this.inlineEditor.requestClose(()=>{
    this.closeInlineEditor();
    void this.paintHistory();
    open();
   });
  }else open();
 }
 private mountDetachedEditor(host:HTMLElement){
  if(!this.inlineEditor||!this.inlineSource)return;
  const card=node('article',host,'wb-sidebar-history-item is-editing');
  card.dataset.wbHistoryRecord=this.inlineSource.path+'#'+this.inlineSource.line;
  this.paintHistoryCardMeta(card,this.inlineSource,true);
  this.inlineEditor.mount(card);
 }
 private async paintHistory(){
  const host=this.historyWrap;
  if(!host)return;
  const path=this.activeNotePath;
  const seq=++this.historyRenderSeq;
  if(!path){
   if(this.inlineEditor?.dirty){
    await this.inlineEditor.input.readyToRender();
    if(this.closed||this.activeNotePath!==path||this.historyRenderSeq!==seq)return;
    this.inlineEditor.input.beforeRender();
    host.replaceChildren();
   host.setAttribute('aria-label',this.plugin.t('sidebarHistoryTitle'));
    this.mountDetachedEditor(host);
    this.inlineEditor.input.restoreFocus();
    return;
   }
   this.closeInlineEditor();
   host.replaceChildren();
   host.setAttribute('aria-label',this.plugin.t('sidebarHistoryTitle'));
   return;
  }
  try{
   await this.plugin.data.ensureLinkCandidates();
   const snapshot=await this.plugin.records.snapshot();
   await this.inlineEditor?.input.readyToRender();
   if(this.closed||this.activeNotePath!==path||this.historyRenderSeq!==seq)return;
   const related=snapshot.items.filter(row=>recordMentionPaths(row,this.plugin.data).includes(path));
   const isDaily=(p:string)=>this.plugin.workbench.isDaily(p);
   const annByRecord=new Map<RecordEntry,NoteAnnotation>();
   const locatedByRecord=new Map<RecordEntry,LocatedAnnotation>();
   const noteAnns:NoteAnnotation[]=[];
   const plainRows:RecordEntry[]=[];
   for(const row of related){
    const ann=parseNoteAnnotation(row,this.plugin.data,isDaily);
    if(ann&&ann.notePath===path){annByRecord.set(row,ann);noteAnns.push(ann);}
    else plainRows.push(row);
   }
   let orderedRows=related;
   if(noteAnns.length){
    try{
     const sourceText=await this.plugin.data.read(path);
     if(this.closed||this.activeNotePath!==path||this.historyRenderSeq!==seq)return;
     const prepared=prepareNoteSource(sourceText);
     const located=noteAnns.map(ann=>{
      const loc=locateAnnotationInPrepared(prepared,ann);
      locatedByRecord.set(ann.row,loc);
      return loc;
     });
     if(this.historySort==='document'){
      orderedRows=[...sortLocatedAnnotations(located,'document').map(item=>item.annotation.row),...plainRows];
     }
    }catch{void 0;}
   }
   if(this.focusedRecordId){
    const focusIdx=orderedRows.findIndex(r=>r.path+'#'+r.line===this.focusedRecordId);
    if(focusIdx>=this.historyLimit)this.historyLimit=Math.ceil((focusIdx+1)/24)*24;
   }
   const shown=orderedRows.slice(0,this.historyLimit);
   this.inlinePrev=undefined;
   this.inlineEditor?.input.beforeRender();
   host.replaceChildren();
   host.setAttribute('aria-label',this.plugin.t('sidebarHistoryTitle'));
   const headRow=node('div',host,'wb-sidebar-history-head-row');
   const head=button(headRow,'',()=>{this.historyExpanded=!this.historyExpanded;void this.paintHistory();},'wb-sidebar-history-head');
   icon(head,this.historyExpanded?'chevron-down':'chevron-right');
   node('span',head,'','此笔记的历史记录（'+related.length+'）');
   if(noteAnns.length){
    const headActions=node('div',headRow,'wb-sidebar-history-head-actions');
    const shareDeckBtn=button(headActions,'',async()=>{
     if(this.plugin.recordPrivacy){this.feedback.set('请先关闭记录隐私模式');this.sync();return;}
     try{
      const {digest}=await this.plugin.distill.buildAnnotationDigest({
       notePath:path,
       annotations:noteAnns,
       order:this.historySort==='document'?'document':'time',
      });
      openCustomShare(this.plugin,buildAnnotationDeckShareCard(digest,{locale:this.plugin.resolvedLocale()}));
     }catch(error){
      this.sync(errorText(error));
     }
    },'wb-sidebar-share-ann');
    shareDeckBtn.dataset.wbFocus='sidebar-share-annotations';
    icon(shareDeckBtn,'image');
    node('span',shareDeckBtn,'',this.plugin.t('shareAnnotationDeck'));
    setTooltip(shareDeckBtn,this.plugin.t('shareAnnotationDeck'));
    const synthBtn=button(headActions,'',()=>{
     new NoteAnnotationSynthesisModal(this.plugin,path,noteAnns,{
      onDistilled:result=>{
       const msg='已汇总沉淀到 '+result.path.replace(/\.md$/i,'');
       this.feedback.set(this.plugin.recordPrivacy?maskPrivacyToast(msg):msg);
       void this.paintHistory();
      },
     }).open();
    },'wb-sidebar-synthesize');
    synthBtn.dataset.wbFocus='sidebar-synthesize';
    icon(synthBtn,'layers');
    node('span',synthBtn,'',this.plugin.t('annSynthesizeBtn'));
    setTooltip(synthBtn,this.plugin.t('annSynthesizeTitle'));
    const sortLabel=this.historySort==='document'?this.plugin.t('noteAnnotateSortDocument'):this.plugin.t('noteAnnotateSortRecent');
    const sortBtn=button(headActions,'',()=>{
     this.historySort=this.historySort==='document'?'recent':'document';
     void this.paintHistory();
    },'wb-sidebar-history-sort'+(this.historySort==='document'?' is-active':''));
    icon(sortBtn,'arrow-up-down');
    node('span',sortBtn,'',sortLabel);
    sortBtn.setAttribute('aria-pressed',String(this.historySort==='document'));
    setTooltip(sortBtn,this.historySort==='document'?'当前按原文顺序排列，点击切换为时间倒序':'当前按时间倒序排列，点击切换为原文顺序');
   }
   const mountedInline=this.historyExpanded&&shown.some(row=>this.isInlineRow(row));
   if(this.inlineEditor&&!mountedInline)this.mountDetachedEditor(host);
   if(!this.historyExpanded){
    if(this.inlineEditor&&host.contains(this.inlineEditor.el))this.inlineEditor.input.restoreFocus();
    return;
   }
   if(!related.length){
    node('p',host,'wb-hint',this.plugin.t('sidebarHistoryEmpty')+(this.plugin.resolvedLocale()==='zh'?'。':'.'));
    if(this.inlineEditor&&host.contains(this.inlineEditor.el))this.inlineEditor.input.restoreFocus();
    return;
   }
   const list=node('div',host,'wb-sidebar-history-list');
   for(const row of shown){
    const card=node('article',list,'wb-sidebar-history-item');
    const rowId=row.path+'#'+row.line;
    card.dataset.wbHistoryRecord=rowId;
    const ann=annByRecord.get(row);
    if(ann)card.dataset.wbAnnCard='1';
    if(this.focusedRecordId===rowId)card.classList.add('is-focused-ann');
    if(this.inlineEditor&&this.isInlineRow(row)){
     card.classList.add('is-editing');
     this.paintHistoryCardMeta(card,row,true,ann);
     this.inlineEditor.mount(card);
     continue;
    }
    this.paintHistoryCardMeta(card,row,false,ann);
    if(ann){
     const loc=locatedByRecord.get(row);
     const quoteBtn=button(card,'',()=>void this.plugin.jumpToNoteAnnotation(ann),'wb-sidebar-quote-ref'+(ann.kind?' is-kind-'+ann.kind:''));
     quoteBtn.setAttribute('aria-description','跳转到原文片段');
     node('span',quoteBtn,'wb-sidebar-quote-ref-text',recordExcerpt(ann.quote)||ann.quote);
     if(ann.kind||ann.heading||loc?.confidence==='orphaned'){
      const quoteMeta=node('span',quoteBtn,'wb-sidebar-quote-ref-meta');
      if(ann.kind)renderAnnotationKindBadge(quoteMeta,this.plugin,ann.kind);
      if(ann.heading)node('span',quoteMeta,'wb-sidebar-quote-ref-sec',ann.heading);
      if(loc?.confidence==='orphaned')node('span',quoteMeta,'wb-sidebar-quote-ref-warn','原文已变更');
     }
     if(ann.comment)node('div',card,'wb-sidebar-history-text',recordExcerpt(this.plugin.data.sanitize(ann.comment,row.path).text)||ann.comment);
    }else{
     node('div',card,'wb-sidebar-history-text',recordExcerpt(this.plugin.data.sanitize(row.text,row.path).text));
    }
    if(!Platform.isMobile)card.addEventListener('dblclick',event=>{
     const target=event.target as HTMLElement|null;
     if(target?.closest('a,button,input,[contenteditable],.wb-record-editor'))return;
     event.preventDefault();
     this.editHistoryItem(card,row,ann);
    });
   }
   if(orderedRows.length>shown.length){
    const more=button(host,'显示更多（还有 '+(orderedRows.length-shown.length)+' 条）',()=>{
     this.historyLimit+=24;
     void this.paintHistory();
    },'wb-load-more wb-text-button');
    more.dataset.wbFocus='sidebar-history-more';
   }
   if(this.inlineEditor&&host.contains(this.inlineEditor.el))this.inlineEditor.input.restoreFocus();
  }catch{
   if(!this.closed&&this.activeNotePath===path&&this.historyRenderSeq===seq&&!host.childElementCount){
    node('p',host,'wb-hint','历史记录暂时读取失败。');
   }
  }
 }
 private clearSaveLayout(){window.clearTimeout(this.saveLayoutTimer);this.saveLayoutTimer=undefined;}
 private flushChanged(){
  if(this.saveLayoutTimer===undefined)return;
  this.clearSaveLayout();
  this.app.workspace.requestSaveLayout();
 }
 private changed(){
  if(this.closed)return;
  this.clearSaveLayout();
  this.saveLayoutTimer=window.setTimeout(()=>{this.saveLayoutTimer=undefined;if(!this.closed)this.app.workspace.requestSaveLayout();},250);
 }
 private sync(message=''){
  if(this.closed)return;
  const busy=this.submitting||this.draft.busy||this.annotationBusy;
  const err=this.draft.error;
  const errText=err instanceof RecordTimeError?err.message+'，草稿已保留。':err?'写入不可用，草稿已保留。':'';
  if(this.submitButton)this.submitButton.disabled=busy||this.receiving>0||!this.draft.target||(!this.pendingQuote&&!this.input?.value.trim());
  if(this.status){this.status.textContent=message||(errText|| (this.receiving?'正在保存附件…':busy?'正在记录…':this.feedback.text||modKey()+' + Enter'));this.status.classList.toggle('is-error',!!err);}
  if(this.retryButton)this.retryButton.hidden=!!this.draft.target&&!err;
 }
 private async selectTarget(){await this.draft.select('daily');this.sync();}
 private heightCeiling(){const win=this.input?.inputEl.ownerDocument.defaultView??this.contentEl.ownerDocument.defaultView??window;return Math.max(RECORD_INPUT_HEIGHT_MIN+120,Math.round(win.innerHeight*0.9));}
 private clampHeight(value:number){return Math.min(this.heightCeiling(),Math.max(RECORD_INPUT_HEIGHT_MIN,Math.round(value)));}
 private applyHeight(height?:number){
  if(!this.input)return;
  const el=this.input.inputEl;
  if(height===undefined){el.classList.remove('is-sized');el.style.removeProperty('height');}
  else{el.classList.add('is-sized');el.style.height=height+'px';}
  this.syncResizer(height);
 }
 private syncResizer(height?:number){
  if(!this.resizer)return;
  const now=height??Math.max(RECORD_INPUT_HEIGHT_MIN,Math.round(this.input?.inputEl.getBoundingClientRect().height||0));
  this.resizer.setAttribute('aria-valuemin',String(RECORD_INPUT_HEIGHT_MIN));
  this.resizer.setAttribute('aria-valuemax',String(RECORD_INPUT_HEIGHT_MAX));
  this.resizer.setAttribute('aria-valuenow',String(now));
  this.resizer.setAttribute('aria-valuetext','记录框高度 '+now+' 像素');
 }
 private resizeDrag(event:PointerEvent){
  if(event.button!==0||this.closed||!this.input||!this.resizer)return;
  event.preventDefault();
  const doc=this.input.inputEl.ownerDocument;const win=doc.defaultView??window;
  const base=this.input.inputEl.getBoundingClientRect().height;const start=event.clientY;let last=base;
  const move=(moveEvent:PointerEvent)=>{if(this.closed)return;last=this.clampHeight(base+(moveEvent.clientY-start));this.applyHeight(last);};
  const up=()=>{win.removeEventListener('pointermove',move);win.removeEventListener('pointerup',up);win.removeEventListener('pointercancel',up);doc.body.classList.remove('wb-resizing','wb-resizing-row');this.dragCleanup=undefined;
   if(this.closed)return;
   const height=Math.round(last);this.applyHeight(height);
   if(height!==Math.round(base)){this.state={...this.state,height};this.changed();}};
  doc.body.classList.add('wb-resizing','wb-resizing-row');
  win.addEventListener('pointermove',move);win.addEventListener('pointerup',up);win.addEventListener('pointercancel',up);
  this.dragCleanup=up;
 }
 private resizeKey(event:KeyboardEvent){
  if(this.closed||!this.input)return;
  if((event.key==='Home'||event.key==='Enter')&&!event.altKey&&!event.ctrlKey&&!event.metaKey){event.preventDefault();this.resetHeight();return;}
  const forward=event.key==='ArrowDown'?1:event.key==='ArrowUp'?-1:0;if(!forward)return;
  event.preventDefault();
  const height=this.clampHeight(this.input.inputEl.getBoundingClientRect().height+forward*(event.shiftKey?48:12));
  this.applyHeight(height);this.state={...this.state,height};this.changed();
 }
 private resetHeight(){
  if(this.closed)return;
  this.applyHeight(undefined);
  if(this.state.height!==undefined){const {height:_dropped,...rest}=this.state;this.state=rest;this.changed();}
 }
 private async submit(){
  const input=this.input,submit=this.submitButton;if(!input||!submit||this.closed||this.submitting||this.draft.busy||this.annotationBusy||this.receiving||input.isComposing||(!this.pendingQuote&&!input.value.trim()))return;
  const keepHeight=this.state.height!==undefined?{height:this.state.height}:{};
  this.submitting=true;input.setDisabled(true);submit.disabled=true;
  if(this.pendingQuote){
   const quote=this.pendingQuote;
   this.annotationBusy=true;
   this.sync();
   try{
    const written=await this.plugin.records.annotateNote({
     notePath:quote.notePath,
     heading:quote.heading,
     quote:quote.quote,
     comment:input.value,
     ...(quote.kind?{kind:quote.kind}:{}),
     quoteMeta:quote.quoteMeta,
    });
    if(this.closed)return;
    this.lastAnnotationUndo=written.undo;
    this.pendingQuote=undefined;
    input.value='';input.restoreAttachments([]);this.state={text:'',attachments:[],...keepHeight};
    this.paintQuote();this.clearSaveLayout();this.app.workspace.requestSaveLayout();this.plugin.refresh();void this.paintHistory();
    this.feedback.set(this.plugin.t('noteAnnotateSaved'));
   }catch(error){
    if(!this.closed)this.sync(errorText(error)+'。草稿已保留。');
   }finally{
    this.submitting=false;this.annotationBusy=false;
    if(!this.closed){input.setDisabled(false);this.sync();input.inputEl.focus({preventScroll:true});}
   }
   return;
  }
  try{
   await this.draft.select('daily');
   if(this.closed)return;
   let body=input.value;
   if(this.activeNotePath&&this.plugin.settings.sidebarLinkActive){
    const link=await this.plugin.data.shortestLinkPath(this.activeNotePath).catch(()=>'');
    const shortName=this.activeNotePath.replace(/\.md$/i,'').split('/').pop()||'';
    if(link&&!body.includes('[['+link) && (!shortName||!body.includes('[['+shortName))){
     body='[['+link+']]：'+body;
    }
   }
   this.lastAnnotationUndo=undefined;
   this.draft.input=body;const pending=this.draft.submit();this.sync();const ok=await pending;
   if(this.closed)return;
   input.setDisabled(false);
   if(ok){
    this.lastWrittenPath=this.draft.target?.path;
    if(this.lastWrittenPath)this.plugin.records.markDirty(this.lastWrittenPath);
    input.value='';input.restoreAttachments([]);this.state={text:'',attachments:[],...keepHeight};this.clearSaveLayout();this.app.workspace.requestSaveLayout();this.plugin.refresh();void this.paintHistory();
    this.feedback.set('已记录');
   }else{
    const errMsg=this.draft.error instanceof RecordTimeError?this.draft.error.message+'，草稿已保留。':'写入不可用，草稿已保留。';
    this.sync(errMsg);
   }
   input.inputEl.focus({preventScroll:true});
  }finally{
   this.submitting=false;
   if(!this.closed){input.setDisabled(false);this.sync();}
  }
 }
 private async undoRecord(){
  try{
   if(this.lastAnnotationUndo){
    const undo=this.lastAnnotationUndo;
    this.lastAnnotationUndo=undefined;
    await undo();
    this.feedback.set('已撤销记录');
    this.plugin.refresh();
    return;
   }
   if(await this.draft.undoLast()){if(this.lastWrittenPath){this.plugin.records.markDirty(this.lastWrittenPath);this.lastWrittenPath=undefined;}this.feedback.set('已撤销记录');this.plugin.refresh();}
  }catch(error){this.sync(errorText(error));}
 }
 private syncPrivacy(enabled:boolean){
  this.contentEl.classList.toggle('is-record-privacy',enabled);
  const active=this.contentEl.ownerDocument.activeElement;
  if(enabled&&(active===this.input?.inputEl||active===this.inlineEditor?.input.inputEl))(active as HTMLElement).blur();
 }
 async onClose(){this.flushChanged();window.clearTimeout(this.focusClearTimer);this.contentEl.removeEventListener('keydown',this.onKeyDown,true);this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.feedback.clear();this.feedback.dispose();this.dragCleanup?.();this.dragCleanup=undefined;this.inlinePrev=undefined;this.closeInlineEditor();this.state=this.getState();this.closed=true;this.input?.destroy();this.input=undefined;this.contentEl.replaceChildren();}
}

import { Component, ItemView, Notice, Scope, setTooltip, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { calendarDate, localCalendar } from '../capture-service';
import type HomePlugin from '../main';
import { recordExcerpt, scanRecords, type RecordEntry } from '../record-service';
import { normalizeRecordStudioState, normalizeStudioTopic, recordStudioTitle, topicPrefix, type RecordStudioLogItem, type RecordStudioMode, type RecordStudioState } from '../record-studio-state';
import { SourceError } from '../source';
import { button, errorText, icon, modKey, node } from './dom';
import { FlashText } from './flash';
import { formatMetricsLabel, renderFormatToolbar, renderMarkdownPreview, syncPrivacyButton } from './record-compose-parts';
import { saveRecordFiles } from './record-files';
import { RecordInput, restoreRecordSelection, type RecordSelection } from './record-input';

export const RECORD_STUDIO_VIEW='daily-workbench-record-studio';
const CALM_DELAY_MS=1500;
const SAVE_STATE_DELAY_MS=250;

export class RecordStudioView extends ItemView {
 private state:RecordStudioState={text:'',attachments:[],mode:'continuous'};
 private input?:RecordInput;
 private opened=false;
 private busy=false;
 private receiving=0;
 private stale=false;
 private logOpen=false;
 private topicEditing=false;
 private pendingSelection?:RecordSelection|null;
 private lastUndo?:{undo:()=>Promise<void>;previousEntry?:RecordEntry;previousText?:string};
 private readonly feedback=new FlashText();
 private previewComponent?:Component;
 private previewRevision=0;
 private saveTimer?:number;
 private calmTimer?:number;
 private calmHits=0;
 private unbindPrivacy?:()=>void;

 private topEl?:HTMLElement;
 private badgeEl?:HTMLElement;
 private topicWrap?:HTMLElement;
 private newBtn?:HTMLButtonElement;
 private previewBtn?:HTMLButtonElement;
 private logBtn?:HTMLButtonElement;
 private privacyBtn?:HTMLButtonElement;
 private logDrawer?:HTMLElement;
 private bannerEl?:HTMLElement;
 private gateEl?:HTMLElement;
 private canvasWrap?:HTMLElement;
 private previewWrap?:HTMLElement;
 private dockEl?:HTMLElement;
 private modeButtons=new Map<RecordStudioMode,HTMLButtonElement>();
 private metricsEl?:HTMLElement;
 private feedbackEl?:HTMLElement;
 private submitBtn?:HTMLButtonElement;

 constructor(leaf:WorkspaceLeaf,readonly plugin:HomePlugin){
  super(leaf);
  this.scope=new Scope(this.app.scope);
  this.scope.register(['Mod'],'s',event=>{event.preventDefault();this.wakeChrome();void this.submit();return false;});
  this.scope.register(['Mod'],'e',event=>{event.preventDefault();this.wakeChrome();this.togglePreview();return false;});
  this.scope.register(['Alt'],'p',event=>{event.preventDefault();this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);return false;});
 }
 getViewType(){return RECORD_STUDIO_VIEW;}
 getDisplayText(){
  return recordStudioTitle(this.snapshotState(),this.plugin.recordPrivacy,this.plugin.t('recordStudioTitle'));
 }
 getIcon(){return 'pen-line';}

 private snapshotState():RecordStudioState {
  const text=this.input?this.input.value:this.state.text;
  const attachments=this.input?this.input.attachmentPaths:[...this.state.attachments];
  return {
   text,
   attachments,
   mode:this.state.mode,
   ...(this.state.topic?{topic:this.state.topic}:{}),
   ...(this.state.entry?{entry:{...this.state.entry}}:{}),
   ...(this.state.preview?{preview:true}:{}),
   ...(this.state.sessionLog?.length?{sessionLog:[...this.state.sessionLog]}:{}),
  };
 }

 override getState():Record<string,unknown>{return {...this.snapshotState()};}

 override async setState(value:unknown,result:ViewStateResult){
  this.state=normalizeRecordStudioState(value,path=>this.plugin.data.allowed(path));
  this.stale=false;
  this.lastUndo=undefined;
  if(this.opened){
   await this.input?.readyToRender();
   if(this.input){
    this.input.commitValue(this.state.text);
    this.input.restoreAttachments(this.state.attachments);
   }
   this.syncAll();
   if(this.state.preview)this.refreshPreview();
   void this.verifyBoundEntry();
  }
  this.updateTabTitle();
  await super.setState(this.getState(),result);
 }

 applyInitial(initial:Partial<RecordStudioState>,selection?:RecordSelection|null){
  const merged=normalizeRecordStudioState({
   text:initial.text??'',
   attachments:initial.attachments??[],
   mode:initial.mode??'continuous',
   topic:initial.topic,
   entry:initial.entry,
   preview:initial.preview,
   sessionLog:initial.sessionLog??this.state.sessionLog,
  },path=>this.plugin.data.allowed(path));
  this.state=merged;
  this.stale=false;
  this.lastUndo=undefined;
  this.pendingSelection=selection;
  if(this.opened&&this.input){
   this.input.commitValue(this.state.text);
   this.input.restoreAttachments(this.state.attachments);
   this.syncAll();
   if(this.state.preview)this.refreshPreview();
   else this.focusEditor(selection);
   this.persistNow();
   void this.verifyBoundEntry();
  }
  this.updateTabTitle();
 }

 private updateTabTitle(){
  const leaf=this.leaf as WorkspaceLeaf&{updateHeader?:()=>void};
  leaf.updateHeader?.();
 }

 private schedulePersist(){
  window.clearTimeout(this.saveTimer);
  this.saveTimer=window.setTimeout(()=>{
   this.saveTimer=undefined;
   if(this.opened)this.app.workspace.requestSaveLayout();
  },SAVE_STATE_DELAY_MS);
 }

 private persistNow(){
  window.clearTimeout(this.saveTimer);
  this.saveTimer=undefined;
  if(this.opened)this.app.workspace.requestSaveLayout();
 }

 private wakeChrome(){
  window.clearTimeout(this.calmTimer);
  this.calmTimer=undefined;
  this.calmHits=0;
  this.contentEl.classList.remove('is-typing-calm');
 }

 private noteTyping(){
  this.calmHits++;
  if(this.calmHits<2)return;
  window.clearTimeout(this.calmTimer);
  this.calmTimer=window.setTimeout(()=>{
   this.calmTimer=undefined;
   if(this.opened&&!this.state.preview&&this.contentEl.ownerDocument.activeElement===this.input?.inputEl){
    this.contentEl.classList.add('is-typing-calm');
   }
  },CALM_DELAY_MS);
 }

 private readonly onKeyDown=(event:KeyboardEvent)=>{
  if(event.isComposing)return;
  const target=event.target as Node|null;
  if(target&&!this.contentEl.contains(target))return;
  if(event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'){
   event.preventDefault();event.stopImmediatePropagation();
   this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);
   return;
  }
  if(event.key==='Escape'){
   this.wakeChrome();
   if(this.topicEditing){event.preventDefault();this.topicEditing=false;this.renderTopic();return;}
   if(this.gateEl){event.preventDefault();this.dismissGate();this.focusEditor();return;}
   if(this.logOpen){event.preventDefault();this.logOpen=false;this.renderLogDrawer();this.syncTopControls();return;}
   return;
  }
  const mod=(event.ctrlKey||event.metaKey)&&!event.altKey;
  if(!mod)return;
  const key=event.key.toLowerCase();
  if(key==='e'&&!event.shiftKey){
   event.preventDefault();event.stopImmediatePropagation();
   this.wakeChrome();
   this.togglePreview();
   return;
  }
  if(key==='s'&&!event.shiftKey){
   event.preventDefault();event.stopImmediatePropagation();
   this.wakeChrome();
   void this.submit();
  }
 };

 async onOpen(){
  this.opened=true;
  const root=this.contentEl;
  root.replaceChildren();
  root.classList.add('daily-workbench','home-workbench','wb-record-studio');
  root.addEventListener('keydown',this.onKeyDown,true);
  root.addEventListener('pointermove',event=>{
   const target=event.target as HTMLElement|null;
   if(target?.closest('.wb-studio-top,.wb-studio-dock,.wb-studio-drawer'))this.wakeChrome();
  });

  const top=this.topEl=node('header',root,'wb-studio-top');
  const topLeft=node('div',top,'wb-studio-top-left');
  this.badgeEl=node('div',topLeft,'wb-studio-badge-wrap');
  this.topicWrap=node('div',topLeft,'wb-studio-topic-wrap');

  const topRight=node('div',top,'wb-studio-top-right');
  const newBtn=this.newBtn=button(topRight,'',()=>this.requestNewEntry(),'wb-quiet wb-labeled wb-studio-new');
  icon(newBtn,'plus');node('span',newBtn,'wb-label-text',this.plugin.t('recordStudioNew'));
  newBtn.dataset.wbFocus='studio-new';
  setTooltip(newBtn,'新开一条记录');

  const previewBtn=this.previewBtn=button(topRight,'',()=>this.togglePreview(),'wb-quiet wb-labeled wb-studio-preview-toggle');
  previewBtn.dataset.wbFocus='studio-preview';
  previewBtn.addEventListener('mousedown',event=>event.preventDefault());

  const logBtn=this.logBtn=button(topRight,'',()=>{
   this.logOpen=!this.logOpen;
   this.renderLogDrawer();
   this.syncTopControls();
  },'wb-quiet wb-labeled wb-studio-log-toggle');
  logBtn.dataset.wbFocus='studio-log';
  logBtn.hidden=true;

  const privacyBtn=this.privacyBtn=button(topRight,'',()=>this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy),'wb-icon-button wb-privacy-toggle');
  privacyBtn.dataset.wbFocus='studio-privacy';
  privacyBtn.addEventListener('mousedown',event=>event.preventDefault());

  this.logDrawer=node('section',root,'wb-studio-drawer');
  this.logDrawer.hidden=true;
  this.logDrawer.setAttribute('aria-label','本次会话已写记录');

  const stage=node('div',root,'wb-studio-stage');
  const paper=node('div',stage,'wb-studio-paper');
  this.bannerEl=node('div',paper,'wb-studio-banner');
  this.bannerEl.hidden=true;

  const canvas=this.canvasWrap=node('div',paper,'wb-studio-canvas');
  this.input=new RecordInput(this.app,this.plugin.data,canvas,{
   label:'专注记录正文',
   placeholder:'专注写下你的思考、复盘或长文记录…（支持 #标签、[[双链、@快捷、粘贴图片）',
   value:this.state.text,
   onChange:text=>{
    this.state.text=text;
    this.feedback.clear();
    if(!this.dirty)this.dismissGate();
    this.noteTyping();
    this.syncMetrics();
    this.syncSubmit();
    this.syncTopControls();
    this.updateTabTitle();
    this.schedulePersist();
   },
   onSubmit:()=>void this.submit(),
   onUndoWrite:()=>void this.undoLastWrite(),
   onPasteFiles:async files=>{
    this.receiving++;this.syncSubmit();
    try{return await saveRecordFiles(this.plugin,files,this.state.entry?.path);}
    finally{this.receiving--;this.syncSubmit();}
   },
  });
  this.input.setMarkdownEditing(true);
  this.input.inputEl.classList.add('wb-studio-input');
  this.input.inputEl.dataset.wbFocus='studio-input';
  this.input.restoreAttachments(this.state.attachments);
  this.input.inputEl.addEventListener('blur',()=>this.wakeChrome());

  this.previewWrap=node('div',paper,'wb-studio-preview');
  this.previewWrap.hidden=true;

  const dock=this.dockEl=node('footer',paper,'wb-studio-dock');
  const dockLeft=node('div',dock,'wb-studio-dock-left');
  renderFormatToolbar(dockLeft,this.input,{quickInsert:true,className:'wb-studio-toolbar'});

  const dockRight=node('div',dock,'wb-studio-dock-right');
  const modeSwitch=node('div',dockRight,'wb-studio-mode-switch');
  modeSwitch.setAttribute('role','group');
  modeSwitch.setAttribute('aria-label','写入模式');
  this.modeButtons.clear();
  for(const [id,labelKey,tip] of [
   ['continuous','recordStudioModeContinuous','落盘后保留正文，继续打磨并原位更新同一条'],
   ['stream','recordStudioModeStream','提交后清空画布，连续速记多条'],
  ] as const){
   const btn=button(modeSwitch,this.plugin.t(labelKey),()=>this.setMode(id),'wb-studio-mode-btn');
   btn.dataset.wbFocus='studio-mode-'+id;
   setTooltip(btn,tip);
   this.modeButtons.set(id,btn);
  }

  this.metricsEl=node('span',dockRight,'wb-studio-metrics');
  this.feedbackEl=node('div',dockRight,'wb-studio-feedback');
  this.feedbackEl.setAttribute('role','status');
  this.feedbackEl.setAttribute('aria-live','polite');
  this.feedback.attach(()=>this.renderFeedback());

  const submitBtn=this.submitBtn=button(dockRight,'',()=>void this.submit(),'wb-primary wb-studio-submit');
  submitBtn.dataset.wbFocus='studio-submit';

  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.syncPrivacy(enabled));
  this.syncPrivacy(this.plugin.recordPrivacy);
  this.syncAll();
  if(this.state.preview)this.refreshPreview();
  else{
   const sel=this.pendingSelection;
   this.pendingSelection=undefined;
   if(!this.plugin.recordPrivacy)window.setTimeout(()=>this.focusEditor(sel),0);
  }
  void this.verifyBoundEntry();
 }

 private syncPrivacy(enabled:boolean){
  this.contentEl.classList.toggle('is-record-privacy',enabled);
  if(this.privacyBtn)syncPrivacyButton(this.privacyBtn,enabled,this.plugin);
  this.updateTabTitle();
 }

 get isDirty():boolean {return this.dirty;}
 private get dirty():boolean {
  const value=this.input?.value??this.state.text;
  if(this.state.entry)return value!==this.state.entry.text;
  const starter=topicPrefix(this.state.topic);
  return value.trim().length>0&&value!==starter;
 }

 private focusEditor(selection?:RecordSelection|null){
  if(!this.opened||!this.input||this.state.preview||this.plugin.recordPrivacy)return;
  this.input.inputEl.focus({preventScroll:true});
  const target=selection??{anchor:this.input.value.length,head:this.input.value.length};
  restoreRecordSelection(this.input.inputEl,target);
 }

 private syncAll(){
  this.renderBadge();
  this.renderTopic();
  this.renderBanner();
  this.renderLogDrawer();
  this.syncTopControls();
  this.syncModeButtons();
  this.syncMetrics();
  this.renderFeedback();
  this.syncSubmit();
  this.syncPreviewPane();
  this.updateTabTitle();
 }

 private renderBadge(){
  const host=this.badgeEl;if(!host)return;
  host.replaceChildren();
  const entry=this.state.entry;
  if(entry&&this.state.mode==='continuous'){
   const today=calendarDate(localCalendar(this.plugin.capture.environment.now()));
   const stamp=(entry.date===today?'今日 ':entry.date.slice(5)+' ')+entry.time.slice(0,5);
   const btn=button(host,'',()=>{
    void this.plugin.openTarget({kind:'note',path:entry.path,line:entry.line}).catch(error=>new Notice(errorText(error)));
   },'wb-studio-badge is-saved'+(this.stale?' is-stale':''));
   icon(btn,this.stale?'alert-triangle':'check-circle-2');
   node('span',btn,'',this.stale?'正本已变化 · '+stamp:'已落盘 · '+stamp);
   setTooltip(btn,'点击打开原日记定位行');
  }else{
   const pill=node('span',host,'wb-studio-badge is-draft');
   icon(pill,'file-edit');
   node('span',pill,'',this.state.mode==='stream'?'连续速记 · 今日日记':this.plugin.t('recordStudioDraftBadge'));
  }
 }

 private renderTopic(){
  const host=this.topicWrap;if(!host)return;
  host.replaceChildren();
  if(this.topicEditing){
   const form=node('div',host,'wb-studio-topic-form');
   const field=node('input',form,'wb-studio-topic-input');
   field.type='text';
   field.placeholder='输入 #标签 或 [[笔记名]]';
   field.value=this.state.topic??'';
   field.setAttribute('aria-label','锁定话题前缀');
   field.dataset.wbFocus='studio-topic-input';
   const commit=()=>{
    const next=normalizeStudioTopic(field.value);
    this.state.topic=next;
    this.topicEditing=false;
    if(next&&!this.state.entry&&!(this.input?.value.trim())){
     const pre=topicPrefix(next);
     this.state.text=pre;
     if(this.input)this.input.value=pre;
    }
    this.renderTopic();
    this.updateTabTitle();
    this.persistNow();
    this.focusEditor();
   };
   const ok=button(form,'确定',commit,'wb-text-button wb-studio-topic-ok');
   ok.addEventListener('mousedown',event=>event.preventDefault());
   field.addEventListener('keydown',event=>{
    if(event.isComposing)return;
    if(event.key==='Enter'){event.preventDefault();commit();}
    else if(event.key==='Escape'){event.preventDefault();this.topicEditing=false;this.renderTopic();this.focusEditor();}
   });
   field.addEventListener('blur',()=>{
    window.setTimeout(()=>{if(this.topicEditing&&!form.contains(this.contentEl.ownerDocument.activeElement)){this.topicEditing=false;this.renderTopic();}},120);
   });
   window.setTimeout(()=>{field.focus({preventScroll:true});field.select();},0);
   return;
  }
  if(this.state.topic){
   const pill=node('div',host,'wb-studio-topic is-pinned');
   const editBtn=button(pill,'',()=>{this.topicEditing=true;this.renderTopic();},'wb-studio-topic-main');
   icon(editBtn,'pin');
   node('span',editBtn,'wb-studio-topic-text',this.state.topic);
   setTooltip(editBtn,'点击修改锁定话题');
   const clear=button(pill,'',()=>{
    this.state.topic=undefined;
    this.renderTopic();
    this.updateTabTitle();
    this.persistNow();
   },'wb-studio-topic-clear');
   icon(clear,'x');
   clear.setAttribute('aria-label','取消话题锁定');
  }else{
   const add=button(host,'',()=>{this.topicEditing=true;this.renderTopic();},'wb-studio-topic');
   icon(add,'pin');
   node('span',add,'',this.plugin.t('recordStudioTopicAdd'));
   add.dataset.wbFocus='studio-topic-add';
   setTooltip(add,'锁定 #标签 或 [[双链]]，后续新开记录自动预填');
  }
 }

 private renderBanner(){
  const host=this.bannerEl;if(!host)return;
  host.replaceChildren();
  if(!this.stale||!this.state.entry){host.hidden=true;return;}
  host.hidden=false;
  const entry=this.state.entry;
  icon(host,'alert-triangle');
  node('span',host,'wb-studio-banner-text','原日记中的这条记录已在外部变化，你的草稿已完整保留。');
  const actions=node('div',host,'wb-studio-banner-actions');
  button(actions,'重新读取正本',()=>void this.rereadEntry(),'wb-text-button');
  button(actions,'打开原日记',()=>void this.plugin.openTarget({kind:'note',path:entry.path,line:entry.line}),'wb-text-button');
  button(actions,'另存为新记录',()=>{
   this.state.entry=undefined;
   this.stale=false;
   this.renderBadge();
   this.renderBanner();
   this.syncSubmit();
   this.persistNow();
  },'wb-text-button');
 }

 private renderLogDrawer(){
  const host=this.logDrawer;if(!host)return;
  host.replaceChildren();
  const items=this.state.sessionLog??[];
  if(!this.logOpen||!items.length){host.hidden=true;return;}
  host.hidden=false;
  const inner=node('div',host,'wb-studio-drawer-inner');
  const head=node('div',inner,'wb-studio-drawer-head');
  node('span',head,'wb-studio-drawer-title','本次会话已写入（'+items.length+' 条）');
  const closeBtn=button(head,'收起',()=>{this.logOpen=false;this.renderLogDrawer();this.syncTopControls();},'wb-text-button');
  closeBtn.setAttribute('aria-label','收起本次已记记录');
  const list=node('div',inner,'wb-studio-drawer-list');
  for(const item of items){
   const row=node('div',list,'wb-studio-log-row');
   const loadBtn=button(row,'',()=>void this.loadFromLog(item),'wb-studio-log-main');
   node('span',loadBtn,'wb-studio-log-time',item.time.slice(0,5));
   node('span',loadBtn,'wb-studio-log-excerpt',item.excerpt);
   setTooltip(loadBtn,'载入到画布继续编辑');
   const openBtn=button(row,'',()=>{
    void this.plugin.openTarget({kind:'note',path:item.path,line:item.line}).catch(error=>new Notice(errorText(error)));
   },'wb-icon-button wb-studio-log-open');
   icon(openBtn,'arrow-up-right');
   openBtn.setAttribute('aria-label','打开原日记');
  }
 }

 private syncTopControls(){
  if(this.newBtn)this.newBtn.disabled=this.busy||(!this.state.entry&&!(this.input?.value.trim()));
  if(this.previewBtn){
   const on=!!this.state.preview;
   this.previewBtn.replaceChildren();
   icon(this.previewBtn,on?'pencil':'book-open');
   node('span',this.previewBtn,'wb-label-text',on?this.plugin.t('recordStudioEdit'):this.plugin.t('recordStudioPreview'));
   const label=(on?this.plugin.t('recordStudioEdit'):this.plugin.t('recordStudioPreview'))+'（'+modKey()+'+E）';
   this.previewBtn.setAttribute('aria-label',label);
   this.previewBtn.setAttribute('aria-pressed',String(on));
   this.previewBtn.classList.toggle('is-active',on);
   setTooltip(this.previewBtn,label);
  }
  if(this.logBtn){
   const count=this.state.sessionLog?.length??0;
   this.logBtn.hidden=count===0;
   if(count>0){
    this.logBtn.replaceChildren();
    icon(this.logBtn,'history');
    node('span',this.logBtn,'','本次 '+count+' 条');
    this.logBtn.setAttribute('aria-expanded',String(this.logOpen));
    this.logBtn.classList.toggle('is-active',this.logOpen);
   }
  }
 }

 private syncModeButtons(){
  for(const [id,btn] of this.modeButtons){
   const active=this.state.mode===id;
   btn.classList.toggle('is-active',active);
   btn.setAttribute('aria-pressed',String(active));
  }
 }

 private syncMetrics(){
  if(this.metricsEl)this.metricsEl.textContent=formatMetricsLabel(this.input?.value??this.state.text);
 }

 private renderFeedback(){
  const host=this.feedbackEl;if(!host)return;
  host.replaceChildren();
  const text=this.feedback.text;
  if(!text){host.hidden=true;return;}
  host.hidden=false;
  const span=node('span',host,'wb-studio-feedback-text'+(this.feedback.tone==='error'?' is-error':' is-ok'),text);
  if(this.lastUndo&&this.feedback.tone!=='error'){
   const undoBtn=button(host,'撤销',()=>void this.undoLastWrite(),'wb-text-button wb-studio-undo');
   undoBtn.dataset.wbFocus='studio-undo';
   span.setAttribute('aria-live','polite');
  }
 }

 private syncSubmit(){
  const btn=this.submitBtn;if(!btn)return;
  const text=(this.input?.value??this.state.text).trim();
  const entry=this.state.entry;
  if(this.state.mode==='stream'){
   btn.textContent=this.busy?'记录中…':'记入并继续';
   btn.disabled=this.busy||this.receiving>0||!text;
  }else if(entry){
   const isDirty=(this.input?.value??this.state.text)!==entry.text;
   btn.textContent=this.busy?'更新中…':isDirty?this.plugin.t('recordStudioSaveUpdate'):this.plugin.t('recordStudioSynced');
   btn.disabled=this.busy||this.receiving>0||!text||!isDirty;
  }else{
   btn.textContent=this.busy?'记录中…':this.plugin.t('recordStudioSaveNew');
   btn.disabled=this.busy||this.receiving>0||!text;
  }
  this.input?.setDisabled(this.busy);
  if(this.newBtn)this.newBtn.disabled=this.busy||(!entry&&!text);
 }

 private syncPreviewPane(){
  const on=!!this.state.preview;
  if(this.canvasWrap)this.canvasWrap.hidden=on;
  if(this.previewWrap)this.previewWrap.hidden=!on;
  if(this.dockEl)this.dockEl.querySelector<HTMLElement>('.wb-studio-toolbar')?.classList.toggle('is-disabled',on);
 }

 private togglePreview(){
  this.state.preview=!this.state.preview;
  this.syncTopControls();
  this.syncPreviewPane();
  this.persistNow();
  if(this.state.preview)this.refreshPreview();
  else this.focusEditor();
 }

 private refreshPreview(){
  const host=this.previewWrap;if(!host)return;
  const revision=++this.previewRevision;
  this.previewComponent?.unload();
  const component=new Component();component.load();
  this.previewComponent=component;
  const text=this.input?.value??this.state.text;
  const sourcePath=this.state.entry?.path??'';
  void renderMarkdownPreview(this.plugin,host,text,sourcePath,component).then(()=>{
   if(revision!==this.previewRevision||!this.state.preview)component.unload();
  });
 }

 private setMode(mode:RecordStudioMode){
  if(this.state.mode===mode)return;
  this.state.mode=mode;
  this.renderBadge();
  this.syncModeButtons();
  this.syncSubmit();
  this.persistNow();
 }

 private dismissGate(){this.gateEl?.remove();this.gateEl=undefined;}

 private requestNewEntry(){
  if(this.busy||this.receiving)return;
  if(!this.dirty){this.startFreshEntry();return;}
  if(this.gateEl){this.dismissGate();this.focusEditor();return;}
  const paper=this.contentEl.querySelector<HTMLElement>('.wb-studio-paper');
  if(!paper)return;
  const gate=this.gateEl=node('div',paper,'wb-gate wb-studio-gate');
  gate.setAttribute('role','group');
  gate.setAttribute('aria-label','当前有未保存内容');
  node('span',gate,'wb-gate-text','当前草稿尚未保存，确定放弃并新开一条吗？');
  button(gate,'放弃并新开',()=>{this.dismissGate();this.startFreshEntry();},'wb-text-button wb-gate-confirm');
  const keep=button(gate,'继续编辑',()=>{this.dismissGate();this.focusEditor();},'wb-text-button');
  this.canvasWrap?.before(gate);
  keep.focus();
 }

 private startFreshEntry(){
  this.dismissGate();
  this.state.entry=undefined;
  this.stale=false;
  this.lastUndo=undefined;
  const starter=topicPrefix(this.state.topic);
  this.state.text=starter;
  this.state.attachments=[];
  this.state.preview=false;
  if(this.input){
   this.input.commitValue(starter);
   this.input.restoreAttachments([]);
  }
  this.feedback.clear();
  this.syncAll();
  this.persistNow();
  this.focusEditor({anchor:starter.length,head:starter.length});
 }

 private pushSessionLog(row:RecordEntry){
  const item:RecordStudioLogItem={
   path:row.path,
   date:row.date,
   time:row.time,
   heading:row.heading,
   excerpt:recordExcerpt(row.text)||'记录',
   line:row.line,
   lastLine:row.lastLine,
   version:row.version,
   text:row.text,
  };
  const rest=(this.state.sessionLog??[]).filter(existing=>!(existing.path===row.path&&existing.heading===row.heading));
  this.state.sessionLog=[item,...rest].slice(0,50);
 }

 private async loadFromLog(item:RecordStudioLogItem){
  if(this.busy)return;
  if(this.dirty){
   this.feedback.set('请先保存或清空当前草稿后再载入其他记录','error');
   return;
  }
  try{
   const snapshot=await this.plugin.records.snapshot();
   const matched=(item.version?snapshot.items.find(row=>row.path===item.path&&row.version===item.version):undefined)
    ??(()=>{const byHeading=snapshot.items.filter(row=>row.path===item.path&&row.heading===item.heading);return byHeading.length===1?byHeading[0]:undefined;})();
   if(!matched){
    this.feedback.set('原记录已不存在，请打开原日记查看','error');
    return;
   }
   this.state.mode='continuous';
   this.state.entry=matched;
   this.state.text=matched.text;
   this.state.attachments=[];
   this.state.preview=false;
   this.stale=false;
   this.logOpen=false;
   if(this.input){
    this.input.commitValue(matched.text);
    this.input.restoreAttachments([]);
   }
   this.syncAll();
   this.persistNow();
   this.focusEditor();
  }catch(error){
   this.feedback.set(errorText(error),'error');
  }
 }

 private async verifyBoundEntry(){
  const entry=this.state.entry;
  if(!entry)return;
  try{
   const result=await this.plugin.records.reload(entry);
   if(!this.opened||this.state.entry?.version!==entry.version)return;
   if(result.count===1&&result.row){
    this.state.entry=result.row;
    this.stale=false;
   }else{
    this.stale=true;
   }
   this.renderBadge();
   this.renderBanner();
  }catch{void 0;}
 }

 private async rereadEntry(){
  const entry=this.state.entry;
  if(!entry||this.busy)return;
  this.busy=true;this.syncSubmit();
  try{
   const reloaded=await this.plugin.records.reload(entry);
   if(reloaded.count===1&&reloaded.row){
    this.state.entry=reloaded.row;
    this.stale=false;
    this.feedback.set('已同步最新正本句柄，草稿已保留，可以再次保存','ok');
   }else{
    this.plugin.data.invalidate(entry.path);
    const text=await this.plugin.data.read(entry.path);
    const headingMatches=scanRecords(text,entry.path,entry.date,this.plugin.records.sectionHeading()).filter(row=>row.heading===entry.heading);
    if(headingMatches.length===1){
     this.state.entry=headingMatches[0];
     this.stale=false;
     this.feedback.set('已同步最新正本句柄，草稿已保留，可以再次保存','ok');
    }else if(headingMatches.length>1){
     this.feedback.set('原日记中存在多条相同时间标题的记录，无法确定目标，可选择「另存为新记录」','error');
    }else{
     this.feedback.set('原记录已被删除或改名，可选择「另存为新记录」','error');
    }
   }
   this.renderBadge();
   this.renderBanner();
  }catch(error){
   this.feedback.set(errorText(error),'error');
  }finally{
   this.busy=false;this.syncSubmit();
  }
 }

 private async submit(){
  if(!this.opened||!this.input||this.busy||this.receiving>0||this.input.isComposing)return;
  const rawText=this.input.value;
  if(!rawText.trim()){this.feedback.set('请先输入要记录的内容','error');return;}
  this.wakeChrome();
  this.dismissGate();
  this.busy=true;
  this.syncSubmit();
  try{
   if(this.state.mode==='continuous'&&this.state.entry){
    const previous=this.state.entry;
    if(rawText===previous.text){this.busy=false;this.syncSubmit();return;}
    let undoFn:(()=>Promise<void>)|undefined;
    const updated=await this.plugin.records.edit(previous,{text:rawText},fn=>{undoFn=fn;});
    if(!this.opened)return;
    this.state.entry=updated;
    this.state.text=updated.text;
    this.stale=false;
    this.pushSessionLog(updated);
    this.lastUndo=undoFn?{undo:undoFn,previousEntry:previous,previousText:previous.text}:undefined;
    this.input.commitValue(updated.text);
    this.feedback.set('已更新 '+updated.time.slice(0,5),'ok');
    this.plugin.refresh();
    this.syncAll();
    this.persistNow();
    if(this.state.preview)this.refreshPreview();
   }else{
    const created=await this.plugin.records.create(rawText);
    if(!this.opened)return;
    this.pushSessionLog(created.row);
    this.lastUndo={undo:created.undo,previousText:rawText};
    if(this.state.mode==='continuous'){
     this.state.entry=created.row;
     this.state.text=created.row.text;
     this.stale=false;
     this.input.commitValue(created.row.text);
     this.feedback.set('已落盘 '+created.row.time.slice(0,5),'ok');
    }else{
     this.state.entry=undefined;
     this.stale=false;
     const starter=topicPrefix(this.state.topic);
     this.state.text=starter;
     this.state.attachments=[];
     this.input.commitValue(starter);
     this.input.restoreAttachments([]);
     this.feedback.set('已记下 '+created.row.time.slice(0,5),'ok');
    }
    this.plugin.refresh();
    this.syncAll();
    this.persistNow();
    if(this.state.preview)this.refreshPreview();
    else this.focusEditor();
   }
  }catch(error){
   if(!this.opened)return;
   if(error instanceof SourceError&&error.code==='stale'){
    this.stale=true;
    this.renderBadge();
    this.renderBanner();
    this.feedback.set('正本已变化，草稿已保留','error');
   }else{
    this.feedback.set(errorText(error),'error');
   }
  }finally{
   if(this.opened){this.busy=false;this.syncSubmit();}
  }
 }

 private async undoLastWrite(){
  const slot=this.lastUndo;
  if(!slot||this.busy||!this.opened)return;
  this.lastUndo=undefined;
  this.busy=true;this.syncSubmit();
  try{
   await slot.undo();
   if(!this.opened)return;
   if(slot.previousEntry){
    const reloaded=await this.plugin.records.reload(slot.previousEntry);
    this.state.entry=reloaded.row??slot.previousEntry;
    this.state.text=this.state.entry.text;
    this.input?.commitValue(this.state.text);
   }else if(slot.previousText!==undefined){
    this.state.entry=undefined;
    this.state.text=slot.previousText;
    this.input?.commitValue(slot.previousText);
    if(this.state.sessionLog?.length)this.state.sessionLog=this.state.sessionLog.slice(1);
   }
   this.stale=false;
   this.feedback.set('已撤销上次写入','ok');
   this.plugin.refresh();
   this.syncAll();
   this.persistNow();
   if(this.state.preview)this.refreshPreview();
   else this.focusEditor();
  }catch(error){
   if(this.opened)this.feedback.set(errorText(error),'error');
  }finally{
   if(this.opened){this.busy=false;this.syncSubmit();}
  }
 }

 async onClose(){
  this.opened=false;
  this.state=this.snapshotState();
  window.clearTimeout(this.saveTimer);this.saveTimer=undefined;
  window.clearTimeout(this.calmTimer);this.calmTimer=undefined;
  this.contentEl.removeEventListener('keydown',this.onKeyDown,true);
  this.unbindPrivacy?.();this.unbindPrivacy=undefined;
  this.feedback.clear();this.feedback.dispose();
  this.previewRevision++;
  this.previewComponent?.unload();this.previewComponent=undefined;
  this.dismissGate();
  this.input?.destroy();this.input=undefined;
  this.contentEl.replaceChildren();
 }
}

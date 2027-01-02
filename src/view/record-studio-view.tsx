import { Component, ItemView, Menu, Notice, Scope, setTooltip, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { createRef, render } from 'preact';
import { calendarDate, calendarShiftParts, localCalendar } from '../capture-service';
import type HomePlugin from '../main';
import { parseNoteAnnotation } from '../note-annotations';
import { demoteRecordBlockHeadings } from '../record-search';
import { parseAnnotationLink, recordExcerpt, scanRecords, type RecordEntry } from '../record-service';
import { normalizeRecordStudioState, normalizeStudioTopic, recordStudioTitle, topicPrefix, type RecordStudioLogItem, type RecordStudioMode, type RecordStudioState } from '../record-studio-state';
import { findLocalEchoes, type LocalEchoItem } from '../record-topics';
import { SourceError } from '../source';
import { errorText, modKey, nextAccessibleNameId, runAction, showMenuAt } from './dom';
import { FlashText } from './flash';
import { Icon } from './modal';
import { RecordBackfillDateModal } from './modals/record-backfill-date';
import { formatMetricsLabel, FormatToolbar, renderMarkdownPreview } from './record-compose-parts';
import { saveRecordFiles } from './record-files';
import { RecordInput, restoreRecordSelection, type RecordSelection } from './record-input';

export const RECORD_STUDIO_VIEW='daily-workbench-record-studio';
const CALM_DELAY_MS=1500;
const SAVE_STATE_DELAY_MS=250;
const tip=(label:string)=>(el:HTMLElement|null)=>{if(el)setTooltip(el,label);};

export class RecordStudioView extends ItemView {
 private state:RecordStudioState={text:'',attachments:[],mode:'continuous'};
 private input?:RecordInput;
 private opened=false;
 private busy=false;
 private receiving=0;
 private stale=false;
 private logOpen=false;
 private echoesOpen=false;
 private echoes:LocalEchoItem[]=[];
 private echoTimer?:number;
 private echoSeq=0;
 private backfillDate?:string;
 private topicEditing=false;
 private gateOpen=false;
 private readonly echoesLabelId=nextAccessibleNameId();
 private readonly logLabelId=nextAccessibleNameId();
 private pendingSelection?:RecordSelection|null;
 private lastUndo?:{undo:()=>Promise<void>;previousEntry?:RecordEntry;previousText?:string};
 private readonly feedback=new FlashText();
 private previewComponent?:Component;
 private previewRevision=0;
 private saveTimer?:number;
 private calmTimer?:number;
 private calmHits=0;
 private unbindPrivacy?:()=>void;
 private readonly previewRef=createRef<HTMLDivElement>();
 private readonly topicInputRef=createRef<HTMLInputElement>();
 private readonly topicFormRef=createRef<HTMLDivElement>();
 private readonly gateKeepRef=createRef<HTMLButtonElement>();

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
   this.scheduleEchoes();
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
   this.scheduleEchoes();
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

 private readonly onPointerMove=(event:PointerEvent)=>{
  const target=event.target as HTMLElement|null;
  if(target?.closest('.wb-studio-top,.wb-studio-dock,.wb-studio-drawer'))this.wakeChrome();
 };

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
   if(this.topicEditing){event.preventDefault();this.topicEditing=false;this.draw();return;}
   if(this.gateOpen){event.preventDefault();this.gateOpen=false;this.draw();this.focusEditor();return;}
   if(this.echoesOpen){event.preventDefault();this.echoesOpen=false;this.draw();return;}
   if(this.logOpen){event.preventDefault();this.logOpen=false;this.draw();return;}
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

 private readonly mountCanvas=(canvas:HTMLDivElement|null)=>{
  if(!canvas||!this.opened)return;
  if(!this.input){
   this.input=new RecordInput(this.app,this.plugin.data,canvas,{
    label:'专注记录正文',
    placeholder:'专注写下你的思考、复盘或长文记录…（支持 #标签、[[双链、@快捷、粘贴图片）',
    value:this.state.text,
    onChange:text=>{
     this.state.text=text;
     this.feedback.clear();
     if(!this.dirty)this.gateOpen=false;
     this.noteTyping();
     this.syncAll();
     this.schedulePersist();
     this.scheduleEchoes();
    },
    onSubmit:()=>void this.submit(),
    onUndoWrite:()=>void this.undoLastWrite(),
    onPasteFiles:async files=>{
     this.receiving++;this.draw();
     try{return await saveRecordFiles(this.plugin,files,this.state.entry?.path);}
     finally{this.receiving--;this.draw();}
    },
   });
   this.input.inputEl.classList.add('wb-studio-input');
   this.input.inputEl.dataset.wbFocus='studio-input';
   this.input.restoreAttachments(this.state.attachments);
   this.input.inputEl.addEventListener('blur',()=>this.wakeChrome());
  }else this.input.mount(canvas);
 };

 async onOpen(){
  this.opened=true;
  const root=this.contentEl;
  root.replaceChildren();
  root.classList.add('daily-workbench','home-workbench','wb-record-studio');
  root.addEventListener('keydown',this.onKeyDown,true);
  root.addEventListener('pointermove',this.onPointerMove);
  this.feedback.attach(()=>this.draw());
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.syncPrivacy(enabled));
  this.syncPrivacy(this.plugin.recordPrivacy);
  this.draw();
  this.syncAll();
  if(this.state.preview)this.refreshPreview();
  else{
   const sel=this.pendingSelection;
   this.pendingSelection=undefined;
   if(!this.plugin.recordPrivacy)window.setTimeout(()=>this.focusEditor(sel),0);
  }
  void this.verifyBoundEntry();
  this.scheduleEchoes();
 }

 private scheduleEchoes(){
  window.clearTimeout(this.echoTimer);
  this.echoTimer=window.setTimeout(()=>{
   this.echoTimer=undefined;
   void this.refreshEchoes();
  },280);
 }

 private async refreshEchoes(){
  if(!this.opened)return;
  const text=this.input?.value??this.state.text;
  if(!text.includes('#')&&!text.includes('[[')){
   if(this.echoes.length){this.echoes=[];this.echoesOpen=false;this.draw();}
   return;
  }
  const seq=++this.echoSeq;
  try{
   const [snap]=await Promise.all([
    this.plugin.records.snapshot(),
    this.plugin.data.ensureLinkCandidates().catch(()=>undefined),
   ]);
   if(!this.opened||seq!==this.echoSeq)return;
   const next=findLocalEchoes(text,snap.items,this.plugin.data,{
    sourcePath:this.state.entry?.path??'',
    excludePath:this.state.entry?.path,
    excludeHeading:this.state.entry?.heading,
    limit:8,
   });
   const prevKey=this.echoes.map(item=>item.record.path+'#'+item.record.line).join(',');
   const nextKey=next.map(item=>item.record.path+'#'+item.record.line).join(',');
   this.echoes=next;
   if(!next.length)this.echoesOpen=false;
   if(prevKey!==nextKey)this.draw();
  }catch{void 0;}
 }

 private async insertEchoLink(row:RecordEntry){
  if(!this.input||this.busy)return;
  try{
   const citation=await this.plugin.records.citation(row);
   this.input.insertSnippet(citation.link);
   this.feedback.set('已插入引用链接','ok');
  }catch(error){
   this.feedback.set(errorText(error),'error');
  }
 }

 private openStudioBackfillMenu(anchor:HTMLElement){
  const now=this.plugin.capture.environment.now();
  const today=calendarDate(localCalendar(now));
  const yesterday=calendarDate(calendarShiftParts(now,-1));
  const twoDays=calendarDate(calendarShiftParts(now,-2));
  const menu=new Menu();
  menu.addItem(item=>item.setTitle(this.plugin.t('recordBackfillYesterday')+'（'+yesterday.slice(5)+'）').setChecked(this.backfillDate===yesterday).onClick(()=>{this.backfillDate=yesterday;this.draw();}));
  menu.addItem(item=>item.setTitle(this.plugin.t('recordBackfillTwoDays')+'（'+twoDays.slice(5)+'）').setChecked(this.backfillDate===twoDays).onClick(()=>{this.backfillDate=twoDays;this.draw();}));
  menu.addItem(item=>item.setTitle(this.plugin.t('recordBackfillCustom')+'…').setIcon('calendar').onClick(()=>{
   new RecordBackfillDateModal(this.plugin,today,this.backfillDate??yesterday,picked=>{
    this.backfillDate=picked===today?undefined:picked;
    this.draw();
   }).open();
  }));
  if(this.backfillDate){
   menu.addSeparator();
   menu.addItem(item=>item.setTitle(this.plugin.t('recordBackfillToday')).setIcon('rotate-ccw').onClick(()=>{this.backfillDate=undefined;this.draw();}));
  }
  showMenuAt(anchor,menu);
 }

 private syncPrivacy(enabled:boolean){
  this.contentEl.classList.toggle('is-record-privacy',enabled);
  this.draw();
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
  this.input?.setDisabled(this.busy);
  this.draw();
  this.updateTabTitle();
 }

 private beginTopicEdit(){
  this.topicEditing=true;
  this.draw();
  window.setTimeout(()=>{
   const field=this.topicInputRef.current;
   if(field){field.focus({preventScroll:true});field.select();}
  },0);
 }

 private commitTopic(){
  const next=normalizeStudioTopic(this.topicInputRef.current?.value??'');
  this.state.topic=next;
  this.topicEditing=false;
  if(next&&!this.state.entry&&!(this.input?.value.trim())){
   const pre=topicPrefix(next);
   this.state.text=pre;
   if(this.input)this.input.value=pre;
  }
  this.syncAll();
  this.persistNow();
  this.focusEditor();
 }

 private draw(){
  if(!this.opened)return;
  const plugin=this.plugin;
  const entry=this.state.entry;
  const preview=!!this.state.preview;
  const rawText=this.input?.value??this.state.text;
  const trimmed=rawText.trim();
  const privacy=plugin.recordPrivacy;
  const privacyLabel=privacy?plugin.t('recordPrivacyOff'):plugin.t('recordPrivacyOn');
  const previewLabel=(preview?plugin.t('recordStudioEdit'):plugin.t('recordStudioPreview'))+'（'+modKey()+'+E）';
  const items=this.state.sessionLog??[];
  const logCount=items.length;
  const today=calendarDate(localCalendar(plugin.capture.environment.now()));
  const stamp=entry?(entry.date===today?'今日 ':entry.date.slice(5)+' ')+entry.time.slice(0,5):'';

  let submitLabel:string;
  let submitDisabled:boolean;
  if(this.state.mode==='stream'){
   submitLabel=this.busy?'记录中…':'记入并继续';
   submitDisabled=this.busy||this.receiving>0||!trimmed;
  }else if(entry){
   const isDirty=rawText!==entry.text;
   submitLabel=this.busy?'更新中…':isDirty?plugin.t('recordStudioSaveUpdate'):plugin.t('recordStudioSynced');
   submitDisabled=this.busy||this.receiving>0||!trimmed||!isDirty;
  }else{
   submitLabel=this.busy?'记录中…':plugin.t('recordStudioSaveNew');
   submitDisabled=this.busy||this.receiving>0||!trimmed;
  }

  const modes:[RecordStudioMode,'recordStudioModeContinuous'|'recordStudioModeStream',string][]=[
   ['continuous','recordStudioModeContinuous','落盘后保留正文，继续打磨并原位更新同一条'],
   ['stream','recordStudioModeStream','提交后清空画布，连续速记多条'],
  ];

  render(<>
   <header class="wb-studio-top">
    <div class="wb-studio-top-left">
     <div class="wb-studio-badge-wrap">
      {entry&&this.state.mode==='continuous'?(
       <button type="button" class={'wb-studio-badge is-saved'+(this.stale?' is-stale':'')} ref={tip('点击打开原日记定位行')}
        onClick={()=>runAction(()=>plugin.openTarget({kind:'note',path:entry.path,line:entry.line}))}>
        <Icon name={this.stale?'alert-triangle':'check-circle-2'}/>
        <span>{this.stale?'正本已变化 · '+stamp:'已落盘 · '+stamp}</span>
       </button>
      ):(
       <>
        <span class="wb-studio-badge is-draft">
         <Icon name="file-edit"/>
         <span>{this.backfillDate?plugin.t('recordBackfillChip').replace('{d}',this.backfillDate.slice(5)):(this.state.mode==='stream'?'连续速记 · 今日日记':plugin.t('recordStudioDraftBadge'))}</span>
        </span>
        <button type="button" class={'wb-icon-button wb-studio-date-btn'+(this.backfillDate?' is-active':'')} data-wb-focus="studio-backfill"
         aria-haspopup="menu" aria-label={plugin.t('recordBackfillBtn')} ref={tip(plugin.t('recordBackfillBtn'))}
         onClick={event=>runAction(()=>this.openStudioBackfillMenu(event.currentTarget))}>
         <Icon name="calendar-clock"/>
        </button>
       </>
      )}
     </div>
     <div class="wb-studio-topic-wrap">
      {this.topicEditing?(
       <div class="wb-studio-topic-form" ref={this.topicFormRef}>
        <input ref={this.topicInputRef} type="text" class="wb-studio-topic-input" placeholder="输入 #标签 或 [[笔记名]]"
         defaultValue={this.state.topic??''} aria-label="锁定话题前缀" data-wb-focus="studio-topic-input"
         onKeyDown={event=>{
          if(event.isComposing)return;
          if(event.key==='Enter'){event.preventDefault();this.commitTopic();}
          else if(event.key==='Escape'){event.preventDefault();this.topicEditing=false;this.draw();this.focusEditor();}
         }}
         onBlur={()=>{
          window.setTimeout(()=>{
           if(this.topicEditing&&!this.topicFormRef.current?.contains(this.contentEl.ownerDocument.activeElement)){
            this.topicEditing=false;this.draw();
           }
          },120);
         }}/>
        <button type="button" class="wb-text-button wb-studio-topic-ok" onMouseDown={e=>e.preventDefault()} onClick={()=>this.commitTopic()}>确定</button>
       </div>
      ):this.state.topic?(
       <div class="wb-studio-topic is-pinned">
        <button type="button" class="wb-studio-topic-main" ref={tip('点击修改锁定话题')} onClick={()=>this.beginTopicEdit()}>
         <Icon name="pin"/><span class="wb-studio-topic-text">{this.state.topic}</span>
        </button>
        <button type="button" class="wb-studio-topic-clear" aria-label="取消话题锁定" onClick={()=>{
         this.state.topic=undefined;this.syncAll();this.persistNow();
        }}><Icon name="x"/></button>
       </div>
      ):(
       <button type="button" class="wb-studio-topic" data-wb-focus="studio-topic-add" ref={tip('锁定 #标签 或 [[双链]]，后续新开记录自动预填')}
        onClick={()=>this.beginTopicEdit()}>
        <Icon name="pin"/><span>{plugin.t('recordStudioTopicAdd')}</span>
       </button>
      )}
     </div>
    </div>
    <div class="wb-studio-top-right">
     <button type="button" class="wb-quiet wb-labeled wb-studio-new" data-wb-focus="studio-new"
      disabled={this.busy||(!entry&&!trimmed)} ref={tip('新开一条记录')} onClick={()=>this.requestNewEntry()}>
      <Icon name="plus"/><span class="wb-label-text">{plugin.t('recordStudioNew')}</span>
     </button>
     <button type="button" class={'wb-quiet wb-labeled wb-studio-preview-toggle'+(preview?' is-active':'')} data-wb-focus="studio-preview"
      aria-label={previewLabel} aria-pressed={preview} ref={tip(previewLabel)} onMouseDown={e=>e.preventDefault()} onClick={()=>this.togglePreview()}>
      <Icon name={preview?'pencil':'book-open'}/><span class="wb-label-text">{preview?plugin.t('recordStudioEdit'):plugin.t('recordStudioPreview')}</span>
     </button>
     <button type="button" class={'wb-quiet wb-labeled wb-studio-echoes-toggle'+(this.echoesOpen?' is-active':'')} data-wb-focus="studio-echoes"
      hidden={this.echoes.length===0} aria-expanded={this.echoes.length>0?this.echoesOpen:undefined}
      onClick={()=>{this.echoesOpen=!this.echoesOpen;if(this.echoesOpen)this.logOpen=false;this.draw();}}>
      {this.echoes.length>0&&<><Icon name="sparkles"/><span>{plugin.t('studioEchoesBtn')+' '+this.echoes.length}</span></>}
     </button>
     <button type="button" class={'wb-quiet wb-labeled wb-studio-log-toggle'+(this.logOpen?' is-active':'')} data-wb-focus="studio-log"
      hidden={logCount===0} aria-expanded={logCount>0?this.logOpen:undefined}
      onClick={()=>{this.logOpen=!this.logOpen;if(this.logOpen)this.echoesOpen=false;this.draw();}}>
      {logCount>0&&<><Icon name="history"/><span>{'本次 '+logCount+' 条'}</span></>}
     </button>
     <button type="button" class={'wb-icon-button wb-privacy-toggle'+(privacy?' is-active':'')} data-wb-focus="studio-privacy"
      aria-pressed={privacy} aria-label={privacyLabel} ref={tip(privacyLabel)} onMouseDown={e=>e.preventDefault()}
      onClick={()=>plugin.setRecordPrivacy(!plugin.recordPrivacy)}>
      <Icon name={privacy?'eye-off':'eye'}/>
     </button>
    </div>
   </header>
   <section class="wb-studio-drawer wb-studio-echoes" aria-labelledby={this.echoesLabelId} hidden={!this.echoesOpen||!this.echoes.length}>
    <span hidden id={this.echoesLabelId}>{plugin.t('studioEchoesTitle')}</span>
    {this.echoesOpen&&this.echoes.length>0&&<div class="wb-studio-drawer-inner">
     <div class="wb-studio-drawer-head">
      <span class="wb-studio-drawer-title">{plugin.t('studioEchoesTitle')+'（'+this.echoes.length+' 条）'}</span>
      <button type="button" class="wb-text-button" aria-label="收起本地历史回声" onClick={()=>{this.echoesOpen=false;this.draw();}}>收起</button>
     </div>
     <div class="wb-studio-drawer-list">
      {this.echoes.map(echo=>{
       const row=echo.record;
       const ann=parseNoteAnnotation(row,plugin.data,path=>plugin.workbench.isDaily(path));
       let rawText=row.text;
       if(ann)rawText=ann.comment||'「'+ann.quote+'」';
       else if(parseAnnotationLink(rawText)){
        const cut=rawText.indexOf('\n');
        rawText=cut>=0?rawText.slice(cut+1):'';
       }
       const excerpt=recordExcerpt(plugin.data.sanitize(rawText,row.path).text)||'记录';
       const chips=[
        ...echo.matchedNotes.map(p=>p.replace(/\.md$/i,'').split('/').pop()||p),
        ...echo.matchedTags,
       ];
       return <div class="wb-studio-log-row wb-studio-echo-row" key={row.path+'#'+row.line}>
        <div class="wb-studio-echo-main">
         <span class="wb-studio-log-time">{row.date+' '+row.time.slice(0,5)}</span>
         <span class="wb-studio-echo-chips">{chips.slice(0,3).map(chip=><span class="wb-chip" key={chip}>{chip}</span>)}</span>
         <span class="wb-studio-log-excerpt">{excerpt}</span>
        </div>
        <button type="button" class="wb-text-button wb-studio-echo-insert" ref={tip('在光标处插入指向此记录的双链')}
         onClick={()=>void this.insertEchoLink(row)}>{plugin.t('studioEchoesInsert')}</button>
        <button type="button" class="wb-icon-button wb-studio-log-open" aria-label="打开原日记"
         onClick={()=>runAction(()=>plugin.openTarget({kind:'note',path:row.path,line:row.line}))}>
         <Icon name="arrow-up-right"/>
        </button>
       </div>;
      })}
     </div>
    </div>}
   </section>
   <section class="wb-studio-drawer" aria-labelledby={this.logLabelId} hidden={!this.logOpen||!logCount}>
    <span hidden id={this.logLabelId}>本次会话已写记录</span>
    {this.logOpen&&logCount>0&&<div class="wb-studio-drawer-inner">
     <div class="wb-studio-drawer-head">
      <span class="wb-studio-drawer-title">{'本次会话已写入（'+logCount+' 条）'}</span>
      <button type="button" class="wb-text-button" aria-label="收起本次已记记录" onClick={()=>{this.logOpen=false;this.draw();}}>收起</button>
     </div>
     <div class="wb-studio-drawer-list">
      {items.map(item=><div class="wb-studio-log-row" key={item.path+'#'+item.heading}>
       <button type="button" class="wb-studio-log-main" ref={tip('载入到画布继续编辑')} onClick={()=>void this.loadFromLog(item)}>
        <span class="wb-studio-log-time">{item.time.slice(0,5)}</span>
        <span class="wb-studio-log-excerpt">{item.excerpt}</span>
       </button>
       <button type="button" class="wb-icon-button wb-studio-log-open" aria-label="打开原日记"
        onClick={()=>runAction(()=>plugin.openTarget({kind:'note',path:item.path,line:item.line}))}>
        <Icon name="arrow-up-right"/>
       </button>
      </div>)}
     </div>
    </div>}
   </section>
   <div class="wb-studio-stage">
    <div class="wb-studio-paper">
     <div class="wb-studio-banner" hidden={!this.stale||!entry}>
      {this.stale&&entry&&<>
       <Icon name="alert-triangle"/>
       <span class="wb-studio-banner-text">原日记中的这条记录已在外部变化，你的草稿已完整保留。</span>
       <div class="wb-studio-banner-actions">
        <button type="button" class="wb-text-button" onClick={()=>void this.rereadEntry()}>重新读取正本</button>
        <button type="button" class="wb-text-button" onClick={()=>void plugin.openTarget({kind:'note',path:entry.path,line:entry.line})}>打开原日记</button>
        <button type="button" class="wb-text-button" onClick={()=>{
         this.state.entry=undefined;this.stale=false;this.syncAll();this.persistNow();
        }}>另存为新记录</button>
       </div>
      </>}
     </div>
     {this.gateOpen&&<div class="wb-gate wb-studio-gate" role="group" aria-label="当前有未保存内容">
      <span class="wb-gate-text">当前草稿尚未保存，确定放弃并新开一条吗？</span>
      <button type="button" class="wb-text-button wb-gate-confirm" onClick={()=>this.startFreshEntry()}>放弃并新开</button>
      <button type="button" class="wb-text-button" ref={this.gateKeepRef} onClick={()=>{this.gateOpen=false;this.draw();this.focusEditor();}}>继续编辑</button>
     </div>}
     <div class="wb-studio-canvas" hidden={preview} ref={this.mountCanvas}/>
     <div class="wb-studio-preview" hidden={!preview} ref={this.previewRef}/>
     <footer class="wb-studio-dock">
      <div class="wb-studio-dock-left">
       {this.input&&<FormatToolbar input={this.input} quickInsert className={'wb-studio-toolbar'+(preview?' is-disabled':'')}/>}
      </div>
      <div class="wb-studio-dock-right">
       <div class="wb-studio-mode-switch" role="group" aria-label="写入模式">
        {modes.map(([id,labelKey,tipText])=>{
         const active=this.state.mode===id;
         return <button type="button" key={id} class={'wb-studio-mode-btn'+(active?' is-active':'')} data-wb-focus={'studio-mode-'+id}
          aria-pressed={active} ref={tip(tipText)} onClick={()=>this.setMode(id)}>{plugin.t(labelKey)}</button>;
        })}
       </div>
       <span class="wb-studio-metrics">{formatMetricsLabel(rawText)}</span>
       <div class="wb-studio-feedback" role="status" aria-live="polite" hidden={!this.feedback.text}>
        {this.feedback.text&&<>
         <span class={'wb-studio-feedback-text'+(this.feedback.tone==='error'?' is-error':' is-ok')}
          aria-live={this.lastUndo&&this.feedback.tone!=='error'?'polite':undefined}>{this.feedback.text}</span>
         {this.lastUndo&&this.feedback.tone!=='error'&&<button type="button" class="wb-text-button wb-studio-undo" data-wb-focus="studio-undo"
          onClick={()=>void this.undoLastWrite()}>撤销</button>}
        </>}
       </div>
       <button type="button" class="wb-primary wb-studio-submit" data-wb-focus="studio-submit" disabled={submitDisabled}
        onClick={()=>void this.submit()}>{submitLabel}</button>
      </div>
     </footer>
    </div>
   </div>
  </>,this.contentEl);
 }

 private togglePreview(){
  this.state.preview=!this.state.preview;
  this.draw();
  this.persistNow();
  if(this.state.preview)this.refreshPreview();
  else this.focusEditor();
 }

 private refreshPreview(){
  const host=this.previewRef.current;if(!host)return;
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
  this.draw();
  this.persistNow();
 }

 private requestNewEntry(){
  if(this.busy||this.receiving)return;
  if(!this.dirty){this.startFreshEntry();return;}
  if(this.gateOpen){this.gateOpen=false;this.draw();this.focusEditor();return;}
  this.gateOpen=true;
  this.draw();
  this.gateKeepRef.current?.focus();
 }

 private startFreshEntry(){
  this.gateOpen=false;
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
   this.draw();
  }catch{void 0;}
 }

 private async rereadEntry(){
  const entry=this.state.entry;
  if(!entry||this.busy)return;
  this.busy=true;this.syncAll();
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
   this.draw();
  }catch(error){
   this.feedback.set(errorText(error),'error');
  }finally{
   this.busy=false;this.syncAll();
  }
 }

 private async submit(){
  if(!this.opened||!this.input||this.busy||this.receiving>0||this.input.isComposing)return;
  const rawText=this.input.value;
  if(!rawText.trim()){this.feedback.set('请先输入要记录的内容','error');return;}
  const demoted=demoteRecordBlockHeadings(rawText);
  const submitText=demoted.text;
  if(demoted.demoted>0)new Notice(this.plugin.t('recordHeadingDemoted'));
  this.wakeChrome();
  this.gateOpen=false;
  this.busy=true;
  this.syncAll();
  try{
   if(this.state.mode==='continuous'&&this.state.entry){
    const previous=this.state.entry;
    if(submitText===previous.text){this.busy=false;this.syncAll();return;}
    let undoFn:(()=>Promise<void>)|undefined;
    const updated=await this.plugin.records.edit(previous,{text:submitText},fn=>{undoFn=fn;});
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
    const targetDate=this.backfillDate;
    const created=await this.plugin.records.create(submitText,targetDate);
    if(!this.opened)return;
    this.backfillDate=undefined;
    this.pushSessionLog(created.row);
    this.lastUndo={undo:created.undo,previousText:submitText};
    if(this.state.mode==='continuous'){
     this.state.entry=created.row;
     this.state.text=created.row.text;
     this.stale=false;
     this.input.commitValue(created.row.text);
     this.feedback.set((targetDate?'已补记 '+targetDate.slice(5)+' ':'已落盘 ')+created.row.time.slice(0,5),'ok');
    }else{
     this.state.entry=undefined;
     this.stale=false;
     const starter=topicPrefix(this.state.topic);
     this.state.text=starter;
     this.state.attachments=[];
     this.input.commitValue(starter);
     this.input.restoreAttachments([]);
     this.feedback.set((targetDate?'已补记 '+targetDate.slice(5)+' ':'已记下 ')+created.row.time.slice(0,5),'ok');
    }
    this.plugin.refresh();
    this.syncAll();
    this.persistNow();
    this.scheduleEchoes();
    if(this.state.preview)this.refreshPreview();
    else this.focusEditor();
   }
  }catch(error){
   if(!this.opened)return;
   if(error instanceof SourceError&&error.code==='stale'){
    this.stale=true;
    this.draw();
    this.feedback.set('正本已变化，草稿已保留','error');
   }else{
    this.feedback.set(errorText(error),'error');
   }
  }finally{
   if(this.opened){this.busy=false;this.syncAll();}
  }
 }

 private async undoLastWrite(){
  const slot=this.lastUndo;
  if(!slot||this.busy||!this.opened)return;
  this.lastUndo=undefined;
  this.busy=true;this.syncAll();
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
   if(this.opened){this.busy=false;this.syncAll();}
  }
 }

 async onClose(){
  this.opened=false;
  this.state=this.snapshotState();
  window.clearTimeout(this.saveTimer);this.saveTimer=undefined;
  window.clearTimeout(this.calmTimer);this.calmTimer=undefined;
  window.clearTimeout(this.echoTimer);this.echoTimer=undefined;
  this.contentEl.removeEventListener('keydown',this.onKeyDown,true);
  this.contentEl.removeEventListener('pointermove',this.onPointerMove);
  this.unbindPrivacy?.();this.unbindPrivacy=undefined;
  this.feedback.clear();this.feedback.dispose();
  this.previewRevision++;
  this.previewComponent?.unload();this.previewComponent=undefined;
  this.gateOpen=false;
  render(null,this.contentEl);
  this.input?.destroy();this.input=undefined;
  this.contentEl.replaceChildren();
 }
}

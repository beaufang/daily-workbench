import { ItemView, setTooltip, TFile, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type HomePlugin from '../main';
import { CaptureDraft } from '../capture-service';
import { RECORD_INPUT_HEIGHT_MAX, RECORD_INPUT_HEIGHT_MIN, recordDraftState, type RecordDraftState } from '../record-draft';
import { recordExcerpt, type RecordEntry } from '../record-service';
import { recordMentionPaths } from '../record-topics';
import { button, errorText, icon, modKey, node } from './dom';
import { RecordEditor } from './record-editor';
import { RecordEditModal } from './modals/record-edit';
import { RecordInput } from './record-input';
import { saveRecordFiles } from './record-files';
import { FlashText } from './flash';

export const RECORD_SIDEBAR_VIEW='obsidian-home-record';
export class RecordSidebarView extends ItemView {
 private state:RecordDraftState={text:'',attachments:[]};
 private input?:RecordInput;
 private submitButton?:HTMLButtonElement;
 private retryButton?:HTMLButtonElement;
 private status?:HTMLElement;
 private resizer?:HTMLElement;
 private contextWrap?:HTMLElement;
 private historyWrap?:HTMLElement;
 private activeNotePath?:string;
 private historyExpanded=true;
 private historyRenderSeq=0;
 private inlineEditor?:RecordEditor;
 private inlineSource?:RecordEntry;
 private dragCleanup?:()=>void;
 private readonly draft:CaptureDraft;
 private receiving=0;
 private closed=true;
 private unbindPrivacy?:()=>void;
 private readonly onKeyDown=(event:KeyboardEvent)=>{
  if(!event.isComposing&&event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'){
   event.preventDefault();event.stopPropagation();
   this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);
  }
 };
 private readonly feedback=new FlashText();
 constructor(leaf:WorkspaceLeaf,readonly plugin:HomePlugin){super(leaf);this.draft=new CaptureDraft(plugin.capture);}
 getViewType(){return RECORD_SIDEBAR_VIEW;}
 getDisplayText(){return '记录框';}
 getIcon(){return 'square-pen';}
 override getState(){return {text:this.input?.value??this.state.text,attachments:this.input?.attachmentPaths??[...this.state.attachments],height:this.state.height};}
 override async setState(value:unknown,result:ViewStateResult){
  if(value&&typeof value==='object'&&('text' in value||'attachments' in value)){
   this.state=recordDraftState(value);
   await this.input?.readyToRender();
   if(this.input){this.input.value=this.state.text;this.input.restoreAttachments(this.state.attachments);this.applyHeight(this.state.height);}
  }
  this.sync();await super.setState(this.getState(),result);
 }
 async onOpen(){
  this.closed=false;const el=this.contentEl;el.replaceChildren();el.classList.add('obsidian-home','home-workbench','wb-record-sidebar');
  el.addEventListener('keydown',this.onKeyDown,true);
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.syncPrivacy(enabled));
  this.syncPrivacy(this.plugin.recordPrivacy);
  const form=node('section',el,'wb-sidebar-composer');node('h2',form,'wb-sidebar-title','随手记录');
  this.contextWrap=node('div',form,'wb-sidebar-context');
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
  this.updateActiveNote(this.app.workspace.getActiveFile());
  void this.selectTarget();
 }
 refreshHistory(path?:string){
  if(this.closed)return;
  if(path!==undefined&&!this.plugin.workbench.isDaily(path)&&path!==this.activeNotePath)return;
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
  if(path!==this.activeNotePath&&this.inlineEditor&&!this.inlineEditor.dirty)this.closeInlineEditor();
  this.activeNotePath=path;
  this.paintContext();
  void this.paintHistory();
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
  icon(pill,on?'link-2':'link-2-off');
  node('span',pill,'',on?'关联 [['+name+']]':'未关联 '+name);
 }
 private paintHistoryCardMeta(card:HTMLElement,row:RecordEntry,editing:boolean){
  const meta=node('div',card,'wb-sidebar-history-meta');
  const date=node('span',meta,'wb-sidebar-history-date',row.date+' '+row.time.slice(0,5));
  setTooltip(date,row.time);
  const actions=node('div',meta,'wb-sidebar-history-actions');
  const act=(iconName:string,label:string,run:()=>unknown)=>{
   const btn=button(actions,'',run,'wb-icon-button wb-sidebar-history-act');
   icon(btn,iconName);
   btn.setAttribute('aria-label',label);
   setTooltip(btn,label);
   return btn;
  };
  if(!editing){
   act('pencil','原位编辑（或双击）',()=>this.editHistoryItem(card,row));
   act('maximize-2','弹窗长文编辑',()=>this.editHistoryModal(row));
  }
  act('book-open','打开所在日记',()=>this.plugin.openTarget({kind:'note',path:row.path,line:row.line}));
 }
 private editHistoryItem(card:HTMLElement,row:RecordEntry){
  if(this.inlineEditor&&this.isInlineRow(row)){this.inlineEditor.focus();return;}
  const open=()=>{
   const switching=!!this.inlineEditor;
   this.closeInlineEditor();
   this.inlineSource={...row};
   card.replaceChildren();
   card.classList.add('is-editing');
   this.paintHistoryCardMeta(card,row,true);
   const finish=(saved=false)=>{
    this.closeInlineEditor();
    if(saved)this.feedback.set('已保存记录修改');
    void this.paintHistory();
   };
   this.inlineEditor=new RecordEditor(this.plugin,row,card,{
    close:()=>finish(false),
    saved:()=>finish(true),
    seamless:true,
   });
   this.inlineEditor.focus();
   if(switching)void this.paintHistory();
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
    this.mountDetachedEditor(host);
    this.inlineEditor.input.restoreFocus();
    return;
   }
   this.closeInlineEditor();
   host.replaceChildren();
   return;
  }
  try{
   await this.plugin.data.ensureLinkCandidates();
   const snapshot=await this.plugin.records.snapshot();
   await this.inlineEditor?.input.readyToRender();
   if(this.closed||this.activeNotePath!==path||this.historyRenderSeq!==seq)return;
   const related=snapshot.items.filter(row=>recordMentionPaths(row,this.plugin.data).includes(path));
   const shown=related.slice(0,12);
   this.inlineEditor?.input.beforeRender();
   host.replaceChildren();
   const head=button(host,'',()=>{this.historyExpanded=!this.historyExpanded;void this.paintHistory();},'wb-sidebar-history-head');
   icon(head,this.historyExpanded?'chevron-down':'chevron-right');
   node('span',head,'','此笔记的历史记录（'+related.length+'）');
   const mountedInline=this.historyExpanded&&shown.some(row=>this.isInlineRow(row));
   if(this.inlineEditor&&!mountedInline)this.mountDetachedEditor(host);
   if(!this.historyExpanded){
    if(this.inlineEditor&&host.contains(this.inlineEditor.el))this.inlineEditor.input.restoreFocus();
    return;
   }
   if(!related.length){
    node('p',host,'wb-hint','暂无提及当前笔记的历史记录。');
    if(this.inlineEditor&&host.contains(this.inlineEditor.el))this.inlineEditor.input.restoreFocus();
    return;
   }
   const list=node('div',host,'wb-sidebar-history-list');
   for(const row of shown){
    const card=node('article',list,'wb-sidebar-history-item');
    card.dataset.wbHistoryRecord=row.path+'#'+row.line;
    if(this.inlineEditor&&this.isInlineRow(row)){
     card.classList.add('is-editing');
     this.paintHistoryCardMeta(card,row,true);
     this.inlineEditor.mount(card);
     continue;
    }
    this.paintHistoryCardMeta(card,row,false);
    node('div',card,'wb-sidebar-history-text',recordExcerpt(this.plugin.data.sanitize(row.text,row.path).text));
    card.addEventListener('dblclick',event=>{
     const target=event.target as HTMLElement|null;
     if(target?.closest('a,button,input,[contenteditable],.wb-record-editor'))return;
     event.preventDefault();
     this.editHistoryItem(card,row);
    });
   }
   if(this.inlineEditor&&host.contains(this.inlineEditor.el))this.inlineEditor.input.restoreFocus();
  }catch{}
 }
 private changed(){if(!this.closed)this.app.workspace.requestSaveLayout();}
 private sync(message=''){
  if(this.closed)return;
  if(this.submitButton)this.submitButton.disabled=this.draft.busy||this.receiving>0||!this.draft.target||!this.input?.value.trim();
  if(this.status){this.status.textContent=message||(this.draft.error?'写入不可用，草稿已保留。':this.receiving?'正在保存附件…':this.draft.busy?'正在记录…':this.feedback.text||modKey()+' + Enter');this.status.classList.toggle('is-error',!!this.draft.error);}
  if(this.retryButton)this.retryButton.hidden=!!this.draft.target&&!this.draft.error;
 }
 private async selectTarget(){await this.draft.select('daily');this.sync();}
 private heightCeiling(){return Math.max(RECORD_INPUT_HEIGHT_MIN+120,Math.round(window.innerHeight*0.9));}
 private clampHeight(value:number){return Math.min(this.heightCeiling(),Math.max(RECORD_INPUT_HEIGHT_MIN,Math.round(value)));}
 private applyHeight(height?:number){
  if(!this.input)return;
  const el=this.input.inputEl;
  if(height===undefined){el.style.removeProperty('min-height');el.style.removeProperty('height');el.style.removeProperty('max-height');}
  else{el.style.minHeight='0';el.style.maxHeight='none';el.style.height=height+'px';}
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
  const base=this.input.inputEl.getBoundingClientRect().height;const start=event.clientY;let last=base;
  const move=(moveEvent:PointerEvent)=>{if(this.closed)return;last=this.clampHeight(base+(moveEvent.clientY-start));this.applyHeight(last);};
  const up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);document.body.classList.remove('wb-resizing');document.body.style.removeProperty('cursor');this.dragCleanup=undefined;
   if(this.closed)return;
   const height=Math.round(last);this.applyHeight(height);
   if(height!==Math.round(base)){this.state={...this.state,height};this.changed();}};
  document.body.classList.add('wb-resizing');document.body.style.cursor='row-resize';
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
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
  const input=this.input,submit=this.submitButton;if(!input||!submit||this.closed||this.draft.busy||this.receiving||input.isComposing||!input.value.trim())return;
  input.setDisabled(true);submit.disabled=true;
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
  this.draft.input=body;const pending=this.draft.submit();this.sync();const ok=await pending;
  if(this.closed)return;
  input.setDisabled(false);
  if(ok){input.value='';input.restoreAttachments([]);this.state={text:'',attachments:[]};this.changed();this.plugin.refresh();void this.paintHistory();}
  if(ok)this.feedback.set('已记录');else this.sync('写入不可用，草稿已保留。');input.inputEl.focus({preventScroll:true});
 }
 private async undoRecord(){
  try{if(await this.draft.undoLast()){this.feedback.set('已撤销记录');this.plugin.refresh();}}
  catch(error){this.sync(errorText(error));}
 }
 private syncPrivacy(enabled:boolean){
  this.contentEl.classList.toggle('is-record-privacy',enabled);
  const active=this.contentEl.ownerDocument.activeElement;
  if(enabled&&(active===this.input?.inputEl||active===this.inlineEditor?.input.inputEl))(active as HTMLElement).blur();
 }
 async onClose(){this.contentEl.removeEventListener('keydown',this.onKeyDown,true);this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.feedback.clear();this.feedback.dispose();this.dragCleanup?.();this.dragCleanup=undefined;this.closeInlineEditor();this.state=this.getState();this.closed=true;this.input?.destroy();this.input=undefined;this.contentEl.replaceChildren();}
}

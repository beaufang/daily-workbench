import { Component, MarkdownRenderer, Modal, Notice } from 'obsidian';
import { calendarDate, calendarShiftParts, localCalendar } from '../../capture-service';
import type HomePlugin from '../../main';
import { markdownTags } from '../../markdown-tokens';
import { sampleNoteHighlights, scanNoteHighlights, type NoteHighlight } from '../../note-highlights';
import { extractReadingSelectionContext, extractSelectionContext, stripHighlightMarks } from '../../note-annotations';
import { NoteAnnotateModal } from './note-annotate';
import { demoteEmbeds } from '../../record-render';
import { type RecordEntry } from '../../record-service';
import { historicalRecords, recordTopics, reviewSample, sampleVaultNotes, type VaultReviewNote } from '../../record-topics';
import { hardenRendered } from '../../render-safe';
import { accessibleName, button, errorText, icon, node } from '../dom';
import { RecordDistillModal } from './record-distill';

export type RecordReviewMode='history'|'random'|'vault'|'highlights';

interface RecordReviewHost {
 annotate(row:RecordEntry,onSaved:()=>void):void;
 annotateHighlight?(item:NoteHighlight,onSaved:()=>void):void;
 promote(row:RecordEntry):Promise<boolean>;
 distill?(rows:readonly RecordEntry[],onSaved?:(path:string)=>void):void;
 promoteVaultNote?(note:VaultReviewNote):Promise<boolean>;
 stageVaultNote?(note:VaultReviewNote):Promise<void>;
 reveal(row:RecordEntry):void;
 undo?():Promise<void>;
 closed():void;
}

const highlightMarkerColors=new Map([
 ['🔴','red'],['🟠','orange'],['🟡','yellow'],['🟢','green'],['🔵','blue'],
 ['🟣','purple'],['🟤','brown'],['⚫','black'],['⚪','white'],
]);
const leadingCharacter=/^\s*(\S)[\uFE0E\uFE0F]?\s*/u;

function tintHighlightExcerpt(content:HTMLElement){
 const text=content.textContent??'';
 const marker=leadingCharacter.exec(text);
 if(!marker)return;
 const color=highlightMarkerColors.get(marker[1]);
 if(!color||!text.slice(marker[0].length).trim())return;
 const walker=content.ownerDocument.createTreeWalker(content,NodeFilter.SHOW_TEXT);
 while(walker.nextNode()){
  const lead=walker.currentNode as Text;
  if(!lead.data.trim())continue;
  if(lead.parentElement?.closest('code,pre'))return;
  lead.data=lead.data.replace(leadingCharacter,'');
  content.dataset.highlightColor=color;
  return;
 }
}

export class RecordReviewModal extends Modal {
 private closed=false;
 private busy=false;
 private canUndo=false;
 private mode:RecordReviewMode='random';
 private range:'older'|'all'|'tag'|'note'|'starred'='older';
 private tag='';
 private note='';
 private history?:RecordEntry[];
 private historyLoading=false;
 private historyError='';
 private batch:RecordEntry[]=[];
 private vaultBatch:VaultReviewNote[]=[];
 private highlightBatch:NoteHighlight[]=[];
 private highlightRequest?:AbortController;
 private highlightError='';
 private today='';
 private before='';
 private statusText='';
 private statusTone:'ok'|'error'='ok';
 private renderComponent?:Component;
 private renderRevision=0;
 private readonly annotated=new Set<string>();
 private readonly annotatedHighlights=new Set<string>();
 private readonly promoted=new Set<string>();
 private readonly distilled=new Set<string>();
 private unbindPrivacy?:()=>void;
 private readonly onKeyDown=(event:KeyboardEvent)=>{
  if(!event.isComposing&&event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'){
   event.preventDefault();event.stopPropagation();
   this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);
   return;
  }
  if(this.busy||!this.canUndo||!this.host.undo)return;
  if(!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey||event.key.toLowerCase()!=='z')return;
  const target=event.target as HTMLElement|null;
  if(target&&(target.tagName==='INPUT'||target.tagName==='TEXTAREA'||target.isContentEditable))return;
  event.preventDefault();
  void this.runUndo();
 };

 constructor(readonly plugin:HomePlugin,private readonly host:RecordReviewHost,mode:RecordReviewMode='random'){super(plugin.app);this.mode=mode;}

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-review-modal');
  this.titleEl.textContent=this.plugin.t('review');
  this.titleEl.classList.add('wb-modal-title');
  this.contentEl.classList.add('wb-modal','wb-record-review');
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.syncPrivacy(enabled));
  this.syncPrivacy(this.plugin.recordPrivacy);
  this.modalEl.addEventListener('keydown',this.onKeyDown,true);
  const now=this.plugin.capture.environment.now();
  this.today=calendarDate(localCalendar(now));
  this.before=calendarDate(calendarShiftParts(now,-30));
  this.showMode(this.mode);
 }
 private syncPrivacy(enabled:boolean){
  this.modalEl.classList.toggle('is-record-privacy',enabled);
  this.contentEl.classList.toggle('is-record-privacy',enabled);
 }
 onClose(){
  this.closed=true;
  this.highlightRequest?.abort();
  this.unbindPrivacy?.();this.unbindPrivacy=undefined;
  this.modalEl.removeEventListener('keydown',this.onKeyDown,true);
  this.renderComponent?.unload();
  this.renderComponent=undefined;
  this.host.closed();
 }
 private setBusy(busy:boolean){
  this.busy=busy;
  for(const el of Array.from(this.contentEl.querySelectorAll<HTMLButtonElement|HTMLSelectElement>('button,select'))){
   el.disabled=busy||el.dataset.wbLocked==='1';
  }
 }
 private async runUndo(){
  if(this.busy||!this.host.undo)return;
  this.setBusy(true);
  try{
   await this.host.undo();
   if(this.closed)return;
   this.canUndo=false;
   this.statusText='已撤销上次操作';
   this.statusTone='ok';
   void this.draw();
  }catch(error){
   if(this.closed)return;
   this.statusText=errorText(error);
   this.statusTone='error';
   void this.draw();
  }finally{
   if(!this.closed)this.setBusy(false);
  }
 }
 private async load(){
  if(this.historyLoading)return;
  this.historyLoading=true;
  this.historyError='';
  void this.draw();
  try{
   const snapshot=await this.plugin.records.snapshot();
   if(this.closed)return;
   this.history=snapshot.items.filter(row=>row.date<this.today&&this.plugin.data.allowed(row.path));
   if(this.mode==='random')this.pick();
  }catch(error){
   this.historyError=errorText(error);
  }finally{
   this.historyLoading=false;
   if(!this.closed&&(this.mode==='history'||this.mode==='random'))void this.draw();
  }
 }
 showMode(mode:RecordReviewMode){
  if(this.mode!==mode&&this.highlightRequest){
   this.highlightRequest.abort();
   this.highlightRequest=undefined;
  }
  this.mode=mode;
  if(mode==='highlights'){
   if(this.highlightBatch.length)void this.draw();
   else void this.pickHighlights();
   return;
  }
  if(mode==='history'||mode==='random'){
   if(!this.history&&!this.historyLoading&&!this.historyError){void this.load();return;}
   if(mode==='random'&&!this.batch.length)this.pick();
  }
  void this.draw();
  if(mode==='vault'&&!this.vaultBatch.length)void this.pickVault().then(()=>{if(!this.closed&&this.mode==='vault')void this.draw();});
 }
 private pick(){
  const rows=(this.history??[]).filter(row=>this.plugin.data.allowed(row.path));
  this.batch=reviewSample(
   rows,
   this.range==='older'?this.before:'',
   this.range==='tag'?this.tag:'',
   this.batch,
   Math.random,
   {note:this.range==='note'?this.note:undefined,starredOnly:this.range==='starred',data:this.plugin.data}
  );
 }
 private async pickVault(){
  this.vaultBatch=await sampleVaultNotes(
   this.plugin.data,
   this.plugin.settings.reviewVaultFolders,
   this.vaultBatch.map(item=>item.path),
   3
  );
 }
 private async pickHighlights(){
  if(this.highlightRequest)return;
  const folders=[...this.plugin.settings.reviewVaultFolders];
  if(!folders.length){this.highlightBatch=[];void this.draw();return;}
  const request=new AbortController();
  this.highlightRequest=request;
  this.highlightError='';
  void this.draw();
  try{
   const batch=await sampleNoteHighlights(this.plugin.data,folders,this.highlightBatch,request.signal);
   if(!request.signal.aborted)this.highlightBatch=batch;
  }catch{
   if(!request.signal.aborted)this.highlightError=this.plugin.t('highlightsReadError');
  }finally{
   if(this.highlightRequest===request){
    this.highlightRequest=undefined;
    if(!this.closed&&this.mode==='highlights')void this.draw();
   }
  }
 }
 private highlightAllowed(path:string){
  return this.plugin.data.allowed(path)&&this.plugin.settings.reviewVaultFolders.some(folder=>path===folder||path.startsWith(folder+'/'));
 }
 private async openHighlight(item:NoteHighlight){
  if(!this.highlightAllowed(item.path))throw Error(this.plugin.t('highlightsReadError'));
  const candidates=scanNoteHighlights(await this.plugin.data.read(item.path),item.path).filter(match=>match.text===item.text);
  const target=candidates.reduce<NoteHighlight|undefined>((closest,match)=>
   !closest||Math.abs(match.offset-item.offset)<Math.abs(closest.offset-item.offset)?match:closest,undefined);
  if(!target)throw Error(this.plugin.t('highlightMoved'));
  if(this.closed||!this.highlightAllowed(item.path))return;
  this.close();
  await this.plugin.openTarget({kind:'note',path:target.path,line:target.line});
 }
 private async renderHighlights(list:HTMLElement,component:Component,revision:number){
  const t=(key:Parameters<HomePlugin['t']>[0])=>this.plugin.t(key);
  if(this.highlightRequest){
   const status=node('p',list,'wb-review-note',t('highlightsLoading'));
   status.setAttribute('role','status');
   return;
  }
  const items=this.highlightBatch.filter(item=>this.highlightAllowed(item.path));
  const configured=this.plugin.settings.reviewVaultFolders.length>0;
  if(this.highlightError||!items.length||!configured){
   const empty=node('div',list,'wb-empty wb-review-empty');
   icon(empty,configured?'highlighter':'folder-search');
   const copy=node('p',empty,'',this.highlightError||(configured?t('highlightsEmpty'):t('highlightsFolders')));
   copy.setAttribute('role',this.highlightError?'alert':'status');
   if(!configured)button(empty,t('reviewSettings'),()=>{this.close();this.plugin.openSettings();},'wb-review-pill');
   return;
  }
  for(const [index,item] of items.entries()){
   if(this.closed||revision!==this.renderRevision||!this.highlightAllowed(item.path))return;
   const card=list.ownerDocument.createElement('article');
   card.className='wb-review-card wb-review-highlight-card';
   const source=node('header',card,'wb-review-card-head wb-highlight-source');
   const slash=item.path.lastIndexOf('/');
   const name=item.path.slice(slash+1).replace(/\.md$/i,'');
   const open=button(source,name,()=>this.openHighlight(item),'wb-review-highlight-open');
   open.dataset.wbFocus='review-highlight-source-'+index;
   open.setAttribute('aria-description',t('highlightOpen'));
   if(slash>0)node('span',source,'wb-chip',item.path.slice(0,slash));
   const hlKey=item.path+'#'+item.offset;
   if(this.annotatedHighlights.has(hlKey))node('span',source,'wb-review-stat is-accent',t('highlightAnnotatedBadge'));
   const annBtn=button(source,'',()=>void this.annotateHighlightCard(item,hlKey),'wb-review-pill wb-highlight-annotate-btn');
   annBtn.dataset.wbFocus='review-highlight-annotate-'+index;
   annBtn.setAttribute('aria-label',t('highlightAnnotateBtn'));
   icon(annBtn,'message-square');
   node('span',annBtn,'',t('highlightAnnotateBtn'));
   annBtn.addEventListener('click',event=>event.stopPropagation());
   const body=node('div',card,'wb-record-text wb-review-text wb-review-highlight');
   const excerpt=this.plugin.data.sanitize(item.text,item.path).text;
   try{
    await MarkdownRenderer.render(this.plugin.app,demoteEmbeds(excerpt),body,item.path,component);
    if(this.closed||revision!==this.renderRevision)return;
    hardenRendered(body,()=>null,item.path);
    for(const link of Array.from(body.querySelectorAll('a')))link.replaceWith(...Array.from(link.childNodes));
   }catch{
    if(this.closed||revision!==this.renderRevision)return;
    body.textContent=excerpt;
   }
   tintHighlightExcerpt(body);
   card.addEventListener('click',event=>{
    const target=event.target as HTMLElement|null;
    if(target?.closest('button')||card.ownerDocument.getSelection()?.isCollapsed===false)return;
    open.click();
   });
   list.append(card);
  }
 }
 private async annotateHighlightCard(item:NoteHighlight,hlKey:string){
  if(this.busy||!this.highlightAllowed(item.path))return;
  const finish=()=>{
   this.annotatedHighlights.add(hlKey);
   this.canUndo=true;
   this.statusText=this.plugin.t('noteAnnotateSaved');
   this.statusTone='ok';
   if(!this.closed)void this.draw();
  };
  if(this.host.annotateHighlight){
   this.host.annotateHighlight(item,finish);
   return;
  }
  try{
   const raw=await this.plugin.data.read(item.path);
   if(this.closed)return;
   const closeAt=raw.indexOf('==',item.offset+2);
   const extracted=(closeAt>=0?extractSelectionContext(raw,item.offset,closeAt+2):null)??extractReadingSelectionContext(raw,stripHighlightMarks(item.text));
   const noteName=item.path.replace(/\.md$/i,'').split('/').pop()||item.path;
   new NoteAnnotateModal(this.plugin,{
    notePath:item.path,
    noteName,
    ...(extracted?.heading?{heading:extracted.heading}:{}),
    quote:extracted?.quote||stripHighlightMarks(item.text),
    ...(extracted?.quoteMeta?{quoteMeta:extracted.quoteMeta}:{}),
   },()=>finish(),{fromHighlight:true}).open();
  }catch(error){
   if(!this.closed){this.statusText=errorText(error);this.statusTone='error';void this.draw();}
  }
 }
 private rowKey(row:RecordEntry){return row.path+'#'+row.heading;}
 private async draw(){
  const revision=++this.renderRevision;
  const el=this.contentEl;
  const focused=el.ownerDocument.activeElement;
  const focus=focused instanceof HTMLElement&&el.contains(focused)?focused.dataset.wbFocus:undefined;
  const restoreFocus=()=>Array.from(el.querySelectorAll<HTMLElement>('[data-wb-focus]')).find(control=>control.dataset.wbFocus===focus)?.focus({preventScroll:true});
  this.renderComponent?.unload();
  const component=new Component();component.load();
  this.renderComponent=component;
  el.replaceChildren();

  const head=node('div',el,'wb-review-head');
  const tabs=node('div',head,'wb-review-tabs');
  tabs.setAttribute('role','group');accessibleName(tabs,this.plugin.t('reviewModes'));
  for(const [mode,label] of [['random','reviewRandom'],['highlights','reviewHighlights'],['vault','vaultReview'],['history','reviewHistory']] as const){
   const tab=button(tabs,this.plugin.t(label),()=>{if(this.mode!==mode)this.showMode(mode);},'wb-review-tab'+(this.mode===mode?' is-active':''));
   tab.dataset.wbFocus='review-mode-'+mode;
   tab.setAttribute('aria-pressed',String(this.mode===mode));
  }

  if((this.mode==='history'||this.mode==='random')&&!this.history){
   const message=node('div',el,'wb-empty wb-review-empty');
   const copy=node('p',message,this.historyError?'wb-warning':'',this.historyError||'正在读取历史记录…');
   copy.setAttribute('role',this.historyError?'alert':'status');
   if(this.historyError)button(message,'重新读取',()=>this.load(),'wb-text-button');
   restoreFocus();
   return;
  }
  const history=(this.history??[]).filter(row=>this.plugin.data.allowed(row.path));
  let rows:RecordEntry[]=[];
  if(this.mode==='history'){
   const selection=historicalRecords(history,this.today);
   rows=selection.records;
   if(selection.fallback&&rows.length)node('p',el,'wb-review-note','这一天没有往年记录，先看看往年同月。');
  }else if(this.mode==='random'){
   await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
   if(this.closed||revision!==this.renderRevision)return;
   const filters=node('div',head,'wb-review-controls');
   const range=node('select',filters,'wb-review-select');
   range.dataset.wbFocus='review-range';range.setAttribute('aria-label','随机漫步范围');
   for(const [key,label] of [['older','30 天前'],['all','全部历史'],['note','指定笔记'],['tag','指定标签'],['starred','仅星标']] as const)node('option',range,'',label).value=key;
   range.value=this.range;
   const topics=recordTopics(history,this.plugin.data);
   const tags=topics.tags.map(([tag])=>tag);
   const notes=topics.notes;
   range.addEventListener('change',()=>{
    this.range=range.value as typeof this.range;
    if(this.range==='tag'&&!tags.includes(this.tag))this.tag=tags[0]??'';
    if(this.range==='note'&&!notes.some(([path])=>path===this.note))this.note=notes[0]?.[0]??'';
    this.pick();void this.draw();
   });
   if(this.range==='tag'){
    const select=node('select',filters,'wb-review-select');
    select.dataset.wbFocus='review-tag';select.setAttribute('aria-label','随机漫步标签');
    if(!tags.length){
     const empty=node('option',select,'','暂无标签');
     empty.value='';
     select.disabled=true;
    }else{
     for(const tag of tags)node('option',select,'',tag).value=tag;
     select.value=this.tag;
    }
    select.addEventListener('change',()=>{this.tag=select.value;this.pick();void this.draw();});
   }
   if(this.range==='note'){
    const select=node('select',filters,'wb-review-select');
    select.dataset.wbFocus='review-note';select.setAttribute('aria-label','随机漫步关联笔记');
    if(!notes.length){
     const empty=node('option',select,'','暂无关联笔记');
     empty.value='';
     select.disabled=true;
    }else{
     for(const [path,count] of notes){
      const label=(path.replace(/\.md$/i,'').split('/').pop()||path)+'（'+count+'）';
      node('option',select,'',label).value=path;
     }
     select.value=this.note;
    }
    select.addEventListener('change',()=>{this.note=select.value;this.pick();void this.draw();});
   }
   const next=button(filters,'',()=>{this.pick();void this.draw();},'wb-review-pill');
   icon(next,'refresh-cw');node('span',next,'','换一批');
   next.dataset.wbFocus='review-next';
   rows=this.batch.filter(row=>this.plugin.data.allowed(row.path));
  }else if(this.mode==='vault'){
   const filters=node('div',head,'wb-review-controls');
   const next=button(filters,'',async()=>{await this.pickVault();if(!this.closed)void this.draw();},'wb-review-pill');
   icon(next,'refresh-cw');node('span',next,'','换一批');
   next.dataset.wbFocus='review-vault-next';
   next.disabled=!this.plugin.settings.reviewVaultFolders.length;
  }else{
   const filters=node('div',head,'wb-review-controls');
   const next=button(filters,'',()=>this.pickHighlights(),'wb-review-pill');
   icon(next,'refresh-cw');node('span',next,'',this.plugin.t('reviewNext'));
   next.dataset.wbFocus='review-highlights-next';
   next.disabled=!this.plugin.settings.reviewVaultFolders.length;
   next.setAttribute('aria-disabled',String(next.disabled||!!this.highlightRequest));
  }

  const status=node('div',el,'wb-form-status wb-review-status'+(this.statusText?(this.statusTone==='error'?' is-error':' is-ok'):''));
  status.setAttribute('role','status');
  status.hidden=!this.statusText;
  node('span',status,'wb-review-status-text',this.statusText);
  if(this.canUndo&&this.host.undo){
   const undo=button(status,'撤销上次操作',()=>{void this.runUndo();},'wb-review-pill');
   undo.dataset.wbFocus='review-undo';
  }

  const list=node('div',el,'wb-review-cards');
  if(this.mode==='highlights'){
   restoreFocus();
   await this.renderHighlights(list,component,revision);
   return;
  }
  if(this.mode==='vault'){
   const folders=this.plugin.settings.reviewVaultFolders;
   if(!folders.length){
    const empty=node('div',list,'wb-empty wb-review-empty');
    icon(empty,'folder-search');
    node('p',empty,'','尚未配置待消化目录。在设置中指定一个或多个目录（如收件箱、剪藏目录）即可随机抽样回顾。');
    button(empty,'前往设置',()=>{this.close();this.plugin.openSettings();},'wb-review-pill');
   }else if(!this.vaultBatch.length){
    const empty=node('div',list,'wb-empty wb-review-empty');
    icon(empty,'inbox');
    node('p',empty,'','所选目录中暂时没有可抽样的笔记。');
   }else{
    for(const note of this.vaultBatch){
     const card=node('article',list,'wb-review-card');
     const cardHead=node('header',card,'wb-review-card-head');
     node('strong',cardHead,'wb-review-vault-title',note.name);
     if(note.folder)node('span',cardHead,'wb-chip',note.folder);
     node('p',card,'wb-review-vault-excerpt',note.excerpt||'（暂无正文摘要）');
     const actions=node('div',card,'wb-review-card-foot');
     const openBtn=button(actions,'',()=>{this.close();void this.plugin.openTarget({kind:'note',path:note.path});},'wb-review-pill');
     icon(openBtn,'arrow-up-right');node('span',openBtn,'','打开整理');
     if(this.host.stageVaultNote){
      const noteBtn=button(actions,'',async()=>{this.close();await this.host.stageVaultNote!(note);},'wb-review-pill');
      icon(noteBtn,'message-square');node('span',noteBtn,'','记一条想法');
     }
     if(this.host.promoteVaultNote){
      const taskBtn=button(actions,'',async()=>{
       if(this.busy)return;
       this.setBusy(true);
       try{
        const ok=await this.host.promoteVaultNote!(note);
        if(!this.closed){this.statusText=ok?'已创建阅读/整理任务':'创建任务失败';this.statusTone=ok?'ok':'error';void this.draw();}
       }finally{if(!this.closed)this.setBusy(false);}
      },'wb-review-pill');
      icon(taskBtn,'list-todo');node('span',taskBtn,'','转任务');
     }
    }
   }
   restoreFocus();
   return;
  }

  if(!rows.length){
   const empty=node('div',list,'wb-empty wb-review-empty');
   icon(empty,'history');
   node('p',empty,'',this.mode==='history'?'往年同月还没有记录。':'当前范围还没有可回顾的记录。');
  }
  for(const row of rows){
   if(this.closed||revision!==this.renderRevision)return;
   const key=this.rowKey(row);
   const card=node('article',list,'wb-review-card');
   const cardHead=node('header',card,'wb-review-card-head');
   node('span',cardHead,'wb-related-time',row.date+' '+row.time.slice(0,5));
   const marks=node('div',cardHead,'wb-review-card-marks');
   if(row.starred)node('span',marks,'wb-review-stat is-accent','★ 星标');
   if(this.annotated.has(key))node('span',marks,'wb-review-stat is-accent','已批注');
   if(this.promoted.has(key))node('span',marks,'wb-review-stat is-accent','已转任务');
   if(this.distilled.has(key)||row.distilled?.length)node('span',marks,'wb-review-stat is-accent','已沉淀');
   const body=node('div',card,'wb-record-text wb-review-text');
   const sanitized=this.plugin.data.sanitize(row.text,row.path).text;
   try{
    await MarkdownRenderer.render(this.plugin.app,demoteEmbeds(sanitized),body,row.path,component);
    if(this.closed||revision!==this.renderRevision)return;
    hardenRendered(body,(raw,sourcePath)=>this.plugin.data.resolveLink(raw,sourcePath),row.path,{
     tags:false,
     open:target=>{void this.plugin.openTarget(target).catch(error=>new Notice(errorText(error)));},
     tabbableLinks:false
    });
   }catch{
    if(this.closed||revision!==this.renderRevision)return;
    body.textContent=sanitized;
   }
   const actions=node('div',card,'wb-review-card-foot');
   const ann=button(actions,'',()=>{
    if(this.busy)return;
    this.host.annotate(row,()=>{
     this.annotated.add(key);
     this.canUndo=true;
     this.statusText='已添加批注到今日日记';
     this.statusTone='ok';
     if(!this.closed)void this.draw();
    });
   },'wb-review-pill');
   icon(ann,'message-square');node('span',ann,'','批注');
   const alreadyPromoted=this.promoted.has(key);
   const prom=button(actions,'',async()=>{
    if(this.busy||this.promoted.has(key))return;
    this.setBusy(true);
    try{
     const ok=await this.host.promote(row);
     if(this.closed)return;
     if(ok){
      this.promoted.add(key);
      this.canUndo=true;
      this.statusText='已转为任务';
      this.statusTone='ok';
     }else{
      this.statusText='转为任务失败，请重试。';
      this.statusTone='error';
     }
     void this.draw();
    }catch(error){
     if(this.closed)return;
     this.statusText=errorText(error);
     this.statusTone='error';
     void this.draw();
    }finally{
     if(!this.closed)this.setBusy(false);
    }
   },'wb-review-pill'+(alreadyPromoted?' is-done':''));
   icon(prom,alreadyPromoted?'check':'list-todo');node('span',prom,'',alreadyPromoted?'已转任务':'转任务');
   if(alreadyPromoted)prom.dataset.wbLocked='1';
   prom.disabled=alreadyPromoted;
   const distillBtn=button(actions,'',()=>{
    if(this.busy)return;
    const onDone=(path:string)=>{
     this.distilled.add(key);
     this.statusText=this.plugin.recordPrivacy?'已沉淀到笔记':'已沉淀到 '+path.replace(/\.md$/i,'');
     this.statusTone='ok';
     if(!this.closed)void this.draw();
    };
    if(this.host.distill)this.host.distill([row],onDone);
    else new RecordDistillModal(this.plugin,[row],{onDistilled:res=>onDone(res.path)}).open();
   },'wb-review-pill');
   icon(distillBtn,'sparkles');node('span',distillBtn,'','沉淀到笔记');
   const locate=button(actions,'',()=>{this.close();this.host.reveal(row);},'wb-review-pill');
   icon(locate,'arrow-up-right');node('span',locate,'','定位原文');
  }
  restoreFocus();
 }
}

export class SaveRecordFilterModal extends Modal {
 constructor(app:HomePlugin['app'],private readonly save:(name:string)=>Promise<void>){super(app);}
 onOpen(){
  this.modalEl.classList.add('wb-shell-modal');
  this.titleEl.textContent='保存常用筛选器';
  this.titleEl.classList.add('wb-modal-title');
  const el=this.contentEl;
  el.classList.add('wb-modal');
  const label=node('label',el,'wb-field','筛选器名称');
  const name=node('input',label);name.type='text';name.maxLength=36;name.placeholder='例如：AI 复盘、本周产品思考';
  const status=node('p',el,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',el,'wb-modal-actions');
  button(actions,'取消',()=>this.close(),'wb-quiet');
  const commit=button(actions,'保存',async()=>{
   if(!name.value.trim()){status.textContent='请填写名称。';name.focus();return;}
   commit.disabled=true;
   try{await this.save(name.value.trim());this.close();}
   catch(error){status.textContent=errorText(error);commit.disabled=false;}
  },'wb-primary');
  name.addEventListener('keydown',event=>{
   if(event.key==='Enter'&&!event.isComposing){event.preventDefault();commit.click();}
  });
  name.focus();
 }
}

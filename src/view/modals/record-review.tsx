import { Component, Menu, Modal, Notice, setTooltip } from 'obsidian';
import { render, type ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { calendarDate, calendarShiftParts, localCalendar } from '../../capture-service';
import type HomePlugin from '../../main';
import { sampleNoteHighlights, scanNoteHighlights, type NoteHighlight } from '../../note-highlights';
import { ANNOTATION_KINDS, extractReadingSelectionContext, extractSelectionContext, parseNoteAnnotation, stripHighlightMarks, type AnnotationKind, type NoteAnnotation } from '../../note-annotations';
import { NoteAnnotateModal } from './annotate';
import { renderMarkdown } from '../../markdown-render';
import { type RecordEntry } from '../../record-service';
import { historicalRecords, queryVaultReviewNotes, recordTopics, reviewSample, type VaultReviewNote, type VaultReviewQueryResult } from '../../record-topics';
import { updateVaultNoteDigest, type VaultReviewSort, type VaultReviewStatusFilter } from '../../review-frontmatter';
import { hardenRendered } from '../../render-safe';
import type { RecordAnnotationKindFilter } from '../../settings';
import { AnnotationKindBadge, annotationKindLabel } from '../annotation-kind';
import { errorText, nextAccessibleNameId, runAction, showMenuAt } from '../dom';
import { Icon } from '../modal';
import { RecordDistillModal } from './record-distill';

export type RecordReviewMode='history'|'random'|'vault'|'highlights';

interface RecordReviewHost {
 annotate(row:RecordEntry,onSaved:()=>void):void;
 annotateHighlight?(item:NoteHighlight,onSaved:()=>void):void;
 promote(row:RecordEntry):Promise<boolean>;
 distill?(rows:readonly RecordEntry[],onSaved?:(path:string)=>void):void;
 promoteVaultNote?(note:VaultReviewNote):Promise<boolean>;
 stageVaultNote?(note:VaultReviewNote):Promise<void>;
 rememberUndo?(undo:()=>Promise<void>,message:string):void;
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

function ReviewMarkdown({plugin,markdown,sourcePath,className,highlight}:{
 plugin:HomePlugin;markdown:string;sourcePath:string;className:string;highlight?:boolean;
}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const host=ref.current;if(!host)return;
  let cancelled=false;
  const component=new Component();component.load();
  host.replaceChildren();
  delete host.dataset.highlightColor;
  void (async()=>{
   try{
    await renderMarkdown(plugin.app,markdown,host,sourcePath,component);
    if(cancelled)return;
    if(highlight){
     hardenRendered(host,()=>null,sourcePath);
     for(const link of Array.from(host.querySelectorAll('a')))link.replaceWith(...Array.from(link.childNodes));
     tintHighlightExcerpt(host);
    }else{
     hardenRendered(host,(raw,from)=>plugin.data.resolveLink(raw,from),sourcePath,{
      tags:false,
      open:target=>{void plugin.openTarget(target).catch(error=>new Notice(errorText(error)));},
      tabbableLinks:false
     });
    }
   }catch{
    if(cancelled)return;
    host.textContent=markdown;
    if(highlight)tintHighlightExcerpt(host);
   }
  })();
  return ()=>{cancelled=true;component.unload();host.replaceChildren();};
 },[plugin,markdown,sourcePath,highlight]);
 return <div class={className} ref={ref}/>;
}

export class RecordReviewModal extends Modal {
 private closed=false;
 private busy=false;
 private readonly undoStack:{promoteKey?:string;annotateKey?:string;highlightKey?:string;vault?:boolean;kindReload?:boolean}[]=[];
 private mode:RecordReviewMode='random';
 private range:'older'|'all'|'tag'|'note'|'starred'|'annotations'|'undistilled'='older';
 private annKindFilter:RecordAnnotationKindFilter|''='';
 private randomFallback=false;
 private tag='';
 private note='';
 private history?:RecordEntry[];
 private historyLoading=false;
 private historyError='';
 private batch:RecordEntry[]=[];
 private vaultBatch:VaultReviewNote[]=[];
 private vaultCounts:VaultReviewQueryResult['counts']={undigested:0,digested:0,deferred:0,total:0};
 private vaultFolders:string[]=[];
 private vaultFilter:VaultReviewStatusFilter='undigested';
 private vaultSort:VaultReviewSort='random';
 private vaultFolder='';
 private vaultPage=0;
 private vaultLoading=false;
 private readonly vaultUpdated=new Map<string,{kind:'digested'|'restored'|'deferred';until?:string}>();
 private highlightBatch:NoteHighlight[]=[];
 private highlightRequest?:AbortController;
 private highlightError='';
 private today='';
 private before='';
 private statusText='';
 private statusTone:'ok'|'error'='ok';
 private readonly tabsLabelId=nextAccessibleNameId();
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
  render(null,this.contentEl);
  this.host.closed();
 }
 private get canUndo(){return this.undoStack.length>0;}
 private async runUndo(){
  if(this.busy||!this.canUndo||!this.host.undo)return;
  this.busy=true;this.paint();
  const entry=this.undoStack.pop();
  try{
   await this.host.undo();
   if(this.closed)return;
   if(entry?.promoteKey)this.promoted.delete(entry.promoteKey);
   if(entry?.annotateKey)this.annotated.delete(entry.annotateKey);
   if(entry?.highlightKey)this.annotatedHighlights.delete(entry.highlightKey);
   this.statusText='已撤销上次操作';
   this.statusTone='ok';
   if(entry?.kindReload)await this.reloadHistoryRows();
   if(this.mode==='vault'||entry?.vault){
    this.vaultUpdated.clear();
    await this.pickVault(true);
   }
  }catch(error){
   if(entry)this.undoStack.push(entry);
   if(this.closed)return;
   this.statusText=errorText(error);
   this.statusTone='error';
  }finally{
   this.busy=false;
   if(!this.closed)this.paint();
  }
 }
 private async load(){
  if(this.historyLoading)return;
  this.historyLoading=true;
  this.historyError='';
  this.paint();
  try{
   const [snapshot]=await Promise.all([
    this.plugin.records.snapshot(),
    this.plugin.data.ensureLinkCandidates().catch(()=>undefined),
   ]);
   if(this.closed)return;
   this.history=snapshot.items.filter(row=>row.date<this.today&&this.plugin.data.allowed(row.path));
   if(this.mode==='random')this.pick();
  }catch(error){
   this.historyError=errorText(error);
  }finally{
   this.historyLoading=false;
   if(!this.closed&&(this.mode==='history'||this.mode==='random'))this.paint();
  }
 }
 showMode(mode:RecordReviewMode){
  if(this.mode!==mode&&this.highlightRequest){
   this.highlightRequest.abort();
   this.highlightRequest=undefined;
  }
  this.mode=mode;
  if(mode==='highlights'){
   if(this.highlightBatch.length)this.paint();
   else void this.pickHighlights();
   return;
  }
  if(mode==='history'||mode==='random'){
   if(!this.history&&!this.historyLoading&&!this.historyError){void this.load();return;}
   if(mode==='random'){
    if(!this.batch.length)this.pick();
    if(!this.plugin.data.hasLinkCandidates())void this.plugin.data.ensureLinkCandidates().then(()=>{if(!this.closed&&this.mode==='random')this.paint();},()=>undefined);
   }
  }
  this.paint();
  if(mode==='vault'&&!this.vaultBatch.length&&!this.vaultLoading)void this.pickVault(true).then(()=>{if(!this.closed&&this.mode==='vault')this.paint();});
 }
 private async reloadHistoryRows(){
  const snapshot=await this.plugin.records.snapshot();
  if(this.closed)return;
  this.history=snapshot.items.filter(row=>row.date<this.today&&this.plugin.data.allowed(row.path));
  const byKey=new Map(this.history.map(item=>[this.rowKey(item),item]));
  this.batch=this.batch.map(item=>byKey.get(this.rowKey(item))??item);
 }
 private async updateReviewAnnKind(row:RecordEntry,kind:AnnotationKind|undefined){
  if(this.busy)return;
  this.busy=true;this.paint();
  try{
   const result=await this.plugin.records.setAnnotationKind(row,kind);
   if(this.closed)return;
   const msg=kind?'已标记批注意图：'+annotationKindLabel(this.plugin,kind):'已清除批注意图';
   this.host.rememberUndo?.(result.undo,msg);
   if(this.host.undo)this.undoStack.push({kindReload:true});
   await this.reloadHistoryRows();
   this.statusText=msg;
   this.statusTone='ok';
   this.plugin.refresh(row.path);
  }catch(error){
   if(!this.closed){this.statusText=errorText(error);this.statusTone='error';}
  }finally{
   this.busy=false;
   if(!this.closed)this.paint();
  }
 }
 private openReviewAnnKindMenu(anchor:HTMLElement,row:RecordEntry,ann:NoteAnnotation){
  const menu=new Menu();
  for(const k of ANNOTATION_KINDS){
   menu.addItem(item=>item.setTitle(annotationKindLabel(this.plugin,k)).setChecked(ann.kind===k).onClick(()=>void this.updateReviewAnnKind(row,ann.kind===k?undefined:k)));
  }
  if(ann.kind){
   menu.addSeparator();
   menu.addItem(item=>item.setTitle(this.plugin.t('recordAnnKindClear')).setIcon('x').onClick(()=>void this.updateReviewAnnKind(row,undefined)));
  }
  showMenuAt(anchor,menu);
 }
 private pick(){
  const rows=(this.history??[]).filter(row=>this.plugin.data.allowed(row.path));
  this.randomFallback=false;
  this.batch=reviewSample(
   rows,
   this.range==='older'?this.before:'',
   this.range==='tag'?this.tag:'',
   this.batch,
   Math.random,
   {
    note:this.range==='note'?this.note:undefined,
    starredOnly:this.range==='starred',
    annotationsOnly:this.range==='annotations',
    annotationKind:this.range==='annotations'?(this.annKindFilter||undefined):undefined,
    undistilledOnly:this.range==='undistilled',
    data:this.plugin.data,
    isDaily:path=>this.plugin.workbench.isDaily(path),
   }
  );
  if(this.range==='older'&&!this.batch.length&&rows.length){
   this.batch=reviewSample(rows,'','',this.batch,Math.random,{data:this.plugin.data});
   this.randomFallback=this.batch.length>0;
  }
 }
 private async pickVault(reset=false){
  if(reset)this.vaultPage=0;
  this.vaultLoading=true;
  this.paint();
  try{
   const result=await queryVaultReviewNotes(
    this.plugin.data,
    this.plugin.settings.reviewVaultFolders,
    this.plugin.settings.reviewFrontmatter,
    {
     today:this.today,
     filter:this.vaultFilter,
     sort:this.vaultSort,
     folder:this.vaultFolder||undefined,
     previous:reset?[]:this.vaultBatch.map(item=>item.path),
     page:this.vaultPage,
     count:3,
    }
   );
   if(this.closed)return;
   this.vaultBatch=result.items;
   this.vaultCounts=result.counts;
   this.vaultFolders=result.folders;
   if(this.vaultFolder&&!result.folders.includes(this.vaultFolder))this.vaultFolder='';
  }finally{
   this.vaultLoading=false;
   if(!this.closed&&this.mode==='vault')this.paint();
  }
 }
 private noteAgeLabel(note:VaultReviewNote):string {
  const created=note.created||(note.mtime>0?calendarDate(localCalendar(new Date(note.mtime))):'');
  if(!created||!this.today)return '';
  const diff=Math.floor((Date.parse(this.today+'T00:00:00Z')-Date.parse(created+'T00:00:00Z'))/86400000);
  if(!Number.isFinite(diff)||diff<0)return created.slice(5);
  if(diff===0)return '今天';
  if(diff===1)return '昨天';
  if(diff<60)return diff+' 天前';
  return created.slice(0,4)===this.today.slice(0,4)?created.slice(5):created;
 }
 private async mutateVaultDigest(note:VaultReviewNote,action:{kind:'digest'}|{kind:'undigest'}|{kind:'defer';days:number}|{kind:'undefer'}){
  if(this.busy)return;
  this.busy=true;this.paint();
  const rule=this.plugin.settings.reviewFrontmatter;
  try{
   const until=action.kind==='defer'?calendarDate(calendarShiftParts(this.plugin.capture.environment.now(),action.days)):'';
   const req=action.kind==='defer'?{kind:'defer' as const,until}:action;
   const res=await updateVaultNoteDigest(this.plugin.data,note.path,rule,req);
   if(this.closed)return;
   const t=(key:Parameters<HomePlugin['t']>[0])=>this.plugin.t(key);
   const msg=action.kind==='digest'
    ?t('vaultReviewMarkedDone')
    :action.kind==='defer'
     ?t('vaultReviewDeferredMsg').replace('{d}',until)
     :t('vaultReviewRestored');
   this.host.rememberUndo?.(res.undo,msg);
   if(this.host.undo)this.undoStack.push({vault:true});
   this.statusText=msg;
   this.statusTone='ok';
   if(action.kind==='digest'){
    this.vaultUpdated.set(note.path,{kind:'digested'});
    note.digestState='digested';
    note.statusText=String(res.writtenValue??'done');
    note.missingProp=false;
    note.deferredUntil=undefined;
   }else if(action.kind==='defer'){
    this.vaultUpdated.set(note.path,{kind:'deferred',until});
    note.digestState='deferred';
    note.deferredUntil=until;
   }else{
    this.vaultUpdated.set(note.path,{kind:'restored'});
    note.digestState='undigested';
    note.deferredUntil=undefined;
    if(action.kind==='undigest'){
     note.missingProp=false;
     note.statusText=res.writtenValue===undefined?undefined:String(res.writtenValue);
    }
   }
   const refreshed=await queryVaultReviewNotes(this.plugin.data,this.plugin.settings.reviewVaultFolders,rule,{today:this.today,filter:this.vaultFilter,sort:this.vaultSort,folder:this.vaultFolder||undefined,count:0});
   if(!this.closed){this.vaultCounts=refreshed.counts;this.vaultFolders=refreshed.folders;}
  }catch(error){
   if(!this.closed){this.statusText=errorText(error);this.statusTone='error';}
  }finally{
   this.busy=false;
   if(!this.closed)this.paint();
  }
 }
 private async pickHighlights(){
  if(this.highlightRequest)return;
  const folders=[...this.plugin.settings.reviewVaultFolders];
  if(!folders.length){this.highlightBatch=[];this.paint();return;}
  const request=new AbortController();
  this.highlightRequest=request;
  this.highlightError='';
  this.paint();
  try{
   const batch=await sampleNoteHighlights(this.plugin.data,folders,this.highlightBatch,request.signal);
   if(!request.signal.aborted)this.highlightBatch=batch;
  }catch{
   if(!request.signal.aborted)this.highlightError=this.plugin.t('highlightsReadError');
  }finally{
   if(this.highlightRequest===request){
    this.highlightRequest=undefined;
    if(!this.closed&&this.mode==='highlights')this.paint();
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
 private async annotateHighlightCard(item:NoteHighlight,hlKey:string){
  if(this.busy||!this.highlightAllowed(item.path))return;
  const finish=()=>{
   this.annotatedHighlights.add(hlKey);
   if(this.host.undo)this.undoStack.push({highlightKey:hlKey});
   this.statusText=this.plugin.t('noteAnnotateSaved');
   this.statusTone='ok';
   if(!this.closed)this.paint();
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
   if(!this.closed){this.statusText=errorText(error);this.statusTone='error';this.paint();}
  }
 }
 private async promoteRow(row:RecordEntry,key:string){
  if(this.busy||this.promoted.has(key))return;
  this.busy=true;this.paint();
  try{
   const ok=await this.host.promote(row);
   if(this.closed)return;
   if(ok){
    this.promoted.add(key);
    if(this.host.undo)this.undoStack.push({promoteKey:key});
    this.statusText='已转为任务';
    this.statusTone='ok';
   }else{
    this.statusText='转为任务失败，请重试。';
    this.statusTone='error';
   }
  }catch(error){
   if(this.closed)return;
   this.statusText=errorText(error);
   this.statusTone='error';
  }finally{
   this.busy=false;
   if(!this.closed)this.paint();
  }
 }
 private async promoteVault(note:VaultReviewNote){
  if(this.busy||!this.host.promoteVaultNote)return;
  this.busy=true;this.paint();
  try{
   const ok=await this.host.promoteVaultNote(note);
   if(!this.closed){
    if(ok&&this.host.undo)this.undoStack.push({});
    this.statusText=ok?'已创建阅读/整理任务':'创建任务失败';
    this.statusTone=ok?'ok':'error';
   }
  }finally{
   this.busy=false;
   if(!this.closed)this.paint();
  }
 }
 private rowKey(row:RecordEntry){return row.path+'#'+row.heading;}

 private renderHighlights():ComponentChildren {
  const t=(key:Parameters<HomePlugin['t']>[0])=>this.plugin.t(key);
  if(this.highlightRequest){
   return <p class="wb-review-note" role="status">{t('highlightsLoading')}</p>;
  }
  const items=this.highlightBatch.filter(item=>this.highlightAllowed(item.path));
  const configured=this.plugin.settings.reviewVaultFolders.length>0;
  if(this.highlightError||!items.length||!configured){
   return <div class="wb-empty wb-review-empty">
    <Icon name={configured?'highlighter':'folder-search'}/>
    <p role={this.highlightError?'alert':'status'}>{this.highlightError||(configured?t('highlightsEmpty'):t('highlightsFolders'))}</p>
    {!configured&&<button type="button" class="wb-review-pill" disabled={this.busy} onClick={()=>{this.close();this.plugin.openSettings();}}>{t('reviewSettings')}</button>}
   </div>;
  }
  return items.map((item,index)=>{
   const slash=item.path.lastIndexOf('/');
   const name=item.path.slice(slash+1).replace(/\.md$/i,'');
   const hlKey=item.path+'#'+item.offset;
   const excerpt=this.plugin.data.sanitize(item.text,item.path).text;
   return <article class="wb-review-card wb-review-highlight-card" key={hlKey} onClick={event=>{
    const target=event.target as HTMLElement|null;
    if(target?.closest('button')||event.currentTarget.ownerDocument.getSelection()?.isCollapsed===false)return;
    runAction(()=>this.openHighlight(item));
   }}>
    <header class="wb-review-card-head wb-highlight-source">
     <button type="button" class="wb-review-highlight-open" data-wb-focus={'review-highlight-source-'+index}
      aria-description={t('highlightOpen')} disabled={this.busy} onClick={()=>runAction(()=>this.openHighlight(item))}>{name}</button>
     {slash>0&&<span class="wb-chip">{item.path.slice(0,slash)}</span>}
     {this.annotatedHighlights.has(hlKey)&&<span class="wb-review-stat is-accent">{t('highlightAnnotatedBadge')}</span>}
     <button type="button" class="wb-review-pill wb-highlight-annotate-btn" data-wb-focus={'review-highlight-annotate-'+index}
      aria-label={t('highlightAnnotateBtn')} disabled={this.busy} onClick={event=>{event.stopPropagation();void this.annotateHighlightCard(item,hlKey);}}>
      <Icon name="message-square"/><span>{t('highlightAnnotateBtn')}</span>
     </button>
    </header>
    <ReviewMarkdown plugin={this.plugin} markdown={excerpt} sourcePath={item.path} className="wb-record-text wb-review-text wb-review-highlight" highlight/>
   </article>;
  });
 }

 private renderVault():ComponentChildren {
  const t=(key:Parameters<HomePlugin['t']>[0])=>this.plugin.t(key);
  const folders=this.plugin.settings.reviewVaultFolders;
  const rule=this.plugin.settings.reviewFrontmatter;
  if(!rule.enabled&&!folders.length){
   return <div class="wb-empty wb-review-empty">
    <Icon name="folder-search"/>
    <p>{t('vaultReviewEmpty')}</p>
    <button type="button" class="wb-review-pill" disabled={this.busy} onClick={()=>{this.close();this.plugin.openSettings();}}>前往设置</button>
   </div>;
  }
  const stateOpts:[VaultReviewStatusFilter,string][]=[
   ['undigested',t('vaultReviewFilterUndigested')],
   ['digested',t('vaultReviewFilterDigested')],
   ...(rule.deferProperty?[['deferred',t('vaultReviewFilterDeferred')] as [VaultReviewStatusFilter,string]]:[]),
  ];
  if(rule.enabled&&!stateOpts.some(([key])=>key===this.vaultFilter))this.vaultFilter='undigested';
  const summaryText=this.vaultCounts.deferred>0
   ?t('vaultReviewSummaryDefer').replace('{u}',String(this.vaultCounts.undigested)).replace('{d}',String(this.vaultCounts.digested)).replace('{s}',String(this.vaultCounts.deferred))
   :t('vaultReviewSummary').replace('{u}',String(this.vaultCounts.undigested)).replace('{d}',String(this.vaultCounts.digested));
  const emptyMsg=this.vaultFilter==='undigested'&&this.vaultCounts.digested>0
   ?'当前待消化笔记已全部处理完毕。'
   :rule.enabled&&this.vaultFilter==='undigested'&&this.vaultCounts.total===0
    ?'还没有标为待消化的笔记。给笔记加上「'+rule.property+'」属性即可加入列表，或在设置中改用目录抽样。'
    :this.vaultFilter==='digested'
     ?'暂时没有已消化的笔记。'
     :this.vaultFilter==='deferred'
      ?'暂时没有暂缓中的笔记。'
      :'所选目录中暂时没有可抽样的笔记。';
  return <>
   <div class="wb-review-vault-summary">
    <div class="wb-review-vault-filters">
     {rule.enabled&&<select class="wb-review-select wb-review-select-compact" data-wb-focus="review-vault-filter"
      aria-label="待消化状态筛选" aria-description={t('vaultReviewRuleLabel').replace('{prop}',rule.property)}
      value={this.vaultFilter} disabled={this.busy} onChange={event=>{
       this.vaultFilter=event.currentTarget.value as VaultReviewStatusFilter;
       this.vaultUpdated.clear();
       void this.pickVault(true);
      }}>
      {stateOpts.map(([key,label])=><option key={key} value={key}>{label}</option>)}
     </select>}
     <select class="wb-review-select wb-review-select-compact" data-wb-focus="review-vault-sort"
      aria-label="待消化排序方式" value={this.vaultSort} disabled={this.busy} onChange={event=>{
       this.vaultSort=event.currentTarget.value as VaultReviewSort;
       this.vaultUpdated.clear();
       void this.pickVault(true);
      }}>
      {([['random',t('vaultReviewSortRandom')],['oldest',t('vaultReviewSortOldest')],['newest',t('vaultReviewSortNewest')]] as const).map(([key,label])=>
       <option key={key} value={key}>{label}</option>)}
     </select>
     {this.vaultFolders.length>1&&<select class="wb-review-select wb-review-select-compact" data-wb-focus="review-vault-folder"
      aria-label="按目录筛选" value={this.vaultFolder} disabled={this.busy} onChange={event=>{
       this.vaultFolder=event.currentTarget.value;
       this.vaultUpdated.clear();
       void this.pickVault(true);
      }}>
      <option value="">{t('vaultReviewAllFolders')}</option>
      {this.vaultFolders.map(folder=><option key={folder} value={folder}>{folder}</option>)}
     </select>}
    </div>
    {rule.enabled&&this.vaultCounts.total>0&&<span class="wb-review-vault-counts">{summaryText}</span>}
   </div>
   {this.vaultLoading?<p class="wb-review-note" role="status">正在读取笔记…</p>:!this.vaultBatch.length?(
    <div class="wb-empty wb-review-empty">
     <Icon name={this.vaultFilter==='undigested'&&this.vaultCounts.digested>0?'check-circle-2':'inbox'}/>
     <p>{emptyMsg}</p>
     {rule.enabled&&this.vaultFilter==='undigested'&&this.vaultCounts.total===0&&<button type="button" class="wb-review-pill" disabled={this.busy} onClick={()=>{this.close();this.plugin.openSettings();}}>前往设置</button>}
    </div>
   ):this.vaultBatch.map(note=>{
    const updated=this.vaultUpdated.get(note.path);
    const isDigested=note.digestState==='digested';
    const isDeferred=note.digestState==='deferred';
    const age=this.noteAgeLabel(note);
    return <article key={note.path} class={'wb-review-card wb-review-vault-card'+(isDigested?' is-digested':isDeferred?' is-deferred':'')}>
     <header class="wb-review-card-head wb-review-vault-head">
      <div class="wb-review-vault-title-wrap">
       <button type="button" class="wb-review-highlight-open wb-review-vault-title" aria-label={'打开笔记：'+note.name} disabled={this.busy}
        onClick={()=>{this.close();void this.plugin.openTarget({kind:'note',path:note.path});}}>{note.name}</button>
       {note.sourceUrl&&<button type="button" class="wb-icon-button wb-review-vault-ext" aria-label={t('vaultReviewSourceLink')} disabled={this.busy}
        ref={el=>{if(el)setTooltip(el,t('vaultReviewSourceLink')+'：'+note.sourceUrl!);}}
        onClick={()=>{void this.plugin.openTarget({kind:'url',path:note.sourceUrl!});}}><Icon name="external-link"/></button>}
      </div>
      <div class="wb-review-vault-meta">
       {note.folder&&<span class="wb-chip">{note.folder}</span>}
       {age&&<span class="wb-review-vault-age">{age}</span>}
       {rule.enabled&&(isDigested?<span class="wb-review-stat is-accent">{t('vaultReviewDigested')}</span>
        :isDeferred&&note.deferredUntil?<span class="wb-review-stat">{t('vaultReviewDeferred').replace('{d}',note.deferredUntil.slice(5))}</span>
        :updated?.kind==='restored'?<span class="wb-review-stat">{t('vaultReviewFilterUndigested')}</span>
        :note.missingProp?<span class="wb-chip">{t('vaultReviewMissingProp').replace('{prop}',rule.property)}</span>
        :note.statusText&&note.statusText!=='false'?<span class="wb-chip">{note.statusText}</span>:null)}
      </div>
     </header>
     {note.tags.length>0&&<div class="wb-review-vault-tags">{note.tags.map(tag=><span class="wb-chip" key={tag}>{'#'+tag}</span>)}</div>}
     <p class="wb-review-vault-excerpt">{note.excerpt||'（暂无正文摘要）'}</p>
     <div class="wb-review-card-foot">
      {rule.enabled&&<>
       <button type="button" class={'wb-review-pill'+(isDigested?' is-done':' is-bulk')} disabled={this.busy}
        onClick={()=>void this.mutateVaultDigest(note,{kind:isDigested?'undigest':'digest'})}>
        <Icon name={isDigested?'rotate-ccw':'check'}/><span>{t(isDigested?'vaultReviewUndigest':'vaultReviewDigest')}</span>
       </button>
       {rule.deferProperty&&!isDigested&&<button type="button" class="wb-review-pill" aria-haspopup="menu" disabled={this.busy}
        onClick={event=>{
         const menu=new Menu();
         menu.addItem(item=>item.setTitle(t('vaultReviewDefer7')).setIcon('clock').onClick(()=>void this.mutateVaultDigest(note,{kind:'defer',days:7})));
         menu.addItem(item=>item.setTitle(t('vaultReviewDefer30')).setIcon('calendar').onClick(()=>void this.mutateVaultDigest(note,{kind:'defer',days:30})));
         if(isDeferred){
          menu.addSeparator();
          menu.addItem(item=>item.setTitle(t('vaultReviewDeferClear')).setIcon('x').onClick(()=>void this.mutateVaultDigest(note,{kind:'undefer'})));
         }
         showMenuAt(event.currentTarget,menu);
        }}>
        <Icon name="clock"/><span>{t('vaultReviewDefer')}</span><Icon name="chevron-down"/>
       </button>}
      </>}
      <button type="button" class="wb-review-pill" disabled={this.busy} onClick={()=>{this.close();void this.plugin.openTarget({kind:'note',path:note.path});}}>
       <Icon name="arrow-up-right"/><span>打开</span>
      </button>
      {this.host.stageVaultNote&&<button type="button" class="wb-review-pill" disabled={this.busy} onClick={()=>runAction(async()=>{this.close();await this.host.stageVaultNote!(note);})}>
       <Icon name="message-square"/><span>记想法</span>
      </button>}
      {this.host.promoteVaultNote&&<button type="button" class="wb-review-pill" disabled={this.busy} onClick={()=>void this.promoteVault(note)}>
       <Icon name="list-todo"/><span>转任务</span>
      </button>}
     </div>
    </article>;
   })}
  </>;
 }

 private paint(){
  if(this.closed)return;
  const t=(key:Parameters<HomePlugin['t']>[0])=>this.plugin.t(key);
  const needsHistory=this.mode==='history'||this.mode==='random';
  const waitingHistory=needsHistory&&!this.history;
  const history=(this.history??[]).filter(row=>this.plugin.data.allowed(row.path));
  let rows:RecordEntry[]=[];
  let historyMode:'exact'|'month'|'slices'|'empty'='exact';
  let sliceLabels:Map<string,string>|undefined;
  let controls:ComponentChildren=null;

  if(!waitingHistory){
   if(this.mode==='history'){
    const selection=historicalRecords(history,this.today);
    rows=selection.records;
    historyMode=selection.mode;
    sliceLabels=selection.sliceLabels;
   }else if(this.mode==='random'){
    const topics=recordTopics(history,this.plugin.data);
    const tags=topics.tags.map(([tag])=>tag);
    const notes=topics.notes;
    controls=<div class="wb-review-controls">
     <select class="wb-review-select" data-wb-focus="review-range" aria-label="随机漫步范围" value={this.range} disabled={this.busy}
      onChange={event=>{
       this.range=event.currentTarget.value as typeof this.range;
       if(this.range==='tag'&&!tags.includes(this.tag))this.tag=tags[0]??'';
       if(this.range==='note'&&!notes.some(([path])=>path===this.note))this.note=notes[0]?.[0]??'';
       this.pick();this.paint();
      }}>
      <option value="older">30 天前</option>
      <option value="all">全部历史</option>
      <option value="annotations">{t('reviewRandomAnnotations')}</option>
      <option value="undistilled">{t('reviewRandomUndistilled')}</option>
      <option value="note">指定笔记</option>
      <option value="tag">指定标签</option>
      <option value="starred">{t('starredOnly')}</option>
     </select>
     {this.range==='annotations'&&<select class="wb-review-select" data-wb-focus="review-ann-kind" aria-label="随机漫步批注意图"
      value={this.annKindFilter} disabled={this.busy} onChange={event=>{
       this.annKindFilter=event.currentTarget.value as RecordAnnotationKindFilter|'';
       this.pick();this.paint();
      }}>
      <option value="">{t('recordAnnKindAll')}</option>
      {ANNOTATION_KINDS.map(kind=><option key={kind} value={kind}>{annotationKindLabel(this.plugin,kind)}</option>)}
      <option value="none">{t('recordAnnKindNone')}</option>
     </select>}
     {this.range==='tag'&&<select class="wb-review-select" data-wb-focus="review-tag" aria-label="随机漫步标签"
      value={tags.length?this.tag:''} disabled={this.busy||!tags.length} onChange={event=>{this.tag=event.currentTarget.value;this.pick();this.paint();}}>
      {!tags.length?<option value="">暂无标签</option>:tags.map(tag=><option key={tag} value={tag}>{tag}</option>)}
     </select>}
     {this.range==='note'&&<select class="wb-review-select" data-wb-focus="review-note" aria-label="随机漫步关联笔记"
      value={notes.length?this.note:''} disabled={this.busy||!notes.length} onChange={event=>{this.note=event.currentTarget.value;this.pick();this.paint();}}>
      {!notes.length?<option value="">暂无关联笔记</option>:notes.map(([path,count])=>
       <option key={path} value={path}>{(path.replace(/\.md$/i,'').split('/').pop()||path)+'（'+count+'）'}</option>)}
     </select>}
     <button type="button" class="wb-review-pill" data-wb-focus="review-next" disabled={this.busy} onClick={()=>{this.pick();this.paint();}}>
      <Icon name="refresh-cw"/><span>换一批</span>
     </button>
    </div>;
    rows=this.batch.filter(row=>this.plugin.data.allowed(row.path));
   }else if(this.mode==='vault'){
    const disabled=this.busy||(!this.plugin.settings.reviewFrontmatter.enabled&&!this.plugin.settings.reviewVaultFolders.length);
    controls=<div class="wb-review-controls">
     <button type="button" class="wb-review-pill" data-wb-focus="review-vault-next" disabled={disabled} onClick={()=>runAction(async()=>{
      this.vaultUpdated.clear();
      if(this.vaultSort!=='random')this.vaultPage++;
      await this.pickVault(false);
     })}><Icon name="refresh-cw"/><span>{t('vaultReviewNextPage')}</span></button>
    </div>;
   }else{
    const noFolders=!this.plugin.settings.reviewVaultFolders.length;
    controls=<div class="wb-review-controls">
     <button type="button" class="wb-review-pill" data-wb-focus="review-highlights-next"
      disabled={this.busy||noFolders} aria-disabled={this.busy||noFolders||!!this.highlightRequest}
      onClick={()=>void this.pickHighlights()}><Icon name="refresh-cw"/><span>{t('reviewNext')}</span></button>
    </div>;
   }
  }

  render(<>
   <div class="wb-review-head">
    <span hidden id={this.tabsLabelId}>{t('reviewModes')}</span>
    <div class="wb-review-tabs" role="group" aria-labelledby={this.tabsLabelId}>
     {([['random','reviewRandom'],['highlights','reviewHighlights'],['vault','vaultReview'],['history','reviewHistory']] as const).map(([mode,label])=>
      <button type="button" key={mode} class={'wb-review-tab'+(this.mode===mode?' is-active':'')} data-wb-focus={'review-mode-'+mode}
       aria-pressed={this.mode===mode} disabled={this.busy} onClick={()=>{if(this.mode!==mode)this.showMode(mode);}}>{t(label)}</button>)}
    </div>
    {controls}
   </div>
   {waitingHistory?(
    <div class="wb-empty wb-review-empty">
     <p class={this.historyError?'wb-warning':undefined} role={this.historyError?'alert':'status'}>{this.historyError||'正在读取历史记录…'}</p>
     {this.historyError&&<button type="button" class="wb-text-button" disabled={this.busy} onClick={()=>void this.load()}>重新读取</button>}
    </div>
   ):<>
    {this.mode==='history'&&historyMode==='month'&&rows.length>0&&<p class="wb-review-note">这一天没有往年记录，先看看往年同月。</p>}
    {this.mode==='history'&&historyMode==='slices'&&rows.length>0&&<p class="wb-review-note">{t('reviewHistorySlices')}</p>}
    {this.mode==='random'&&this.randomFallback&&<p class="wb-review-note">{t('reviewRandomFallback')}</p>}
    <div class={'wb-form-status wb-review-status'+(this.statusText?(this.statusTone==='error'?' is-error':' is-ok'):'')} role="status" hidden={!this.statusText}>
     <span class="wb-review-status-text">{this.statusText}</span>
     {this.canUndo&&this.host.undo&&<button type="button" class="wb-review-pill" data-wb-focus="review-undo" disabled={this.busy} onClick={()=>void this.runUndo()}>撤销上次操作</button>}
    </div>
    <div class="wb-review-cards">
     {this.mode==='highlights'?this.renderHighlights():this.mode==='vault'?this.renderVault():!rows.length?(
      <div class="wb-empty wb-review-empty">
       <Icon name="history"/>
       <p>{this.mode==='history'?'往年同月及近期时光切片还没有记录。':'当前范围还没有可回顾的记录。'}</p>
      </div>
     ):rows.map(row=>{
      const key=this.rowKey(row);
      const sanitized=this.plugin.data.sanitize(row.text,row.path).text;
      const alreadyPromoted=this.promoted.has(key);
      const sliceLabel=sliceLabels?.get(row.path+'#'+row.line);
      const noteAnn=parseNoteAnnotation(row,this.plugin.data,path=>this.plugin.workbench.isDaily(path));
      return <article class="wb-review-card" key={key+'@'+row.version}>
       <header class="wb-review-card-head">
        <div class="wb-review-card-stamp">
         <span class="wb-related-time">{row.date+' '+row.time.slice(0,5)}</span>
         {sliceLabel&&<span class="wb-chip wb-review-slice-chip">{sliceLabel}</span>}
         {noteAnn?.kind&&<AnnotationKindBadge plugin={this.plugin} kind={noteAnn.kind}/>}
        </div>
        <div class="wb-review-card-marks">
         {row.starred&&<span class="wb-review-stat is-accent">★ 星标</span>}
         {this.annotated.has(key)&&<span class="wb-review-stat is-accent">已批注</span>}
         {alreadyPromoted&&<span class="wb-review-stat is-accent">已转任务</span>}
         {(this.distilled.has(key)||!!row.distilled?.length)&&<span class="wb-review-stat is-accent">已沉淀</span>}
        </div>
       </header>
       <ReviewMarkdown plugin={this.plugin} markdown={sanitized} sourcePath={row.path} className="wb-record-text wb-review-text"/>
       <div class="wb-review-card-foot">
        {noteAnn&&<button type="button" class="wb-review-pill" aria-haspopup="menu" disabled={this.busy}
         onClick={event=>this.openReviewAnnKindMenu(event.currentTarget,row,noteAnn)}>
         <Icon name="tag"/><span>{noteAnn.kind?annotationKindLabel(this.plugin,noteAnn.kind):t('recordAnnKindSet')}</span>
        </button>}
        <button type="button" class="wb-review-pill" disabled={this.busy} onClick={()=>{
         if(this.busy)return;
         this.host.annotate(row,()=>{
          this.annotated.add(key);
          if(this.host.undo)this.undoStack.push({annotateKey:key});
          this.statusText='已添加批注到今日日记';
          this.statusTone='ok';
          if(!this.closed)this.paint();
         });
        }}><Icon name="message-square"/><span>批注</span></button>
        <button type="button" class={'wb-review-pill'+(alreadyPromoted?' is-done':'')} disabled={this.busy||alreadyPromoted}
         onClick={()=>void this.promoteRow(row,key)}>
         <Icon name={alreadyPromoted?'check':'list-todo'}/><span>{alreadyPromoted?'已转任务':'转任务'}</span>
        </button>
        <button type="button" class="wb-review-pill" disabled={this.busy} onClick={()=>{
         if(this.busy)return;
         const onDone=(path:string)=>{
          this.distilled.add(key);
          this.statusText=this.plugin.recordPrivacy?'已沉淀到笔记':'已沉淀到 '+path.replace(/\.md$/i,'');
          this.statusTone='ok';
          if(!this.closed)this.paint();
         };
         if(this.host.distill)this.host.distill([row],onDone);
         else new RecordDistillModal(this.plugin,[row],{onDistilled:res=>onDone(res.path)}).open();
        }}><Icon name="sparkles"/><span>{t('distill')}</span></button>
        <button type="button" class="wb-review-pill" disabled={this.busy} onClick={()=>{this.close();this.host.reveal(row);}}>
         <Icon name="arrow-up-right"/><span>定位原文</span>
        </button>
       </div>
      </article>;
     })}
    </div>
   </>}
  </>,this.contentEl);
 }
}

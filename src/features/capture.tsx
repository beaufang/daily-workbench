import { Modal, Notice, moment, setTooltip, type App } from 'obsidian';
import { createRef, render } from 'preact';
import type { FeatureHost } from '../feature-api';
import { openSettings } from '../feature-api';
import { CaptureService, CaptureDraft, RecordTimeError, attachmentDestination, type DailyConfig } from '../capture-service';
import { demoteRecordBlockHeadings } from '../record-search';
import type { PeriodNoteTarget } from '../settings';
import { DEFAULT_PERIOD_FORMATS, type PeriodNoteConfig } from '../workbench/period-notes';
import type { ReviewPeriod } from '../workbench/period-review';
import { SourceError } from '../source';
import { RecordInput } from '../view/record-input';
import { RecordComposeModal } from '../view/modals/record-compose';
import { saveRecordFiles } from '../view/record-files';
import { bindRecordPrivacy, type RecordPrivacyHost } from '../view/record-compose-parts';
import { errorText, isNodeTarget, modKey, node, runAction } from '../view/dom';
import { Icon } from '../view/modal';

function normalizeDailyFolder(raw:unknown):string{
 return typeof raw==='string'?raw.trim().replace(/\\/g,'/').replace(/^\/+|\/+$/g,''):'';
}
function normalizeTemplate(raw:unknown){
 const template=typeof raw==='string'?raw.trim().replace(/\\/g,'/').replace(/\/{2,}/g,'/').replace(/^\/+|\/+$/g,''):'';
 return template?{kind:'note' as const,path:/\.md$/i.test(template)?template:template+'.md'}:undefined;
}
export function coreDailyConfig(app:App,override?:{folder?:string;format?:string;template?:string}):DailyConfig|null{
 const manualFolder=override?.folder?.trim();
 if(manualFolder){
  return {folder:{kind:'folder',path:normalizeDailyFolder(manualFolder)},format:override?.format?.trim()||'YYYY-MM-DD',template:normalizeTemplate(override?.template),source:'manual'};
 }
 const internal=(app as App&{internalPlugins?:{getPluginById(id:string):{enabled:boolean;instance?:{options?:{folder?:string;format?:string;template?:string}}}|undefined}}).internalPlugins;
 const plugin=internal?.getPluginById('daily-notes');const options=plugin?.instance?.options;
 if(plugin?.enabled){
  return {folder:{kind:'folder',path:normalizeDailyFolder(options?.folder)},format:options?.format?.trim()||'YYYY-MM-DD',template:normalizeTemplate(options?.template),source:'core'};
 }
 const community=(app as App&{plugins?:{getPlugin?(id:string):{settings?:{daily?:{enabled?:boolean;folder?:string;format?:string;template?:string}}}|undefined}}).plugins;
 const periodic=community?.getPlugin?.('periodic-notes')?.settings?.daily;
 if(periodic?.enabled){
  return {folder:{kind:'folder',path:normalizeDailyFolder(periodic.folder)},format:periodic.format?.trim()||'YYYY-MM-DD',template:normalizeTemplate(periodic.template),source:'periodic'};
 }
 return null;
}
export function periodicNoteConfig(app:App,period:ReviewPeriod,override?:PeriodNoteTarget):PeriodNoteConfig|null{
 const defaultFmt=DEFAULT_PERIOD_FORMATS[period];
 const manualFolder=override?.folder?.trim()??'';
 const manualFormat=override?.format?.trim()??'';
 const manualTemplate=normalizeTemplate(override?.template)?.path;
 if(manualFolder){
  const normalized=normalizeDailyFolder(manualFolder);
  if(/\.md$/i.test(normalized)){
   return {mode:'file',path:normalized,format:'',...(manualTemplate?{template:manualTemplate}:{}),source:'manual'};
  }
  return {mode:'folder',path:normalized,format:manualFormat||defaultFmt,...(manualTemplate?{template:manualTemplate}:{}),source:'manual'};
 }
 const key=period==='week'?'weekly':period==='month'?'monthly':'yearly';
 const community=(app as App&{plugins?:{getPlugin?(id:string):{settings?:Partial<Record<'weekly'|'monthly'|'yearly',{enabled?:boolean;folder?:string;format?:string;template?:string}>>}|undefined}}).plugins;
 const periodic=community?.getPlugin?.('periodic-notes')?.settings?.[key];
 if(manualFormat){
  const tpl=manualTemplate??normalizeTemplate(periodic?.template)?.path;
  return {mode:'folder',path:periodic?.enabled?normalizeDailyFolder(periodic.folder):'',format:manualFormat,...(tpl?{template:tpl}:{}),source:'manual'};
 }
 if(periodic?.enabled){
  const tpl=normalizeTemplate(periodic.template)?.path;
  return {mode:'folder',path:normalizeDailyFolder(periodic.folder),format:periodic.format?.trim()||defaultFmt,...(tpl?{template:tpl}:{}),source:'periodic'};
 }
 return null;
}
const formatMoment=moment as unknown as (input:number[])=>{format(fmt:string):string};
export function captureService(host:FeatureHost){
 const vault=host.app.vault as App['vault']&{getConfig?(key:string):unknown};
 return new CaptureService(host.data,{
  now:()=>new Date(),
  format:(parts,format)=>formatMoment([+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second]).format(format),
  daily:()=>coreDailyConfig(host.app,host.settings.dailySource),
  attachmentPath:async(filename,sourcePath)=>{
   const folder=attachmentDestination(vault.getConfig?.('attachmentFolderPath'),sourcePath);
   if(!host.data.allowed(folder?folder+'/'+filename:filename))throw new SourceError('forbidden');
   return host.app.fileManager.getAvailablePathForAttachment(filename,sourcePath);
  }
 });
}

class CaptureModal extends Modal {
 private captureOpen=false;
 private receiving=0;
 private receipt='';
 private mounted=false;
 private targetLoaded=false;
 private captureHost?:HTMLElement;
 private recoveryHost?:HTMLElement;
 private recordInput?:RecordInput;
 private lastWrittenPath?:string;
 private boundWin?:Window;
 private compose?:RecordComposeModal;
 private expanding=false;
 private unbindPrivacy?:()=>void;
 private readonly submitRef=createRef<HTMLButtonElement>();
 constructor(readonly host:FeatureHost,readonly draft:CaptureDraft){super(host.app);}
 private get privacyHost(){return this.host as FeatureHost&Partial<RecordPrivacyHost>;}
 open(){if(this.captureOpen){if(!this.privacyHost.recordPrivacy)this.recordInput?.inputEl.focus();return;}super.open();}
 onOpen(){
  this.captureOpen=true;
  this.modalEl.classList.add('wb-shell-modal','wb-capture-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=this.host.t('quickCapture');
  this.contentEl.classList.add('wb-modal','home-workbench');
  this.unbindPrivacy?.();
  this.unbindPrivacy=bindRecordPrivacy(this.privacyHost,[this.modalEl,this.contentEl]);
  this.boundWin?.removeEventListener('keydown',this.captureKey,true);
  this.boundWin=this.modalEl.ownerDocument.defaultView??window;
  this.boundWin.addEventListener('keydown',this.captureKey,true);
  if(!this.mounted)this.mountHosts();
  void this.refreshTarget();
 }
 onClose(){
  this.captureOpen=false;
  this.unbindPrivacy?.();this.unbindPrivacy=undefined;
  this.boundWin?.removeEventListener('keydown',this.captureKey,true);this.boundWin=undefined;
  this.compose?.close();this.compose=undefined;
  this.recordInput?.close();
 }
 dispose(){
  this.close();
  if(this.captureHost){render(null,this.captureHost);this.captureHost.remove();this.captureHost=undefined;}
  if(this.recoveryHost){render(null,this.recoveryHost);this.recoveryHost.remove();this.recoveryHost=undefined;}
  this.recordInput?.destroy();this.recordInput=undefined;
  this.mounted=false;
 }
 private captureKey=(event:KeyboardEvent)=>{
  if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.isComposing)return;
  const target=event.target;
  if(!isNodeTarget(target)||!target.instanceOf(HTMLElement)||!(this.contentEl.contains(target)||!!this.compose?.contentEl.contains(target)))return;
  if(this.recordInput?.inputEl.contains(target))return;
  event.preventDefault();event.stopImmediatePropagation();
  this.submitRef.current?.click();
 };
 private mountHosts(){
  this.contentEl.replaceChildren();
  this.captureHost=node('div',this.contentEl,'wb-capture is-focused');
  this.recoveryHost=node('div',this.contentEl,'wb-capture-recovery');
  this.mounted=true;
  this.paint();
 }
 private readonly mountField=(field:HTMLDivElement|null)=>{
  if(!field)return;
  if(!this.recordInput){
   this.recordInput=new RecordInput(this.host.app,this.host.data,field,{
    label:this.host.t('captureFieldLabel'),placeholder:this.host.t('capturePlaceholder'),value:this.draft.input,
    onChange:value=>{this.draft.input=value;this.receipt='';this.paint();},
    onSubmit:()=>this.submitRef.current?.click(),
    onUndoWrite:()=>void this.draft.undoLast().then(ok=>{
     if(ok){
      if(this.lastWrittenPath){(this.host as FeatureHost&{records?:{markDirty(path:string):void}}).records?.markDirty(this.lastWrittenPath);this.lastWrittenPath=undefined;}
      this.host.refresh();this.receipt=this.host.t('captureUndone');this.paint();
     }
    }).catch(error=>new Notice(errorText(error))),
    onPasteFiles:files=>{this.receiving++;this.receipt='';this.paint();return saveRecordFiles(this.host,files).finally(()=>{this.receiving--;this.paint();});},
   });
   this.recordInput.inputEl.classList.add('wb-capture-input');
  }else this.recordInput.mount(field);
 };
 private async toggleExpand(){
  if(this.compose){this.compose.close();return;}
  const input=this.recordInput,capture=this.captureHost;
  if(!input||!capture||this.expanding)return;
  this.expanding=true;
  try{
   await input.readyToRender();
   const selection=input.selection;input.beforeRender();
   this.compose=new RecordComposeModal(this.host,capture,input,()=>{this.compose=undefined;this.paint();},selection);
   this.paint();
   this.compose.open();
   if(!this.privacyHost.recordPrivacy)input.restoreFocus();
  }finally{this.expanding=false;}
 }
 private async refreshTarget(){
  await this.draft.select('daily');
  this.targetLoaded=true;
  this.receipt='';
  this.paint();
  if(this.captureOpen&&!this.privacyHost.recordPrivacy)this.recordInput?.inputEl.focus();
 }
 private async handleSubmit(){
  const text=this.recordInput;
  if(!text||this.draft.busy||this.receiving>0||!text.value.trim())return;
  const normalized=demoteRecordBlockHeadings(text.value);
  this.draft.input=normalized.text;
  if(normalized.demoted>0)new Notice(this.host.t('recordHeadingDemoted'));
  const pending=this.draft.submit();
  text.setDisabled(true);
  this.receipt='';
  this.paint();
  const success=await pending;
  text.setDisabled(false);
  if(success){
   const writtenPath=this.draft.target?.path;
   this.lastWrittenPath=writtenPath;
   if(writtenPath)(this.host as FeatureHost&{records?:{markDirty(path:string):void}}).records?.markDirty(writtenPath);
   text.value='';this.draft.input='';
   this.host.refresh();
   await this.draft.select('daily');
  }
  this.receipt=success?this.host.t('captureSaved'):'';
  this.paint();
 }
 private paint(){
  if(!this.captureHost||!this.recoveryHost)return;
  const target=this.draft.target;
  const usable=!!target&&this.host.data.allowed(target.path);
  const headingLabel=target?.heading?' · '+target.heading:'';
  const error=this.draft.error?(this.draft.error instanceof RecordTimeError
   ?this.host.t('captureTimeErrorKept').replace('{msg}',this.draft.error.message)
   :this.draft.error.code==='conflict'
    ?this.host.t('captureConflictDraftKept')
    :this.host.t('captureUnavailableDraftKept')):'';
  const status=error||(this.receiving?this.host.t('captureSavingAttachments'):this.receipt);
  const expanded=!!this.compose;
  const expandLabel=expanded?'收起编辑':'展开编辑';
  const submitTip=usable?this.host.t('captureSubmitTo').replace('{target}',target.path+headingLabel):this.host.t('captureSubmit');
  const currentText=this.recordInput?.value??this.draft.input;
  const tool=(iconName:string,label:string,run:()=>void)=>(
   <button type="button" class="wb-icon-button wb-capture-tool" aria-label={label} onMouseDown={e=>e.preventDefault()} onClick={()=>runAction(run)}><Icon name={iconName}/></button>
  );

  render(<>
   <div class="wb-capture-body">
    <div class="wb-capture-field" ref={this.mountField}/>
    <div class="wb-capture-bar">
     <div class="wb-capture-tools">
      {tool('hash','插入 #标签',()=>this.recordInput?.insertSnippet('#'))}
      {tool('link','插入 [[双链]]',()=>this.recordInput?.insertSnippet('[['))}
      {tool('at-sign','插入 @快捷双链',()=>this.recordInput?.insertSnippet('@'))}
      <button type="button" class="wb-icon-button wb-capture-tool wb-capture-expand" aria-haspopup="dialog" aria-expanded={expanded} aria-label={expandLabel}
       onMouseDown={e=>e.preventDefault()} onClick={()=>void this.toggleExpand()}><Icon name={expanded?'minimize-2':'maximize-2'}/></button>
     </div>
     <div class="wb-capture-right">
      <span class={'wb-capture-status'+(error?' is-error':this.receipt?' is-ok':'')} role="status" ref={el=>{if(el)setTooltip(el,status);}}>{status||modKey()+' + Enter'}</span>
      <button type="button" ref={this.submitRef} class="wb-primary" data-wb-focus="capture-submit"
       disabled={this.draft.busy||this.receiving>0||!usable||!currentText.trim()}
       onClick={()=>void this.handleSubmit()}>{this.host.t('captureSubmit')}</button>
     </div>
    </div>
   </div>
   <div class="wb-destination">
    <p class={!this.targetLoaded||usable?'wb-hint':'wb-warning'}>{!this.targetLoaded?this.host.t('captureComputing'):usable?this.host.t('captureDestPrefix')+target.path+headingLabel:this.host.t('captureDestUnavailable')}</p>
   </div>
  </>,this.captureHost);
  if(this.submitRef.current)setTooltip(this.submitRef.current,submitTip);

  this.recoveryHost.hidden=!this.targetLoaded||(usable&&!error);
  render(<>
   <button type="button" class="wb-text-button" onClick={()=>runAction(async()=>{if(!this.draft.busy){await this.draft.select('daily');this.paint();}})}>{this.host.t('captureRefreshDest')}</button>
   <button type="button" class="wb-text-button" onClick={()=>openSettings(this.host.app,'daily-notes')}>{this.host.t('captureCoreDailySettings')}</button>
   <button type="button" class="wb-text-button" onClick={()=>openSettings(this.host.app,this.host.manifest.id)}>{this.host.t('captureExcludeSettings')}</button>
  </>,this.recoveryHost);
 }
}

export function registerCapture(host:FeatureHost){
 const draft=new CaptureDraft(host.capture);
 let modal:CaptureModal|undefined;
 const open=()=>{modal??=new CaptureModal(host,draft);modal.open();};
 (host as FeatureHost&{register?(cb:()=>void):void}).register?.(()=>modal?.dispose());
 host.registerAction('capture',host.t('quickCapture'),open);
 host.registerCommand('capture',host.t('cmdQuickCapture'),open);
 host.registerDaily(async(date)=>{try{await host.openTarget(date?await host.capture.openDailyAt(date):await host.capture.openDaily());}catch{new Notice(host.t('errDailySourceUnavailable'));}});
}

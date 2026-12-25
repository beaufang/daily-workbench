import { Modal, Notice, moment, setTooltip, type App } from 'obsidian';
import type { FeatureHost } from '../feature-api';
import { openSettings } from '../feature-api';
import { CaptureService, CaptureDraft, RecordTimeError, attachmentDestination, type DailyConfig } from '../capture-service';
import type { PeriodNoteTarget } from '../settings';
import { DEFAULT_PERIOD_FORMATS, type PeriodNoteConfig } from '../workbench/period-notes';
import type { ReviewPeriod } from '../workbench/period-review';
import { SourceError } from '../source';
import { RecordInput } from '../view/record-input';
import { RecordComposeModal } from '../view/modals/record-compose';
import { saveRecordFiles } from '../view/record-files';
import { bindRecordPrivacy, type RecordPrivacyHost } from '../view/record-compose-parts';
import { button, errorText, icon, isNodeTarget, modKey, node, syncExpandButton } from '../view/dom';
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
 private refreshTarget?:()=>Promise<void>;
 private recordInput?:RecordInput;
 private lastWrittenPath?:string;
 private boundWin?:Window;
 private compose?:RecordComposeModal;
 private submit?:HTMLButtonElement;
 private expand?:HTMLButtonElement;
 private expanding=false;
 private unbindPrivacy?:()=>void;
 constructor(readonly host:FeatureHost,readonly draft:CaptureDraft){super(host.app);}
 private get privacyHost(){return this.host as FeatureHost&Partial<RecordPrivacyHost>;}
 open(){if(this.captureOpen){if(!this.privacyHost.recordPrivacy)this.recordInput?.inputEl.focus();return;}super.open();}
 onOpen(){this.captureOpen=true;this.titleEl.classList.add('wb-modal-title');this.titleEl.textContent=this.host.t('quickCapture');this.unbindPrivacy?.();this.unbindPrivacy=bindRecordPrivacy(this.privacyHost,[this.modalEl,this.contentEl]);this.boundWin?.removeEventListener('keydown',this.captureKey,true);this.boundWin=this.modalEl.ownerDocument.defaultView??window;this.boundWin.addEventListener('keydown',this.captureKey,true);void (this.refreshTarget?this.refreshTarget():this.render());}
 onClose(){this.captureOpen=false;this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.boundWin?.removeEventListener('keydown',this.captureKey,true);this.boundWin=undefined;this.compose?.close();this.compose=undefined;this.recordInput?.close();}
 dispose(){this.close();this.recordInput?.destroy();this.recordInput=undefined;this.refreshTarget=undefined;}
 private captureKey=(event:KeyboardEvent)=>{if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.isComposing)return;const target=event.target;if(!isNodeTarget(target)||!target.instanceOf(HTMLElement)||!(this.contentEl.contains(target)||!!this.compose?.contentEl.contains(target)))return;if(this.recordInput?.inputEl.contains(target))return;event.preventDefault();event.stopImmediatePropagation();this.submit?.click();};
 private async toggleExpand(){
  if(this.compose){this.compose.close();return;}
  const input=this.recordInput;if(!input||this.expanding)return;
  this.expanding=true;
  try{
   await input.readyToRender();
   const capture=this.contentEl.querySelector<HTMLElement>('.wb-capture');if(!capture)return;
   const selection=input.selection;input.beforeRender();
   this.compose=new RecordComposeModal(this.host,capture,input,()=>{this.compose=undefined;if(this.expand)syncExpandButton(this.expand,false);},selection);
   if(this.expand)syncExpandButton(this.expand,true);this.compose.open();input.restoreFocus();
  }finally{this.expanding=false;}
 }
 private async render(){
  const el=this.contentEl;el.replaceChildren();
  this.modalEl.classList.add('wb-shell-modal','wb-capture-modal');
  el.classList.add('wb-modal','home-workbench');
  const capture=node('div',el,'wb-capture is-focused');
  const body=node('div',capture,'wb-capture-body');
  const field=node('div',body,'wb-capture-field');
  const text=this.recordInput=new RecordInput(this.host.app,this.host.data,field,{
   label:this.host.t('captureFieldLabel'),placeholder:this.host.t('capturePlaceholder'),value:this.draft.input,
   onChange:value=>{this.draft.input=value;show();},onSubmit:()=>this.submit?.click(),
   onUndoWrite:()=>void this.draft.undoLast().then(ok=>{if(ok){if(this.lastWrittenPath){(this.host as FeatureHost&{records?:{markDirty(path:string):void}}).records?.markDirty(this.lastWrittenPath);this.lastWrittenPath=undefined;}this.host.refresh();show(this.host.t('captureUndone'));}}).catch(error=>new Notice(errorText(error))),
   onPasteFiles:files=>{this.receiving++;show();return saveRecordFiles(this.host,files).finally(()=>{this.receiving--;show();});},
  });
  text.inputEl.classList.add('wb-capture-input');
  const bar=node('div',body,'wb-capture-bar');
  const toolGroup=node('div',bar,'wb-capture-tools');
  const tool=(iconName:string,label:string,run:()=>void)=>{const b=button(toolGroup,'',run,'wb-icon-button wb-capture-tool');icon(b,iconName);b.setAttribute('aria-label',label);b.addEventListener('mousedown',event=>event.preventDefault());return b;};
  tool('hash','插入 #标签',()=>text.insertSnippet('#'));
  tool('link','插入 [[双链]]',()=>text.insertSnippet('[['));
  tool('at-sign','插入 @快捷双链',()=>text.insertSnippet('@'));
  const expand=this.expand=button(toolGroup,'',()=>void this.toggleExpand(),'wb-icon-button wb-capture-tool wb-capture-expand');expand.setAttribute('aria-haspopup','dialog');expand.addEventListener('mousedown',event=>event.preventDefault());syncExpandButton(expand,false);

  const right=node('div',bar,'wb-capture-right');
  const message=node('span',right,'wb-capture-status',modKey()+' + Enter');message.setAttribute('role','status');
  const submit=this.submit=this.host.button(right,this.host.t('captureSubmit'),async()=>{if(this.draft.busy||this.receiving>0||!text.value.trim())return;this.draft.input=text.value;const pending=this.draft.submit();submit.disabled=true;text.setDisabled(true);const success=await pending;text.setDisabled(false);if(success){const writtenPath=this.draft.target?.path;this.lastWrittenPath=writtenPath;if(writtenPath)(this.host as FeatureHost&{records?:{markDirty(path:string):void}}).records?.markDirty(writtenPath);text.value='';this.draft.input='';this.host.refresh();await this.draft.select('daily');}show(success?this.host.t('captureSaved'):'');});
  submit.classList.add('wb-primary');
  submit.dataset.wbFocus='capture-submit';

  const destinationRow=node('div',capture,'wb-destination');
  const destination=this.host.text(destinationRow,this.host.t('captureComputing'),'wb-hint');
  const recovery=node('div',el,'wb-capture-recovery');
  recovery.hidden=true;
  const refresh=this.host.button(recovery,this.host.t('captureRefreshDest'),async()=>{if(!this.draft.busy){await this.draft.select('daily');show();}});refresh.classList.add('wb-text-button');
  const dailyBtn=this.host.button(recovery,this.host.t('captureCoreDailySettings'),()=>openSettings(this.host.app,'daily-notes'));dailyBtn.classList.add('wb-text-button');
  const excludeBtn=this.host.button(recovery,this.host.t('captureExcludeSettings'),()=>openSettings(this.host.app,this.host.manifest.id));excludeBtn.classList.add('wb-text-button');

  const show=(receipt='')=>{
   const target=this.draft.target;
   const usable=!!target&&this.host.data.allowed(target.path);
   const headingLabel=target?.heading?' · '+target.heading:'';
   destination.textContent=usable?this.host.t('captureDestPrefix')+target.path+headingLabel:this.host.t('captureDestUnavailable');
   destination.classList.toggle('wb-warning',!usable);
   destination.classList.toggle('wb-hint',usable);
   setTooltip(submit,usable?this.host.t('captureSubmitTo').replace('{target}',target.path+headingLabel):this.host.t('captureSubmit'));
   const error=this.draft.error?(this.draft.error instanceof RecordTimeError?this.host.t('captureTimeErrorKept').replace('{msg}',this.draft.error.message):this.draft.error.code==='conflict'?this.host.t('captureConflictDraftKept'):this.host.t('captureUnavailableDraftKept')):'';
   const status=error||(this.receiving?this.host.t('captureSavingAttachments'):receipt);
   message.textContent=status||modKey()+' + Enter';
   message.classList.toggle('is-error',!!error);
   message.classList.toggle('is-ok',!error&&!!receipt);
   setTooltip(message,status);
   recovery.hidden=usable&&!error;
   submit.disabled=this.draft.busy||this.receiving>0||!usable||!text.value.trim();
  };
  this.refreshTarget=async()=>{await this.draft.select('daily');show();if(!this.privacyHost.recordPrivacy)text.inputEl.focus();};
  await this.refreshTarget();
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

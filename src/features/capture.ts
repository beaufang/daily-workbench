import { Modal, Notice, moment, setTooltip, type App } from 'obsidian';
import type { FeatureHost } from '../feature-api';
import { openSettings } from '../feature-api';
import { CaptureService, CaptureDraft, RecordTimeError, attachmentDestination, type DailyConfig } from '../capture-service';
import { SourceError } from '../source';
import { RecordInput } from '../view/record-input';
import { RecordComposeModal } from '../view/modals/record-compose';
import { saveRecordFiles } from '../view/record-files';
import { bindRecordPrivacy, type RecordPrivacyHost } from '../view/record-compose-parts';
import { button, errorText, icon, isNodeTarget, modKey, node, syncExpandButton } from '../view/dom';
export function coreDailyConfig(app:App,override?:{folder?:string;format?:string;template?:string}):DailyConfig|null{
 const manualFolder=override?.folder?.trim();
 if(manualFolder){
  const manualTemplate=override?.template?.trim();
  return {folder:{kind:'folder',path:manualFolder},format:override?.format?.trim()||'YYYY-MM-DD',template:manualTemplate?{kind:'note',path:/\.md$/i.test(manualTemplate)?manualTemplate:manualTemplate+'.md'}:undefined,source:'manual'};
 }
 const internal=(app as App&{internalPlugins?:{getPluginById(id:string):{enabled:boolean;instance?:{options?:{folder?:string;format?:string;template?:string}}}|undefined}}).internalPlugins;
 const plugin=internal?.getPluginById('daily-notes');const options=plugin?.instance?.options;
 if(plugin?.enabled&&options&&typeof options.folder==='string'&&options.folder.trim()){
  const template=options.template?.trim();
  return {folder:{kind:'folder',path:options.folder.trim()},format:options.format?.trim()||'YYYY-MM-DD',template:template?{kind:'note',path:/\.md$/i.test(template)?template:template+'.md'}:undefined,source:'core'};
 }
 const community=(app as App&{plugins?:{getPlugin?(id:string):{settings?:{daily?:{enabled?:boolean;folder?:string;format?:string;template?:string}}}|undefined}}).plugins;
 const periodic=community?.getPlugin?.('periodic-notes')?.settings?.daily;
 if(periodic?.enabled&&typeof periodic.folder==='string'&&periodic.folder.trim()){
  const template=periodic.template?.trim();
  return {folder:{kind:'folder',path:periodic.folder.trim()},format:periodic.format?.trim()||'YYYY-MM-DD',template:template?{kind:'note',path:/\.md$/i.test(template)?template:template+'.md'}:undefined,source:'periodic'};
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
 private cachedAttachments:string[]=[];
 private boundWin?:Window;
 private compose?:RecordComposeModal;
 private submit?:HTMLButtonElement;
 private expand?:HTMLButtonElement;
 private expanding=false;
 private unbindPrivacy?:()=>void;
 constructor(readonly host:FeatureHost,readonly draft:CaptureDraft){super(host.app);}
 private get privacyHost(){return this.host as FeatureHost&Partial<RecordPrivacyHost>;}
 open(){if(this.captureOpen){if(!this.privacyHost.recordPrivacy)this.recordInput?.inputEl.focus();return;}super.open();}
 onOpen(){this.captureOpen=true;this.titleEl.classList.add('wb-modal-title');this.titleEl.textContent='闪记';this.unbindPrivacy?.();this.unbindPrivacy=bindRecordPrivacy(this.privacyHost,[this.modalEl,this.contentEl]);this.boundWin?.removeEventListener('keydown',this.captureKey,true);this.boundWin=this.modalEl.ownerDocument.defaultView??window;this.boundWin.addEventListener('keydown',this.captureKey,true);void (this.refreshTarget?this.refreshTarget():this.render());}
 onClose(){this.captureOpen=false;this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.boundWin?.removeEventListener('keydown',this.captureKey,true);this.boundWin=undefined;this.compose?.close();this.compose=undefined;if(this.recordInput){this.draft.input=this.recordInput.value;this.cachedAttachments=this.recordInput.attachmentPaths;this.recordInput.destroy();this.recordInput=undefined;}this.refreshTarget=undefined;}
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
   label:'记录内容',placeholder:'此刻，想记点什么？（支持 #标签、[[双链、@快捷）',value:this.draft.input,
   onChange:value=>{this.draft.input=value;show();},onSubmit:()=>this.submit?.click(),
   onUndoWrite:()=>void this.draft.undoLast().then(ok=>{if(ok){this.host.refresh();show('已撤销记录');}}).catch(error=>new Notice(errorText(error))),
   onPasteFiles:files=>{this.receiving++;show();return saveRecordFiles(this.host,files).finally(()=>{this.receiving--;show();});},
  });
  if(this.cachedAttachments.length)text.restoreAttachments(this.cachedAttachments);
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
  const submit=this.submit=this.host.button(right,'记录',async()=>{if(this.draft.busy||this.receiving>0||!text.value.trim())return;this.draft.input=text.value;const pending=this.draft.submit();submit.disabled=true;text.setDisabled(true);const success=await pending;text.setDisabled(false);if(success){const writtenPath=this.draft.target?.path;if(writtenPath)(this.host as FeatureHost&{records?:{markDirty(path:string):void}}).records?.markDirty(writtenPath);text.value='';this.draft.input='';this.cachedAttachments=[];this.host.refresh();await this.draft.select('daily');}show(success?'已记录':'');});
  submit.classList.add('wb-primary');
  submit.dataset.wbFocus='capture-submit';

  const destinationRow=node('div',capture,'wb-destination');
  const destination=this.host.text(destinationRow,'正在计算写入位置…','wb-hint');
  const recovery=node('div',el,'wb-capture-recovery');
  recovery.hidden=true;
  const refresh=this.host.button(recovery,'刷新写入位置',async()=>{if(!this.draft.busy){await this.draft.select('daily');show();}});refresh.classList.add('wb-text-button');
  const dailyBtn=this.host.button(recovery,'核心日记设置',()=>openSettings(this.host.app,'daily-notes'));dailyBtn.classList.add('wb-text-button');
  const excludeBtn=this.host.button(recovery,'排除目录设置',()=>openSettings(this.host.app,this.host.manifest.id));excludeBtn.classList.add('wb-text-button');

  const show=(receipt='')=>{
   const target=this.draft.target;
   const usable=!!target&&this.host.data.allowed(target.path);
   const headingLabel=target?.heading?' · '+target.heading:'';
   destination.textContent=usable?'写入：'+target.path+headingLabel:'目标未配置或不可用：请在设置中启用日记并允许该目录。';
   destination.classList.toggle('wb-warning',!usable);
   destination.classList.toggle('wb-hint',usable);
   setTooltip(submit,usable?'记录到 '+target.path+headingLabel:'记录');
   const error=this.draft.error?(this.draft.error instanceof RecordTimeError?this.draft.error.message+'，输入已保留。':this.draft.error.code==='conflict'?'正本或目标已变化，请刷新写入位置后重试，输入已保留。':'写入或配置不可用，请检查日记设置，输入已保留。'):'';
   const status=error||(this.receiving?'正在保存附件…':receipt);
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
 host.registerAction('capture','闪记',open);
 host.registerCommand('capture','快速记录',open);
 host.registerDaily(async(date)=>{try{await host.openTarget(date?await host.capture.openDailyAt(date):await host.capture.openDaily());}catch{new Notice('日记来源或核心配置不可用，请检查日记设置与工作台排除目录。');}});
}

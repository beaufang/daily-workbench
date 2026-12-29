import type HomePlugin from '../../main';
import { normalizePath } from '../../source';
import type { PeriodNoteWriteResult, ResolvedPeriodTarget } from '../../workbench/period-notes';
import { Icon, WorkbenchModal } from '../modal';
import { bindRecordPrivacy } from '../record-privacy';

export interface PeriodNoteWriteOptions {
 resolved:ResolvedPeriodTarget;
 content:string;
 anchorDate:string;
 onWritten:(result:PeriodNoteWriteResult)=>void;
}

export class PeriodNoteWriteModal extends WorkbenchModal {
 private unbindPrivacy?:()=>void;
 private revision=0;
 private path='';
 private heading='';
 private preview='';
 private exists=false;
 private ready?:string;

 constructor(private readonly plugin:HomePlugin,private readonly options:PeriodNoteWriteOptions){super(plugin.app);}

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-period-write-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.contentEl.classList.add('wb-period-write');
  this.unbindPrivacy=bindRecordPrivacy(this.plugin,[this.modalEl,this.contentEl],{keyTarget:null});
  const {resolved,content}=this.options;
  this.path=resolved.path;
  this.heading=resolved.heading;
  this.preview=content.trim();
  this.exists=resolved.exists;
  this.present(this.plugin.t('periodWriteTitle'),()=>this.editor(),false);
  void this.checkPath();
 }

 protected dispose(){
  this.revision++;
  this.unbindPrivacy?.();
  this.unbindPrivacy=undefined;
 }

 private target(){
  const path=normalizePath(this.path.trim());
  if(!path)return;
  const target=/\.md$/i.test(path)?path:path+'.md';
  if(this.plugin.data.allowed(target))return target;
 }

 private async checkPath(){
  const revision=++this.revision;
  const target=this.target();
  this.ready=undefined;
  this.error=target?'':this.plugin.t('periodWriteBlocked');
  this.update();
  if(!target)return;
  const stat=await this.plugin.data.stat(target).catch(()=>null);
  if(revision!==this.revision)return;
  this.ready=target;
  this.exists=!!stat&&!stat.folder;
  this.update();
 }

 private save(){
  const target=this.target();
  if(!target){this.error=this.plugin.t('periodWriteBlocked');this.update();return;}
  if(target!==this.ready||!this.preview.trim())return;
  const {resolved,anchorDate,onWritten}=this.options;
  this.contentEl.setAttribute('aria-busy','true');
  this.submit(()=>this.plugin.periodNotes.writeReview({
   path:target,heading:this.heading,content:this.preview,anchorDate,
   template:target===resolved.path?resolved.template:undefined,
  }),result=>{
   try{this.plugin.refresh(result.path);onWritten(result);}
   finally{this.close();}
  });
 }

 protected onFailure(){this.contentEl.setAttribute('aria-busy','false');}

 private editor(){
  const t=this.plugin.t.bind(this.plugin);
  const {source}=this.options.resolved;
  const blocked=!this.target();
  return <>
   <div class="wb-period-write-meta">
    <span class="wb-chip">{t(source==='periodic'?'periodWriteSourcePeriodic':source==='manual'?'periodWriteSourceManual':'periodWriteSourceDefault')}</span>
    <span class={blocked?'wb-warning':'wb-hint'}>{t(blocked?'periodWriteBlocked':this.exists?'periodWriteAppendHint':'periodWriteCreateHint')}</span>
   </div>
   <label class="wb-field"><span>{t('periodWriteTarget')}</span>
    <input type="text" data-wb-focus="period-write-path" value={this.path} onInput={e=>{this.path=e.currentTarget.value;void this.checkPath();}}/>
   </label>
   <label class="wb-field"><span>{t('periodWriteHeading')}</span>
    <input type="text" data-wb-focus="period-write-heading" value={this.heading} onInput={e=>{this.heading=e.currentTarget.value;}}/>
   </label>
   <label class="wb-field"><span>{t('periodWritePreview')}</span>
    <textarea class="wb-period-write-preview" rows={10} data-wb-focus="period-write-preview" value={this.preview}
     onInput={e=>{this.preview=e.currentTarget.value;this.update();}}/>
   </label>
   <div class="wb-form-status" role="alert">{this.error}</div>
   <div class="wb-modal-actions">
    <button type="button" class="wb-quiet" onClick={()=>this.close()}>{t('goalCancel')}</button>
    <button type="button" class="wb-primary" data-wb-focus="period-write-submit" onClick={()=>this.save()}
     disabled={this.busy||blocked||!this.ready||!this.preview.trim()}><Icon name="file-plus-2"/><span>{t('periodWriteConfirm')}</span></button>
   </div>
  </>;
 }
}

import { Modal } from 'obsidian';
import type HomePlugin from '../../main';
import { normalizePath } from '../../source';
import type { PeriodNoteWriteResult, ResolvedPeriodTarget } from '../../workbench/period-notes';
import { button, errorText, icon, node } from '../dom';

export interface PeriodNoteWriteOptions {
 resolved:ResolvedPeriodTarget;
 content:string;
 anchorDate:string;
 onWritten:(result:PeriodNoteWriteResult)=>void;
}

export class PeriodNoteWriteModal extends Modal {
 private unbindPrivacy?:()=>void;
 private busy=false;

 constructor(private readonly plugin:HomePlugin,private readonly options:PeriodNoteWriteOptions){
  super(plugin.app);
 }

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-period-write-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=this.plugin.t('periodWriteTitle');
  this.contentEl.classList.add('wb-modal','wb-period-write');
  const syncPrivacy=(enabled:boolean)=>{
   this.modalEl.classList.toggle('is-record-privacy',enabled);
   this.contentEl.classList.toggle('is-record-privacy',enabled);
  };
  this.unbindPrivacy=this.plugin.onRecordPrivacy(syncPrivacy);
  syncPrivacy(this.plugin.recordPrivacy);
  this.render();
 }

 onClose(){
  this.unbindPrivacy?.();
  this.unbindPrivacy=undefined;
 }

 close(){if(!this.busy)super.close();}

 private render(){
  const {plugin,options,contentEl:el}=this;
  const {resolved}=options;
  const t=plugin.t.bind(plugin);
  el.replaceChildren();

  const meta=node('div',el,'wb-period-write-meta');
  const sourceKey=resolved.source==='periodic'
   ?'periodWriteSourcePeriodic'
   :resolved.source==='manual'
    ?'periodWriteSourceManual'
    :'periodWriteSourceDefault';
  node('span',meta,'wb-chip',t(sourceKey));
  const hint=node('span',meta,'wb-hint',
   !resolved.allowed?t('periodWriteBlocked'):resolved.exists?t('periodWriteAppendHint'):t('periodWriteCreateHint')
  );

  const pathField=node('label',el,'wb-field');
  node('span',pathField,'',t('periodWriteTarget'));
  const pathInput=node('input',pathField);
  pathInput.type='text';
  pathInput.value=resolved.path;
  pathInput.dataset.wbFocus='period-write-path';

  const headingField=node('label',el,'wb-field');
  node('span',headingField,'',t('periodWriteHeading'));
  const headingInput=node('input',headingField);
  headingInput.type='text';
  headingInput.value=resolved.heading;
  headingInput.dataset.wbFocus='period-write-heading';

  const previewField=node('label',el,'wb-field');
  node('span',previewField,'',t('periodWritePreview'));
  const previewArea=node('textarea',previewField,'wb-period-write-preview');
  previewArea.rows=10;
  previewArea.value=options.content.trim();
  previewArea.dataset.wbFocus='period-write-preview';

  const status=node('div',el,'wb-form-status');
  status.setAttribute('role','alert');

  const actions=node('div',el,'wb-modal-actions');
  button(actions,t('goalCancel'),()=>this.close(),'wb-quiet');
  const submit=button(actions,'',()=>void save(),'wb-primary');
  icon(submit,'file-plus-2');
  node('span',submit,'',t('periodWriteConfirm'));
  submit.dataset.wbFocus='period-write-submit';

  let checkSeq=0;
  const syncPathState=async()=>{
   const seq=++checkSeq;
   const raw=pathInput.value.trim();
   const normalized=raw?normalizePath(raw):null;
   const target=normalized?(/\.md$/i.test(normalized)?normalized:normalized+'.md'):null;
   const allowed=!!target&&plugin.data.allowed(target);
   if(!target||!allowed){
    hint.textContent=t('periodWriteBlocked');
    hint.className='wb-warning';
    status.textContent=t('periodWriteBlocked');
    submit.disabled=true;
    return;
   }
   status.textContent='';
   const stat=await plugin.data.stat(target).catch(()=>null);
   if(seq!==checkSeq||!pathInput.isConnected)return;
   const exists=!!(stat&&!stat.folder);
   hint.textContent=exists?t('periodWriteAppendHint'):t('periodWriteCreateHint');
   hint.className='wb-hint';
   submit.disabled=this.busy||!previewArea.value.trim();
  };

  pathInput.addEventListener('input',()=>{void syncPathState();});
  previewArea.addEventListener('input',()=>{
   if(!status.textContent)submit.disabled=this.busy||!previewArea.value.trim();
  });
  void syncPathState();

  const save=async()=>{
   if(this.busy)return;
   const raw=pathInput.value.trim();
   const normalized=raw?normalizePath(raw):null;
   const target=normalized?(/\.md$/i.test(normalized)?normalized:normalized+'.md'):null;
   if(!target||!plugin.data.allowed(target)){
    status.textContent=t('periodWriteBlocked');
    return;
   }
   this.busy=true;
   submit.disabled=true;
   el.setAttribute('aria-busy','true');
   try{
    const result=await plugin.periodNotes.writeReview({
     path:target,
     heading:headingInput.value,
     content:previewArea.value,
     template:target===resolved.path?resolved.template:undefined,
     anchorDate:options.anchorDate,
    });
    plugin.refresh(result.path);
    this.busy=false;
    options.onWritten(result);
    this.close();
   }catch(error){
    this.busy=false;
    el.setAttribute('aria-busy','false');
    submit.disabled=false;
    status.textContent=errorText(error);
   }
  };
 }
}

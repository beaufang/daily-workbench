import { Modal, Notice } from 'obsidian';
import type HomePlugin from '../../main';
import { ANNOTATION_KINDS, formatAnnotationDigestMarkdown, type AnnotationDigestOrder, type AnnotationKind, type NoteAnnotation, type NoteAnnotationDigest } from '../../note-annotations';
import { recordExcerpt, type RecordEntry } from '../../record-service';
import type { DistillSuggestion } from '../../distill-service';
import { annotationNotice } from '../annotation-actions';
import { annotationKindLabel } from '../annotation-kind';
import { button, errorText, icon, node } from '../dom';
import { bindRecordPrivacy, maskPrivacyToast } from '../record-compose-parts';
import { NotePickerModal } from './pickers';

export interface RecordDistillHost {
 onDistilled?(result:{path:string;undo:()=>Promise<void>}):void;
 closed?():void;
}

export class RecordDistillModal extends Modal {
 private mode:'append'|'create'='append';
 private suggestions:DistillSuggestion[]=[];
 private folders:string[]=[''];
 private targetPath='';
 private headings:string[]=[];
 private heading='';
 private headingSeq=0;
 private headingSelect?:HTMLSelectElement;
 private folder='';
 private title='';
 private includeSource:boolean;
 private markOriginal:boolean;
 private busy=false;
 private closed=false;
 private statusText='';
 private statusTone:'ok'|'error'='ok';
 private unbindPrivacy?:()=>void;

 constructor(readonly plugin:HomePlugin,readonly rows:readonly RecordEntry[],readonly host:RecordDistillHost={}){
  super(plugin.app);
  this.includeSource=plugin.settings.distill.includeSourceLink;
  this.markOriginal=plugin.settings.distill.markOriginal;
  this.folder=plugin.settings.distill.defaultFolder;
  const first=rows[0];
  this.title=first?recordExcerpt(plugin.data.sanitize(first.text,first.path).text).replace(/[…]+$/,''):'';
 }

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-distill-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=this.rows.length>1?this.plugin.t('distillBatch')+' ('+this.rows.length+')':this.plugin.t('distill');
  this.contentEl.classList.add('wb-modal','wb-distill');
  this.unbindPrivacy?.();
  this.unbindPrivacy=bindRecordPrivacy(this.plugin,[this.modalEl,this.contentEl]);
  const loading=node('div',this.contentEl,'wb-loading');
  icon(loading,'loader');
  node('p',loading,'wb-hint','正在准备目标笔记与目录…');
  void this.load();
 }

 close(){if(!this.busy)super.close();}
 onClose(){this.closed=true;this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.host.closed?.();}

 private async load(){
  try{
   const [suggestions,folders]=await Promise.all([
    this.plugin.distill.suggestNotes(this.rows),
    this.plugin.distill.listFolders(),
   ]);
   if(this.closed)return;
   this.suggestions=suggestions;
   this.folders=folders;
   if(suggestions.length){
    this.mode='append';
    this.targetPath=suggestions[0].path;
    await this.loadHeadings(this.targetPath);
   }else{
    this.mode='create';
   }
   if(this.folder&&!this.folders.includes(this.folder))this.folders=[this.folder,...this.folders];
   this.draw();
  }catch(error){
   if(this.closed)return;
   this.contentEl.replaceChildren();
   node('p',this.contentEl,'wb-warning',errorText(error));
  }
 }

 private async loadHeadings(path:string){
  const seq=++this.headingSeq;
  this.headings=[];
  this.heading='';
  const trimmed=path.trim();
  if(!trimmed)return;
  try{
   const list=await this.plugin.distill.listHeadings(trimmed);
   if(this.closed||seq!==this.headingSeq)return;
   this.headings=list;
  }catch{
   if(!this.closed&&seq===this.headingSeq)this.headings=[];
  }
 }

 private syncHeadings(){
  const select=this.headingSelect;
  if(!select||!select.isConnected||this.closed)return;
  select.replaceChildren();
  const tailOpt=node('option',select,'','追加到笔记末尾');
  tailOpt.value='';
  for(const h of this.headings){
   const opt=node('option',select,'','章节：'+h);
   opt.value=h;
  }
  select.value=this.heading;
 }

 private draw(){
  const el=this.contentEl;
  el.replaceChildren();

  const summary=node('div',el,'wb-distill-summary');
  node('span',summary,'wb-distill-count','已选 '+this.rows.length+' 条记录');
  const previews=node('div',summary,'wb-distill-previews');
  for(const row of this.rows.slice(0,4)){
   const item=node('div',previews,'wb-distill-preview');
   node('span',item,'wb-distill-time',row.date+' '+row.time.slice(0,5));
   node('span',item,'wb-distill-excerpt',recordExcerpt(this.plugin.data.sanitize(row.text,row.path).text));
  }
  if(this.rows.length>4)node('span',previews,'wb-hint','其余 '+(this.rows.length-4)+' 条也将一并写入');

  const tabs=node('div',el,'wb-review-tabs');
  tabs.setAttribute('role','tablist');
  const addTab=(id:'append'|'create',label:string)=>{
   const active=this.mode===id;
   const tab=button(tabs,label,()=>{if(this.busy||this.mode===id)return;this.mode=id;this.statusText='';this.draw();},'wb-review-tab'+(active?' is-active':''));
   tab.setAttribute('role','tab');
   tab.setAttribute('aria-selected',String(active));
   tab.dataset.wbFocus='distill-tab-'+id;
  };
  addTab('append','追加到已有笔记');
  addTab('create','新建笔记');

  if(this.mode==='append'){
   if(this.suggestions.length){
    const recSec=node('div',el,'wb-distill-suggests');
    node('span',recSec,'wb-hint','推荐目标（记录中提及）：');
    const chips=node('div',recSec,'wb-topics-chips');
    for(const item of this.suggestions.slice(0,6)){
     const active=this.targetPath===item.path;
     const chip=button(chips,'',async()=>{
      if(this.busy)return;
      this.targetPath=item.path;
      await this.loadHeadings(item.path);
      if(!this.closed)this.draw();
     },'wb-topic-chip'+(active?' is-active':''));
     icon(chip,'file-text');
     node('span',chip,'wb-topic-chip-name',item.name);
     if(item.count>1)node('span',chip,'wb-topic-chip-count',String(item.count));
    }
   }
   const targetGroup=node('label',el,'wb-field','目标笔记');
   const row=node('div',targetGroup,'wb-field-row');
   const targetInput=node('input',row);
   targetInput.type='text';
   targetInput.placeholder='选择或输入笔记路径，例如 Notes/思考.md';
   targetInput.value=this.targetPath;
   targetInput.disabled=this.busy;
   targetInput.addEventListener('input',()=>{
    this.targetPath=targetInput.value.trim();
    this.syncSubmit();
   });
   targetInput.addEventListener('change',()=>{
    this.targetPath=targetInput.value.trim();
    this.syncSubmit();
    void this.loadHeadings(this.targetPath).then(()=>this.syncHeadings());
   });
   const pick=button(row,'',()=>{
    void new NotePickerModal(this.plugin,path=>{
     this.targetPath=path;
     void this.loadHeadings(path).then(()=>{if(!this.closed)this.draw();});
    }).load();
   },'wb-pick');
   icon(pick,'file-search');
   pick.setAttribute('aria-label','选择笔记');

   const headingGroup=node('label',el,'wb-field','写入位置（可选章节）');
   const headingSelect=node('select',headingGroup);
   headingSelect.disabled=this.busy;
   this.headingSelect=headingSelect;
   this.syncHeadings();
   headingSelect.addEventListener('change',()=>{this.heading=headingSelect.value;});
  }else{
   this.headingSelect=undefined;
   const titleGroup=node('label',el,'wb-field','新笔记标题');
   const titleInput=node('input',titleGroup);
   titleInput.type='text';
   titleInput.placeholder='为提炼的知识起个标题…';
   titleInput.value=this.title;
   titleInput.disabled=this.busy;
   titleInput.dataset.wbFocus='distill-title';
   titleInput.addEventListener('input',()=>{this.title=titleInput.value;this.syncSubmit();});

   const folderGroup=node('label',el,'wb-field','目标目录');
   const folderSelect=node('select',folderGroup);
   folderSelect.disabled=this.busy;
   for(const f of this.folders){
    const opt=node('option',folderSelect,'',f||'库根目录');
    opt.value=f;
   }
   folderSelect.value=this.folder;
   folderSelect.addEventListener('change',()=>{this.folder=folderSelect.value;});
  }

  const opts=node('div',el,'wb-distill-options');
  const check=(label:string,checked:boolean,onChange:(v:boolean)=>void)=>{
   const wrap=node('label',opts,'wb-distill-check');
   const box=node('input',wrap);
   box.type='checkbox';
   box.checked=checked;
   box.disabled=this.busy;
   box.addEventListener('change',()=>onChange(box.checked));
   node('span',wrap,'',label);
  };
  check('附加原日记来源链接',this.includeSource,v=>{this.includeSource=v;});
  check('在原记录标记已沉淀',this.markOriginal,v=>{this.markOriginal=v;});

  if(this.statusText){
   const status=node('p',el,'wb-form-status'+(this.statusTone==='error'?' is-error':' is-ok'),this.statusText);
   status.setAttribute('role','status');
  }

  const actions=node('div',el,'wb-modal-actions');
  const cancel=button(actions,'取消',()=>this.close(),'wb-quiet');
  cancel.disabled=this.busy;
  const submit=button(actions,this.mode==='append'?'追加到笔记':'创建笔记',()=>void this.submit(),'wb-primary');
  submit.dataset.wbFocus='distill-submit';
  this.syncSubmit();
 }

 private syncSubmit(){
  const submit=this.contentEl.querySelector<HTMLButtonElement>('[data-wb-focus="distill-submit"]');
  if(!submit)return;
  const ready=this.mode==='append'?!!this.targetPath.trim():!!this.title.trim();
  submit.disabled=this.busy||!ready;
 }

 private async submit(){
  if(this.busy)return;
  this.busy=true;
  this.statusText='正在写入笔记…';
  this.statusTone='ok';
  this.draw();
  try{
   const result=this.mode==='append'
    ?await this.plugin.distill.appendToNote(this.rows,{targetPath:this.targetPath,heading:this.heading||undefined,includeSourceLink:this.includeSource,markOriginal:this.markOriginal})
    :await this.plugin.distill.createNote(this.rows,{folder:this.folder,title:this.title,includeSourceLink:this.includeSource,markOriginal:this.markOriginal});
   if(this.closed)return;
   this.busy=false;
   this.host.onDistilled?.(result);
   const rawNotice='已沉淀到 '+result.path.replace(/\.md$/i,'');
   new Notice(this.plugin.recordPrivacy?maskPrivacyToast(rawNotice):rawNotice);
   this.plugin.refresh();
   super.close();
  }catch(error){
   if(this.closed)return;
   this.busy=false;
   this.statusText=errorText(error);
   this.statusTone='error';
   this.draw();
  }
 }
}

export class NoteAnnotationSynthesisModal extends Modal {
 private mode:'create'|'append'='create';
 private order:AnnotationDigestOrder='document';
 private kindFilter?:AnnotationKind;
 private digest?:NoteAnnotationDigest;
 private noteLink='';
 private folders:string[]=[''];
 private suggestions:DistillSuggestion[]=[];
 private targetPath='';
 private headings:string[]=[];
 private heading='';
 private headingSeq=0;
 private headingSelect?:HTMLSelectElement;
 private folder='';
 private title='';
 private includeSource:boolean;
 private markOriginal:boolean;
 private busy=false;
 private closed=false;
 private statusText='';
 private statusTone:'ok'|'error'='ok';
 private unbindPrivacy?:()=>void;

 constructor(
  readonly plugin:HomePlugin,
  readonly notePath:string,
  readonly annotations:readonly NoteAnnotation[],
  readonly host:RecordDistillHost={}
 ){
  super(plugin.app);
  this.includeSource=plugin.settings.distill.includeSourceLink;
  this.markOriginal=plugin.settings.distill.markOriginal;
  this.folder=plugin.settings.distill.defaultFolder;
  const noteName=notePath.replace(/\.md$/i,'').split('/').pop()||notePath;
  this.title=noteName+' · 精读批注';
 }

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-distill-modal','wb-synthesis-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=this.plugin.t('annSynthesizeTitle');
  this.contentEl.classList.add('wb-modal','wb-distill','wb-synthesis');
  this.unbindPrivacy?.();
  this.unbindPrivacy=bindRecordPrivacy(this.plugin,[this.modalEl,this.contentEl]);
  const loading=node('div',this.contentEl,'wb-loading');
  icon(loading,'loader');
  node('p',loading,'wb-hint','正在汇总整篇批注…');
  void this.load();
 }

 close(){if(!this.busy)super.close();}
 onClose(){this.closed=true;this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.host.closed?.();}

 private async load(){
  try{
   const rows=this.annotations.map(item=>item.row);
   const [built,folders,suggestions]=await Promise.all([
    this.plugin.distill.buildAnnotationDigest({
     notePath:this.notePath,
     annotations:this.annotations,
     order:this.order,
     kinds:this.kindFilter?[this.kindFilter]:[],
    }),
    this.plugin.distill.listFolders(),
    this.plugin.distill.suggestNotes(rows),
   ]);
   if(this.closed)return;
   this.digest=built.digest;
   this.noteLink=built.noteLink;
   this.folders=folders;
   this.suggestions=suggestions;
   if(this.folder&&!this.folders.includes(this.folder))this.folders=[this.folder,...this.folders];
   this.draw();
  }catch(error){
   if(this.closed)return;
   this.contentEl.replaceChildren();
   node('p',this.contentEl,'wb-warning',errorText(error));
  }
 }

 private async refreshDigest(){
  try{
   const built=await this.plugin.distill.buildAnnotationDigest({
    notePath:this.notePath,
    annotations:this.annotations,
    order:this.order,
    kinds:this.kindFilter?[this.kindFilter]:[],
   });
   if(this.closed)return;
   this.digest=built.digest;
   this.noteLink=built.noteLink;
   this.draw();
  }catch(error){
   if(this.closed)return;
   this.statusText=errorText(error);
   this.statusTone='error';
   this.draw();
  }
 }

 private async loadHeadings(path:string){
  const seq=++this.headingSeq;
  this.headings=[];
  this.heading='';
  const trimmed=path.trim();
  if(!trimmed)return;
  try{
   const list=await this.plugin.distill.listHeadings(trimmed);
   if(this.closed||seq!==this.headingSeq)return;
   this.headings=list;
  }catch{
   if(!this.closed&&seq===this.headingSeq)this.headings=[];
  }
 }

 private syncHeadings(){
  const select=this.headingSelect;
  if(!select||!select.isConnected||this.closed)return;
  select.replaceChildren();
  const tailOpt=node('option',select,'','追加到笔记末尾');
  tailOpt.value='';
  for(const h of this.headings){
   const opt=node('option',select,'','章节：'+h);
   opt.value=h;
  }
  select.value=this.heading;
 }

 private markdownText():string {
  if(!this.digest||!this.digest.items.length)return '';
  return formatAnnotationDigestMarkdown(this.digest,{
   includeHeader:this.mode==='create',
   includeSourceLink:this.includeSource,
   noteLink:this.noteLink,
   headingLevel:this.mode==='append'?3:2,
   locale:this.plugin.resolvedLocale(),
  });
 }

 private draw(){
  const el=this.contentEl;
  el.replaceChildren();
  const digest=this.digest;
  if(!digest)return;

  const controls=node('div',el,'wb-synthesis-controls');
  const orderRow=node('div',controls,'wb-synthesis-order');
  for(const [id,label] of [['document',this.plugin.t('annSynthesizeOrderDoc')],['time',this.plugin.t('annSynthesizeOrderTime')]] as const){
   const active=this.order===id;
   const btn=button(orderRow,label,()=>{
    if(this.busy||this.order===id)return;
    this.order=id;
    void this.refreshDigest();
   },'wb-review-pill'+(active?' is-active':''));
   btn.dataset.wbFocus='synthesis-order-'+id;
   btn.setAttribute('aria-pressed',String(active));
  }

  const filterRow=node('div',controls,'wb-synthesis-filter');
  const allActive=!this.kindFilter;
  const allBtn=button(filterRow,this.plugin.t('annSynthesizeAllKinds')+' ('+digest.totalCount+')',()=>{
   if(this.busy||!this.kindFilter)return;
   this.kindFilter=undefined;
   void this.refreshDigest();
  },'wb-review-pill'+(allActive?' is-active':''));
  allBtn.dataset.wbFocus='synthesis-filter-all';
  allBtn.setAttribute('aria-pressed',String(allActive));
  for(const kind of ANNOTATION_KINDS){
   const count=digest.kindCounts[kind];
   if(!count&&this.kindFilter!==kind)continue;
   const active=this.kindFilter===kind;
   const chip=button(filterRow,annotationKindLabel(this.plugin,kind)+' ('+count+')',()=>{
    if(this.busy)return;
    this.kindFilter=active?undefined:kind;
    void this.refreshDigest();
   },'wb-review-pill wb-ann-kind-chip is-kind-'+kind+(active?' is-active':''));
   chip.dataset.wbFocus='synthesis-filter-'+kind;
   chip.setAttribute('aria-pressed',String(active));
  }

  const previewText=this.markdownText();
  const preview=node('pre',el,'wb-synthesis-preview');
  preview.textContent=previewText||this.plugin.t('annSynthesizeEmpty');

  const tabs=node('div',el,'wb-review-tabs');
  tabs.setAttribute('role','tablist');
  const addTab=(id:'create'|'append',label:string)=>{
   const active=this.mode===id;
   const tab=button(tabs,label,()=>{if(this.busy||this.mode===id)return;this.mode=id;this.statusText='';this.draw();},'wb-review-tab'+(active?' is-active':''));
   tab.setAttribute('role','tab');
   tab.setAttribute('aria-selected',String(active));
   tab.dataset.wbFocus='synthesis-tab-'+id;
  };
  addTab('create','新建笔记');
  addTab('append','追加到已有笔记');

  if(this.mode==='create'){
   this.headingSelect=undefined;
   const titleGroup=node('label',el,'wb-field','新笔记标题');
   const titleInput=node('input',titleGroup);
   titleInput.type='text';
   titleInput.placeholder='为精读汇总起个标题…';
   titleInput.value=this.title;
   titleInput.disabled=this.busy;
   titleInput.dataset.wbFocus='synthesis-title';
   titleInput.addEventListener('input',()=>{this.title=titleInput.value;this.syncSubmit();});

   const folderGroup=node('label',el,'wb-field','目标目录');
   const folderSelect=node('select',folderGroup);
   folderSelect.disabled=this.busy;
   for(const f of this.folders){
    const opt=node('option',folderSelect,'',f||'库根目录');
    opt.value=f;
   }
   folderSelect.value=this.folder;
   folderSelect.addEventListener('change',()=>{this.folder=folderSelect.value;});
  }else{
   if(this.suggestions.length){
    const recSec=node('div',el,'wb-distill-suggests');
    node('span',recSec,'wb-hint','推荐目标：');
    const chips=node('div',recSec,'wb-topics-chips');
    for(const item of this.suggestions.slice(0,6)){
     const active=this.targetPath===item.path;
     const chip=button(chips,'',async()=>{
      if(this.busy)return;
      this.targetPath=item.path;
      await this.loadHeadings(item.path);
      if(!this.closed)this.draw();
     },'wb-topic-chip'+(active?' is-active':''));
     icon(chip,'file-text');
     node('span',chip,'wb-topic-chip-name',item.name);
    }
   }
   const targetGroup=node('label',el,'wb-field','目标笔记');
   const row=node('div',targetGroup,'wb-field-row');
   const targetInput=node('input',row);
   targetInput.type='text';
   targetInput.placeholder='选择或输入笔记路径，例如 Notes/精读.md';
   targetInput.value=this.targetPath;
   targetInput.disabled=this.busy;
   targetInput.addEventListener('input',()=>{
    this.targetPath=targetInput.value.trim();
    this.syncSubmit();
   });
   targetInput.addEventListener('change',()=>{
    this.targetPath=targetInput.value.trim();
    this.syncSubmit();
    void this.loadHeadings(this.targetPath).then(()=>this.syncHeadings());
   });
   const pick=button(row,'',()=>{
    void new NotePickerModal(this.plugin,path=>{
     this.targetPath=path;
     void this.loadHeadings(path).then(()=>{if(!this.closed)this.draw();});
    }).load();
   },'wb-pick');
   icon(pick,'file-search');
   pick.setAttribute('aria-label','选择笔记');

   const headingGroup=node('label',el,'wb-field','写入位置（可选章节）');
   const headingSelect=node('select',headingGroup);
   headingSelect.disabled=this.busy;
   this.headingSelect=headingSelect;
   this.syncHeadings();
   headingSelect.addEventListener('change',()=>{this.heading=headingSelect.value;});
  }

  const opts=node('div',el,'wb-distill-options');
  const check=(label:string,checked:boolean,onChange:(v:boolean)=>void)=>{
   const wrap=node('label',opts,'wb-distill-check');
   const box=node('input',wrap);
   box.type='checkbox';
   box.checked=checked;
   box.disabled=this.busy;
   box.addEventListener('change',()=>onChange(box.checked));
   node('span',wrap,'',label);
  };
  check('附加原日记来源链接',this.includeSource,v=>{this.includeSource=v;this.draw();});
  check('在原记录标记已沉淀',this.markOriginal,v=>{this.markOriginal=v;});

  if(this.statusText){
   const status=node('p',el,'wb-form-status'+(this.statusTone==='error'?' is-error':' is-ok'),this.statusText);
   status.setAttribute('role','status');
  }

  const actions=node('div',el,'wb-modal-actions');
  const cancel=button(actions,'取消',()=>this.close(),'wb-quiet');
  cancel.disabled=this.busy;
  const submit=button(actions,this.mode==='create'?'创建精读笔记':'追加到笔记',()=>void this.submit(),'wb-primary');
  submit.dataset.wbFocus='synthesis-submit';
  this.syncSubmit();
 }

 private syncSubmit(){
  const submit=this.contentEl.querySelector<HTMLButtonElement>('[data-wb-focus="synthesis-submit"]');
  if(!submit)return;
  const hasItems=!!this.digest?.items.length;
  const ready=this.mode==='append'?!!this.targetPath.trim():!!this.title.trim();
  submit.disabled=this.busy||!hasItems||!ready;
 }

 private async submit(){
  if(this.busy||!this.digest?.items.length)return;
  const markdown=this.markdownText();
  const rows=this.digest.items.map(item=>item.annotation.row);
  this.busy=true;
  this.statusText='正在写入笔记…';
  this.statusTone='ok';
  this.draw();
  try{
   const result=this.mode==='append'
    ?await this.plugin.distill.appendToNote(rows,{targetPath:this.targetPath,heading:this.heading||undefined,includeSourceLink:this.includeSource,markOriginal:this.markOriginal,markdown})
    :await this.plugin.distill.createNote(rows,{folder:this.folder,title:this.title,includeSourceLink:this.includeSource,markOriginal:this.markOriginal,markdown});
   if(this.closed)return;
   this.busy=false;
   this.host.onDistilled?.(result);
   const rawNotice='已汇总沉淀到 '+result.path.replace(/\.md$/i,'');
   annotationNotice(this.plugin,result.path,this.contentEl.ownerDocument,this.plugin.recordPrivacy?maskPrivacyToast(rawNotice):rawNotice,result.undo);
   this.plugin.refresh();
   super.close();
  }catch(error){
   if(this.closed)return;
   this.busy=false;
   this.statusText=errorText(error);
   this.statusTone='error';
   this.draw();
  }
 }
}

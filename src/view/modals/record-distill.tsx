import { Notice } from 'obsidian';
import type { ComponentChildren } from 'preact';
import type HomePlugin from '../../main';
import { ANNOTATION_KINDS, formatAnnotationDigestMarkdown, type AnnotationDigestOrder, type AnnotationKind, type NoteAnnotation, type NoteAnnotationDigest } from '../../note-annotations';
import { parseAnnotationLink, recordExcerpt, type RecordEntry } from '../../record-service';
import type { DistillResult, DistillSuggestion } from '../../distill-service';
import { annotationNotice } from '../annotation-actions';
import { annotationKindLabel } from '../annotation-kind';
import { errorText, runAction } from '../dom';
import { Icon, WorkbenchModal } from '../modal';
import { bindRecordPrivacy, distillMessage } from '../record-privacy';
import { NotePickerModal } from './pickers';

export interface RecordDistillHost {
 onDistilled?(result:DistillResult):void;
 closed?():void;
}

type Mode='append'|'create';

abstract class NoteWriter extends WorkbenchModal {
 protected mode:Mode='create';
 protected includeSource:boolean;
 protected title='';
 protected ready=false;
 protected closed=false;
 private suggestions:DistillSuggestion[]=[];
 private folders:string[]=[];
 private targetPath='';
 private heading='';
 private headings:string[]=[];
 private headingSeq=0;
 private folder:string;
 private markOriginal:boolean;
 private loading=true;
 private unbindPrivacy?:()=>void;

 constructor(readonly plugin:HomePlugin,readonly rows:readonly RecordEntry[],readonly host:RecordDistillHost,private readonly synthesis:boolean){
  super(plugin.app);
  const settings=plugin.settings.distill;
  this.includeSource=settings.includeSourceLink;
  this.markOriginal=settings.markOriginal;
  this.folder=settings.defaultFolder;
 }
 protected abstract preview():ComponentChildren;
 protected abstract prepare():Promise<void>;
 protected abstract payload():{rows:readonly RecordEntry[];markdown?:string};
 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-distill-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.contentEl.classList.add('wb-distill');
  if(this.synthesis){this.modalEl.classList.add('wb-synthesis-modal');this.contentEl.classList.add('wb-synthesis');}
  this.unbindPrivacy=bindRecordPrivacy(this.plugin,[this.modalEl,this.contentEl]);
  const title=this.synthesis?this.plugin.t('annSynthesizeTitle'):this.rows.length>1?this.plugin.t('distillBatch')+' ('+this.rows.length+')':this.plugin.t('distill');
  this.present(title,()=>this.loading?this.error?<p class="wb-warning">{this.error}</p>:
   <div class="wb-loading"><Icon name="loader"/><p class="wb-hint">{this.synthesis?'正在汇总整篇批注…':'正在准备目标笔记与目录…'}</p></div>
   :this.form(),false);
  void this.load();
 }
 protected dispose(){
  this.closed=true;this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.host.closed?.();
 }
 private async load(){
  try{
   const [suggestions,folders]=await Promise.all([
    this.plugin.distill.suggestNotes(this.rows),this.plugin.distill.listFolders(),this.prepare()
   ]);
   if(this.closed)return;
   this.suggestions=suggestions;
   this.folders=this.folder&&!folders.includes(this.folder)?[this.folder,...folders]:folders;
   if(!this.synthesis&&suggestions.length){
    this.mode='append';await this.chooseTarget(suggestions[0].path);
   }
   this.loading=false;
  }catch(error){this.error=errorText(error);}
  this.update();
 }
 private resetTarget(path:string){
  this.headingSeq++;
  this.targetPath=path;this.heading='';this.headings=[];
 }
 private async chooseTarget(path:string){
  if(this.busy||this.closed)return;
  this.resetTarget(path);
  this.update();
  const seq=this.headingSeq;
  if(!path.trim())return;
  const headings=await this.plugin.distill.listHeadings(path.trim()).catch(()=>[]);
  if(this.closed||seq!==this.headingSeq)return;
  this.headings=headings;this.update();
 }
 private get canWrite(){
  return !this.busy&&this.ready&&!!(this.mode==='append'?this.targetPath:this.title).trim();
 }
 private save(){
  if(!this.canWrite)return;
  const {rows,markdown}=this.payload();
  const options={includeSourceLink:this.includeSource,markOriginal:this.markOriginal,...(markdown===undefined?{}:{markdown})};
  this.submit(()=>this.mode==='append'
   ?this.plugin.distill.appendToNote(rows,{...options,targetPath:this.targetPath.trim(),heading:this.heading||undefined})
   :this.plugin.distill.createNote(rows,{...options,folder:this.folder,title:this.title}),result=>{
    if(this.closed)return;
    try{
     this.host.onDistilled?.(result);
     const message=distillMessage(result.path,this.plugin.recordPrivacy,this.synthesis);
     if(this.synthesis)annotationNotice(this.plugin,result.path,this.contentEl.ownerDocument,message,result.undo);
     else new Notice(message);
     this.plugin.refresh();
    }finally{this.close();}
   });
 }
 private appendFields(){
  return <>
   {this.suggestions.length>0&&<div class="wb-distill-suggests">
    <span class="wb-hint">{this.synthesis?'推荐目标：':'推荐目标（记录中提及）：'}</span>
    <div class="wb-topics-chips">{this.suggestions.slice(0,6).map(item=>
     <button type="button" key={item.path} class={'wb-topic-chip'+(this.targetPath===item.path?' is-active':'')}
      onClick={()=>runAction(()=>this.chooseTarget(item.path))}>
      <Icon name="file-text"/><span class="wb-topic-chip-name">{item.name}</span>
      {!this.synthesis&&item.count>1&&<span class="wb-topic-chip-count">{item.count}</span>}
     </button>)}</div>
   </div>}
   <label class="wb-field">目标笔记<div class="wb-field-row">
    <input type="text" placeholder={this.synthesis?'选择或输入笔记路径，例如 Notes/精读.md':'选择或输入笔记路径，例如 Notes/思考.md'}
     value={this.targetPath} disabled={this.busy} onInput={e=>{this.resetTarget(e.currentTarget.value);this.update();}}
     onChange={e=>void this.chooseTarget(e.currentTarget.value)}/>
    <button type="button" class="wb-pick" aria-label="选择笔记" onClick={()=>{
     if(!this.busy)runAction(()=>new NotePickerModal(this.plugin,path=>void this.chooseTarget(path)).load());
    }}><Icon name="file-search"/></button>
   </div></label>
   <label class="wb-field">写入位置（可选章节）<select value={this.heading} disabled={this.busy} onChange={e=>{this.heading=e.currentTarget.value;}}>
    <option value="">追加到笔记末尾</option>
    {this.headings.map(h=><option value={h} key={h}>{'章节：'+h}</option>)}
   </select></label>
  </>;
 }
 private form(){
  const name=this.synthesis?'synthesis':'distill';
  const tab=(id:Mode,label:string)=><button type="button" class={'wb-review-tab'+(this.mode===id?' is-active':'')}
   role="tab" aria-selected={this.mode===id} data-wb-focus={name+'-tab-'+id} onClick={()=>{
    if(this.busy||this.mode===id)return;
    this.mode=id;this.error='';this.update();
   }}>{label}</button>;
  const append=tab('append','追加到已有笔记'),create=tab('create','新建笔记');
  const option=(label:string,checked:boolean,change:(next:boolean)=>void)=><label class="wb-distill-check">
   <input type="checkbox" checked={checked} disabled={this.busy} onChange={e=>{change(e.currentTarget.checked);this.update();}}/><span>{label}</span>
  </label>;
  return <>
   {this.preview()}
   <div class="wb-review-tabs" role="tablist">{this.synthesis?<>{create}{append}</>:<>{append}{create}</>}</div>
   {this.mode==='append'?this.appendFields():<>
    <label class="wb-field">新笔记标题<input type="text" placeholder={this.synthesis?'为精读汇总起个标题…':'为提炼的知识起个标题…'}
     data-wb-focus={name+'-title'} value={this.title} disabled={this.busy} onInput={e=>{this.title=e.currentTarget.value;this.update();}}/></label>
    <label class="wb-field">目标目录<select value={this.folder} disabled={this.busy} onChange={e=>{this.folder=e.currentTarget.value;}}>
     {this.folders.map(folder=><option value={folder} key={folder}>{folder||'库根目录'}</option>)}
    </select></label>
   </>}
   <div class="wb-distill-options">
    {option('附加原日记来源链接',this.includeSource,next=>{this.includeSource=next;})}
    {option('在原记录标记已沉淀',this.markOriginal,next=>{this.markOriginal=next;})}
   </div>
   {(this.busy||!!this.error)&&<p class={'wb-form-status '+(this.busy?'is-ok':'is-error')} role="status">{this.busy?'正在写入笔记…':this.error}</p>}
   <div class="wb-modal-actions">
    <button type="button" class="wb-quiet" disabled={this.busy} onClick={()=>this.close()}>取消</button>
    <button type="button" class="wb-primary" data-wb-focus={name+'-submit'} disabled={!this.canWrite} onClick={()=>this.save()}>
     {this.mode==='append'?'追加到笔记':this.synthesis?'创建精读笔记':'创建笔记'}
    </button>
   </div>
  </>;
 }
}

export class RecordDistillModal extends NoteWriter {
 private threadMarkdown?:string;
 private threadMarkdownNoSource?:string;
 constructor(plugin:HomePlugin,rows:readonly RecordEntry[],host:RecordDistillHost={},private readonly threadMode=false){
  super(plugin,rows,host,false);
  const first=rows[0];
  if(first)this.title=recordExcerpt(plugin.data.sanitize(first.text,first.path).text).replace(/[…]+$/,'');
 }
 protected async prepare(){
  if(this.threadMode){
   const [withSrc,noSrc]=await Promise.all([
    this.plugin.distill.formatThreadMarkdown(this.rows,true),
    this.plugin.distill.formatThreadMarkdown(this.rows,false),
   ]);
   this.threadMarkdown=withSrc;
   this.threadMarkdownNoSource=noSrc;
  }
  this.ready=true;
 }
 protected payload(){
  if(this.threadMode){
   return {rows:this.rows,markdown:this.includeSource?this.threadMarkdown:this.threadMarkdownNoSource};
  }
  return {rows:this.rows};
 }
 protected preview(){
  return <div class="wb-distill-summary">
   <span class="wb-distill-count">{this.threadMode?'思考演进线程 · 共 '+this.rows.length+' 条':'已选 '+this.rows.length+' 条记录'}</span>
   <div class="wb-distill-previews">
    {this.rows.slice(0,4).map((row,idx)=>{
     let raw=this.plugin.data.sanitize(row.text,row.path).text;
     if(this.threadMode&&idx>0&&parseAnnotationLink(raw)){
      const cut=raw.indexOf('\n');
      raw=cut>=0?raw.slice(cut+1).trim():'仅引用';
     }
     return <div class="wb-distill-preview" key={row.path+'#'+row.line}>
      <span class="wb-distill-time">{(this.threadMode&&idx>0?'↳ ':'')+row.date+' '+row.time.slice(0,5)}</span>
      <span class="wb-distill-excerpt">{recordExcerpt(raw)}</span>
     </div>;
    })}
    {this.rows.length>4&&<span class="wb-hint">{'其余 '+(this.rows.length-4)+' 条也将一并写入'}</span>}
   </div>
  </div>;
 }
}

export class NoteAnnotationSynthesisModal extends NoteWriter {
 private order:AnnotationDigestOrder='document';
 private filter?:AnnotationKind;
 private digest?:NoteAnnotationDigest;
 private noteLink='';
 private revision=0;
 constructor(plugin:HomePlugin,readonly notePath:string,readonly annotations:readonly NoteAnnotation[],host:RecordDistillHost={}){
  super(plugin,annotations.map(item=>item.row),host,true);
  this.title=(notePath.replace(/\.md$/i,'').split('/').pop()||notePath)+' · 精读批注';
 }
 protected async prepare(){
  const revision=++this.revision;
  const {digest,noteLink}=await this.plugin.distill.buildAnnotationDigest({
   notePath:this.notePath,annotations:this.annotations,order:this.order,kinds:this.filter?[this.filter]:[]
  });
  if(this.closed||revision!==this.revision)return;
  this.digest=digest;this.noteLink=noteLink;this.ready=digest.items.length>0;
 }
 private refresh(order:AnnotationDigestOrder,kind?:AnnotationKind){
  if(this.busy||this.order===order&&this.filter===kind)return;
  this.order=order;this.filter=kind;this.error='';this.ready=false;this.update();
  const request=this.prepare();
  const revision=this.revision;
  void request.then(()=>this.update(),error=>{
   if(this.closed||revision!==this.revision)return;
   this.error=errorText(error);this.update();
  });
 }
 private markdown(){
  if(!this.digest?.items.length)return '';
  return formatAnnotationDigestMarkdown(this.digest,{
   includeHeader:this.mode==='create',includeSourceLink:this.includeSource,noteLink:this.noteLink,
   headingLevel:this.mode==='append'?3:2,locale:this.plugin.resolvedLocale()
  });
 }
 protected payload(){return {rows:this.digest!.items.map(item=>item.annotation.row),markdown:this.markdown()};}
 protected preview(){
  const digest=this.digest;
  if(!digest)return null;
  const t=this.plugin.t.bind(this.plugin);
  const orders=[['document',t('annSynthesizeOrderDoc')],['time',t('annSynthesizeOrderTime')]] as const;
  return <>
   <div class="wb-synthesis-controls">
    <div class="wb-synthesis-order">{orders.map(([id,label])=><button type="button" key={id}
     class={'wb-review-pill'+(this.order===id?' is-active':'')} data-wb-focus={'synthesis-order-'+id}
     aria-pressed={this.order===id} onClick={()=>this.refresh(id,this.filter)}>{label}</button>)}</div>
    <div class="wb-synthesis-filter">
     <button type="button" class={'wb-review-pill'+(!this.filter?' is-active':'')} data-wb-focus="synthesis-filter-all"
      aria-pressed={!this.filter} onClick={()=>this.refresh(this.order)}>{t('annSynthesizeAllKinds')+' ('+digest.totalCount+')'}</button>
     {ANNOTATION_KINDS.map(kind=>{
      const active=this.filter===kind,count=digest.kindCounts[kind];
      if(!count&&!active)return null;
      return <button key={kind} type="button" class={'wb-review-pill wb-ann-kind-chip is-kind-'+kind+(active?' is-active':'')}
       data-wb-focus={'synthesis-filter-'+kind} aria-pressed={active} onClick={()=>this.refresh(this.order,active?undefined:kind)}>
       {annotationKindLabel(this.plugin,kind)+' ('+count+')'}
      </button>;
     })}
    </div>
   </div>
   <pre class="wb-synthesis-preview">{this.markdown()||t('annSynthesizeEmpty')}</pre>
  </>;
 }
}

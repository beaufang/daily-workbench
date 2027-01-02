import { createRef, render, type ComponentChildren } from 'preact';
import type HomePlugin from '../main';
import { recordLinkPresence, type RecordLinkFilter } from '../markdown-tokens';
import { ANNOTATION_KINDS } from '../note-annotations';
import type { RecordEntry } from '../record-service';
import type { RecordFacetCounts } from '../record-timeline';
import { recordTopics } from '../record-topics';
import { MAX_SAVED_RECORD_FILTERS, type RecordAnnotationKindFilter, type RecordDistillFilter, type RecordKindFilter, type SavedRecordFilter } from '../settings';
import { annotationKindLabel } from './annotation-kind';
import { errorText, isNodeTarget, node, ringStep, runAction } from './dom';
import { Icon } from './modal';
import { popoverBottomLimit, bindMobileBack } from './popover-host';
import { bindRecordPrivacy } from './record-compose-parts';

export interface TopicsHost {
 getTags():readonly string[];
 getNote():string|undefined;
 getStarred():boolean;
 getLink():RecordLinkFilter|undefined;
 getKind():RecordKindFilter|undefined;
 getAnnKind():RecordAnnotationKindFilter|undefined;
 getDistill():RecordDistillFilter|undefined;
 getFacets():RecordFacetCounts;
 tagSelected(tag:string):void;
 noteSelected(path:string):void;
 starredToggled():void;
 linkSelected(kind:RecordLinkFilter|undefined):void;
 kindSelected(kind:RecordKindFilter|undefined):void;
 annKindSelected(kind:RecordAnnotationKindFilter|undefined):void;
 distillSelected(distill:RecordDistillFilter|undefined):void;
 filterSelected(filter:SavedRecordFilter):void;
 save(name:string):Promise<void>;
 remove(name:string):Promise<void>;
}

const DEFAULT_TAGS=16;
const DEFAULT_NOTES=10;

export class RecordTopicsPopover {
 private popup?:HTMLElement;
 private readonly searchRef=createRef<HTMLInputElement>();
 private readonly bodyRef=createRef<HTMLDivElement>();
 private readonly saveInputRef=createRef<HTMLInputElement>();
 private cleanup?:()=>void;
 private query='';
 private composing=false;
 private allTags=false;
 private allNotes=false;
 private confirmDelete='';
 private savingInline=false;
 private saveDraft='';
 private saveError='';
 private savingBusy=false;
 private records:readonly RecordEntry[]=[];
 private anchor?:HTMLElement;
 private host?:TopicsHost;

 constructor(private readonly plugin:HomePlugin,private readonly root:HTMLElement){}

 get open(){return !!this.popup?.isConnected;}

 private currentAnchor(){
  return this.root.querySelector<HTMLElement>('[data-wb-focus="records-topics"]')??this.anchor;
 }

 close(focusAnchor=false){
  const anchor=this.currentAnchor();
  this.cleanup?.();this.cleanup=undefined;
  if(this.popup){render(null,this.popup);this.popup.remove();this.popup=undefined;}
  this.confirmDelete='';this.savingInline=false;this.saveDraft='';this.saveError='';this.savingBusy=false;this.composing=false;
  if(anchor){
   anchor.setAttribute('aria-expanded','false');
   if(focusAnchor&&anchor.isConnected)anchor.focus();
  }
  this.anchor=undefined;
  this.host=undefined;
 }

 dispose(){this.close(false);}

 async toggle(anchor:HTMLElement,records:readonly RecordEntry[],host:TopicsHost){
  if(this.open){this.close(true);return;}
  await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
  if(!anchor.isConnected)return;
  this.records=records;
  this.anchor=anchor;
  this.host=host;
  this.query='';
  this.composing=false;
  this.allTags=false;
  this.allNotes=false;
  this.confirmDelete='';
  this.savingInline=false;
  this.saveDraft='';
  this.saveError='';
  this.savingBusy=false;

  const popup=node('div',anchor.ownerDocument.body,'wb-topics-popup');
  popup.setAttribute('role','dialog');
  popup.setAttribute('aria-modal','true');
  popup.setAttribute('aria-label','形态筛选、主题标签与常用筛选器');
  popup.setAttribute('popover','manual');
  popup.tabIndex=-1;
  this.popup=popup;
  anchor.setAttribute('aria-expanded','true');

  this.paint();
  popup.showPopover();
  this.bind(anchor,popup);
  if(!anchor.closest('.is-phone'))this.searchRef.current?.focus({preventScroll:true});
 }

 private bind(anchor:HTMLElement,popup:HTMLElement){
  const doc=anchor.ownerDocument;
  const viewport=doc.defaultView!;
  const gap=8;
  const position=()=>{
   const current=this.currentAnchor();
   if(!current?.isConnected||!popup.isConnected)return;
   const rect=current.getBoundingClientRect();
   const bottomLimit=popoverBottomLimit(doc,viewport,gap);
   if(doc.body.classList.contains('is-phone')){
    const availBelow=bottomLimit-(rect.bottom+gap);
    const availAbove=rect.top-gap*2;
    const maxH=Math.max(160,Math.floor(Math.min(460,Math.max(availBelow,availAbove))))+'px';
    if(popup.style.maxHeight!==maxH)popup.style.maxHeight=maxH;
   }
   const box=popup.getBoundingClientRect();
   const left=Math.max(gap,Math.min(rect.right-box.width,viewport.innerWidth-box.width-gap))+'px';
   if(popup.style.left!==left)popup.style.left=left;
   const below=rect.bottom+gap;
   const above=rect.top-box.height-gap;
   const top=Math.max(gap,Math.min(below+box.height<=bottomLimit?below:above,bottomLimit-box.height))+'px';
   if(popup.style.top!==top)popup.style.top=top;
  };
  position();
  const keydown=(event:KeyboardEvent)=>{
   if(event.isComposing)return;
   if(event.key==='Escape'){
    event.preventDefault();event.stopPropagation();
    if(this.savingInline){this.savingInline=false;this.saveError='';this.paint('save-trigger');return;}
    if(this.confirmDelete){const name=this.confirmDelete;this.confirmDelete='';this.paint('del:'+name);return;}
    this.close(true);return;
   }
   if(event.key==='Tab'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&popup.contains(doc.activeElement)){
    const controls=Array.from(popup.querySelectorAll<HTMLElement>('button,input,select,[tabindex]')).filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&!el.hidden&&el.getClientRects().length>0);
    if(!controls.length)return;
    const idx=controls.indexOf(doc.activeElement as HTMLElement);
    event.preventDefault();
    controls[idx<0?(event.shiftKey?controls.length-1:0):ringStep(idx,!event.shiftKey,controls.length)].focus();
   }
  };
  const dismiss=(event:PointerEvent)=>{
   const target=event.target as Node|null;
   const current=this.currentAnchor();
   if(!target||current?.contains(target)||popup.contains(target))return;
   this.close(false);
  };
  const phone=!!anchor.closest('.is-phone');
  const resize=phone?position:()=>this.close(false);
  const scroll=(event:Event)=>{
   if(isNodeTarget(event.target)&&popup.contains(event.target))return;
   resize();
  };
  const observer=new ResizeObserver(position);
  observer.observe(popup);
  let frame=0;
  const track=()=>{
   position();
   if(popup.isConnected)frame=viewport.requestAnimationFrame(track);
  };
  if(phone)frame=viewport.requestAnimationFrame(track);
  doc.addEventListener('keydown',keydown,true);
  doc.addEventListener('pointerdown',dismiss,true);
  doc.addEventListener('scroll',scroll,true);
  viewport.addEventListener('resize',resize);
  const unbindPrivacy=bindRecordPrivacy(this.plugin,[popup],{keyTarget:popup});
  const unbindBack=bindMobileBack(this.plugin.app,doc,()=>this.close(false));
  this.cleanup=()=>{
   unbindBack();
   viewport.cancelAnimationFrame(frame);
   observer.disconnect();
   doc.removeEventListener('keydown',keydown,true);
   doc.removeEventListener('pointerdown',dismiss,true);
   doc.removeEventListener('scroll',scroll,true);
   viewport.removeEventListener('resize',resize);
   unbindPrivacy();
  };
 }

 private async commitSave(){
  const host=this.host;
  if(!host||this.savingBusy)return;
  const trimmed=(this.saveInputRef.current?.value??this.saveDraft).trim();
  if(!trimmed){this.saveError='请填写名称。';this.paint('save-input');return;}
  this.savingBusy=true;this.saveError='';this.paint();
  try{
   await host.save(trimmed);
   this.savingInline=false;this.saveDraft='';this.saveError='';this.savingBusy=false;
   if(this.open)this.paint('filter:'+trimmed);
  }catch(error){
   this.savingBusy=false;this.saveError=errorText(error);
   if(this.open)this.paint('save-input');
  }
 }

 private paint(focusKey?:string){
  const popup=this.popup,host=this.host;
  if(!popup||!host)return;
  const body=this.bodyRef.current;
  const prevScroll=body?.scrollTop??0;
  const active=popup.ownerDocument.activeElement;
  const activeBodyKey=focusKey===undefined&&body&&active?.instanceOf(HTMLElement)&&body.contains(active)?active.dataset.wbTopicKey:undefined;

  const topics=recordTopics(this.records,this.plugin.data);
  const needle=this.query.trim().toLocaleLowerCase();
  const activeTags=host.getTags();
  const activeNote=host.getNote();
  const activeStarred=host.getStarred();
  const activeLink=host.getLink();
  const activeKind=host.getKind();
  const activeAnnKind=host.getAnnKind();
  const activeDistill=host.getDistill();
  const facets=host.getFacets();
  const starredCount=this.records.filter(r=>r.starred).length;
  let webLinkCount=0;let wikiLinkCount=0;
  for(const r of this.records){
   const p=recordLinkPresence(r.text);
   if(p.web)webLinkCount++;
   if(p.wiki)wikiLinkCount++;
  }
  const saved=this.plugin.settings.savedRecordFilters;
  const filteredTags=needle?topics.tags.filter(([tag])=>tag.toLocaleLowerCase().includes(needle)):topics.tags;
  const filteredNotes=needle?topics.notes.filter(([path])=>path.replace(/\.md$/i,'').toLocaleLowerCase().includes(needle)):topics.notes;
  const filteredSaved=needle?saved.filter(filter=>filter.name.toLocaleLowerCase().includes(needle)):saved;

  const facetChip=(key:string,icon:string,label:string,count:number,pressed:boolean,run:()=>void)=>(
   <button type="button" key={key} class={'wb-topic-chip'+(pressed?' is-active':'')} data-wb-topic-key={key}
    aria-pressed={pressed} onClick={()=>runAction(()=>{run();this.paint(key);})}>
    <Icon name={icon}/><span class="wb-topic-chip-name">{label}</span><span class="wb-topic-chip-count">{String(count)}</span>
   </button>
  );

  const kindItems:{id:RecordKindFilter;icon:string;label:string;count:number;pressed:boolean;run:()=>void}[]=[
   ...(facets.annotation>0||activeKind==='annotation'?[{
    id:'annotation' as const,icon:'quote',label:this.plugin.t('recordKindAnnotation'),count:facets.annotation,
    pressed:activeKind==='annotation',run:()=>host.kindSelected(activeKind==='annotation'?undefined:'annotation')
   }]:[]),
   ...(facets.reply>0||activeKind==='reply'?[{
    id:'reply' as const,icon:'message-square',label:this.plugin.t('recordKindReply'),count:facets.reply,
    pressed:activeKind==='reply',run:()=>host.kindSelected(activeKind==='reply'?undefined:'reply')
   }]:[]),
   ...(facets.quote>0||activeKind==='quote'?[{
    id:'quote' as const,icon:'text-quote',label:this.plugin.t('recordKindQuote'),count:facets.quote,
    pressed:activeKind==='quote',run:()=>host.kindSelected(activeKind==='quote'?undefined:'quote')
   }]:[]),
   ...(facets.attachment>0||activeKind==='attachment'?[{
    id:'attachment' as const,icon:'paperclip',label:this.plugin.t('recordKindAttachment'),count:facets.attachment,
    pressed:activeKind==='attachment',run:()=>host.kindSelected(activeKind==='attachment'?undefined:'attachment')
   }]:[]),
   ...(facets.task>0||activeKind==='task'||activeKind==='task-open'?[{
    id:'task' as const,icon:'list-checks',label:this.plugin.t('recordKindTask'),count:facets.task,
    pressed:activeKind==='task'||activeKind==='task-open',run:()=>host.kindSelected(activeKind==='task'||activeKind==='task-open'?undefined:'task')
   }]:[]),
  ];
  const visibleKindItems=needle?kindItems.filter(item=>item.label.toLocaleLowerCase().includes(needle)):kindItems;
  const showDistill=(facets.distilled>0||!!activeDistill)&&(!needle||this.plugin.t('recordDistillUndistilled').toLocaleLowerCase().includes(needle)||this.plugin.t('recordDistillDistilled').toLocaleLowerCase().includes(needle));
  const showFacets=visibleKindItems.length>0||showDistill;

  const renderTags=():ComponentChildren=>{
   const shownTags=this.allTags||needle?filteredTags:filteredTags.slice(0,DEFAULT_TAGS);
   return <section class="wb-topics-sec" key="tags">
    <div class="wb-topics-sec-head">
     <span class="wb-topics-sec-title">高频标签</span>
     {activeTags.length>0&&<span class="wb-topics-sec-hint">{'已选 '+activeTags.length+' 个（可多选）'}</span>}
    </div>
    {!filteredTags.length?<p class="wb-topics-empty">{needle?'没有匹配的标签':'还没有标签'}</p>:<>
     <div class="wb-topics-chips">
      {shownTags.map(([tag,count])=>{
       const pressed=activeTags.includes(tag);
       const key='tag:'+tag;
       return <button type="button" key={tag} class={'wb-topic-chip'+(pressed?' is-active':'')} data-wb-topic-key={key}
        aria-pressed={pressed} aria-label={tag+'（'+count+' 条）'}
        onClick={()=>runAction(()=>{host.tagSelected(tag);this.paint(key);})}>
        <span class="wb-topic-chip-name">{tag}</span>
        <span class="wb-topic-chip-count">{String(count)}</span>
       </button>;
      })}
     </div>
     {!needle&&filteredTags.length>DEFAULT_TAGS&&<button type="button" class="wb-text-button wb-topics-more" data-wb-topic-key="more-tags"
      onClick={()=>{this.allTags=!this.allTags;this.paint('more-tags');}}>{this.allTags?'收起标签':'展开全部标签（'+filteredTags.length+'）'}</button>}
    </>}
   </section>;
  };

  const renderNotes=():ComponentChildren=>{
   const shownNotes=this.allNotes||needle?filteredNotes:filteredNotes.slice(0,DEFAULT_NOTES);
   return <section class="wb-topics-sec" key="notes">
    <div class="wb-topics-sec-head">
     <span class="wb-topics-sec-title">高频提及笔记</span>
    </div>
    {!filteredNotes.length?<p class="wb-topics-empty">{needle?'没有匹配的笔记':'还没有提及笔记'}</p>:<>
     <div class="wb-topics-chips">
      {shownNotes.map(([path,count])=>{
       const label=path.replace(/\.md$/i,'');
       const short=label.split('/').pop()||label;
       const pressed=activeNote===path;
       const key='note:'+path;
       return <button type="button" key={path} class={'wb-topic-chip'+(pressed?' is-active':'')} data-wb-topic-key={key}
        aria-pressed={pressed} aria-label={label}
        onClick={()=>runAction(()=>{host.noteSelected(path);this.paint(key);})}>
        <Icon name="file-text"/>
        <span class="wb-topic-chip-name">{short}</span>
        <span class="wb-topic-chip-count">{String(count)}</span>
       </button>;
      })}
     </div>
     {!needle&&filteredNotes.length>DEFAULT_NOTES&&<button type="button" class="wb-text-button wb-topics-more" data-wb-topic-key="more-notes"
      onClick={()=>{this.allNotes=!this.allNotes;this.paint('more-notes');}}>{this.allNotes?'收起笔记':'展开全部笔记（'+filteredNotes.length+'）'}</button>}
    </>}
   </section>;
  };

  const showQuick=!needle&&(starredCount>0||activeStarred||webLinkCount>0||wikiLinkCount>0||!!activeLink);
  const notesFirst=!topics.tags.length&&topics.notes.length>0;

  render(<>
   <div class="wb-topics-search-wrap">
    <Icon name="search"/>
    <input ref={this.searchRef} type="text" class="wb-topics-search" role="searchbox" placeholder="筛选形态、标签、笔记或筛选器…"
     aria-label="筛选主题" data-wb-topic-key="search"
     onCompositionStart={()=>{this.composing=true;}}
     onCompositionEnd={event=>{this.composing=false;this.query=event.currentTarget.value;this.paint();}}
     onInput={event=>{if(this.composing)return;this.query=event.currentTarget.value;this.paint();}}/>
    <button type="button" class="wb-topics-search-clear" aria-label="清空筛选词" hidden={!this.query}
     onClick={()=>{this.query='';if(this.searchRef.current)this.searchRef.current.value='';this.paint();this.searchRef.current?.focus({preventScroll:true});}}>
     <Icon name="x"/>
    </button>
   </div>
   <div class="wb-topics-body" ref={this.bodyRef}>
    {showQuick&&<section class="wb-topics-sec" key="quick">
     <div class="wb-topics-chips">
      {(starredCount>0||activeStarred)&&<button type="button" class={'wb-topic-chip'+(activeStarred?' is-active':'')} data-wb-topic-key="star:only"
       aria-pressed={activeStarred} onClick={()=>runAction(()=>{host.starredToggled();this.paint('star:only');})}>
       <Icon name="star"/><span class="wb-topic-chip-name">仅看星标</span><span class="wb-topic-chip-count">{String(starredCount)}</span>
      </button>}
      {(webLinkCount>0||activeLink==='web')&&<button type="button" class={'wb-topic-chip'+(activeLink==='web'?' is-active':'')} data-wb-topic-key="link:web"
       aria-pressed={activeLink==='web'} onClick={()=>runAction(()=>{host.linkSelected(activeLink==='web'?undefined:'web');this.paint('link:web');})}>
       <Icon name="link"/><span class="wb-topic-chip-name">{this.plugin.t('recordLinkWeb')}</span><span class="wb-topic-chip-count">{String(webLinkCount)}</span>
      </button>}
      {(wikiLinkCount>0||activeLink==='wiki')&&<button type="button" class={'wb-topic-chip'+(activeLink==='wiki'?' is-active':'')} data-wb-topic-key="link:wiki"
       aria-pressed={activeLink==='wiki'} onClick={()=>runAction(()=>{host.linkSelected(activeLink==='wiki'?undefined:'wiki');this.paint('link:wiki');})}>
       <Icon name="file-text"/><span class="wb-topic-chip-name">{this.plugin.t('recordLinkWiki')}</span><span class="wb-topic-chip-count">{String(wikiLinkCount)}</span>
      </button>}
     </div>
    </section>}
    {showFacets&&<section class="wb-topics-sec" key="facets">
     <div class="wb-topics-sec-head">
      <span class="wb-topics-sec-title">{this.plugin.t('recordFacetTitle')}</span>
     </div>
     <div class="wb-topics-chips">
      {visibleKindItems.map(item=>facetChip('kind:'+item.id,item.icon,item.label,item.count,item.pressed,item.run))}
      {showDistill&&<>
       {facetChip('distill:undistilled','circle-dashed',this.plugin.t('recordDistillUndistilled'),facets.undistilled,activeDistill==='undistilled',()=>host.distillSelected(activeDistill==='undistilled'?undefined:'undistilled'))}
       {facetChip('distill:distilled','sparkles',this.plugin.t('recordDistillDistilled'),facets.distilled,activeDistill==='distilled',()=>host.distillSelected(activeDistill==='distilled'?undefined:'distilled'))}
      </>}
     </div>
     {activeKind==='annotation'&&!needle&&<div class="wb-topics-subchips">
      <button type="button" class={'wb-topic-chip is-sub'+(!activeAnnKind?' is-active':'')} data-wb-topic-key="ann:all"
       aria-pressed={!activeAnnKind} onClick={()=>runAction(()=>{host.annKindSelected(undefined);this.paint('ann:all');})}>
       <span class="wb-topic-chip-name">{this.plugin.t('recordAnnKindAll')}</span>
       <span class="wb-topic-chip-count">{String(facets.annotation)}</span>
      </button>
      {ANNOTATION_KINDS.map(kind=>{
       const c=facets.annKinds[kind];
       if(!c&&activeAnnKind!==kind)return null;
       const key='ann:'+kind;
       return <button type="button" key={kind} class={'wb-topic-chip is-sub is-kind-'+kind+(activeAnnKind===kind?' is-active':'')} data-wb-topic-key={key}
        aria-pressed={activeAnnKind===kind} onClick={()=>runAction(()=>{host.annKindSelected(activeAnnKind===kind?undefined:kind);this.paint(key);})}>
        <span class="wb-topic-chip-name">{annotationKindLabel(this.plugin,kind)}</span>
        <span class="wb-topic-chip-count">{String(c)}</span>
       </button>;
      })}
      {(facets.annKinds.none>0||activeAnnKind==='none')&&<button type="button" class={'wb-topic-chip is-sub'+(activeAnnKind==='none'?' is-active':'')} data-wb-topic-key="ann:none"
       aria-pressed={activeAnnKind==='none'} onClick={()=>runAction(()=>{host.annKindSelected(activeAnnKind==='none'?undefined:'none');this.paint('ann:none');})}>
       <span class="wb-topic-chip-name">{this.plugin.t('recordAnnKindNone')}</span>
       <span class="wb-topic-chip-count">{String(facets.annKinds.none)}</span>
      </button>}
     </div>}
     {(activeKind==='task'||activeKind==='task-open')&&!needle&&(facets.taskOpen>0||activeKind==='task-open')&&<div class="wb-topics-subchips">
      <button type="button" class={'wb-topic-chip is-sub'+(activeKind==='task-open'?' is-active':'')} data-wb-topic-key="kind:task-open"
       aria-pressed={activeKind==='task-open'} onClick={()=>runAction(()=>{host.kindSelected(activeKind==='task-open'?'task':'task-open');this.paint('kind:task-open');})}>
       <span class="wb-topic-chip-name">{this.plugin.t('recordKindTaskOpen')}</span>
       <span class="wb-topic-chip-count">{String(facets.taskOpen)}</span>
      </button>
     </div>}
    </section>}
    {notesFirst?<>{renderNotes()}{renderTags()}</>:<>{renderTags()}{renderNotes()}</>}
    <section class="wb-topics-sec" key="filters">
     <div class="wb-topics-sec-head">
      <span class="wb-topics-sec-title">常用筛选器</span>
      <span class="wb-topics-sec-hint">{saved.length+' / '+MAX_SAVED_RECORD_FILTERS}</span>
     </div>
     {filteredSaved.length>0?<div class="wb-topics-filters">
      {filteredSaved.map(filter=>{
       const blocked=!!filter.note&&!this.plugin.data.allowed(filter.note);
       return <div class="wb-topic-filter-row" key={filter.name}>
        {this.confirmDelete===filter.name?<>
         <span class="wb-topic-confirm-text">{'删除「'+filter.name+'」？'}</span>
         <button type="button" class="wb-text-button wb-batch-danger" data-wb-topic-key={'confirm:'+filter.name}
          aria-label={'确认删除筛选器 '+filter.name} onClick={()=>runAction(async()=>{
           this.confirmDelete='';
           await host.remove(filter.name);
           if(this.open)this.paint();
          })}>确认删除</button>
         <button type="button" class="wb-text-button" data-wb-topic-key={'cancel:'+filter.name}
          onClick={()=>{this.confirmDelete='';this.paint('del:'+filter.name);}}>取消</button>
        </>:<>
         <button type="button" class="wb-topic-filter-apply" data-wb-topic-key={'filter:'+filter.name}
          disabled={blocked} aria-label={blocked?filter.name+'，引用的笔记位于排除目录':filter.name}
          onClick={()=>runAction(()=>{host.filterSelected(filter);this.close(true);})}>
          <Icon name="bookmark"/><span class="wb-topic-filter-name">{filter.name}</span>
         </button>
         <button type="button" class="wb-icon-button wb-topic-filter-del" data-wb-topic-key={'del:'+filter.name}
          aria-label={'删除筛选器 '+filter.name} onClick={()=>{this.confirmDelete=filter.name;this.paint('confirm:'+filter.name);}}>
          <Icon name="trash-2"/>
         </button>
        </>}
       </div>;
      })}
     </div>:needle?<p class="wb-topics-empty">没有匹配的筛选器</p>:null}
    </section>
   </div>
   <div class="wb-topics-foot">
    {this.savingInline?<>
     <div class="wb-topics-save-form">
      <input ref={this.saveInputRef} type="text" class="wb-topics-save-input" maxLength={36}
       placeholder="输入筛选器名称，回车保存…" aria-label="筛选器名称" value={this.saveDraft} disabled={this.savingBusy}
       onInput={event=>{this.saveDraft=event.currentTarget.value;this.saveError='';}}
       onKeyDown={event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();void this.commitSave();}}}/>
      <button type="button" class="wb-primary wb-topics-save-ok" disabled={this.savingBusy} onClick={()=>void this.commitSave()}>保存</button>
      <button type="button" class="wb-text-button" disabled={this.savingBusy} onClick={()=>{this.savingInline=false;this.saveError='';this.paint('save-trigger');}}>取消</button>
     </div>
     {this.saveError&&<p class="wb-form-status" role="status">{this.saveError}</p>}
    </>:(
     <button type="button" class="wb-topics-save" data-wb-topic-key="save-trigger" disabled={saved.length>=MAX_SAVED_RECORD_FILTERS}
      onClick={()=>{this.savingInline=true;this.saveDraft='';this.saveError='';this.paint('save-input');}}>
      <Icon name="bookmark-plus"/>
      <span>{saved.length>=MAX_SAVED_RECORD_FILTERS?'筛选器已达上限（8）':'保存当前筛选'}</span>
     </button>
    )}
   </div>
  </>,popup);

  if(this.bodyRef.current)this.bodyRef.current.scrollTop=prevScroll;
  if(focusKey==='save-input'){this.saveInputRef.current?.focus({preventScroll:true});return;}
  const restoreKey=focusKey??activeBodyKey;
  if(restoreKey){
   const target=Array.from(popup.querySelectorAll<HTMLElement>('[data-wb-topic-key]')).find(el=>el.dataset.wbTopicKey===restoreKey);
   (target??this.searchRef.current)?.focus({preventScroll:true});
  }
 }
}

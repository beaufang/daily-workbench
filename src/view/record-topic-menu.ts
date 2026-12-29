import type HomePlugin from '../main';
import { recordLinkPresence, type RecordLinkFilter } from '../markdown-tokens';
import type { RecordEntry } from '../record-service';
import { recordTopics } from '../record-topics';
import { MAX_SAVED_RECORD_FILTERS, type SavedRecordFilter } from '../settings';
import { button, errorText, icon, isNodeTarget, node, ringStep } from './dom';
import { bindRecordPrivacy } from './record-compose-parts';

export interface TopicsHost {
 getTags():readonly string[];
 getNote():string|undefined;
 getStarred():boolean;
 getLink():RecordLinkFilter|undefined;
 tagSelected(tag:string):void;
 noteSelected(path:string):void;
 starredToggled():void;
 linkSelected(kind:RecordLinkFilter|undefined):void;
 filterSelected(filter:SavedRecordFilter):void;
 save(name:string):Promise<void>;
 remove(name:string):Promise<void>;
}

const DEFAULT_TAGS=16;
const DEFAULT_NOTES=10;

export class RecordTopicsPopover {
 private popup?:HTMLElement;
 private searchInput?:HTMLInputElement;
 private searchClear?:HTMLButtonElement;
 private bodyEl?:HTMLElement;
 private footEl?:HTMLElement;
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
  this.popup?.remove();this.popup=undefined;
  this.searchInput=undefined;this.searchClear=undefined;this.bodyEl=undefined;this.footEl=undefined;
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
  popup.setAttribute('aria-label','主题标签与常用筛选器');
  popup.setAttribute('popover','manual');
  popup.tabIndex=-1;
  this.popup=popup;
  anchor.setAttribute('aria-expanded','true');

  const searchWrap=node('div',popup,'wb-topics-search-wrap');
  icon(searchWrap,'search');
  const search=this.searchInput=node('input',searchWrap,'wb-topics-search');
  search.type='text';
  search.setAttribute('role','searchbox');
  search.placeholder='筛选标签、笔记或筛选器…';
  search.setAttribute('aria-label','筛选主题');
  search.dataset.wbTopicKey='search';
  const clear=this.searchClear=button(searchWrap,'',()=>{
   this.query='';search.value='';clear.hidden=true;this.paintBody();search.focus({preventScroll:true});
  },'wb-topics-search-clear');
  icon(clear,'x');clear.setAttribute('aria-label','清空筛选词');clear.hidden=true;
  search.addEventListener('compositionstart',()=>{this.composing=true;});
  search.addEventListener('compositionend',()=>{this.composing=false;this.query=search.value;clear.hidden=!this.query;this.paintBody();});
  search.addEventListener('input',()=>{
   if(this.composing)return;
   this.query=search.value;clear.hidden=!this.query;this.paintBody();
  });

  this.bodyEl=node('div',popup,'wb-topics-body');
  this.footEl=node('div',popup,'wb-topics-foot');

  this.paintBody();
  this.paintFoot();
  popup.showPopover();
  this.bind(anchor,popup);
  if(!anchor.closest('.is-phone'))search.focus({preventScroll:true});
 }

 private bind(anchor:HTMLElement,popup:HTMLElement){
  const doc=anchor.ownerDocument;
  const viewport=doc.defaultView!;
  const gap=8;
  const position=()=>{
   const current=this.currentAnchor();
   if(!current?.isConnected||!popup.isConnected)return;
   const rect=current.getBoundingClientRect();
   const box=popup.getBoundingClientRect();
   const left=Math.max(gap,Math.min(rect.right-box.width,viewport.innerWidth-box.width-gap))+'px';
   if(popup.style.left!==left)popup.style.left=left;
   const below=rect.bottom+gap;
   const above=rect.top-box.height-gap;
   const top=Math.max(gap,Math.min(below+box.height<=viewport.innerHeight-gap?below:above,viewport.innerHeight-box.height-gap))+'px';
   if(popup.style.top!==top)popup.style.top=top;
  };
  position();
  const keydown=(event:KeyboardEvent)=>{
   if(event.isComposing)return;
   if(event.key==='Escape'){
    event.preventDefault();event.stopPropagation();
    if(this.savingInline){this.savingInline=false;this.saveError='';this.paintFoot('save-trigger');return;}
    if(this.confirmDelete){const name=this.confirmDelete;this.confirmDelete='';this.paintBody('del:'+name);return;}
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
  this.cleanup=()=>{
   viewport.cancelAnimationFrame(frame);
   observer.disconnect();
   doc.removeEventListener('keydown',keydown,true);
   doc.removeEventListener('pointerdown',dismiss,true);
   doc.removeEventListener('scroll',scroll,true);
   viewport.removeEventListener('resize',resize);
   unbindPrivacy();
  };
 }

 private paintBody(restoreKey?:string){
  const body=this.bodyEl;
  const host=this.host;
  if(!body||!host)return;
  const active=body.ownerDocument.activeElement;
  const activeKey=restoreKey??(active?.instanceOf(HTMLElement)&&body.contains(active)?active.dataset.wbTopicKey:undefined);
  const prevScroll=body.scrollTop;
  const topics=recordTopics(this.records,this.plugin.data);
  const needle=this.query.trim().toLocaleLowerCase();
  const activeTags=host.getTags();
  const activeNote=host.getNote();
  const activeStarred=host.getStarred();
  const activeLink=host.getLink();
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

  body.replaceChildren();

  if(!needle&&(starredCount>0||activeStarred||webLinkCount>0||wikiLinkCount>0||!!activeLink)){
   const quickSec=node('section',body,'wb-topics-sec');
   const chips=node('div',quickSec,'wb-topics-chips');
   if(starredCount>0||activeStarred){
    const starChip=button(chips,'',()=>{host.starredToggled();this.paintBody('star:only');},'wb-topic-chip'+(activeStarred?' is-active':''));
    starChip.dataset.wbTopicKey='star:only';
    starChip.setAttribute('aria-pressed',String(activeStarred));
    icon(starChip,'star');
    node('span',starChip,'wb-topic-chip-name','仅看星标');
    node('span',starChip,'wb-topic-chip-count',String(starredCount));
   }
   if(webLinkCount>0||activeLink==='web'){
    const active=activeLink==='web';
    const webChip=button(chips,'',()=>{host.linkSelected(active?undefined:'web');this.paintBody('link:web');},'wb-topic-chip'+(active?' is-active':''));
    webChip.dataset.wbTopicKey='link:web';
    webChip.setAttribute('aria-pressed',String(active));
    icon(webChip,'link');
    node('span',webChip,'wb-topic-chip-name',this.plugin.t('recordLinkWeb'));
    node('span',webChip,'wb-topic-chip-count',String(webLinkCount));
   }
   if(wikiLinkCount>0||activeLink==='wiki'){
    const active=activeLink==='wiki';
    const wikiChip=button(chips,'',()=>{host.linkSelected(active?undefined:'wiki');this.paintBody('link:wiki');},'wb-topic-chip'+(active?' is-active':''));
    wikiChip.dataset.wbTopicKey='link:wiki';
    wikiChip.setAttribute('aria-pressed',String(active));
    icon(wikiChip,'file-text');
    node('span',wikiChip,'wb-topic-chip-name',this.plugin.t('recordLinkWiki'));
    node('span',wikiChip,'wb-topic-chip-count',String(wikiLinkCount));
   }
  }

  const paintTags=()=>{
   const tagSec=node('section',body,'wb-topics-sec');
   const tagHead=node('div',tagSec,'wb-topics-sec-head');
   node('span',tagHead,'wb-topics-sec-title','高频标签');
   if(activeTags.length)node('span',tagHead,'wb-topics-sec-hint','已选 '+activeTags.length+' 个（可多选）');
   if(!filteredTags.length){
    node('p',tagSec,'wb-topics-empty',needle?'没有匹配的标签':'还没有标签');
   }else{
    const shownTags=this.allTags||needle?filteredTags:filteredTags.slice(0,DEFAULT_TAGS);
    const grid=node('div',tagSec,'wb-topics-chips');
    for(const [tag,count] of shownTags){
     const pressed=activeTags.includes(tag);
     const key='tag:'+tag;
     const chip=button(grid,'',()=>{host.tagSelected(tag);this.paintBody(key);},'wb-topic-chip'+(pressed?' is-active':''));
     chip.dataset.wbTopicKey=key;
     chip.setAttribute('aria-pressed',String(pressed));
     chip.setAttribute('aria-label',tag+'（'+count+' 条）');
     node('span',chip,'wb-topic-chip-name',tag);
     node('span',chip,'wb-topic-chip-count',String(count));
    }
    if(!needle&&filteredTags.length>DEFAULT_TAGS){
     const more=button(tagSec,this.allTags?'收起标签':'展开全部标签（'+filteredTags.length+'）',()=>{this.allTags=!this.allTags;this.paintBody('more-tags');},'wb-text-button wb-topics-more');
     more.dataset.wbTopicKey='more-tags';
    }
   }
  };

  const paintNotes=()=>{
   const noteSec=node('section',body,'wb-topics-sec');
   const noteHead=node('div',noteSec,'wb-topics-sec-head');
   node('span',noteHead,'wb-topics-sec-title','高频提及笔记');
   if(!filteredNotes.length){
    node('p',noteSec,'wb-topics-empty',needle?'没有匹配的笔记':'还没有提及笔记');
   }else{
    const shownNotes=this.allNotes||needle?filteredNotes:filteredNotes.slice(0,DEFAULT_NOTES);
    const grid=node('div',noteSec,'wb-topics-chips');
    for(const [path,count] of shownNotes){
     const label=path.replace(/\.md$/i,'');
     const short=label.split('/').pop()||label;
     const pressed=activeNote===path;
     const key='note:'+path;
     const chip=button(grid,'',()=>{host.noteSelected(path);this.paintBody(key);},'wb-topic-chip'+(pressed?' is-active':''));
     chip.dataset.wbTopicKey=key;
     chip.setAttribute('aria-pressed',String(pressed));
     chip.setAttribute('aria-label',label);
     icon(chip,'file-text');
     node('span',chip,'wb-topic-chip-name',short);
     node('span',chip,'wb-topic-chip-count',String(count));
    }
    if(!needle&&filteredNotes.length>DEFAULT_NOTES){
     const more=button(noteSec,this.allNotes?'收起笔记':'展开全部笔记（'+filteredNotes.length+'）',()=>{this.allNotes=!this.allNotes;this.paintBody('more-notes');},'wb-text-button wb-topics-more');
     more.dataset.wbTopicKey='more-notes';
    }
   }
  };

  if(!topics.tags.length&&topics.notes.length){paintNotes();paintTags();}
  else{paintTags();paintNotes();}

  const filterSec=node('section',body,'wb-topics-sec');
  const filterHead=node('div',filterSec,'wb-topics-sec-head');
  node('span',filterHead,'wb-topics-sec-title','常用筛选器');
  node('span',filterHead,'wb-topics-sec-hint',saved.length+' / '+MAX_SAVED_RECORD_FILTERS);
  if(filteredSaved.length){
   const list=node('div',filterSec,'wb-topics-filters');
   for(const filter of filteredSaved){
    const blocked=!!filter.note&&!this.plugin.data.allowed(filter.note);
    const row=node('div',list,'wb-topic-filter-row');
    if(this.confirmDelete===filter.name){
     node('span',row,'wb-topic-confirm-text','删除「'+filter.name+'」？');
     const ok=button(row,'确认删除',async()=>{
      this.confirmDelete='';
      await host.remove(filter.name);
      if(this.open){this.paintBody();this.paintFoot();}
     },'wb-text-button wb-batch-danger');
     ok.dataset.wbTopicKey='confirm:'+filter.name;
     ok.setAttribute('aria-label','确认删除筛选器 '+filter.name);
     const cancel=button(row,'取消',()=>{this.confirmDelete='';this.paintBody('del:'+filter.name);},'wb-text-button');
     cancel.dataset.wbTopicKey='cancel:'+filter.name;
    }else{
     const apply=button(row,'',()=>{host.filterSelected(filter);this.close(true);},'wb-topic-filter-apply');
     apply.dataset.wbTopicKey='filter:'+filter.name;
     apply.disabled=blocked;
     apply.setAttribute('aria-label',blocked?filter.name+'，引用的笔记位于排除目录':filter.name);
     icon(apply,'bookmark');
     node('span',apply,'wb-topic-filter-name',filter.name);
     const del=button(row,'',()=>{this.confirmDelete=filter.name;this.paintBody('confirm:'+filter.name);},'wb-icon-button wb-topic-filter-del');
     del.dataset.wbTopicKey='del:'+filter.name;
     icon(del,'trash-2');
     del.setAttribute('aria-label','删除筛选器 '+filter.name);
    }
   }
  }else if(needle){
   node('p',filterSec,'wb-topics-empty','没有匹配的筛选器');
  }

  body.scrollTop=prevScroll;
  if(activeKey){
   const target=Array.from(body.querySelectorAll<HTMLElement>('[data-wb-topic-key]')).find(el=>el.dataset.wbTopicKey===activeKey);
   (target??this.searchInput)?.focus({preventScroll:true});
  }
 }

 private paintFoot(focusKey?:string){
  const foot=this.footEl;
  const host=this.host;
  if(!foot||!host)return;
  foot.replaceChildren();
  const saved=this.plugin.settings.savedRecordFilters;
  if(this.savingInline){
   const form=node('div',foot,'wb-topics-save-form');
   const input=node('input',form,'wb-topics-save-input');
   input.type='text';input.maxLength=36;input.placeholder='输入筛选器名称，回车保存…';
   input.setAttribute('aria-label','筛选器名称');
   input.value=this.saveDraft;input.disabled=this.savingBusy;
   const commit=async()=>{
    const trimmed=input.value.trim();
    if(!trimmed){this.saveError='请填写名称。';this.paintFoot('save-input');return;}
    this.savingBusy=true;this.saveError='';this.paintFoot();
    try{
     await host.save(trimmed);
     this.savingInline=false;this.saveDraft='';this.saveError='';this.savingBusy=false;
     if(this.open){this.paintBody('filter:'+trimmed);this.paintFoot();}
    }catch(error){
     this.savingBusy=false;this.saveError=errorText(error);
     if(this.open)this.paintFoot('save-input');
    }
   };
   input.addEventListener('input',()=>{this.saveDraft=input.value;this.saveError='';});
   input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();void commit();}});
   const ok=button(form,'保存',()=>void commit(),'wb-primary wb-topics-save-ok');ok.disabled=this.savingBusy;
   const cancel=button(form,'取消',()=>{this.savingInline=false;this.saveError='';this.paintFoot('save-trigger');},'wb-text-button');cancel.disabled=this.savingBusy;
   if(this.saveError){const err=node('p',foot,'wb-form-status',this.saveError);err.setAttribute('role','status');}
   if(focusKey==='save-input')input.focus({preventScroll:true});
   return;
  }
  const saveBtn=button(foot,'',()=>{this.savingInline=true;this.saveDraft='';this.saveError='';this.paintFoot('save-input');},'wb-topics-save');
  saveBtn.dataset.wbTopicKey='save-trigger';
  icon(saveBtn,'bookmark-plus');
  node('span',saveBtn,'',saved.length>=MAX_SAVED_RECORD_FILTERS?'筛选器已达上限（8）':'保存当前筛选');
  saveBtn.disabled=saved.length>=MAX_SAVED_RECORD_FILTERS;
  if(focusKey==='save-trigger')saveBtn.focus({preventScroll:true});
 }
}

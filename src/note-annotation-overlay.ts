import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { Component, Menu, MarkdownRenderer, MarkdownView, Notice, Platform, TFile, editorInfoField, setIcon, setTooltip, type MarkdownPostProcessorContext } from 'obsidian';
import type HomePlugin from './main';
import {
 locateAnnotationInNote,
 locateAnnotationInPrepared,
 normalizeQueryText,
 parseNoteAnnotation,
 prepareNoteSource,
 rawRangeToProjected,
 type AnnotationKind,
 type PreparedNoteSource,
 type LocatedAnnotation,
 type NoteAnnotation,
} from './note-annotations';
import { demoteEmbeds } from './record-render';
import type { RecordEntry } from './record-service';
import { hardenRendered } from './render-safe';
import { button, errorText, icon, isNodeTarget, node } from './view/dom';
import { offerAnnotationUpdate } from './view/modals/annotation-range';
import { AnnotationEditModal, deleteAnnotation } from './view/annotation-actions';
import { renderAnnotationKindBadge } from './view/annotation-kind';

const PULSE_MS=1600;
const HOVER_SHOW_MS=300;
const HOVER_HIDE_MS=280;
const EDIT_DEBOUNCE_MS=220;

export const noteRecordId=(row:Pick<RecordEntry,'path'|'line'>)=>row.path+'#'+row.line;

const setAnnotationsEffect=StateEffect.define<LocatedAnnotation[]>();
const flashAnnotationEffect=StateEffect.define<{from:number;to:number}|null>();

class AnnotationBadgeWidget extends WidgetType {
 constructor(readonly ids:readonly string[],readonly count:number,readonly kind?:AnnotationKind){super();}
 eq(other:AnnotationBadgeWidget):boolean {
  return this.count===other.count&&this.kind===other.kind&&this.ids.length===other.ids.length&&this.ids.every((id,i)=>id===other.ids[i]);
 }
 toDOM(view:EditorView):HTMLElement {
  const doc=view.dom.ownerDocument;
  const btn=doc.defaultView!.createEl('button');
  btn.type='button';
  btn.className='wb-note-ann-badge'+(this.kind?' is-kind-'+this.kind:'');
  if(this.kind)btn.dataset.wbAnnKind=this.kind;
  btn.dataset.wbAnnIds=this.ids.join('\n');
  btn.tabIndex=-1;
  btn.setAttribute('aria-label',this.count>1?'查看 '+this.count+' 条工作台批注':'查看工作台批注');
  const glyph=btn.createSpan('wb-note-ann-badge-icon');
  glyph.setAttribute('aria-hidden','true');
  setIcon(glyph,'message-square');
  if(this.count>1)btn.createSpan({cls:'wb-note-ann-badge-count',text:String(this.count)});
  return btn;
 }
 ignoreEvent(event:Event):boolean {
  return event.type==='mousedown'||event.type==='pointerdown'||event.type==='click';
 }
}

function buildAnnotationDecorations(items:readonly LocatedAnnotation[],flash:{from:number;to:number}|null,docLength:number):DecorationSet {
 const ranges:ReturnType<Decoration['range']>[]=[];
 const endClusters=new Map<number,{ids:string[];kind?:AnnotationKind}>();
 for(const item of items){
  if(item.from===undefined||item.to===undefined)continue;
  const from=Math.max(0,Math.min(item.from,docLength));
  const to=Math.max(from,Math.min(item.to,docLength));
  if(from>=to)continue;
  const id=noteRecordId(item.annotation.row);
  const kind=item.annotation.kind;
  const cls='wb-note-ann-mark'+(item.confidence==='fuzzy'?' is-fuzzy':'')+(kind?' is-kind-'+kind:'');
  const attributes:Record<string,string>={'data-wb-ann-id':id,...(kind?{'data-wb-ann-kind':kind}:{})};
  ranges.push(Decoration.mark({class:cls,attributes}).range(from,to));
  let bucket:{ids:string[];kind?:AnnotationKind}|undefined;
  for(const [pos,existing] of endClusters){
   if(Math.abs(pos-to)<=2){bucket=existing;if(to>pos){endClusters.delete(pos);endClusters.set(to,bucket);}break;}
  }
  if(!bucket){bucket={ids:[],...(kind?{kind}:{})};endClusters.set(to,bucket);}
  else if(!bucket.kind&&kind)bucket.kind=kind;
  if(!bucket.ids.includes(id))bucket.ids.push(id);
 }
 for(const [pos,cluster] of endClusters){
  ranges.push(Decoration.widget({widget:new AnnotationBadgeWidget(cluster.ids,cluster.ids.length,cluster.kind),side:1}).range(pos));
 }
 if(flash&&flash.from<flash.to){
  const from=Math.max(0,Math.min(flash.from,docLength));
  const to=Math.max(from,Math.min(flash.to,docLength));
  if(from<to)ranges.push(Decoration.mark({class:'wb-note-ann-pulse'}).range(from,to));
 }
 return Decoration.set(ranges,true);
}

interface AnnotationStateValue {
 items:LocatedAnnotation[];
 flash:{from:number;to:number}|null;
 deco:DecorationSet;
}

const annotationStateField=StateField.define<AnnotationStateValue>({
 create(){return {items:[],flash:null,deco:Decoration.none};},
 update(value,tr){
  let items=value.items;
  let flash=value.flash;
  let changed=false;
  if(tr.docChanged){
   items=items.map(item=>item.from===undefined||item.to===undefined?item:{
    ...item,
    from:tr.changes.mapPos(item.from,1),
    to:tr.changes.mapPos(item.to,-1),
   });
   if(flash){
    const nextFrom=tr.changes.mapPos(flash.from,1);
    const nextTo=tr.changes.mapPos(flash.to,-1);
    flash=nextFrom<nextTo?{from:nextFrom,to:nextTo}:null;
   }
   changed=true;
  }
  for(const effect of tr.effects){
   if(effect.is(setAnnotationsEffect)){items=effect.value;changed=true;}
   else if(effect.is(flashAnnotationEffect)){flash=effect.value;changed=true;}
  }
  if(!changed)return value;
  return {items,flash,deco:buildAnnotationDecorations(items,flash,tr.state.doc.length)};
 },
 provide:field=>EditorView.decorations.from(field,value=>value.deco),
});

 class NoteAnnotationPopover {
 private card?:HTMLElement;
 private showTimer?:number;
 private hideTimer?:number;
 private renderComponent?:Component;
 private renderSeq=0;
 private activeKey?:string;
 private disposed=false;
 private activeTeardown?:()=>void;
 private readonly unbindPrivacy:()=>void;
 constructor(private readonly plugin:HomePlugin,private readonly manager:NoteAnnotationManager){
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.card?.classList.toggle('is-record-privacy',enabled));
 }
 private bindActive(doc:Document){
  this.activeTeardown?.();
  const win=doc.defaultView??window;
  const onDown=(event:Event)=>{
   if(!this.visible())return;
   const target=event.target;
   if(isNodeTarget(target)&&(this.card?.contains(target)||(target.instanceOf(HTMLElement)&&target.closest('.wb-note-ann-mark,.wb-note-ann-badge'))))return;
   this.close();
  };
  const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.isComposing)this.close();};
  const onScroll=(event:Event)=>{
   const target=event.target;
   if(isNodeTarget(target)&&this.card?.contains(target))return;
   this.close();
  };
  doc.addEventListener('pointerdown',onDown,true);
  doc.addEventListener('keydown',onKey,true);
  doc.addEventListener('scroll',onScroll,true);
  win.addEventListener('resize',onScroll);
  this.activeTeardown=()=>{
   doc.removeEventListener('pointerdown',onDown,true);
   doc.removeEventListener('keydown',onKey,true);
   doc.removeEventListener('scroll',onScroll,true);
   win.removeEventListener('resize',onScroll);
  };
 }
 visible(){return !!this.card&&this.card.classList.contains('is-open');}
 toggle(anchor:HTMLElement,notePath:string,ids:string[]){
  const key=notePath+'|'+ids.join('\n');
  if(this.visible()&&this.activeKey===key){
   if(Platform.isMobile)this.close();
   else this.cancelHide();
   return;
  }
  this.cancelHide();
  this.cancelShow();
  void this.show(anchor,notePath,ids);
 }
 scheduleShow(anchor:HTMLElement,notePath:string,ids:string[],pointer?:MouseEvent){
  this.cancelHide();
  this.cancelShow();
  if(!ids.length)return;
  this.showTimer=window.setTimeout(()=>{
   if(!anchor.isConnected)return;
   void this.show(anchor,notePath,ids,pointer);
  },HOVER_SHOW_MS);
 }
 scheduleHide(){
  this.cancelShow();
  this.cancelHide();
  this.hideTimer=window.setTimeout(()=>this.close(),HOVER_HIDE_MS);
 }
 cancelShow(){if(this.showTimer!==undefined){window.clearTimeout(this.showTimer);this.showTimer=undefined;}}
 cancelHide(){if(this.hideTimer!==undefined){window.clearTimeout(this.hideTimer);this.hideTimer=undefined;}}
 private resetRender(){
  this.renderComponent?.unload();
  this.renderComponent=undefined;
 }
 close(){
  this.cancelShow();
  this.cancelHide();
  this.activeTeardown?.();
  this.activeTeardown=undefined;
  this.renderSeq++;
  this.activeKey=undefined;
  this.resetRender();
  if(this.card)this.card.classList.remove('is-open');
 }
 private async show(anchor:HTMLElement,notePath:string,ids:string[],pointer?:MouseEvent){
  const seq=++this.renderSeq;
  this.activeKey=notePath+'|'+ids.join('\n');
  if(this.disposed||!this.plugin.data.allowed(notePath))return;
  const list=this.manager.forNote(notePath);
  const matched=ids.map(id=>list.find(item=>noteRecordId(item.row)===id)).filter((x):x is NoteAnnotation=>!!x);
  if(!matched.length)return;
  const doc=anchor.ownerDocument;
  const win=doc.defaultView??window;
  if(this.card&&this.card.ownerDocument!==doc){this.card.remove();this.card=undefined;}
  if(!this.card)this.build(doc);
  const card=this.card!;
  card.classList.toggle('is-record-privacy',this.plugin.recordPrivacy);
  this.resetRender();
  const component=new Component();
  component.load();
  this.renderComponent=component;
  card.replaceChildren();
  if(matched.length>1){
   const head=node('div',card,'wb-ann-popover-head');
   icon(head,'message-square');
   node('span',head,'','工作台批注 · '+matched.length+' 条');
  }
  const itemsHost=node('div',card,'wb-ann-popover-list');
  const addAction=(parent:HTMLElement,iconName:string,label:string,run:()=>void,primary=false)=>{
   const btn=button(parent,'',run,'wb-ann-popover-act'+(primary?' is-primary':''));
   icon(btn,iconName);
   node('span',btn,'',label);
   return btn;
  };
  for(const ann of matched){
   const item=node('div',itemsHost,'wb-ann-popover-item');
   const meta=node('div',item,'wb-ann-popover-meta');
   if(matched.length===1)icon(meta,'message-square');
   node('span',meta,'wb-ann-popover-time',ann.row.date+' '+(matched.length>1?ann.row.time:ann.row.time.slice(0,5)));
   if(ann.heading){
    const sec=node('span',meta,'wb-ann-popover-heading',ann.heading);
    setTooltip(sec,ann.heading);
   }
   if(ann.kind)renderAnnotationKindBadge(meta,this.plugin,ann.kind);
   if(!ann.comment||matched.length>1){
    node('blockquote',item,'wb-ann-popover-quote',normalizeQueryText(ann.quote)||ann.quote);
   }
   if(ann.comment){
    const commentEl=node('div',item,'wb-ann-popover-comment');
    try{
     await MarkdownRenderer.render(this.plugin.app,demoteEmbeds(ann.comment),commentEl,ann.row.path,component);
     if(this.disposed||this.renderSeq!==seq)return;
     if(!this.plugin.data.hasLinkCandidates()){
      await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
      if(this.disposed||this.renderSeq!==seq)return;
     }
     hardenRendered(commentEl,(raw,sourcePath)=>this.plugin.data.resolveInteractiveLink(raw,sourcePath),ann.row.path,{
      tags:true,
      open:target=>{
       this.close();
       void this.plugin.openTarget(target).catch(error=>new Notice(errorText(error)));
      },
      create:target=>{
       this.close();
       void this.plugin.openOrCreateLink(target,ann.row.path).catch(error=>new Notice(errorText(error)));
      },
      decorateUnresolved:(anchor,target)=>{
       setTooltip(anchor,this.plugin.t('unresolvedLinkCreate').replace('{name}',target.path.replace(/\.md$/i,'')));
      },
      tabbableLinks:false,
     });
    }catch{
     if(this.disposed||this.renderSeq!==seq)return;
     commentEl.textContent=ann.comment;
    }
   }
   const actions=node('div',item,'wb-ann-popover-actions');
   const home=button(actions,'在工作台查看',()=>{
    this.close();
    return this.plugin.revealAnnotationInHome(ann.row);
   },'wb-ann-home');
   icon(home,'arrow-up-right');
   addAction(actions,'panel-right','侧栏查看',()=>{
    this.close();
    void this.plugin.revealAnnotationInSidebar(ann.notePath,noteRecordId(ann.row));
   },true);
   addAction(actions,'book-open','原日记',()=>{
    this.close();
    void this.plugin.openTarget({kind:'note',path:ann.row.path,line:ann.row.line}).catch(error=>new Notice(errorText(error)));
   });
   node('span',actions,'wb-ann-popover-sep').setAttribute('aria-hidden','true');
   addAction(actions,'text-select','调范围',()=>{
    this.close();
    this.plugin.adjustAnnotation(ann);
   });
   addAction(actions,'pencil',ann.comment?'编辑':'补充想法',()=>{
    this.close();
    new AnnotationEditModal(this.plugin,ann).open();
   });
   const trash=button(actions,'',()=>{
    this.close();
    deleteAnnotation(this.plugin,ann,doc);
   },'wb-ann-delete');
   icon(trash,'trash-2');trash.setAttribute('aria-label','删除批注');setTooltip(trash,'删除批注');
  }
  if(this.disposed||this.renderSeq!==seq||!anchor.isConnected)return;
  if(!card.isConnected)doc.body.append(card);
  card.classList.remove('is-open');
  const margin=8,gap=6;
  const line=pointer&&Array.from(anchor.getClientRects()).find(r=>pointer.clientY>=r.top&&pointer.clientY<=r.bottom);
  const rect=line??anchor.getBoundingClientRect();
  const width=card.offsetWidth,height=card.offsetHeight;
  const preferred=line&&pointer?Math.max(rect.left,pointer.clientX-width/2):rect.left;
  const left=Math.min(Math.max(margin,preferred),Math.max(margin,win.innerWidth-width-margin));
  let top=rect.bottom+gap;
  if(top+height>win.innerHeight-margin)top=rect.top-height-gap;
  if(top<margin)top=Math.max(margin,win.innerHeight-height-margin);
  card.style.left=Math.round(left)+'px';
  card.style.top=Math.round(top)+'px';
  card.classList.add('is-open');
  this.bindActive(doc);
 }
 private build(doc:Document){
  const card=doc.defaultView!.createDiv('wb-hover-card wb-ann-popover');
  card.setAttribute('role','dialog');
  card.setAttribute('aria-label','工作台批注预览');
  card.addEventListener('mouseenter',()=>this.cancelHide());
  card.addEventListener('mouseleave',()=>this.scheduleHide());
  this.card=card;
 }
 dispose(){
  this.disposed=true;
  this.unbindPrivacy();
  this.close();
  this.card?.remove();
  this.card=undefined;
 }
}

interface ReadingIndex {
 prepared:PreparedNoteSource;
 lines:number[];
 hits:LocatedAnnotation[];
}

interface EditorHostHandle {
 path():string|undefined;
 refresh():void;
 flash(from:number,to:number):void;
}

export class NoteAnnotationManager {
 private byNote=new Map<string,NoteAnnotation[]>();
 private loaded=false;
 private loading?:Promise<void>;
 private dirty=true;
 private revision=0;
 private readonly editors=new Set<EditorHostHandle>();
 private readonly contexts=new WeakMap<HTMLElement,MarkdownPostProcessorContext>();
 private cachedReading?:{path:string;version:number;annotations:NoteAnnotation[];value:Promise<ReadingIndex>};
 private readonly readingContexts=new Set<{el:HTMLElement;path:string}>();
 private readonly readingSigs=new WeakMap<HTMLElement,{sig:string;len:number;hadMarks:boolean}>();
 private readonly popover:NoteAnnotationPopover;
 private disposed=false;

 constructor(readonly plugin:HomePlugin){
  this.popover=new NoteAnnotationPopover(plugin,this);
  const wire=(doc:Document)=>plugin.registerDomEvent(doc,'contextmenu',event=>{
   if(!isNodeTarget(event.target)||!event.target.instanceOf(HTMLElement))return;
   const preview=event.target.closest<HTMLElement>('.markdown-preview-view');
   if(!preview||event.target.closest('a,button,input,textarea'))return;
   const selected=doc.getSelection();
   if(!selected?.rangeCount||selected.isCollapsed||!selected.toString().trim())return;
   const range=selected.getRangeAt(0);
   if(!preview.contains(range.commonAncestorContainer))return;
   const view=plugin.app.workspace.getActiveViewOfType(MarkdownView);
   if(!view?.file||view.getMode()!=='preview'||!view.contentEl.contains(preview)||!this.hasForNote(view.file.path))return;
   const path=view.file.path,source=view.getViewData(),snapshot=range.cloneRange();
   const menu=Menu.forEvent(event);
   menu.addItem(item=>item.setTitle(plugin.t('menuUpdateAnnotation')).setIcon('text-select').onClick(()=>{
    const selection=this.readingSelection(path,source,preview,snapshot);
    if(!selection){new Notice('无法定位所选文字，请重新选择或在编辑模式下调整。');return;}
    void offerAnnotationUpdate(plugin,path,source,selection,doc,{x:event.clientX,y:event.clientY});
   }));
  },true);
  wire(window.document);
  plugin.registerEvent(plugin.app.workspace.on('window-open',(_host,win)=>wire(win.document)));
 }

 hasSnapshot():boolean {return this.loaded;}

 hasForNote(path:string):boolean {
  return this.forNote(path).length>0;
 }

 forNote(path:string):NoteAnnotation[] {
  if(!this.plugin.data.allowed(path)||this.plugin.workbench.isDaily(path))return [];
  return this.byNote.get(path)??[];
 }

 locateForNote(path:string,sourceText:string):LocatedAnnotation[] {
  const list=this.forNote(path);
  if(!list.length)return [];
  const prepared=prepareNoteSource(sourceText);
  return list.map(ann=>locateAnnotationInPrepared(prepared,ann));
 }

 async ensureLoaded():Promise<void> {
  if(this.disposed)return;
  if(this.loaded&&!this.dirty)return;
  if(this.loading)return this.loading;
  this.loading=(async()=>{
   try{
    while(!this.disposed&&(!this.loaded||this.dirty)){
     this.dirty=false;
     await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
     const snapshot=await this.plugin.records.snapshot();
     if(this.disposed)return;
     const next=new Map<string,NoteAnnotation[]>();
     const isDaily=(path:string)=>this.plugin.workbench.isDaily(path);
     for(const row of snapshot.items){
      const ann=parseNoteAnnotation(row,this.plugin.data,isDaily);
      if(!ann)continue;
      const bucket=next.get(ann.notePath);
      if(bucket)bucket.push(ann);
      else next.set(ann.notePath,[ann]);
     }
     this.byNote=next;
     this.loaded=true;
    }
   }catch{void 0;}finally{
    this.loading=undefined;
   }
  })();
  return this.loading;
 }

 invalidate(path?:string){
  if(this.disposed)return;
  if(path&&!this.plugin.workbench.isDaily(path)&&!this.plugin.records.isDaily(path)){
   if(!this.loaded||!this.hasForNote(path))return;
   for(const editor of this.editors)if(editor.path()===path)editor.refresh();
   this.refreshReadingViews(path);
   return;
  }
  this.popover.close();
  this.revision++;
  this.dirty=true;
  void this.ensureLoaded().then(()=>{
   if(this.disposed)return;
   for(const editor of this.editors)editor.refresh();
   this.refreshReadingViews();
  });
 }

 refreshDisplay(){
  if(this.disposed)return;
  this.popover.close();
  for(const editor of this.editors)editor.refresh();
  this.refreshReadingViews();
 }

 editorExtension():Extension {
  return this.buildEditorExtension(this);
 }

 private buildEditorExtension(manager:NoteAnnotationManager):Extension {
  const plugin=manager.plugin;
  const viewPlugin=ViewPlugin.fromClass(class {
   private timer?:number;
   private flashTimer?:number;
   private destroyed=false;
   private lastRev=-1;
   private lastEnabled=plugin.settings.noteAnnotationDecorations;
   private hadDecorations=false;
   private readonly handle:EditorHostHandle;
   private readonly onMouseOver=(event:MouseEvent)=>this.hover(event);
   private readonly onMouseOut=(event:MouseEvent)=>this.leave(event);
   private readonly onClick=(event:MouseEvent)=>this.clicked(event);

   constructor(readonly view:EditorView){
    this.handle={
     path:()=>this.currentPath(),
     refresh:()=>this.schedule(0),
     flash:(from,to)=>this.triggerFlash(from,to),
    };
    manager.editors.add(this.handle);
    view.dom.addEventListener('mouseover',this.onMouseOver);
    view.dom.addEventListener('mouseout',this.onMouseOut);
    view.dom.addEventListener('click',this.onClick,true);
    if(!manager.hasSnapshot())void manager.ensureLoaded().then(()=>{if(!this.destroyed)this.schedule(0);});
    this.schedule(0);
   }

   private currentPath():string|undefined {
    return this.view.state.field(editorInfoField,false)?.file?.path;
   }

   update(update:ViewUpdate){
    const enabled=plugin.settings.noteAnnotationDecorations;
    if(manager.revision!==this.lastRev||enabled!==this.lastEnabled){
     this.lastEnabled=enabled;
     this.schedule(0);
     return;
    }
    if(update.docChanged){
     const path=this.currentPath();
     if(!this.hadDecorations&&manager.hasSnapshot()&&(!path||!manager.hasForNote(path)))return;
     this.schedule(EDIT_DEBOUNCE_MS);
    }
   }

   private schedule(delay:number){
    window.clearTimeout(this.timer);
    this.timer=window.setTimeout(()=>this.recompute(),delay);
   }

   private recompute(){
    if(this.destroyed)return;
    this.lastRev=manager.revision;
    this.lastEnabled=plugin.settings.noteAnnotationDecorations;
    const path=this.currentPath();
    const enabled=this.lastEnabled;
    const list=enabled&&path?manager.forNote(path):[];
    if(!list.length&&!this.hadDecorations)return;
    const next:LocatedAnnotation[]=list.length&&path?manager.locateForNote(path,this.view.state.doc.toString()):[];
    this.hadDecorations=next.length>0;
    this.view.dispatch({effects:setAnnotationsEffect.of(next)});
   }

   private triggerFlash(from:number,to:number){
    if(this.destroyed)return;
    window.clearTimeout(this.flashTimer);
    const len=this.view.state.doc.length;
    const safeFrom=Math.max(0,Math.min(from,len));
    const safeTo=Math.max(safeFrom,Math.min(to,len));
    if(safeFrom>=safeTo)return;
    this.view.dispatch({
     effects:[flashAnnotationEffect.of({from:safeFrom,to:safeTo}),EditorView.scrollIntoView(safeFrom,{y:'center'})],
    });
    this.flashTimer=window.setTimeout(()=>{
     if(!this.destroyed)this.view.dispatch({effects:flashAnnotationEffect.of(null)});
    },PULSE_MS);
   }

   private hover(event:MouseEvent){
    if(Platform.isMobile)return;
    const target=event.target as HTMLElement|null;
    const badge=target?.closest<HTMLElement>('.wb-note-ann-badge');
    const mark=target?.closest<HTMLElement>('.wb-note-ann-mark');
    const path=this.currentPath();
    if(!path)return;
    if(badge){
     const ids=(badge.dataset.wbAnnIds||'').split('\n').filter(Boolean);
     manager.popover.scheduleShow(badge,path,ids);
     return;
    }
    if(mark){
     const ids:string[]=[];
     for(let part:HTMLElement|null=mark;part;part=part.parentElement?.closest<HTMLElement>('.wb-note-ann-mark')??null){
      if(part.dataset.wbAnnId)ids.push(part.dataset.wbAnnId);
     }
     if(ids.length)manager.popover.scheduleShow(mark,path,ids,event);
    }
   }

   private leave(event:MouseEvent){
    const target=event.target as HTMLElement|null;
    if(!target?.closest('.wb-note-ann-badge,.wb-note-ann-mark'))return;
    const related=event.relatedTarget as HTMLElement|null;
    if(related?.closest?.('.wb-note-ann-badge,.wb-note-ann-mark,.wb-ann-popover'))return;
    manager.popover.scheduleHide();
   }

   private clicked(event:MouseEvent){
    const target=event.target as HTMLElement|null;
    const path=this.currentPath();
    if(!path||!target)return;
    const badge=target.closest<HTMLElement>('.wb-note-ann-badge');
    if(badge){
     event.preventDefault();
     event.stopPropagation();
     const ids=(badge.dataset.wbAnnIds||'').split('\n').filter(Boolean);
     if(Platform.isMobile||ids.length>1){
      if(ids.length)manager.popover.toggle(badge,path,ids);
      return;
     }
     const id=ids[0];
     if(id){
      manager.popover.close();
      void plugin.revealAnnotationInSidebar(path,id);
     }
     return;
    }
    const mark=target.closest<HTMLElement>('.wb-note-ann-mark');
    if(mark&&event.altKey){
     event.preventDefault();
     event.stopPropagation();
     const id=mark.dataset.wbAnnId;
     if(id){
      manager.popover.close();
      void plugin.revealAnnotationInSidebar(path,id);
     }
    }
   }

   destroy(){
    this.destroyed=true;
    window.clearTimeout(this.timer);
    window.clearTimeout(this.flashTimer);
    manager.editors.delete(this.handle);
    this.view.dom.removeEventListener('mouseover',this.onMouseOver);
    this.view.dom.removeEventListener('mouseout',this.onMouseOut);
    this.view.dom.removeEventListener('click',this.onClick,true);
   }
  });
  return [annotationStateField,viewPlugin];
 }

 decorateReadingView(el:HTMLElement,ctx:MarkdownPostProcessorContext){
  if(this.disposed)return;
  const path=ctx.sourcePath;
  if(!path||!this.plugin.data.allowed(path)||this.plugin.workbench.isDaily(path))return;
  this.contexts.set(el,ctx);
  this.trackReadingContext(el,path);
  if(!this.loaded){
   void this.ensureLoaded().then(()=>{
    if(!this.disposed&&el.isConnected)this.applyReadingDecorations(el,path);
   });
   return;
  }
  this.applyReadingDecorations(el,path);
 }

 private trackReadingContext(el:HTMLElement,path:string){
  if(this.readingContexts.size>120){
   for(const entry of this.readingContexts){
    if(!entry.el.isConnected)this.readingContexts.delete(entry);
   }
  }
  for(const entry of this.readingContexts){
   if(entry.el===el){entry.path=path;return;}
  }
  this.readingContexts.add({el,path});
 }

 refreshReadingViews(targetPath?:string){
  for(const entry of this.readingContexts){
   if(!entry.el.isConnected){this.readingContexts.delete(entry);continue;}
   if(targetPath!==undefined&&entry.path!==targetPath)continue;
   this.applyReadingDecorations(entry.el,entry.path);
  }
 }

 private unwrapReadingMarks(el:HTMLElement){
  for(const badge of Array.from(el.querySelectorAll('.wb-note-ann-badge')))badge.remove();
  for(const mark of Array.from(el.querySelectorAll('.wb-note-ann-mark'))){
   const parent=mark.parentNode;
   if(!parent)continue;
   while(mark.firstChild)parent.insertBefore(mark.firstChild,mark);
   parent.removeChild(mark);
   parent.normalize();
  }
 }

 private sectionOffset(el:HTMLElement,text:string,index:Pick<ReadingIndex,'prepared'|'lines'>){
  if(!text)return;
  const info=this.contexts.get(el)?.getSectionInfo(el);
  const {projected}=index.prepared;
  const raw=info?index.lines[info.lineStart]??0:0;
  const min=rawRangeToProjected(projected,raw,raw).projFrom;
  const start=projected.text.indexOf(text,min);
  const limit=info?index.lines[info.lineEnd+1]??index.prepared.source.length:index.prepared.source.length;
  if(start>=0&&projected.map[start]<limit&&(info||projected.text.indexOf(text,start+1)<0))return start;
 }
 private readingSelection(path:string,source:string,viewport:HTMLElement,range:Range){
  const prepared=prepareNoteSource(source);
  const lines=[0,...Array.from(source.matchAll(/\n/g),match=>match.index+1)];
  let from=Infinity,to=-1;
  for(const entry of this.readingContexts){
   const {el}=entry;
   if(entry.path!==path||!viewport.contains(el)||!range.intersectsNode(el))continue;
   const {text,spans}=this.collectNormalizedSegments(el);
   const offset=this.sectionOffset(el,text,{prepared,lines});
   if(offset===undefined)continue;
   for(const span of spans){
    if(!range.intersectsNode(span.node))continue;
    const left=span.node===range.startContainer?Math.max(span.rawStart,range.startOffset):span.rawStart;
    const right=span.node===range.endContainer?Math.min(span.rawEnd,range.endOffset):span.rawEnd;
    if(left>=right)continue;
    from=Math.min(from,offset+span.normStart+left-span.rawStart);
    to=Math.max(to,offset+Math.min(span.normEnd,span.normStart+right-span.rawStart));
   }
  }
  const compact=(value:string)=>value.replace(/\s+/g,'');
  const fragment=range.cloneContents();
  fragment.querySelectorAll('.wb-note-ann-badge').forEach(badge=>badge.remove());
  if(from<to&&compact(prepared.projected.text.slice(from,to))===compact(fragment.textContent??''))return {from,to};
 }
 private applyReadingDecorations(el:HTMLElement,path:string){
  const annotations=this.plugin.settings.noteAnnotationDecorations?this.forNote(path):[];
  if(!annotations.length){
   this.paintReading(el,path,[]);
   return;
  }
  const version=this.plugin.data.fileVersion(path);
  const cached=this.cachedReading;
  if(!cached||cached.path!==path||cached.version!==version||cached.annotations!==annotations){
   const value=this.plugin.data.read(path).then(source=>{
    const prepared=prepareNoteSource(source);
    const lines=[0];
    for(const match of source.matchAll(/\n/g))lines.push(match.index+1);
    return {prepared,lines,hits:annotations.map(ann=>locateAnnotationInPrepared(prepared,ann))};
   });
   this.cachedReading={path,version,annotations,value};
  }
  const request=this.cachedReading!;
  void request.value.catch(()=>{
   if(this.cachedReading===request)this.cachedReading=undefined;
   return undefined;
  }).then(index=>{
   if(this.disposed||!this.plugin.settings.noteAnnotationDecorations||this.forNote(path)!==annotations||version!==this.plugin.data.fileVersion(path)||this.contexts.get(el)?.sourcePath!==path)return;
   this.paintReading(el,path,annotations,index);
  });
 }
 private paintReading(el:HTMLElement,path:string,annotations:NoteAnnotation[],index?:ReadingIndex){
  const sig=annotations.length?this.plugin.data.fileVersion(path)+'|'+this.revision+'|'+path:'';
  const len=el.textContent?.length??0;
  const prev=this.readingSigs.get(el);
  if(prev&&prev.sig===sig&&prev.len===len&&(!prev.hadMarks||!!el.querySelector('.wb-note-ann-mark'))){
   return;
  }
  this.unwrapReadingMarks(el);
  if(!annotations.length){
   this.readingSigs.set(el,{sig:'',len:el.textContent?.length??0,hadMarks:false});
   return;
  }
  const initial=this.collectNormalizedSegments(el);
  if(!initial.text){
   this.readingSigs.set(el,{sig,len:el.textContent?.length??0,hadMarks:false});
   return;
  }
  const matches:{id:string;start:number;end:number;kind?:AnnotationKind}[]=[];
  const start=index?this.sectionOffset(el,initial.text,index):undefined;
  if(start!==undefined&&index){
   const end=start+initial.text.length;
   for(const hit of index.hits){
    if(hit.projFrom===undefined||hit.projTo===undefined||hit.projFrom>=end||hit.projTo<=start)continue;
    matches.push({id:noteRecordId(hit.annotation.row),start:Math.max(hit.projFrom-start,0),end:Math.min(hit.projTo,end)-start,...(hit.annotation.kind?{kind:hit.annotation.kind}:{})});
   }
  }else for(const ann of annotations){
   const queries=this.candidateReadingQueries(ann.quote,ann.quoteMeta?.end);
   let hit:{start:number;end:number}|undefined;
   for(const query of queries){
    const idx=initial.text.indexOf(query);
    if(idx>=0){hit={start:idx,end:idx+query.length};break;}
   }
   if(hit)matches.push({id:noteRecordId(ann.row),start:hit.start,end:hit.end,...(ann.kind?{kind:ann.kind}:{})});
  }
  let hadMarks=false;
  const bounds=[...new Set(matches.flatMap(hit=>[hit.start,hit.end]))].sort((a,b)=>b-a);
  for(let i=1;i<bounds.length;i++){
   const left=bounds[i],right=bounds[i-1];
   const active=matches.filter(hit=>hit.start<=left&&hit.end>=right);
   if(!active.length)continue;
   const primaryKind=active.find(hit=>hit.kind)?.kind;
   const lastSpan=this.wrapSegmentRange(initial.spans,left,right,active.map(hit=>hit.id),path,primaryKind);
   if(!lastSpan)continue;
   hadMarks=true;
   const ending=active.filter(hit=>hit.end===right);
   if(ending.length)lastSpan.after(this.createReadingBadge(el.ownerDocument,path,ending.map(hit=>hit.id),ending.find(hit=>hit.kind)?.kind));
  }
  this.readingSigs.set(el,{sig,len:el.textContent?.length??0,hadMarks});
 }

 private candidateReadingQueries(quote:string,endTail?:string):string[] {
  const clean=quote.endsWith('…')&&endTail?quote.slice(0,-1):quote;
  const full=normalizeQueryText(clean);
  const queries:string[]=[];
  if(full)queries.push(full);
  const parts=clean.split(/\n+/).map(p=>normalizeQueryText(p)).filter(p=>p.length>=8);
  for(const part of parts)if(!queries.includes(part))queries.push(part);
  return queries;
 }

 private createReadingBadge(doc:Document,path:string,ids:string[],kind?:AnnotationKind):HTMLButtonElement {
  const badge=doc.defaultView!.createEl('button');
  badge.type='button';
  badge.className='wb-note-ann-badge'+(kind?' is-kind-'+kind:'');
  if(kind)badge.dataset.wbAnnKind=kind;
  badge.dataset.wbAnnIds=ids.join('\n');
  badge.tabIndex=-1;
  const label=ids.length>1?'查看 '+ids.length+' 条工作台批注':'查看工作台批注';
  badge.setAttribute('aria-label',label);
  const glyph=badge.createSpan('wb-note-ann-badge-icon');
  glyph.setAttribute('aria-hidden','true');
  setIcon(glyph,'message-square');
  if(ids.length>1)node('span',badge,'wb-note-ann-badge-count',String(ids.length));
  if(!Platform.isMobile){
   badge.addEventListener('mouseenter',()=>this.popover.scheduleShow(badge,path,ids));
   badge.addEventListener('mouseleave',()=>this.popover.scheduleHide());
  }
  badge.addEventListener('click',event=>{
   event.preventDefault();
   event.stopPropagation();
   if(Platform.isMobile||ids.length>1){
    this.popover.toggle(badge,path,ids);
    return;
   }
   const firstId=ids[0];
   if(firstId){
    this.popover.close();
    void this.plugin.revealAnnotationInSidebar(path,firstId);
   }
  });
  return badge;
 }

 private collectNormalizedSegments(root:HTMLElement):{text:string;spans:{node:Text;rawStart:number;rawEnd:number;normStart:number;normEnd:number}[]} {
  const walker=root.ownerDocument.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const chars:string[]=[];
  const spans:{node:Text;rawStart:number;rawEnd:number;normStart:number;normEnd:number}[]=[];
  let current:Text|null;
  while((current=walker.nextNode() as Text|null)){
   const parent=current.parentElement;
   if(!parent||parent.closest('code,pre,script,style,.wb-note-ann-badge,.frontmatter'))continue;
   const data=current.data;
   if(!data)continue;
   let i=0;
   while(i<data.length){
    if(/\s/.test(data[i])){
     const rawStart=i;
     while(i<data.length&&/\s/.test(data[i]))i++;
     if(!chars.length||chars[chars.length-1]===' ')continue;
     const normStart=chars.length;
     chars.push(' ');
     spans.push({node:current,rawStart,rawEnd:i,normStart,normEnd:normStart+1});
    }else{
     const rawStart=i;
     const normStart=chars.length;
     while(i<data.length&&!/\s/.test(data[i])){chars.push(data[i]);i++;}
     spans.push({node:current,rawStart,rawEnd:i,normStart,normEnd:chars.length});
    }
   }
  }
  while(chars.length&&chars[chars.length-1]===' '){
   chars.pop();
   const last=spans.at(-1);
   if(last&&last.normStart>=chars.length)spans.pop();
  }
  return {text:chars.join(''),spans};
 }

 private wrapSegmentRange(
  spans:{node:Text;rawStart:number;rawEnd:number;normStart:number;normEnd:number}[],
  start:number,
  end:number,
  ids:string[],
  path:string,
  kind?:AnnotationKind
 ):HTMLElement|null {
  const overlapping=spans.filter(s=>s.normEnd>start&&s.normStart<end);
  if(!overlapping.length)return null;
  const chunks:{node:Text;rawFrom:number;rawTo:number}[]=[];
  for(const seg of overlapping){
   if(!seg.node.parentNode||seg.node.parentElement?.closest('.wb-note-ann-mark'))continue;
   const clipStart=Math.max(0,start-seg.normStart);
   const clipEnd=Math.min(seg.normEnd-seg.normStart,end-seg.normStart);
   const rawFrom=seg.rawStart+clipStart;
   const rawTo=Math.min(seg.rawEnd,seg.rawStart+clipEnd);
   if(rawFrom>=rawTo)continue;
   const prev=chunks.at(-1);
   if(prev&&prev.node===seg.node&&prev.rawTo===rawFrom){
    prev.rawTo=rawTo;
   }else{
    chunks.push({node:seg.node,rawFrom,rawTo});
   }
  }
  let lastWrapper:HTMLElement|null=null;
  for(const chunk of [...chunks].reverse()){
   const target=chunk.rawFrom>0?chunk.node.splitText(chunk.rawFrom):chunk.node;
   const len=chunk.rawTo-chunk.rawFrom;
   if(len<target.data.length)target.splitText(len);
   const wrap=target.ownerDocument.defaultView!.createSpan('wb-note-ann-mark'+(kind?' is-kind-'+kind:''));
   if(kind)wrap.dataset.wbAnnKind=kind;
   wrap.dataset.wbAnnId=ids[0];
   wrap.dataset.wbAnnIds=ids.join('\n');
   if(!Platform.isMobile){
    wrap.addEventListener('mouseenter',event=>this.popover.scheduleShow(wrap,path,ids,event));
    wrap.addEventListener('mouseleave',()=>this.popover.scheduleHide());
   }
   wrap.addEventListener('click',event=>{
    if(Platform.isMobile){
     event.preventDefault();
     event.stopPropagation();
     this.popover.toggle(wrap,path,ids);
     return;
    }
    if(!event.altKey)return;
    event.preventDefault();
    event.stopPropagation();
    this.popover.close();
    void this.plugin.revealAnnotationInSidebar(path,ids[0]);
   });
   target.parentNode?.insertBefore(wrap,target);
   wrap.append(target);
   if(!lastWrapper)lastWrapper=wrap;
  }
  return lastWrapper;
 }

 async jumpToAnnotation(annotation:NoteAnnotation):Promise<void> {
  if(!this.plugin.data.allowed(annotation.notePath)){new Notice('目标笔记不在允许范围内');return;}
  let source='';
  try{source=await this.plugin.data.read(annotation.notePath);}
  catch{new Notice('无法读取目标笔记');return;}
  const located=locateAnnotationInNote(source,annotation);
  const file=this.plugin.app.vault.getAbstractFileByPath(annotation.notePath);
  if(!(file instanceof TFile)){new Notice('目标笔记已不存在');return;}

  const existingLeaf=this.plugin.app.workspace.getLeavesOfType('markdown').find(leaf=>leaf.view instanceof MarkdownView&&leaf.view.file?.path===file.path);
  const leaf=existingLeaf??this.plugin.app.workspace.getLeaf(false);
  if(located.line!==undefined)await leaf.openFile(file,{eState:{line:located.line}});
  else await leaf.openFile(file);
  await leaf.loadIfDeferred();
  await this.plugin.app.workspace.revealLeaf(leaf);

  if(located.confidence==='fuzzy')new Notice(this.plugin.t('noteAnnotateFuzzyJump'));
  else if(located.confidence==='section')new Notice(this.plugin.t('noteAnnotateSectionJump'));
  else if(located.confidence==='orphaned')new Notice(this.plugin.t('noteAnnotateOrphanJump'));

  if(located.from===undefined||located.to===undefined)return;
  const view=leaf.view;
  if(!(view instanceof MarkdownView))return;

  if(view.getMode()==='source'){
   const cm=(view.editor as unknown as {cm?:EditorView}).cm;
   if(cm){
    const len=cm.state.doc.length;
    const from=Math.max(0,Math.min(located.from,len));
    const to=Math.max(from,Math.min(located.to,len));
    if(from<to){
     cm.dispatch({
      effects:[flashAnnotationEffect.of({from,to}),EditorView.scrollIntoView(from,{y:'center'})],
     });
     window.setTimeout(()=>{
      for(const host of this.editors){
       if(host.path()===file.path){
        try{cm.dispatch({effects:flashAnnotationEffect.of(null)});}catch{void 0;}
       }
      }
     },PULSE_MS);
     return;
    }
   }
  }

  const id=noteRecordId(annotation.row);
  const container=view.previewMode?.containerEl??view.contentEl;
  this.refreshReadingViews(file.path);
  const marks=Array.from(container.querySelectorAll<HTMLElement>('.wb-note-ann-mark')).filter(mark=>mark.dataset.wbAnnIds?.split('\n').includes(id));
  if(marks.length){
   marks[0].scrollIntoView({block:'center'});
   for(const mark of marks)mark.classList.add('wb-note-ann-pulse');
   window.setTimeout(()=>{
    for(const mark of marks)if(mark.isConnected)mark.classList.remove('wb-note-ann-pulse');
   },PULSE_MS);
  }
 }

 dispose(){
  this.disposed=true;
  this.popover.dispose();
  this.editors.clear();
  this.readingContexts.clear();
  this.byNote.clear();
 }
}

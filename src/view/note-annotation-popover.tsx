import { Component, Notice, Platform, setTooltip } from 'obsidian';
import { render } from 'preact';
import { useCallback } from 'preact/hooks';
import type HomePlugin from '../main';
import { renderMarkdown } from '../markdown-render';
import { normalizeQueryText, type NoteAnnotation } from '../note-annotations';
import type { RecordEntry } from '../record-service';
import { hardenRendered } from '../render-safe';
import { AnnotationEditModal, deleteAnnotation } from './annotation-actions';
import { AnnotationKindBadge } from './annotation-kind';
import { errorText, isNodeTarget, runAction } from './dom';
import { Icon } from './modal';
import { bindMobileBack } from './popover-host';

const HOVER_SHOW_MS=300;
const HOVER_HIDE_MS=280;

const recordKey=(row:Pick<RecordEntry,'path'|'line'>)=>row.path+'#'+row.line;

function CommentHost({source}:{source:HTMLElement}){
 const mount=useCallback((el:HTMLDivElement|null)=>{
  if(!el)return;
  el.replaceChildren(...Array.from(source.childNodes));
  return ()=>{source.replaceChildren(...Array.from(el.childNodes));};
 },[source]);
 return <div class="wb-ann-popover-comment" ref={mount}/>;
}

interface PopoverBodyProps {
 plugin:HomePlugin;
 doc:Document;
 items:readonly {ann:NoteAnnotation;commentNode?:HTMLElement}[];
 onClose:()=>void;
}

function PopoverBody({plugin,doc,items,onClose}:PopoverBodyProps){
 const multi=items.length>1;
 return <>
  {multi&&<div class="wb-ann-popover-head">
   <Icon name="message-square"/>
   <span>{'工作台批注 · '+items.length+' 条'}</span>
  </div>}
  <div class="wb-ann-popover-list">
   {items.map(({ann,commentNode})=>{
    const id=recordKey(ann.row);
    return <div class="wb-ann-popover-item" key={id}>
     <div class="wb-ann-popover-meta">
      {!multi&&<Icon name="message-square"/>}
      <span class="wb-ann-popover-time">{ann.row.date+' '+(multi?ann.row.time:ann.row.time.slice(0,5))}</span>
      {ann.heading&&<span class="wb-ann-popover-heading" ref={el=>{if(el)setTooltip(el,ann.heading!);}}>{ann.heading}</span>}
      {ann.kind&&<AnnotationKindBadge plugin={plugin} kind={ann.kind}/>}
     </div>
     {(!ann.comment||multi)&&<blockquote class="wb-ann-popover-quote">{normalizeQueryText(ann.quote)||ann.quote}</blockquote>}
     {commentNode&&<CommentHost source={commentNode}/>}
     <div class="wb-ann-popover-actions">
      <button type="button" class="wb-ann-home" onClick={()=>runAction(()=>{onClose();return plugin.revealAnnotationInHome(ann.row);})}>
       在工作台查看<Icon name="arrow-up-right"/>
      </button>
      <button type="button" class="wb-ann-popover-act is-primary" onClick={()=>runAction(()=>{onClose();void plugin.revealAnnotationInSidebar(ann.notePath,id);})}>
       <Icon name="panel-right"/><span>侧栏查看</span>
      </button>
      <button type="button" class="wb-ann-popover-act" onClick={()=>runAction(()=>{onClose();void plugin.openTarget({kind:'note',path:ann.row.path,line:ann.row.line}).catch(error=>new Notice(errorText(error)));})}>
       <Icon name="book-open"/><span>原日记</span>
      </button>
      <span class="wb-ann-popover-sep" aria-hidden="true"/>
      <button type="button" class="wb-ann-popover-act" onClick={()=>runAction(()=>{onClose();plugin.adjustAnnotation(ann);})}>
       <Icon name="text-select"/><span>调范围</span>
      </button>
      <button type="button" class="wb-ann-popover-act" onClick={()=>runAction(()=>{onClose();new AnnotationEditModal(plugin,ann).open();})}>
       <Icon name="pencil"/><span>{ann.comment?'编辑':'补充想法'}</span>
      </button>
      <button type="button" class="wb-ann-delete" aria-label="删除批注" ref={el=>{if(el)setTooltip(el,'删除批注');}}
       onClick={()=>runAction(()=>{onClose();deleteAnnotation(plugin,ann,doc);})}>
       <Icon name="trash-2"/>
      </button>
     </div>
    </div>;
   })}
  </div>
 </>;
}

export class NoteAnnotationPopover {
 private card?:HTMLElement;
 private showTimer?:number;
 private hideTimer?:number;
 private renderComponent?:Component;
 private renderSeq=0;
 private activeKey?:string;
 private disposed=false;
 private activeTeardown?:()=>void;
 private readonly unbindPrivacy:()=>void;
 constructor(private readonly plugin:HomePlugin,private readonly forNote:(path:string)=>NoteAnnotation[]){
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
  const unbindBack=bindMobileBack(this.plugin.app,doc,()=>this.close());
  this.activeTeardown=()=>{
   unbindBack();
   doc.removeEventListener('pointerdown',onDown,true);
   doc.removeEventListener('keydown',onKey,true);
   doc.removeEventListener('scroll',onScroll,true);
   win.removeEventListener('resize',onScroll);
  };
 }
 visible(){return !!this.card&&this.card.classList.contains('is-open');}
 toggle(anchor:HTMLElement,notePath:string,ids:string[]){
  if(this.disposed)return;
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
  if(this.disposed||!ids.length)return;
  this.showTimer=window.setTimeout(()=>{
   if(this.disposed||!anchor.isConnected)return;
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
  if(this.card){render(null,this.card);this.card.classList.remove('is-open');this.card.remove();}
 }
 private async show(anchor:HTMLElement,notePath:string,ids:string[],pointer?:MouseEvent){
  const seq=++this.renderSeq;
  this.activeKey=notePath+'|'+ids.join('\n');
  if(this.disposed||!this.plugin.data.allowed(notePath))return;
  const list=this.forNote(notePath);
  const matched=ids.map(id=>list.find(item=>recordKey(item.row)===id)).filter((x):x is NoteAnnotation=>!!x);
  if(!matched.length)return;
  const doc=anchor.ownerDocument;
  const win=doc.defaultView??window;
  if(this.card&&this.card.ownerDocument!==doc){render(null,this.card);this.card.remove();this.card=undefined;}
  if(!this.card)this.build(doc);
  const card=this.card!;
  card.classList.toggle('is-record-privacy',this.plugin.recordPrivacy);
  this.resetRender();
  const component=new Component();
  component.load();
  this.renderComponent=component;

  const prepared:{ann:NoteAnnotation;commentNode?:HTMLElement}[]=[];
  for(const ann of matched){
   let commentNode:HTMLElement|undefined;
   if(ann.comment){
    commentNode=win.createDiv('wb-ann-popover-comment');
    try{
     await renderMarkdown(this.plugin.app,ann.comment,commentNode,ann.row.path,component);
     if(this.disposed||this.renderSeq!==seq)return;
     if(!this.plugin.data.hasLinkCandidates()){
      await this.plugin.data.ensureLinkCandidates().catch(()=>undefined);
      if(this.disposed||this.renderSeq!==seq)return;
     }
     hardenRendered(commentNode,(raw,sourcePath)=>this.plugin.data.resolveInteractiveLink(raw,sourcePath),ann.row.path,{
      tags:true,
      open:target=>{
       this.close();
       void this.plugin.openTarget(target).catch(error=>new Notice(errorText(error)));
      },
      create:target=>{
       this.close();
       void this.plugin.openOrCreateLink(target,ann.row.path).catch(error=>new Notice(errorText(error)));
      },
      decorateUnresolved:(el,target)=>{
       setTooltip(el,this.plugin.t('unresolvedLinkCreate').replace('{name}',target.path.replace(/\.md$/i,'')));
      },
      tabbableLinks:false,
     });
    }catch{
     if(this.disposed||this.renderSeq!==seq)return;
     commentNode.textContent=ann.comment;
    }
   }
   prepared.push({ann,commentNode});
  }

  if(this.disposed||this.renderSeq!==seq||!anchor.isConnected)return;
  render(<PopoverBody plugin={this.plugin} doc={doc} items={prepared} onClose={()=>this.close()}/>,card);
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

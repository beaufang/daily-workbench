import { Platform } from 'obsidian';
import type HomePlugin from '../main';
import { recordExcerpt, type RecordEntry } from '../record-service';
import { button, isNodeTarget, node } from './dom';

const SHOW_MS=450;
const GRACE_MS=150;
export class RecordRefCard{
 private card?:HTMLElement;
 private resizeHandle?:HTMLElement;
 private showTimer?:number;
 private hideTimer?:number;
 private resizing=false;
 private fromTasks=false;
 private activeTeardown?:()=>void;
 private readonly unbindPrivacy:()=>void;
 constructor(private readonly plugin:HomePlugin,private readonly mount:HTMLElement){
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.card?.classList.toggle('is-record-privacy',enabled&&!this.fromTasks));
 }
 bind(el:HTMLElement,source:RecordEntry,stamp:string,body?:string){
  if(Platform.isMobile)return;
  el.addEventListener('mouseenter',()=>{this.cancelHide();this.cancelShow();this.showTimer=window.setTimeout(()=>{if(el.isConnected)this.show(el,source,stamp,body);},SHOW_MS);});
  el.addEventListener('mouseleave',()=>{this.cancelShow();this.scheduleHide();});
 }
 private bindActive(doc:Document){
  this.activeTeardown?.();
  const win=doc.defaultView??window;
  const onDown=(event:Event)=>{if(!this.visible())return;const target=event.target;if(isNodeTarget(target)&&this.card?.contains(target))return;this.close();};
  const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.isComposing)this.close();};
  const onScroll=(event:Event)=>{const target=event.target;if(isNodeTarget(target)&&this.card?.contains(target))return;this.close();};
  doc.addEventListener('pointerdown',onDown,true);
  doc.addEventListener('keydown',onKey,true);
  this.mount.addEventListener('scroll',onScroll,{capture:true});
  win.addEventListener('resize',onScroll);
  this.activeTeardown=()=>{
   doc.removeEventListener('pointerdown',onDown,true);
   doc.removeEventListener('keydown',onKey,true);
   this.mount.removeEventListener('scroll',onScroll,{capture:true});
   win.removeEventListener('resize',onScroll);
  };
 }
 private visible(){return !!this.card&&this.card.classList.contains('is-open');}
 private show(el:HTMLElement,source:RecordEntry,stamp:string,body?:string){
  if(!this.plugin.data.allowed(source.path))return;
  const doc=el.ownerDocument;const win=doc.defaultView??window;
  if(this.card&&this.card.ownerDocument!==doc){this.card.remove();this.card=undefined;this.resizeHandle=undefined;}
  if(!this.card)this.build(doc);
  const card=this.card!;
  this.fromTasks=!!el.closest('.wb-col-tasks');
  card.classList.toggle('is-record-privacy',this.plugin.recordPrivacy&&!this.fromTasks);
  card.replaceChildren();
  const display=body??source.text;
  node('div',card,'wb-hover-card-name',stamp+' · '+recordExcerpt(display));
  node('div',card,'wb-hover-card-note',display);
  const open=button(card,'打开原日记：'+source.path,()=>{this.close();return this.plugin.openTarget({kind:'note',path:source.path,line:source.line});},'wb-hover-card-source');
  open.tabIndex=-1;
  if(this.resizeHandle)card.append(this.resizeHandle);
  if(!card.isConnected)this.mount.append(card);
  card.classList.remove('is-open');
  const margin=8;const gap=6;
  const rect=el.getBoundingClientRect();
  const width=card.offsetWidth;const height=card.offsetHeight;
  const left=Math.min(Math.max(margin,rect.left),Math.max(margin,win.innerWidth-width-margin));
  let top=rect.bottom+gap;
  if(top+height>win.innerHeight-margin)top=rect.top-height-gap;
  if(top<margin)top=Math.max(margin,win.innerHeight-height-margin);
  card.style.left=Math.round(left)+'px';card.style.top=Math.round(top)+'px';
  card.classList.add('is-open');
  this.bindActive(doc);
 }
 private build(doc:Document){
  const card=doc.createElement('div');card.className='wb-hover-card';card.setAttribute('aria-hidden','true');
  card.addEventListener('mouseenter',()=>this.cancelHide());
  card.addEventListener('mouseleave',()=>{if(!this.resizing)this.scheduleHide();});
  const handle=doc.createElement('div');handle.className='wb-hover-card-resize';handle.setAttribute('aria-hidden','true');
  handle.addEventListener('pointerdown',event=>this.startResize(event));
  this.resizeHandle=handle;
  this.card=card;
 }
 private startResize(event:PointerEvent){
  if(!this.card||event.button!==0)return;
  const card=this.card;const handle=event.currentTarget as HTMLElement;const win=card.ownerDocument.defaultView??window;
  event.preventDefault();
  this.cancelShow();this.cancelHide();
  this.resizing=true;
  handle.setPointerCapture(event.pointerId);
  const rect=card.getBoundingClientRect();
  const startX=event.clientX;const startY=event.clientY;
  const startWidth=rect.width;const startHeight=rect.height;
  const onMove=(move:PointerEvent)=>{
   const width=Math.max(260,Math.min(startWidth+move.clientX-startX,Math.round(win.innerWidth*0.92)));
   const height=Math.max(140,Math.min(startHeight+move.clientY-startY,Math.round(win.innerHeight*0.92)));
   card.style.width=Math.round(width)+'px';card.style.height=Math.round(height)+'px';
   card.classList.add('is-resized');
  };
  const onEnd=(end?:PointerEvent)=>{
   handle.removeEventListener('pointermove',onMove);
   handle.removeEventListener('pointerup',onEnd);
   handle.removeEventListener('pointercancel',onEnd);
   this.resizing=false;
   if(end){const box=card.getBoundingClientRect();if(end.clientX<box.left||end.clientX>box.right||end.clientY<box.top||end.clientY>box.bottom)this.scheduleHide();}
  };
  handle.addEventListener('pointermove',onMove);
  handle.addEventListener('pointerup',onEnd);
  handle.addEventListener('pointercancel',onEnd);
 }
 close(){this.cancelShow();this.cancelHide();this.activeTeardown?.();this.activeTeardown=undefined;if(this.card)this.card.classList.remove('is-open');}
 private scheduleHide(){this.cancelHide();this.hideTimer=window.setTimeout(()=>this.close(),GRACE_MS);}
 private cancelShow(){if(this.showTimer!==undefined){window.clearTimeout(this.showTimer);this.showTimer=undefined;}}
 private cancelHide(){if(this.hideTimer!==undefined){window.clearTimeout(this.hideTimer);this.hideTimer=undefined;}}
 dispose(){this.unbindPrivacy();this.close();this.card?.remove();this.card=undefined;this.resizeHandle=undefined;}
}

import { Platform } from 'obsidian';
import type HomePlugin from '../main';
import { recordExcerpt, type RecordEntry } from '../record-service';
import { button, node } from './dom';

const SHOW_MS=450;
const GRACE_MS=150;
export class RecordRefCard{
 private card?:HTMLElement;
 private resizeHandle?:HTMLElement;
 private showTimer?:number;
 private hideTimer?:number;
 private resizing=false;
 private fromTasks=false;
 private readonly teardown:(()=>void)[]=[];
 constructor(private readonly plugin:HomePlugin,private readonly mount:HTMLElement){
  const onDown=(event:Event)=>{if(!this.visible())return;const target=event.target;if(target instanceof Node&&this.card?.contains(target))return;this.close();};
  const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.isComposing)this.close();};
  const onScroll=(event:Event)=>{const target=event.target;if(target instanceof Node&&this.card?.contains(target))return;this.close();};
  document.addEventListener('pointerdown',onDown,true);
  document.addEventListener('keydown',onKey,true);
  mount.addEventListener('scroll',onScroll,{capture:true});
  window.addEventListener('resize',onScroll);
  this.teardown.push(()=>{document.removeEventListener('pointerdown',onDown,true);document.removeEventListener('keydown',onKey,true);mount.removeEventListener('scroll',onScroll,{capture:true});window.removeEventListener('resize',onScroll);});
  this.teardown.push(this.plugin.onRecordPrivacy(enabled=>this.card?.classList.toggle('is-record-privacy',enabled&&!this.fromTasks)));
 }
 bind(el:HTMLElement,source:RecordEntry,stamp:string,body?:string){
  if(Platform.isMobile)return;
  el.addEventListener('mouseenter',()=>{this.cancelHide();this.cancelShow();this.showTimer=window.setTimeout(()=>{if(el.isConnected)this.show(el,source,stamp,body);},SHOW_MS);});
  el.addEventListener('mouseleave',()=>{this.cancelShow();this.scheduleHide();});
 }
 private visible(){return !!this.card&&this.card.classList.contains('is-open');}
 private show(el:HTMLElement,source:RecordEntry,stamp:string,body?:string){
  if(!this.plugin.data.allowed(source.path))return;
  if(!this.card)this.build();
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
  const left=Math.min(Math.max(margin,rect.left),Math.max(margin,window.innerWidth-width-margin));
  let top=rect.bottom+gap;
  if(top+height>window.innerHeight-margin)top=rect.top-height-gap;
  if(top<margin)top=Math.max(margin,window.innerHeight-height-margin);
  card.style.left=Math.round(left)+'px';card.style.top=Math.round(top)+'px';
  card.classList.add('is-open');
 }
 private build(){
  const card=createDiv();card.className='wb-hover-card';card.setAttribute('aria-hidden','true');
  card.addEventListener('mouseenter',()=>this.cancelHide());
  card.addEventListener('mouseleave',()=>{if(!this.resizing)this.scheduleHide();});
  const handle=createDiv();handle.className='wb-hover-card-resize';handle.setAttribute('aria-hidden','true');
  handle.addEventListener('pointerdown',event=>this.startResize(event));
  this.resizeHandle=handle;
  this.card=card;
 }
 private startResize(event:PointerEvent){
  if(!this.card||event.button!==0)return;
  const card=this.card;const handle=event.currentTarget as HTMLElement;
  event.preventDefault();
  this.cancelShow();this.cancelHide();
  this.resizing=true;
  handle.setPointerCapture(event.pointerId);
  const rect=card.getBoundingClientRect();
  const startX=event.clientX;const startY=event.clientY;
  const startWidth=rect.width;const startHeight=rect.height;
  const onMove=(move:PointerEvent)=>{
   const width=Math.max(260,Math.min(startWidth+move.clientX-startX,Math.round(window.innerWidth*0.92)));
   const height=Math.max(140,Math.min(startHeight+move.clientY-startY,Math.round(window.innerHeight*0.92)));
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
 close(){this.cancelShow();this.cancelHide();if(this.card)this.card.classList.remove('is-open');}
 private scheduleHide(){this.cancelHide();this.hideTimer=window.setTimeout(()=>this.close(),GRACE_MS);}
 private cancelShow(){if(this.showTimer!==undefined){window.clearTimeout(this.showTimer);this.showTimer=undefined;}}
 private cancelHide(){if(this.hideTimer!==undefined){window.clearTimeout(this.hideTimer);this.hideTimer=undefined;}}
 dispose(){this.teardown.forEach(fn=>fn());this.teardown.length=0;this.cancelShow();this.cancelHide();this.card?.remove();this.card=undefined;}
}

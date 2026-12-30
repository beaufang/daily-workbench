import { Platform } from 'obsidian';
import { render, type ComponentChildren, type JSX, type TargetedPointerEvent } from 'preact';
import type HomePlugin from '../main';
import { recordExcerpt, type RecordEntry } from '../record-service';
import { formatSpentDuration } from '../workbench/metadata';
import { subtreeSpentMinutes, type WorkbenchRecord } from '../workbench/parse';
import { isNodeTarget, runAction } from './dom';
import { openSource } from './task-parts';

const SHOW_MS=450;
const GRACE_MS=150;
export const localStamp=(iso:string)=>{const date=new Date(iso);const pad=(value:number)=>String(value).padStart(2,'0');return date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())+' '+pad(date.getHours())+':'+pad(date.getMinutes());};

abstract class FloatingHoverCard {
 protected card?:HTMLElement;
 private showTimer?:number;
 private hideTimer?:number;
 private activeTeardown?:()=>void;
 private disposed=false;
 constructor(protected readonly plugin:HomePlugin,protected readonly mount:HTMLElement){}
 protected isResizing(){return false;}
 protected allowScrollInside(){return false;}
 protected scheduleShow(el:HTMLElement,run:()=>void){
  if(this.disposed)return;
  this.cancelHide();this.cancelShow();
  this.showTimer=window.setTimeout(()=>{if(!this.disposed&&el.isConnected)run();},SHOW_MS);
 }
 protected scheduleHide(){this.cancelHide();this.hideTimer=window.setTimeout(()=>this.close(),GRACE_MS);}
 protected cancelShow(){if(this.showTimer!==undefined){window.clearTimeout(this.showTimer);this.showTimer=undefined;}}
 protected cancelHide(){if(this.hideTimer!==undefined){window.clearTimeout(this.hideTimer);this.hideTimer=undefined;}}
 protected visible(){return !!this.card&&this.card.classList.contains('is-open');}
 private ensureCard(doc:Document){
  if(this.card&&this.card.ownerDocument!==doc){render(null,this.card);this.card.remove();this.card=undefined;}
  if(!this.card){
   const card=doc.defaultView!.createDiv('wb-hover-card');card.setAttribute('aria-hidden','true');
   card.addEventListener('mouseenter',()=>this.cancelHide());
   card.addEventListener('mouseleave',()=>{if(!this.isResizing())this.scheduleHide();});
   this.card=card;
  }
  return this.card;
 }
 protected present(el:HTMLElement,content:ComponentChildren,privacy?:boolean){
  if(this.disposed)return;
  const doc=el.ownerDocument;const win=doc.defaultView??window;
  const card=this.ensureCard(doc);
  if(privacy!==undefined)card.classList.toggle('is-record-privacy',privacy);
  render(content,card);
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
 private bindActive(doc:Document){
  this.activeTeardown?.();
  const win=doc.defaultView??window;
  const onDown=(event:Event)=>{if(!this.visible())return;const target=event.target;if(isNodeTarget(target)&&this.card?.contains(target))return;this.close();};
  const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.isComposing)this.close();};
  const onScroll=(event:Event)=>{
   if(this.allowScrollInside()){const target=event.target;if(isNodeTarget(target)&&this.card?.contains(target))return;}
   this.close();
  };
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
 close(){this.cancelShow();this.cancelHide();this.activeTeardown?.();this.activeTeardown=undefined;if(this.card){this.card.classList.remove('is-open');render(null,this.card);this.card.remove();}}
 dispose(){this.disposed=true;this.close();this.card=undefined;}
}

export class RecordRefCard extends FloatingHoverCard {
 private resizing=false;
 private fromTasks=false;
 private readonly unbindPrivacy:()=>void;
 constructor(plugin:HomePlugin,mount:HTMLElement){
  super(plugin,mount);
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.card?.classList.toggle('is-record-privacy',enabled&&!this.fromTasks));
 }
 protected override isResizing(){return this.resizing;}
 protected override allowScrollInside(){return true;}
 events(source:RecordEntry,stamp:string,body?:string):Pick<JSX.IntrinsicElements['span'],'onMouseEnter'|'onMouseLeave'>{
  if(Platform.isMobile)return {};
  return {
   onMouseEnter:({currentTarget:el})=>this.scheduleShow(el,()=>this.show(el,source,stamp,body)),
   onMouseLeave:()=>{this.cancelShow();this.scheduleHide();}
  };
 }
 private show(el:HTMLElement,source:RecordEntry,stamp:string,body?:string){
  if(!this.plugin.data.allowed(source.path))return;
  this.fromTasks=!!el.closest('.wb-col-tasks');
  const display=body??source.text;
  this.present(el,<>
   <div class="wb-hover-card-name">{stamp+' · '+recordExcerpt(display)}</div>
   <div class="wb-hover-card-note">{display}</div>
   <button type="button" class="wb-hover-card-source" tabIndex={-1} onClick={()=>runAction(()=>{this.close();return this.plugin.openTarget({kind:'note',path:source.path,line:source.line});})}>{'打开原日记：'+source.path}</button>
   <div class="wb-hover-card-resize" aria-hidden="true" onPointerDown={this.startResize}/>
  </>,this.plugin.recordPrivacy&&!this.fromTasks);
 }
 private readonly startResize=(event:TargetedPointerEvent<HTMLDivElement>)=>{
  if(!this.card||event.button!==0)return;
  const card=this.card;const handle=event.currentTarget;const win=card.ownerDocument.defaultView??window;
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
 };
 override dispose(){this.unbindPrivacy();super.dispose();}
}

export class TaskHoverCard extends FloatingHoverCard {
 bind(el:HTMLElement,signal:AbortSignal,row:WorkbenchRecord,name:string){
  if(Platform.isMobile)return;
  el.addEventListener('mouseenter',()=>this.scheduleShow(el,()=>this.show(el,row,name)),{signal});
  el.addEventListener('mouseleave',()=>{this.cancelShow();this.scheduleHide();},{signal});
 }
 private show(el:HTMLElement,row:WorkbenchRecord,name:string){
  const treeSpent=subtreeSpentMinutes(row);
  let spentText='';
  if(row.spentMinutes>0||treeSpent>0){
   const locale=this.plugin.resolvedLocale();
   const base=row.spentMinutes>0?this.plugin.t('focusSpentCumulative').replace('{duration}',formatSpentDuration(row.spentMinutes,locale)):'';
   const sub=treeSpent>row.spentMinutes?this.plugin.t('detailSpentSubtree').replace('{duration}',formatSpentDuration(treeSpent,locale)):'';
   spentText=[base,sub].filter(Boolean).join(' · ');
  }
  this.present(el,<>
   <div class="wb-hover-card-name">{name}</div>
   {row.recordedAt&&<div class="wb-hover-card-meta">{'创建于 '+localStamp(row.recordedAt)}</div>}
   {spentText&&<div class="wb-hover-card-meta">{spentText}</div>}
   <button type="button" class="wb-hover-card-source" tabIndex={-1} onClick={()=>runAction(()=>{this.close();return openSource(this.plugin,row);})}>{'来源：'+row.path}</button>
   {row.note&&<div class="wb-hover-card-note">{row.note}</div>}
  </>);
 }
}

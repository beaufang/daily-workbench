import { Platform } from 'obsidian';
import type HomePlugin from '../main';
import type { WorkbenchRecord } from '../workbench/parse';
import { button, node } from './dom';
import { openSource } from './task-parts';

const SHOW_MS=450;
const GRACE_MS=150;
export const localStamp=(iso:string)=>{const date=new Date(iso);const pad=(value:number)=>String(value).padStart(2,'0');return date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())+' '+pad(date.getHours())+':'+pad(date.getMinutes());};

export class TaskHoverCard{
 private card?:HTMLElement;
 private showTimer?:number;
 private hideTimer?:number;
 private readonly teardown:(()=>void)[]=[];
 constructor(private readonly plugin:HomePlugin,private readonly mount:HTMLElement){
  const onDown=(event:Event)=>{if(!this.visible())return;const target=event.target;if(target instanceof Node&&this.card?.contains(target))return;this.close();};
  const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.isComposing)this.close();};
  const onScroll=()=>this.close();
  document.addEventListener('pointerdown',onDown,true);
  document.addEventListener('keydown',onKey,true);
  mount.addEventListener('scroll',onScroll,{capture:true});
  window.addEventListener('resize',onScroll);
  this.teardown.push(()=>{document.removeEventListener('pointerdown',onDown,true);document.removeEventListener('keydown',onKey,true);mount.removeEventListener('scroll',onScroll,{capture:true});window.removeEventListener('resize',onScroll);});
 }
 bind(el:HTMLElement,signal:AbortSignal,row:WorkbenchRecord,name:string){
  if(Platform.isMobile)return;
  el.addEventListener('mouseenter',()=>{this.cancelHide();this.cancelShow();this.showTimer=window.setTimeout(()=>{if(el.isConnected)this.show(el,row,name);},SHOW_MS);},{signal});
  el.addEventListener('mouseleave',()=>{this.cancelShow();this.scheduleHide();},{signal});
 }
 private visible(){return !!this.card&&this.card.classList.contains('is-open');}
 private show(el:HTMLElement,row:WorkbenchRecord,name:string){
  if(!this.card)this.build();
  const card=this.card!;
  card.replaceChildren();
  node('div',card,'wb-hover-card-name',name);
  if(row.recordedAt)node('div',card,'wb-hover-card-meta','创建于 '+localStamp(row.recordedAt));
  const source=button(card,'来源：'+row.path,()=>{this.close();return openSource(this.plugin,row);},'wb-hover-card-source');
  source.tabIndex=-1;
  if(row.note)node('div',card,'wb-hover-card-note',row.note);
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
  card.addEventListener('mouseleave',()=>this.scheduleHide());
  this.card=card;
 }
 close(){this.cancelShow();this.cancelHide();if(this.card)this.card.classList.remove('is-open');}
 private scheduleHide(){this.cancelHide();this.hideTimer=window.setTimeout(()=>this.close(),GRACE_MS);}
 private cancelShow(){if(this.showTimer!==undefined){window.clearTimeout(this.showTimer);this.showTimer=undefined;}}
 private cancelHide(){if(this.hideTimer!==undefined){window.clearTimeout(this.hideTimer);this.hideTimer=undefined;}}
 dispose(){this.teardown.forEach(fn=>fn());this.teardown.length=0;this.cancelShow();this.cancelHide();this.card?.remove();this.card=undefined;}
}

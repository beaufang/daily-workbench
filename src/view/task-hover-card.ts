import { Platform } from 'obsidian';
import type HomePlugin from '../main';
import { formatSpentDuration } from '../workbench/metadata';
import { subtreeSpentMinutes, type WorkbenchRecord } from '../workbench/parse';
import { button, isNodeTarget, node } from './dom';
import { openSource } from './task-parts';

const SHOW_MS=450;
const GRACE_MS=150;
export const localStamp=(iso:string)=>{const date=new Date(iso);const pad=(value:number)=>String(value).padStart(2,'0');return date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())+' '+pad(date.getHours())+':'+pad(date.getMinutes());};

export class TaskHoverCard{
 private card?:HTMLElement;
 private showTimer?:number;
 private hideTimer?:number;
 private activeTeardown?:()=>void;
 constructor(private readonly plugin:HomePlugin,private readonly mount:HTMLElement){}
 bind(el:HTMLElement,signal:AbortSignal,row:WorkbenchRecord,name:string){
  if(Platform.isMobile)return;
  el.addEventListener('mouseenter',()=>{this.cancelHide();this.cancelShow();this.showTimer=window.setTimeout(()=>{if(el.isConnected)this.show(el,row,name);},SHOW_MS);},{signal});
  el.addEventListener('mouseleave',()=>{this.cancelShow();this.scheduleHide();},{signal});
 }
 private bindActive(doc:Document){
  this.activeTeardown?.();
  const win=doc.defaultView??window;
  const onDown=(event:Event)=>{if(!this.visible())return;const target=event.target;if(isNodeTarget(target)&&this.card?.contains(target))return;this.close();};
  const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.isComposing)this.close();};
  const onScroll=()=>this.close();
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
 private show(el:HTMLElement,row:WorkbenchRecord,name:string){
  const doc=el.ownerDocument;const win=doc.defaultView??window;
  if(this.card&&this.card.ownerDocument!==doc){this.card.remove();this.card=undefined;}
  if(!this.card)this.build(doc);
  const card=this.card!;
  card.replaceChildren();
  node('div',card,'wb-hover-card-name',name);
  if(row.recordedAt)node('div',card,'wb-hover-card-meta','创建于 '+localStamp(row.recordedAt));
  const treeSpent=subtreeSpentMinutes(row);
  if(row.spentMinutes>0||treeSpent>0){
   const locale=this.plugin.resolvedLocale();
   const base=row.spentMinutes>0?this.plugin.t('focusSpentCumulative').replace('{duration}',formatSpentDuration(row.spentMinutes,locale)):'';
   const sub=treeSpent>row.spentMinutes?this.plugin.t('detailSpentSubtree').replace('{duration}',formatSpentDuration(treeSpent,locale)):'';
   node('div',card,'wb-hover-card-meta',[base,sub].filter(Boolean).join(' · '));
  }
  const source=button(card,'来源：'+row.path,()=>{this.close();return openSource(this.plugin,row);},'wb-hover-card-source');
  source.tabIndex=-1;
  if(row.note)node('div',card,'wb-hover-card-note',row.note);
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
  const card=doc.defaultView!.createDiv('wb-hover-card');card.setAttribute('aria-hidden','true');
  card.addEventListener('mouseenter',()=>this.cancelHide());
  card.addEventListener('mouseleave',()=>this.scheduleHide());
  this.card=card;
 }
 close(){this.cancelShow();this.cancelHide();this.activeTeardown?.();this.activeTeardown=undefined;if(this.card)this.card.classList.remove('is-open');}
 private scheduleHide(){this.cancelHide();this.hideTimer=window.setTimeout(()=>this.close(),GRACE_MS);}
 private cancelShow(){if(this.showTimer!==undefined){window.clearTimeout(this.showTimer);this.showTimer=undefined;}}
 private cancelHide(){if(this.hideTimer!==undefined){window.clearTimeout(this.hideTimer);this.hideTimer=undefined;}}
 dispose(){this.close();this.card?.remove();this.card=undefined;}
}

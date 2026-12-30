import type { App } from 'obsidian';
import { isNodeTarget, node } from './dom';
import { bindMobileBack, popoverBottomLimit } from './popover-host';

export class TaskPopup {
 private popup?:HTMLElement;
 private anchor?:HTMLElement;
 private cleanup?:()=>void;
 constructor(private readonly app:App){}
 close(restoreFocus=false){
  const anchor=this.anchor;
  this.cleanup?.();this.cleanup=undefined;
  const popup=this.popup;
  this.popup=undefined;this.anchor=undefined;
  if(popup){try{popup.hidePopover();}catch{void 0;}popup.remove();}
  anchor?.setAttribute('aria-expanded','false');
  if(restoreFocus&&anchor?.isConnected)anchor.focus({preventScroll:true});
 }

 open(anchor:HTMLElement,className:string,label:string,fill:(popup:HTMLElement)=>void|(()=>void),align:'left'|'right'='right'){
  if(this.popup){const same=anchor===this.anchor;this.close(false);if(same)return;}
  const doc=anchor.ownerDocument;
  const popup=node('div',doc.body,className);
  popup.setAttribute('popover','manual');
  popup.setAttribute('role','dialog');
  popup.setAttribute('aria-modal','true');
  popup.setAttribute('aria-label',label);
  popup.tabIndex=-1;
  this.popup=popup;this.anchor=anchor;
  anchor.setAttribute('aria-expanded','true');

  const dispose=fill(popup);
  popup.showPopover();
  const win=doc.defaultView??window;
  const place=()=>{
   if(!popup.isConnected||!anchor.isConnected)return;
   const margin=8;const gap=6;
   const rect=anchor.getBoundingClientRect();
   const bottomLimit=popoverBottomLimit(doc,win,margin);
   const w=popup.offsetWidth||312;const h=popup.offsetHeight||280;
   const preferred=align==='left'?rect.left:rect.right-w;
   const left=Math.min(Math.max(margin,preferred),Math.max(margin,win.innerWidth-w-margin));
   let top=rect.bottom+gap;
   if(top+h>bottomLimit&&rect.top-h-gap>=margin)top=rect.top-h-gap;
   if(top+h>bottomLimit)top=Math.max(margin,bottomLimit-h);
   popup.style.left=Math.round(left)+'px';popup.style.top=Math.round(top)+'px';
  };
  place();
  const onPointer=(event:PointerEvent)=>{
   const target=event.target;
   if(isNodeTarget(target)&&(popup.contains(target)||anchor.contains(target)))return;
   this.close(false);
  };
  const onKey=(event:KeyboardEvent)=>{
   if(event.key==='Escape'&&!event.isComposing){event.preventDefault();event.stopPropagation();this.close(true);return;}
   if(event.key==='Tab'){
    const focusables=Array.from(popup.querySelectorAll<HTMLElement>('input:not(:disabled),button:not(:disabled),[tabindex]:not([tabindex="-1"])')).filter(el=>el.offsetParent!==null);
    if(!focusables.length)return;
    const idx=focusables.indexOf(doc.activeElement as HTMLElement);
    if(idx<0){event.preventDefault();(event.shiftKey?focusables[focusables.length-1]:focusables[0]).focus({preventScroll:true});return;}
    const first=focusables[0],last=focusables[focusables.length-1];
    if(event.shiftKey&&doc.activeElement===first){event.preventDefault();last.focus({preventScroll:true});}
    else if(!event.shiftKey&&doc.activeElement===last){event.preventDefault();first.focus({preventScroll:true});}
   }
  };
  const onResize=()=>this.close(true);
  doc.addEventListener('pointerdown',onPointer,true);
  doc.addEventListener('keydown',onKey,true);
  win.addEventListener('resize',onResize);
  const unbindBack=bindMobileBack(this.app,doc,()=>this.close(false));
  this.cleanup=()=>{unbindBack();dispose?.();doc.removeEventListener('pointerdown',onPointer,true);doc.removeEventListener('keydown',onKey,true);win.removeEventListener('resize',onResize);};
  popup.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)')?.focus({preventScroll:true});
 }
}

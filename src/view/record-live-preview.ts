import { recordLiveRuns, type LiveRun } from '../record-live';
import type { TextSelection } from '../format-text';

export class RecordLivePreview {
 private cache=new Map<string,LiveRun[]>();
 private markers:{el:HTMLElement;start:number;end:number}[]=[];
 private frame?:number;
 private doc?:Document;
 private dirty=true;
 constructor(private el:HTMLDivElement,private read:()=>TextSelection|null,private restore:(selection:TextSelection)=>void,private composing:()=>boolean){
  this.bind();
 }
 bind(){
  if(this.doc===this.el.ownerDocument){this.changed();return;}
  this.destroy();
  this.doc=this.el.ownerDocument;
  this.doc.addEventListener('selectionchange',this.selectionChanged);
  this.el.addEventListener('focus',this.selectionChanged);
  this.el.addEventListener('blur',this.selectionChanged);
  this.changed();
 }
 destroy(){
  this.doc?.removeEventListener('selectionchange',this.selectionChanged);
  this.el.removeEventListener('focus',this.selectionChanged);
  this.el.removeEventListener('blur',this.selectionChanged);
  if(this.frame!==undefined)this.doc?.defaultView?.cancelAnimationFrame(this.frame);
  this.frame=undefined;
  this.doc=undefined;
  this.cache.clear();
  this.markers=[];
 }
 changed(){this.dirty=true;this.schedule();}
 taskAt(target:EventTarget|null){
  if(this.dirty)return;
  const marker=this.markers.find(item=>item.el===target);
  if(!marker||!marker.el.matches(':is(.wb-md-todo,.wb-md-done):not(.wb-md-reveal)'))return;
  const token=this.el.textContent?.slice(marker.end-3,marker.end);
  if(token!=='[ ]'&&token!=='[x]'&&token!=='[X]')return;
  return {offset:marker.end-2,checked:token!=='[ ]'};
 }
 private selectionChanged=()=>{
  if(this.markers.length&&(this.el.ownerDocument.activeElement===this.el||this.el.querySelector('.wb-md-reveal')))this.schedule();
 };
 private schedule(){
  if(this.frame!==undefined||this.composing())return;
  this.frame=this.doc?.defaultView?.requestAnimationFrame(()=>{
   this.frame=undefined;
   if(!this.el.isConnected||this.composing())return;
   const selection=this.el.ownerDocument.activeElement===this.el?this.read():null;
   if(this.dirty){
    this.dirty=false;
    this.paint(selection);
   }
   const caret=selection&&selection.anchor===selection.head;
   let needsScroll=false;
   for(const {el,start,end} of this.markers){
    const reveal=!!selection&&(caret
     ?selection.head>=start&&selection.head<=end
     :Math.min(selection.anchor,selection.head)<end&&Math.max(selection.anchor,selection.head)>start);
    const shown=el.classList.contains('wb-md-reveal');
    if(reveal||shown)needsScroll=true;
    if(reveal!==shown)el.classList.toggle('wb-md-reveal',reveal);
   }
   if(caret&&needsScroll)this.keepCaretVisible();
  });
 }
 private keepCaretVisible(){
  const selection=this.el.ownerDocument.getSelection();
  if(!selection?.rangeCount||!selection.isCollapsed||!this.el.contains(selection.focusNode))return;
  const rect=selection.getRangeAt(0).getBoundingClientRect();
  if(!rect.height)return;
  const top=this.el.getBoundingClientRect().top+this.el.clientTop;
  const bottom=top+this.el.clientHeight;
  if(rect.top<top)this.el.scrollTop+=Math.floor(rect.top-top);
  else if(rect.bottom>bottom)this.el.scrollTop+=Math.ceil(rect.bottom-bottom);
 }
 private paint(selection:TextSelection|null){
  const el=this.el,text=el.textContent??'';
  const runs=recordLiveRuns(text,this.cache);
  this.markers=[];
  if(!runs.length&&!el.querySelector('span'))return;
  let current=el.firstChild,offset=0,changed=false;
  const piece=(end:number,run?:LiveRun)=>{
   if(end<=offset)return;
   const value=text.slice(offset,end);
   offset=end;
   const match=run?current?.nodeName==='SPAN'&&(current as HTMLElement).className.replace(' wb-md-reveal','')===run.style:current?.nodeType===Node.TEXT_NODE;
   let item=current;
   if(!match||item?.textContent!==value){
    if(run){
     const span=el.ownerDocument.defaultView!.createSpan();
     span.className=run.style;
     span.textContent=value;
     item=span;
    }else item=el.ownerDocument.createTextNode(value);
    if(current&&current.nodeName!=='BR')el.replaceChild(item,current);
    else el.insertBefore(item,current);
    changed=true;
   }
   if(run?.source)this.markers.push({el:item as HTMLElement,start:run.source.start,end:run.source.end});
   current=item.nextSibling;
  };
  for(const run of runs){piece(run.from);piece(run.to,run);}
  piece(text.length);
  while(current&&!(current.nodeName==='BR'&&!current.nextSibling&&text.endsWith('\n'))){
   const next=current.nextSibling;current.remove();current=next;changed=true;
  }
  if(changed&&selection)this.restore(selection);
 }
}

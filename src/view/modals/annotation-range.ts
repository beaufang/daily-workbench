import { Menu, Modal, Notice, setTooltip } from 'obsidian';
import type HomePlugin from '../../main';
import { normalizeQueryText, annotationChoices, type AnnotationSelection, annotationRangeText, locateAnnotationInPrepared, prepareNoteSource, QUOTE_MAX_LENGTH, type NoteAnnotation } from '../../note-annotations';
import { button, errorText, icon, node } from '../dom';

async function saveAnnotationRange(plugin:HomePlugin,annotation:NoteAnnotation,source:string,range:AnnotationSelection,doc:Document){
 let undo:(()=>Promise<void>)|undefined;
 await plugin.records.adjustAnnotation(annotation,source,range.from,range.to,action=>{undo=action;});
 const refresh=()=>plugin.refresh(annotation.row.path);
 refresh();
 const message=doc.defaultView!.createFragment();
 const line=message.createSpan({text:'已调整批注范围　'});
 button(line,'撤销',async()=>{notice.hide();await undo?.();refresh();});
 const notice=new Notice(message,6500);
}

export async function offerAnnotationUpdate(plugin:HomePlugin,path:string,snapshot:string,selection:AnnotationSelection,doc:Document,position?:{x:number;y:number}){
 try{
  await plugin.noteAnnotations.ensureLoaded();
  const annotations=plugin.noteAnnotations.forNote(path);
  if(!annotations.length){new Notice('这篇文章还没有可更新的批注。');return;}
  const source=await plugin.data.read(path);
  if(snapshot.replace(/\r\n/g,'\n')!==source.replace(/\r\n/g,'\n')){new Notice('原文已变化，请重新选择。');return;}
  const prepared=prepareNoteSource(source);
  const {text}=prepared.projected;
  let {from,to}=selection;
  while(from<to&&/\s/.test(text[from]))from++;
  while(to>from&&/\s/.test(text[to-1]))to--;
  if(from>=to){new Notice(plugin.t('noteAnnotateNoSelection'));return;}
  const choices=annotationChoices(prepared,annotations,{from,to});
  const menu=new Menu().setUseNativeMenu(false);
  const win=doc.defaultView!;
  const head=win.createFragment();
  const info=head.createDiv('wb-quote-selection');
  node('strong',info,'','用所选文字更新哪条批注？');
  const selected=text.slice(from,to);
  node('span',info,'',selected.length>60?selected.slice(0,32)+'…'+selected.slice(-24):selected);
  menu.addItem(item=>item.setTitle(head).setIsLabel(true));
  menu.addSeparator();
  for(const {annotation,overlap,unchanged} of choices){
   const fragment=win.createFragment();
   const row=fragment.createDiv('wb-quote-choice');
   const meta=node('div',row,'wb-quote-meta');
   if(overlap)node('span',meta,'wb-quote-match',unchanged?'当前范围':'与选区重叠');
   node('span',meta,'',annotation.row.date+' '+annotation.row.time);
   node('strong',row,'',normalizeQueryText(annotation.quote)||annotation.quote);
   if(annotation.comment)node('span',row,'wb-quote-comment',plugin.recordPrivacy?'批注内容已隐藏':normalizeQueryText(annotation.comment)||'附件');
   menu.addItem(item=>item.setTitle(fragment).setDisabled(unchanged).onClick(async()=>{
    try{await saveAnnotationRange(plugin,annotation,source,{from,to},doc);}
    catch(error){new Notice(errorText(error));}
   }));
  }
  menu.showAtPosition(position??{x:Math.max(6,win.innerWidth/2-165),y:win.innerHeight/3},doc);
 }catch(error){new Notice(errorText(error));}
}

export class AnnotationRangeModal extends Modal {
 private readonly controller=new AbortController();
 private unbind?:()=>void;
 constructor(private readonly plugin:HomePlugin,private readonly annotation:NoteAnnotation){super(plugin.app);}
 onClose(){this.controller.abort();this.unbind?.();}
 onOpen(){
  this.modalEl.classList.add('wb-modal-host','wb-range-host');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent='调整批注范围';
  this.contentEl.classList.add('wb-modal','wb-range');
  const privacy=(enabled:boolean)=>this.contentEl.classList.toggle('is-record-privacy',enabled);
  privacy(this.plugin.recordPrivacy);
  this.unbind=this.plugin.onRecordPrivacy(privacy);
  const loading=node('p',this.contentEl,'wb-hint','正在定位原文…');
  void this.plugin.data.read(this.annotation.notePath).then(source=>{
   if(this.controller.signal.aborted)return;
   this.render(source);
   loading.remove();
  }).catch(error=>{loading.textContent=errorText(error);});
 }
 private render(source:string){
  const prepared=prepareNoteSource(source);
  const hit=locateAnnotationInPrepared(prepared,this.annotation);
  const text=annotationRangeText(prepared);
  const root=this.contentEl;
  const head=node('div',root,'wb-range-head');
  icon(head,'file-text');
  node('span',head,'wb-range-name',this.annotation.notePath.split('/').at(-1)!.slice(0,-3));
  const count=node('span',head,'wb-range-count');count.setAttribute('role','status');
  const initialFrom=hit.projFrom??0,initialTo=hit.projTo??0;
  let from=initialFrom,to=initialTo;
  if(hit.confidence!=='exact')node('div',root,'wb-range-warning',hit.confidence==='fuzzy'?'原文有变化，已定位到相似片段。请核对选区。':'未能定位原引文，请在原文中重新选择。');
  const paper=node('div',root,'wb-range-paper');
  paper.tabIndex=0;paper.setAttribute('aria-label','原文，拖选文字可重新选择范围');
  const before=node('span',paper),mark=node('mark',paper),after=node('span',paper);
  const tools=node('div',root,'wb-range-tools');
  const segments=new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text);
  const step=(pos:number,delta:number)=>{
   const segment=segments.containing(delta<0?pos-1:pos);
   return segment?segment.index+(delta<0?0:segment.segment.length):pos;
  };
  const controls:{btn:HTMLButtonElement;next:()=>number;start:boolean}[]=[];
  for(const start of [true,false]){
   const group=node('div',tools,'wb-range-group');
   const label=start?'起点':'终点';
   node('span',group,'',label);
   for(const delta of [-1,1]){
    const next=()=>{
     let pos=step(start?from:to,delta);
     while(pos>0&&pos<text.length&&/\s/.test(text[start?pos:pos-1]))pos=step(pos,delta);
     return pos;
    };
    const btn=button(group,'',()=>{
     if(start)from=next();else to=next();
     paint(start?'start':'end');
    });
    const title=label+(delta<0?'前移一字':'后移一字');
    icon(btn,delta<0?'chevron-left':'chevron-right');
    btn.setAttribute('aria-label',title);setTooltip(btn,title);
    controls.push({btn,next,start});
   }
  }
  const sentences=new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(text);
  const expand=button(tools,'选整句',()=>{
   const first=sentences.containing(from),last=sentences.containing(to-1);
   if(!first||!last)return;
   from=first.index+first.segment.length-first.segment.trimStart().length;
   to=last.index+last.segment.trimEnd().length;
   paint('start');
  },'wb-text-button');
  const reset=button(tools,'还原',()=>{from=initialFrom;to=initialTo;paint('start');},'wb-text-button');
  node('div',root,'wb-hint','拖选原文可重选范围，箭头可逐字微调。只更新日记中的引文。');
  const status=node('div',root,'wb-form-status');status.setAttribute('role','alert');
  const actions=node('div',root,'wb-modal-actions');
  button(actions,'取消',()=>this.close(),'wb-quiet');
  const save=button(actions,'保存范围',async()=>{
   root.inert=true;
   try{
    await saveAnnotationRange(this.plugin,this.annotation,source,{from,to},root.ownerDocument);
    this.close();
   }catch(error){root.inert=false;status.textContent=errorText(error);}
  },'wb-primary');
  const paint=(focus?:'start'|'end')=>{
   status.textContent='';
   before.textContent=text.slice(0,from);mark.textContent=text.slice(from,to);after.textContent=text.slice(to);
   const changed=from!==initialFrom||to!==initialTo;
   reset.disabled=!changed;expand.disabled=to<=from;
   save.disabled=to<=from||(!changed&&hit.confidence==='exact');
   count.textContent=to>from?'已选 '+Array.from(text.slice(from,to)).length+' 字'+(to-from>QUOTE_MAX_LENGTH?' · 日记将截取前段':''):'请拖选原文';
   for(const {btn,start,next} of controls){
    const pos=next();
    btn.disabled=from===to||(start?pos===from||pos>=to:pos===to||pos<=from);
   }
   if(focus&&to>from){
    const rects=mark.getClientRects();
    const rect=rects[focus==='start'?0:rects.length-1],box=paper.getBoundingClientRect();
    if(rect&&(rect.top<box.top+10||rect.bottom>box.bottom-10))paper.scrollTop+=rect.top-box.top-box.height/2;
   }
  };
  const readSelection=()=>{
   const selection=paper.ownerDocument.getSelection();
   if(!selection?.rangeCount||selection.isCollapsed)return;
   const range=selection.getRangeAt(0);
   if(!paper.contains(range.commonAncestorContainer))return;
   const prefix=range.cloneRange();
   prefix.selectNodeContents(paper);prefix.setEnd(range.startContainer,range.startOffset);
   const raw=range.toString();
   if(!raw.trim())return;
   from=prefix.toString().length+raw.length-raw.trimStart().length;
   to=from+raw.trim().length;
   selection.removeAllRanges();paint();
  };
  const doc=paper.ownerDocument;
  doc.addEventListener('pointerup',readSelection);
  this.controller.signal.addEventListener('abort',()=>doc.removeEventListener('pointerup',readSelection),{once:true});
  paper.addEventListener('keyup',readSelection);
  paint('start');
  paper.ownerDocument.defaultView?.requestAnimationFrame(()=>{if(paper.isConnected)paint('start');});
 }
}

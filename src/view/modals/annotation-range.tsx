import { Menu, Modal, Notice, setTooltip } from 'obsidian';
import { createRef, render } from 'preact';
import type HomePlugin from '../../main';
import { normalizeQueryText, annotationChoices, type AnnotationSelection, annotationRangeText, locateAnnotationInPrepared, prepareNoteSource, QUOTE_MAX_LENGTH, type NoteAnnotation, type LocatedAnnotation } from '../../note-annotations';
import { annotationNotice } from '../annotation-actions';
import { errorText, node, runAction } from '../dom';
import { Icon } from '../modal';

async function saveAnnotationRange(plugin:HomePlugin,annotation:NoteAnnotation,source:string,range:AnnotationSelection,doc:Document){
 let undo:(()=>Promise<void>)|undefined;
 await plugin.records.adjustAnnotation(annotation,source,range.from,range.to,action=>{undo=action;});
 plugin.refresh(annotation.row.path);
 annotationNotice(plugin,annotation.row.path,doc,'已调整批注范围',undo);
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
  node('span',info,'wb-quote-title','用所选文字更新哪条批注？');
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
   node('span',row,'wb-quote-title',normalizeQueryText(annotation.quote)||annotation.quote);
   if(annotation.comment)node('span',row,'wb-quote-comment',plugin.recordPrivacy?'批注内容已隐藏':normalizeQueryText(annotation.comment)||'附件');
   menu.addItem(item=>item.setTitle(fragment).setDisabled(unchanged).onClick(async()=>{
    try{await saveAnnotationRange(plugin,annotation,source,{from,to},doc);}
    catch(error){new Notice(errorText(error));}
   }));
  }
  menu.showAtPosition(position??{x:Math.max(6,win.innerWidth/2-165),y:win.innerHeight/3},doc);
 }catch(error){new Notice(errorText(error));}
}

interface RangeModel {
 source:string;
 text:string;
 hit:LocatedAnnotation;
 initialFrom:number;
 initialTo:number;
 segments:Intl.Segments;
 sentences:Intl.Segments;
}

export class AnnotationRangeModal extends Modal {
 private readonly controller=new AbortController();
 private readonly paperRef=createRef<HTMLDivElement>();
 private readonly markRef=createRef<HTMLElement>();
 private unbind?:()=>void;
 private model?:RangeModel;
 private from=0;
 private to=0;
 private loadError='';
 private saveError='';
 private saving=false;
 private selectionBound=false;

 constructor(private readonly plugin:HomePlugin,private readonly annotation:NoteAnnotation){super(plugin.app);}
 onClose(){
  this.controller.abort();
  this.unbind?.();this.unbind=undefined;
  this.contentEl.inert=false;
  render(null,this.contentEl);
 }
 onOpen(){
  this.modalEl.classList.add('wb-modal-host','wb-range-host');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent='调整批注范围';
  this.contentEl.classList.add('wb-modal','wb-range');
  const privacy=(enabled:boolean)=>this.contentEl.classList.toggle('is-record-privacy',enabled);
  privacy(this.plugin.recordPrivacy);
  this.unbind=this.plugin.onRecordPrivacy(privacy);
  this.paint();
  void this.plugin.data.read(this.annotation.notePath).then(source=>{
   if(this.controller.signal.aborted)return;
   const prepared=prepareNoteSource(source);
   const hit=locateAnnotationInPrepared(prepared,this.annotation);
   const text=annotationRangeText(prepared);
   const initialFrom=hit.projFrom??0,initialTo=hit.projTo??0;
   this.from=initialFrom;this.to=initialTo;
   this.model={
    source,text,hit,initialFrom,initialTo,
    segments:new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text),
    sentences:new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(text),
   };
   this.paint('start');
   this.contentEl.ownerDocument.defaultView?.requestAnimationFrame(()=>{
    if(!this.controller.signal.aborted&&this.paperRef.current?.isConnected)this.scrollMark('start');
   });
  }).catch(error=>{
   if(this.controller.signal.aborted)return;
   this.loadError=errorText(error);
   this.paint();
  });
 }
 private step(pos:number,delta:number){
  const segment=this.model!.segments.containing(delta<0?pos-1:pos);
  return segment?segment.index+(delta<0?0:segment.segment.length):pos;
 }
 private nextPos(start:boolean,delta:number){
  const {text}=this.model!;
  let pos=this.step(start?this.from:this.to,delta);
  while(pos>0&&pos<text.length&&/\s/.test(text[start?pos:pos-1]))pos=this.step(pos,delta);
  return pos;
 }
 private scrollMark(focus:'start'|'end'){
  const paper=this.paperRef.current,mark=this.markRef.current;
  if(!paper||!mark||this.to<=this.from)return;
  const rects=mark.getClientRects();
  const rect=rects[focus==='start'?0:rects.length-1],box=paper.getBoundingClientRect();
  if(rect&&(rect.top<box.top+10||rect.bottom>box.bottom-10))paper.scrollTop+=rect.top-box.top-box.height/2;
 }
 private readonly readSelection=()=>{
  const paper=this.paperRef.current;
  if(!paper||!this.model)return;
  const selection=paper.ownerDocument.getSelection();
  if(!selection?.rangeCount||selection.isCollapsed)return;
  const range=selection.getRangeAt(0);
  if(!paper.contains(range.commonAncestorContainer))return;
  const prefix=range.cloneRange();
  prefix.selectNodeContents(paper);prefix.setEnd(range.startContainer,range.startOffset);
  const raw=range.toString();
  if(!raw.trim())return;
  this.from=prefix.toString().length+raw.length-raw.trimStart().length;
  this.to=this.from+raw.trim().length;
  this.saveError='';
  selection.removeAllRanges();
  this.paint();
 };
 private ensureSelectionBound(){
  if(this.selectionBound)return;
  const doc=this.contentEl.ownerDocument;
  doc.addEventListener('pointerup',this.readSelection);
  this.controller.signal.addEventListener('abort',()=>doc.removeEventListener('pointerup',this.readSelection),{once:true});
  this.selectionBound=true;
 }
 private async save(){
  const model=this.model;
  if(!model||this.saving)return;
  this.saving=true;this.saveError='';this.contentEl.inert=true;this.paint();
  try{
   await saveAnnotationRange(this.plugin,this.annotation,model.source,{from:this.from,to:this.to},this.contentEl.ownerDocument);
   this.close();
  }catch(error){
   if(this.controller.signal.aborted)return;
   this.saving=false;this.contentEl.inert=false;this.saveError=errorText(error);
   this.paint();
  }
 }
 private paint(focus?:'start'|'end'){
  const model=this.model;
  if(!model){
   render(<p class="wb-hint">{this.loadError||'正在定位原文…'}</p>,this.contentEl);
   return;
  }
  this.ensureSelectionBound();
  const {text,hit,initialFrom,initialTo,sentences}=model;
  const from=this.from,to=this.to;
  const changed=from!==initialFrom||to!==initialTo;
  const countText=to>from?'已选 '+Array.from(text.slice(from,to)).length+' 字'+(to-from>QUOTE_MAX_LENGTH?' · 日记将截取前段':''):'请拖选原文';
  const noteName=this.annotation.notePath.split('/').at(-1)!.slice(0,-3);
  render(<>
   <div class="wb-range-head">
    <Icon name="file-text"/>
    <span class="wb-range-name">{noteName}</span>
    <span class="wb-range-count" role="status">{countText}</span>
   </div>
   {hit.confidence!=='exact'&&<div class="wb-range-warning">{hit.confidence==='fuzzy'?'原文有变化，已定位到相似片段。请核对选区。':'未能定位原引文，请在原文中重新选择。'}</div>}
   <div class="wb-range-paper" ref={this.paperRef} tabIndex={0} aria-label="原文，拖选文字可重新选择范围" onKeyUp={this.readSelection}>
    <span>{text.slice(0,from)}</span>
    <mark ref={this.markRef}>{text.slice(from,to)}</mark>
    <span>{text.slice(to)}</span>
   </div>
   <div class="wb-range-tools">
    {([true,false] as const).map(start=>{
     const label=start?'起点':'终点';
     return <div class="wb-range-group" key={start?'start':'end'}>
      <span>{label}</span>
      {([-1,1] as const).map(delta=>{
       const pos=this.nextPos(start,delta);
       const disabled=from===to||(start?pos===from||pos>=to:pos===to||pos<=from);
       const title=label+(delta<0?'前移一字':'后移一字');
       return <button type="button" key={delta} aria-label={title} disabled={disabled}
        ref={el=>{if(el)setTooltip(el,title);}}
        onClick={()=>{
         this.saveError='';
         if(start)this.from=this.nextPos(true,delta);else this.to=this.nextPos(false,delta);
         this.paint(start?'start':'end');
        }}><Icon name={delta<0?'chevron-left':'chevron-right'}/></button>;
      })}
     </div>;
    })}
    <button type="button" class="wb-text-button" disabled={to<=from} onClick={()=>{
     const first=sentences.containing(this.from),last=sentences.containing(this.to-1);
     if(!first||!last)return;
     this.saveError='';
     this.from=first.index+first.segment.length-first.segment.trimStart().length;
     this.to=last.index+last.segment.trimEnd().length;
     this.paint('start');
    }}>选整句</button>
    <button type="button" class="wb-text-button" disabled={!changed} onClick={()=>{
     this.saveError='';this.from=initialFrom;this.to=initialTo;this.paint('start');
    }}>还原</button>
   </div>
   <div class="wb-hint">拖选原文可重选范围，箭头可逐字微调。只更新日记中的引文。</div>
   <div class="wb-form-status" role="alert">{this.saveError}</div>
   <div class="wb-modal-actions">
    <button type="button" class="wb-quiet" onClick={()=>this.close()}>取消</button>
    <button type="button" class="wb-primary" disabled={to<=from||(!changed&&hit.confidence==='exact')} onClick={()=>runAction(()=>this.save())}>保存范围</button>
   </div>
  </>,this.contentEl);
  if(focus)this.scrollMark(focus);
 }
}

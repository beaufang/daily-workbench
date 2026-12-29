import { Component, Modal, setTooltip } from 'obsidian';
import type { MessageKey } from '../../i18n';
import { createPortal, render } from 'preact';
import { Icon } from '../modal';
import { modKey } from '../dom';
import { formatMetricsLabel, FormatToolbar, renderMarkdownPreview, type PreviewHost } from '../record-compose-parts';
import { RecordInput, restoreRecordSelection, type RecordSelection } from '../record-input';

export interface RecordComposeHost extends PreviewHost {
 recordPrivacy?:boolean;
 setRecordPrivacy?:(next:boolean)=>void;
 onRecordPrivacy?:(listener:(enabled:boolean)=>void)=>()=>void;
 t?:(key:MessageKey)=>string;
}

export class RecordComposeModal extends Modal {
 private capture:HTMLElement;
 private anchor?:HTMLElement;
 private previewWrap?:HTMLElement;
 private metricsEl?:HTMLElement;
 private previewComponent?:Component;
 private previewing=false;
 private previewRevision=0;
 private focusTimer?:number;
 private closing=false;
 private poppingOut=false;
 private focusSelection?:RecordSelection|null;
 private unbindPrivacy?:()=>void;
 private readonly onInput=()=>this.syncMetrics();
 private readonly onKeyDown=(event:KeyboardEvent)=>{
  if(event.isComposing)return;
  if(event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'&&this.plugin.setRecordPrivacy){
   event.preventDefault();event.stopPropagation();
   this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);
   return;
  }
  const mod=(event.ctrlKey||event.metaKey)&&!event.altKey;
  if(!mod)return;
  const key=event.key.toLowerCase();
  if(key==='e'&&!event.shiftKey){
   event.preventDefault();event.stopPropagation();
   this.togglePreview();
   return;
  }
  if(key==='o'&&event.shiftKey&&this.onPopOut){
   event.preventDefault();event.stopPropagation();
   this.popOutToTab();
  }
 };
 constructor(
  readonly plugin:RecordComposeHost,
  capture:HTMLElement,
  readonly input:RecordInput,
  readonly closed:()=>void,
  selection?:RecordSelection|null,
  private readonly onPopOut?:(selection:RecordSelection|null)=>void
 ){
  super(plugin.app);
  this.capture=capture;
  this.focusSelection=selection;
 }
 onOpen(){
  this.modalEl.classList.add('wb-longform-modal');
  this.titleEl.classList.add('wb-modal-title');
  
  this.contentEl.classList.add('wb-modal','home-workbench','wb-longform');
  const head=this.titleEl.parentElement??this.contentEl;
  head.classList.add('wb-longform-head');
  this.modalEl.addEventListener('keydown',this.onKeyDown,true);
  this.input.inputEl.addEventListener('input',this.onInput);
  this.unbindPrivacy=this.plugin.onRecordPrivacy?.(enabled=>this.syncPrivacy(enabled));
  this.syncPrivacy(!!this.plugin.recordPrivacy);
  this.mount(this.capture);
 }
 private syncPrivacy(enabled:boolean){
  this.modalEl.classList.toggle('is-record-privacy',enabled);
  this.contentEl.classList.toggle('is-record-privacy',enabled);
 }
 private header(){
  const head=this.titleEl.parentElement??this.contentEl;
  const preview=(this.previewing?'返回编辑':'预览正文')+'（'+modKey()+'+E）';
  const popout=(this.plugin.t?.('recordStudioPopout')??'在标签页中继续')+'（'+modKey()+'+Shift+O）';
  const label=this.capture.querySelector<HTMLElement>('[data-wb-focus="capture-submit"]')?.getAttribute('aria-description')??'';
  render(<>展开记录{createPortal(<>
   <FormatToolbar input={this.input} onAction={()=>this.syncMetrics()}/>
   <p class="wb-longform-dest" aria-label={label} hidden={!label}>{label}</p>
   <div class="wb-longform-head-actions">
    <button type="button" class={'wb-icon-button wb-longform-preview-btn'+(this.previewing?' is-active':'')} data-wb-focus="compose-preview"
     aria-label={preview} aria-pressed={this.previewing} ref={el=>{if(el)setTooltip(el,preview);}} onMouseDown={e=>e.preventDefault()}
     onClick={()=>this.togglePreview()}><Icon name={this.previewing?'pencil':'book-open'}/></button>
    {this.onPopOut&&<button type="button" class="wb-icon-button wb-longform-popout-btn" data-wb-focus="compose-popout"
     aria-label={popout} ref={el=>{if(el)setTooltip(el,popout);}} onMouseDown={e=>e.preventDefault()}
     onClick={()=>this.popOutToTab()}><Icon name="external-link"/></button>}
   </div>
  </>,head)}</>,this.titleEl);
 }
 private syncMetrics(){
  if(this.metricsEl)this.metricsEl.textContent=formatMetricsLabel(this.input.value);
 }
 private ensureMetrics(capture:HTMLElement){
  this.metricsEl?.remove();
  const right=capture.querySelector<HTMLElement>('.wb-capture-right');
  if(!right)return;
  const el=this.metricsEl=createSpan();
  el.className='wb-longform-metrics';
  el.setAttribute('aria-live','off');
  right.prepend(el);
  this.syncMetrics();
 }
 private setPreview(enabled:boolean,focusInput=true){
  const field=this.capture.querySelector<HTMLElement>('.wb-capture-field');
  if(!field)return;
  this.previewing=enabled;
  this.header();
  if(enabled){
   this.focusSelection=this.input.selection;
   field.hidden=true;
   if(!this.previewWrap){
    this.previewWrap=createDiv();
    this.previewWrap.className='wb-longform-preview';
   }
   if(this.previewWrap.previousElementSibling!==field)field.after(this.previewWrap);
   this.previewWrap.hidden=false;
   const revision=++this.previewRevision;
   this.previewComponent?.unload();
   const component=new Component();component.load();
   this.previewComponent=component;
   void renderMarkdownPreview(this.plugin,this.previewWrap,this.input.value,'',component).then(()=>{
    if(revision!==this.previewRevision||!this.previewing)component.unload();
   });
   return;
  }
  this.previewRevision++;
  this.previewComponent?.unload();
  this.previewComponent=undefined;
  if(this.previewWrap){this.previewWrap.replaceChildren();this.previewWrap.hidden=true;}
  field.hidden=false;
  if(focusInput){
   const sel=this.focusSelection??{anchor:this.input.value.length,head:this.input.value.length};
   this.input.inputEl.focus({preventScroll:true});
   restoreRecordSelection(this.input.inputEl,sel);
  }
 }
 private togglePreview(){
  this.setPreview(!this.previewing,true);
 }
 private popOutToTab(){
  if(!this.onPopOut||this.closing||this.input.isComposing)return;
  const selection=this.focusSelection??this.input.selection;
  this.poppingOut=true;
  const callback=this.onPopOut;
  this.close();
  callback(selection);
 }
 mount(capture:HTMLElement){
  const selection=this.focusSelection??this.input.selection??{anchor:this.input.value.length,head:this.input.value.length};
  this.focusSelection=undefined;
  this.anchor?.remove();
  this.anchor=createSpan();
  this.anchor.hidden=true;
  capture.before(this.anchor);
  if(this.capture!==capture)this.capture.remove();
  this.capture=capture;
  this.contentEl.appendChild(capture);
  this.ensureMetrics(capture);
  this.header();
  if(this.previewing){
   if(!this.input.value.trim()){
    this.setPreview(false,true);
    return;
   }
   this.setPreview(true,false);
   return;
  }
  window.clearTimeout(this.focusTimer);
  this.focusTimer=window.setTimeout(()=>{
   if(!this.plugin.recordPrivacy){
    this.input.inputEl.focus({preventScroll:true});
    restoreRecordSelection(this.input.inputEl,selection);
   }
  },0);
 }
 close(){
  if(this.closing)return;
  const finish=()=>{this.focusSelection=this.input.selection;this.input.beforeRender();super.close();};
  if(this.input.isComposing){this.closing=true;void this.input.readyToRender().then(finish);}else finish();
 }
 onClose(){
  render(null,this.titleEl);
  window.clearTimeout(this.focusTimer);
  this.modalEl.removeEventListener('keydown',this.onKeyDown,true);
  this.input.inputEl.removeEventListener('input',this.onInput);
  this.unbindPrivacy?.();this.unbindPrivacy=undefined;
  this.previewRevision++;
  this.previewComponent?.unload();this.previewComponent=undefined;
  this.previewWrap?.remove();this.previewWrap=undefined;
  this.metricsEl?.remove();this.metricsEl=undefined;
  const field=this.capture.querySelector<HTMLElement>('.wb-capture-field');
  if(field)field.hidden=false;
  const selection=this.focusSelection??this.input.selection;
  this.focusSelection=undefined;
  if(this.anchor?.isConnected)this.anchor.replaceWith(this.capture);else this.capture.remove();
  this.anchor=undefined;
  const popped=this.poppingOut;
  this.poppingOut=false;
  this.closed();
  if(!popped){
   this.focusTimer=window.setTimeout(()=>{
    if(!this.input.inputEl.isConnected||this.plugin.recordPrivacy)return;
    this.input.restoreFocus();
    this.input.inputEl.focus({preventScroll:true});
    if(selection)restoreRecordSelection(this.input.inputEl,selection);
   },0);
  }
 }
}

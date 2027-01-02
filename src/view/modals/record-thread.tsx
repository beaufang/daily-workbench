import { Component, Modal, Notice } from 'obsidian';
import { render } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type HomePlugin from '../../main';
import { renderMarkdown } from '../../markdown-render';
import { parseAnnotationLink, type RecordEntry } from '../../record-service';
import { hardenRendered } from '../../render-safe';
import { errorText, runAction } from '../dom';
import { Icon } from '../modal';
import { bindRecordPrivacy } from '../record-privacy';

export interface RecordThreadModalHost {
 onAddReply(root:RecordEntry):void;
 onDistillThread(thread:readonly RecordEntry[]):void;
 onShareThread(root:RecordEntry,replies:readonly RecordEntry[]):void;
 onReveal(row:RecordEntry):void;
}

function ThreadMarkdown({plugin,markdown,sourcePath}:{plugin:HomePlugin;markdown:string;sourcePath:string}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const host=ref.current;
  if(!host)return;
  let cancelled=false;
  const component=new Component();
  component.load();
  host.replaceChildren();
  void (async()=>{
   try{
    await renderMarkdown(plugin.app,markdown,host,sourcePath,component);
    if(cancelled)return;
    hardenRendered(host,(raw,from)=>plugin.data.resolveLink(raw,from),sourcePath,{
     tags:false,
     open:target=>{void plugin.openTarget(target).catch(error=>new Notice(errorText(error)));},
     tabbableLinks:false,
    });
   }catch{
    if(!cancelled)host.textContent=markdown;
   }
  })();
  return ()=>{cancelled=true;component.unload();host.replaceChildren();};
 },[plugin,markdown,sourcePath]);
 return <div class="wb-record-text wb-thread-item-body" ref={ref}/>;
}

export class RecordThreadModal extends Modal {
 private unbindPrivacy?:()=>void;
 constructor(
  readonly plugin:HomePlugin,
  readonly thread:readonly RecordEntry[],
  private readonly host:RecordThreadModalHost
 ){
  super(plugin.app);
 }
 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-thread-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=this.plugin.t('recordThreadTitle')+'（'+this.thread.length+' 条）';
  this.contentEl.classList.add('wb-modal','wb-thread-view');
  this.unbindPrivacy=bindRecordPrivacy(this.plugin,[this.modalEl,this.contentEl]);
  const root=this.thread[0];
  const replies=this.thread.slice(1);
  render(<>
   <div class="wb-thread-timeline">
    {this.thread.map((row,index)=>{
     let raw=row.text;
     if(index>0&&parseAnnotationLink(raw)){
      const cut=raw.indexOf('\n');
      raw=cut>=0?raw.slice(cut+1).trim():'（仅引用）';
     }
     const body=this.plugin.data.sanitize(raw,row.path).text;
     return <article class={'wb-thread-node'+(index===0?' is-root':' is-reply')} key={row.path+'#'+row.line}>
      <div class="wb-thread-node-head">
       <span class="wb-thread-node-badge">{index===0?'原始记录':'追评 #'+index}</span>
       <span class="wb-related-time">{row.date+' '+row.time.slice(0,5)}</span>
       <button type="button" class="wb-text-button wb-thread-node-open" onClick={()=>runAction(()=>{this.close();this.host.onReveal(row);})}>
        定位
       </button>
      </div>
      <ThreadMarkdown plugin={this.plugin} markdown={body} sourcePath={row.path}/>
     </article>;
    })}
   </div>
   <div class="wb-modal-actions wb-thread-modal-actions">
    <button type="button" class="wb-review-pill" data-wb-focus="thread-add-reply" onClick={()=>runAction(()=>{this.close();this.host.onAddReply(root);})}>
     <Icon name="message-square"/><span>{this.plugin.t('recordThreadAddReply')}</span>
    </button>
    <button type="button" class="wb-review-pill" data-wb-focus="thread-share" onClick={()=>runAction(()=>{this.close();this.host.onShareThread(root,replies);})}>
     <Icon name="image"/><span>{this.plugin.t('recordThreadShare')}</span>
    </button>
    <button type="button" class="wb-primary" data-wb-focus="thread-distill" onClick={()=>runAction(()=>{this.close();this.host.onDistillThread(this.thread);})}>
     {this.plugin.t('recordThreadDistill')}
    </button>
   </div>
  </>,this.contentEl);
 }
 onClose(){
  this.unbindPrivacy?.();
  this.unbindPrivacy=undefined;
  render(null,this.contentEl);
 }
}

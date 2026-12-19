import { Notice, Platform } from 'obsidian';
import type HomePlugin from '../main';
import type { RecordEntry } from '../record-service';
import { errorText } from './dom';

const RECORD_DRAG='application/x-daily-workbench-record';
const SIDEBAR='.workspace-split.mod-right-split,.workspace-ribbon.mod-right,.side-dock-ribbon.mod-right,.wb-record-sidebar';
export class RecordDrag {
 private active?:{token:string;row:RecordEntry};
 private readonly docs=new Set<Document>();
 constructor(readonly plugin:HomePlugin){
  const wire=(doc:Document)=>{
   this.docs.add(doc);
   const target=(event:DragEvent)=>(event.target as HTMLElement|null)?.closest?.(SIDEBAR);
   const accepts=(event:DragEvent)=>!!this.active&&Array.from(event.dataTransfer?.types??[]).includes(RECORD_DRAG)&&!!target(event);
   plugin.registerDomEvent(doc,'dragover',event=>{if(!accepts(event))return;event.preventDefault();event.stopPropagation();if(event.dataTransfer)event.dataTransfer.dropEffect='link';target(event)?.classList.add('wb-record-drop-target');plugin.app.workspace.rightSplit.expand();},true);
   plugin.registerDomEvent(doc,'dragleave',event=>{const el=target(event);if(el&&!(event.relatedTarget&&el.contains(event.relatedTarget as Node)))el.classList.remove('wb-record-drop-target');},true);
   plugin.registerDomEvent(doc,'drop',event=>{
    const active=this.active;if(!active||!accepts(event)||event.dataTransfer?.getData(RECORD_DRAG)!==active.token)return;
    const row=active.row;event.preventDefault();event.stopImmediatePropagation();this.end();
    void plugin.openRecordEditor(row).catch(error=>new Notice(errorText(error)));
   },true);
   plugin.registerDomEvent(doc,'dragend',()=>this.end(),true);
   plugin.register(()=>{this.docs.delete(doc);doc.querySelectorAll('.wb-record-drop-target').forEach(el=>el.classList.remove('wb-record-drop-target'));});
  };
  if(Platform.isMobile)return;
  wire(window.document);plugin.registerEvent(plugin.app.workspace.on('window-open',(_host,win)=>wire(win.document)));
 }
 start(event:DragEvent,row:RecordEntry){
  const el=event.target as HTMLElement|null;
  if(!event.dataTransfer||el?.closest('a,button,img,input,[contenteditable]')){event.preventDefault();return;}
  this.active={token:crypto.randomUUID(),row:{...row}};event.dataTransfer.setData(RECORD_DRAG,this.active.token);event.dataTransfer.effectAllowed='link';
 }
 end(){this.active=undefined;for(const doc of this.docs)doc.querySelectorAll('.wb-record-drop-target').forEach(el=>el.classList.remove('wb-record-drop-target'));}
}

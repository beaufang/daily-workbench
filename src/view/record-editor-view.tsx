import { ItemView, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { render } from 'preact';
import type HomePlugin from '../main';
import { recordEditState, type RecordEditState } from '../record-edit-state';
import { runAction } from './dom';
import { RecordEditor } from './record-editor';

export const RECORD_EDITOR_VIEW='daily-workbench-record-editor';
export class RecordEditorView extends ItemView {
 private state?:RecordEditState;
 private editor?:RecordEditor;
 private opened=false;
 private unbindPrivacy?:()=>void;
 private readonly onKeyDown=(event:KeyboardEvent)=>{
  if(!event.isComposing&&event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'){
   event.preventDefault();event.stopPropagation();
   this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);
  }
 };
 constructor(leaf:WorkspaceLeaf,readonly plugin:HomePlugin){super(leaf);}
 getViewType(){return RECORD_EDITOR_VIEW;}
 getDisplayText(){const row=this.editor?.row??this.state?.row;return row?'编辑记录 · '+row.date+(row.time?' '+row.time:''):'编辑记录';}
 getIcon(){return 'square-pen';}
 override getState(){return this.editor?.state??this.state??{};}
 override async setState(value:unknown,result:ViewStateResult){
  const state=recordEditState(value);this.state=state&&this.plugin.data.allowed(state.row.path)?state:undefined;
  if(this.opened)this.draw();await super.setState(this.getState(),result);
 }
 async onOpen(){
  this.opened=true;
  this.contentEl.classList.add('daily-workbench','home-workbench','wb-record-sidebar','wb-record-edit-sidebar');
  this.contentEl.addEventListener('keydown',this.onKeyDown,true);
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>{
   this.contentEl.classList.toggle('is-record-privacy',enabled);
   if(enabled&&this.contentEl.ownerDocument.activeElement===this.editor?.input.inputEl)this.editor?.input.inputEl.blur();
  });
  this.contentEl.classList.toggle('is-record-privacy',this.plugin.recordPrivacy);
  this.draw();
 }
 private draw(){
  this.editor?.destroy();this.editor=undefined;
  const state=this.state;
  if(!state||!this.plugin.data.allowed(state.row.path)){
   render(<p class="wb-warning">这条记录来源不可用，请从工作台重新打开。</p>,this.contentEl);
   return;
  }
  const mountPanel=(panel:HTMLElement|null)=>{
   if(!panel||!this.opened)return;
   this.editor=new RecordEditor(this.plugin,state.row,panel,{
    state,continuous:true,
    close:()=>{this.editor?.destroy();this.editor=undefined;this.state=undefined;this.leaf.detach();},
    changed:()=>this.app.workspace.requestSaveLayout(),
    saved:()=>{this.state=this.editor?.state;this.app.workspace.requestSaveLayout();}
   });
   if(!this.plugin.recordPrivacy)this.editor.focus();
  };
  render(<section class="wb-record-edit-panel" key={state.row.path+'#'+state.row.line+'@'+state.row.version} ref={mountPanel}>
   <header class="wb-record-edit-header">
    <h2 class="wb-sidebar-title">编辑历史记录</h2>
    <button type="button" class="wb-text-button" onClick={()=>runAction(()=>{
     const row=this.editor?.row??this.state?.row;
     if(row)return this.plugin.openTarget({kind:'note',path:row.path,line:row.line});
    })}>打开原日记</button>
   </header>
  </section>,this.contentEl);
 }
 async onClose(){
  this.opened=false;
  this.contentEl.removeEventListener('keydown',this.onKeyDown,true);
  this.unbindPrivacy?.();this.unbindPrivacy=undefined;
  this.state=this.editor?.state??this.state;
  this.editor?.destroy();this.editor=undefined;
  render(null,this.contentEl);
 }
}

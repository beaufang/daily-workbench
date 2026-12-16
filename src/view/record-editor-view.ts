import { ItemView, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type HomePlugin from '../main';
import { recordEditState, type RecordEditState } from '../record-edit-state';
import { button, node } from './dom';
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
  if(this.opened)this.render();await super.setState(this.getState(),result);
 }
 async onOpen(){this.opened=true;this.contentEl.classList.add('daily-workbench','home-workbench','wb-record-sidebar','wb-record-edit-sidebar');this.contentEl.addEventListener('keydown',this.onKeyDown,true);this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>{this.contentEl.classList.toggle('is-record-privacy',enabled);if(enabled&&this.contentEl.ownerDocument.activeElement===this.editor?.input.inputEl)this.editor?.input.inputEl.blur();});this.contentEl.classList.toggle('is-record-privacy',this.plugin.recordPrivacy);this.render();}
 private render(){
  this.editor?.destroy();this.editor=undefined;this.contentEl.replaceChildren();
  if(!this.state||!this.plugin.data.allowed(this.state.row.path)){node('p',this.contentEl,'wb-warning','这条记录来源不可用，请从工作台重新打开。');return;}
  const panel=node('section',this.contentEl,'wb-record-edit-panel');const title=node('header',panel,'wb-record-edit-header');node('h2',title,'wb-sidebar-title','编辑历史记录');
  button(title,'打开原日记',()=>this.plugin.openTarget({kind:'note',path:this.editor!.row.path,line:this.editor!.row.line}),'wb-text-button');
  this.editor=new RecordEditor(this.plugin,this.state.row,panel,{state:this.state,continuous:true,close:()=>{this.editor?.destroy();this.editor=undefined;this.state=undefined;this.leaf.detach();},changed:()=>this.app.workspace.requestSaveLayout(),saved:()=>{this.state=this.editor?.state;this.app.workspace.requestSaveLayout();}});
  if(!this.plugin.recordPrivacy)this.editor.focus();
 }
 async onClose(){this.opened=false;this.contentEl.removeEventListener('keydown',this.onKeyDown,true);this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.state=this.editor?.state??this.state;this.editor?.destroy();this.editor=undefined;this.contentEl.replaceChildren();}
}

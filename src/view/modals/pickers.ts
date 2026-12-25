import { FuzzySuggestModal, Modal, Notice, type App } from 'obsidian';
import type HomePlugin from '../../main';
import type { StoreEntry } from '../../source';
import { DEFAULT_GOAL_FOLDER } from '../../workbench/long-term-goals';
import { button, node } from '../dom';
export class NotePickerModal extends FuzzySuggestModal<StoreEntry>{
 private items:StoreEntry[]=[];
 constructor(readonly plugin:HomePlugin,readonly pick:(path:string)=>void){super(plugin.app);this.modalEl.addClass('wb-prompt-modal');}
 async load(){try{this.items=(await this.plugin.data.list()).filter(entry=>!entry.folder&&/\.md$/i.test(entry.path));}catch{new Notice('读取失败：暂时无法列举允许范围内的笔记，请稍后重试');return;}
  if(!this.items.length){new Notice('允许范围内暂无可选择的笔记');return;}
  this.setPlaceholder('搜索允许范围内的笔记');this.open();}
 getItems(){return this.items;}
 getItemText(entry:StoreEntry){return entry.path.replace(/\.md$/i,'');}
 onChooseItem(entry:StoreEntry){this.pick(entry.path.replace(/\.md$/i,''));}
}

export class GoalFolderPickerModal extends FuzzySuggestModal<string>{
 private folders:string[]=[];
 constructor(readonly plugin:HomePlugin,readonly pick:(folder:string)=>void){super(plugin.app);}
 async load(){
  try{
   const folders=await this.plugin.data.folders();
   const entry=this.plugin.data.allowed(DEFAULT_GOAL_FOLDER)?await this.plugin.data.stat(DEFAULT_GOAL_FOLDER):undefined;
   this.folders=entry===null||entry?.folder?[DEFAULT_GOAL_FOLDER,...folders.filter(path=>path!==DEFAULT_GOAL_FOLDER)]:folders;
  }catch{new Notice('暂时无法读取库内文件夹，请稍后重试');return;}
  if(!this.getItems().length){new Notice('暂无可用文件夹，请在库内新建文件夹或检查排除目录');return;}
  this.setPlaceholder('搜索目标文件夹');
  this.setInstructions([{command:'↵',purpose:'查看所选目录中的目标'},{command:'Esc',purpose:'取消'}]);
  this.open();
 }
 getItems(){return this.folders.filter(path=>this.plugin.data.allowed(path));}
 getItemText(path:string){return path;}
 onChooseItem(path:string){this.pick(path);}
}

export class DueDateModal extends Modal {
 constructor(app:App,readonly initial:string,readonly pick:(due:string)=>void,readonly options?:{title?:string;ariaLabel?:string;clearLabel?:string}){super(app);}
 onOpen(){
  const title=this.options?.title??'截止日期';
  const ariaLabel=this.options?.ariaLabel??title;
  const clearLabel=this.options?.clearLabel??'清除日期';
  this.modalEl.classList.add('wb-modal-host');const el=this.contentEl;el.classList.add('wb-modal');this.titleEl.classList.add('wb-modal-title');this.titleEl.textContent=title;
  const label=node('label',el,'wb-field','日期');const input=node('input',label);input.type='date';input.setAttribute('aria-label',ariaLabel);const valid=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value);const initial=valid(this.initial)?this.initial:'';input.value=initial;
  if(initial)node('p',el,'wb-hint','留空不会清除日期；如需移除'+title+'，请点「'+clearLabel+'」。');
  const status=node('p',el,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',el,'wb-modal-actions');button(actions,'取消',()=>this.close(),'wb-quiet');
  const clear=button(actions,clearLabel,()=>{this.pick('');this.close();},'wb-text-button');clear.hidden=!initial;
  const save=button(actions,'保存',()=>{const value=input.value.trim();if(!valid(value)){status.textContent='请选择日期；如需移除'+title+'，请点「'+clearLabel+'」。';input.focus();return;}this.pick(value);this.close();},'wb-primary');save.disabled=!valid(initial);
  input.addEventListener('input',()=>{status.textContent='';save.disabled=!valid(input.value.trim());});
  input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();save.click();}});input.focus();
 }
}

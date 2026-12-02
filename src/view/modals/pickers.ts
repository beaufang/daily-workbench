import { FuzzySuggestModal, Modal, Notice, type App } from 'obsidian';
import type HomePlugin from '../../main';
import type { StoreEntry } from '../../source';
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

export class DueDateModal extends Modal {
 constructor(app:App,readonly initial:string,readonly pick:(due:string)=>void){super(app);}
 onOpen(){
  const el=this.contentEl;el.classList.add('wb-modal');this.titleEl.classList.add('wb-modal-title');this.titleEl.textContent='截止日期';
  const label=node('label',el,'wb-field','日期');const input=node('input',label);input.type='date';input.setAttribute('aria-label','截止日期');const valid=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value);const initial=valid(this.initial)?this.initial:'';input.value=initial;
  if(initial)node('p',el,'wb-hint','留空不会清除日期；如需移除截止日期，请点「清除日期」。');
  const status=node('p',el,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',el,'wb-modal-actions');button(actions,'取消',()=>this.close(),'wb-quiet');
  const clear=button(actions,'清除日期',()=>{this.pick('');this.close();},'wb-text-button');clear.hidden=!initial;
  const save=button(actions,'保存',()=>{const value=input.value.trim();if(!valid(value)){status.textContent='请选择日期；如需移除截止日期，请点「清除日期」。';input.focus();return;}this.pick(value);this.close();},'wb-primary');save.disabled=!valid(initial);
  input.addEventListener('input',()=>{status.textContent='';save.disabled=!valid(input.value.trim());});
  input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();save.click();}});input.focus();
 }
}

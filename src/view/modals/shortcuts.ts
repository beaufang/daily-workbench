import { Modal } from 'obsidian';
import { button, node } from '../dom';
import { SHORTCUT_GROUPS, renderShortcutList } from '../../shortcut-help';

export class ShortcutsModal extends Modal {
 private returnFocus?:HTMLElement;
 onOpen(){
  const active=this.contentEl.ownerDocument.activeElement;
  this.returnFocus=active?.instanceOf(HTMLElement)?active:undefined;
  this.modalEl.classList.add('wb-modal-host');
  this.titleEl.classList.add('wb-modal-title');this.titleEl.textContent='工作台快捷键';
  const el=this.contentEl;el.classList.add('wb-modal','wb-shortcuts');
  node('p',el,'wb-hint','按 ? 随时打开；输入框内不接管按键，Esc 关闭。');
  for(const group of SHORTCUT_GROUPS){
   const section=node('section',el,'wb-shortcut-group');node('h3',section,'',group.title);
   renderShortcutList(section,group.rows);
  }
  const actions=node('div',el,'wb-modal-actions');button(actions,'关闭',()=>this.close(),'wb-primary');
 }
 onClose(){this.contentEl.empty();const target=this.returnFocus;this.returnFocus=undefined;if(target?.isConnected)target.focus();}
}

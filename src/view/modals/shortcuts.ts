import { Modal, type App } from 'obsidian';
import { msg, type ResolvedLocale } from '../../i18n';
import { button, node } from '../dom';
import { shortcutGroups, renderShortcutList } from '../../shortcut-help';

export class ShortcutsModal extends Modal {
 private returnFocus?:HTMLElement;
 constructor(app:App,private readonly locale:ResolvedLocale='zh'){super(app);}
 onOpen(){
  const active=this.contentEl.ownerDocument.activeElement;
  this.returnFocus=active?.instanceOf(HTMLElement)?active:undefined;
  this.modalEl.classList.add('wb-modal-host');
  this.titleEl.classList.add('wb-modal-title');this.titleEl.textContent=msg(this.locale,'shortcutsModalTitle');
  const el=this.contentEl;el.classList.add('wb-modal','wb-shortcuts');
  node('p',el,'wb-hint',msg(this.locale,'shortcutsModalHint'));
  for(const group of shortcutGroups(this.locale)){
   const section=node('section',el,'wb-shortcut-group');node('h3',section,'',group.title);
   renderShortcutList(section,group.rows,'wb-shortcut-list',this.locale);
  }
  const actions=node('div',el,'wb-modal-actions');button(actions,msg(this.locale,'shortcutsModalClose'),()=>this.close(),'wb-primary');
 }
 onClose(){this.contentEl.empty();const target=this.returnFocus;this.returnFocus=undefined;if(target?.isConnected)target.focus();}
}

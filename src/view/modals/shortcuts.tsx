import type { App } from 'obsidian';
import { msg, type ResolvedLocale } from '../../i18n';
import { ShortcutList, shortcutGroups } from '../../shortcut-help';
import { WorkbenchModal } from '../modal';

export class ShortcutsModal extends WorkbenchModal {
 private returnFocus?:HTMLElement;
 constructor(app:App,private readonly locale:ResolvedLocale='zh'){super(app);}
 onOpen(){
  const active=this.contentEl.ownerDocument.activeElement;
  this.returnFocus=active?.instanceOf(HTMLElement)?active:undefined;
  this.titleEl.classList.add('wb-modal-title');
  this.contentEl.classList.add('wb-shortcuts');
  const groups=shortcutGroups(this.locale);
  this.present(msg(this.locale,'shortcutsModalTitle'),()=><>
   <p class="wb-hint">{msg(this.locale,'shortcutsModalHint')}</p>
   {groups.map(group=><section class="wb-shortcut-group" key={group.id}>
    <h3>{group.title}</h3>
    <ShortcutList rows={group.rows} locale={this.locale}/>
   </section>)}
   <div class="wb-modal-actions">
    <button type="button" class="wb-primary" onClick={()=>this.close()}>{msg(this.locale,'shortcutsModalClose')}</button>
   </div>
  </>);
 }
 protected override dispose(){
  const target=this.returnFocus;this.returnFocus=undefined;
  if(target?.isConnected)target.focus();
 }
}

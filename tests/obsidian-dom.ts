import { vi } from 'vitest';

export class FuzzySuggestModal {}
export const setIcon=vi.fn();
export const setTooltip=vi.fn();
export class Modal {
 modalEl=document.createElement('div');
 titleEl=document.createElement('div');
 contentEl=document.createElement('div');
 onOpen(){}
 onClose(){}
 open(){this.modalEl.append(this.titleEl,this.contentEl);document.body.append(this.modalEl);this.onOpen();}
 close(){this.onClose();this.modalEl.remove();}
}
export const Platform={isMobile:false,isMacOS:false};
export class Component {
 load=vi.fn();
 unload=vi.fn();
}

import { vi } from 'vitest';

export class FuzzySuggestModal {}
export const setIcon=vi.fn();
export const setTooltip=vi.fn();
export class Modal {
 hasInitialInputFocus=true;
 modalEl=document.createElement('div');
 titleEl=document.createElement('div');
 contentEl=document.createElement('div');
 onOpen(){}
 onClose(){}
 open(){this.modalEl.append(this.titleEl,this.contentEl);document.body.append(this.modalEl);this.onOpen();}
 close(){this.onClose();this.modalEl.remove();}
}
export const Platform={isMobile:false,isMacOS:false};
export class Scope {}
export const backStack:PopoverSuggest[]=[];
export class PopoverSuggest {
 scope={keys:[] as unknown[],unregister:vi.fn()};
 constructor(public app:unknown){}
 open(){backStack.push(this);}
 close(){const i=backStack.lastIndexOf(this);if(i>=0)backStack.splice(i,1);}
 onHistoryBack(){this.close();}
}
export class Component {
 load=vi.fn();
 unload=vi.fn();
}

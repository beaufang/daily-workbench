import { Menu, Notice, Platform, setIcon } from 'obsidian';
export const modKey=()=>Platform.isMacOS?'Cmd':'Ctrl';
export const node=<K extends keyof HTMLElementTagNameMap>(tag:K,parent:HTMLElement,className='',text='')=>{const el=parent.createEl(tag);el.className=className;el.textContent=text;return el;};
let accessibleNameId=0;
export const nextAccessibleNameId=()=>'wb-accessible-name-'+(++accessibleNameId);
const documentIds=new WeakMap<Document,number>();
let nextDocumentId=0;
export function docId(doc:Document):number{
 let id=documentIds.get(doc);
 if(!id){id=++nextDocumentId;documentIds.set(doc,id);}
 return id;
}
export function accessibleName(el:HTMLElement,text:string){
 const label=el.ownerDocument.defaultView!.createSpan();
 label.hidden=true;label.id=nextAccessibleNameId();label.textContent=text;
 el.before(label);el.setAttribute('aria-labelledby',label.id);
}
export function isNodeTarget(target:unknown):target is Node {
 return !!target&&typeof (target as Node).instanceOf==='function'&&(target as Node).instanceOf(Node);
}
export function runAction(action:()=>unknown){try{void Promise.resolve(action()).catch(error=>new Notice(errorText(error)));}catch(error){new Notice(errorText(error));}}
export function button(parent:HTMLElement,text:string,action:()=>unknown,className=''){const el=node('button',parent,className,text);el.type='button';el.addEventListener('click',()=>runAction(action));return el;}
export function icon(parent:HTMLElement,name:string){const el=node('span',parent,'wb-icon');el.setAttribute('aria-hidden','true');setIcon(el,name);return el;}
export function syncExpandButton(el:HTMLButtonElement,expanded:boolean){el.replaceChildren();icon(el,expanded?'minimize-2':'maximize-2');const label=expanded?'收起编辑':'展开编辑';el.setAttribute('aria-expanded',String(expanded));el.setAttribute('aria-label',label);}
export function errorText(error:unknown){return error instanceof Error?error.message:'操作失败，请检查来源后重试';}
export function recoveryNotice(parent:HTMLElement,message:string,options:{stale?:boolean;retry:()=>unknown;settings?:()=>unknown}){
 const panel=node('div',parent,'wb-recovery'+(options.stale?' is-stale':''));
 const copy=node('div',panel,'wb-recovery-copy');node('p',copy,'wb-warning',message);
 if(options.stale)node('p',copy,'wb-hint','以下是上次成功读取的内容，可能不完整。');
 const actions=node('div',panel,'wb-recovery-actions');button(actions,'重新读取',options.retry,'wb-text-button');
 if(options.settings)button(actions,'设置来源',options.settings,'wb-text-button');
 return panel;
}
export function showMenuAt(anchor:HTMLElement,menu:Menu,event?:MouseEvent){
 if(event){menu.showAtMouseEvent(event);return;}
 const rect=anchor.getBoundingClientRect();
 menu.showAtPosition({x:rect.left,y:rect.bottom+4},anchor.ownerDocument);
}
export async function copyText(text:string){try{await navigator.clipboard.writeText(text);return true;}catch{return false;}}
export function staleItems<T extends {items:{path:string}[]}>(snapshot:T|undefined,cache:T|undefined,error:string,allowed:(path:string)=>boolean):{snapshot:T|undefined;stale:boolean}{
 if(snapshot||!error||!cache)return {snapshot,stale:false};
 return {snapshot:{...cache,items:cache.items.filter(row=>allowed(row.path))},stale:true};
}
export function statusStrip(parent:HTMLElement,initial:string,dismissAction:()=>unknown,label:string){
 const status=node('div',parent,'wb-status');
 const text=node('span',status,'wb-status-text',initial);
 const dismiss=button(status,'关闭',dismissAction,'wb-text-button wb-feedback-dismiss');
 dismiss.setAttribute('aria-label',label);
 return {status,text,dismiss};
}
export function ringStep(index:number,forward:boolean,length:number){return (index+(forward?1:length-1))%length;}
export function modalGate(parent:HTMLElement,text:string,abandon:()=>unknown,keep:()=>unknown,beforeSelector?:string){
 const strip=node('div',parent,'wb-gate wb-modal-gate');
 strip.setAttribute('role','group');strip.setAttribute('aria-label',text);
 node('span',strip,'wb-gate-text',text);
 button(strip,'放弃修改',abandon,'wb-text-button wb-gate-confirm');
 const keepButton=button(strip,'继续编辑',keep,'wb-text-button');
 if(beforeSelector)parent.querySelector<HTMLElement>(beforeSelector)?.before(strip);
 keepButton.focus();
 return strip;
}
export function neighborKey(order:string[],current:string){const index=order.indexOf(current);return index<0?undefined:order[index+1]??order[index-1];}
export function shortcutHint(parent:HTMLElement){node('span',parent,'wb-kbd-hint',modKey()+' + Enter 保存');}

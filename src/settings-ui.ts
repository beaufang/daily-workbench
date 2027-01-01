import type HomePlugin from './main';

export class SettingsEditor {
 readonly drafts=new Map<string,string>();
 readonly openFolds=new Set<string>();
 busy=false;
 redrawing=false;
 message:string;
 failed=false;
 private tail:Promise<void>=Promise.resolve();
 private pending=0;
 constructor(readonly root:HTMLElement,readonly plugin:HomePlugin,readonly display:()=>void){this.message=plugin.t('settingsDefaultHint');}
 draft(key:string,value:string){return this.drafts.get(key)??value;}
 redraw(focus?:string){
  const active=this.root.ownerDocument.activeElement as HTMLInputElement|null;
  const key=focus??active?.dataset.wbSetting;
  const selection=active?.tagName==='INPUT'||active?.tagName==='TEXTAREA'?[active.selectionStart,active.selectionEnd]:undefined;
  const scrolls:{el:HTMLElement;top:number}[]=[];
  for(let el:HTMLElement|null=this.root;el;el=el.parentElement)scrolls.push({el,top:el.scrollTop});
  this.redrawing=true;
  try{this.display();}finally{this.redrawing=false;}
  const target=key?Array.from(this.root.querySelectorAll<HTMLElement>('[data-wb-setting]')).find(el=>el.dataset.wbSetting===key):undefined;
  target?.focus({preventScroll:true});
  if(selection&&target&&(target.tagName==='INPUT'||target.tagName==='TEXTAREA'))try{(target as HTMLInputElement).setSelectionRange(selection[0],selection[1]);}catch{void 0;}
  for(const {el,top} of scrolls)el.scrollTop=top;
 }
 async commit(change:()=>()=>void,done?:()=>void,focus?:string){
  await this.save(async()=>{
   let undo:(()=>void)|undefined;
   try{undo=change();await this.plugin.save();done?.();}
   catch(error){undo?.();this.plugin.reconcileIndex();this.plugin.refresh();throw error;}
  },focus);
 }
 async save(write:()=>Promise<void>,focus?:string){
  this.pending++;
  this.busy=true;this.failed=false;this.message=this.plugin.t('settingsSaving');this.feedback();
  const next=this.tail.catch(()=>undefined).then(async()=>{
   this.busy=true;this.failed=false;this.message=this.plugin.t('settingsSaving');this.feedback();
   try{await write();this.message=this.plugin.t('settingsSaved');}
   catch{this.failed=true;this.message=this.plugin.t('settingsSaveFailed');}
   finally{
    this.pending=Math.max(0,this.pending-1);
    if(!this.pending)this.busy=false;
    this.redraw(focus);
   }
  });
  this.tail=next;
  return next;
 }
 feedback(){
  const status=this.root.querySelector<HTMLElement>('.wb-settings-feedback');
  if(status){status.textContent=this.message;status.classList.toggle('is-error',this.failed);}
  this.root.setAttribute('aria-busy',String(this.busy));
  if(this.busy)for(const el of Array.from(this.root.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement|HTMLTextAreaElement>('input,button,select,textarea')))el.disabled=true;
  if(this.busy)for(const el of Array.from(this.root.querySelectorAll<HTMLElement>('.checkbox-container'))){el.setAttribute('aria-disabled','true');el.tabIndex=-1;}
 }
}
const editors=new WeakMap<HTMLElement,SettingsEditor>();
export function settingsEditor(root:HTMLElement,plugin:HomePlugin,display:()=>void){
 let editor=editors.get(root);if(!editor||editor.plugin!==plugin){editor=new SettingsEditor(root,plugin,display);editors.set(root,editor);}return editor;
}
export function settingsKey(el:HTMLElement,key:string,label?:string){el.dataset.wbSetting=key;if(label)el.setAttribute('aria-label',label);}
export function settingsError(parent:HTMLElement){const el=parent.createDiv({cls:'wb-settings-error'});el.setAttribute('role','status');el.setAttribute('aria-live','polite');return el;}

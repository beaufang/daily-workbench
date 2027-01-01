import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { bindRecordPrivacy, maskPrivacyToast } from '../src/view/record-privacy';

function mockHostElement(active?:{blurred:boolean;matchesSelector:string}){
 const classes=new Set<string>();
 const listeners=new Map<string,Set<(event:KeyboardEvent)=>void>>();
 let activeNode:unknown=null;
 const el={
  classList:{
   toggle(name:string,force?:boolean){
    if(force===undefined){if(classes.has(name))classes.delete(name);else classes.add(name);return classes.has(name);}
    if(force)classes.add(name);else classes.delete(name);
    return force;
   },
   contains(name:string){return classes.has(name);},
  },
  contains(node:unknown){return !!node&&node===activeNode;},
  addEventListener(type:string,fn:(event:KeyboardEvent)=>void){
   const set=listeners.get(type)??new Set();
   set.add(fn);listeners.set(type,set);
  },
  removeEventListener(type:string,fn:(event:KeyboardEvent)=>void){
   listeners.get(type)?.delete(fn);
  },
  ownerDocument:{
   get activeElement(){return activeNode;}
  },
 };
 if(active){
  activeNode={
   closest(selector:string){return selector.split(',').some(part=>part.trim()===active.matchesSelector)?activeNode:null;},
   blur(){active.blurred=true;},
  };
 }
 return {
  el:el as unknown as HTMLElement,
  classes,
  dispatchKey(event:Partial<KeyboardEvent>){
   const ev={preventDefault:vi.fn(),stopPropagation:vi.fn(),isComposing:false,altKey:false,ctrlKey:false,metaKey:false,key:'',...event} as unknown as KeyboardEvent;
   for(const fn of listeners.get('keydown')??[])fn(ev);
   return ev;
  },
 };
}

describe('记录隐私模式绑定与吐司脱敏',()=>{
 it('syncs class, blurs focused record input, handles Alt+P, and cleans up',()=>{
  const listeners=new Set<(enabled:boolean)=>void>();
  let recordPrivacy=true;
  const host={
   get recordPrivacy(){return recordPrivacy;},
   onRecordPrivacy(fn:(enabled:boolean)=>void){listeners.add(fn);return ()=>listeners.delete(fn);},
   setRecordPrivacy:vi.fn((next:boolean)=>{
    recordPrivacy=next;
    for(const fn of listeners)fn(next);
   }),
  };
  const focusState={blurred:false,matchesSelector:'.wb-capture-input'};
  const modal=mockHostElement();
  const content=mockHostElement(focusState);
  const unbind=bindRecordPrivacy(host,[modal.el,content.el]);
  expect(modal.classes.has('is-record-privacy')).toBe(true);
  expect(content.classes.has('is-record-privacy')).toBe(true);
  expect(focusState.blurred).toBe(true);

  const ignored=modal.dispatchKey({altKey:true,ctrlKey:true,key:'p'});
  expect(host.setRecordPrivacy).not.toHaveBeenCalled();
  expect(ignored.preventDefault).not.toHaveBeenCalled();

  const toggled=modal.dispatchKey({altKey:true,key:'p'});
  expect(host.setRecordPrivacy).toHaveBeenCalledWith(false);
  expect(toggled.preventDefault).toHaveBeenCalledTimes(1);
  expect(modal.classes.has('is-record-privacy')).toBe(false);

  focusState.blurred=false;
  host.setRecordPrivacy(true);
  expect(modal.classes.has('is-record-privacy')).toBe(true);
  expect(focusState.blurred).toBe(true);

  unbind();
  expect(listeners.size).toBe(0);
  modal.dispatchKey({altKey:true,key:'p'});
  expect(host.setRecordPrivacy).toHaveBeenCalledTimes(2);
 });

 it('masks record distillation and filter notice paths without touching task toasts',()=>{
  expect(maskPrivacyToast('已沉淀到 Notes/隐秘想法')).toBe('已沉淀到笔记');
  expect(maskPrivacyToast('已汇总沉淀到 Notes/周复盘')).toBe('已汇总沉淀到笔记');
  expect(maskPrivacyToast('已合成到 Notes/周复盘')).toBe('已合成笔记');
  expect(maskPrivacyToast('已保存筛选器「重要思考」')).toBe('已保存筛选器');
  expect(maskPrivacyToast('已删除筛选器「重要思考」')).toBe('已删除筛选器');
  expect(maskPrivacyToast('已创建到「工作」：写周报')).toBe('已创建到「工作」：写周报');
 });

 it('keeps all record overlays wired while leaving tasks and goals strictly exempt',()=>{
  const root=process.cwd();
  const privacyTargets=[
   'src/features/capture.tsx',
   'src/view/modals/record-distill.tsx',
   'src/view/modals/agent-drafts.tsx',
   'src/view/modals/record-edit.tsx',
   'src/view/modals/annotate.tsx',
   'src/view/modals/record-review.tsx',
   'src/view/modals/daily-review.tsx',
   'src/view/record-topic-menu.tsx',
  ];
  for(const rel of privacyTargets){
   const source=readFileSync(join(root,rel),'utf8');
   expect(source).toMatch(/bindRecordPrivacy|onRecordPrivacy/);
  }
  const css=readFileSync(join(root,'styles/95-record-studio-privacy.css'),'utf8');
  expect(css).not.toMatch(/\.wb-col-tasks|\.wb-goal/);
  expect(css).toContain('.wb-capture-modal.is-record-privacy');
  expect(css).toContain('.wb-distill-modal.is-record-privacy');
  expect(css).toContain('.wb-agent-record.is-record-privacy');
  expect(css).toContain('.wb-topics-popup.is-record-privacy');
  expect(css).toContain('.wb-record-search:not(:placeholder-shown):not(:focus)');
  expect(css).toContain('.wb-col-records .wb-filter-chip');
  expect(css).toContain('select.wb-review-select:not(:focus)');
  expect(css).not.toContain('.wb-record:is(:hover,:focus-within)');
  expect(css).not.toContain('.wb-review-card:is(:hover,:focus-within)');
 });

 it('blurs focused record search and distill inputs when privacy activates',()=>{
  const listeners=new Set<(enabled:boolean)=>void>();
  const host={
   recordPrivacy:true,
   onRecordPrivacy(fn:(enabled:boolean)=>void){listeners.add(fn);return ()=>listeners.delete(fn);},
   setRecordPrivacy:vi.fn(),
  };
  for(const matchesSelector of ['.wb-record-search','.wb-distill-modal .wb-field input']){
   const focusState={blurred:false,matchesSelector};
   const pane=mockHostElement(focusState);
   const unbind=bindRecordPrivacy(host,[pane.el]);
   expect(focusState.blurred).toBe(true);
   unbind();
  }
 });
});

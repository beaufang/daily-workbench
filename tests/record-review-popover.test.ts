// @vitest-environment jsdom
import { h, render } from 'preact';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type HomePlugin from '../src/main';
import { msg, type MessageKey } from '../src/i18n';
import type { RecordEntry } from '../src/record-service';
import type { NoteAnnotation } from '../src/note-annotations';
import { RecordTopicsPopover, type TopicsHost } from '../src/view/record-topic-menu';
import { RecordReviewModal } from '../src/view/modals/record-review';
import { AnnotationRangeModal } from '../src/view/modals/annotation-range';
import { ShortcutsModal } from '../src/view/modals/shortcuts';
import { RecordRefCard, TaskHoverCard } from '../src/view/hover-card';
import type { WorkbenchRecord } from '../src/workbench/parse';

vi.mock('obsidian',async()=>{
 const base=await vi.importActual<typeof import('./obsidian-dom')>('./obsidian-dom');
 return {
  ...base,
  AbstractInputSuggest:class{},
  TFile:class{},
  Notice:class{},
  Menu:class{items:unknown[]=[];addItem(fn:(item:unknown)=>void){const item={setTitle(){return this;},setIcon(){return this;},onClick(){return this;}};fn(item);this.items.push(item);return this;}addSeparator(){return this;}showAtPosition(){}showAtMouseEvent(){}},
  MarkdownRenderer:{render:async(_app:unknown,md:string,el:HTMLElement)=>{el.textContent=md;}},
 };
});

const q=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>scope.querySelector<T>(selector)!;
const qa=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>Array.from(scope.querySelectorAll<T>(selector));
const entry=(path:string,date:string,text:string):RecordEntry=>({path,date,time:'09:00',heading:'09:00',text,line:3,lastLine:3,version:'v1'});
const emptyFacets=()=>({annotation:0,annKinds:{quote:0,question:0,disagree:0,action:0,none:0},reply:0,quote:0,attachment:0,task:0,taskOpen:0,distilled:0,undistilled:0});

beforeAll(()=>{
 Object.defineProperty(Node.prototype,'instanceOf',{configurable:true,value(this:unknown,ctor:new(...args:never[])=>unknown){return this instanceof ctor;}});
 Object.defineProperty(HTMLElement.prototype,'createEl',{configurable:true,writable:true,value(this:HTMLElement,tag:string){const child=this.ownerDocument.createElement(tag);this.append(child);return child;}});
 Object.defineProperty(HTMLElement.prototype,'createDiv',{configurable:true,writable:true,value(this:HTMLElement,cls?:string){const child=this.ownerDocument.createElement('div');if(cls)child.className=cls;this.append(child);return child;}});
 Object.defineProperty(HTMLElement.prototype,'showPopover',{configurable:true,writable:true,value(){}});
 Object.defineProperty(window,'createDiv',{configurable:true,writable:true,value(cls?:string){const d=document.createElement('div');if(cls)d.className=cls;return d;}});
 if(typeof ResizeObserver==='undefined'){
  Object.defineProperty(globalThis,'ResizeObserver',{configurable:true,value:class{observe(){}disconnect(){}}});
 }
});
afterEach(()=>{document.body.replaceChildren();vi.useRealTimers();vi.clearAllMocks();});

describe('record topics popover',()=>{
 it('filters with IME guard, saves and confirms delete inline, and cleans up privacy listeners',async()=>{
  const listeners=new Set<(enabled:boolean)=>void>();
  let tags:string[]=[];
  let rejectSave!:(err:Error)=>void;
  const savedFilters=[{name:'已有',text:'',tags:['#阅读'],range:'all' as const}];
  const plugin={
   t:(key:MessageKey)=>msg('zh',key),resolvedLocale:()=>'zh',recordPrivacy:false,
   onRecordPrivacy:(fn:(enabled:boolean)=>void)=>{listeners.add(fn);return ()=>listeners.delete(fn);},
   setRecordPrivacy:vi.fn(),
   settings:{savedRecordFilters:savedFilters},
   data:{allowed:()=>true,ensureLinkCandidates:async()=>{},treeVersion:1,policyVersion:1,hasLinkCandidates:()=>false,resolveLink:(t:string)=>({path:t+'.md'})},
  } as unknown as HomePlugin;
  const root=document.body.appendChild(document.createElement('div'));
  const anchor=root.appendChild(document.createElement('button'));
  anchor.dataset.wbFocus='records-topics';
  const rows=[entry('D/2026-12-15.md','2026-12-15','读 [[笔记A]] #阅读'),entry('D/2026-12-14.md','2026-12-14','写代码 #开发 https://example.com')];
  const save=vi.fn(()=>new Promise<void>((_,reject)=>{rejectSave=reject;}));
  const remove=vi.fn(async(name:string)=>{const idx=savedFilters.findIndex(f=>f.name===name);if(idx>=0)savedFilters.splice(idx,1);});
  const host:TopicsHost={
   getTags:()=>tags,getNote:()=>undefined,getStarred:()=>false,getLink:()=>undefined,
   getKind:()=>undefined,getAnnKind:()=>undefined,getDistill:()=>undefined,getFacets:emptyFacets,
   tagSelected:tag=>{tags=tags.includes(tag)?tags.filter(t=>t!==tag):[...tags,tag];},
   noteSelected:vi.fn(),starredToggled:vi.fn(),linkSelected:vi.fn(),kindSelected:vi.fn(),annKindSelected:vi.fn(),distillSelected:vi.fn(),filterSelected:vi.fn(),save,remove,
  };
  const popover=new RecordTopicsPopover(plugin,root);
  await popover.toggle(anchor,rows,host);
  expect(popover.open).toBe(true);
  expect(listeners.size).toBe(1);
  const search=q<HTMLInputElement>('.wb-topics-search');
  search.dispatchEvent(new Event('compositionstart',{bubbles:true}));
  search.value='开发';search.dispatchEvent(new Event('input',{bubbles:true}));
  expect(qa('[data-wb-topic-key^="tag:"]')).toHaveLength(2);
  search.dispatchEvent(new Event('compositionend',{bubbles:true}));
  expect(qa('[data-wb-topic-key^="tag:"]')).toHaveLength(1);
  q('.wb-topics-search-clear').click();
  expect(qa('[data-wb-topic-key^="tag:"]')).toHaveLength(2);
  q('.wb-topics-save').click();
  const saveInput=q<HTMLInputElement>('.wb-topics-save-input');
  saveInput.value='  每周  ';saveInput.dispatchEvent(new Event('input',{bubbles:true}));
  q('.wb-topics-save-ok').click();q('.wb-topics-save-ok').click();
  expect(save).toHaveBeenCalledExactlyOnceWith('每周');
  rejectSave(new Error('同名'));
  await vi.waitFor(()=>expect(q('.wb-form-status').textContent).toBe('同名'));
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  expect(q('.wb-topics-save-form')).toBeNull();
  q('.wb-topic-filter-del').click();
  expect(q('.wb-topic-confirm-text').textContent).toContain('已有');
  q('.wb-batch-danger').click();
  await vi.waitFor(()=>expect(remove).toHaveBeenCalledExactlyOnceWith('已有'));
  popover.close(true);
  expect(popover.open).toBe(false);
  expect(listeners.size).toBe(0);
  expect(document.activeElement).toBe(anchor);
 });

 it('keeps phone popover above floating navbar and clamps maxHeight when space is tight',async()=>{
  const prevH=window.innerHeight;
  Object.defineProperty(window,'innerHeight',{configurable:true,value:844});
  document.body.classList.add('is-phone','is-floating-nav');
  const nav=document.body.appendChild(document.createElement('div'));
  nav.className='mobile-navbar';
  nav.getClientRects=()=>({length:1} as DOMRectList);
  nav.getBoundingClientRect=()=>({top:760,bottom:812,left:38,right:354,width:316,height:52,x:38,y:760,toJSON(){return this;}});
  const plugin={
   t:(key:MessageKey)=>msg('zh',key),resolvedLocale:()=>'zh',recordPrivacy:false,
   onRecordPrivacy:()=>()=>{},setRecordPrivacy:vi.fn(),settings:{savedRecordFilters:[]},
   data:{allowed:()=>true,ensureLinkCandidates:async()=>{},treeVersion:1,policyVersion:1,hasLinkCandidates:()=>false,resolveLink:(t:string)=>({path:t+'.md'})},
  } as unknown as HomePlugin;
  const root=document.body.appendChild(document.createElement('div'));
  const anchor=root.appendChild(document.createElement('button'));
  anchor.dataset.wbFocus='records-topics';
  anchor.getBoundingClientRect=()=>({top:340,bottom:386,left:274,right:320,width:46,height:46,x:274,y:340,toJSON(){return this;}});
  const host:TopicsHost={
   getTags:()=>[],getNote:()=>undefined,getStarred:()=>false,getLink:()=>undefined,
   getKind:()=>undefined,getAnnKind:()=>undefined,getDistill:()=>undefined,getFacets:emptyFacets,
   tagSelected:vi.fn(),noteSelected:vi.fn(),starredToggled:vi.fn(),linkSelected:vi.fn(),kindSelected:vi.fn(),annKindSelected:vi.fn(),distillSelected:vi.fn(),filterSelected:vi.fn(),
   save:vi.fn(async()=>{}),remove:vi.fn(async()=>{}),
  };
  const popover=new RecordTopicsPopover(plugin,root);
  try{
   await popover.toggle(anchor,[entry('D/2026-12-15.md','2026-12-15','内容 #标签')],host);
   const popup=q('.wb-topics-popup');
   expect(parseFloat(popup.style.maxHeight)).toBeLessThanOrEqual(358);
   expect(parseFloat(popup.style.top)+parseFloat(popup.style.maxHeight)).toBeLessThanOrEqual(752);
   popover.close(false);
  }finally{
   document.body.classList.remove('is-phone','is-floating-nav');
   Object.defineProperty(window,'innerHeight',{configurable:true,value:prevH});
  }
 });

 it('registers onto Obsidian history back stack on mobile and closes on back',async()=>{
  const { backStack } = await import('./obsidian-dom');
  backStack.length=0;
  document.body.classList.add('is-mobile','is-phone');
  const plugin={
   app:{},t:(key:MessageKey)=>msg('zh',key),resolvedLocale:()=>'zh',recordPrivacy:false,
   onRecordPrivacy:()=>()=>{},setRecordPrivacy:vi.fn(),settings:{savedRecordFilters:[]},
   data:{allowed:()=>true,ensureLinkCandidates:async()=>{},treeVersion:1,policyVersion:1,hasLinkCandidates:()=>false,resolveLink:(t:string)=>({path:t+'.md'})},
  } as unknown as HomePlugin;
  const root=document.body.appendChild(document.createElement('div'));
  const anchor=root.appendChild(document.createElement('button'));
  anchor.dataset.wbFocus='records-topics';
  const host:TopicsHost={
   getTags:()=>[],getNote:()=>undefined,getStarred:()=>false,getLink:()=>undefined,
   getKind:()=>undefined,getAnnKind:()=>undefined,getDistill:()=>undefined,getFacets:emptyFacets,
   tagSelected:vi.fn(),noteSelected:vi.fn(),starredToggled:vi.fn(),linkSelected:vi.fn(),kindSelected:vi.fn(),annKindSelected:vi.fn(),distillSelected:vi.fn(),filterSelected:vi.fn(),
   save:vi.fn(async()=>{}),remove:vi.fn(async()=>{}),
  };
  const popover=new RecordTopicsPopover(plugin,root);
  try{
   await popover.toggle(anchor,[entry('D/2026-12-15.md','2026-12-15','内容 #标签')],host);
   expect(popover.open).toBe(true);
   expect(backStack).toHaveLength(1);
   backStack.at(-1)!.onHistoryBack();
   expect(popover.open).toBe(false);
   expect(backStack).toHaveLength(0);
   await popover.toggle(anchor,[entry('D/2026-12-15.md','2026-12-15','内容 #标签')],host);
   expect(backStack).toHaveLength(1);
   popover.close(false);
   expect(backStack).toHaveLength(0);
  }finally{
   document.body.classList.remove('is-mobile','is-phone');
   backStack.length=0;
  }
 });
});

describe('record review modal',()=>{
 it('renders random review cards, promotes once with undo and aborts highlights on tab switch',async()=>{
  const listeners=new Set<(enabled:boolean)=>void>();
  const rows=[entry('D/2026-10-01.md','2026-10-01','一条历史记录 #复盘')];
  const plugin={
   app:{},t:(key:MessageKey)=>msg('zh',key),resolvedLocale:()=>'zh',recordPrivacy:false,
   onRecordPrivacy:(fn:(enabled:boolean)=>void)=>{listeners.add(fn);return ()=>listeners.delete(fn);},
   setRecordPrivacy:vi.fn(),openTarget:vi.fn(),openSettings:vi.fn(),
   settings:{reviewVaultFolders:['Notes'],reviewFrontmatter:{enabled:false,property:'wb-status',pendingValues:['todo'],doneValue:'done',deferProperty:''}},
   capture:{environment:{now:()=>new Date(2026,11,15)}},
   records:{snapshot:async()=>({items:rows,failures:0})},
   data:{allowed:()=>true,hasLinkCandidates:()=>true,ensureLinkCandidates:async()=>{},sanitize:(text:string)=>({text}),list:async()=>[],read:async()=>''},
  } as unknown as HomePlugin;
  const promote=vi.fn(async()=>true);
  const undo=vi.fn(async()=>{});
  const closed=vi.fn();
  const modal=new RecordReviewModal(plugin,{annotate:vi.fn(),promote,reveal:vi.fn(),undo,closed},'random');
  modal.open();
  await vi.waitFor(()=>expect(qa('.wb-review-card')).toHaveLength(1));
  const promoteBtn=qa<HTMLButtonElement>('.wb-review-card-foot button')[1];
  promoteBtn.click();promoteBtn.click();
  await vi.waitFor(()=>expect(promoteBtn.disabled).toBe(true));
  expect(promote).toHaveBeenCalledTimes(1);
  q('[data-wb-focus="review-undo"]').click();
  await vi.waitFor(()=>expect(undo).toHaveBeenCalledTimes(1));
  await vi.waitFor(()=>expect(qa<HTMLButtonElement>('.wb-review-card-foot button')[1].disabled).toBe(false));
  q('[data-wb-focus="review-mode-highlights"]').click();
  q('[data-wb-focus="review-mode-history"]').click();
  expect(q('[data-wb-focus="review-mode-history"]').getAttribute('aria-pressed')).toBe('true');
  modal.close();
  expect(closed).toHaveBeenCalledOnce();
  expect(listeners.size).toBe(0);
 });

 it('falls back to all history when no logs are older than 30 days',async()=>{
  const rows=[entry('D/2026-12-10.md','2026-12-10','近一周的记录 #新用户')];
  const plugin={
   app:{},t:(key:MessageKey)=>msg('zh',key),resolvedLocale:()=>'zh',recordPrivacy:false,
   onRecordPrivacy:()=>()=>{},setRecordPrivacy:vi.fn(),openTarget:vi.fn(),openSettings:vi.fn(),
   settings:{reviewVaultFolders:[],reviewFrontmatter:{enabled:false,property:'wb-status',pendingValues:['todo'],doneValue:'done',deferProperty:''}},
   capture:{environment:{now:()=>new Date(2026,11,15)}},
   records:{snapshot:async()=>({items:rows,failures:0})},
   data:{allowed:()=>true,hasLinkCandidates:()=>true,ensureLinkCandidates:async()=>{},sanitize:(text:string)=>({text}),list:async()=>[],read:async()=>''},
  } as unknown as HomePlugin;
  const modal=new RecordReviewModal(plugin,{annotate:vi.fn(),promote:vi.fn(async()=>true),reveal:vi.fn(),closed:vi.fn()},'random');
  modal.open();
  await vi.waitFor(()=>expect(qa('.wb-review-card')).toHaveLength(1));
  expect(q('.wb-review-note').textContent).toBe(msg('zh','reviewRandomFallback'));
  modal.close();
 });
});

describe('annotation range, shortcuts and hover cards',()=>{
 it('steps range bounds and saves adjusted annotation range',async()=>{
  const adjustAnnotation=vi.fn(async()=>{});
  const plugin={
   app:{},recordPrivacy:false,onRecordPrivacy:()=>()=>{},refresh:vi.fn(),
   data:{read:async()=>'第一句话。第二句话很有启发。第三句话。'},
   records:{adjustAnnotation},
  } as unknown as HomePlugin;
  const ann={notePath:'Notes/read.md',quote:'第二句话',row:entry('D/2026-12-15.md','2026-12-15','> 第二句话')} as unknown as NoteAnnotation;
  const modal=new AnnotationRangeModal(plugin,ann);
  modal.open();
  await vi.waitFor(()=>expect(q('.wb-range-paper mark').textContent).toBe('第二句话'));
  const saveBtn=q<HTMLButtonElement>('.wb-modal-actions .wb-primary');
  expect(saveBtn.disabled).toBe(true);
  q('[aria-label="终点后移一字"]').click();
  expect(q('.wb-range-paper mark').textContent).toBe('第二句话很');
  expect(saveBtn.disabled).toBe(false);
  saveBtn.click();
  await vi.waitFor(()=>expect(adjustAnnotation).toHaveBeenCalledOnce());
 });

 it('opens and closes shortcuts modal restoring focus and cleans up hover cards',()=>{
  vi.useFakeTimers();
  const trigger=document.body.appendChild(document.createElement('button'));
  trigger.focus();
  const shortcuts=new ShortcutsModal({} as never,'zh');
  shortcuts.open();
  expect(qa('.wb-shortcut-group').length).toBeGreaterThan(0);
  shortcuts.close();
  expect(document.activeElement).toBe(trigger);

  const mount=document.body.appendChild(document.createElement('div'));
  const target=mount.appendChild(document.createElement('button'));
  const plugin={
   recordPrivacy:false,onRecordPrivacy:()=>()=>{},resolvedLocale:()=>'zh',
   t:(key:MessageKey)=>msg('zh',key),data:{allowed:()=>true},openTarget:vi.fn(),
  } as unknown as HomePlugin;
  const refCard=new RecordRefCard(plugin,mount);
  render(h('span',refCard.events(entry('D/2026-12-15.md','2026-12-15','测试内容'),'12-15 09:00')),target);
  target.firstElementChild!.dispatchEvent(new MouseEvent('mouseenter'));
  vi.advanceTimersByTime(500);
  expect(q('.wb-hover-card.is-open',mount).textContent).toContain('测试内容');
  render(null,target);refCard.dispose();
  expect(mount.querySelector('.wb-hover-card')).toBeNull();

  const ac=new AbortController();
  const taskCard=new TaskHoverCard(plugin,mount);
  taskCard.bind(target,ac.signal,{path:'D/2026-12-15.md',line:1,spentMinutes:0,children:[],note:'备注'} as unknown as WorkbenchRecord,'任务A');
  target.dispatchEvent(new MouseEvent('mouseenter'));
  vi.advanceTimersByTime(500);
  expect(q('.wb-hover-card.is-open',mount).textContent).toContain('任务A');
  taskCard.dispose();
  ac.abort();
  expect(mount.querySelector('.wb-hover-card')).toBeNull();
 });
});

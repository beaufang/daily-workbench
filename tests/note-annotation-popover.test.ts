// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type HomePlugin from '../src/main';
import { msg, type MessageKey } from '../src/i18n';
import type { NoteAnnotation } from '../src/note-annotations';
import { NoteAnnotationPopover } from '../src/view/note-annotation-popover';

vi.mock('obsidian',async()=>{
 const base=await vi.importActual<typeof import('./obsidian-dom')>('./obsidian-dom');
 return {
  ...base,
  Platform:{isMobile:false,isPhone:false,isMacOS:false},
  Notice:class{},
  AbstractInputSuggest:class{},
  TFile:class{},
  MarkdownRenderer:{render:async(_app:unknown,md:string,el:HTMLElement)=>{const p=el.ownerDocument.createElement('strong');p.textContent=md;el.append(p);}},
 };
});

const q=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>scope.querySelector<T>(selector)!;
const qa=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>Array.from(scope.querySelectorAll<T>(selector));

const ann=(line:number,quote:string,comment:string,kind?:NoteAnnotation['kind']):NoteAnnotation=>({
 row:{path:'Daily/2026-12-15.md',date:'2026-12-15',time:'10:0'+line+':00',heading:'10:0'+line+':00',text:comment,line,lastLine:line,version:'v1'},
 rawLink:'Article#核心观点',
 notePath:'Notes/Article.md',
 heading:'核心观点',
 quote,
 comment,
 kind,
});

beforeAll(()=>{
 Object.defineProperty(HTMLElement.prototype,'addClass',{configurable:true,value(cls:string){this.classList.add(cls);}});
 Object.defineProperty(Node.prototype,'instanceOf',{configurable:true,value(this:unknown,ctor:new(...args:never[])=>unknown){return this instanceof ctor;}});
 Object.defineProperty(window,'createDiv',{configurable:true,writable:true,value(cls?:string){const d=document.createElement('div');if(cls)d.className=cls;return d;}});
});
afterEach(()=>{document.body.replaceChildren();vi.useRealTimers();vi.clearAllMocks();});

describe('note annotation popover',()=>{
 it('renders multi-item annotations with markdown, syncs privacy, closes on Escape, and stays closed after dispose',async()=>{
  const listeners=new Set<(enabled:boolean)=>void>();
  let recordPrivacy=false;
  const revealHome=vi.fn();
  const plugin={
   app:{},
   t:(key:MessageKey)=>msg('zh',key),
   get recordPrivacy(){return recordPrivacy;},
   onRecordPrivacy:(fn:(enabled:boolean)=>void)=>{listeners.add(fn);return ()=>listeners.delete(fn);},
   data:{allowed:()=>true,hasLinkCandidates:()=>true,ensureLinkCandidates:async()=>{},resolveInteractiveLink:()=>null},
   revealAnnotationInHome:revealHome,
   revealAnnotationInSidebar:vi.fn(),
   openTarget:vi.fn(async()=>{}),
   openOrCreateLink:vi.fn(async()=>{}),
   adjustAnnotation:vi.fn(),
  } as unknown as HomePlugin;

  const list=[ann(1,'第一段引文','第一条想法','quote'),ann(2,'第二段引文','','question')];
  const popover=new NoteAnnotationPopover(plugin,()=>list);
  const anchor=document.body.appendChild(document.createElement('span'));
  anchor.className='wb-note-ann-mark';

  popover.toggle(anchor,'Notes/Article.md',['Daily/2026-12-15.md#1','Daily/2026-12-15.md#2']);
  await vi.waitFor(()=>expect(popover.visible()).toBe(true));

  const card=q('.wb-ann-popover');
  expect(q('.wb-ann-popover-comment strong',card).matches('.wb-md strong')).toBe(true);
  expect(q('.wb-ann-popover-head',card).textContent).toContain('2 条');
  expect(qa('.wb-ann-popover-item',card)).toHaveLength(2);
  expect(q('.wb-ann-popover-comment',card).textContent).toBe('第一条想法');
  expect(qa('.wb-ann-kind-badge',card)).toHaveLength(2);

  recordPrivacy=true;
  for(const fn of listeners)fn(true);
  expect(card.classList.contains('is-record-privacy')).toBe(true);

  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  expect(popover.visible()).toBe(false);
  expect(card.childElementCount).toBe(0);

  popover.toggle(anchor,'Notes/Article.md',['Daily/2026-12-15.md#1']);
  await vi.waitFor(()=>expect(popover.visible()).toBe(true));
  q<HTMLButtonElement>('.wb-ann-home',card).click();
  expect(revealHome).toHaveBeenCalledWith(list[0].row);
  expect(popover.visible()).toBe(false);

  vi.useFakeTimers();
  popover.dispose();
  expect(listeners.size).toBe(0);
  popover.scheduleShow(anchor,'Notes/Article.md',['Daily/2026-12-15.md#1']);
  vi.advanceTimersByTime(500);
  expect(document.querySelector('.wb-ann-popover')).toBeNull();
 });
});

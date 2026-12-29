// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { WorkspaceLeaf } from 'obsidian';
import type HomePlugin from '../src/main';
import { msg, type MessageKey } from '../src/i18n';
import type { RecordEntry } from '../src/record-service';
import { SourceError } from '../src/source';
import { RecordStudioView } from '../src/view/record-studio-view';

vi.mock('obsidian',async()=>{
 const base=await vi.importActual<typeof import('./obsidian-dom')>('./obsidian-dom');
 return {
  ...base,
  AbstractInputSuggest:class{},
  Notice:class{},
  Scope:class{register(){}},
  TFile:class{},
  ItemView:class{app:unknown;leaf:unknown;contentEl=document.createElement('div');constructor(leaf:{app:unknown}){this.leaf=leaf;this.app=leaf.app;}async setState(){}},
 };
});
vi.mock('../src/view/record-files',()=>({saveRecordFiles:vi.fn()}));
vi.mock('../src/view/record-input',()=>({
 restoreRecordSelection:vi.fn(),
 RecordInput:class {
  inputEl=document.createElement('textarea');
  attachmentPaths:string[]=[];
  isComposing=false;
  private onChange:(text:string)=>void;
  constructor(_app:unknown,_data:unknown,container:HTMLElement,options:{value:string;onChange:(text:string)=>void}){
   this.inputEl.className='wb-record-input';
   this.inputEl.value=options.value;
   this.onChange=options.onChange;
   this.inputEl.oninput=()=>this.onChange(this.value);
   container.append(this.inputEl);
  }
  get value(){return this.inputEl.value;}
  set value(v:string){this.inputEl.value=v;}
  get selection(){return {anchor:this.value.length,head:this.value.length};}
  commitValue(v:string){this.inputEl.value=v;}
  restoreAttachments(paths:string[]){this.attachmentPaths=[...paths];}
  setDisabled(v:boolean){this.inputEl.disabled=v;}
  readyToRender=async()=>{};
  mount(container:HTMLElement){container.append(this.inputEl);}
  format=vi.fn();
  editMarkdown=vi.fn();
  insertSnippet=vi.fn();
  destroy(){this.inputEl.remove();}
 }
}));

const q=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>scope.querySelector<T>(selector)!;
const type=(el:HTMLTextAreaElement|HTMLInputElement,value:string)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));};

beforeAll(()=>{
 Object.defineProperty(Node.prototype,'instanceOf',{configurable:true,value(this:unknown,ctor:new(...args:never[])=>unknown){return this instanceof ctor;}});
 Object.defineProperty(HTMLElement.prototype,'createEl',{configurable:true,writable:true,value(this:HTMLElement,tag:string){const child=this.ownerDocument.createElement(tag);this.append(child);return child;}});
});
afterEach(()=>{document.body.replaceChildren();vi.clearAllMocks();});

describe('record studio view',()=>{
 it('saves, updates in place, handles stale conflict and protects unsaved drafts on new entry',async()=>{
  const listeners=new Set<(enabled:boolean)=>void>();
  let recordPrivacy=false;
  const createdRow:RecordEntry={path:'Daily/2026-12-15.md',date:'2026-12-15',time:'10:00:00',heading:'10:00:00',text:'第一段',line:3,lastLine:3,version:'v1'};
  const updatedRow:RecordEntry={...createdRow,text:'第一段\n第二段',version:'v2'};
  const undoCreate=vi.fn(async()=>{});
  const undoEdit=vi.fn(async()=>{});
  const create=vi.fn(async(text:string)=>({row:{...createdRow,text},undo:undoCreate}));
  const edit=vi.fn(async(_row:RecordEntry,_patch:{text:string},onUndo?:(fn:()=>Promise<void>)=>void)=>{onUndo?.(undoEdit);return updatedRow;});
  const reload=vi.fn(async()=>({count:1,row:updatedRow}));
  const plugin={
   app:{},t:(key:MessageKey)=>msg('zh',key),resolvedLocale:()=>'zh',refresh:vi.fn(),openTarget:vi.fn(),
   get recordPrivacy(){return recordPrivacy;},
   setRecordPrivacy:(next:boolean)=>{recordPrivacy=next;for(const fn of listeners)fn(next);},
   onRecordPrivacy:(fn:(enabled:boolean)=>void)=>{listeners.add(fn);return ()=>listeners.delete(fn);},
   data:{allowed:()=>true,invalidate:vi.fn(),ensureLinkCandidates:async()=>{}},
   capture:{environment:{now:()=>new Date(2026,11,15)}},
   records:{create,edit,reload,snapshot:async()=>({items:[updatedRow]}),sectionHeading:()=>'记录'},
  } as unknown as HomePlugin;
  const workspace={requestSaveLayout:vi.fn()};
  const leaf={app:{workspace},updateHeader:vi.fn()} as unknown as WorkspaceLeaf;
  const view=new RecordStudioView(leaf,plugin);
  document.body.append(view.contentEl);
  await view.onOpen();

  const input=q<HTMLTextAreaElement>('[data-wb-focus="studio-input"]',view.contentEl);
  expect(q('.wb-studio-toolbar',view.contentEl)).not.toBeNull();
  type(input,'第一段');
  const submit=q<HTMLButtonElement>('[data-wb-focus="studio-submit"]',view.contentEl);
  expect(submit.disabled).toBe(false);
  submit.click();
  await vi.waitFor(()=>expect(q('.wb-studio-badge.is-saved',view.contentEl)).not.toBeNull());
  expect(submit.disabled).toBe(true);
  expect(submit.textContent).toBe('已同步');
  expect(q('[data-wb-focus="studio-log"]',view.contentEl).hidden).toBe(false);

  type(input,'第一段\n第二段');
  expect(submit.disabled).toBe(false);
  expect(submit.textContent).toBe('更新记录');
  submit.click();
  await vi.waitFor(()=>expect(edit).toHaveBeenCalledOnce());
  expect(submit.textContent).toBe('已同步');
  expect(q('[data-wb-focus="studio-input"]',view.contentEl)).toBe(input);

  edit.mockRejectedValueOnce(new SourceError('stale'));
  type(input,'冲突中的草稿');
  submit.click();
  await vi.waitFor(()=>expect(q('.wb-studio-banner',view.contentEl).hidden).toBe(false));
  expect(input.value).toBe('冲突中的草稿');

  q('[data-wb-focus="studio-new"]',view.contentEl).click();
  expect(q('.wb-studio-gate',view.contentEl)).not.toBeNull();
  q('.wb-studio-gate .wb-gate-confirm',view.contentEl).click();
  expect(q('.wb-studio-gate',view.contentEl)).toBeNull();
  expect(input.value).toBe('');

  q('[data-wb-focus="studio-privacy"]',view.contentEl).click();
  expect(view.contentEl.classList.contains('is-record-privacy')).toBe(true);
  expect(view.getDisplayText()).toBe('专注记录');

  await view.onClose();
  expect(listeners.size).toBe(0);
  expect(view.contentEl.childElementCount).toBe(0);
 });
});

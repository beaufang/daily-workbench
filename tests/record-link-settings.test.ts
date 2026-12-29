// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type HomePlugin from '../src/main';
import { msg, type MessageKey } from '../src/i18n';
import { renderRecordLinkSettings } from '../src/record-link-settings';
import { SettingsEditor } from '../src/settings-ui';
import { defaultSettings } from '../src/settings';

vi.mock('obsidian',async()=>{
 const base=await vi.importActual<typeof import('./obsidian-dom')>('./obsidian-dom');
 return {...base,FuzzySuggestModal:class{constructor(public app:unknown){}}};
});

const q=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>scope.querySelector<T>(selector)!;

beforeAll(()=>{
 Object.defineProperty(HTMLElement.prototype,'createEl',{configurable:true,writable:true,value(this:HTMLElement,tag:string){const child=this.ownerDocument.createElement(tag);this.append(child);return child;}});
 Object.defineProperty(HTMLElement.prototype,'createDiv',{configurable:true,writable:true,value(this:HTMLElement,opts?:string|{cls?:string}){const child=this.ownerDocument.createElement('div');if(typeof opts==='string')child.className=opts;else if(opts?.cls)child.className=opts.cls;this.append(child);return child;}});
});
afterEach(()=>{document.body.replaceChildren();vi.clearAllMocks();});

describe('record link settings',()=>{
 it('validates, adds, updates on Enter, removes with neighbor focus, and unmounts cleanly',async()=>{
  const root=document.body.appendChild(document.createElement('div'));
  const files=new Set(['Notes/A.md','Notes/B.md','Notes/C.md']);
  const settings=defaultSettings();
  settings.recordLinks=[{name:'项目',path:'Notes/A.md'}];
  const save=vi.fn(async()=>{});
  const plugin={
   app:{vault:{getFileByPath:(path:string)=>files.has(path)?{path}:null}},
   settings,
   t:(key:MessageKey)=>msg('zh',key),
   text:(parent:HTMLElement,text:string,cls?:string)=>{const p=parent.createEl('p');p.textContent=text;if(cls)p.className=cls;return p;},
   data:{allowed:(path:string)=>!path.startsWith('Private/'),sanitize:(text:string)=>({text})},
   save,reconcileIndex:vi.fn(),refresh:vi.fn(),
  } as unknown as HomePlugin;
  let unmount:(()=>void)|undefined;
  let editor!:SettingsEditor;
  const paint=()=>{
   unmount?.();
   root.replaceChildren();
   unmount=renderRecordLinkSettings(root,plugin,editor);
  };
  editor=new SettingsEditor(root,plugin,paint);
  paint();

  q<HTMLButtonElement>('[data-wb-setting="record-link-new-save"]',root).click();
  expect(q('#record-link-new-error',root).textContent).toBe(msg('zh','settingsLinkErrName'));

  const newName=q<HTMLInputElement>('[data-wb-setting="record-link-new-name"]',root);
  const newPath=q<HTMLInputElement>('[data-wb-setting="record-link-new-path"]',root);
  newName.value='周报';
  newName.dispatchEvent(new Event('input',{bubbles:true}));
  newPath.value='Notes/B.md';
  newPath.dispatchEvent(new Event('input',{bubbles:true}));
  newPath.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await vi.waitFor(()=>expect(settings.recordLinks).toHaveLength(2));
  expect(settings.recordLinks[1]).toEqual({name:'周报',path:'Notes/B.md'});

  const existingPath=q<HTMLInputElement>('[data-wb-setting="record-link-%E9%A1%B9%E7%9B%AE-path"]',root);
  existingPath.value='Notes/C.md';
  existingPath.dispatchEvent(new Event('input',{bubbles:true}));
  existingPath.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await vi.waitFor(()=>expect(settings.recordLinks[0].path).toBe('Notes/C.md'));

  q<HTMLButtonElement>('[data-wb-setting="record-link-%E9%A1%B9%E7%9B%AE-remove"]',root).click();
  await vi.waitFor(()=>expect(settings.recordLinks).toHaveLength(1));
  expect(document.activeElement?.getAttribute('data-wb-setting')).toBe('record-link-%E5%91%A8%E6%8A%A5-name');

  unmount?.();
  expect(q('.wb-settings-rows',root).childElementCount).toBe(0);
 });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type HomePlugin from '../src/main';
import { DetailModal } from '../src/view/modals/task-detail';
import { scanWorkbench, type WorkbenchRecord } from '../src/workbench/parse';

const binding=vi.hoisted(()=>({dispose:vi.fn(),stop:vi.fn()}));
vi.mock('../src/view/task-parts',()=>({
 attachLinkSuggest:()=>binding,attachTaskFormatKeys:()=>binding.stop,attachLinkTitlePaste:vi.fn(),
 attachQuickTaskSuggest:()=>binding,structureReason:()=>'',canHostChildren:()=>true
}));

beforeEach(()=>{
 Object.defineProperty(HTMLElement.prototype,'setCssProps',{value:vi.fn(),configurable:true});
});
afterEach(()=>{
 Reflect.deleteProperty(HTMLElement.prototype,'setCssProps');
 document.body.replaceChildren();vi.clearAllMocks();
});

const field=(key:string)=>document.querySelector<HTMLTextAreaElement>('[data-wb-focus="detail-'+key+'"]')!;
function type(el:HTMLTextAreaElement,text:string){
 el.value=text;
 el.dispatchEvent(new Event('input',{bubbles:true}));
}
function setup(){
 let latest=scanWorkbench('## 工作台\n### 工作\n- [ ] 草稿 <!-- wb:id=one -->\n  - [ ] 子项 <!-- wb:id=two -->\n','Daily/2026-12-10.md').items[0];
 let resume!:()=>void;
 const delay=new Promise<void>(resolve=>{resume=resolve;});
 const edit=vi.fn(async(_row:WorkbenchRecord,values:Partial<WorkbenchRecord>)=>{await delay;latest={...latest,...values};});
 const workbench={
  snapshot:async()=>({byId:new Map([[latest.id,latest]])}),display:(row:WorkbenchRecord)=>row.title,
  capture:{environment:{now:()=>new Date(2026,11,10)}},edit,details:(row:WorkbenchRecord)=>row,
 };
 const plugin={workbench,t:(key:string)=>key,resolvedLocale:()=>'zh'} as unknown as HomePlugin;
 const mutated=vi.fn();
 const modal=new DetailModal(plugin,latest,['工作'],vi.fn(),{mutated,requestFocus:vi.fn()});
 const host=document.createElement('div');document.body.append(host);modal.mount(host);
 return {modal,edit,resume,mutated,latest};
}

it('does not replace the active editor or lose typing while an earlier auto-save completes',async()=>{
 const {modal,edit,resume,mutated}=setup();
 const name=field('name'),note=field('note');
 name.focus();type(name,'正在写入');note.focus();
 await vi.waitFor(()=>expect(edit).toHaveBeenCalledOnce());
 expect(modal.contentEl.querySelector('.wb-insp-sync')?.textContent).toContain('正在同步');
 type(note,'正在编辑的备注');
 note.setSelectionRange(1,3,'backward');
 modal.syncFocus();
 resume();
 await vi.waitFor(()=>expect(mutated).toHaveBeenCalledOnce());
 expect(modal.contentEl.querySelector('.wb-insp-sync.is-saved')).not.toBeNull();
 expect(field('note')).toBe(note);
 expect(document.activeElement).toBe(note);
 expect([note.selectionStart,note.selectionEnd,note.selectionDirection]).toEqual([1,3,'backward']);
 expect(note.value).toBe('正在编辑的备注');
 expect(field('name').value).toBe('正在写入');
 expect(modal.requestClose()).toBe(false);
 await vi.waitFor(()=>expect(note.isConnected).toBe(false));
 expect(edit).toHaveBeenCalledTimes(2);
 expect(edit.mock.calls[1][1].note).toBe('正在编辑的备注');
 expect(binding.dispose).toHaveBeenCalledTimes(3);
 expect(binding.stop).toHaveBeenCalledTimes(4);
});

it('keeps the subtask input, and scroll across a refresh',()=>{
 const {modal,latest}=setup();
 const body=modal.contentEl.querySelector<HTMLElement>('.wb-detail-body')!;
 const input=field('add-sub');
 type(input,'子任务草稿');input.focus();
 body.scrollTop=50;
 modal.syncRow({...latest,priority:'high'});
 expect(field('add-sub')).toBe(input);
 expect(input.value).toBe('子任务草稿');
 expect(document.activeElement).toBe(input);
 expect(body.scrollTop).toBe(50);
 expect(field('priority').classList.contains('is-high')).toBe(true);
 modal.dispose();
});

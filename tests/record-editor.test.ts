// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type HomePlugin from '../src/main';
import type { RecordEntry } from '../src/record-service';
import { SourceError } from '../src/source';
import { NoteAnnotateModal, RecordAnnotateModal } from '../src/view/modals/annotate';
import { RecordEditModal } from '../src/view/modals/record-edit';
import { RecordEditor } from '../src/view/record-editor';

vi.mock('../src/view/record-files',()=>({saveRecordFiles:vi.fn()}));
let lastUndoWrite:(()=>void)|undefined;
vi.mock('../src/view/record-input',()=>({
 RecordInput:class {
  inputEl=document.createElement('textarea');
  attachmentPaths:string[]=[];
  isComposing=false;
  constructor(_app:unknown,_data:unknown,field:HTMLElement,options:{value:string;onChange:(value:string)=>void;onUndoWrite?:()=>void}){
   lastUndoWrite=options.onUndoWrite;
   this.inputEl.className='wb-record-input';field.append(this.inputEl);this.inputEl.value=options.value;
   this.inputEl.oninput=()=>options.onChange(this.value);
  }
  format=vi.fn();
  get value(){return this.inputEl.value;}
  commitValue(value:string){this.inputEl.value=value;}
  setDisabled(value:boolean){this.inputEl.disabled=value;}
  destroy(){this.inputEl.remove();}
 }
}));
const row={date:'2026-12-14',time:'11:22',path:'Daily/example.md',line:4,text:'原文'} as RecordEntry;
const quote={noteName:'摘录',notePath:'Note.md',heading:'A',quote:'段落'.repeat(100)} as ConstructorParameters<typeof NoteAnnotateModal>[1];
function setup(){
 let privacy:(enabled:boolean)=>void=()=>{};
 const unbind=vi.fn();
 const records={edit:vi.fn(),reload:vi.fn(),annotate:vi.fn(),annotateNote:vi.fn()};
 const host={
  records,t:(key:string)=>key,refresh:vi.fn(),recordPrivacy:false,
  onRecordPrivacy:(handler:typeof privacy)=>{privacy=handler;return unbind;},
  setRecordPrivacy(enabled:boolean){this.recordPrivacy=enabled;privacy(enabled);}
 };
 const root=document.body.appendChild(document.createElement('div'));
 Object.assign(root,{createEl:(tag:string)=>root.appendChild(document.createElement(tag))});
 return {root,plugin:host as unknown as HomePlugin,records,unbind};
}
const q=(selector:string)=>document.querySelector<HTMLButtonElement>(selector)!;
function enter(value:string){
 const input=document.querySelector('textarea')!;
 input.value=value;input.dispatchEvent(new Event('input'));
 return input;
}
afterEach(()=>{document.body.replaceChildren();vi.unstubAllGlobals();});

it('keeps the note editor through quote expansion, kind changes, privacy and discard confirmation',async()=>{
 const {plugin,records,unbind}=setup();
 const saved=vi.fn();
 const modal=new NoteAnnotateModal(plugin,quote,saved,{fromHighlight:true});
 modal.open();
 const input=enter('一条批注');
 q('.wb-note-quote-toggle').click();
 q('[data-wb-kind="question"]').click();
 expect(q('blockquote').classList.contains('is-clamped')).toBe(false);
 expect(document.querySelector('textarea')).toBe(input);
 input.focus();
 input.dispatchEvent(new KeyboardEvent('keydown',{key:'p',altKey:true,bubbles:true}));
 expect(modal.modalEl.classList.contains('is-record-privacy')).toBe(true);
 expect(document.activeElement).not.toBe(input);
 plugin.setRecordPrivacy(false);
 modal.close();
 expect(document.activeElement?.textContent).toBe('继续编辑');
 modal.close();
 expect(document.activeElement).toBe(input);
 records.annotateNote.mockResolvedValue({text:'ok'});
 q('.wb-primary').click();q('.wb-primary').click();
 await vi.waitFor(()=>expect(saved).toHaveBeenCalledOnce());
 expect(records.annotateNote).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({kind:'question',quote:quote.quote,comment:'一条批注'}));
 expect(unbind).toHaveBeenCalledOnce();
 expect(input.isConnected).toBe(false);
});

it('preserves failed record annotations for retry and restores focus to their source',async()=>{
 vi.stubGlobal('CSS',{escape:(s:string)=>s});
 const {root,plugin,records}=setup();
 const source=root.appendChild(document.createElement('button'));
 source.dataset.wbRecord=row.path+'#'+row.line;
 const modal=new RecordAnnotateModal(plugin,row,vi.fn());
 records.annotate.mockRejectedValueOnce(new Error('不可写')).mockResolvedValueOnce({});
 modal.open();
 const input=enter('保留我');
 q('.wb-primary').click();
 await vi.waitFor(()=>expect(q('.wb-form-status').textContent).toContain('草稿已保留'));
 expect(input.value).toBe('保留我');
 expect(input.disabled).toBe(false);
 q('.wb-primary').click();
 await vi.waitFor(()=>expect(document.activeElement).toBe(source));
 expect(records.annotate).toHaveBeenCalledTimes(2);
});

it('retains a draft when the original is stale and retries against the relocated row',async()=>{
 const {root,plugin,records}=setup();
 const saved=vi.fn(),close=vi.fn();
 const editor=new RecordEditor(plugin,row,root,{saved,close,continuous:true});
 const input=enter('新内容');
 editor.requestClose();
 q('.wb-gate button:last-child').click();
 expect(close).not.toHaveBeenCalled();
 const fresh={...row,line:8};
 records.edit.mockRejectedValueOnce(new SourceError('stale')).mockResolvedValueOnce({...fresh,text:input.value});
 records.reload.mockResolvedValue({row:fresh,count:1});
 q('.wb-primary').click();
 const reload=q('.wb-detail-actions button');
 await vi.waitFor(()=>expect(reload.hidden).toBe(false));
 reload.click();
 await vi.waitFor(()=>expect(editor.row).toBe(fresh));
 expect(document.querySelector('textarea')).toBe(input);
 expect(input.value).toBe('新内容');
 q('.wb-primary').click();
 await vi.waitFor(()=>expect(saved).toHaveBeenCalledOnce());
 expect(records.edit).toHaveBeenLastCalledWith(fresh,{text:'新内容'},expect.any(Function));
 expect(editor.dirty).toBe(false);
 editor.destroy();
 expect(input.isConnected).toBe(false);
});

it('mounts format tools in the host header, retains selection and removes them on close',()=>{
 const {plugin}=setup();
 const modal=new RecordEditModal(plugin,row,vi.fn());
 Object.assign(modal.contentEl,{createEl:(tag:string)=>modal.contentEl.appendChild(document.createElement(tag))});
 modal.open();
 const input=document.querySelector('textarea')!;
 input.focus();input.setSelectionRange(0,1);
 const expand=q('.wb-record-expand:not(.wb-record-popout)');
 expand.click();
 expect(q('.wb-longform-dest').textContent).toContain(row.path);
 const down=new MouseEvent('mousedown',{cancelable:true});
 q('[data-wb-focus="fmt-bold"]').dispatchEvent(down);
 expect(down.defaultPrevented).toBe(true);
 expect(document.activeElement).toBe(input);
 expect([input.selectionStart,input.selectionEnd]).toEqual([0,1]);
 expect(modal.titleEl.textContent).toBe('编辑记录');
 expand.click();
 expect(q('.wb-longform-tools')).toBeNull();
 expect(input.isConnected).toBe(true);
 modal.close();
 expect(modal.modalEl.querySelector('.wb-record-expand')).toBeNull();
});

it('restores comment-only text and kind when undoing a saved note annotation edit',async()=>{
 const {root,plugin,records}=setup();
 const annRow={
  ...row,
  text:'[[Notes/Demo#节]]\n> 原文引句\n\n初始批注',
  quoteMeta:{kind:'quote' as const},
 } as RecordEntry;
 const annotation={
  row:annRow,
  notePath:'Notes/Demo.md',
  heading:'节',
  rawLink:'Notes/Demo#节',
  quote:'原文引句',
  comment:'初始批注',
  kind:'quote' as const,
 };
 const undoWrite=vi.fn(async()=>{});
 records.edit.mockImplementation(async(_prev:RecordEntry,patch:{text:string;quoteMeta?:{kind?:string}},registerUndo:(fn:()=>Promise<void>)=>void)=>{
  registerUndo(undoWrite);
  return {...annRow,text:patch.text,quoteMeta:patch.quoteMeta};
 });
 records.reload.mockResolvedValue({row:annRow,count:1});
 const editor=new RecordEditor(plugin,annRow,root,{annotation,saved:vi.fn(),close:vi.fn(),continuous:true});
 const input=document.querySelector('textarea')!;
 expect(input.value).toBe('初始批注');
 q('[data-wb-kind="question"]').click();
 enter('修改后的批注');
 q('.wb-primary').click();
 await vi.waitFor(()=>expect(editor.dirty).toBe(false));
 expect(input.value).toBe('修改后的批注');
 lastUndoWrite?.();
 await vi.waitFor(()=>expect(undoWrite).toHaveBeenCalledOnce());
 await vi.waitFor(()=>expect(input.value).toBe('初始批注'));
 expect(input.value).not.toContain('[[Notes/Demo');
 expect(input.value).not.toContain('> 原文引句');
 expect(q('[data-wb-kind="quote"]').classList.contains('is-active')).toBe(true);
 editor.destroy();
});

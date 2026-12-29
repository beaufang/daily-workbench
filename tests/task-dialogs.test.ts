// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type HomePlugin from '../src/main';
import { TaskRecurrenceModal } from '../src/view/modals/task-recurrence';
import { DueDateModal } from '../src/view/modals/pickers';
import { DeleteModal, ProposalModal } from '../src/view/modals/confirm';
import { TaskTagModal } from '../src/view/modals/task-tags';
import { PeriodNoteWriteModal, type PeriodNoteWriteOptions } from '../src/view/modals/period-note-write';

afterEach(()=>document.body.replaceChildren());
const app={} as App;
const q=(selector:string)=>document.querySelector<HTMLInputElement>(selector)!;
function input(selector:string,value:string){
 const el=q(selector);
 el.value=value;
 el.dispatchEvent(new Event('input',{bubbles:true}));
 return el;
}

it('retains the original interval and computes limits when switching recurrence anchors',()=>{
 const pick=vi.fn();
 new TaskRecurrenceModal(app,'every week',pick).open();
 expect(q('[name=unit]').value).toBe('week');
 input('[name=weekday]','Monday');
 expect(q('[name=interval]').max).toBe('52');
 input('[name=unit]','month');
 input('[name=month-day]','31');
 expect(q('[name=interval]').max).toBe('60');
 input('[name=unit]','day');
 input('[name=interval]','3');
 input('[name=anchor]','done');
 q('.wb-primary').click();
 expect(pick).toHaveBeenCalledWith('every 3 days when done');
});

it('distinguishes a blank date from clearing and ignores IME enter',()=>{
 const pick=vi.fn();
 new DueDateModal(app,'2026-12-01',pick).open();
 const el=input('input','2026-12-02');
 el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true}));
 input('input','');
 expect(q('.wb-primary').disabled).toBe(true);
 expect(pick).not.toHaveBeenCalled();
 q('.wb-text-button').click();
 expect(pick).toHaveBeenCalledWith('');
});

it('keeps the typing node and applies a batched tag diff once',async()=>{
 const onSave=vi.fn().mockResolvedValue(undefined);
 new TaskTagModal(app,{mode:'batch',title:'标签',subtitle:'',initialTags:[],presentTags:[{tag:'#计划',count:1}],suggestions:[],onSave}).open();
 q('.is-present').click();
 const field=input('input','阅读');
 field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true}));
 expect(field.value).toBe('阅读');
 field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
 expect(q('input')).toBe(field);
 expect(field.value).toBe('');
 q('.wb-primary').click();q('.wb-primary').click();
 expect(onSave).toHaveBeenCalledExactlyOnceWith({add:['#阅读'],remove:['#计划']});
 await vi.waitFor(()=>expect(q('input')).toBeNull());
});

it('masks annotation content synchronously and unsubscribes when cancelled',()=>{
 let sync!:(hidden:boolean)=>void;
 const dispose=vi.fn();
 const plugin={onRecordPrivacy:(fn:typeof sync)=>{sync=fn;return dispose;}} as unknown as HomePlugin;
 const remove=vi.fn();
 const modal=new DeleteModal(plugin,{title:'删除',target:hidden=>hidden?'已隐藏':'私密引文',hint:[],remove,deleted:vi.fn()});
 modal.open();
 expect(modal.contentEl.textContent).toContain('私密引文');
 sync(true);
 expect(modal.contentEl.textContent).not.toContain('私密引文');
 modal.close();
 expect(remove).not.toHaveBeenCalled();
 expect(dispose).toHaveBeenCalledTimes(1);
});

it('never dismisses a confirmed proposal during a pending write',async()=>{
 const onDismiss=vi.fn();
 const modal=new ProposalModal({} as HomePlugin,{title:'确认',body:'操作',confirm:'保存',onConfirm:async()=>{},onDismiss});
 modal.open();
 q('.wb-primary').click();
 modal.close();
 expect(modal.contentEl.isConnected).toBe(true);
 await vi.waitFor(()=>expect(modal.contentEl.isConnected).toBe(false));
 expect(onDismiss).not.toHaveBeenCalled();
});

it('rejects stale path checks, blocked locations and templates from the previous target',async()=>{
 let finish!:(value:object)=>void;
 const stat=vi.fn().mockReturnValueOnce(new Promise(resolve=>{finish=resolve;})).mockResolvedValue(null);
 const writeReview=vi.fn().mockResolvedValue({path:'新.md'});
 const plugin={t:(key:string)=>key,refresh:vi.fn(),data:{stat,allowed:(path:string)=>!path.startsWith('禁')},periodNotes:{writeReview}} as unknown as HomePlugin;
 const modal=new PeriodNoteWriteModal(plugin,{content:'全文',resolved:{path:'旧.md',heading:'周报',template:'旧模板'},onWritten:vi.fn()} as unknown as PeriodNoteWriteOptions);
 modal.open();
 const path='[data-wb-focus=period-write-path]';
 input(path,'禁');
 finish({folder:false});
 await Promise.resolve();
 expect(q('.wb-primary').disabled).toBe(true);
 input(path,'新');
 expect(q('.wb-primary').disabled).toBe(true);
 await vi.waitFor(()=>expect(q('.wb-primary').disabled).toBe(false));
 expect(q('.wb-hint').textContent).toBe('periodWriteCreateHint');
 q('.wb-primary').click();
 expect(writeReview).toHaveBeenCalledWith(expect.objectContaining({path:'新.md',template:undefined,content:'全文'}));
});

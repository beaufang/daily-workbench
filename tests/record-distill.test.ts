// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type HomePlugin from '../src/main';
import type { RecordEntry } from '../src/record-service';
import { buildNoteAnnotationDigest, type AnnotationKind, type NoteAnnotation } from '../src/note-annotations';
import { NoteAnnotationSynthesisModal, RecordDistillModal } from '../src/view/modals/record-distill';

vi.mock('../src/view/annotation-actions',()=>({annotationNotice:vi.fn()}));
vi.mock('../src/view/modals/pickers',()=>({NotePickerModal:class{}}));
const row={date:'2026-12-14',time:'11:22',path:'Daily/example.md',line:4,text:'一条记录'} as RecordEntry;
const annotations:NoteAnnotation[]=(['question','action'] as const).map((kind,line)=>({
 kind,row:{...row,line},notePath:'A.md',rawLink:'A',quote:'片段'+line,comment:'批注'+line
}));
const build=(kinds:AnnotationKind[])=>({
 noteLink:'A',digest:buildNoteAnnotationDigest({annotations,kinds,notePath:'A.md',sourceText:'片段0\n片段1'})
});
function setup(){
 const distill={
  listFolders:vi.fn(async()=>['','资料']),suggestNotes:vi.fn(async()=>[{path:'A.md',name:'A',count:2}]),
  listHeadings:vi.fn().mockResolvedValue(['原章节']),buildAnnotationDigest:vi.fn().mockResolvedValue(build([])),
  appendToNote:vi.fn().mockRejectedValue(new Error('文件已移动')),createNote:vi.fn().mockResolvedValue({path:'结果.md'})
 };
 const plugin={
  distill,t:(key:string)=>key,resolvedLocale:()=>'zh',refresh:vi.fn(),data:{sanitize:(text:string)=>({text})},
  settings:{distill:{includeSourceLink:true,markOriginal:false,defaultFolder:'资料'}}
 } as unknown as HomePlugin;
 return {plugin,distill};
}
const button=(id:string)=>document.querySelector<HTMLButtonElement>('[data-wb-focus="'+id+'"]')!;
const tick=()=>new Promise<void>(resolve=>window.setTimeout(resolve,0));
afterEach(()=>document.body.replaceChildren());

it('invalidates the previous heading when typing, ignores late results and keeps a failed write retryable',async()=>{
 const {plugin,distill}=setup();
 const modal=new RecordDistillModal(plugin,[row]);
 modal.open();await tick();
 const input=document.querySelector('input')!,heading=document.querySelector('select')!;
 heading.value='原章节';heading.dispatchEvent(new Event('change'));
 let finish:(list:string[])=>void=()=>{};
 distill.listHeadings.mockReturnValueOnce(new Promise<string[]>(resolve=>{finish=resolve;})).mockResolvedValueOnce(['新章节']);
 const change=(path:string)=>{
  input.value=path;input.dispatchEvent(new Event('input'));input.dispatchEvent(new Event('change'));
 };
 change('B.md');change('C.md');await tick();
 finish(['过期']);await tick();
 expect(heading.value).toBe('');
 expect(Array.from(heading.options,o=>o.value)).toEqual(['','新章节']);
 heading.value='新章节';heading.dispatchEvent(new Event('change'));
 button('distill-submit').click();button('distill-submit').click();await tick();
 expect(distill.appendToNote).toHaveBeenCalledExactlyOnceWith([row],expect.objectContaining({targetPath:'C.md',heading:'新章节'}));
 expect(button('distill-submit').disabled).toBe(false);
 expect(input.value).toBe('C.md');
 expect(document.querySelector('.wb-form-status')?.textContent).toBe('文件已移动');
 modal.close();
});

it('only writes the latest digest, with a matching preview and matching original rows',async()=>{
 const {plugin,distill}=setup();
 const modal=new NoteAnnotationSynthesisModal(plugin,'A.md',annotations);
 modal.open();await tick();
 let finish:(result:ReturnType<typeof build>)=>void=()=>{};
 distill.buildAnnotationDigest.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce(build(['action']));
 button('synthesis-filter-question').click();
 expect(button('synthesis-submit').disabled).toBe(true);
 button('synthesis-filter-action').click();await tick();
 finish(build(['question']));await tick();
 const preview=document.querySelector('pre')!.textContent;
 expect(preview).toContain('片段1');
 expect(preview).not.toContain('片段0');
 button('synthesis-submit').click();await tick();
 expect(distill.createNote).toHaveBeenCalledExactlyOnceWith([annotations[1].row],expect.objectContaining({folder:'资料',markdown:preview}));
 expect(document.querySelector('pre')).toBeNull();
});

it('never discloses the output path in a private synthesis notification',async()=>{
 const {plugin}=setup();
 Object.assign(plugin,{recordPrivacy:true});
 const {annotationNotice}=await import('../src/view/annotation-actions');
 vi.mocked(annotationNotice).mockClear();
 const modal=new NoteAnnotationSynthesisModal(plugin,'A.md',annotations);
 modal.open();await tick();
 button('synthesis-submit').click();await tick();
 expect(vi.mocked(annotationNotice).mock.calls[0][3]).toBe('已汇总沉淀到笔记');
});

// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type HomePlugin from '../src/main';
import { AddModal } from '../src/view/modals/task-add';
import { BatchAddModal } from '../src/view/modals/task-batch-add';

vi.mock('../src/view/task-parts',()=>({
 attachLinkSuggest:()=>({dispose:vi.fn()}),attachTaskFormatKeys:()=>vi.fn(),attachLinkTitlePaste:vi.fn(),
}));

afterEach(()=>document.body.replaceChildren());

const q=(selector:string)=>document.querySelector<HTMLInputElement>(selector)!;
function input(el:HTMLInputElement,value:string){
 el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));
}

function fixture(){
 const add=vi.fn().mockResolvedValue({id:'1',undo:vi.fn()});
 const addTrees=vi.fn().mockResolvedValue({ids:['1'],total:1,undo:vi.fn()});
 const preview=vi.fn().mockResolvedValue({path:'原.md',kind:'note'});
 const workbench={capture:{environment:{now:()=>new Date(2026,11,29)}},add,addTrees,preview};
 const plugin={settings:{featureSettings:{}},goals:{list:async()=>[]},t:(key:string)=>key,refresh:vi.fn(),workbench} as unknown as HomePlugin;
 return {plugin,add,addTrees,preview};
}

for(const batch of [false,true]){
 it((batch?'batch':'single')+' refuses the previous destination during a slow change and ignores its late response',async()=>{
  const {plugin,add,addTrees,preview}=fixture();
  const write=batch?addTrees:add;
  const modal=batch?new BatchAddModal(plugin,{list:'工作'}):new AddModal(plugin,'工作');
  modal.open();
  input(q(batch?'[data-wb-focus=batch-add-input]':'[aria-label=名称]'),'整理');
  const submit=q('.wb-primary');
  await vi.waitFor(()=>expect(submit.disabled).toBe(false));
  const picker=q('.wb-destination select');
  let finish!:(target:object)=>void;
  preview.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce({path:'新.md',kind:'note'});
  input(picker,'学习');
  submit.click();
  expect(write).not.toHaveBeenCalled();
  await vi.waitFor(()=>expect(submit.disabled).toBe(true));
  expect(preview).toHaveBeenCalledTimes(2);
  input(picker,'阅读');
  await vi.waitFor(()=>expect(submit.disabled).toBe(false));
  finish({path:'过期.md',kind:'note'});
  await Promise.resolve();await Promise.resolve();
  expect(q('.wb-destination .wb-hint').textContent).toContain('新.md');
  submit.click();submit.click();
  expect(write).toHaveBeenCalledTimes(1);
  expect(write.mock.calls[0].at(-1).path).toBe('新.md');
  if(batch)expect(addTrees.mock.calls[0][0][0].list).toBe('阅读');
  else expect(add.mock.calls[0][0]).toBe('阅读');
  await vi.waitFor(()=>expect(modal.contentEl.isConnected).toBe(false));
 });
}

it('preserves the source draft, default priority and editor node through discard confirmation',async()=>{
 const {plugin,add}=fixture();
 const modal=new AddModal(plugin,'工作',{title:'草稿',note:'来源',source:'测试',priority:'high'});
 modal.open();
 const title=q('[aria-label=名称]');
 expect(title.value).toBe('草稿');
 expect(q('[aria-label=优先级]').value).toBe('high');
 expect(q('[aria-label=备注]').value).toBe('来源');
 input(title,'编辑后');
 modal.close();
 q('.wb-modal-gate button:last-child').click();
 expect(document.activeElement).toBe(title);
 expect(title.value).toBe('编辑后');
 modal.close();
 q('.wb-gate-confirm').click();
 expect(add).not.toHaveBeenCalled();
});

for(const batch of [false,true]){
 it((batch?'batch':'single')+' handles host-prevented Escape once to open and dismiss the discard gate',()=>{
  const {plugin}=fixture();
  const modal=batch?new BatchAddModal(plugin,{list:'工作'}):new AddModal(plugin,'工作');
  modal.open();
  const field=q(batch?'[data-wb-focus=batch-add-input]':'[aria-label=名称]');
  input(field,'未保存内容');
  const dispatchHostEsc=()=>{
   const event=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});
   event.preventDefault();
   modal.close();
   field.dispatchEvent(event);
  };
  dispatchHostEsc();
  expect(q('.wb-modal-gate')).not.toBeNull();
  expect(document.activeElement).toBe(q('.wb-modal-gate button:last-child'));
  dispatchHostEsc();
  expect(document.querySelector('.wb-modal-gate')).toBeNull();
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe('未保存内容');
  input(field,'');
  dispatchHostEsc();
  expect(modal.contentEl.isConnected).toBe(false);
 });
}

for(const batch of [false,true]){
 it((batch?'batch':'single')+' disables host initial focus override and focuses the text input on desktop',()=>{
  const {plugin}=fixture();
  const modal=batch?new BatchAddModal(plugin,{list:'工作'}):new AddModal(plugin,'工作');
  expect((modal as unknown as {hasInitialInputFocus?:boolean}).hasInitialInputFocus).toBe(false);
  modal.open();
  expect(document.activeElement).toBe(q(batch?'[data-wb-focus=batch-add-input]':'[aria-label=名称]'));
  modal.close();
 });
}

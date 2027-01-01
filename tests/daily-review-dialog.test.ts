// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { msg } from '../src/i18n';
import type HomePlugin from '../src/main';
import { DailyReviewModal } from '../src/view/modals/daily-review';
import { scanWorkbench } from '../src/workbench/parse';
import { goalFixture } from './goal-fixture';

vi.mock('../src/view/modals/share-note',()=>({openCustomShare:vi.fn()}));
vi.mock('../src/view/modals/record-distill',()=>({RecordDistillModal:class{}}));
vi.mock('../src/view/record-compose-parts',()=>({renderMarkdownPreview:vi.fn()}));

const control=(name:string)=>document.querySelector<HTMLButtonElement>('[data-wb-focus="'+name+'"]')!;
async function setup(){
 const {data}=goalFixture('Notes/test.md','');
 const path='Daily/2026-12-10.md';
 const snapshot=scanWorkbench('## 工作台\n### 工作\n- [ ] 准备材料 📅 2026-12-10 <!-- wb:id=review-test -->\n  - [ ] 草稿 <!-- wb:id=review-child -->\n',path);
 const postpone=vi.fn().mockResolvedValue({undo:vi.fn()});
 const setStage=vi.fn().mockResolvedValue({undo:vi.fn()});
 const unsubscribe=vi.fn();
 const host={returnWeekly:vi.fn(),openGoal:vi.fn(),promote:vi.fn(),rememberUndo:vi.fn(),undo:vi.fn(),closed:vi.fn()};
 const plugin={
  data,settings:{staleDays:14},goals:{list:async()=>[],owns:()=>false},
  records:{snapshot:async()=>({items:[{path,date:'2026-12-10',time:'09:15:00',heading:'09:15:00',text:'私密随想内容',line:2,lastLine:2,version:'1'}],failures:0})},
  capture:{environment:{now:()=>new Date(2026,11,10,10)}},workbench:{snapshot:async()=>snapshot,display:(row:{title:string})=>row.title,postpone,setStage},
  resolvedLocale:()=>'zh',t:(key:Parameters<typeof msg>[1])=>msg('zh',key),recordPrivacy:true,onRecordPrivacy:()=>unsubscribe
 } as unknown as HomePlugin;
 const modal=new DailyReviewModal(plugin,host);
 modal.open();
 await vi.waitFor(()=>expect(control('review-period-daily')).not.toBeNull());
 return {modal,host,postpone,setStage,unsubscribe};
}
afterEach(()=>document.body.replaceChildren());

it('uses independent anchors for week, month and year and preserves the privacy boundary',async()=>{
 const {modal,unsubscribe}=await setup();
 expect(modal.contentEl.classList.contains('is-record-privacy')).toBe(true);
 control('review-period-weekly').click();
 control('period-prev').click();
 const range=modal.contentEl.querySelector('.wb-period-range')!.textContent;
 expect(control('period-next').disabled).toBe(false);
 control('review-period-monthly').click();
 expect(document.querySelectorAll('.wb-period-cal-cell[data-date]')).toHaveLength(31);
 expect(control('period-next').disabled).toBe(true);
 control('review-period-yearly').click();
 expect(document.querySelectorAll('.wb-period-heat-cell[data-date]')).toHaveLength(365);
 expect(document.querySelectorAll('.wb-period-heat-months .wb-period-heat-month')).toHaveLength(12);
 const monthBars=Array.from(document.querySelectorAll<HTMLButtonElement>('.wb-period-bar-col'));
 expect(monthBars).toHaveLength(12);
 expect(monthBars[0].tagName).toBe('BUTTON');
 expect(modal.modalEl.classList.contains('is-wide-period')).toBe(true);
 monthBars[0].click();
 expect(control('review-period-monthly').getAttribute('aria-pressed')).toBe('true');
 expect(modal.contentEl.querySelector('.wb-period-range')!.textContent).toContain('2026');
 control('review-period-weekly').click();
 expect(modal.contentEl.querySelector('.wb-period-range')!.textContent).toBe(range);
 expect(modal.modalEl.classList.contains('is-wide-period')).toBe(false);
 control('period-today').click();
 expect(control('period-next').disabled).toBe(true);
 modal.close();
 expect(unsubscribe).toHaveBeenCalledOnce();
 expect(modal.contentEl.childNodes).toHaveLength(0);
});

it('preserves task expansion and the undo path across a review update',async()=>{
 const {modal,postpone,host}=await setup();
 const detail=document.querySelector<HTMLButtonElement>('.wb-review-name-btn')!;
 detail.click();
 expect(detail.getAttribute('aria-expanded')).toBe('true');
 expect(document.querySelector('.wb-review-task-detail')?.textContent).toContain('草稿');
 const next=document.querySelector<HTMLButtonElement>('[data-wb-focus^="review-tomorrow-"]')!;
 next.click();next.click();
 expect(next.disabled).toBe(true);
 await vi.waitFor(()=>expect(control('review-undo')?.disabled).toBe(false));
 expect(postpone).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({title:'准备材料'}),'2026-12-11');
 expect(host.rememberUndo).toHaveBeenCalledOnce();
 expect(detail.getAttribute('aria-expanded')).toBe('true');
 control('review-undo').click();
 await vi.waitFor(()=>expect(control('review-undo')).toBeNull());
 expect(host.undo).toHaveBeenCalledOnce();
 modal.close();
});

it('toggles subtasks inline, folds secondary actions into the more menu, and masks records on copy when privacy is on',async()=>{
 const {modal,setStage,host}=await setup();
 const detail=document.querySelector<HTMLButtonElement>('.wb-review-name-btn')!;
 expect(detail.querySelector('.wb-icon')).not.toBeNull();
 expect(control('review-more-review-test')).not.toBeNull();
 expect(document.querySelector('[data-wb-focus="review-pause-review-test"]')).toBeNull();
 detail.click();
 const subCheck=control('review-sub-review-child');
 expect(subCheck).not.toBeNull();
 subCheck.click();
 await vi.waitFor(()=>expect(control('review-undo')?.disabled).toBe(false));
 expect(setStage).toHaveBeenCalledOnce();
 expect(setStage).toHaveBeenCalledWith(expect.objectContaining({id:'review-child'}),'done');
 expect(host.rememberUndo).toHaveBeenCalledOnce();

 let copied='';
 const prevClipboard=navigator.clipboard;
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{copied=text;}}});
 try{
  control('review-copy').click();
  await vi.waitFor(()=>expect(copied).toContain('隐私模式已隐藏记录摘要'));
  expect(copied).not.toContain('私密随想内容');
  control('review-period-weekly').click();
  expect(control('period-share-card').disabled).toBe(true);
 }finally{
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:prevClipboard});
 }
 modal.close();
});

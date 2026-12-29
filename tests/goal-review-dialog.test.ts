// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { msg } from '../src/i18n';
import type HomePlugin from '../src/main';
import { GoalReviewModal } from '../src/view/modals/goal-review';
import { DEFAULT_GOAL_FOLDER } from '../src/workbench/long-term-goals';
import { goalFixture } from './goal-fixture';

const preview=vi.hoisted(()=>vi.fn());
vi.mock('../src/view/record-compose-parts',()=>({renderMarkdownPreview:preview}));
const path=DEFAULT_GOAL_FOLDER+'/阅读.md';
const source='---\ntype: long-term-goal\nstatus: active\n---\n保留正文\n## 任务\n- [x] 整理章节 ✅ 2026-12-08\n- [ ] 写笔记\n';
const q=(selector:string)=>document.querySelector<HTMLTextAreaElement>(selector)!;
const save='[data-wb-focus=goal-review-save]';

async function setup(){
 const f=goalFixture(path,source);
 const plugin={
  t:(key:Parameters<typeof msg>[1])=>msg('zh',key),resolvedLocale:()=>'zh',
  capture:{environment:{now:()=>new Date(2026,11,10,12)}},
  records:{snapshot:async()=>({items:[],failures:0})},data:f.data,goals:f.goals,refresh:vi.fn()
 } as unknown as HomePlugin;
 const modal=new GoalReviewModal(plugin,await f.goal());
 modal.open();
 await vi.waitFor(()=>expect(q(save)).not.toBeNull());
 return {modal,...f};
}
afterEach(()=>{document.body.replaceChildren();vi.clearAllMocks();});

it('restores period-specific drafts and unloads the preview before saving a single review',async()=>{
 const {modal,files}=await setup();
 const field=q('[name=useful]');
 field.value='第一章';
 field.dispatchEvent(new Event('input',{bubbles:true}));
 q('.wb-goal-evidence input').click();
 q('.wb-goal-review-toggle').click();
 await vi.waitFor(()=>expect(preview).toHaveBeenCalledTimes(1));
 const component=preview.mock.calls[0][4];
 q('.wb-goal-review-period button:nth-child(2)').click();
 expect(component.unload).toHaveBeenCalledOnce();
 expect(q('[name=useful]').value).toBe('');
 q('.wb-goal-review-period button:first-child').click();
 expect(q('[name=useful]').value).toBe('第一章');
 expect(q('.wb-goal-evidence input:checked')).not.toBeNull();
 q(save).click();q(save).click();
 await vi.waitFor(()=>expect(q('.wb-goal-receipt')).not.toBeNull());
 expect(files[path].startsWith(source)).toBe(true);
 expect(files[path].split('第一章')).toHaveLength(2);
 expect(files[path].match(/整理章节/g)).toHaveLength(2);
 modal.close();
});

it('rejects empty submissions and keeps the source and draft intact on a conflicting edit',async()=>{
 const {modal,files}=await setup();
 q(save).click();
 await vi.waitFor(()=>expect(q('.wb-form-status').textContent).toBe(msg('zh','reviewEmpty')));
 expect(files[path]).toBe(source);
 const field=q('[name=useful]');
 field.value='保留草稿';
 field.dispatchEvent(new Event('input',{bubbles:true}));
 files[path]+='外部编辑';
 q(save).click();
 await vi.waitFor(()=>expect(q('.wb-form-status button')).not.toBeNull());
 expect(files[path]).toBe(source+'外部编辑');
 expect(q('[name=useful]').value).toBe('保留草稿');
 modal.close();
});

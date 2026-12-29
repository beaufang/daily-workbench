// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { msg } from '../src/i18n';
import type HomePlugin from '../src/main';
import type { LongTermGoal } from '../src/workbench/long-term-goals';
import { GoalFormModal } from '../src/view/modals/goal-checkin';
import { GoalNameModal } from '../src/view/modals/goal-name';
import { GoalRecoveryModal } from '../src/view/modals/goal-recovery';

afterEach(()=>document.body.replaceChildren());
const plugin=(props:object={})=>({
 t:(key:Parameters<typeof msg>[1])=>msg('zh',key),resolvedLocale:()=>'zh',
 capture:{environment:{now:()=>new Date(2026,2,1,12)}},...props
} as HomePlugin);
const goal={title:'阅读',checkins:[{date:'2026-02-28'}],metric:{name:'时长',unit:'分钟'}} as LongTermGoal;
const q=(selector:string)=>document.querySelector<HTMLInputElement>(selector)!;
function type(selector:string,value:string){
 const field=q(selector);
 field.value=value;
 field.dispatchEvent(new Event('input',{bubbles:true}));
}

it('keeps calendar focus separate from selection at month boundaries, including same-event validation',()=>{
 const modal=new GoalFormModal(plugin());
 modal.checkin(goal,'2026-03-01',vi.fn());
 type('.wb-checkin-note','笔记');
 const day=q('.wb-checkin-day[aria-pressed=true]');
 expect(day.dataset.date).toBe('2026-02-28');
 expect(q('[type=submit]').textContent).toBe('再记一次');
 day.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
 expect(document.activeElement).toBe(q('.wb-checkin-day[data-date="2026-03-01"]'));
 expect(q('.wb-checkin-date').value).toBe('2026-02-28');
 type('.wb-checkin-date','2026-02-29');
 expect(q('.wb-checkin-date').getAttribute('aria-invalid')).toBe('true');
 type('.wb-checkin-date','2026-01-12');
 expect(q('.wb-checkin-day[aria-pressed=true]').dataset.date).toBe('2026-01-12');
 expect(q('.wb-checkin-note').value).toBe('笔记');
 modal.close();
 expect(modal.contentEl.childNodes).toHaveLength(0);
});

it('locks repeated submissions, preserves input after failure and releases on success',async()=>{
 const save=vi.fn().mockRejectedValueOnce(Error('冲突')).mockResolvedValueOnce(true);
 const modal=new GoalFormModal(plugin());
 modal.checkin(goal,'2026-03-01',save);
 type('.wb-checkin-note','未丢失');
 type('.wb-goal-value','30');
 q('[type=submit]').click();
 q('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
 modal.close();
 expect(save).toHaveBeenCalledTimes(1);
 await vi.waitFor(()=>expect(q('.wb-form-status').textContent).toBe('冲突'));
 expect(q('.wb-checkin-note').value).toBe('未丢失');
 q('[type=submit]').click();
 await vi.waitFor(()=>expect(modal.modalEl.isConnected).toBe(false));
 expect(save).toHaveBeenLastCalledWith({date:'2026-02-28',note:'未丢失',metric:{...goal.metric,value:30}});
});

it('keeps metric edits after validation and distinguishes clearing from saving',async()=>{
 const save=vi.fn().mockResolvedValue(true);
 new GoalFormModal(plugin()).metric(goal,save);
 expect(q('input').value).toBe('时长');
 type('input','');
 q('[type=submit]').click();
 await vi.waitFor(()=>expect(q('.wb-form-status').textContent).not.toBe(''));
 expect(q('input').value).toBe('');
 expect(save).not.toHaveBeenCalled();
 q('.wb-text-button').click();
 expect(save).toHaveBeenCalledWith(null);
});

it('aborts a stale goal search without discarding the create draft',async()=>{
 let finish!:(value:{path:string}[])=>void;
 const discoverFiles=vi.fn((_signal:AbortSignal)=>new Promise<{path:string}[]>(resolve=>{finish=resolve;}));
 const modal=new GoalNameModal(plugin({goals:{folder:'目标',owns:()=>false,discoverFiles}}),vi.fn());
 modal.open();
 type('input','稿件');
 q('.wb-review-tab:last-child').click();
 q('.wb-review-tab:first-child').click();
 expect(discoverFiles.mock.calls[0][0].aborted).toBe(true);
 finish([{path:'过期.md'}]);
 await Promise.resolve();
 expect(q('input').value).toBe('稿件');
 expect(document.querySelector('.wb-goal-file')).toBeNull();
 modal.close();
});

it('only switches the local goal folder on explicit confirmation',async()=>{
 const setGoalFolder=vi.fn().mockResolvedValue(undefined);
 const recovered=vi.fn();
 const goals={folder:'旧',discoverFolders:async()=>[{folder:'新',titles:['阅读'],archived:1}]};
 new GoalRecoveryModal(plugin({goals,setGoalFolder}),recovered,vi.fn()).open();
 await vi.waitFor(()=>expect(q('input').checked).toBe(true));
 expect(setGoalFolder).not.toHaveBeenCalled();
 q('.wb-primary').click();
 expect(setGoalFolder).toHaveBeenCalledWith('新','local');
 await vi.waitFor(()=>expect(recovered).toHaveBeenCalledWith(true));
});

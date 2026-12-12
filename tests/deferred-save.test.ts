import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeferredSave } from '../src/view/deferred-save';

function deferred(){let resolve!:()=>void;const promise=new Promise<void>(done=>resolve=done);return {promise,resolve};}

describe('偏好合并保存',()=>{
 beforeEach(()=>{vi.stubGlobal('window',globalThis);vi.useFakeTimers();});afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
 it('连续输入只保存最后一份偏好，并从最后一次输入等待',async()=>{
  let text='甲';const saved:string[]=[];const save=new DeferredSave(async()=>{saved.push(text);});
  save.schedule();await vi.advanceTimersByTimeAsync(300);text='乙';save.schedule();
  await vi.advanceTimersByTimeAsync(399);expect(saved).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);expect(saved).toEqual(['乙']);
 });
 it('关闭时立即保存最后输入，原计时器不再重复保存',async()=>{
  const persist=vi.fn(async()=>{});const save=new DeferredSave(persist);save.schedule();
  await save.flush();expect(persist).toHaveBeenCalledTimes(1);expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(400);await save.flush();expect(persist).toHaveBeenCalledTimes(1);
 });
 it('没有挂起输入时不写入，已完成后可继续调度',async()=>{
  const persist=vi.fn(async()=>{});const save=new DeferredSave(persist);
  await save.flush();expect(persist).not.toHaveBeenCalled();
  save.schedule();await save.flush();save.schedule();await vi.advanceTimersByTimeAsync(400);
  expect(persist).toHaveBeenCalledTimes(2);
 });
 it('flush 等待保存完成并向调用者传播错误',async()=>{
  const save=new DeferredSave(async()=>{throw Error('写入失败');});save.schedule();
  await expect(save.flush()).rejects.toThrow('写入失败');expect(vi.getTimerCount()).toBe(0);
 });
 it('计时器已经发起保存时，关闭仍等待在途写入完成',async()=>{
  const pending=deferred();let persisted=false;const save=new DeferredSave(async()=>{await pending.promise;persisted=true;});
  save.schedule();await vi.advanceTimersByTimeAsync(400);let closed=false;const close=save.flush().then(()=>{closed=true;});
  await Promise.resolve();expect(closed).toBe(false);expect(persisted).toBe(false);
  pending.resolve();await close;expect(closed).toBe(true);expect(persisted).toBe(true);expect(vi.getTimerCount()).toBe(0);
 });
 it('在途写入期间的新输入串行落盘，旧保存不能最后覆盖新保存',async()=>{
  const first=deferred();let text='甲';let disk='';let active=0;let peak=0;const calls:string[]=[];
  const save=new DeferredSave(async()=>{const captured=text;calls.push(captured);active++;peak=Math.max(peak,active);if(captured==='甲')await first.promise;disk=captured;active--;});
  save.schedule();await vi.advanceTimersByTimeAsync(400);text='乙';save.schedule();await vi.advanceTimersByTimeAsync(400);
  expect(calls).toEqual(['甲']);expect(peak).toBe(1);let closed=false;const close=save.flush().then(()=>closed=true);
  await Promise.resolve();expect(closed).toBe(false);first.resolve();await close;
  expect(calls).toEqual(['甲','乙']);expect(disk).toBe('乙');expect(peak).toBe(1);expect(vi.getTimerCount()).toBe(0);
 });
 it('显式 flush 期间新增的输入也属于同一次 drain，多个调用者共同等完',async()=>{
  const first=deferred();const last=deferred();let text='甲';const saved:string[]=[];const save=new DeferredSave(async()=>{const current=text;await (current==='甲'?first.promise:last.promise);saved.push(current);});
  save.schedule();const flushing=save.flush();text='乙';save.schedule();let closed=false;const closing=save.flush().then(()=>closed=true);
  first.resolve();await Promise.resolve();await Promise.resolve();expect(saved).toEqual(['甲']);expect(closed).toBe(false);
  last.resolve();await Promise.all([flushing,closing]);expect(saved).toEqual(['甲','乙']);expect(vi.getTimerCount()).toBe(0);
 });
 it('在途写入期间的多次输入只补存最后状态',async()=>{
  const first=deferred();let text='甲';const saved:string[]=[];const save=new DeferredSave(async()=>{const current=text;if(current==='甲')await first.promise;saved.push(current);});
  save.schedule();await vi.advanceTimersByTimeAsync(400);text='乙';save.schedule();text='丙';save.schedule();const closing=save.flush();first.resolve();await closing;
  expect(saved).toEqual(['甲','丙']);expect(vi.getTimerCount()).toBe(0);
 });
 it('保存已完成但 drain 尚未收尾的微任务间隙里，新输入仍由 flush 排空',async()=>{
  let text='甲';const saved:string[]=[];const save=new DeferredSave(async()=>{saved.push(text);});
  save.schedule();const first=save.flush();await Promise.resolve();text='乙';save.schedule();const close=save.flush();
  await Promise.all([first,close]);expect(saved).toEqual(['甲','乙']);expect(vi.getTimerCount()).toBe(0);
 });
 it('后台保存失败不产生未处理拒绝，显式 flush 观察原错误后可重试',async()=>{
  const error=Error('后台写入失败');const persist=vi.fn().mockRejectedValueOnce(error).mockResolvedValue(undefined);const save=new DeferredSave(persist);
  save.schedule();await vi.advanceTimersByTimeAsync(400);expect(persist).toHaveBeenCalledTimes(1);
  await expect(save.flush()).rejects.toBe(error);expect(persist).toHaveBeenCalledTimes(1);
  await save.flush();expect(persist).toHaveBeenCalledTimes(2);await save.flush();expect(persist).toHaveBeenCalledTimes(2);
 });
 it('显式 flush 收到错误后保留最后输入，下一次立即重试',async()=>{
  const persist=vi.fn().mockRejectedValueOnce(Error('失败')).mockResolvedValue(undefined);const save=new DeferredSave(persist);save.schedule();
  await expect(save.flush()).rejects.toThrow('失败');await save.flush();expect(persist).toHaveBeenCalledTimes(2);expect(vi.getTimerCount()).toBe(0);
 });
 it('在途写入失败时仍保留随后输入，观察错误后保存最新内容',async()=>{
  const pending=deferred();const error=Error('失败');let text='甲';let calls=0;const saved:string[]=[];
  const save=new DeferredSave(async()=>{const current=text;if(++calls===1){await pending.promise;throw error;}saved.push(current);});
  save.schedule();await vi.advanceTimersByTimeAsync(400);text='乙';save.schedule();const observed=expect(save.flush()).rejects.toBe(error);pending.resolve();await observed;
  await save.flush();expect(saved).toEqual(['乙']);expect(calls).toBe(2);expect(vi.getTimerCount()).toBe(0);
 });
});

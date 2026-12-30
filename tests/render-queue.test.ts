import { describe, expect, it, vi } from 'vitest';
import { RenderQueue } from '../src/view/render-queue';

function deferred(){let resolve!:()=>void;const promise=new Promise<void>(done=>{resolve=done;});return {promise,resolve};}

describe('视图渲染生命周期',()=>{
 it('未打开与已关闭的请求不执行',async()=>{
  const run=vi.fn(async()=>{});const queue=new RenderQueue(run);
  await queue.request();queue.open();queue.close();await queue.request();
  expect(run).not.toHaveBeenCalled();
 });
 it('同步请求合并为一次，调用者等待同一个结果',async()=>{
  const run=vi.fn(async()=>{});const queue=new RenderQueue(run);queue.open();
  const first=queue.request();const second=queue.request();
  expect(first).toBe(second);await first;expect(run).toHaveBeenCalledTimes(1);
 });
 it('执行中的新请求合并为一次随后重跑且不重叠',async()=>{
  const wait=deferred();const started=deferred();let active=0;let peak=0;
  const run=vi.fn(async()=>{active++;peak=Math.max(peak,active);if(run.mock.calls.length===1){started.resolve();await wait.promise;}active--;});
  const queue=new RenderQueue(run);queue.open();const first=queue.request();await started.promise;
  const second=queue.request();expect(queue.request()).toBe(second);
  expect(run).toHaveBeenCalledTimes(1);wait.resolve();await Promise.all([first,second]);
  expect(run).toHaveBeenCalledTimes(2);expect(peak).toBe(1);
 });
 it('关闭后未开始的任务不读取来源',async()=>{
  const run=vi.fn(async()=>{});const queue=new RenderQueue(run);queue.open();
  const pending=queue.request();queue.close();await pending;
  expect(run).not.toHaveBeenCalled();
 });
 it('关闭使进行中的票据失效并丢弃随后排队的任务',async()=>{
  const wait=deferred();const started=deferred();let committed=0;
  const run=vi.fn(async(current:()=>boolean)=>{started.resolve();await wait.promise;if(current())committed++;});
  const queue=new RenderQueue(run);queue.open();const first=queue.request();await started.promise;
  const second=queue.request();queue.close();wait.resolve();await Promise.all([first,second]);
  expect(run).toHaveBeenCalledTimes(1);expect(committed).toBe(0);
 });
 it('重新打开不等待旧来源读取，旧票据也不会重新生效',async()=>{
  const wait=deferred();const started=deferred();const commits:number[]=[];let count=0;
  const queue=new RenderQueue(async current=>{const id=++count;if(id===1){started.resolve();await wait.promise;}if(current())commits.push(id);});
  queue.open();const old=queue.request();await started.promise;queue.close();queue.open();
  await queue.request();expect(commits).toEqual([2]);wait.resolve();await old;expect(commits).toEqual([2]);
 });
 it('失败传给本次调用者，后续请求仍能执行',async()=>{
  const run=vi.fn().mockRejectedValueOnce(new Error('读取失败')).mockResolvedValue(undefined);
  const queue=new RenderQueue(run);queue.open();await expect(queue.request()).rejects.toThrow('读取失败');
  await queue.request();expect(run).toHaveBeenCalledTimes(2);
 });
});

it('撤销计时等待最新一轮渲染和浏览器绘制，并能在关闭时取消',async()=>{
 const next=deferred(),frames=new Map<number,()=>void>();
 let id=0;
 const win={requestAnimationFrame(fn:()=>void){frames.set(++id,fn);return id;},cancelAnimationFrame(key:number){frames.delete(key);}} as unknown as Window;
 const tick=()=>{const f=[...frames.values()];frames.clear();for(const cb of f)cb();};
 const queue=new RenderQueue(()=>next.promise);queue.open();
 const ready=vi.fn();
 queue.afterPaint(win,ready);
 await Promise.resolve();tick();
 const rendered=queue.request();tick();expect(ready).not.toHaveBeenCalled();
 next.resolve();await rendered;await Promise.resolve();
 tick();expect(ready).not.toHaveBeenCalled();tick();expect(ready).toHaveBeenCalledOnce();
 const cancel=queue.afterPaint(win,ready);await Promise.resolve();tick();cancel();
 expect(frames.size).toBe(0);
 queue.afterPaint(win,ready);queue.close();await Promise.resolve();tick();tick();
 expect(ready).toHaveBeenCalledOnce();
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const source=readFileSync(join(__dirname,'../qa/qa-runtime.js'),'utf8');
function fixture(){
 const timers=new Map<number,()=>void>();let next=0;let throttled=true;let frames=0;let failFrame=false;let failRestore=false;
 const webContents={getBackgroundThrottling:()=>throttled,setBackgroundThrottling:(value:boolean)=>{throttled=value;},invalidate:()=>{if(failFrame)throw Error('frame failed');frames++;}};
 const environment:Record<string,unknown>={
  require:()=>({getCurrentWindow:()=>({webContents})}),
  setInterval:(callback:()=>void)=>{const id=next++;timers.set(id,callback);return id;},clearInterval:(id:number)=>timers.delete(id),
  qaWindowState:{restore:()=>{if(failRestore)throw Error('restore failed');}},
 };
 const runtime=runInNewContext(source,environment) as {begin:(id:string)=>{ready:boolean};restore:()=>{restored:boolean}};
 return {runtime,environment,timers,clearSession:()=>runInNewContext('delete globalThis.qaSessionContext',environment),tick:()=>{for(const callback of [...timers.values()])callback();},throttled:()=>throttled,frames:()=>frames,failFrame:()=>{failFrame=true;},failRestore:()=>{failRestore=true;}};
}
describe('后台 QA 会话',()=>{
 it('同一会话重复进入只保留一个绘制保活，收尾清理编号为零的定时器并恢复节流',()=>{
  const f=fixture();f.runtime.begin('a');f.runtime.begin('a');expect(f.timers.size).toBe(1);expect(f.throttled()).toBe(false);
  f.tick();expect(f.frames()).toBe(1);expect(f.runtime.restore()).toEqual({restored:true});
  expect(f.timers.size).toBe(0);expect(f.throttled()).toBe(true);expect(f.environment.qaSessionContext).toBeUndefined();
 });
 it('新会话接替时释放旧保活，原始节流设置不被覆盖',()=>{
  const f=fixture();f.runtime.begin('a');f.runtime.begin('b');expect(f.timers.size).toBe(1);f.tick();expect(f.frames()).toBe(1);
  f.runtime.restore();expect(f.throttled()).toBe(true);expect(f.timers.size).toBe(0);
 });
 it('窗口恢复抛错时仍清理保活和会话，并恢复节流',()=>{
  const f=fixture();f.runtime.begin('a');f.failRestore();expect(()=>f.runtime.restore()).toThrow('restore failed');
  expect(f.timers.size).toBe(0);expect(f.throttled()).toBe(true);expect(f.environment.qaSessionContext).toBeUndefined();
 });
 it('绘制错误在收尾时报告，不遗留定时器',()=>{
  const f=fixture();f.runtime.begin('a');f.failFrame();f.tick();expect(()=>f.runtime.restore()).toThrow('frame failed');
  expect(f.timers.size).toBe(0);expect(f.environment.qaSessionContext).toBeUndefined();
 });
 it('会话被外部清空后，旧保活停止推进帧',()=>{
  const f=fixture();f.runtime.begin('a');f.clearSession();f.tick();expect(f.frames()).toBe(0);expect(f.timers.size).toBe(0);
 });
});

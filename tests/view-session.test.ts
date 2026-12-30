import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { ViewSession } from '../src/view/session';

describe('视图会话态',()=>{
 beforeEach(()=>vi.stubGlobal('window',globalThis));
 afterEach(()=>vi.unstubAllGlobals());
 it('clear 清空全部瞬态（视图关闭时调用）',()=>{
  const s=new ViewSession();
  s.pendingFocus='x';s.busy.add('a');s.message='已移动';s.rowError={id:'a',text:'失败'};
  s.selecting=new Set(['a']);s.selectAnchor='a';s.clipboard={id:'a',name:'甲',path:'Daily/2026-10-14.md'};
  s.gate={id:'a',kind:'offer'};s.echo={key:'list:工作',index:0,text:'已删除'};
  s.undoAction={label:'撤销',run:async()=>{}};s.recordUndo={undo:async()=>{}};
  s.collapsedSteps.add('a');s.stepAdd='a';s.quickAdding=true;s.quickError='失败';s.quickFocusUntil=1;
  s.batchBusy=true;
  s.clear();
  expect(s.pendingFocus).toBeUndefined();
  expect(s.busy.size).toBe(0);
  expect(s.message).toBe('');
  expect(s.rowError).toBeUndefined();
  expect(s.selecting).toBeUndefined();
  expect(s.selectAnchor).toBeUndefined();
  expect(s.clipboard).toBeUndefined();
  expect(s.gate).toBeUndefined();
  expect(s.echo).toBeUndefined();
  expect(s.undoAction).toBeUndefined();
  expect(s.recordUndo).toBeUndefined();
  expect(s.collapsedSteps.size).toBe(0);
  expect(s.stepAdd).toBeUndefined();
  expect(s.quickAdding).toBe(false);
  expect(s.quickError).toBeUndefined();
  expect(s.quickFocusUntil).toBe(0);
  expect(s.batchBusy).toBe(false);
 });
 it('clear 之后可直接复用（折叠集合不残留旧实例）',()=>{
  const s=new ViewSession();
  s.collapsedSteps.add('a');s.clear();s.collapsedSteps.add('b');
  expect([...s.collapsedSteps]).toEqual(['b']);
 });
 it('普通消息 3 秒后清除，可撤销消息 6.5 秒且支持悬停暂停，错误消息保留',()=>{
  vi.useFakeTimers();
  try{
   const s=new ViewSession();
   s.flash('已保存');expect(s.message).toBe('已保存');
   vi.advanceTimersByTime(2999);expect(s.message).toBe('已保存');
   vi.advanceTimersByTime(1);expect(s.message).toBe('');
   s.flash('已删除','ok',undefined,true);
   vi.advanceTimersByTime(3000);expect(s.message).toBe('已删除');
   s.pauseMessage();vi.advanceTimersByTime(10000);expect(s.message).toBe('已删除');
   s.resumeMessage();vi.advanceTimersByTime(3499);expect(s.message).toBe('已删除');
   vi.advanceTimersByTime(1);expect(s.message).toBe('');
   s.flash('读取失败','error');vi.advanceTimersByTime(10000);expect(s.message).toBe('读取失败');
  }finally{vi.useRealTimers();}
 });
 it('撤销提示等待界面绘制完成，再开始计时，等待中覆盖与暂停都有效',()=>{
  vi.useFakeTimers();
  try{
   let paint:(()=>void)|undefined;
   const s=new ViewSession(ready=>{paint=ready;return ()=>{paint=undefined;};});
   s.flash('撤销','ok',undefined,true);
   vi.advanceTimersByTime(15000);expect(s.message).toBe('撤销');
   s.pauseMessage();paint!();vi.advanceTimersByTime(7000);expect(s.message).toBe('撤销');
   s.resumeMessage();vi.advanceTimersByTime(6499);expect(s.message).toBe('撤销');
   vi.advanceTimersByTime(1);expect(s.message).toBe('');
   s.flash('提交','ok',undefined,true);s.flash('复制');expect(paint).toBeUndefined();
   vi.advanceTimersByTime(3000);expect(s.message).toBe('');
   s.flash('撤销','ok',undefined,true);s.clear();expect(paint).toBeUndefined();
  }finally{vi.useRealTimers();}
 });
 it('连续成功消息覆盖并重置倒计时',()=>{
  vi.useFakeTimers();
  try{
   const s=new ViewSession();
   s.flash('第一条');vi.advanceTimersByTime(1200);s.flash('第二条');
   vi.advanceTimersByTime(2999);expect(s.message).toBe('第二条');
   vi.advanceTimersByTime(1);expect(s.message).toBe('');
  }finally{vi.useRealTimers();}
 });
 it('撤销栈按时间倒序跨栏统一出栈，提示收起后仍可撤销',async()=>{
  vi.useFakeTimers();
  try{
   const s=new ViewSession();const order:string[]=[];
   const recUndo=vi.fn(async()=>{order.push('record');});
   const taskUndo=vi.fn(async()=>{order.push('task');});
   s.recordUndo={undo:recUndo};
   s.undoAction={label:'撤销',run:taskUndo};
   expect(s.lastUndo).toBe('tasks');
   s.attachMessage(()=>{});s.echo={key:'工作',index:0,text:'已移动'};
   s.flash('已移动','ok',undefined,true);vi.advanceTimersByTime(6500);
   expect(s.message).toBe('');expect(s.echo).toBeUndefined();
   await s.popUndo()?.run();
   await s.popUndo()?.run();
   expect(order).toEqual(['task','record']);
   s.flash('已删除','ok',0,true);vi.advanceTimersByTime(10000);expect(s.message).toBe('已删除');
   s.message='';expect(s.message).toBe('');
   s.message='已创建';expect(s.undoVisible).toBe(false);
   vi.advanceTimersByTime(3000);expect(s.message).toBe('');
  }finally{vi.useRealTimers();}
 });
 it('消息变化推送到文本接收器，清空也同步',()=>{
  vi.useFakeTimers();
  try{
   const s=new ViewSession();const seen:string[]=[];
   s.attachMessage(text=>seen.push(text));
   s.flash('已复制');s.clear();vi.advanceTimersByTime(5000);
   expect(seen).toEqual(['','已复制','']);
  }finally{vi.useRealTimers();}
 });
});

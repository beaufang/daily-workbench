import { describe,it,expect } from 'vitest';
import { dueDisplay,duePhrase,shortDate } from '../src/workbench/metadata';

describe('到期时间与记录日期展示',()=>{
 const today='2026-10-14';
 it('相对说法覆盖逾期、今天、明天与未来',()=>{
  expect(duePhrase('2026-10-01',today)).toBe('已逾期 13 天');
  expect(duePhrase(today,today)).toBe('今天到期');
  expect(duePhrase('2026-10-15',today)).toBe('明天到期');
  expect(duePhrase('2026-10-18',today)).toBe('4 天后到期');
 });
 it('同年只显示月-日，跨年保留完整日期',()=>{
  expect(shortDate('2026-10-01',today)).toBe('10-01');
  expect(shortDate('2025-01-01',today)).toBe('2025-01-01');
  expect(shortDate('不是日期',today)).toBe('不是日期');
 });
 it('列表展示相对时间加具体日期，一周外只留日期',()=>{
  expect(dueDisplay('2026-10-01',today,false)).toMatchObject({level:'overdue',text:'已逾期 13 天 · 10-01'});
  expect(dueDisplay(today,today,false)).toMatchObject({level:'today',text:'今天到期 · 10-14'});
  expect(dueDisplay('2026-10-15',today,false)).toMatchObject({level:'tomorrow',text:'明天到期 · 10-15'});
  expect(dueDisplay('2026-10-18',today,false)).toMatchObject({level:'soon',text:'4 天后到期 · 10-18'});
  expect(dueDisplay('2026-11-02',today,false)).toMatchObject({level:'later',text:'11-02 到期'});
 });
 it('完成历史只留安静日期，悬停保留完整截止日',()=>{
  const done=dueDisplay('2026-10-01',today,true);
  expect(done.text).toBe('截止 10-01');
  expect(done.title).toBe('截止 2026-10-01');
  expect(dueDisplay('2026-10-01',today,false).title).toBe('截止 2026-10-01（已逾期 13 天）');
 });
 it('非法日期原样展示，不影响列表',()=>{
  const value=dueDisplay('2026-02-30',today,false);
  expect(value.text).toBe('2026-02-30');
 });
});

import { describe, it, expect } from 'vitest';
import { recordEditState } from '../src/record-edit-state';

const row={path:'Daily/2026-10-10.md',date:'2026-10-10',time:'09:20',heading:'09:20',text:'历史正文',line:2,lastLine:2,version:'### 09:20\n历史正文'};
describe('历史记录编辑工作区状态',()=>{
 it('恢复未保存正文与附件引用，保留原记录版本作为并发基线',()=>{
  const state=recordEditState({row,text:'未保存修改\n![[Attachments/a.png]]',attachments:['Attachments/a.png','Attachments/b.png']});
  expect(state?.row).toEqual(row);expect(state?.text).toContain('未保存修改');expect(state?.attachments).toEqual(['Attachments/a.png']);
 });
 it('拒绝损坏的记录身份；时间为必填且接受秒级',()=>{
  for(const value of [null,{}, {row:{...row,line:-1}}, {row:{...row,lastLine:1}}, {row:{...row,path:'../Daily/a.md'}}, {row:{...row,version:3}}, {row:{...row,time:''}}, {row:{...row,time:'25:00'}}, {row:{...row,time:'9:20'}}])expect(recordEditState(value)).toBeUndefined();
  expect(recordEditState({row:{...row,time:'09:20:05'}})?.row.time).toBe('09:20:05');
 });
 it('无草稿时恢复原文，旧版草稿里的时间字段被忽略',()=>{
  expect(recordEditState({row})).toEqual({row,text:row.text,attachments:[]});
  expect(recordEditState({row,text:'新草稿',time:'10:00'})).toEqual({row,text:'新草稿',attachments:[]});
 });
});

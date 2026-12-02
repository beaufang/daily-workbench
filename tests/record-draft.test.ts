import { describe, expect, it } from 'vitest';
import { RECORD_INPUT_HEIGHT_MAX, RECORD_INPUT_HEIGHT_MIN, recordDraftState } from '../src/record-draft';

describe('记录框工作区状态',()=>{
 it('正文和已引用附件经过 JSON 往返保持一致并去重',()=>{
  const paths=['示例.png','Daily/相对附件/现场.png','Attachments/旧图.png'];
  const state={text:['中文草稿',...paths.map(path=>'![['+path+']]')].join('\n'),attachments:[...paths,paths[0]]};
  expect(recordDraftState(JSON.parse(JSON.stringify(state)))).toEqual({...state,attachments:paths});
 });
 it('拒绝错误类型、绝对路径、逃逸路径和已删除引用',()=>{
  expect(recordDraftState(null)).toEqual({text:'',attachments:[]});
  expect(recordDraftState({text:12,attachments:'file'})).toEqual({text:'',attachments:[]});
  const text='![[Attachments/a.png]] ![[/外部.png]] ![[Attachments/../Notes/a.md]]';
  expect(recordDraftState({text,attachments:['Attachments/a.png','/外部.png','Attachments/../Notes/a.md','Attachments/missing.png',false]})).toEqual({text,attachments:['Attachments/a.png']});
 });
 it('高度取整并限制在允许范围，非法值丢弃',()=>{
  expect(recordDraftState({text:'',attachments:[],height:233.6})).toEqual({text:'',attachments:[],height:234});
  expect(recordDraftState({text:'',attachments:[],height:10})).toEqual({text:'',attachments:[],height:RECORD_INPUT_HEIGHT_MIN});
  expect(recordDraftState({text:'',attachments:[],height:9999})).toEqual({text:'',attachments:[],height:RECORD_INPUT_HEIGHT_MAX});
  expect(recordDraftState({text:'',attachments:[],height:'高'})).toEqual({text:'',attachments:[],height:undefined});
  expect(recordDraftState(JSON.parse(JSON.stringify({text:'草稿',height:320})))).toEqual({text:'草稿',attachments:[],height:320});
 });
});

import { describe, expect, it } from 'vitest';
import { editRecordMarkdown, type MarkdownAction } from '../src/record-markdown';

const edit=(text:string,action:MarkdownAction='enter',anchor=text.length,head=anchor)=>editRecordMarkdown(text,{anchor,head},action);
describe('长文记录 Markdown 编辑',()=>{
 it('普通段落换行并替换选区',()=>{expect(edit('第一段')).toEqual({text:'第一段\n',selection:{anchor:4,head:4}});expect(edit('abcd','enter',1,3)?.text).toBe('a\nd');expect(edit('\n正文','enter',0)?.text).toBe('\n\n正文');});
 it('续写无序、编号和待办列表',()=>{
  expect(edit('- 事项')?.text).toBe('- 事项\n- ');
  expect(edit('  9) 事项')?.text).toBe('  9) 事项\n  10) ');
  expect(edit('  - [x] 已做')?.text).toBe('  - [x] 已做\n  - [ ] ');
 });
 it('空列表退出当前列表，不删除后续正文',()=>{expect(edit('- [ ] ')?.text).toBe('');expect(edit('前文\n  - \n后文','enter',7)?.text).toBe('前文\n\n后文');});
 it('列表中间换行保留光标后的内容',()=>{expect(edit('- 前后','enter',3)).toEqual({text:'- 前\n- 后',selection:{anchor:6,head:6}});});
 it('Shift Enter 只换行，围栏代码里的列表不续写',()=>{expect(edit('- 正文','break')?.text).toBe('- 正文\n');expect(edit('```\n- 原样')?.text).toBe('```\n- 原样\n');expect(edit('```\n代码\n```\n- 事项')?.text).toBe('```\n代码\n```\n- 事项\n- ');});
 it('列表光标在行首时仍能缩进，普通单行 Tab 保持焦点导航',()=>{expect(edit('- 事项','indent',0)?.text).toBe('  - 事项');expect(edit('正文','indent')).toBeUndefined();});
 it('多行缩进与还原保持反向选区',()=>{
  const text='- 甲\n- 乙',selection={anchor:text.length,head:0};const indented=editRecordMarkdown(text,selection,'indent')!;
  expect(indented.text).toBe('  - 甲\n  - 乙');expect(indented.selection).toEqual({anchor:text.length+4,head:2});
  expect(editRecordMarkdown(indented.text,indented.selection,'outdent')).toEqual({text,selection});
 });
 it('选区以换行结束时不修改下一行',()=>{expect(edit('甲\n乙','ordered',0,2)?.text).toBe('1. 甲\n乙');});
 it('工具栏转换已有列表，不叠加标记',()=>{expect(edit('  - [x] 甲\n  - 乙','ordered',0,17)?.text).toBe('  1. 甲\n  2. 乙');expect(edit('事项','task')?.text).toBe('- [ ] 事项');});
 it('四级小节标题严格插入 #### 并支持再次点击还原，不产出非法一级至三级标题',()=>{
  const h4=edit('小节标题','heading4',2);
  expect(h4).toEqual({text:'#### 小节标题',selection:{anchor:7,head:7}});
  expect(edit(h4!.text,'heading4',7)).toEqual({text:'小节标题',selection:{anchor:2,head:2}});
  expect(edit('## 误写标题','heading4',0)?.text).toBe('#### 误写标题');
 });
 it('引用与围栏代码块格式化支持单行、选区包裹与空行插入',()=>{
  const quoted=edit('第一行\n第二行','quote',0,7);
  expect(quoted?.text).toBe('> 第一行\n> 第二行');
  expect(edit(quoted!.text,'quote',0,quoted!.text.length)?.text).toBe('第一行\n第二行');
  expect(edit('','codeblock',0)).toEqual({text:'```\n\n```',selection:{anchor:4,head:4}});
  const wrapped=edit('前文\nconst a = 1\n后文','codeblock',3,14);
  expect(wrapped?.text).toBe('前文\n```\nconst a = 1\n```\n后文');
  expect(wrapped?.selection).toEqual({anchor:7,head:18});
 });
});

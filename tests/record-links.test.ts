import { describe, expect, it } from 'vitest';
import { normalizeRecordLinks, quickLinkSuggestions } from '../src/record-links';
import { defaultSettings, restoreSettings } from '../src/settings';
import { HomeDataService } from '../src/data-service';
import type { SafeStore } from '../src/source';

describe('快捷双链配置与建议',()=>{
 it('旧设置缺省为空，损坏字段、同名及非法路径逐项丢弃',()=>{
  expect(restoreSettings(null).recordLinks).toEqual([]);
  expect(normalizeRecordLinks('broken')).toEqual([]);
  const links=normalizeRecordLinks([null,{},42,{name:' 常用 ',path:'Notes\\常用.md'},{name:'常用',path:'Notes/Other.md'},{name:'@无效',path:'Notes/A.md'},{name:'笔记',path:'../A.md'},{name:'图片',path:'Notes/A.png'},{name:'别名',path:'Notes/A|B.md'}]);
  expect(links).toEqual([{name:'常用',path:'Notes/常用.md'}]);
  expect(restoreSettings({...defaultSettings(),recordLinks:links}).recordLinks).toEqual(links);
 });
 it('只匹配配置的名称和路径，输出标准双链并保持配置顺序',()=>{
  const links=[{name:'关于',path:'Notes/A.md'},{name:'项目',path:'Notes/关于项目.md'}];
  const host={allowed:()=>true,exists:()=>true,sanitize:(text:string)=>({text}),shortest:(path:string)=>path.replace(/\.md$/i,'').split('/').pop()!};
  expect(quickLinkSuggestions(links,'关于',host,30).map(item=>item.value)).toEqual(['[[A]]','[[关于项目]]']);
  expect(quickLinkSuggestions(links,'',host,1).map(item=>item.label)).toEqual(['关于']);
  expect(quickLinkSuggestions(links,'不存在',host,30)).toEqual([]);
 });
 it('先检查访问范围，再查文件存在性；失效与不安全名称不进入建议',()=>{
  const visits:string[]=[];const links=[{name:'有效',path:'Notes/A.md'},{name:'禁止',path:'Private/Fixture.md'},{name:'丢失',path:'Notes/Missing.md'},{name:'不安全',path:'Notes/B.md'}];
  const result=quickLinkSuggestions(links,'',{allowed:path=>!path.startsWith('Private/'),exists:path=>{visits.push(path);return !path.includes('Missing');},sanitize:text=>({text:text==='不安全'?'':text}),shortest:(path:string)=>path},30);
  expect(result.map(item=>item.label)).toEqual(['有效']);expect(visits).not.toContain('Private/Fixture.md');
 });
 it('笔记或上级目录改名后，快捷双链跟随目标',()=>{
  const settings=defaultSettings();settings.recordLinks=[{name:'常用',path:'Notes/Old/A.md'}];
  const data=new HomeDataService({} as SafeStore,settings);data.onRename('Notes/Old','Notes/New');
  expect(settings.recordLinks).toEqual([{name:'常用',path:'Notes/New/A.md'}]);
  data.onRename('Notes/New/A.md','Notes/New/B.md');expect(settings.recordLinks[0].path).toBe('Notes/New/B.md');
 });
 it('目标改名为非笔记或不可表达的双链路径后，不再提供建议',()=>{
  const links=[{name:'图片',path:'Notes/A.png'},{name:'括号',path:'Notes/A[1].md'}];const visits:string[]=[];
  expect(quickLinkSuggestions(links,'',{allowed:()=>true,exists:path=>{visits.push(path);return true;},sanitize:text=>({text}),shortest:(path:string)=>path},30)).toEqual([]);
  expect(visits).toEqual([]);
 });
});

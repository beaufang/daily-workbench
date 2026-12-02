import { describe, it, expect } from 'vitest';
import { HomeDataService } from '../src/data-service';
import type { SafeStore } from '../src/source';
import { defaultSettings } from '../src/settings';
import { linkCandidates, type LinkCandidateHost } from '../src/link-candidates';

function fixture(initial:Record<string,string>={},aliases:Record<string,unknown>={}) {
 const files={...initial};const folders=new Set(['Daily','Templates','Notes']);
 const store:SafeStore={
  async children(path){return path?Object.keys(files).filter(x=>x.startsWith(path+'/')).map(item=>({path:item,folder:false,mtime:0})):[...folders].filter(f=>!f.includes('/')).map(f=>({path:f,folder:true}));},
  async stat(path){return folders.has(path)?{path,folder:true}:path in files?{path,folder:false,mtime:0}:null;},
  async metadata(){return {};},async read(path){if(!(path in files))throw Error('missing');return files[path];},
  async process(path,transform){if(!(path in files))throw Error('missing');return files[path]=transform(files[path]);},
  async create(path,text){if(path in files)throw Error('exists');files[path]=text;},
  async createBinary(){throw Error('unused');},async mkdir(path){folders.add(path);}
 };
 const settings=defaultSettings();
 const data=new HomeDataService(store,settings);
 const caches=new Map<string,{frontmatter?:{aliases?:unknown}}>();
 for(const [path,value] of Object.entries(aliases))caches.set(path,{frontmatter:{aliases:value}});
 const present=new Set(Object.keys(initial));
 const host:LinkCandidateHost={
  list:()=>data.list(),
  allowed:path=>data.allowed(path),
  sanitize:(text,path)=>data.sanitize(text,path),
  file:path=>present.has(path)?{path}:null,
  cache:file=>caches.get((file as {path:string}).path)??null,
  fuzzySearch:query=>{const q=query.toLowerCase();return (text:string)=>{const at=text.toLowerCase().indexOf(q);return at<0?null:{score:100-at*10-(text.length-at)};};}
 };
 return {data,settings,files,host,caches};
}
const labels=(items:Awaited<ReturnType<typeof linkCandidates>>)=>items.map(item=>item.label);
const values=(items:Awaited<ReturnType<typeof linkCandidates>>)=>items.map(item=>item.value);

describe('链接候选来源',()=>{
 it('笔记产出 [[路径]] 候选，别名产出 [[路径|别名]] 候选，值格式完整',async()=>{
  const f=fixture({'Notes/Growth.md':'# Growth','Notes/Sub/Deep.md':'# Deep','Notes/Course.md':'# Course'},{ 'Notes/Course.md':['SyntheticCourseAlias','第二别名'] });
  const items=await linkCandidates(f.host,'',30);
  expect(values(items)).toEqual(expect.arrayContaining(['[[Growth]]','[[Deep]]','[[Course]]','[[Course|SyntheticCourseAlias]]','[[Course|第二别名]]']));
  expect(items.find(item=>item.label==='SyntheticCourseAlias')).toMatchObject({path:'Notes/Course.md',alias:'SyntheticCourseAlias'});
 });
 it('非 md 条目、vault 中缺失的文件与路径含禁用字符的笔记不进候选',async()=>{
  const f=fixture({'Notes/Growth.md':'# Growth','Notes/picture.png':'bin','Notes/broken[link].md':'x'});
  f.files['Notes/ghost.md']='稍后加入列表但 vault 缺失';
  const items=await linkCandidates(f.host,'',30);
  expect(values(items)).toEqual(['[[Growth]]'])
 });
 it('访问范围之外的路径在候选与排序后过滤两处都被拒绝',async()=>{
  const f=fixture({'Notes/Growth.md':'# Growth','Notes/Excluded.md':'# Excluded'});
  f.settings.policy.excludePaths=['Notes/Excluded.md'];f.data.updateSettings(f.settings);
  const items=await linkCandidates(f.host,'',30);
  expect(values(items)).toEqual(['[[Growth]]']);
  expect(f.host.allowed('Notes/Excluded.md')).toBe(false);
 });
 it('别名集合支持数组与字符串，非字符串、空白与含 [| 的别名跳过',async()=>{
  const f=fixture({'Notes/A.md':'# A','Notes/B.md':'# B','Notes/C.md':'# C','Notes/D.md':'# D','Notes/E.md':'# E'},{
   'Notes/A.md':['数组别名',42,'','  ','带|竖线','带[方括号'],
   'Notes/B.md':'字符串别名','Notes/C.md':[null],'Notes/D.md':'   ','Notes/E.md':'正常'
  });
  const items=await linkCandidates(f.host,'',30);
  expect(labels(items)).toEqual(expect.arrayContaining(['数组别名','字符串别名','正常']));
  expect(labels(items)).not.toContain('42');
  expect(labels(items)).not.toContain('带|竖线');
  expect(labels(items)).not.toContain('带[方括号');
 });
 it('sanitize 拒绝的别名不进候选：禁止路径与排除文件别名被剥离',async()=>{
  const f=fixture({'Notes/A.md':'# A','Notes/Excluded.md':'# Excluded'},{ 'Notes/A.md':['Private/秘密','Notes/Excluded.md','普通别名'] });
  f.settings.policy.excludePaths=['Notes/Excluded.md'];f.data.updateSettings(f.settings);
  const items=await linkCandidates(f.host,'',30);
  expect(labels(items)).toEqual(expect.arrayContaining(['普通别名']));
  expect(values(items)).toEqual(expect.arrayContaining(['[[A|普通别名]]']));
  for(const item of items)expect(item.label).not.toMatch(/Private|Excluded/);
 });
 it('模糊排序按查询命中得分降序，同分按标签与路径排序，limit 截断',async()=>{
  const f=fixture({'Notes/Growth.md':'# Growth','Notes/My-Growth-Plan.md':'# Plan','Notes/Other.md':'# Other'});
  const hit=await linkCandidates(f.host,'growth',30);
  expect(values(hit)).toEqual(['[[Growth]]','[[My-Growth-Plan]]']);
  const limited=await linkCandidates(f.host,'notes',1);
  expect(limited).toHaveLength(1);
  const fallback=await linkCandidates(f.host,'不存在的词',30);
  expect(fallback).toEqual([]);
 });
 it('空查询不做模糊过滤，全部候选按标签与路径稳定排序',async()=>{
  const f=fixture({'Notes/B.md':'# B','Notes/Sub/gamma.md':'# g','Notes/A.md':'# A'});
  const items=await linkCandidates(f.host,'',30);
  expect(values(items)).toEqual(['[[A]]','[[B]]','[[gamma]]']);
 });
});

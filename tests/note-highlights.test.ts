import { describe, expect, it } from 'vitest';
import { HomeDataService } from '../src/data-service';
import { sampleNoteHighlights, scanNoteHighlights } from '../src/note-highlights';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';

const path='Notes/Essay.md';
const tick=String.fromCharCode(96);

function fixture(files:Record<string,string>){
 const visits:string[]=[];
 const folders=new Set(Object.keys(files).flatMap(path=>path.split('/').slice(0,-1).map((_,i,parts)=>parts.slice(0,i+1).join('/'))));
 const entries=[...folders,...Object.keys(files)];
 const store:SafeStore={
  async children(path){
   visits.push('children:'+path);
   const prefix=path?path+'/':'';
   return entries.filter(entry=>entry.startsWith(prefix)&&entry!==path&&!entry.slice(prefix.length).includes('/')).map(entry=>({path:entry,folder:folders.has(entry)}));
  },
  async stat(path){visits.push('stat:'+path);return entries.includes(path)?{path,folder:folders.has(path)}:null;},
  async read(path){visits.push('read:'+path);if(!(path in files))throw Error('missing');return files[path];},
  async metadata(){return {};},
  async process(){throw Error('read only');},
  async create(){throw Error('read only');},
  async mkdir(){throw Error('read only');},
 };
 const settings=defaultSettings();
 settings.policy.excludePaths=['Notes/Excluded'];
 return {data:new HomeDataService(store,settings),visits,store};
}

describe('笔记高亮回顾',()=>{
 it('保留精确行号与行内格式，跳过 Markdown 中不显示为高亮的标记',()=>{
  const text=[
   '---',
   'example: "==属性=="',
   '---',
   '第一个 ==有效 **高亮**==，再来 =='+tick+'命令'+tick+'==。',
   '~~~md',
   '==围栏代码==',
   '~~~',
   '',
   '    ==缩进代码==',
   '',
   '> ~~~md',
   '> ==引用里的围栏代码==',
   '> ~~~',
   '',
   '<!-- ==HTML 注释== -->',
   '%%',
   '==Obsidian 注释==',
   '%%',
   tick+'==行内代码=='+tick,
   '\\==转义==',
   '[[Notes/N|==双链别名==]]',
   '[链接](https://example.invalid/==目的地==)',
   '> ==引用里的高亮',
   '> 跨行继续==',
   '',
   '==未闭合',
   '',
   '下一段==',
  ].join('\r\n');
  expect(scanNoteHighlights(text,path).map(({line,text})=>[line,text])).toEqual([
   [3,'有效 **高亮**'],[3,tick+'命令'+tick],[22,'引用里的高亮\n跨行继续'],
  ]);
 });
 it('只读配置范围内的 Markdown，重叠目录去重，有其他高亮时避开上一批',async()=>{
  const {data,visits}=fixture({
   [path]:'==一== ==二== ==三==',
   'Notes/Group/Other.md':'==四== ==五== ==六==',
   'Notes/Plain.md':'没有高亮',
   'Notes/Excluded/Unlisted.md':'==排除==',
   'Outside/Overview.md':'==范围外==',
  });
  const scope=['Notes','Notes/Group','Notes/Excluded'];
  const first=await sampleNoteHighlights(data,scope,[],undefined,()=>0);
  const second=await sampleNoteHighlights(data,scope,first,undefined,()=>0);
  expect(first).toHaveLength(3);
  expect(second).toHaveLength(3);
  expect(new Set(first.map(item=>item.path)).size).toBe(2);
  expect(new Set([...first,...second].map(item=>item.text)).size).toBe(6);
  expect(visits.some(visit=>/^children:$|Excluded|Outside/.test(visit))).toBe(false);
  expect(visits.filter(visit=>visit==='children:Notes/Group')).toHaveLength(1);
 });
 it('样本不足时不重复同一摘录，读取失败与无结果有不同结果',async()=>{
  const {data,store}=fixture({[path]:'==一条=='});
  const first=await sampleNoteHighlights(data,['Notes'],[]);
  expect(await sampleNoteHighlights(data,['Notes'],first)).toEqual(first);
  expect(await sampleNoteHighlights(data,[],[])).toEqual([]);
  store.read=async()=>{throw Error('read failed');};
  data.invalidate();
  await expect(sampleNoteHighlights(data,['Notes'],[])).rejects.toMatchObject({code:'failed'});
 });
});

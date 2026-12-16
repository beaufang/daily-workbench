import { describe, it, expect } from 'vitest';
import { HomeDataService } from '../src/data-service';
import type { SafeStore } from '../src/source';
import { defaultSettings } from '../src/settings';
import { CaptureService, composeRecord } from '../src/capture-service';
import { RecordService, scanRecords, parseRecordHeading, parseAnnotationLink, annotationSources, type RecordEntry } from '../src/record-service';

function fixture(initial:Record<string,string>={}) {
 const files={...initial};const folders=new Set(['Daily','Inbox']);
 const store:SafeStore={
  async children(path){return path?Object.keys(files).filter(x=>x.startsWith(path+'/')).map(p=>({path:p,folder:false,mtime:0})):[...folders].filter(f=>!f.includes('/')).map(f=>({path:f,folder:true}));},
  async stat(path){return folders.has(path)?{path,folder:true}:path in files?{path,folder:false,mtime:0}:null;},
  async metadata(){return {};},async read(path){if(!(path in files))throw Error('missing');return files[path];},
  async process(path,transform){if(!(path in files))throw Error('missing');return files[path]=transform(files[path]);},
  async create(path,text){if(path in files)throw Error('exists');files[path]=text;},async mkdir(path){folders.add(path);}
 };
 const settings=defaultSettings();const data=new HomeDataService(store,settings);
 let now=new Date('2026-10-12T16:01:00Z');
 const capture=new CaptureService(data,{now:()=>now,format:(parts,format)=>format==='YYYY-MM-DD'?`${parts.year}-${parts.month}-${parts.day}`:`${parts.year}/${parts.month}/${parts.day}`,daily:()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'})});
 const records=new RecordService(data,capture,{isDaily:(relative,format)=>relative.endsWith('.md')&&/^\d{4}-\d{2}-\d{2}\.md$/.test(relative),date:(relative)=>relative.slice(0,-3)});
 return {data,store,files,settings,capture,records,setNow:(date:Date)=>now=date};
}
async function snapshot(f:ReturnType<typeof fixture>){return (await f.records.snapshot()).items;}
const find=(rows:RecordEntry[],text:string)=>{const row=rows.find(r=>r.text.includes(text));if(!row)throw Error('missing '+text);return row;};

describe('记录解析与写回契约',()=>{
 it('时间标题解析：小时 1–2 位可手写、秒可选、非法文本不识别',()=>{
  expect(parseRecordHeading('14:30')).toEqual({time:'14:30'});
  expect(parseRecordHeading('9:05')).toEqual({time:'09:05'});
  expect(parseRecordHeading('9:05:07')).toEqual({time:'09:05:07'});
  expect(parseRecordHeading('25:00')).toBeUndefined();
  expect(parseRecordHeading('14:5')).toBeUndefined();
  expect(parseRecordHeading('14:30:5')).toBeUndefined();
  expect(parseRecordHeading('14:30:61')).toBeUndefined();
  expect(parseRecordHeading('随手记')).toBeUndefined();
  expect(parseRecordHeading('')).toBeUndefined();
 });
 it('解析标题化记录：正文整块原样、H4 归属记录、非时间标题切断、围栏内不切块',()=>{
  const text=['---','tags:','  - daily','---','##  记录','',
   '### 14:30','第一条记录 #标签','#### 小节','正文续','',
   '### 09:05','第二条','','### 25:00','不是时间','','### 随笔','不是记录','',
   '### 9:05:30','第三条 [[Notes/A]]','```md','## 记录','### 08:00 代码里的不算','```','',
   '## 其他','### 09:05','不在记录章节',''].join('\n');
  const rows=scanRecords(text,'Daily/2026-10-15.md','2026-10-15');
  expect(rows.map(row=>[row.time,row.heading,row.text,row.line,row.lastLine])).toEqual([
   ['14:30','14:30','第一条记录 #标签\n#### 小节\n正文续',6,9],
   ['09:05','09:05','第二条',11,12],
   ['09:05:30','9:05:30','第三条 [[Notes/A]]\n```md\n## 记录\n### 08:00 代码里的不算\n```',20,25],
  ]);
 });
 it('无正文的空时间标题不识别为记录；章节前的顶层围栏与 frontmatter 跳过',()=>{
  const text=['---','x: 1','---','```md','## 记录','### 08:00 围栏里的假记录','```','## 记录','','### 09:00','','### 10:00','下一条',''].join('\n');
  const rows=scanRecords(text,'Daily/2026-10-15.md','2026-10-15');
  expect(rows.map(row=>[row.time,row.text,row.line])).toEqual([['10:00','下一条',11]]);
 });
 it('序列化与解析互为往返：多行、空行与表格保持原样',()=>{
  const body='第一段 #标签\n\n第二段 [[Notes/A]]\n\n| 方案 | 说明 |\n| --- | --- |\n| 表格 | 记录正文里随便用 |';
  expect(composeRecord(body,'14:30:25')).toBe('### 14:30:25\n'+body);
  const rows=scanRecords('## 记录\n'+composeRecord(body,'14:30:25')+'\n','Daily/2026-10-15.md','2026-10-15');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({time:'14:30:25',heading:'14:30:25',text:body,line:1,lastLine:8});
 });
 it('快照按日期倒序、时间倒序且秒参与排序；读取失败只计数',async()=>{
  const f=fixture({'Daily/2026-10-14.md':'## 记录\n### 08:00\n昨天早\n\n### 08:00:30\n秒级更晚\n','Daily/2026-10-15.md':'## 记录\n### 09:00\n今天\n','Daily/其他.md':'## 记录\n### 07:00\n不是日期文件\n'});
  const rows=await snapshot(f);
  expect(rows.map(row=>row.date+' '+row.time+' '+row.text)).toEqual(['2026-10-15 09:00 今天','2026-10-14 08:00:30 秒级更晚','2026-10-14 08:00 昨天早']);
  const ghost='Daily/2026-10-16.md';const stat=f.store.stat.bind(f.store);const children=f.store.children.bind(f.store);
  f.store.stat=async path=>path===ghost?{path,folder:false,mtime:0}:stat(path);
  f.store.children=async path=>path==='Daily'?[...await children(path),{path:ghost,folder:false,mtime:0}]:children(path);
  f.store.read=async path=>{if(path===ghost)throw Error('unreadable');return f.files[path];};
  f.data.invalidate();
  f.records.markDirty(ghost);
  const withFailure=await f.records.snapshot();
  expect(withFailure.failures).toBe(1);
  expect(withFailure.items.length).toBe(rows.length);
  const retried=await f.records.snapshot();
  expect(retried.failures).toBe(1);
  expect(retried.items.length).toBe(rows.length);
 });
 it('持续编辑只替换标题以下正文，标题字节不动，连续保存与并发拒绝照旧',async()=>{
  const path='Daily/2026-10-10.md';const f=fixture({[path]:'## 记录\r\n### 09:20\r\n历史原文\r\n\r\n### 10:00\r\n相邻记录\r\n\r\n## 其他\r\n保留正文\r\n'});
  const original=find(await snapshot(f),'历史原文');
  const first=await f.records.edit(original,{text:'第一版\n补充内容'});
  expect(first).toMatchObject({path,date:'2026-10-10',time:'09:20',heading:'09:20',text:'第一版\n补充内容',line:original.line});
  expect(first.version).not.toBe(original.version);
  const second=await f.records.edit(first,{text:'第二版'});
  expect(second.version).toBe('### 09:20\n第二版');expect(second.lastLine).toBe(original.line+1);
  expect(f.files[path]).toBe('## 记录\r\n### 09:20\r\n第二版\r\n\r\n### 10:00\r\n相邻记录\r\n\r\n## 其他\r\n保留正文\r\n');
  f.files[path]=f.files[path].replace('第二版','外部修改');
  await expect(f.records.edit(second,{text:'不应覆盖'})).rejects.toMatchObject({code:'stale'});
  expect(f.files[path]).toContain('外部修改');expect(f.files[path]).not.toContain('不应覆盖');
 });
 it('编辑写回：表格与围栏整块写回并保持往返一致',async()=>{
  const f=fixture({'Daily/2026-10-15.md':'## 记录\n\n### 14:30\n原内容\n\n### 09:00\n稳定\n'});
  const target=find(await snapshot(f),'原内容');
  await f.records.edit(target,{text:'说明\n```ts\nconst x = 1\n\nconsole.log(x)\n```'});
  expect(await f.data.read('Daily/2026-10-15.md')).toBe('## 记录\n\n### 14:30\n说明\n```ts\nconst x = 1\n\nconsole.log(x)\n```\n\n### 09:00\n稳定\n');
  const round=find(await snapshot(f),'说明');
  expect(round.text).toBe('说明\n```ts\nconst x = 1\n\nconsole.log(x)\n```');
 });
 it('编辑拒绝：版本漂移、重复块、空内容、行首 #~### 标题、控制字符与未闭合注释',async()=>{
  const f=fixture({'Daily/2026-10-15.md':'## 记录\n### 14:30\n原内容\n\n### 09:00\n稳定\n'});
  const target=find(await snapshot(f),'原内容');
  f.files['Daily/2026-10-15.md']='## 记录\n### 15:00\n被别人改过\n\n### 09:00\n稳定\n';f.data.invalidate();f.records.markDirty('Daily/2026-10-15.md');
  await expect(f.records.edit(target,{text:'新内容'})).rejects.toMatchObject({code:'stale'});
  f.files['Daily/2026-10-15.md']='## 记录\n### 10:00\n完全相同\n\n### 10:00\n完全相同\n';f.data.invalidate();f.records.markDirty('Daily/2026-10-15.md');
  const duplicated=find(await snapshot(f),'完全相同');
  await expect(f.records.edit(duplicated,{text:'改一下'})).rejects.toMatchObject({code:'stale'});
  f.files['Daily/2026-10-15.md']='## 记录\n### 14:30\n原内容\n';f.data.invalidate();f.records.markDirty('Daily/2026-10-15.md');
  const fresh=find(await snapshot(f),'原内容');
  await expect(f.records.edit(fresh,{text:'   '})).rejects.toThrow('记录内容不能为空');
  await expect(f.records.edit(fresh,{text:'切断\n## 小节'})).rejects.toThrow('不能包含行首 # 到 ### 的标题行');
  await expect(f.records.edit(fresh,{text:'### 15:00 假记录'})).rejects.toThrow('不能包含行首 # 到 ### 的标题行');
  await expect(f.records.edit(fresh,{text:'# 一级也拒绝'})).rejects.toThrow('不能包含行首 # 到 ### 的标题行');
  await expect(f.records.edit(fresh,{text:'坏内容\x07'})).rejects.toThrow('不能包含控制字符');
  await expect(f.records.edit(fresh,{text:'长'.repeat(10001)})).rejects.toThrow('记录内容最多 10000 字');
  await expect(f.records.edit(fresh,{text:'正常行\n<!-- 未闭合'})).rejects.toThrow('无法解析为完整的记录块');
  expect(await f.data.read('Daily/2026-10-15.md')).toBe('## 记录\n### 14:30\n原内容\n');
 });
 it('编辑放行：四级以内不算切断，普通行内注释与标签保留',async()=>{
  const f=fixture({'Daily/2026-10-15.md':'## 记录\n### 14:30\n原内容\n'});
  const target=find(await snapshot(f),'原内容');
  const kept=await f.records.edit(target,{text:'四级小节\n#### 内部标题一\n#### 内部标题二'});
  expect(kept.text).toBe('四级小节\n#### 内部标题一\n#### 内部标题二');
  const commented=await f.records.edit(kept,{text:'注释保留 <!-- 备注 --> #标签'});
  expect(commented.text).toBe('注释保留 <!-- 备注 --> #标签');
  expect(await f.data.read('Daily/2026-10-15.md')).toBe('## 记录\n### 14:30\n注释保留 <!-- 备注 --> #标签\n');
 });
 it('删除记录：连同标题与后随空行移除，可撤销；原日记继续编辑后拒绝自动撤销',async()=>{
  const f=fixture({'Daily/2026-10-15.md':'## 记录\n\n### 14:30\n要删掉的\n\n### 09:00\n保留\n## 其他\n保留\n'});
  const original=f.files['Daily/2026-10-15.md'];
  const target=find(await snapshot(f),'要删掉的');
  const {undo}=await f.records.remove(target);
  expect(await f.data.read('Daily/2026-10-15.md')).toBe('## 记录\n\n### 09:00\n保留\n## 其他\n保留\n');
  await undo();
  expect(await f.data.read('Daily/2026-10-15.md')).toBe(original);
  const again=await f.records.remove(find(await snapshot(f),'要删掉的'));
  f.files['Daily/2026-10-15.md']='## 记录\n\n### 09:00\n保留\n手工改动\n';f.data.invalidate();
  await expect(again.undo()).rejects.toThrow('原日记已继续编辑，无法自动撤销，请从日记历史恢复');
 });
 it('写回边界：非日记文件与非日记目录拒绝，不触碰正文',async()=>{
  const f=fixture({'Daily/2026-10-15.md':'## 记录\n### 14:30\n正文\n','Notes/暂存.md':'## 记录\n### 14:30\n正文\n'});
  const frozen='## 记录\n### 14:30\n正文\n';const stray={path:'Notes/暂存.md',date:'2026-10-15',time:'14:30',heading:'14:30',text:'正文',line:1,lastLine:2,version:'### 14:30\n正文'};
  await expect(f.records.edit(stray,{text:'改写'})).rejects.toMatchObject({code:'forbidden'});
  await expect(f.records.remove(stray)).rejects.toMatchObject({code:'forbidden'});
  expect(f.files['Notes/暂存.md']).toBe(frozen);
  expect((await f.records.snapshot()).items.map(row=>row.path)).toEqual(['Daily/2026-10-15.md']);
  f.settings.policy.excludePaths=['Daily'];f.data.updateSettings(f.settings);
  await expect(f.records.snapshot()).rejects.toMatchObject({code:'missing'});
 });
 it('冲突后重新读取给出准确分类：重复内容、唯一原文可重试、被改动则无法原位保存',async()=>{
  const path='Daily/2026-10-15.md';const f=fixture({[path]:'## 记录\n### 10:00\n完全相同\n\n### 10:00\n完全相同\n'});
  const duplicated=find(await snapshot(f),'完全相同');
  await expect(f.records.edit(duplicated,{text:'改一下'})).rejects.toMatchObject({code:'stale'});
  expect(await f.records.reload(duplicated)).toMatchObject({count:2,row:null});
  f.files[path]='## 记录\n### 10:00\n完全相同\n';f.data.invalidate();
  const unique=await f.records.reload(duplicated);expect(unique.count).toBe(1);expect(unique.row?.text).toBe('完全相同');
  await f.records.edit(unique.row!,{text:'改一下'});expect(f.files[path]).toBe('## 记录\n### 10:00\n改一下\n');
  expect(await f.records.reload(duplicated)).toMatchObject({count:0,row:null});
 });
});

describe('记录派生索引',()=>{
 function trackReads(f:ReturnType<typeof fixture>){
  const paths:string[]=[];const read=f.store.read.bind(f.store);
  f.store.read=async path=>{paths.push(path);return read(path);};
  return {paths,reset:()=>{paths.length=0;}};
 }
 function vaultEdit(f:ReturnType<typeof fixture>,path:string,text:string){f.files[path]=text;f.data.invalidate(path);f.records.markDirty(path);}

 it('冷启动全量读一次；改一篇日记后只重读那一篇，内容立即更新',async()=>{
  const f=fixture({'Daily/2026-10-14.md':'## 记录\n### 08:00\n昨天\n','Daily/2026-10-15.md':'## 记录\n### 09:00\n今天\n'});
  const reads=trackReads(f);
  expect((await f.records.snapshot()).items.map(row=>row.text)).toEqual(['今天','昨天']);
  expect([...reads.paths].sort()).toEqual(['Daily/2026-10-14.md','Daily/2026-10-15.md']);
  reads.reset();
  vaultEdit(f,'Daily/2026-10-15.md','## 记录\n### 09:00\n今天改过\n');
  expect((await f.records.snapshot()).items.map(row=>row.text)).toEqual(['今天改过','昨天']);
  expect(reads.paths).toEqual(['Daily/2026-10-15.md']);
 });
 it('索引不改变结果：增量重扫与整块重建的条目、顺序、行号与版本逐字段一致',async()=>{
  const f=fixture({'Daily/2026-10-14.md':'## 记录\n### 08:00\n昨天早\n','Daily/2026-10-15.md':'## 记录\n### 09:00\n今天\n'});
  await f.records.snapshot();
  vaultEdit(f,'Daily/2026-10-14.md','## 记录\n### 21:00\n昨天晚\n\n### 08:00\n昨天早\n续行\n');
  const warm=await f.records.snapshot();
  expect(warm.items.map(row=>[row.date,row.time,row.text,row.line,row.lastLine])).toEqual([
   ['2026-10-15','09:00','今天',1,2],
   ['2026-10-14','21:00','昨天晚',1,2],
   ['2026-10-14','08:00','昨天早\n续行',4,6],
  ]);
  expect(warm.items[1].version).toBe('### 21:00\n昨天晚');
  const rebuilt=await f.records.snapshot(true);
  expect(warm.items).toEqual(rebuilt.items);
  expect(warm.failures).toBe(rebuilt.failures);
 });
 it('新建日记只读新文件；删除与改名后条目消失',async()=>{
  const f=fixture({'Daily/2026-10-14.md':'## 记录\n### 08:00\n昨天\n','Daily/2026-10-15.md':'## 记录\n### 09:00\n今天\n'});
  const reads=trackReads(f);
  await f.records.snapshot();
  reads.reset();
  f.files['Daily/2026-10-16.md']='## 记录\n### 10:00\n明天\n';f.data.invalidate('Daily/2026-10-16.md');f.records.markDirty('Daily/2026-10-16.md');
  expect((await f.records.snapshot()).items.map(row=>row.text)).toEqual(['明天','今天','昨天']);
  expect(reads.paths).toEqual(['Daily/2026-10-16.md']);
  reads.reset();
  delete f.files['Daily/2026-10-16.md'];f.data.onDelete('Daily/2026-10-16.md');f.records.dropPath('Daily/2026-10-16.md');
  expect((await f.records.snapshot()).items.map(row=>row.text)).toEqual(['今天','昨天']);
  expect(reads.paths).toEqual([]);
  reads.reset();
  f.files['Daily/2026-10-17.md']=f.files['Daily/2026-10-14.md'];delete f.files['Daily/2026-10-14.md'];
  f.data.onRename('Daily/2026-10-14.md','Daily/2026-10-17.md');
  f.records.dropPath('Daily/2026-10-14.md');f.records.markDirty('Daily/2026-10-17.md');
  expect((await f.records.snapshot()).items.map(row=>row.date+' '+row.text)).toEqual(['2026-10-17 昨天','2026-10-15 今天']);
  expect(reads.paths).toEqual(['Daily/2026-10-17.md']);
  reads.reset();
  delete f.files['Daily/2026-10-15.md'];f.data.invalidate('Daily/2026-10-15.md');f.records.markDirty('Daily/2026-10-15.md');
  expect((await f.records.snapshot()).items.map(row=>row.text)).toEqual(['昨天']);
  expect(reads.paths).toEqual([]);
 });
 it('读取失败的日记照旧计数，下一次刷新自动重试并回到 0',async()=>{
  const target='Daily/2026-10-15.md';
  const f=fixture({'Daily/2026-10-14.md':'## 记录\n### 08:00\n昨天\n',[target]:'## 记录\n### 09:00\n今天\n'});
  const reads=trackReads(f);const ok=f.store.read.bind(f.store);let broken=true;
  f.store.read=async path=>{if(path===target&&broken){broken=false;throw Error('unreadable');}return ok(path);};
  const first=await f.records.snapshot();
  expect(first.failures).toBe(1);
  expect(first.items.map(row=>row.text)).toEqual(['昨天']);
  reads.reset();
  const second=await f.records.snapshot();
  expect(second.failures).toBe(0);
  expect(second.items.map(row=>row.text)).toEqual(['今天','昨天']);
  expect(reads.paths).toEqual([target]);
  reads.reset();
  expect((await f.records.snapshot()).failures).toBe(0);
  expect(reads.paths).toEqual([]);
 });
 it('markDirty 越界与非日记路径不进索引；排除范围收紧后条目立即消失',async()=>{
  const f=fixture({'Daily/2026-10-15.md':'## 记录\n### 09:00\n今天\n','Daily/其他.md':'## 记录\n### 07:00\n不是日期文件\n','Notes/暂存.md':'## 记录\n### 06:00\n范围外\n'});
  const reads=trackReads(f);
  await f.records.snapshot();
  reads.reset();
  f.records.markDirty('Notes/暂存.md');f.records.markDirty('Daily/其他.md');
  expect((await f.records.snapshot()).items.map(row=>row.text)).toEqual(['今天']);
  expect(reads.paths).toEqual([]);
  f.settings.policy.excludePaths=['Daily/2026-10-15.md'];f.data.updateSettings(f.settings);
  expect((await f.records.snapshot()).items).toEqual([]);
  f.records.resetIndex();
  expect((await f.records.snapshot()).items).toEqual([]);
 });
 it('插件自身写回后无需外部事件即可看到新内容：编辑 / 删除 / 撤销',async()=>{
  const path='Daily/2026-10-15.md';
  const f=fixture({[path]:'## 记录\n\n### 14:30\n原内容\n\n### 09:00\n稳定\n'});
  const reads=trackReads(f);
  const target=find(await snapshot(f),'原内容');
  reads.reset();
  await f.records.edit(target,{text:'新内容'});
  const afterEdit=await f.records.snapshot();
  expect(afterEdit.items.map(row=>row.time+' '+row.text)).toEqual(['14:30 新内容','09:00 稳定']);
  expect(reads.paths).toEqual([path]);
  reads.reset();
  const {undo}=await f.records.remove(find(afterEdit.items,'新内容'));
  expect((await f.records.snapshot()).items.map(row=>row.text)).toEqual(['稳定']);
  expect(reads.paths).toEqual([path]);
  reads.reset();
  await undo();
  expect((await f.records.snapshot()).items.map(row=>row.time+' '+row.text)).toEqual(['14:30 新内容','09:00 稳定']);
  expect(reads.paths).toEqual([path]);
 });
 it('create 创建新记录返回精确句柄与撤销，并可直接衔接 edit 原位更新与冲突保护',async()=>{
  const f=fixture({});
  const created=await f.records.create('第一段想法\n#### 细节\n补充说明');
  expect(created.row).toMatchObject({path:'Daily/2026-10-13.md',date:'2026-10-13',time:'00:01:00',heading:'00:01:00',text:'第一段想法\n#### 细节\n补充说明'});
  const updated=await f.records.edit(created.row,{text:'第一段想法\n#### 细节\n补充说明\n\n第二段续写'});
  expect(updated.heading).toBe(created.row.heading);
  const rows=await snapshot(f);
  expect(rows).toHaveLength(1);
  expect(rows[0].text).toBe('第一段想法\n#### 细节\n补充说明\n\n第二段续写');
  f.files['Daily/2026-10-13.md']=f.files['Daily/2026-10-13.md'].replace('第二段续写','外部改写');
  f.data.invalidate('Daily/2026-10-13.md');
  await expect(f.records.edit(updated,{text:'不应覆盖'})).rejects.toMatchObject({code:'stale'});
  const second=await f.records.create('第二条速记');
  expect(second.row.heading).toBe('00:01:01');
  await second.undo();
  expect((await snapshot(f)).map(item=>item.heading)).toEqual(['00:01:00']);
 });
});

describe('记录批注与原生链接',()=>{
 it('批注写入今日日记：正文首行是原生链接，别名固定「批注」，原日记不被改动',async()=>{
  const path='Daily/2026-10-10.md';
  const f=fixture({[path]:'## 记录\n### 09:20\n历史原文\n续行\n'});
  const original=find(await snapshot(f),'历史原文');
  const result=await f.records.annotate(original,'这是批注\n第二行');
  expect(result.target).toMatchObject({kind:'heading',path:'Daily/2026-10-13.md',heading:'记录'});
  expect(result.text.split('\n')[0]).toBe('[[2026-10-10#09:20|批注]]');
  expect(result.text).toBe('[[2026-10-10#09:20|批注]]\n这是批注\n第二行');
  expect(f.files[path]).toBe('## 记录\n### 09:20\n历史原文\n续行\n');
  expect(f.files['Daily/2026-10-13.md']).toBe('## 记录\n### 00:01:00\n'+result.text+'\n');
  const rows=await snapshot(f);
  const annotation=rows.find(row=>row.text.startsWith('[['))!;
  expect(annotation).toMatchObject({path:'Daily/2026-10-13.md',date:'2026-10-13',time:'00:01:00',heading:'00:01:00'});
  const source=rows.find(row=>row.heading==='09:20')!;
  expect(annotationSources(parseAnnotationLink(annotation.text),rows)).toEqual([source]);
  const again=await f.records.annotate(source,'第二条批注');
  expect(again.text.split('\n')[0]).toBe('[[2026-10-10#09:20|批注]]');
  expect(f.files['Daily/2026-10-13.md']).toBe('## 记录\n### 00:01:00\n'+result.text+'\n### 00:01:01\n'+again.text+'\n');
 });
 it('同文本标题多条时批注报歧义错误，不写任何日记',async()=>{
  const f=fixture({'Daily/2026-10-11.md':'## 记录\n### 09:05\n第一条\n\n### 09:05\n第二条\n'});
  const rows=await snapshot(f);
  const target=rows.find(row=>row.text==='第一条')!;
  await expect(f.records.annotate(target,'批注')).rejects.toThrow('「09:05」标题');
  expect(f.files['Daily/2026-10-13.md']).toBeUndefined();
 });
 it('批注别名不照抄原文：超长原文、跨年日期与秒级时间都不进别名',async()=>{
  const f=fixture({'Daily/2025-11-02.md':'## 记录\n### 09:00:05\n'+('很长的原文'.repeat(20))+'\n'});
  const rows=await snapshot(f);
  const long=rows.find(row=>row.heading==='09:00:05')!;
  const result=await f.records.annotate(long,'批一');
  expect(result.text.split('\n')[0]).toBe('[[2025-11-02#09:00:05|批注]]');
 });
 it('批注正文可选，仍校验控制字符和行首标题',async()=>{
  const path='Daily/2026-10-10.md';
  const f=fixture({[path]:'## 记录\n### 09:20\n历史原文\n'});
  const original=find(await snapshot(f),'历史原文');
  const result=await f.records.annotate(original,'   ');
  expect(result.text).toBe('[[2026-10-10#09:20|批注]]');
  expect(find(await snapshot(f),result.text).text).toBe(result.text);
  await expect(f.records.create('   ')).rejects.toThrow('记录内容不能为空');
  await expect(f.records.annotate(original,'切断\n### 10:00')).rejects.toThrow('不能包含行首');
  await expect(f.records.annotate(original,'坏\x08')).rejects.toThrow('不能包含控制字符');
  expect(f.files[path]).toBe('## 记录\n### 09:20\n历史原文\n');
  await result.undo();
  expect(f.files['Daily/2026-10-13.md']).toBe('');
 });
 it('原记录被外部改动后批注拒绝并保留草稿责任',async()=>{
  const path='Daily/2026-10-10.md';
  const f=fixture({[path]:'## 记录\n### 09:20\n历史原文\n'});
  const original=find(await snapshot(f),'历史原文');
  f.files[path]='## 记录\n### 09:20\n被外部改过\n';f.data.invalidate();f.records.markDirty(path);
  await expect(f.records.annotate(original,'批注')).rejects.toMatchObject({code:'stale'});
 });
 it('批注链接解析：目标按文件名或路径匹配、锚点按标题原文匹配',()=>{
  const items=[
   {path:'Daily/2026-10-10.md',heading:'09:20',text:'x'},
   {path:'Daily/2026-10-10.md',heading:'10:00',text:'y'},
   {path:'Notes/其他.md',heading:'09:20',text:'z'},
  ] as unknown as RecordEntry[];
  expect(annotationSources(parseAnnotationLink('[[2026-10-10#09:20|批注 [10-10 09:20] 原文]]\n正文'),items)).toEqual([items[0]]);
  expect(annotationSources(parseAnnotationLink('[[Daily/2026-10-10#10:00]]\n正文'),items)).toEqual([items[1]]);
  expect(annotationSources(parseAnnotationLink('[[2026-10-99#09:20]]\n正文'),items)).toEqual([]);
  expect(annotationSources(parseAnnotationLink('[[2026-10-10#11:00]]\n正文'),items)).toEqual([]);
  expect(annotationSources(parseAnnotationLink('正文在第一行\n[[2026-10-10#09:20]]'),items)).toEqual([]);
  expect(annotationSources(parseAnnotationLink('普通文本'),items)).toEqual([]);
  expect(annotationSources(parseAnnotationLink('![[Attachments/a.png]]'),items)).toEqual([]);
  expect(annotationSources(undefined,items)).toEqual([]);
 });
 it('create 在正文含连续空行时不写盘假冲突，嵌套同名日记批注使用唯一短路径',async()=>{
  const f=fixture({
   'Daily/2026/09/10.md':'## 记录\n### 09:20\n九月原文\n',
   'Daily/2026/10/10.md':'## 记录\n### 09:20\n十月原文\n',
  });
  f.store.stat=async path=>{
   const clean=path.replace(/^\/+|\/+$/g,'');
   if(!clean||Object.keys(f.files).some(k=>k.startsWith(clean+'/')))return {path:clean,folder:true,mtime:0};
   return clean in f.files?{path:clean,folder:false,mtime:0}:null;
  };
  f.store.children=async path=>{
   const all=Object.keys(f.files);
   const prefix=path?path+'/':'';
   const out=new Map<string,{path:string;folder:boolean;mtime:number}>();
   for(const file of all){
    if(!file.startsWith(prefix))continue;
    const rest=file.slice(prefix.length);
    const slash=rest.indexOf('/');
    if(slash<0)out.set(file,{path:file,folder:false,mtime:0});
    else out.set(prefix+rest.slice(0,slash),{path:prefix+rest.slice(0,slash),folder:true,mtime:0});
   }
   return [...out.values()];
  };
  const created=await f.records.create('第一段\n\n\n第二段');
  expect(created.row.text).toBe('第一段\n\n第二段');
  expect(f.files['Daily/2026-10-13.md'].match(/### 00:01:00/g)).toHaveLength(1);
  f.data.invalidate();
  f.records=new RecordService(f.data,f.capture,{
   isDaily:relative=>/^\d{4}\/\d{2}\/\d{2}\.md$/.test(relative),
   date:relative=>relative.replace(/\.md$/,'').replace(/\//g,'-'),
  });
  const nestedRows=await snapshot(f);
  const octRow=nestedRows.find(row=>row.path==='Daily/2026/10/10.md')!;
  const noteResult=await f.records.annotate(octRow,'嵌套批注');
  expect(noteResult.text.split('\n')[0]).toBe('[[Daily/2026/10/10#09:20|批注]]');
 });
 it('日记来源未配置时 isDaily 安全返回 false，create 全文回扫失败时回滚磁盘追加',async()=>{
  const unconfigured=fixture({});
  unconfigured.capture.environment.daily=()=>null;
  expect(unconfigured.records.isDaily('Notes/A.md')).toBe(false);

  const initial='## 记录\n### 00:00:00\n```ts\n未闭合历史围栏\n';
  const broken=fixture({'Daily/2026-10-13.md':initial});
  await expect(broken.records.create('会被吞掉的新记录')).rejects.toMatchObject({code:'conflict'});
  expect(broken.files['Daily/2026-10-13.md']).toBe(initial);
 });
});

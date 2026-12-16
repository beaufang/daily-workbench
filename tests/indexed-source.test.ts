import { describe, expect, it } from 'vitest';
import { IndexedSource, type IndexedReader, type IndexedSnapshot } from '../src/indexed-source';

interface Item {path:string;text:string}
const a='Daily/2026-10-14.md';const b='Daily/2026-10-15.md';
function deferred<T=void>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>resolve=done);return {promise,resolve};}
function fixture(initial:Record<string,string>={[a]:'原文'}){
 const files={...initial};const visits:string[]=[];const excluded=new Set<string>();
 let config={root:'Daily',format:'YYYY-MM-DD'};
 const data={
  allowed:(path:string)=>!excluded.has(path),
  invalidate:(path?:string)=>{visits.push('invalidate:'+path);},
  async list(root:string){visits.push('list:'+root);return Object.keys(files).filter(path=>path.startsWith(root+'/')).map(path=>({path,folder:false}));},
  async stat(path:string){visits.push('stat:'+path);return path in files?{path,folder:false}:null;},
  async read(path:string){visits.push('read:'+path);if(!(path in files))throw Error('missing');return files[path];}
 };
 const adapter={isDaily:(relative:string)=>/^\d{4}-\d{2}-\d{2}\.md$/.test(relative),parse:(text:string,path:string):Item|null=>({path,text})};
 const source=new IndexedSource(data,()=>config,adapter);
 return {source,data,adapter,files,visits,excluded,setConfig:(value:typeof config)=>config=value};
}
const items=(snapshot:IndexedSnapshot<Item>)=>snapshot.files.flatMap(file=>file.ok?[file.items]:[]);
function holdRead(f:ReturnType<typeof fixture>,path=a){
 const started=deferred();const release=deferred();const read=f.data.read;let first=true;
 f.data.read=async current=>{const text=await read(current);if(current===path&&first){first=false;started.resolve();await release.promise;}return text;};
 return {started:started.promise,release:()=>release.resolve()};
}

describe('日记派生索引的一致性与恢复',()=>{
 it('冷启动只枚举一次，暖索引只重扫脏路径',async()=>{
  const f=fixture({[a]:'甲',[b]:'乙'});await f.source.collect();f.visits.length=0;
  expect(items(await f.source.collect()).map(row=>row.text)).toEqual(['甲','乙']);expect(f.visits).toEqual([]);
  f.files[b]='乙更新';f.source.markDirty(b);
  expect(items(await f.source.collect()).map(row=>row.text)).toEqual(['甲','乙更新']);expect(f.visits).toEqual(['stat:'+b,'read:'+b]);
 });
 it('并发冷快照复用同一索引，不重复枚举或交错读取',async()=>{
  const f=fixture();const held=holdRead(f);const first=f.source.collect();await held.started;
  const second=f.source.collect();held.release();
  expect(await second).toEqual(await first);expect(f.visits).toEqual(['list:Daily','read:'+a]);
 });
 it('外部快照等待写回事务结束，事务内读取不再次排队',async()=>{
  const f=fixture();const entered=deferred();const release=deferred();let readFinished=false;
  const write=f.source.run(async reader=>{expect(items(await reader.collect())[0].text).toBe('原文');entered.resolve();await release.promise;f.files[a]='写后';f.source.invalidate(a);});
  await entered.promise;const read=f.source.collect().then(value=>{readFinished=true;return value;});
  await Promise.resolve();expect(readFinished).toBe(false);release.resolve();await write;
  expect(items(await read)[0].text).toBe('写后');
 });
 it('写回排在未完成的快照后面，不能改到扫描中间',async()=>{
  const f=fixture();const held=holdRead(f);const read=f.source.collect();await held.started;let wrote=false;
  const write=f.source.run(async()=>{wrote=true;f.files[a]='写后';f.source.invalidate(a);});
  await Promise.resolve();expect(wrote).toBe(false);held.release();
  expect(items(await read)[0].text).toBe('原文');await write;expect(items(await f.source.collect())[0].text).toBe('写后');
 });
 it('失败事务不毒化队列，事务 reader 不允许逃逸',async()=>{
  const f=fixture();let escaped!:IndexedReader<Item>;
  await expect(f.source.run(async reader=>{escaped=reader;throw Error('写回失败');})).rejects.toThrow('写回失败');
  await expect(escaped.collect()).rejects.toThrow('已离开写回事务');
  expect(items(await f.source.collect())[0].text).toBe('原文');
 });
 it('同一事务内并发请求的读取仍然串行',async()=>{
  const f=fixture();const held=holdRead(f);
  const work=f.source.run(async reader=>{const first=reader.collect();const second=reader.collect();await held.started;expect(f.visits.filter(visit=>visit==='list:Daily')).toHaveLength(1);held.release();return Promise.all([first,second]);});
  const [first,second]=await work;expect(first).toEqual(second);expect(f.visits.filter(visit=>visit==='read:'+a)).toHaveLength(1);
 });
 it('冷扫描中原路径被修改，返回前补扫并丢弃旧读数',async()=>{
  const f=fixture();const held=holdRead(f);const read=f.source.collect();await held.started;
  f.files[a]='新正文';f.source.markDirty(a);held.release();
  expect(items(await read)).toEqual([{path:a,text:'新正文'}]);expect(f.visits.filter(visit=>visit==='list:Daily')).toHaveLength(1);
  expect(f.visits.filter(visit=>visit==='read:'+a)).toHaveLength(2);
 });
 it('冷扫描枚举后新建的日记不丢失，也不触发全量重扫',async()=>{
  const f=fixture();const held=holdRead(f);const read=f.source.collect();await held.started;
  f.files[b]='新日记';f.source.markDirty(b);held.release();
  expect(items(await read)).toEqual([{path:a,text:'原文'},{path:b,text:'新日记'}]);expect(f.visits.filter(visit=>visit.startsWith('list:'))).toEqual(['list:Daily']);
 });
 it('冷扫描中删除已经扫过的日记，不被暂存结果重新加入',async()=>{
  const f=fixture({[a]:'甲',[b]:'乙'});const held=holdRead(f,b);const read=f.source.collect();await held.started;
  delete f.files[a];f.source.dropPath(a);held.release();
  expect(items(await read)).toEqual([{path:b,text:'乙'}]);expect((await f.source.collect()).failures).toBe(0);
 });
 it('冷扫描中改名的旧路径不复活，新路径被增量接住',async()=>{
  const f=fixture();const held=holdRead(f);const read=f.source.collect();await held.started;
  f.files[b]=f.files[a];delete f.files[a];f.source.dropPath(a);f.source.markDirty(b);held.release();
  expect(items(await read)).toEqual([{path:b,text:'原文'}]);
 });
 it('暖索引重扫中再次修改，返回最新正文并保留增量读取',async()=>{
  const f=fixture();await f.source.collect();f.source.markDirty(a);f.visits.length=0;
  const held=holdRead(f);const read=f.source.collect();await held.started;f.files[a]='再次改动';f.source.markDirty(a);held.release();
  expect(items(await read)).toEqual([{path:a,text:'再次改动'}]);expect(f.visits.some(visit=>visit.startsWith('list:'))).toBe(false);
 });
 it('扫描中的 reset 使在途结果失效，按新目录重新建立索引',async()=>{
  const f=fixture();const held=holdRead(f);const read=f.source.collect();await held.started;
  delete f.files[a];f.files[b]='重建后';f.source.resetIndex();held.release();
  expect(items(await read)).toEqual([{path:b,text:'重建后'}]);expect(f.visits.filter(visit=>visit==='list:Daily')).toHaveLength(2);
 });
 it('日记配置在扫描中变化，快照只包含当前目录',async()=>{
  const f=fixture({[a]:'旧目录','Archive/2026-10-14.md':'新目录'});const held=holdRead(f);const read=f.source.collect();await held.started;
  f.setConfig({root:'Archive',format:'YYYY-MM-DD'});held.release();
  expect(items(await read)).toEqual([{path:'Archive/2026-10-14.md',text:'新目录'}]);expect(f.visits.filter(visit=>visit.startsWith('list:'))).toEqual(['list:Daily','list:Archive']);
 });
 it('stat 暂时失败计为失败路径，下次快照无需全量枚举即可恢复',async()=>{
  const f=fixture();await f.source.collect();f.files[a]='恢复后';f.source.markDirty(a);f.visits.length=0;
  const stat=f.data.stat;let broken=true;f.data.stat=async path=>{if(broken){broken=false;throw Error('stat unavailable');}return stat(path);};
  expect(await f.source.collect()).toEqual({files:[{ok:false}],failures:1});
  expect(items(await f.source.collect())).toEqual([{path:a,text:'恢复后'}]);expect(f.visits.some(visit=>visit.startsWith('list:'))).toBe(false);
 });
 it('read 失败每次快照只试一次，恢复后失败计数归零',async()=>{
  const f=fixture();const read=f.data.read;let attempts=0;
  f.data.read=async path=>{attempts++;if(attempts===1)throw Error('unreadable');return read(path);};
  expect((await f.source.collect()).failures).toBe(1);expect(attempts).toBe(1);
  expect(items(await f.source.collect())).toEqual([{path:a,text:'原文'}]);expect(attempts).toBe(2);expect((await f.source.collect()).failures).toBe(0);expect(attempts).toBe(2);
 });
 it('持续外部修改不会饿死队列，停止修改后仍可重试',async()=>{
  const f=fixture();const read=f.data.read;let changing=true;
  f.data.read=async path=>{const text=await read(path);if(changing)f.source.markDirty(path);return text;};
  await expect(f.source.collect()).rejects.toMatchObject({code:'stale'});expect(f.visits.filter(visit=>visit==='read:'+a)).toHaveLength(4);
  changing=false;await f.source.run(async()=>{f.files[a]='稳定后';f.source.invalidate(a);});
  expect(items(await f.source.collect())).toEqual([{path:a,text:'稳定后'}]);
 });
 it('全量枚举失败后保持冷状态，下一次重试不返回残缺索引',async()=>{
  const f=fixture();await f.source.collect();const list=f.data.list;let broken=true;
  f.data.list=async root=>{if(broken){broken=false;throw Error('list unavailable');}return list(root);};
  await expect(f.source.collect(true)).rejects.toThrow('list unavailable');f.files[b]='新增';
  expect(items(await f.source.collect())).toEqual([{path:a,text:'原文'},{path:b,text:'新增'}]);
 });
 it('来源配置错误保持原错误，不能被降级为读取失败',async()=>{
  const f=fixture();const error=Error('日记未配置');const source=new IndexedSource(f.data,()=>{throw error;},f.adapter);
  await expect(source.collect()).rejects.toBe(error);await expect(source.run(reader=>reader.collect())).rejects.toBe(error);
 });
 it('不合格式、越界、准入拒绝与空解析都不进入索引',async()=>{
  const f=fixture({[a]:'正文',[b]:'空','Daily/索引.md':'索引','Daily/2026-10-16.md':'拒绝'});f.excluded.add('Daily/2026-10-16.md');
  const source=new IndexedSource(f.data,()=>({root:'Daily',format:'YYYY-MM-DD'}),{...f.adapter,admit:relative=>!relative.startsWith('2026-10-14'),parse:(text,path)=>text==='空'?null:{path,text}});
  expect(await source.collect()).toEqual({files:[],failures:0});expect(f.visits.filter(visit=>visit.startsWith('read:'))).toEqual(['read:'+b]);
 });
 it('全量冷启动并发扫描保持输入顺序并限制并发数，非日记 markDirty 不改变索引版本',async()=>{
  const files:Record<string,string>={};
  for(let i=0;i<24;i++){
   const day=String(i+1).padStart(2,'0');
   files[`Daily/2026-10-${day}.md`]=`body-${day}`;
  }
  const f=fixture(files);
  let active=0;let maxActive=0;
  const origRead=f.data.read.bind(f.data);
  f.data.read=async path=>{
   active++;if(active>maxActive)maxActive=active;
   await new Promise(resolve=>setTimeout(resolve,path.endsWith('01.md')?15:2));
   try{return await origRead(path);}finally{active--;}
  };
  const v0=f.source.version;
  const snap=await f.source.collect();
  expect(maxActive).toBeGreaterThan(1);
  expect(maxActive).toBeLessThanOrEqual(16);
  expect(snap.files.map(x=>x.ok?x.items.path:'')).toEqual(Object.keys(files));
  const v1=f.source.version;
  expect(v1).toBeGreaterThan(v0);
  f.source.markDirty('Notes/unrelated.md');
  expect(f.source.version).toBe(v1);
  expect(f.source.isWarm).toBe(true);
 });
 it('库根目录作为日记目录且格式无斜杠时使用 listDirect 仅扫顶层，不递归全库并忽略子目录同名日记',async()=>{
  const files:Record<string,string>={'2026-10-14.md':'顶层日记','Notes/2026-10-14.md':'子目录同名文件'};
  const visits:string[]=[];
  const data={
   allowed:()=>true,
   invalidate:(path?:string)=>{visits.push('invalidate:'+path);},
   async list(root:string){visits.push('list:'+root);return Object.keys(files).map(path=>({path,folder:false}));},
   async listDirect(folder=''){visits.push('listDirect:'+folder);return Object.keys(files).filter(p=>!p.includes('/')).map(path=>({path,folder:false}));},
   async stat(path:string){visits.push('stat:'+path);return path in files?{path,folder:false}:null;},
   async read(path:string){visits.push('read:'+path);return files[path];}
  };
  const source=new IndexedSource(data,()=>({root:'',format:'YYYY-MM-DD'}),{isDaily:(rel)=>/^\d{4}-\d{2}-\d{2}\.md$/.test(rel),parse:(text,path):Item=>({path,text})});
  const snap=await source.collect();
  expect(items(snap)).toEqual([{path:'2026-10-14.md',text:'顶层日记'}]);
  expect(visits).toEqual(['listDirect:','read:2026-10-14.md']);
  expect(source.inDaily('2026-10-14.md')).toBe(true);
  expect(source.inDaily('Notes/2026-10-14.md')).toBe(false);
 });
});

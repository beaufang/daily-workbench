import { describe, it, expect } from 'vitest';
import { HomeDataService } from '../src/data-service';
import type { SafeStore } from '../src/source';
import { defaultSettings } from '../src/settings';

function fixture() {
 const visits:string[]=[];
 const files:Record<string,string>={'Notes/A.md':'hello [[Private/marker|secret]] ![[Notes/key.pem]] [[Notes/B]]','Notes/B.md':'world','Notes/secret.md':'FORBIDDEN','Notes/Private/marker.md':'FORBIDDEN'};
 const dirs=['Notes','Notes/Private'];
 const store:SafeStore={
  async children(path){visits.push('children:'+path);return path?direct(path):roots();},
  async stat(path){visits.push('stat:'+path);if(dirs.includes(path))return {path,folder:true};return Object.hasOwn(files,path)?{path,folder:false,mtime:1}:null;},
  async metadata(){return {aliases:[]};},
  async read(path){visits.push('read:'+path);return files[path];},
  async process(path,transform){files[path]=transform(files[path]);return files[path];},
  async create(path,text){files[path]=text;},async mkdir(){}
 };
 function direct(path:string){return [...dirs.map(dir=>({path:dir,folder:true})),...Object.keys(files).map(file=>({path:file,folder:false}))].filter(entry=>entry.path.startsWith(path+'/')&&!entry.path.slice(path.length+1).includes('/'));}
 function roots(){return [...dirs.map(dir=>({path:dir,folder:true})),...Object.keys(files).map(file=>({path:file,folder:false}))].filter(entry=>!entry.path.includes('/'));}
 return {visits,store,files,dirs};
}

function tree(files:Record<string,string>,dirs:string[],visits?:string[]):SafeStore{
 function direct(path:string){return [...dirs.map(dir=>({path:dir,folder:true})),...Object.keys(files).map(file=>({path:file,folder:false}))].filter(entry=>entry.path.startsWith(path+'/')&&!entry.path.slice(path.length+1).includes('/'));}
 function roots(){return [...dirs.map(dir=>({path:dir,folder:true})),...Object.keys(files).map(file=>({path:file,folder:false}))].filter(entry=>!entry.path.includes('/'));}
 return {
  async children(path){visits?.push('children:'+path);return path?direct(path):roots();},
  async stat(path){visits?.push('stat:'+path);if(dirs.includes(path))return {path,folder:true};return Object.hasOwn(files,path)?{path,folder:false,mtime:1}:null;},
  async metadata(){return {};},
  async read(path){visits?.push('read:'+path);return files[path];},
  async process(path,transform){files[path]=transform(files[path]);return files[path];},
  async create(path,text){files[path]=text;},async mkdir(){}
 };
}

describe('安全来源公共契约',()=>{
 it('新建同名文件后，短链接候选立即重新检查歧义',async()=>{const files:Record<string,string>={'Home.md':'[[Course|课程]]','Notes/Course.md':'课程原文'};const data=new HomeDataService(tree(files,['Notes','Notes/Other']),defaultSettings());expect((await data.preview('Home.md')).text).toBe('课程');await data.create('Notes/Other/Course.md','另一课程');const next=await data.preview('Home.md');expect(next.text).toBe('');expect(next.links).toEqual([]);});
 it('摘要中的裸凭据文件名也遵循禁止来源规则',()=>{const {store,visits}=fixture();const data=new HomeDataService(store,defaultSettings());expect(data.sanitize('.env .env.local id_rsa id_ed25519 credentials.json token.json secret.key', 'Notes/A.md')).toEqual({text:'      ',links:[]});expect(visits).toEqual([]);});
 it('完整排除路径不能改按相对路径解析，链接标签和整个子文件引用均被清除',()=>{const {store,visits}=fixture();const settings=defaultSettings();settings.policy.excludePaths=['Notes/Blocked'];const data=new HomeDataService(store,settings);expect(data.sanitize('[[Notes/Blocked/A|禁止标签]] Notes/Blocked/A.md', 'Notes/Home.md')).toEqual({text:' ',links:[]});expect(visits).toEqual([]);});
 it('删除文件夹事件后，其已缓存子文件不能返回删除前正文',async()=>{const {store,visits}=fixture();const data=new HomeDataService(store,defaultSettings());expect(await data.read('Notes/B.md')).toBe('world');store.read=async path=>{visits.push('read:'+path);throw Error('missing');};data.onDelete('Notes');await expect(data.read('Notes/B.md')).rejects.toThrow('来源不可用');expect(visits).toEqual(['read:Notes/B.md','read:Notes/B.md']);});
 it('持久路径与两种事件分隔符统一规范化后跟随文件夹重命名和删除',()=>{const {store,visits}=fixture();const settings=defaultSettings();settings.policy.excludePaths=['Notes\\Folder\\blocked.md'];settings.history=[{path:'Notes\\Folder\\A.md',openedAt:1}];settings.recordLinks=[{name:'A',path:'Notes/Folder/A.md'}];settings.featureSettings.learning={record:{kind:'note',path:'Notes\\Folder\\A.md'}};const data=new HomeDataService(store,settings);data.onRename('Notes/Folder','Notes\\Renamed');expect(settings.policy).toEqual({excludePaths:['Notes/Renamed/blocked.md']});expect(settings.recordLinks[0].path).toBe('Notes/Renamed/A.md');expect(settings.history[0].path).toBe('Notes/Renamed/A.md');expect((settings.featureSettings.learning as any).record.path).toBe('Notes/Renamed/A.md');data.onDelete('Notes\\Renamed');expect(settings.history).toEqual([]);expect(visits).toEqual([]);});
 it('短链接只在候选中唯一解析，歧义不返回链接；失效目录链接按文件名恢复',async()=>{const visits:string[]=[];const files:Record<string,string>={'Home.md':'[[Course#Next|课程入口]] [[Old/Note]]','Notes/Course.md':'一','Notes/Other/Course.md':'二','Notes/Note.md':'三','Old/占位.md':'旧'};const data=new HomeDataService(tree(files,['Notes','Notes/Other','Old'],visits),defaultSettings());const preview=await data.preview('Home.md');expect(preview.links).toEqual([{kind:'note',path:'Notes/Note.md'}]);expect(preview.text).toBe(' Old/Note');expect(visits.filter(x=>x==='children:')).toHaveLength(1);expect(visits.some(x=>x.startsWith('metadata:')||x.startsWith('read:Notes/Course')||x.startsWith('read:Notes/Note'))).toBe(false);});
 it('章节预览只认正文标题，忽略 YAML、注释、缩进代码和较短围栏',async()=>{const {store}=fixture();store.read=async()=> '---\n# Next\nYAML\n---\n<!--\n# Next\n注释\n-->\n    # Next\n    代码\n````md\n# Next\n围栏\n```\n# Next\n仍在围栏\n````\n# Next\n真实内容\n# End\n结束';const data=new HomeDataService(store,defaultSettings());expect(await data.preview('Notes/A.md','Next')).toEqual({text:'真实内容\n',links:[],heading:'Next'});store.read=async()=> '# Next\n第一\n# Next\n第二';data.invalidate();await expect(data.preview('Notes/A.md','Next')).rejects.toMatchObject({code:'conflict'});});
 it('摘要中被排除的文件名和加密、密钥文件名不进入公开输出',()=>{const {store,visits}=fixture();const settings=defaultSettings();settings.policy.excludePaths=['Notes/blocked.md'];const data=new HomeDataService(store,settings);expect(data.sanitize('blocked.mdenc Notes/blocked.md Notes/key.pem Notes/B.md B.md', 'Notes/A.md')).toEqual({text:'   Notes/B.md B.md',links:[]});expect(visits).toEqual([]);});
 it('空库枚举返回空结果且不读取正文',async()=>{const visits:string[]=[];const data=new HomeDataService(tree({},[],visits),defaultSettings());expect(await data.list()).toEqual([]);expect(visits.some(x=>x.startsWith('read:')||x.startsWith('metadata:'))).toBe(false);});
 it('遍历全库并在元数据和读取前排除禁止来源',async()=>{const {store,visits}=fixture();const settings=defaultSettings();settings.policy.excludePaths=['Notes/secret.md'];const data=new HomeDataService(store,settings);expect((await data.list()).map(x=>x.path)).toEqual(['Notes/A.md','Notes/B.md']);expect(visits.some(x=>/secret|Private/.test(x))).toBe(false);});
 it('预览清除被排除的链接和嵌入，范围外请求没有存储访问',async()=>{const {store,visits}=fixture();const data=new HomeDataService(store,defaultSettings());const p=await data.preview('Notes/A.md');expect(p.text).toBe('hello   Notes/B');expect(p.links.map(x=>x.path)).toEqual(['Notes/B.md']);await expect(data.read('Notes/../Private/marker.md')).rejects.toThrow('来源不可用');expect(visits.filter(x=>x.startsWith('read:'))).toEqual(['read:Notes/A.md']);});
 it('目录等待期间变更排除规则后不进入目录',async()=>{const {store,visits}=fixture();let release!:(value:{path:string;folder:boolean})=>void;store.stat=()=>new Promise(resolve=>{release=resolve;});const settings=defaultSettings();const data=new HomeDataService(store,settings);const pending=data.list();await new Promise(resolve=>setTimeout(resolve,0));settings.policy.excludePaths=['Notes'];data.updateSettings(settings);release({path:'Notes',folder:true});expect(await pending).toEqual([]);expect(visits).toEqual(['children:']);});
 it('历史、记录双链和功能来源跟随重命名，进入排除范围后清除',()=>{const {store}=fixture();const settings=defaultSettings();settings.featureSettings.reading={queue:{kind:'note',path:'Notes/A.md'},filter:'video'};settings.recordLinks=[{name:'A',path:'Notes/A.md'}];const data=new HomeDataService(store,settings);data.recordOpen('Notes/A.md',10);data.onRename('Notes/A.md','Notes/C.md');expect((settings.featureSettings.reading as any).queue.path).toBe('Notes/C.md');expect(settings.recordLinks[0].path).toBe('Notes/C.md');settings.policy.excludePaths=['Notes/C.md'];data.updateSettings(settings);expect(settings.history).toEqual([]);expect(settings.featureSettings.reading).toEqual({filter:'video'});});
 it('最近打开最多五十个不同文件，重复访问更新位置，禁止事件不进入历史',()=>{const {store,visits}=fixture();const data=new HomeDataService(store,defaultSettings());for(let i=0;i<51;i++)data.recordOpen('Notes/'+i+'.md',i);data.recordOpen('Notes/Private/marker.md',100);data.recordOpen('Notes/25.md',101);const paths=data.settings.history.map(x=>x.path);expect(paths).toHaveLength(50);expect(paths[0]).toBe('Notes/25.md');expect(paths).not.toContain('Notes/0.md');expect(paths).not.toContain('Notes/Private/marker.md');expect(visits).toEqual([]);});
 it('待完成正文读取在范围取消后不能进入缓存或输出',async()=>{const {store,visits}=fixture();let release!:(value:string)=>void;store.read=()=>new Promise(resolve=>{release=resolve;});const settings=defaultSettings();const data=new HomeDataService(store,settings);const pending=data.read('Notes/A.md');settings.policy.excludePaths=['Notes/A.md'];data.updateSettings(settings);release('合成禁止标记');await expect(pending).rejects.toThrow('来源不可用');await expect(data.preview('Notes/A.md')).rejects.toThrow('来源不可用');expect(visits).toEqual([]);});
 it('禁止来源路径覆盖加密、凭据、密钥及隐藏目录的边界',async()=>{const {store,visits}=fixture();const data=new HomeDataService(store,defaultSettings());for(const path of ['Notes/.env','Notes/credentials.json','Notes/id_rsa','Notes/a.mdenc','Notes/key.pem','Notes/Private/a.md','Notes/../Outside.md']){await expect(data.read(path)).rejects.toThrow('来源不可用');}expect(visits).toEqual([]);expect(data.allowed('Notes/A.md')).toBe(true);});
 it('就地改写排除策略立即生效，不依赖对象或数组替换',()=>{const {store}=fixture();const settings=defaultSettings();const data=new HomeDataService(store,settings);
  expect(data.allowed('Notes/A.md')).toBe(true);expect(data.allowed('Notes/Blocked/A.md')).toBe(true);
  settings.policy.excludePaths.push('Notes/Blocked');
  expect(data.allowed('Notes/Blocked/A.md')).toBe(false);expect(data.allowed('Notes/A.md')).toBe(true);
  settings.policy.excludePaths.length=0;
  expect(data.allowed('Notes/Blocked/A.md')).toBe(true);});
 it('同一次修订内复用一次枚举，来源变化后重新遍历并返回当次副本',async()=>{const stats:string[]=[];const files:Record<string,string>={'Notes/A.md':'a','Notes/B.md':'b'};
  const data=new HomeDataService(tree(files,['Notes'],stats),defaultSettings());
  const first=await data.list();const walked=stats.length;const shared=await data.list();
  expect(shared.map(x=>x.path)).toEqual(first.map(x=>x.path));expect(stats.length).toBe(walked);
  shared.length=0;expect((await data.list()).map(x=>x.path)).toEqual(first.map(x=>x.path));
  await data.create('Notes/C.md','c');
  expect((await data.list()).map(x=>x.path)).toEqual(['Notes/A.md','Notes/B.md','Notes/C.md']);
  expect(stats.length).toBeGreaterThan(walked);});
 it('隐藏目录与 node_modules 不进入来源枚举',async()=>{const visits:string[]=[];const files:Record<string,string>={'Notes/A.md':'a','.zcode/tool.md':'t','Plugins/daily-workbench/node_modules/pkg/readme.md':'r'};const data=new HomeDataService(tree(files,['Notes','Plugins','Plugins/daily-workbench','Plugins/daily-workbench/node_modules','.zcode'],visits),defaultSettings());expect((await data.list()).map(x=>x.path)).toEqual(['Notes/A.md']);expect(visits.some(x=>x.includes('node_modules')||x.startsWith('stat:.zcode'))).toBe(false);});
 it('失效路径按唯一文件名恢复打开位置，歧义与排除范围返回空',async()=>{const files:Record<string,string>={'Notes/Note.md':'x','Notes/Other/Note.md':'y','Notes/Only.md':'z'};const data=new HomeDataService(tree(files,['Notes','Notes/Other']),defaultSettings());expect(await data.reopenPath('Old/Note.md')).toBeNull();expect(await data.reopenPath('Old/Only.md')).toBe('Notes/Only.md');const settings=defaultSettings();settings.policy.excludePaths=['Notes/Only.md'];const blocked=new HomeDataService(tree(files,['Notes','Notes/Other']),defaultSettings());await blocked.ensureLinkCandidates();blocked.updateSettings(settings);expect(await blocked.reopenPath('Old/Only.md')).toBeNull();});
 it('shortestLink 在候选内唯一时返回短链接，歧义返回完整路径',async()=>{const files:Record<string,string>={'Notes/Course.md':'一','Notes/Only.md':'z'};const data=new HomeDataService(tree(files,['Notes','Notes/Other']),defaultSettings());expect(data.shortestLink('Notes/Course.md')).toBe('Notes/Course');await data.ensureLinkCandidates();expect(data.shortestLink('Notes/Course.md')).toBe('Course');expect(await data.shortestLinkPath('Notes/Only.md')).toBe('Only');await data.create('Notes/Other/Course.md','二');expect(await data.shortestLinkPath('Notes/Course.md')).toBe('Notes/Course');});
 it('并发读取在写回完成后不能用旧正文投毒缓存，同路径写回严格串行',async()=>{
  const {store,files}=fixture();
  let releaseRead!:(value:string)=>void;
  let readCalls=0;
  store.read=async path=>{readCalls++;if(readCalls===1)return new Promise(resolve=>{releaseRead=resolve;});return files[path];};
  store.process=async(path,transform)=>{await new Promise(resolve=>setTimeout(resolve,5));return files[path]=transform(files[path]);};
  const data=new HomeDataService(store,defaultSettings());
  const slowRead=data.read('Notes/B.md');
  const writeA=data.process('Notes/B.md',text=>text+'-1');
  const writeB=data.process('Notes/B.md',text=>text+'-2');
  await Promise.all([writeA,writeB]);
  releaseRead('stale-world');
  await slowRead;
  expect(await data.read('Notes/B.md')).toBe('world-1-2');
 });
 it('文件名含点号时仍正确解析为 Markdown 笔记，非笔记扩展名保持原样',async()=>{
  const files:Record<string,string>={'Notes/v2.0.md':'# v2.0','Notes/Node.js.md':'# node','Notes/2026.04.01.md':'# d','Notes/shot.png':'bin'};
  const data=new HomeDataService(tree(files,['Notes']),defaultSettings());
  expect(data.hasLinkCandidates()).toBe(false);
  expect(data.resolveLink('Notes/v2.0','')).toEqual({kind:'note',path:'Notes/v2.0.md',heading:undefined});
  await data.ensureLinkCandidates();
  expect(data.hasLinkCandidates()).toBe(true);
  expect(data.resolveLink('v2.0','')).toEqual({kind:'note',path:'Notes/v2.0.md',heading:undefined});
  expect(data.resolveLink('Node.js','')).toEqual({kind:'note',path:'Notes/Node.js.md',heading:undefined});
  expect(data.resolveLink('2026.04.01','')).toEqual({kind:'note',path:'Notes/2026.04.01.md',heading:undefined});
  expect(data.resolveLink('Notes/shot.png','')).toEqual({kind:'note',path:'Notes/shot.png',heading:undefined});
 });
 it('正文失效保留目录树与链接候选，同时刷新内容版本与单文件缓存',async()=>{
  const visits:string[]=[];
  const files:Record<string,string>={'Notes/A.md':'v1','Notes/B.md':'b1'};
  const data=new HomeDataService(tree(files,['Notes'],visits),defaultSettings());
  await data.ensureLinkCandidates();
  expect((await data.list('Notes')).map(x=>x.path)).toEqual(['Notes/A.md','Notes/B.md']);
  expect(await data.read('Notes/A.md')).toBe('v1');
  const treeVer=data.treeVersion;
  const contentVer=data.contentVersion;
  const fileVer=data.fileVersion('Notes/A.md');
  visits.length=0;
  files['Notes/A.md']='v2';
  data.invalidateContent('Notes/A.md');
  expect(data.treeVersion).toBe(treeVer);
  expect(data.contentVersion).toBe(contentVer+1);
  expect(data.fileVersion('Notes/A.md')).toBe(fileVer+1);
  expect(data.hasLinkCandidates()).toBe(true);
  expect((await data.list()).map(x=>x.path)).toEqual(['Notes/A.md','Notes/B.md']);
  expect((await data.list('Notes')).map(x=>x.path)).toEqual(['Notes/A.md','Notes/B.md']);
  expect(visits).toEqual([]);
  expect(await data.read('Notes/A.md')).toBe('v2');
  await data.process('Notes/B.md',text=>text+'-next');
  expect(data.treeVersion).toBe(treeVer);
  expect(data.hasLinkCandidates()).toBe(true);
 });
 it('读取缓存受 LRU 条数上限保护且命中会刷新热度',async()=>{
  const visits:string[]=[];
  const files:Record<string,string>={};
  for(let i=0;i<520;i++)files[`Notes/N${i}.md`]=`body-${i}`;
  const data=new HomeDataService(tree(files,['Notes'],visits),defaultSettings());
  await data.read('Notes/N0.md');
  await data.read('Notes/N1.md');
  for(let i=2;i<513;i++){
   if(i===250)expect(await data.read('Notes/N0.md')).toBe('body-0');
   await data.read(`Notes/N${i}.md`);
  }
  visits.length=0;
  expect(await data.read('Notes/N0.md')).toBe('body-0');
  expect(visits).toEqual([]);
  expect(await data.read('Notes/N1.md')).toBe('body-1');
  expect(visits).toEqual(['read:Notes/N1.md']);
 });
 it('并发读取同一文件只触发一次底层读取，期间被排除时并发调用同样拒绝',async()=>{
  const {store,files}=fixture();
  let reads=0;
  let release!:(value:string)=>void;
  store.read=async path=>{reads++;if(reads===1)return new Promise(resolve=>{release=resolve;});return files[path];};
  const data=new HomeDataService(store,defaultSettings());
  const p1=data.read('Notes/A.md');
  const p2=data.read('Notes/A.md');
  release('shared-body');
  expect(await Promise.all([p1,p2])).toEqual(['shared-body','shared-body']);
  expect(reads).toBe(1);
  reads=0;
  const s1=data.read('Notes/secret.md');
  const s2=data.read('Notes/secret.md');
  data.settings.policy.excludePaths.push('Notes/secret.md');
  release('leak');
  await expect(s1).rejects.toThrow('来源不可用');
  await expect(s2).rejects.toThrow('来源不可用');
 });
 it('子目录带 mtime 列表跳过文件 stat，全库列表后子范围复用且原地修改排除立即失效',async()=>{
  const visits:string[]=[];
  const files:Record<string,string>={'Notes/A.md':'a','Daily/2026-04-01.md':'d','Archive/X.md':'x'};
  const dirs=['Notes','Daily','Archive'];
  const fastStore:SafeStore={
   async children(path){visits.push('children:'+path);return path?[...Object.keys(files).filter(f=>f.startsWith(path+'/')&&!f.slice(path.length+1).includes('/')).map(f=>({path:f,folder:false,mtime:1,size:1}))]:dirs.map(d=>({path:d,folder:true}));},
   async stat(path){visits.push('stat:'+path);return dirs.includes(path)?{path,folder:true}:(files[path]?{path,folder:false,mtime:1}:null);},
   async metadata(){return {};},
   async read(path){return files[path];},
   async process(path,fn){return files[path]=fn(files[path]);},
   async create(path,text){files[path]=text;},
   async mkdir(){}
  };
  const data=new HomeDataService(fastStore,defaultSettings());
  expect((await data.list()).map(x=>x.path)).toEqual(['Archive/X.md','Daily/2026-04-01.md','Notes/A.md']);
  expect(visits.filter(v=>v.startsWith('stat:'))).toEqual(['stat:Notes','stat:Daily','stat:Archive']);
  visits.length=0;
  expect((await data.list('Notes')).map(x=>x.path)).toEqual(['Notes/A.md']);
  expect(visits).toEqual([]);
  data.settings.policy.excludePaths.push('Archive');
  expect((await data.list('Archive'))).toEqual([]);
  expect((await data.list()).map(x=>x.path)).toEqual(['Daily/2026-04-01.md','Notes/A.md']);
 });
 it('无关路径的 rename 与 delete 返回 false，追踪路径变更返回 true',()=>{
  const {store}=fixture();
  const settings=defaultSettings();
  settings.history=[{path:'Notes/A.md',openedAt:1}];
  const data=new HomeDataService(store,settings);
  expect(data.onRename('Notes/Other.md','Notes/Other2.md')).toBe(false);
  expect(data.onDelete('Notes/Other2.md')).toBe(false);
  expect(data.onRename('Notes/A.md','Notes/A2.md')).toBe(true);
  expect(data.onDelete('Notes/A2.md')).toBe(true);
 });
 it('allowedCache 随原地修改排除规则即时刷新，sanitize 快路径与完整清洗等价',()=>{
  const {store}=fixture();
  const settings=defaultSettings();
  const data=new HomeDataService(store,settings);
  expect(data.allowed('Notes/A.md')).toBe(true);
  expect(data.allowed('Notes/A.md')).toBe(true);
  settings.policy.excludePaths.push('Notes/A.md');
  expect(data.allowed('Notes/A.md')).toBe(false);
  settings.policy.excludePaths.length=0;
  expect(data.allowed('Notes/A.md')).toBe(true);
  expect(data.sanitize('普通任务标题 推进工作 #focus','Daily/2026-12-01.md')).toEqual({text:'普通任务标题 推进工作 #focus',links:[]});
  expect(data.sanitize('看看 <script>alert(1)</script> .env.local id_rsa [[Notes/B|别名]]','Daily/2026-12-01.md')).toEqual({text:'看看 alert(1)   别名',links:[{kind:'note',path:'Notes/B.md',heading:undefined}]});
  settings.policy.excludePaths.push('Notes/Blocked');
  expect(data.sanitize('引用 Notes/Blocked 文本','Daily/2026-12-01.md')).toEqual({text:'引用  文本',links:[]});
 });
 it('updateSettings 在存在 featureSettings 文件目标时仍识别排除变更并使缓存失效，且全局 invalidate 单调递增 fileVersion',async()=>{
  const {store}=fixture();
  const s1=defaultSettings();
  s1.featureSettings.reading={queue:{kind:'note',path:'Notes/A.md'}};
  const data=new HomeDataService(store,s1);
  expect(await data.read('Notes/A.md')).toContain('hello');
  const vBefore=data.fileVersion('Notes/A.md');
  const s2={...defaultSettings(),policy:{excludePaths:['Notes/A.md']},featureSettings:{reading:{queue:{kind:'note',path:'Notes/A.md'}}}};
  expect(data.updateSettings(s2)).toBe(true);
  await expect(data.read('Notes/A.md')).rejects.toThrow('来源不可用');
  expect(data.fileVersion('Notes/A.md')).toBeGreaterThan(vBefore);
  const vMid=data.fileVersion('Notes/B.md');
  data.invalidate();
  expect(data.fileVersion('Notes/B.md')).toBeGreaterThan(vMid);
  const vAfter=data.fileVersion('Notes/B.md');
  data.invalidateContent();
  expect(data.fileVersion('Notes/B.md')).toBeGreaterThan(vAfter);
 });
 it('process 写入后立即更新缓存使后续读取命中新正文，create 仅失效并保留底层读取路径',async()=>{
  const files:Record<string,string>={'Notes/A.md':'init'};
  const staleStore:SafeStore={
   async children(){return [{path:'Notes',folder:true}];},
   async stat(path){return Object.hasOwn(files,path)?{path,folder:false,mtime:1}:null;},
   async metadata(){return {};},
   async read(path){return path==='Notes/A.md'?'stale-disk-cache':files[path];},
   async process(path,transform){files[path]=transform(files[path]);return files[path];},
   async create(path,text){files[path]=text;},
   async mkdir(){}
  };
  const data=new HomeDataService(staleStore,defaultSettings());
  expect(await data.process('Notes/A.md',text=>text+'-v2')).toBe('init-v2');
  expect(await data.read('Notes/A.md')).toBe('init-v2');
  await data.create('Notes/Created.md','fresh-created');
  expect(await data.read('Notes/Created.md')).toBe('fresh-created');
 });
 it('resolveInteractiveLink 区分已存在、待创建、歧义与禁止来源双链',async()=>{
  const files:Record<string,string>={
   'Notes/Existing.md':'ok',
   'Notes/Course.md':'one',
   'Notes/Other/Course.md':'two',
   'Notes/Only.md':'only',
   'Daily/2026-12-25.md':'daily',
  };
  const settings=defaultSettings();
  settings.policy.excludePaths=['Notes/Blocked'];
  const data=new HomeDataService(tree(files,['Notes','Notes/Other','Daily']),settings);
  await data.ensureLinkCandidates();

  expect(data.resolveInteractiveLink('Existing','Daily/2026-12-25.md')).toEqual({target:{kind:'note',path:'Notes/Existing.md',heading:undefined},unresolved:false});
  expect(data.resolveInteractiveLink('Notes/Existing','Daily/2026-12-25.md')).toEqual({target:{kind:'note',path:'Notes/Existing.md',heading:undefined},unresolved:false});
  expect(data.resolveInteractiveLink('#小节','Daily/2026-12-25.md')).toEqual({target:{kind:'heading',path:'Daily/2026-12-25.md',heading:'小节'},unresolved:false});
  expect(data.resolveInteractiveLink('Old/Only','Daily/2026-12-25.md')).toEqual({target:{kind:'note',path:'Notes/Only.md',heading:undefined},unresolved:false});

  expect(data.resolveInteractiveLink('新想法','Daily/2026-12-25.md')).toEqual({target:{kind:'note',path:'新想法.md',heading:undefined},unresolved:true});
  expect(data.resolveInteractiveLink('新想法#节','Daily/2026-12-25.md')).toEqual({target:{kind:'heading',path:'新想法.md',heading:'节'},unresolved:true});
  expect(data.resolveInteractiveLink('v2.0','Daily/2026-12-25.md')).toEqual({target:{kind:'note',path:'v2.0.md',heading:undefined},unresolved:true});
  expect(data.resolveInteractiveLink('Notes/Sub/新想法','Daily/2026-12-25.md')).toEqual({target:{kind:'note',path:'Notes/Sub/新想法.md',heading:undefined},unresolved:true});
  expect(data.resolveInteractiveLink('2026-12-25#09:10:00','Daily/2026-12-25.md')).toEqual({target:{kind:'heading',path:'Daily/2026-12-25.md',heading:'09:10:00'},unresolved:false});

  expect(data.hasAmbiguousBasename('Course.md')).toBe(true);
  expect(data.hasAmbiguousBasename('Existing.md')).toBe(false);
  expect(data.resolveInteractiveLink('Course','Daily/2026-12-25.md')).toBeNull();

  for(const forbidden of ['Private/x','Notes/Blocked/a','.env','key.pem','a.mdenc','../escape']){
   expect(data.resolveInteractiveLink(forbidden,'Daily/2026-12-25.md'),forbidden).toBeNull();
  }
  for(const invalid of ['missing.pdf','missing.png','Notes/','Notes/x/','bad:name','a?b','']){
   expect(data.resolveInteractiveLink(invalid,'Daily/2026-12-25.md'),invalid).toBeNull();
  }
 });
});

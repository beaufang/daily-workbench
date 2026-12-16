import { describe, expect, it } from 'vitest';
import { CaptureService } from '../src/capture-service';
import { HomeDataService } from '../src/data-service';
import { msg, resolveLocale } from '../src/i18n';
import { RecordService } from '../src/record-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import { readLists, writeLists } from '../src/workbench/lists';
import { WorkbenchService } from '../src/workbench/service';
import { completeVaultTask, scanVaultTasks } from '../src/workbench/vault-tasks';

function fixture(initial:Record<string,string>){
 const files={...initial};
 const folders=new Set(['Daily','Work','Notes']);
 const store:SafeStore={
  async children(path){
   if(!path)return [...folders].map(name=>({path:name,folder:true}));
   const prefix=path+'/';
   return Object.keys(files).filter(p=>p.startsWith(prefix)).map(p=>({path:p,folder:false,mtime:10}));
  },
  async stat(path){
   if(folders.has(path))return {path,folder:true};
   return path in files?{path,folder:false,mtime:10}:null;
  },
  async metadata(){return {};},
  async read(path){return files[path];},
  async process(path,fn){return files[path]=fn(files[path]);},
  async create(path,text){files[path]=text;},
  async mkdir(path){folders.add(path);},
 };
 const settings=defaultSettings();
 const data=new HomeDataService(store,settings);
 return {files,settings,data};
}

describe('去单库耦合配置与库内任务聚合',()=>{
 it('自定义记录与任务章节名可完整读写，不依赖硬编码中文章节',async()=>{
  const f=fixture({'Daily/2026-12-01.md':'## Log\n### 09:00:00\nEnglish note\n\n## Tasks\n### Inbox\n- [ ] Ship v1 <!-- wb:id=en-1 -->\n'});
  f.settings.sections={records:'Log',workbench:'Tasks',quickTask:'Todo'};
  const capture=new CaptureService(f.data,{
   now:()=>new Date('2026-12-01T10:00:00Z'),
   format:p=>`${p.year}-${p.month}-${p.day}`,
   daily:()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'}),
  });
  const records=new RecordService(f.data,capture,{
   isDaily:rel=>/^\d{4}-\d{2}-\d{2}\.md$/.test(rel),
   date:rel=>rel.match(/^(\d{4}-\d{2}-\d{2})\.md$/)?.[1]??null,
  });
  const wb=new WorkbenchService(f.data,capture,{
   id:()=>'en-2',
   isDaily:rel=>/^\d{4}-\d{2}-\d{2}\.md$/.test(rel),
  });
  expect((await records.snapshot()).items[0]?.text).toBe('English note');
  expect((await wb.snapshot()).byId.get('en-1')?.title).toBe('Ship v1');
  await wb.add('Inbox',{title:'Write docs'});
  expect(f.files['Daily/2026-12-01.md']).toContain('## Tasks');
  expect(f.files['Daily/2026-12-01.md']).toContain('Write docs');
 });

 it('用户自定义清单后允许彻底删除内置清单，不再强行回填',()=>{
  const settings=defaultSettings();
  writeLists(settings,[{name:'Projects',hidden:false}]);
  expect(readLists(settings)).toEqual([{name:'Projects',hidden:false}]);
 });

 it('本地化文案跟随宿主语言，其他语言使用英文文案',()=>{
  expect(resolveLocale('en-US')).toBe('en');
  expect(resolveLocale('zh-CN')).toBe('zh');
  expect(resolveLocale('zh-TW')).toBe('zh');
  expect(resolveLocale('fr')).toBe('en');
  expect(msg('en','workbench')).toBe('Workbench');
  expect(msg('zh','workbench')).toBe('工作台');
 });

 it('聚合日记以外的库内笔记任务并支持无侵入原地勾选与撤销',async()=>{
  const f=fixture({
   'Daily/2026-12-01.md':'## 工作台\n### 工作\n- [ ] 日记任务 <!-- wb:id=d1 -->\n',
   'Work/项目A.md':'# 项目A\n- [ ] 确认发布计划\n- [x] 已完成项\n```md\n- [ ] 代码块里的不算\n```\n',
   'Private/秘密.md':'- [ ] 绝不可读\n',
  });
  const snap=await scanVaultTasks(f.data,'Daily',[]);
  expect(snap.items).toHaveLength(1);
  expect(snap.items[0].path).toBe('Work/项目A.md');
  expect(snap.items[0].text).toBe('确认发布计划');
  const before=f.files['Work/项目A.md'];
  const done=await completeVaultTask(f.data,snap.items[0]);
  expect(f.files['Work/项目A.md']).toContain('- [x] 确认发布计划');
  expect(f.files['Work/项目A.md']).not.toContain('wb:id');
  await done.undo();
  expect(f.files['Work/项目A.md']).toBe(before);
 });

 it('传入 isDaily 谓词时可精确跳过库根目录日记，不误扫也不遗漏子目录笔记',async()=>{
  const reads:string[]=[];
  const files:Record<string,string>={
   '2026-12-01.md':'## 工作台\n- [ ] 根目录日记任务\n',
   'Work/项目A.md':'# 项目A\n- [ ] 业务笔记待办\n',
  };
  const data=new HomeDataService({
   async children(path){
    if(!path)return [{path:'Work',folder:true},{path:'2026-12-01.md',folder:false,mtime:10}];
    if(path==='Work')return [{path:'Work/项目A.md',folder:false,mtime:10}];
    return [];
   },
   async stat(path){return path==='Work'?{path,folder:true}:path in files?{path,folder:false,mtime:10}:null;},
   async metadata(){return {};},
   async read(path){reads.push(path);return files[path];},
   async process(path,fn){return files[path]=fn(files[path]);},
   async create(path,text){files[path]=text;},
   async mkdir(){},
  },defaultSettings());
  const snap=await scanVaultTasks(data,'',[],undefined,undefined,p=>/^\d{4}-\d{2}-\d{2}\.md$/.test(p));
  expect(snap.items.map(i=>i.path)).toEqual(['Work/项目A.md']);
  expect(reads).toEqual(['Work/项目A.md']);
 });
});

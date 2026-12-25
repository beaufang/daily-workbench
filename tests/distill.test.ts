import { describe, expect, it } from 'vitest';
import { CaptureService } from '../src/capture-service';
import { HomeDataService } from '../src/data-service';
import { DistillService } from '../src/distill-service';
import { formatAnnotationDigestMarkdown, parseNoteAnnotation } from '../src/note-annotations';
import { RecordService } from '../src/record-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';

function fixture(initial:Record<string,string>={}) {
 const files={...initial};
 const folders=new Set(['Daily','Notes']);
 const store:SafeStore={
  async children(path){
   if(!path){
    const roots=new Set<string>();
    for(const f of folders)roots.add(f.split('/')[0]);
    for(const p of Object.keys(files))roots.add(p.split('/')[0]);
    return [...roots].map(name=>({path:name,folder:folders.has(name)||Object.keys(files).some(p=>p.startsWith(name+'/'))}));
   }
   const prefix=path+'/';
   const kids=new Map<string,boolean>();
   for(const f of folders){
    if(!f.startsWith(prefix))continue;
    const rest=f.slice(prefix.length);
    const slash=rest.indexOf('/');
    kids.set(slash<0?f:prefix+rest.slice(0,slash),true);
   }
   for(const p of Object.keys(files)){
    if(!p.startsWith(prefix))continue;
    const rest=p.slice(prefix.length);
    const slash=rest.indexOf('/');
    if(slash<0)kids.set(p,false);
    else kids.set(prefix+rest.slice(0,slash),true);
   }
   return [...kids.entries()].map(([p,folder])=>({path:p,folder}));
  },
  async stat(path){
   if(folders.has(path))return {path,folder:true};
   if(path in files)return {path,folder:false,mtime:100};
   return null;
  },
  async metadata(){return {};},
  async read(path){if(!(path in files))throw Error('missing');return files[path];},
  async process(path,transform){if(!(path in files))throw Error('missing');return files[path]=transform(files[path]);},
  async create(path,text){if(path in files)throw Error('exists');files[path]=text;},
  async trash(path){if(!(path in files))throw Error('missing');delete files[path];},
  async mkdir(path){folders.add(path);},
 };
 const settings=defaultSettings();
 const data=new HomeDataService(store,settings);
 const now=new Date('2026-12-01T08:30:00Z');
 const capture=new CaptureService(data,{
  now:()=>now,
  format:(p)=>`${p.year}-${p.month}-${p.day}`,
  daily:()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'}),
 });
 const records=new RecordService(data,capture,{
  isDaily:rel=>/^\d{4}-\d{2}-\d{2}\.md$/.test(rel),
  date:rel=>rel.match(/^(\d{4}-\d{2}-\d{2})\.md$/)?.[1]??null,
 });
 const distill=new DistillService(data,records,capture);
 return {files,settings,data,records,distill};
}

describe('沉淀到笔记服务',()=>{
 it('自动推荐记录中提及的笔记并追加至指定章节，同时标记原记录且支持完整撤销',async()=>{
  const f=fixture({
   'Daily/2026-12-01.md':'## 记录\n### 09:00:00\n[[思考]]：系统终将成为黑盒。\n',
   'Notes/思考.md':'# 思考\n\n## 摘录\n已有内容\n',
  });
  const snap=await f.records.snapshot();
  const [row]=snap.items;
  const suggests=await f.distill.suggestNotes([row]);
  expect(suggests).toEqual([{path:'Notes/思考.md',name:'思考',count:1}]);
  const headings=await f.distill.listHeadings('Notes/思考.md');
  expect(headings).toEqual(['思考','摘录']);
  const res=await f.distill.appendToNote([row],{targetPath:'Notes/思考.md',heading:'摘录',includeSourceLink:true,markOriginal:true});
  expect(res.path).toBe('Notes/思考.md');
  expect(f.files['Notes/思考.md']).toContain('系统终将成为黑盒。');
  expect(f.files['Notes/思考.md']).toContain('[[2026-12-01#09:00:00|2026-12-01 09:00]]');
  expect(f.files['Daily/2026-12-01.md']).toContain('<!-- wb:distilled=[[思考]] -->');
  const afterSnap=await f.records.snapshot(true);
  expect(afterSnap.items[0].distilled).toEqual(['思考']);
  await res.undo();
  expect(f.files['Notes/思考.md']).toBe('# 思考\n\n## 摘录\n已有内容\n');
  expect(f.files['Daily/2026-12-01.md']).not.toContain('wb:distilled');
 });

 it('多条记录合成新笔记并支持撤销删除，同名文件与私密目录被拒绝',async()=>{
  const f=fixture({
   'Daily/2026-12-01.md':'## 记录\n### 09:00:00\n第一段观点\n### 10:00:00\n第二段观点\n',
  });
  const rows=(await f.records.snapshot()).items;
  const res=await f.distill.createNote(rows,{folder:'Notes',title:'系统思考',includeSourceLink:true,markOriginal:true});
  expect(res.path).toBe('Notes/系统思考.md');
  expect(f.files['Notes/系统思考.md']).toContain('created: 2026-12-01');
  expect(f.files['Notes/系统思考.md']).toContain('第一段观点');
  expect(f.files['Notes/系统思考.md']).toContain('第二段观点');
  expect(f.files['Notes/系统思考.md']).toContain('---');
  await expect(f.distill.createNote(rows,{folder:'Notes',title:'系统思考'})).rejects.toThrow('已存在同名笔记');
  await expect(f.distill.createNote(rows,{folder:'Private',title:'机密'})).rejects.toMatchObject({code:'forbidden'});
  await res.undo();
  expect(f.files['Notes/系统思考.md']).toBeUndefined();
  expect(f.files['Daily/2026-12-01.md']).not.toContain('wb:distilled');
  const res2=await f.distill.createNote(rows,{folder:'Notes',title:'外部修改校验',includeSourceLink:true,markOriginal:true});
  await f.data.read('Notes/外部修改校验.md');
  f.files['Notes/外部修改校验.md']+='\n人工补充\n';
  await expect(res2.undo()).rejects.toThrow('继续编辑');
  expect(f.files['Notes/外部修改校验.md']).toContain('人工补充');
 });

 it('记录星标读写与正文编辑互不干扰，且支持撤销',async()=>{
  const f=fixture({'Daily/2026-12-01.md':'## 记录\n### 09:00:00\n值得回看的想法\n'});
  const [row]=(await f.records.snapshot()).items;
  const starred=await f.records.setStarred(row,true);
  expect(starred.row.starred).toBe(true);
  expect(starred.row.text).toBe('值得回看的想法');
  expect(f.files['Daily/2026-12-01.md']).toContain('<!-- wb:star -->');
  const edited=await f.records.edit(starred.row,{text:'修订后的想法'});
  expect(edited.starred).toBe(true);
  expect(edited.text).toBe('修订后的想法');
  const unstarred=await f.records.setStarred(edited,false);
  expect(unstarred.row.starred).toBeUndefined();
  await unstarred.undo();
  expect((await f.records.snapshot(true)).items[0].starred).toBe(true);
 });

 it('目录列表包含允许的空目录且排除私密目录，手动路径省略 .md 后缀也能解析与追加',async()=>{
  const f=fixture({
   'Daily/2026-12-01.md':'## 记录\n### 09:00:00\n补全后缀验证\n',
   'Notes/思考.md':'# 思考\n\n## 摘录\n已有内容\n',
   'Private/绝密/secret.md':'机密\n',
  });
  await f.data.mkdir('Notes/空目录');
  const folderList=await f.distill.listFolders();
  expect(folderList).toContain('Notes/空目录');
  expect(folderList).not.toContain('Private');
  expect(folderList).not.toContain('Private/绝密');

  const headings=await f.distill.listHeadings('Notes/思考');
  expect(headings).toEqual(['思考','摘录']);
  const [row]=(await f.records.snapshot()).items;
  const res=await f.distill.appendToNote([row],{targetPath:'Notes/思考',heading:'摘录'});
  expect(res.path).toBe('Notes/思考.md');
  expect(f.files['Notes/思考.md']).toContain('补全后缀验证');
 });
 it('沉淀回当前日记同一文件时也可完整撤销且不报冲突',async()=>{
  const initial='## 记录\n### 09:00:00\n需要整理到同日总结的记录\n\n## 总结\n已有结论\n';
  const f=fixture({'Daily/2026-12-01.md':initial});
  const [row]=(await f.records.snapshot()).items;
  const res=await f.distill.appendToNote([row],{targetPath:'Daily/2026-12-01.md',heading:'总结',includeSourceLink:true,markOriginal:true});
  expect(f.files['Daily/2026-12-01.md']).toContain('<!-- wb:distilled=[[2026-12-01]] -->');
  expect(f.files['Daily/2026-12-01.md']).toContain('需要整理到同日总结的记录');
  await res.undo();
  expect(f.files['Daily/2026-12-01.md']).toBe(initial);
 });
 it('buildAnnotationDigest 与自定义 markdown 沉淀支持重名保护、wb:distilled 标记与版本校验撤销',async()=>{
  const notePath='Notes/方法论.md';
  const f=fixture({
   [notePath]:'# 方法论\n\n## 核心观点\n聚焦单件事能显著降低切换损耗。\n',
  });
  const annRow=await f.records.annotateNote({notePath,heading:'核心观点',quote:'聚焦单件事能显著降低切换损耗',comment:'本周试验',kind:'action'});
  await f.data.ensureLinkCandidates();
  const ann=parseNoteAnnotation(annRow.row,f.data,path=>path.startsWith('Daily/'))!;
  const built=await f.distill.buildAnnotationDigest({notePath,annotations:[ann],order:'document'});
  expect(built.digest.filteredCount).toBe(1);
  expect(built.digest.sections[0].title).toBe('核心观点');
  const markdown=formatAnnotationDigestMarkdown(built.digest,{noteLink:built.noteLink,locale:'zh'});
  const created=await f.distill.createNote([ann.row],{folder:'Notes',title:'方法论精读',markdown,markOriginal:true});
  expect(f.files[created.path]).toContain('## 核心观点');
  expect(f.files[created.path]).toContain('**待实践**：本周试验');
  expect(f.files[ann.row.path]).toContain('<!-- wb:distilled=[[方法论精读]] -->');
  await expect(f.distill.createNote([ann.row],{folder:'Notes',title:'方法论精读',markdown})).rejects.toThrow('已存在同名笔记');
  await created.undo();
  expect(f.files[created.path]).toBeUndefined();
  expect(f.files[ann.row.path]).not.toContain('wb:distilled');
 });
 it('自定义 markdown 沉淀拒绝空正文并遵守排除路径防线',async()=>{
  const f=fixture({'Daily/2026-12-01.md':'## 记录\n### 09:00:00\n一条记录\n'});
  const [row]=(await f.records.snapshot()).items;
  await expect(f.distill.createNote([row],{folder:'Notes',title:'空沉淀',markdown:'   '})).rejects.toThrow('沉淀内容不能为空');
  await expect(f.distill.createNote([row],{folder:'Private',title:'禁写',markdown:'内容'})).rejects.toThrow();
 });
});

import { describe, it, expect } from 'vitest';
import { HomeDataService } from '../src/data-service';
import type { SafeStore } from '../src/source';
import { defaultSettings } from '../src/settings';
import { CaptureService } from '../src/capture-service';
import { WorkbenchService } from '../src/workbench/service';
import { scanWorkbench, subtreeProgress, unresolvedDescendants, type WorkbenchRecord } from '../src/workbench/parse';
import { missingIdInsertions } from '../src/workbench/metadata';
import { queryRecords, smartRows, splitCompleted, splitStates, subtreeDue, weekStartOf } from '../src/workbench/query';
import { emptyQuery } from '../src/task-view-settings';
import { mergeDiscovered, readLists, writeLists } from '../src/workbench/lists';
const root='## 工作台\n';
const work=(title='处理需求',id='work-1')=>`- [ ] ${title} <!-- wb:id=${id} -->\n`;
const withSteps=()=>root+'### 学习\n- [ ] 理解并发 <!-- wb:id=goal-1 -->\n  - [ ] 阅读材料 <!-- wb:id=step-1 -->\n    - [ ] 第一章 <!-- wb:id=grand-1 -->\n  - [ ] 完成实验 <!-- wb:id=step-2 -->\n';
function fixture(initial:Record<string,string>={}){
 const files={...initial};const visits:string[]=[];const folders=new Set(['Daily','Notes','Templates']);let now=new Date('2026-10-14T04:00:00Z');let sequence=0;
 const store:SafeStore={
  async children(path){visits.push('children:'+path);const direct=(list:string[],folder:boolean)=>list.filter(f=>path?f.startsWith(path+'/')&&f.slice(path.length+1).indexOf('/')<0:!f.includes('/')).map(p=>({path:p,folder}));return direct([...folders],true).concat(direct(Object.keys(files),false));},
  async stat(path){visits.push('stat:'+path);return folders.has(path)?{path,folder:true}:path in files?{path,folder:false}:null;},async metadata(){return {};},
  async read(path){visits.push('read:'+path);if(!(path in files))throw Error('missing');return files[path];},
  async process(path,transform){visits.push('process:'+path);return files[path]=transform(files[path]);},
  async create(path,text){if(path in files)throw Error('exists');files[path]=text;},async mkdir(path){folders.add(path);}
 };
 const settings=defaultSettings();const data=new HomeDataService(store,settings);
 const capture=new CaptureService(data,{now:()=>now,daily:()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'}),format:p=>`${p.year}-${p.month}-${p.day}`});
 const service=new WorkbenchService(data,capture,{isDaily:relative=>/^\d{4}-\d{2}-\d{2}\.md$/.test(relative),id:()=>`new-${++sequence}`});
 const row=async(id:string)=>{const snapshot=await service.snapshot();const result=snapshot.byId.get(id);if(!result)throw Error('missing row '+id);return result;};
 return {files,store,settings,data,capture,service,visits,folders,row,setNow:(date:Date)=>now=date};
}

describe('关注与详情草稿写回',()=>{
 it('新增、关注和改状态都把 Tasks 字段留在行尾',async()=>{
  const f=fixture();
  const added=await f.service.add('工作',{title:'联查 Tasks #项目',priority:'high',due:'2026-10-20',focused:true,steps:['子任务']});
  const row=await f.row(added.id);
  expect(row.raw).toMatch(/wb:focus -->.*wb:id=new-1 --> ➕ 2026-10-14 ⏫ 📅 2026-10-20$/u);
  expect(row.children[0].raw).toMatch(/wb:id=new-2 --> ➕ 2026-10-14$/u);
  await f.service.setFocused(row,false);
  await f.service.setPaused(await f.row(added.id),true);
  expect((await f.row(added.id)).raw).toMatch(/⏸ 2026-10-14 ➕ 2026-10-14 ⏫ 📅 2026-10-20$/u);
  await f.service.setCompleted(await f.row(added.id),true);
  expect((await f.row(added.id)).raw).toMatch(/➕ 2026-10-14 ⏫ 📅 2026-10-20 ✅ 2026-10-14$/u);
 });
 it('补 ID 时保留 Tasks 字段和末尾块引用',()=>{
  const line='- [ ] 手写任务 ⏫ 📅 2026-10-20 ^preserved';
  const [edit]=missingIdInsertions(root+'### 工作\n'+line+'\n',()=> 'backfill');
  expect(line.slice(0,edit.ch)+edit.text+line.slice(edit.ch)).toBe('- [ ] 手写任务 <!-- wb:id=backfill --> ⏫ 📅 2026-10-20 ^preserved');
 });

 it('同日跨清单连续新增后，默认排序按创建先后倒序，刷新索引后保持',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 工作\n'+work('已有工作','old-work')+'### 阅读\n'+work('已有阅读','old-read')});
  const first=await f.service.add('工作',{title:'先添加',steps:['子任务']});f.setNow(new Date('2026-10-14T04:01:00Z'));
  const second=await f.service.add('阅读',{title:'后添加'});f.setNow(new Date('2026-10-14T04:02:00Z'));
  const newest=await f.service.add('工作',{title:'最新添加'});
  const ordered=async()=>queryRecords((await f.service.snapshot()).items,emptyQuery(),'2026-10-14',row=>row.title).map(row=>row.id);
  expect(await ordered()).toEqual([newest.id,second.id,first.id,'old-work','old-read']);
  f.service.resetIndex();expect(await ordered()).toEqual([newest.id,second.id,first.id,'old-work','old-read']);
  expect((await f.row(first.id)).children.map(row=>row.title)).toEqual(['子任务']);
 });
 it('同毫秒连续新增及重建服务仍按最新在前，编辑、状态和清单移动保留创建顺序',async()=>{
  const f=fixture();const first=await f.service.add('工作',{title:'甲',reference:'https://example.invalid/a',focused:true});
  const second=await f.service.add('阅读',{title:'乙'});const stamp=(await f.row(first.id)).recordedAt;
  expect(stamp).toBe('2026-10-14T04:00:00.000Z');expect((await f.row(second.id)).recordedAt).toBe('2026-10-14T04:00:00.001Z');
  const current=await f.row(first.id);await f.service.edit(current,{...f.service.details(current),title:'改名'});
  expect(await f.row(first.id)).toMatchObject({title:'改名',reference:'https://example.invalid/a',recordedAt:stamp});
  await f.service.setCompleted(await f.row(first.id),true);await f.service.setCompleted(await f.row(first.id),false);await f.service.move(await f.row(first.id),'学习');
  expect((await f.row(first.id)).recordedAt).toBe(stamp);
  const reopened=new WorkbenchService(f.data,f.capture,{isDaily:relative=>/^\d{4}-\d{2}-\d{2}\.md$/.test(relative),id:()=> 'third'});
  await reopened.add('工作',{title:'丙'});
  expect(queryRecords((await reopened.snapshot()).items,emptyQuery(),'2026-10-14',row=>row.title).map(row=>row.id)).toEqual(['third',second.id,first.id]);
 });
 it('关注保存在原任务，跨日读取保留，编辑与状态变化不丢标记，撤销逐字节恢复',async()=>{
  const path='Daily/2026-10-14.md';const original=root+'### 工作\n'+work('处理需求 📅 2026-10-15');const f=fixture({[path]:original});
  const token=await f.service.setFocused(await f.row('work-1'),true);const focused=await f.row('work-1');
  expect(focused.title).toBe('处理需求');expect(focused.focused).toBe(true);expect(focused.due).toBe('2026-10-15');
  f.setNow(new Date('2026-10-16T04:00:00Z'));f.service.resetIndex();expect(smartRows((await f.service.snapshot()).items,'focus','2026-10-16').map(row=>row.id)).toEqual(['work-1']);
  await token.undo();expect(f.files[path]).toBe(original);
  await f.service.setFocused(await f.row('work-1'),true);await f.service.edit(await f.row('work-1'),{...f.service.details(await f.row('work-1')),title:'处理新需求'});await f.service.setCompleted(await f.row('work-1'),true);
  expect((await f.row('work-1')).focused).toBe(true);expect(f.files[path].match(/wb:focus/g)).toHaveLength(1);
 });
 it('关注新增不伪造截止日期，截止日期视图包含逾期与将来节点',async()=>{
  const f=fixture();const added=await f.service.add('工作',{title:'下一步',focused:true});expect(added.id).toBe('new-1');expect((await f.row(added.id)).due).toBe('');expect((await f.row(added.id)).focused).toBe(true);
  await f.service.add('工作',{title:'之后',due:'2026-10-18'});await f.service.add('阅读',{title:'之前',due:'2026-10-12'});
  expect(smartRows((await f.service.snapshot()).items,'due','2026-10-14').map(row=>row.title)).toEqual(['之前','之后']);
 });
 it('详情字段、子任务状态、排序与清单移动只写一次，备注、孙任务与 ID 保留，撤销恢复整份日记',async()=>{
  const path='Daily/2026-10-14.md';const original=withSteps().replace('  - [ ] 阅读材料','  > 父备注\n  - [ ] 阅读材料');const f=fixture({[path]:original});const row=await f.row('goal-1');f.visits.length=0;
  const token=await f.service.saveDetail(row,{...f.service.details(row),title:'理解并发与验证',focused:true,list:'工作',note:'新备注',children:[{id:'step-2',state:'done'},{id:'step-1',state:'pending'}]});
  const updated=await f.row('goal-1');expect(updated).toMatchObject({list:'工作',title:'理解并发与验证',note:'新备注',focused:true,depth:1});expect(updated.children.map(child=>child.id)).toEqual(['step-2','step-1']);expect(updated.children[0].state).toBe('done');expect(updated.children[1].children[0].id).toBe('grand-1');
  expect(f.visits.filter(visit=>visit==='process:'+path)).toHaveLength(1);await token.undo();expect(f.files[path]).toBe(original);
 });
 it('详情删除子任务只删该子树，无关正文保留；非法子任务草稿整体拒绝',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:withSteps()+'\n## 记录\n- 09:00 保留\n'});const row=await f.row('goal-1');const draft={...f.service.details(row),list:row.list,children:row.children.map(child=>({id:child.id,state:child.state,removed:child.id==='step-1'}))};
  await expect(f.service.saveDetail(row,{...draft,children:[...draft.children,{id:'outside',state:'pending'}]})).rejects.toThrow();expect(f.files[path]).toContain('第一章');
  await f.service.saveDetail(row,draft);expect((await f.row('goal-1')).children.map(child=>child.id)).toEqual(['step-2']);expect(f.files[path]).not.toContain('wb:id=grand-1');expect(f.files[path]).toContain('## 记录\n- 09:00 保留');
 });
 it('并发改写子任务时整份详情拒绝，失败不会保存父字段，撤销不会覆盖后续编辑',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:withSteps()});const row=await f.row('goal-1');const draft={...f.service.details(row),title:'不应写入',list:row.list,children:row.children.map(child=>({id:child.id,state:child.state}))};
  f.files[path]=f.files[path].replace('完成实验','外部修改');await expect(f.service.saveDetail(row,draft)).rejects.toThrow();expect(f.files[path]).not.toContain('不应写入');
  const current=await f.row('goal-1');const token=await f.service.saveDetail(current,{...draft,children:current.children.map(child=>({id:child.id,state:child.state}))});f.files[path]+='\n外部追加';await expect(token.undo()).rejects.toThrow('继续编辑');expect(f.files[path]).toContain('外部追加');
 });
 it('完成父任务后详情仍可改子任务状态，但排序与删除整次拒绝',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:withSteps()});await f.service.setCompleted(await f.row('goal-1'),true);
  const row=await f.row('goal-1');const draft={...f.service.details(row),title:'不应半写',list:row.list,children:row.children.map(child=>({id:child.id,state:child.state}))};const before=f.files[path];
  await expect(f.service.saveDetail(row,{...draft,children:[...draft.children].reverse()})).rejects.toThrow('先重新打开上层');expect(f.files[path]).toBe(before);
  await expect(f.service.saveDetail(row,{...draft,children:draft.children.map((child,index)=>({...child,removed:index===0}))})).rejects.toThrow('先重新打开上层');expect(f.files[path]).toBe(before);
  await f.service.saveDetail(row,{...draft,title:row.title,children:draft.children.map((child,index)=>({...child,state:index===0?'done':child.state}))});expect((await f.row('step-1')).state).toBe('done');
 });
 it('详情保存与撤销保留 CRLF、块引用及无关正文',async()=>{
  const path='Daily/2026-10-14.md';const original=(withSteps()+'\n## 记录\n- 09:00 保留\n').replace('<!-- wb:id=goal-1 -->','<!-- wb:id=goal-1 --> ^task-anchor').replaceAll('\n','\r\n');const f=fixture({[path]:original});const row=await f.row('goal-1');
  const token=await f.service.saveDetail(row,{...f.service.details(row),note:'第一行\n第二行',list:row.list,children:row.children.map(child=>({id:child.id,state:child.state}))});
  expect(f.files[path]).toContain('^task-anchor');expect(f.files[path]).toContain('  > 第一行\r\n  > 第二行');expect(f.files[path].replaceAll('\r\n','')).not.toContain('\n');expect(f.files[path]).toContain('## 记录\r\n- 09:00 保留');await token.undo();expect(f.files[path]).toBe(original);
 });
});
describe('清单化日记与状态契约',()=>{
 it('任意清单在当天章节写一次，保留模板和 CRLF，子任务各有稳定 ID',async()=>{
  const f=fixture({'Templates/Daily.md':'---\r\ncreated: {{date}}\r\ntags: [daily]\r\n---\r\n## 记录\r\n[[Notes/A]]\r\n'});f.capture.environment.daily=()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD',template:{kind:'note',path:'Templates/Daily.md'}});
  const target=await f.service.preview();await f.service.add('工作',{title:'评审接口'},target);await f.service.add('阅读',{title:'资料',reference:'https://example.invalid/a(b)?x=1#part'},target);await f.service.add('学习',{title:'理解系统',steps:['读材料','做实验']},target);
  const text=f.files[target.path];expect(text).toContain('created: 2026-10-14\r\n');expect(text).toContain('[[Notes/A]]');expect(text.match(/## 工作台/g)).toHaveLength(1);expect(text.replace(/\r\n/g,'')).not.toContain('\n');
  const snapshot=await f.service.snapshot();expect(snapshot.items.map(r=>r.list)).toEqual(['工作','阅读','学习']);expect(snapshot.lists).toEqual(expect.arrayContaining(['工作','阅读','学习']));expect((await f.row('new-3')).children).toHaveLength(2);
 });
 it('手写新章节自动发现并入注册表，空章节经注册即存在',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 副业\n'+work('整理','side-1')+'\n'});const snapshot=await f.service.snapshot();
  expect(snapshot.items.map(r=>r.list)).toEqual(['副业']);expect(snapshot.lists).toContain('副业');
  const merged=mergeDiscovered(f.settings,snapshot.lists);expect(merged?.map(l=>l.name)).toEqual(expect.arrayContaining(['工作','阅读','学习','副业']));
 });
 it('任务章节下符合名称规则的清单可用，章节外的任务不进入任务树',()=>{
  const text='## Archive\n### 待读清单\n'+work('归档任务','outside')+root+'### 工作任务\n'+work('新任务','inside')+'### 学习目标\n- [ ] 学习目标 <!-- wb:id=goal -->\n  - [ ] 第一步 <!-- wb:id=step -->\n';
  const result=scanWorkbench(text,'Daily/2026-10-14.md');
  expect(result.items.map(item=>item.id)).toEqual(['inside','goal']);
  expect(result.allIds).toEqual(expect.arrayContaining(['outside','inside','goal','step']));
  expect(result.sections).toEqual(['工作任务','学习目标']);
 });
 it('名字不合规的手写章节不识别为清单，不补 ID',()=>{
  const text=root+'### 甲|乙\n- [ ] 管道章节\n### '+'超'.repeat(41)+'\n- [ ] 超长章节\n### 副业\n'+work('正常','ok-1');
  const result=scanWorkbench(text,'Daily/2026-10-14.md');expect(result.items.map(r=>r.id)).toEqual(['ok-1']);expect(result.sections).toEqual(['副业']);
  expect(missingIdInsertions(text,()=> 'generated')).toHaveLength(0);
 });
 it('跨 90 天仍显示未完成任务，只遍历核心日记目录的日期文件',async()=>{
  const f=fixture({'Daily/2025-01-01.md':root+'### 工作\n'+work(),'Daily/索引.md':root+'### 工作\n'+work('索引不是日记','index'),'Notes/2026-10-14.md':root+'### 工作\n'+work('不是日记','note')});
  expect((await f.service.snapshot()).items.map(r=>r.id)).toEqual(['work-1']);expect(f.visits).not.toContain('read:Daily/索引.md');expect(f.visits.some(v=>v.startsWith('children:Notes'))).toBe(false);
 });
 it('排除目录在 stat/read 前被过滤，排除规则收紧后不返回旧缓存',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n'+work(),'Daily/Private/2026-10-14.md':'','Daily/2026-10-13.mdenc':''});f.folders.add('Daily/Private');await f.service.snapshot();expect(f.visits).not.toContain('stat:Daily/Private');expect(f.visits).not.toContain('read:Daily/2026-10-13.mdenc');f.settings.policy.excludePaths=['Daily/2026-10-14.md'];f.data.updateSettings(f.settings);f.service.resetIndex();f.visits.length=0;expect((await f.service.snapshot()).items).toHaveLength(0);expect(f.visits).not.toContain('stat:Daily/2026-10-14.md');
 });
 it('不把 frontmatter、围栏和注释示例当作可写条目',()=>{
  const text='---\nexample: "'+work().trim()+'"\n---\n```md\n'+root+'### 工作\n'+work('代码','code')+'```\n<!--\n'+work('注释','comment')+'-->\n## 待跟进\n- [ ] 旧任务\n'+root+'### 工作\n'+work();const result=scanWorkbench(text,'Daily/2026-10-14.md');expect(result.items.map(r=>r.id)).toEqual(['work-1']);expect(result.allIds).toEqual(['work-1']);
 });
 it('任意清单的任务都能挂子任务，无硬闸：子任务未完成时父任务也可完成',async()=>{
  const f=fixture({'Daily/2026-01-01.md':withSteps()});await f.service.setCompleted(await f.row('step-2'),true);let parent=await f.row('goal-1');expect(parent.state).toBe('pending');expect(parent.children.map(r=>r.state)).toEqual(['pending','done']);
  await f.service.setCompleted(parent,true);expect((await f.row('goal-1')).state).toBe('done');expect(Object.keys(f.files)).toEqual(['Daily/2026-01-01.md']);expect(f.files['Daily/2026-01-01.md']).toContain('✅ 2026-10-14');
 });
 it('完成后子任务仍可勾选；只有结构操作被祖先挡住，重开即解锁',async()=>{
  const f=fixture({'Daily/2026-01-01.md':withSteps()});await f.service.setCompleted(await f.row('goal-1'),true);
  await expect(f.service.addSteps(await f.row('step-1'),['实践'])).rejects.toThrow('先重新打开上层的 理解并发');
  await f.service.setCompleted(await f.row('step-1'),true);expect(f.files['Daily/2026-01-01.md']).toContain('  - [x] 阅读材料 <!-- wb:id=step-1 --> ✅ 2026-10-14');
  await f.service.setCompleted(await f.row('goal-1'),false);await f.service.addSteps(await f.row('goal-1'),['实践']);
  expect((await f.row('goal-1')).children.map(s=>s.state)).toEqual(['done','pending','pending']);expect((await f.row('grand-1')).state).toBe('pending');expect(Object.keys(f.files)).toHaveLength(1);
 });
 it('子任务可取消与重新打开，取消写 [-] 与 ❌',async()=>{
  const f=fixture({'Daily/2026-01-01.md':withSteps()});await f.service.setAbandoned(await f.row('step-2'),true);expect((await f.row('goal-1')).children.map(s=>s.state)).toEqual(['pending','abandoned']);expect(f.files['Daily/2026-01-01.md']).toContain('- [-] 完成实验 <!-- wb:id=step-2 --> ❌');await f.service.setAbandoned(await f.row('step-2'),false);expect((await f.row('step-2')).state).toBe('pending');
 });
 it('相同标题按 ID 区分，行号变化不影响定位，修改标题后拒绝旧操作',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 工作\n'+work('同名','one')+work('同名','two')});const one=await f.row('one');f.files[path]='## 记录\n并发内容\n'+f.files[path];await f.service.setCompleted(one,true);expect((await f.row('two')).state).toBe('pending');const two=await f.row('two');f.files[path]=f.files[path].replace('- [ ] 同名','- [ ] 已修改');await expect(f.service.setCompleted(two,true)).rejects.toMatchObject({code:'stale'});expect(f.files[path]).toContain('- [ ] 已修改');
 });
 it('重复 ID 跨日拒绝写入（事件标记后索引重扫），双击同一版本只允许首次成功',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n'+work()});const original=await f.row('work-1');const result=await Promise.allSettled([f.service.setCompleted(original,true),f.service.setCompleted(original,true)]);expect(result.map(r=>r.status)).toEqual(['fulfilled','rejected']);
  f.files['Daily/2026-10-13.md']=root+'### 工作\n'+work();f.service.markDirty('Daily/2026-10-13.md');const current=await f.row('work-1');expect(current.problem).toContain('ID 重复');await expect(f.service.setCompleted(current,false)).rejects.toThrow();
 });
 it('原子写入前并发增加子任务，旧的完成被拒绝且不覆盖并发行',async()=>{
  const f=fixture({'Daily/2026-10-14.md':withSteps()});const original=await f.row('goal-1');const process=f.store.process;f.store.process=async(path,transform)=>{f.files[path]+='  - [ ] 并发子任务 <!-- wb:id=concurrent -->\n';return process(path,transform);};await expect(f.service.setCompleted(original,true)).rejects.toMatchObject({code:'conflict'});expect(f.files['Daily/2026-10-14.md']).toContain('- [ ] 理解并发');
 });
 it('删除重复 ID 的来源后增量恢复可写，不让诊断污染其他日记缓存',async()=>{
  const path='Daily/2026-10-14.md';const duplicate='Daily/2026-10-13.md';
  const f=fixture({[path]:withSteps(),[duplicate]:root+'### 工作\n'+work('重复孙任务','grand-1')});
  expect((await f.row('grand-1')).problem).toContain('ID 重复');delete f.files[duplicate];f.data.invalidate(duplicate);f.service.dropPath(duplicate);f.visits.length=0;
  const snapshot=await f.service.snapshot();const grand=snapshot.byId.get('grand-1')!;
  expect(grand.problem).toBeUndefined();expect(snapshot.items[0].children[0].children[0]).toBe(grand);expect(f.visits).toEqual([]);
  await f.service.setCompleted(grand,true);expect(f.files[path]).toContain('- [x] 第一章 <!-- wb:id=grand-1 --> ✅');expect(f.visits.some(visit=>visit.startsWith('children:'))).toBe(false);
 });
 it('快照拥有独立的节点，byId 与子树引用保持一致',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:withSteps()});
  const first=await f.service.snapshot();const child=first.byId.get('step-1')!;
  expect(first.items[0].children[0]).toBe(child);child.title='外部改名';child.ancestors.push('不存在');child.noteLines.push(999);f.visits.length=0;
  const second=await f.service.snapshot();const current=second.byId.get('step-1')!;
  expect(current.title).toBe('阅读材料');expect(current.ancestors).toEqual(['goal-1']);expect(current.noteLines).not.toContain(999);
  expect(second.items[0].children[0]).toBe(current);expect(current).not.toBe(child);expect(f.visits).toEqual([]);
 });
 it('重复章节、缺 ID 条目与未知状态保留为冲突或只读，不连带锁祖先',()=>{
  const missing=scanWorkbench(withSteps().replace(' <!-- wb:id=step-1 -->',''),'Daily/A.md');expect(missing.items[0].id).toBe('goal-1');expect(missing.items[0].problem).toBeUndefined();
  const repeated=scanWorkbench(root+'### 工作\n'+work()+'### 工作\n'+work('B','b'),'Daily/A.md');expect(repeated.items.every(r=>r.problem)).toBe(true);
  const unknown=scanWorkbench(root+'### 工作\n'+work().replace('[ ]','[?]'),'Daily/A.md');expect(unknown.items[0].state).toBe('unknown');expect(unknown.items[0].problem).toBeTruthy();
  const deep=scanWorkbench(root+'### 工作\n- [ ] 父 <!-- wb:id=p -->\n    - [ ] 四空格子任务 <!-- wb:id=s -->\n','Daily/A.md');expect(deep.items[0].problem).toBeUndefined();expect(deep.items[0].children.map(r=>r.id)).toEqual(['s']);
 });
 it('未闭合代码围栏或重复根标题时，新建不产生半份日记',async()=>{
  for(const template of ['```md\n未闭合',root+root]){const f=fixture({'Templates/Daily.md':template});f.capture.environment.daily=()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD',template:{kind:'note',path:'Templates/Daily.md'}});await expect(f.service.add('工作',{title:'测试'})).rejects.toThrow();expect(f.files['Daily/2026-10-14.md']).toBeUndefined();}
 });
 it('跨午夜拒绝旧预览且不写入任何日记',async()=>{const f=fixture();const target=await f.service.preview();f.setNow(new Date('2026-10-14T16:01:00Z'));await expect(f.service.add('工作',{title:'任务'},target)).rejects.toMatchObject({code:'conflict'});expect(Object.keys(f.files)).toHaveLength(0);});
 it('链接或笔记字段全清单可选：URL 标准化、拒绝不安全协议与登录凭据',async()=>{
  const f=fixture();await f.service.add('工作',{title:'文章',reference:'https://EXAMPLE.invalid/a(b)?q=1#x'});const row=await f.row('new-1');expect(await f.service.referenceTarget(row)).toEqual({kind:'url',path:'https://example.invalid/a(b)?q=1#x'});
  await expect(f.service.add('工作',{title:'',reference:'javascript:alert(1)'})).rejects.toThrow();await expect(f.service.add('工作',{title:'',reference:'https://user:password@example.invalid'})).rejects.toThrow('登录凭据');
 });
 it('笔记引用只允许已存在的安全正本，重名须用完整路径',async()=>{
  const f=fixture({'Notes/A.md':'原笔记'});await f.service.add('阅读',{title:'回看笔记',reference:'[[A]]'});const row=await f.row('new-1');expect(await f.service.referenceTarget(row)).toEqual({kind:'note',path:'Notes/A.md',heading:undefined});expect(f.service.display(row)).toBe('回看笔记');
  f.folders.add('Notes/Sub');f.files['Notes/Sub/A.md']='另一个';f.data.invalidate();await expect(f.service.add('阅读',{title:'',reference:'[[A]]'})).rejects.toThrow('重名');f.visits.length=0;await expect(f.service.add('阅读',{title:'',reference:'[[Private/不可访问]]'})).rejects.toThrow();expect(f.visits.some(v=>v.includes('Private'))).toBe(false);
 });
 it('输入校验拒绝换行和标记注入，失败不改变已有正文',async()=>{const f=fixture({'Daily/2026-10-14.md':'## 记录\n保留\n'});for(const title of ['','一\n二','注入 <!-- wb:id=other -->'])await expect(f.service.add('工作',{title})).rejects.toThrow();expect(f.files['Daily/2026-10-14.md']).toBe('## 记录\n保留\n');});
 it('写回只处理目标文件，缓存复用未变化日记',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n'+work(),'Daily/2025-01-01.md':'## study task\n- [ ] 学习旧资料\n## 待读清单\n- [ ] [[Notes/A]]\n'});const snapshot=await f.service.snapshot();expect(snapshot.items).toHaveLength(1);
  f.visits.length=0;await f.service.setCompleted(snapshot.items[0],true);expect(f.visits.some(v=>v.startsWith('read:Daily/2025-01-01.md'))).toBe(false);
 });
 it('性能契约：暖索引下写回只读目标文件，不做全量遍历',async()=>{
  const f=fixture({'Daily/2026-10-01.md':root+'### 工作\n'+work('甲','a'),'Daily/2026-10-14.md':root+'### 工作\n'+work('乙','b')});await f.service.snapshot();f.visits.length=0;
  await f.service.setCompleted(await f.row('b'),true);
  const reads=f.visits.filter(v=>v.startsWith('read:'));expect(reads).toEqual(['read:Daily/2026-10-14.md']);expect(f.visits.some(v=>v.startsWith('children:'))).toBe(false);
 });
 it('新 ID 不与清单外条目撞号，来源跳转重新解析当前行号',async()=>{
  const f=fixture({'Daily/2026-10-14.md':'## 待跟进\n'+work('旧条目','new-1')+root+'### 工作\n'+work()});await f.service.add('工作',{title:'新增'});expect((await f.row('new-2')).text).toContain('新增');const row=await f.row('work-1');f.files[row.path]='## 记录\n新内容\n'+f.files[row.path];expect((await f.service.source(row)).line).toBe(row.line+2);
 });
 it('读取失败时不尝试修改，不支持的重复语法保留 Tasks 正本处理',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n'+work('每日检查 🔁 every moon')});const row=await f.row('work-1');expect(row.problem).toContain('重复任务');await expect(f.service.setCompleted(row,true)).rejects.toThrow('重复任务');expect(f.visits.some(v=>v.startsWith('process:'))).toBe(false);
  f.store.read=async()=>{throw Error('unavailable');};f.service.resetIndex();await expect(f.service.add('工作',{title:'新任务'})).rejects.toThrow('读取失败');
 });
 it('同一原日记其他章节的并发修改不会被覆盖',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n'+work()+'## 记录\n旧内容\n'});const process=f.store.process;f.store.process=async(path,transform)=>{f.files[path]=f.files[path].replace('旧内容','最新内容');return process(path,transform);};await f.service.setCompleted(await f.row('work-1'),true);expect(f.files['Daily/2026-10-14.md']).toContain('最新内容');expect(f.files['Daily/2026-10-14.md']).toContain('- [x] 处理需求');
 });
});
describe('三层任务树：解析、模型与子树口径',()=>{
 it('缩进即层级：四空格步长的手写日记照样解析成三层',()=>{
  const text=root+'### 工作\n- [ ] 目标 <!-- wb:id=a -->\n    - [ ] 子任务 <!-- wb:id=b -->\n        - [ ] 孙任务 <!-- wb:id=c -->\n';
  const result=scanWorkbench(text,'Daily/2026-10-14.md');
  const [a]=result.items;expect(a.depth).toBe(1);expect(a.ancestors).toEqual([]);expect(a.parentId).toBeUndefined();
  const [b]=a.children;expect(b.depth).toBe(2);expect(b.ancestors).toEqual(['a']);expect(b.parentId).toBe('a');expect(b.list).toBe('工作');
  const [c]=b.children;expect(c.depth).toBe(3);expect(c.ancestors).toEqual(['a','b']);expect(c.list).toBe('工作');expect(c.problem).toBeUndefined();
  expect(result.byId.get('c')).toBe(c);expect(result.items.map(r=>r.id)).toEqual(['a']);
 });
 it('第 4 层留在树上原位只读，不连带锁祖先',()=>{
  const text=root+'### 工作\n- [ ] 一层 <!-- wb:id=a -->\n  - [ ] 二层 <!-- wb:id=b -->\n    - [ ] 三层 <!-- wb:id=c -->\n      - [ ] 四层 <!-- wb:id=d -->\n';
  const result=scanWorkbench(text,'Daily/2026-10-14.md');
  const four=result.byId.get('d')!;expect(four.depth).toBe(4);expect(four.problem).toContain('超出三层上限');expect(four.ancestors).toEqual(['a','b','c']);
  expect(result.byId.get('c')!.children.map(r=>r.id)).toEqual(['d']);
  expect(result.byId.get('c')!.problem).toBeUndefined();expect(result.byId.get('a')!.problem).toBeUndefined();
 });
 it('缩进代码块不被误判为任务，也不会凭空造出层级',()=>{
  const text=root+'### 工作\n- [ ] 目标 <!-- wb:id=a -->\n\n段落结束列表\n\n    - [ ] 代码块里的任务 <!-- wb:id=code -->\n';
  const result=scanWorkbench(text,'Daily/2026-10-14.md');
  expect(result.items.map(r=>r.id)).toEqual(['a']);expect(result.items[0].children).toHaveLength(0);
 });
 it('子树进度 n/m 数整棵子树的已完成后代，超限行不算任务',()=>{
  const text=root+'### 工作\n- [ ] 目标 <!-- wb:id=a -->\n  - [ ] 子 <!-- wb:id=b -->\n    - [x] 孙一 ✅ 2026-10-13 <!-- wb:id=c -->\n    - [ ] 孙二 <!-- wb:id=d -->\n  - [x] 另一个子 ✅ 2026-10-13 <!-- wb:id=e -->\n';
  const rows=scanWorkbench(text,'Daily/2026-10-14.md').items;
  expect(subtreeProgress(rows[0])).toEqual({done:2,total:4});
  expect(subtreeProgress(rows[0].children[0])).toEqual({done:1,total:2});
  expect(subtreeProgress(rows[0].children[1])).toEqual({done:0,total:0});
 });
 it('换祖父也算移动：祖先链变化后旧写回被拒绝',async()=>{
  const path='Daily/2026-10-14.md';const head=root+'### 工作\n- [ ] 甲 <!-- wb:id=a -->\n  - [ ] 乙 <!-- wb:id=b -->\n';
  const f=fixture({[path]:head+'    - [ ] 丙 <!-- wb:id=c -->\n'});const grand=await f.row('c');expect(grand.ancestors).toEqual(['a','b']);
  f.files[path]=head+'- [ ] 丁 <!-- wb:id=d -->\n  - [ ] 丙 <!-- wb:id=c -->\n';
  await expect(f.service.setCompleted(grand,true)).rejects.toMatchObject({code:'stale'});
  expect((await f.row('c')).ancestors).toEqual(['d']);
 });
 it('重复 ID 判定覆盖孙辈，只锁重复节点自身',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n- [ ] 甲 <!-- wb:id=same -->\n  - [ ] 乙 <!-- wb:id=mid -->\n    - [ ] 丙 <!-- wb:id=same -->\n'});
  const snapshot=await f.service.snapshot();const grand=snapshot.items[0].children[0].children[0];
  expect(grand.id).toBe('same');expect(grand.problem).toContain('ID 重复');
  expect(snapshot.items[0].problem).toContain('ID 重复');expect(snapshot.items[0].children[0].problem).toBeUndefined();
 });
});
describe('任意层级的状态、字段与结构锁定（D6 矩阵）',()=>{
 it('祖先已完成只挡结构：第 2、3 层仍可完成 / 取消 / 重开，兄弟与祖先正文逐字节不变',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:withSteps()});
  await f.service.setCompleted(await f.row('goal-1'),true);
  await f.service.setCompleted(await f.row('step-1'),true);
  await f.service.setAbandoned(await f.row('grand-1'),true);
  await f.service.setAbandoned(await f.row('grand-1'),false);
  await f.service.setCompleted(await f.row('step-2'),true);
  expect(f.files[path]).toBe(root+'### 学习\n- [x] 理解并发 <!-- wb:id=goal-1 --> ✅ 2026-10-14\n  - [x] 阅读材料 <!-- wb:id=step-1 --> ✅ 2026-10-14\n    - [ ] 第一章 <!-- wb:id=grand-1 -->\n  - [x] 完成实验 <!-- wb:id=step-2 --> ✅ 2026-10-14\n');
 });
 it('祖先已完成仍可编辑字段：第 3 层改名与改期写回自己的缩进行',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:withSteps()});
  await f.service.setCompleted(await f.row('goal-1'),true);
  const grand=await f.row('grand-1');
  await f.service.edit(grand,{...f.service.details(grand),title:'第一章（改）',due:'2026-11-01',priority:'high'});
  expect(f.files[path]).toContain('    - [ ] 第一章（改） <!-- wb:id=grand-1 --> ⏫ 📅 2026-11-01');
  expect(f.files[path]).toContain('- [x] 理解并发 <!-- wb:id=goal-1 --> ✅ 2026-10-14');
 });
 it('自身状态不挡结构：已完成的第 2 层仍可新增子级，新节点插在它自己的子树块末尾',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:withSteps()});
  await f.service.setCompleted(await f.row('step-1'),true);
  await f.service.addSteps(await f.row('step-1'),['实践']);
  expect(f.files[path]).toBe(root+'### 学习\n- [ ] 理解并发 <!-- wb:id=goal-1 -->\n  - [x] 阅读材料 <!-- wb:id=step-1 --> ✅ 2026-10-14\n    - [ ] 第一章 <!-- wb:id=grand-1 -->\n    - [ ] 实践 <!-- wb:created=2026-10-14T04:00:00.000Z --> <!-- wb:id=new-1 --> ➕ 2026-10-14\n  - [ ] 完成实验 <!-- wb:id=step-2 -->\n');
  expect((await f.row('step-1')).children.map(r=>r.id)).toEqual(['grand-1','new-1']);expect((await f.row('grand-1')).parentId).toBe('step-1');
 });
 it('结构操作被祖先状态拒绝时统一提示「先重新打开上层的 <名称>」',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:withSteps()});
  await f.service.setCompleted(await f.row('goal-1'),true);
  const before=f.files[path];
  await expect(f.service.addSteps(await f.row('step-1'),['实践'])).rejects.toThrow('先重新打开上层的 理解并发');
  await expect(f.service.addSteps(await f.row('grand-1'),['实践'])).rejects.toThrow('孙任务不能再添加子任务');
  expect(f.files[path]).toBe(before);
  await f.service.setCompleted(await f.row('goal-1'),false);
  await f.service.addSteps(await f.row('step-1'),['实践']);
  const children=(await f.row('step-1')).children;expect(children.map(r=>r.depth)).toEqual([3,3]);expect(children.map(r=>r.title)).toEqual(['第一章','实践']);
 });
 it('问题节点自身只读：状态 / 字段 / 结构三类操作都被自身问题拒绝，正文不变',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 学习\n- [ ] 目标 <!-- wb:id=goal -->\n  - [ ] 坏日期 📅 2026-02-30 <!-- wb:id=bad -->\n'});
  const bad=await f.row('bad');expect(bad.problem).toContain('截止日期格式无效');
  await expect(f.service.setCompleted(bad,true)).rejects.toThrow('截止日期格式无效');
  await expect(f.service.edit(bad,{...f.service.details(bad),title:'改名'})).rejects.toThrow('截止日期格式无效');
  await expect(f.service.addSteps(bad,['孙'])).rejects.toThrow('截止日期格式无效');
  expect(f.files[path]).toBe(root+'### 学习\n- [ ] 目标 <!-- wb:id=goal -->\n  - [ ] 坏日期 📅 2026-02-30 <!-- wb:id=bad -->\n');
 });
 it('祖先的问题不连带锁后代：后代仍可勾选与新增子级',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 学习\n- [ ] 目标 📅 2026-02-30 <!-- wb:id=goal -->\n  - [ ] 步骤 <!-- wb:id=step -->\n'});
  expect((await f.row('goal')).problem).toBeTruthy();
  await f.service.setCompleted(await f.row('step'),true);
  await f.service.addSteps(await f.row('step'),['孙']);
  expect(f.files[path]).toBe(root+'### 学习\n- [ ] 目标 📅 2026-02-30 <!-- wb:id=goal -->\n  - [x] 步骤 <!-- wb:id=step --> ✅ 2026-10-14\n    - [ ] 孙 <!-- wb:created=2026-10-14T04:00:00.000Z --> <!-- wb:id=new-1 --> ➕ 2026-10-14\n');
 });
 it('新增子级插到父的子树块末尾：最后一个子级自带子级时，孙任务不会被误挂到新节点下',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 工作\n- [ ] 父 <!-- wb:id=p -->\n  - [ ] 甲 <!-- wb:id=c1 -->\n    - [ ] 孙 <!-- wb:id=g1 -->\n'});
  await f.service.addSteps(await f.row('p'),['乙']);
  expect(f.files[path]).toBe(root+'### 工作\n- [ ] 父 <!-- wb:id=p -->\n  - [ ] 甲 <!-- wb:id=c1 -->\n    - [ ] 孙 <!-- wb:id=g1 -->\n  - [ ] 乙 <!-- wb:created=2026-10-14T04:00:00.000Z --> <!-- wb:id=new-1 --> ➕ 2026-10-14\n');
  const parent=await f.row('p');expect(parent.children.map(r=>r.id)).toEqual(['c1','new-1']);
  expect((await f.row('c1')).children.map(r=>r.id)).toEqual(['g1']);expect((await f.row('g1')).parentId).toBe('c1');
 });
 it('添加表单按缩进一次写出三层：每级两个空格',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture();
  await f.service.add('学习',{title:'三层目标',steps:['子任务甲','  孙任务一','  孙任务二','子任务乙']});
  expect(f.files[path]).toBe(root+'\n### 学习\n- [ ] 三层目标 <!-- wb:created=2026-10-14T04:00:00.000Z --> <!-- wb:id=new-1 --> ➕ 2026-10-14\n  - [ ] 子任务甲 <!-- wb:created=2026-10-14T04:00:00.000Z --> <!-- wb:id=new-2 --> ➕ 2026-10-14\n    - [ ] 孙任务一 <!-- wb:created=2026-10-14T04:00:00.000Z --> <!-- wb:id=new-3 --> ➕ 2026-10-14\n    - [ ] 孙任务二 <!-- wb:created=2026-10-14T04:00:00.000Z --> <!-- wb:id=new-4 --> ➕ 2026-10-14\n  - [ ] 子任务乙 <!-- wb:created=2026-10-14T04:00:00.000Z --> <!-- wb:id=new-5 --> ➕ 2026-10-14\n');
  const goal=await f.row('new-1');expect(goal.title).toBe('三层目标');expect(goal.children.map(r=>r.id)).toEqual(['new-2','new-5']);
  expect((await f.row('new-2')).children.map(r=>r.id)).toEqual(['new-3','new-4']);expect((await f.row('new-3')).depth).toBe(3);
 });
 it('添加表单缩进越界或跳跃时在表单内报错，不写半个文件',async()=>{
  const f=fixture();
  await expect(f.service.add('学习',{title:'越界目标',steps:['子任务','  孙任务','    曾孙任务']})).rejects.toThrow('最多三层');
  expect(Object.keys(f.files)).toHaveLength(0);
  await expect(f.service.add('学习',{title:'跳跃目标',steps:['  孙任务']})).rejects.toThrow('缩进跳跃');
  await expect(f.service.add('学习',{title:'奇数缩进',steps:['子任务',' 孙任务']})).rejects.toThrow('两个空格');
  expect(Object.keys(f.files)).toHaveLength(0);
 });
});
describe('任务管理详情与手写契约',()=>{
 it('支持带 emoji 呈现选择符的 Tasks 优先级和日期',()=>{const parsed=scanWorkbench(root+'### 工作\n- [ ] 低优先任务 ⏬️ 📅️ 2026-11-01 <!-- wb:id=variation -->\n','Daily/2026-10-14.md').items[0];expect(parsed.priority).toBe('lowest');expect(parsed.due).toBe('2026-11-01');expect(parsed.title).toBe('低优先任务');});
 it('重复的日期或优先级不被详情编辑静默合并',async()=>{const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n- [ ] 矛盾字段 ⏫ 🔽 📅 2026-10-20 📅 2026-10-21 <!-- wb:id=ambiguous -->\n'});const row=await f.row('ambiguous');expect(row.problem).toContain('标记重复');const before=f.files[row.path];await expect(f.service.edit(row,{...f.service.details(row),title:'编辑'})).rejects.toThrow('标记重复');expect(f.files[row.path]).toBe(before);});
 it('详情编辑保留 ID、状态、开始日期、创建日期和原生块 ID，备注以正文保存',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 工作\n- [x] 旧名称 🛫 2026-09-08 ➕ 2026-09-01 ✅ 2026-10-13 <!-- wb:id=work-1 --> ^block-one\n  - 原附属说明\n## 记录\n保留正文\n'});const row=await f.row('work-1');await f.service.edit(row,{title:'新名称 #项目',reference:'',priority:'high',due:'2026-10-20',note:'第一行\n第二行'});const current=await f.row('work-1');
  expect(current.state).toBe('done');expect(current.priority).toBe('high');expect(current.due).toBe('2026-10-20');expect(current.note).toBe('第一行\n第二行');expect(current.raw).toContain('🛫 2026-09-08');expect(current.raw).toContain('➕ 2026-09-01');expect(current.raw).toContain('✅ 2026-10-13');expect(current.raw.endsWith('^block-one')).toBe(true);expect(f.files[path]).toContain('  - 原附属说明');expect(f.files[path]).toContain('## 记录\n保留正文');
 });
 it('原链接在编辑名称后仍可用，更新备注不覆盖子任务',async()=>{
  const f=fixture({'Daily/2026-10-14.md':withSteps().replace('理解并发','[ZCode 研究](https://example.invalid/repository)')});const row=await f.row('goal-1');await f.service.edit(row,{...f.service.details(row),title:'研究启动流程',note:'验证边界',due:'2026-11-01'});const updated=await f.row('goal-1');
  expect(updated.reference).toBe('https://example.invalid/repository');expect(updated.children).toHaveLength(2);expect(updated.note).toBe('验证边界');await f.service.addSteps(updated,['写出结论']);expect((await f.row('goal-1')).children).toHaveLength(3);expect(f.files[row.path]).toContain('  > 验证边界\n  - [ ] 阅读材料');
 });
 it('备注并发修改时拒绝旧编辑，不覆盖新备注',async()=>{const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 工作\n'+work()+'  > 旧备注\n'});const row=await f.row('work-1');f.files[path]=f.files[path].replace('旧备注','最新备注');await expect(f.service.edit(row,{...f.service.details(row),title:'修改名称'})).rejects.toMatchObject({code:'stale'});expect(f.files[path]).toContain('最新备注');});
 it('日期或备注输入不合法时不改变正本，优先级只接受定义值',async()=>{const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n'+work()});const row=await f.row('work-1');const before=f.files[row.path];await expect(f.service.edit(row,{...f.service.details(row),due:'2026-02-30'})).rejects.toThrow('截止日期');await expect(f.service.edit(row,{...f.service.details(row),note:'<!-- hidden -->'})).rejects.toThrow('备注');await expect(f.service.edit(row,{...f.service.details(row),priority:'__proto__' as never})).rejects.toThrow('优先级');expect(f.files[row.path]).toBe(before);});
 it('删除任务同时移除其子任务，撤销恢复原文、ID、状态和其他正文',async()=>{const path='Daily/2026-10-14.md';const f=fixture({[path]:withSteps()+'## 记录\n保留\n'});const before=f.files[path];const token=await f.service.remove(await f.row('goal-1'));expect((await f.service.snapshot()).items).toHaveLength(0);expect(f.files[path]).toContain('## 记录\n保留');await token.undo();expect(f.files[path]).toBe(before);await expect(token.undo()).rejects.toThrow('已撤销');});
 it('删除子任务后父任务保留，可继续推进其余子任务',async()=>{const f=fixture({'Daily/2026-10-14.md':withSteps()});await f.service.remove(await f.row('step-2'));expect((await f.row('goal-1')).children).toHaveLength(1);await f.service.setCompleted(await f.row('step-1'),true);await f.service.setCompleted(await f.row('goal-1'),true);expect((await f.row('goal-1')).state).toBe('done');});
 it('为手写任务与子任务补 ID（任意清单），跳过旧章节、示例和不支持的重复任务',()=>{
  const text='```md\n'+root+'### 工作\n- [ ] 代码示例\n```\n## 待跟进\n- [ ] 旧事项\n'+root+'### 工作\n- [ ] 手写任务 ^native\n- [ ] 周期 🔁 every moon\n### 阅读\n- [ ] 文字资料\n### 学习\n- [ ] 目标\n  - [x] 已完成的子任务\n';let id=0;const edits=missingIdInsertions(text,()=> 'id-'+(++id));expect(edits).toHaveLength(4);
  const lines=text.split('\n');for(const edit of edits)lines[edit.line]=lines[edit.line].slice(0,edit.ch)+edit.text+lines[edit.line].slice(edit.ch);const after=lines.join('\n');
  expect(after).toContain('<!-- wb:id=id-1 --> ^native');const rows=scanWorkbench(after,'Daily/2026-10-14.md');const goal=rows.items.find(r=>r.id==='id-3');expect(goal?.children[0]?.id).toBe('id-4');expect(goal?.children[0]?.state).toBe('done');expect(missingIdInsertions(after,()=> 'new')).toHaveLength(0);
 });
 it('补 ID 覆盖第 1–3 层手写条目（含四空格步长），第 4 层不补',()=>{
  const text=root+'### 工作\n- [ ] 一层\n  - [ ] 二层\n    - [ ] 三层\n      - [ ] 四层\n';let id=0;
  const edits=missingIdInsertions(text,()=> 'id-'+(++id));
  expect(edits.map(edit=>edit.line)).toEqual([2,3,4]);let wide=0;
  expect(missingIdInsertions(root+'### 工作\n- [ ] 甲\n    - [ ] 乙\n',()=> 'wide-'+(++wide)).map(edit=>edit.line)).toEqual([2,3]);
  const lines=text.split('\n');for(const edit of edits)lines[edit.line]=lines[edit.line].slice(0,edit.ch)+edit.text+lines[edit.line].slice(edit.ch);
  const tree=scanWorkbench(lines.join('\n'),'Daily/2026-10-14.md');
  expect(tree.byId.get('id-3')!.ancestors).toEqual(['id-1','id-2']);expect(tree.byId.get('id-3')!.children).toHaveLength(0);
  expect(missingIdInsertions(lines.join('\n'),()=> 'again')).toHaveLength(0);
 });
 it('自动补 ID 不猜类型、不修复已有重复 ID，重复章节和空任务不写入',()=>{
  for(const text of ['## 工作任务\n- [ ] 章节外事项\n',root+root+'### 工作\n- [ ] 歧义\n',root+'### 工作\n- [ ] \n',root+'### 工作\n- [ ] A\n### 工作\n- [ ] B\n',root+'### 工作\n'+work('A','same')+work('B','same')])expect(missingIdInsertions(text,()=> 'generated')).toHaveLength(0);
 });
 it('缺失 ID 只处理配置内日记，读失败时不产生写入',async()=>{const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n- [ ] 手写\n'});expect(await f.service.missingIds('Notes/A.md',root+'### 工作\n- [ ] A\n')).toHaveLength(0);expect(await f.service.missingIds('Daily/2026-10-14.md',f.files['Daily/2026-10-14.md'])).toHaveLength(1);expect(f.visits.some(v=>v.startsWith('process:'))).toBe(false);});
 it('解析 ✅ 完成日期；非法完成日期按未知处理，不补造',()=>{
  const text=root+'### 工作\n- [x] 甲 ✅ 2026-10-13 <!-- wb:id=a -->\n- [x] 乙 ✅ 2026-02-30 <!-- wb:id=b -->\n- [ ] 丙 <!-- wb:id=c -->\n';
  const rows=scanWorkbench(text,'Daily/2026-10-14.md').items;
  expect(rows.map(r=>r.completed)).toEqual(['2026-10-13','','']);
  expect(rows.map(r=>r.title)).toEqual(['甲','乙','丙']);
 });
 it('完成写入完成日期，重开后退出已完成集合',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n'+work()});
  await f.service.setCompleted(await f.row('work-1'),true);
  expect((await f.row('work-1')).completed).toBe('2026-10-14');
  await f.service.setCompleted(await f.row('work-1'),false);
  expect((await f.row('work-1')).completed).toBe('');
 });
 it('从记录创建任务：备注保留来源日记链接，写回今天日记且原记录不变',async()=>{
  const path='Daily/2026-10-14.md';const record='- 14:30 讨论了工作台拆分\n';const f=fixture({[path]:'## 记录\n\n'+record});
  await f.service.add('工作',{title:'拆分工作台模块',note:'来源：[[Daily/2026-10-14]] · 14:30'});
  const row=await f.row('new-1');expect(row.title).toBe('拆分工作台模块');expect(row.note).toBe('来源：[[Daily/2026-10-14]] · 14:30');
  expect(f.files[path]).toContain('  > 来源：[[Daily/2026-10-14]] · 14:30');expect(f.files[path]).toContain(record);
 });
 it('冲突后可重新读取当前版本继续保存，内容被删除时给出明确原因',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 工作\n'+work()});const row=await f.row('work-1');
  f.files[path]=f.files[path].replace('处理需求','已改名');
  await expect(f.service.edit(row,{...f.service.details(row),title:'工作台标题'})).rejects.toMatchObject({code:'stale'});
  const current=await f.service.reload(row);expect(current.title).toBe('已改名');expect(current.version).not.toBe(row.version);
  await f.service.edit(current,{...f.service.details(current),title:'工作台标题'});expect(f.files[path]).toContain('工作台标题');
  f.files[path]='## 记录\n条目已移除\n';f.service.markDirty(path);
  await expect(f.service.reload(current)).rejects.toThrow('删除或移动');
 });
 it('查询按真实截止日期排序，未设日期放最后，开始日期不算逾期',()=>{
  const text=root+'### 工作\n- [ ] A 📅 2026-10-20 <!-- wb:id=a -->\n- [ ] B 🛫 2026-09-01 <!-- wb:id=b -->\n- [ ] C 📅 2026-10-10 ⏫ <!-- wb:id=c -->\n';const rows=scanWorkbench(text,'Daily/2026-10-14.md').items;expect(queryRecords(rows,{...emptyQuery(),sort:'due'},'2026-10-14',r=>r.title).map(r=>r.id)).toEqual(['c','a','b']);expect(queryRecords(rows,{...emptyQuery(),date:'overdue'},'2026-10-14',r=>r.title).map(r=>r.id)).toEqual(['c']);expect(queryRecords(rows,{...emptyQuery(),priority:'high'},'2026-10-14',r=>r.title).map(r=>r.id)).toEqual(['c']);
 });
});
describe('移动到清单',()=>{
 it('任务整块移到目标清单末尾，保留子任务与备注',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n- [ ] 跨清单任务 📅 2026-10-20 <!-- wb:id=m-1 -->\n  > 备注\n  - [ ] 第一步 <!-- wb:id=m-2 -->\n### 阅读\n- [ ] 既有阅读 <!-- wb:id=r-1 -->\n'});
  const row=await f.row('m-1');await f.service.move(row,'阅读');
  const text=f.files['Daily/2026-10-14.md'];expect(text).toContain('### 工作\n### 阅读');expect(text.indexOf('- [ ] 跨清单任务')).toBeGreaterThan(text.indexOf('- [ ] 既有阅读'));
  const moved=await f.row('m-1');expect(moved.list).toBe('阅读');expect(moved.children).toHaveLength(1);expect(moved.note).toBe('备注');expect((await f.service.snapshot()).items.filter(r=>r.list==='工作')).toHaveLength(0);
 });
 it('移动到新清单章节时在「## 工作台」下按需创建',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n'+work('搬家','mv')});await f.service.move(await f.row('mv'),'副业');expect(f.files['Daily/2026-10-14.md']).toContain('### 副业\n- [ ] 搬家');expect((await f.row('mv')).list).toBe('副业');
 });
});
describe('取消状态解析与计数契约',()=>{
 it('「- [-]」映射为已取消状态，未知标记仍按问题处理',()=>{
  const text=root+'### 工作\n- [-] 已取消任务 ❌ 2026-10-14 <!-- wb:id=a -->\n- [ ] 待办 <!-- wb:id=b -->\n- [?] 未知标记 <!-- wb:id=c -->\n';
  const rows=scanWorkbench(text,'Daily/2026-10-14.md').items;
  expect(rows.map(r=>r.state)).toEqual(['abandoned','pending','unknown']);
  expect(rows[0].problem).toBeUndefined();expect(rows[0].cancelled).toBe('2026-10-14');expect(rows[0].title).toBe('已取消任务');
  expect(rows[2].problem).toBeTruthy();
 });
 it('非法取消日期按未知处理，不补造也不留在标题里',()=>{
  const rows=scanWorkbench(root+'### 工作\n- [-] 甲 ❌ 2026-02-30 <!-- wb:id=a -->\n','Daily/2026-10-14.md').items;
  expect(rows[0].cancelled).toBe('');expect(rows[0].title).toBe('甲');expect(rows[0].state).toBe('abandoned');
 });
 it('补 ID 接受 [-] 已取消标记，未知标记仍不补',()=>{
  const text=root+'### 工作\n- [-] 手写取消\n- [?] 未知标记\n';let id=0;const edits=missingIdInsertions(text,()=> 'id-'+(++id));
  expect(edits).toHaveLength(1);const lines=text.split('\n');for(const edit of edits)lines[edit.line]=lines[edit.line].slice(0,edit.ch)+edit.text+lines[edit.line].slice(edit.ch);
  expect(lines.join('\n')).toContain('- [-] 手写取消 <!-- wb:id=id-1 -->');
 });
 it('未完成 / 已完成 / 已取消计数拆分：问题行留在未完成侧，互不混排',()=>{
  const text=root+'### 工作\n- [ ] 甲 <!-- wb:id=a -->\n- [x] 乙 ✅ 2026-10-13 <!-- wb:id=b -->\n- [-] 丙 ❌ 2026-10-13 <!-- wb:id=c -->\n- [/] 丁 <!-- wb:id=d -->\n';
  const rows=scanWorkbench(text,'Daily/2026-10-14.md').items;const split=splitStates(rows);
  expect(split.active.map(r=>r.id)).toEqual(['a','d']);expect(split.done.map(r=>r.id)).toEqual(['b']);expect(split.abandoned.map(r=>r.id)).toEqual(['c']);
 });
 it('已取消任务不参与逾期筛选',()=>{
  const rows=scanWorkbench(root+'### 工作\n- [-] 甲 📅 2026-10-01 ❌ 2026-10-13 <!-- wb:id=a -->\n','Daily/2026-10-14.md').items;
  expect(queryRecords(rows,{...emptyQuery(),date:'overdue'},'2026-10-14',r=>r.title)).toHaveLength(0);
 });
});
describe('取消与重开写回契约',()=>{
 it('取消写入 [-] 与 ❌ 日期，保留备注、ID、优先级、截止与其它正文；重开清除标记',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 工作\n- [ ] 评审接口 ⏫ 📅 2026-10-20 <!-- wb:id=work-1 -->\n  > 保留备注\n## 记录\n保留正文\n'});
  await f.service.setAbandoned(await f.row('work-1'),true);
  const row=await f.row('work-1');expect(row.state).toBe('abandoned');expect(row.cancelled).toBe('2026-10-14');expect(row.priority).toBe('high');expect(row.due).toBe('2026-10-20');expect(row.note).toBe('保留备注');
  expect(f.files[path]).toContain('- [-] 评审接口 <!-- wb:id=work-1 --> ⏫ 📅 2026-10-20 ❌ 2026-10-14');
  expect(f.files[path]).toContain('  > 保留备注');expect(f.files[path]).toContain('## 记录\n保留正文');
  await f.service.setAbandoned(await f.row('work-1'),false);
  const reopened=await f.row('work-1');expect(reopened.state).toBe('pending');expect(reopened.cancelled).toBe('');
  expect(f.files[path]).toContain('- [ ] 评审接口 <!-- wb:id=work-1 --> ⏫ 📅 2026-10-20');
 });
 it('已取消任务可直接完成：清除 ❌ 写 ✅；已完成需先重开再取消',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 工作\n- [-] 甲 ❌ 2026-10-13 <!-- wb:id=a -->\n- [x] 乙 ✅ 2026-10-13 <!-- wb:id=b -->\n'});
  await f.service.setCompleted(await f.row('a'),true);
  expect(f.files[path]).toContain('- [x] 甲 <!-- wb:id=a --> ✅ 2026-10-14');expect(f.files[path]).not.toContain('<!-- wb:id=a --> ❌ 2026-10-13');
  await expect(f.service.setAbandoned(await f.row('a'),true)).rejects.toThrow('重新打开');
  await expect(f.service.setAbandoned(await f.row('b'),true)).rejects.toThrow('重新打开');
  await expect(f.service.setAbandoned(await f.row('b'),false)).rejects.toThrow();
 });
 it('重复取消与未取消重开都拒绝',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n- [-] 甲 ❌ 2026-10-13 <!-- wb:id=a -->\n- [ ] 乙 <!-- wb:id=b -->\n'});
  await expect(f.service.setAbandoned(await f.row('a'),true)).rejects.toThrow('已经取消');
  await expect(f.service.setAbandoned(await f.row('b'),false)).rejects.toThrow();
 });
});
describe('暂停状态解析与计数契约',()=>{
 it('「- [=]」映射为暂停状态，⏸ 日期解析进暂停字段且不留在标题里',()=>{
  const text=root+'### 工作\n- [=] 已暂停任务 ⏸ 2026-10-13 <!-- wb:id=a -->\n- [ ] 待办 <!-- wb:id=b -->\n- [=] 坏日期 ⏸ 2026-02-30 <!-- wb:id=c -->\n';
  const rows=scanWorkbench(text,'Daily/2026-10-14.md').items;
  expect(rows.map(r=>r.state)).toEqual(['paused','pending','paused']);
  expect(rows[0].problem).toBeUndefined();expect(rows[0].paused).toBe('2026-10-13');expect(rows[0].title).toBe('已暂停任务');
  expect(rows[2].paused).toBe('');expect(rows[2].title).toBe('坏日期');
 });
 it('补 ID 接受 [=] 暂停标记，暂停任务不进逾期与今天视图',()=>{
  const text=root+'### 工作\n- [=] 手写暂停\n- [=] 逾期暂停 📅 2026-10-01 <!-- wb:id=p1 -->\n- [ ] 逾期待办 📅 2026-10-01 <!-- wb:id=o1 -->\n';let id=0;const edits=missingIdInsertions(text,()=> 'id-'+(++id));
  expect(edits).toHaveLength(1);const lines=text.split('\n');for(const edit of edits)lines[edit.line]=lines[edit.line].slice(0,edit.ch)+edit.text+lines[edit.line].slice(edit.ch);
  expect(lines.join('\n')).toContain('- [=] 手写暂停 <!-- wb:id=id-1 -->');
  const rows=scanWorkbench(lines.join('\n'),'Daily/2026-10-14.md').items;
  expect(queryRecords(rows,{...emptyQuery(),date:'overdue'},'2026-10-14',r=>r.title).map(r=>r.id)).toEqual(['o1']);
  expect(smartRows(rows,'today','2026-10-14').filter(r=>r.id==='p1')).toHaveLength(0);
 });
 it('未完成 / 已完成 / 已取消 / 已暂停计数拆分互不混排',()=>{
  const text=root+'### 工作\n- [ ] 甲 <!-- wb:id=a -->\n- [x] 乙 ✅ 2026-10-13 <!-- wb:id=b -->\n- [-] 丙 ❌ 2026-10-13 <!-- wb:id=c -->\n- [=] 丁 ⏸ 2026-10-13 <!-- wb:id=d -->\n';
  const rows=scanWorkbench(text,'Daily/2026-10-14.md').items;const split=splitStates(rows);
  expect(split.active.map(r=>r.id)).toEqual(['a']);expect(split.done.map(r=>r.id)).toEqual(['b']);expect(split.abandoned.map(r=>r.id)).toEqual(['c']);expect(split.paused.map(r=>r.id)).toEqual(['d']);
 });
});
describe('暂停与恢复写回契约',()=>{
 it('暂停写入 [=] 与 ⏸ 日期，保留字段与备注；恢复清除标记',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 工作\n- [ ] 评审接口 ⏫ 📅 2026-10-20 <!-- wb:id=work-1 -->\n  > 保留备注\n## 记录\n保留正文\n'});
  await f.service.setPaused(await f.row('work-1'),true);
  const row=await f.row('work-1');expect(row.state).toBe('paused');expect(row.paused).toBe('2026-10-14');expect(row.priority).toBe('high');expect(row.due).toBe('2026-10-20');expect(row.note).toBe('保留备注');
  expect(f.files[path]).toContain('- [=] 评审接口 <!-- wb:id=work-1 --> ⏸ 2026-10-14 ⏫ 📅 2026-10-20');
  expect(f.files[path]).toContain('  > 保留备注');expect(f.files[path]).toContain('## 记录\n保留正文');
  await f.service.setPaused(await f.row('work-1'),false);
  const resumed=await f.row('work-1');expect(resumed.state).toBe('pending');expect(resumed.paused).toBe('');
  expect(f.files[path]).toContain('- [ ] 评审接口 <!-- wb:id=work-1 --> ⏫ 📅 2026-10-20');
 });
 it('已暂停任务可直接完成：清除 ⏸ 写 ✅；取消仍需先恢复',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:root+'### 工作\n- [=] 甲 ⏸ 2026-10-13 <!-- wb:id=a -->\n- [=] 乙 ⏸ 2026-10-13 <!-- wb:id=b -->\n'});
  await f.service.setCompleted(await f.row('a'),true);
  expect(f.files[path]).toContain('- [x] 甲 <!-- wb:id=a --> ✅ 2026-10-14');expect(f.files[path]).not.toContain('<!-- wb:id=a --> ⏸ 2026-10-13');
  await expect(f.service.setAbandoned(await f.row('b'),true)).rejects.toThrow('已暂停的任务需先恢复，再取消');
 });
 it('暂停守卫：仅未完成任务可暂停，取消已暂停任务需先恢复',async()=>{
  const f=fixture({'Daily/2026-10-14.md':root+'### 工作\n- [=] 已暂停 ⏸ 2026-10-13 <!-- wb:id=a -->\n- [x] 已完成 ✅ 2026-10-13 <!-- wb:id=b -->\n- [-] 已取消 ❌ 2026-10-13 <!-- wb:id=c -->\n- [ ] 待办 <!-- wb:id=d -->\n'});
  await expect(f.service.setPaused(await f.row('a'),true)).rejects.toThrow('已经暂停');
  await expect(f.service.setPaused(await f.row('b'),true)).rejects.toThrow('重新打开');
  await expect(f.service.setPaused(await f.row('c'),true)).rejects.toThrow('已取消的任务不能暂停');
  await expect(f.service.setPaused(await f.row('d'),false)).rejects.toThrow();
  await expect(f.service.setAbandoned(await f.row('a'),true)).rejects.toThrow('已暂停的任务需先恢复，再取消');
  await f.service.setPaused(await f.row('a'),false);await f.service.setAbandoned(await f.row('a'),true);
  expect(f.files['Daily/2026-10-14.md']).toContain('- [-] 已暂停 <!-- wb:id=a --> ❌');
 });
 it('详情保存可把子任务置为暂停，写 [=] 与 ⏸；恢复子任务写回 [ ]',async()=>{
  const path='Daily/2026-10-14.md';const f=fixture({[path]:withSteps()});const row=await f.row('goal-1');
  await f.service.saveDetail(row,{...f.service.details(row),list:row.list,children:[{id:'step-1',state:'pending'},{id:'step-2',state:'paused'}]});
  expect(f.files[path]).toContain('  - [=] 完成实验 <!-- wb:id=step-2 --> ⏸ 2026-10-14');expect((await f.row('step-2')).state).toBe('paused');
  await f.service.saveDetail(await f.row('goal-1'),{...f.service.details(row),list:row.list,children:[{id:'step-1',state:'pending'},{id:'step-2',state:'pending'}]});
  expect(f.files[path]).toContain('  - [ ] 完成实验 ');expect((await f.row('step-2')).state).toBe('pending');
 });
});
describe('智能清单与清单注册表',()=>{
 const text=()=>'## 工作台\n### 工作\n- [ ] 逾期 📅 2026-10-01 <!-- wb:id=o1 -->\n- [ ] 今天 📅 2026-10-15 <!-- wb:id=t1 -->\n- [ ] 无日期 <!-- wb:id=n1 -->\n### 阅读\n- [x] 已读完成 📅 2026-10-15 ✅ 2026-10-15 <!-- wb:id=d1 -->\n- [-] 已取消 <!-- wb:id=c1 -->\n';
 it('智能行聚合：全部任务＝跨清单全部节点；今天到期与已逾期按自身截止日筛，无日期不入',()=>{
  const rows=scanWorkbench(text(),'Daily/2026-10-15.md').items;const today='2026-10-15';
  expect(splitStates(smartRows(rows,'all',today)).active.map(r=>r.id)).toEqual(['o1','t1','n1']);
  expect(splitStates(smartRows(rows,'today',today)).active.map(r=>r.id)).toEqual(['t1']);
  expect(splitStates(smartRows(rows,'overdue',today)).active.map(r=>r.id)).toEqual(['o1']);
 });
 it('智能清单三态：全部任务可回看已完成 / 已取消；到期视图只收未完成节点',()=>{
  const rows=scanWorkbench(text(),'Daily/2026-10-15.md').items;const today='2026-10-15';
  expect(splitStates(smartRows(rows,'all',today)).done.map(r=>r.id)).toEqual(['d1']);
  expect(splitStates(smartRows(rows,'today',today)).done).toEqual([]);
  expect(splitStates(smartRows(rows,'overdue',today)).active.map(r=>r.id)).toEqual(['o1']);
 });
 it('三层节点各自成行（子任务与孙任务也单独出现在智能清单）',()=>{
  const rows=scanWorkbench(withSteps(),'Daily/2026-10-15.md').items;
  expect(smartRows(rows,'all','2026-10-15').map(r=>r.id)).toEqual(['goal-1','step-1','grand-1','step-2']);
 });
 it('第 4 层只读行不计入智能清单或子树到期提示',()=>{
  const text=root+'### 工作\n- [ ] 目标 <!-- wb:id=g -->\n  - [ ] 阶段 📅 2026-10-15 <!-- wb:id=m -->\n    - [ ] 细项 <!-- wb:id=l -->\n      - [ ] 越界 📅 2026-10-15 <!-- wb:id=x -->\n';
  const rows=scanWorkbench(text,'Daily/2026-10-15.md').items;const today='2026-10-15';
  expect(rows[0].children[0].children[0].children).toMatchObject([{id:'x',depth:4}]);
  const all=smartRows(rows,'all',today);
  expect(all.map(row=>row.id)).toEqual(['g','m','l']);
  expect(splitStates(all).active).toHaveLength(3);
  for(const [kind,date] of [['today',today],['overdue','2026-10-16']] as const){
   const due=smartRows(rows,kind,date);
   expect(due.map(row=>row.id)).toEqual(['m']);
   expect(splitStates(due).active).toHaveLength(1);
   expect(subtreeDue(rows[0],kind,date).map(row=>row.id)).toEqual(['m']);
  }
 });
 it('已完成列表按完成日期排序，缺日期排最后；范围拆分与周一起点一致',()=>{
  const text2=root+'### 工作\n- [x] 旧完成 ✅ 2026-10-01 <!-- wb:id=a -->\n- [x] 本周完成 ✅ 2026-10-12 <!-- wb:id=b -->\n- [x] 今天完成 ✅ 2026-10-15 <!-- wb:id=c -->\n- [x] 未记录完成日期 <!-- wb:id=d -->\n';
  const rows=scanWorkbench(text2,'Daily/2026-10-15.md').items;const today='2026-10-15';
  expect(weekStartOf(today)).toBe('2026-10-12');expect(weekStartOf('2026-10-11')).toBe('2026-10-05');expect(weekStartOf('不是日期')).toBe('不是日期');
  expect(queryRecords(rows,{...emptyQuery(),sort:'completed'},today,r=>r.title).map(r=>r.id)).toEqual(['c','b','a','d']);
  expect(splitCompleted(rows,'today',today,weekStartOf(today))).toMatchObject({dated:[{id:'c'}],undated:[{id:'d'}]});
  expect(splitCompleted(rows,'week',today,weekStartOf(today)).dated.map(r=>r.id)).toEqual(['b','c']);
 });
 it('已完成视图不使用逾期条件，各视图筛选各自保留',()=>{
  const rows=scanWorkbench(root+'### 工作\n- [ ] A 📅 2026-10-01 <!-- wb:id=a -->\n','Daily/2026-10-15.md').items;
  expect(queryRecords(rows,{...emptyQuery(),date:'overdue'},'2026-10-15',r=>r.title).map(r=>r.id)).toEqual(['a']);
  const done={...rows[0],state:'done' as const};
  expect(queryRecords([done],{...emptyQuery(),date:'overdue'},'2026-10-15',r=>r.title)).toHaveLength(0);
 });
 it('注册表：未配置时提供内置清单，显式顺序、隐藏与删减生效',()=>{
  const settings=defaultSettings();
  expect(readLists(settings).map(l=>l.name)).toEqual(['工作','阅读','学习']);
  writeLists(settings,[{name:'阅读',hidden:true},{name:'工作',hidden:false}]);
  expect(readLists(settings)).toEqual([{name:'阅读',hidden:true},{name:'工作',hidden:false}]);
  const merged=mergeDiscovered(settings,['副业','工作','工作任务']);
  expect(merged?.map(l=>l.name)).toEqual(['阅读','工作','副业','工作任务']);
  writeLists(settings,merged!);
  expect(mergeDiscovered(settings,['副业'])).toBeUndefined();
 });
});
describe('进行中状态 [/] 与看板阶段写回',()=>{
 it('解析与切换 [/] 进行中状态，支持撤销且不阻塞子任务',async()=>{
  const path='Daily/2026-10-14.md';
  const f=fixture({[path]:root+'### 工作\n- [/] 推进工作台改版 ⏫ 📅 2026-10-20 <!-- wb:id=doing-1 -->\n  - [ ] 核对样式细节 <!-- wb:id=sub-1 -->\n'});
  const row=await f.row('doing-1');
  expect(row.state).toBe('doing');
  expect((await f.row('sub-1')).blockedBy).toBeUndefined();
  const toDone=await f.service.setStage(row,'done');
  expect(f.files[path]).toContain('- [x] 推进工作台改版 <!-- wb:id=doing-1 --> ⏫ 📅 2026-10-20 ✅ 2026-10-14');
  await toDone.undo();
  expect((await f.row('doing-1')).state).toBe('doing');
  const toPending=await f.service.setDoing(await f.row('doing-1'),false);
  expect(f.files[path]).toContain('- [ ] 推进工作台改版 <!-- wb:id=doing-1 --> ⏫ 📅 2026-10-20');
  await toPending.undo();
  expect((await f.row('doing-1')).state).toBe('doing');
 });
 it('支持以进行中状态创建任务，且 edit 返回撤销句柄',async()=>{
  const path='Daily/2026-10-14.md';
  const f=fixture({[path]:root+'### 工作\n'});
  const added=await f.service.add('工作',{title:'直接开干',state:'doing',priority:'high'});
  expect((await f.row(added.id)).state).toBe('doing');
  expect(f.files[path]).toContain('- [/] 直接开干 ');
  const edited=await f.service.edit(await f.row(added.id),{...f.service.details(await f.row(added.id)),priority:'low'});
  expect((await f.row(added.id)).priority).toBe('low');
  await edited.undo();
  expect((await f.row(added.id)).priority).toBe('high');
 });
 it('原子顺延：默认只更新计划日期、保留原截止日期、清除今日聚焦并把进行中退回待开始，撤销一次还原',async()=>{
  const path='Daily/2026-10-14.md';
  const original=root+'### 工作\n- [/] 收口方案 ⏫ 📅 2026-10-14 <!-- wb:focus --> <!-- wb:id=post-1 -->\n  > 保留备注\n';
  const f=fixture({[path]:original});
  await f.service.snapshot();f.visits.length=0;
  const token=await f.service.postpone(await f.row('post-1'),'2026-10-15');
  expect(f.visits.filter(v=>v==='process:'+path)).toHaveLength(1);
  const updated=await f.row('post-1');
  expect(updated).toMatchObject({state:'pending',due:'2026-10-14',scheduled:'2026-10-15',focused:false,priority:'high',note:'保留备注'});
  expect(f.files[path]).toContain('- [ ] 收口方案 <!-- wb:id=post-1 --> ⏫ ⏳ 2026-10-15 📅 2026-10-14');
  expect(f.files[path]).not.toContain('wb:focus');
  await token.undo();
  expect(f.files[path]).toBe(original);
 });
 it('原子顺延 moveDue 改写截止日并收敛晚于截止日的计划日；双日期新增、编辑、校验与重复标记保护',async()=>{
  const path='Daily/2026-10-14.md';
  const original=root+'### 工作\n- [/] 死线任务 ⏳ 2026-10-16 📅 2026-10-14 <!-- wb:focus --> <!-- wb:id=due-1 -->\n';
  const f=fixture({[path]:original});
  const token=await f.service.postpone(await f.row('due-1'),'2026-10-15',{moveDue:true});
  const moved=await f.row('due-1');
  expect(moved).toMatchObject({state:'pending',due:'2026-10-15',scheduled:'2026-10-15',focused:false});
  expect(f.files[path]).toContain('⏳ 2026-10-15 📅 2026-10-15');
  await token.undo();
  expect(f.files[path]).toBe(original);

  const added=await f.service.add('工作',{title:'双日期任务',scheduled:'2026-10-18',due:'2026-10-20'});
  expect((await f.row(added.id)).raw).toMatch(/⏳ 2026-10-18 📅 2026-10-20$/u);
  await f.service.edit(await f.row(added.id),{...f.service.details(await f.row(added.id)),scheduled:'2026-10-19'});
  expect(await f.row(added.id)).toMatchObject({scheduled:'2026-10-19',due:'2026-10-20'});
  await expect(f.service.edit(await f.row(added.id),{...f.service.details(await f.row(added.id)),scheduled:'2026-02-30'})).rejects.toThrow('有效的计划日期');

  const dup=scanWorkbench(root+'### 工作\n- [ ] 重复计划 ⏳ 2026-10-15 ⏳ 2026-10-16 <!-- wb:id=d1 -->\n- [ ] 无效计划 ⏳ 2026-02-30 <!-- wb:id=d2 -->\n',path);
  expect(dup.byId.get('d1')?.problem).toBe('计划日期标记重复，请在原日记中处理');
  expect(dup.byId.get('d2')?.problem).toBe('计划日期格式无效，请在原日记中处理');
 });
});
describe('取消子任务不拦截完成与任务置顶',()=>{
 it('已取消子任务不计入未完成阻断与进度分母，暂停和进行中子任务仍保留提醒',()=>{
  const text=root+'### 工作\n- [ ] 父任务 <!-- wb:id=p1 -->\n  - [x] 已完成子 <!-- wb:id=c1 --> ✅ 2026-10-14\n  - [-] 已取消子 <!-- wb:id=c2 --> ❌ 2026-10-14\n- [ ] 全取消父 <!-- wb:id=p2 -->\n  - [-] 唯一取消子 <!-- wb:id=c3 --> ❌ 2026-10-14\n- [ ] 含暂停父 <!-- wb:id=p3 -->\n  - [=] 暂停子 <!-- wb:id=c4 --> ⏸ 2026-10-14\n  - [-] 取消子 <!-- wb:id=c5 --> ❌ 2026-10-14\n';
  const {byId}=scanWorkbench(text,'Daily/2026-10-14.md');
  expect(subtreeProgress(byId.get('p1')!)).toEqual({done:1,total:1});
  expect(unresolvedDescendants(byId.get('p1')!)).toHaveLength(0);
  expect(subtreeProgress(byId.get('p2')!)).toEqual({done:0,total:0});
  expect(unresolvedDescendants(byId.get('p2')!)).toHaveLength(0);
  expect(subtreeProgress(byId.get('p3')!)).toEqual({done:0,total:1});
  expect(unresolvedDescendants(byId.get('p3')!).map(row=>row.id)).toEqual(['c4']);
 });
 it('任务置顶写回正本、保持 Tasks 字段在行尾，编辑与状态变更保留且撤销逐字节还原',async()=>{
  const path='Daily/2026-10-14.md';
  const original=root+'### 工作\n- [ ] 置顶候选 <!-- wb:id=pin-1 --> ⏫ 📅 2026-10-20\n';
  const f=fixture({[path]:original});
  const token=await f.service.setPinned(await f.row('pin-1'),true);
  const pinned=await f.row('pin-1');
  expect(pinned.pinned).toBe(true);
  expect(pinned.title).toBe('置顶候选');
  expect(pinned.raw).toMatch(/<!-- wb:pin --> <!-- wb:id=pin-1 --> ⏫ 📅 2026-10-20$/u);
  await f.service.edit(pinned,{...f.service.details(pinned),title:'置顶后改名'});
  expect((await f.row('pin-1')).pinned).toBe(true);
  expect((await f.row('pin-1')).title).toBe('置顶后改名');
  const unpin=await f.service.setPinned(await f.row('pin-1'),false);
  expect((await f.row('pin-1')).pinned).toBe(false);
  await unpin.undo();
  expect((await f.row('pin-1')).pinned).toBe(true);
  const fresh=fixture({[path]:original});
  const once=await fresh.service.setPinned(await fresh.row('pin-1'),true);
  await once.undo();
  expect(fresh.files[path]).toBe(original);
  const created=await f.service.add('工作',{title:'直接置顶',pinned:true,priority:'high'});
  expect((await f.row(created.id)).pinned).toBe(true);
  expect((await f.row(created.id)).raw).toMatch(/<!-- wb:pin -->.*<!-- wb:id=new-1 --> ➕ 2026-10-14 ⏫$/u);
  void token;
 });
});

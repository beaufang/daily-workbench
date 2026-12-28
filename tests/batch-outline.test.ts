import { describe, expect, it } from 'vitest';
import { CaptureService } from '../src/capture-service';
import { HomeDataService } from '../src/data-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import { indentOutlineText, parseBatchOutline, type BatchTaskDefaults } from '../src/workbench/batch-outline';
import { GOAL_TASK_SECTION } from '../src/workbench/parse';
import { WorkbenchService } from '../src/workbench/service';

const NOW=new Date('2026-10-14T04:00:00Z');
const TODAY='2026-10-14';
const EMPTY_DEFAULTS:BatchTaskDefaults={
 priority:'normal',
 scheduled:'',
 due:'',
 state:'pending',
 focused:false,
 applyToDescendants:false,
};

function fixture(initial:Record<string,string>={},goalPath?:string){
 const files={...initial};
 const visits:string[]=[];
 const folders=new Set(['Daily','Notes','Goals','Templates']);
 let sequence=0;
 const store:SafeStore={
  async children(path){
   visits.push('children:'+path);
   const direct=(list:string[],folder:boolean)=>list.filter(f=>path?f.startsWith(path+'/')&&f.slice(path.length+1).indexOf('/')<0:!f.includes('/')).map(p=>({path:p,folder}));
   return direct([...folders],true).concat(direct(Object.keys(files),false));
  },
  async stat(path){
   visits.push('stat:'+path);
   return folders.has(path)?{path,folder:true}:path in files?{path,folder:false}:null;
  },
  async metadata(){return {};},
  async read(path){
   visits.push('read:'+path);
   if(!(path in files))throw Error('missing');
   return files[path];
  },
  async process(path,transform){
   visits.push('process:'+path);
   return files[path]=transform(files[path]);
  },
  async create(path,text){
   if(path in files)throw Error('exists');
   files[path]=text;
  },
  async mkdir(path){folders.add(path);},
 };
 const settings=defaultSettings();
 const data=new HomeDataService(store,settings);
 const capture=new CaptureService(data,{
  now:()=>NOW,
  daily:()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'}),
  format:p=>`${p.year}-${p.month}-${p.day}`,
 });
 const goal=goalPath?{
  path:goalPath,
  owns:()=>true,
  status:(text:string)=>{
   const match=text.match(/^status:\s*(\S+)/m);
   return match?.[1];
  },
 }:undefined;
 const service=new WorkbenchService(data,capture,{
  isDaily:relative=>/^\d{4}-\d{2}-\d{2}\.md$/.test(relative),
  id:()=>`batch-${++sequence}`,
 },goal);
 const row=async(id:string)=>{
  const snapshot=await service.snapshot();
  const found=snapshot.byId.get(id);
  if(!found)throw Error('missing row '+id);
  return found;
 };
 return {files,visits,service,row};
}

describe('批量大纲解析',()=>{
 it('支持 2/4 空格、Tab 缩进与列表前缀清洗，并自动归零公共前导缩进',()=>{
  const text=[
   '    - [ ] 准备发布 !高 @明天',
   '        - [/] 核对脚本 @计划今天',
   '            1. 执行回归 *',
   '        * 通知团队',
   '    2) 复盘总结 #学习',
  ].join('\n');
  const result=parseBatchOutline(text,{
   baseDepth:1,
   now:NOW,
   today:TODAY,
   defaults:EMPTY_DEFAULTS,
   defaultList:'工作',
   visibleLists:['工作','阅读','学习'],
  });
  expect(result.errors).toEqual([]);
  expect(result.totalNodes).toBe(5);
  expect(result.countsByDepth).toEqual([2,2,1]);
  expect(result.roots[0]).toMatchObject({
   title:'准备发布',
   list:'工作',
   priority:'high',
   due:'2026-10-15',
   depth:1,
  });
  expect(result.roots[0].children[0]).toMatchObject({
   title:'核对脚本',
   state:'doing',
   scheduled:'2026-10-14',
   depth:2,
  });
  expect(result.roots[0].children[0].children[0]).toMatchObject({
   title:'执行回归',
   focused:true,
   depth:3,
  });
  expect(result.roots[0].children[1]).toMatchObject({
   title:'通知团队',
   state:'pending',
   depth:2,
  });
  expect(result.roots[1]).toMatchObject({
   title:'复盘总结',
   list:'学习',
   depth:1,
  });
 });

 it('公共默认默认只作用于顶层，单行语法可覆盖；开启下发后作用于整棵树',()=>{
  const text=[
   '任务甲',
   '  子任务甲1',
   '  子任务甲2 !低 @2026-10-20',
   '任务乙 !最高 @进行中',
  ].join('\n');
  const topOnly=parseBatchOutline(text,{
   baseDepth:1,
   now:NOW,
   today:TODAY,
   defaults:{
    priority:'high',
    scheduled:'2026-10-14',
    due:'2026-10-16',
    state:'pending',
    focused:true,
    applyToDescendants:false,
   },
   defaultList:'工作',
   visibleLists:['工作'],
  });
  expect(topOnly.errors).toEqual([]);
  expect(topOnly.roots[0]).toMatchObject({priority:'high',scheduled:'2026-10-14',due:'2026-10-16',focused:true});
  expect(topOnly.roots[0].children[0]).toMatchObject({priority:'normal',scheduled:'',due:'',focused:false});
  expect(topOnly.roots[0].children[1]).toMatchObject({priority:'low',due:'2026-10-20',focused:false});
  expect(topOnly.roots[1]).toMatchObject({priority:'highest',state:'doing',scheduled:'2026-10-14',due:'2026-10-16',focused:true});

  const inherited=parseBatchOutline(text,{
   baseDepth:1,
   now:NOW,
   today:TODAY,
   defaults:{
    priority:'high',
    scheduled:'2026-10-14',
    due:'2026-10-16',
    state:'pending',
    focused:true,
    applyToDescendants:true,
   },
   defaultList:'工作',
   visibleLists:['工作'],
  });
  expect(inherited.roots[0].children[0]).toMatchObject({priority:'high',scheduled:'2026-10-14',due:'2026-10-16',focused:true});
  expect(inherited.roots[0].children[1]).toMatchObject({priority:'low',scheduled:'2026-10-14',due:'2026-10-20',focused:true});
 });

 it('拦截超过三层、孙任务继续缩进、缩进错位、空标题与超出单批上限',()=>{
  const tooDeep=parseBatchOutline('一层\n  二层\n    三层\n      四层',{
   baseDepth:1,now:NOW,today:TODAY,defaults:EMPTY_DEFAULTS,defaultList:'工作',visibleLists:['工作'],
  });
  expect(tooDeep.errors.some(err=>err.lineNumber===4&&err.message.includes('三层'))).toBe(true);

  const grandIndent=parseBatchOutline('孙一\n  曾孙',{
   baseDepth:3,now:NOW,today:TODAY,defaults:EMPTY_DEFAULTS,
  });
  expect(grandIndent.errors.some(err=>err.lineNumber===2&&err.message.includes('孙任务'))).toBe(true);

  const misaligned=parseBatchOutline('父\n    子\n  不对齐',{
   baseDepth:1,now:NOW,today:TODAY,defaults:EMPTY_DEFAULTS,defaultList:'工作',visibleLists:['工作'],
  });
  expect(misaligned.errors.some(err=>err.lineNumber===3&&err.message.includes('对齐'))).toBe(true);

  const emptyTitle=parseBatchOutline('!高 @明天\n正常任务 <!-- bad -->',{
   baseDepth:1,now:NOW,today:TODAY,defaults:EMPTY_DEFAULTS,defaultList:'工作',visibleLists:['工作'],
  });
  expect(emptyTitle.errors.some(err=>err.lineNumber===1&&err.message.includes('缺少任务名称'))).toBe(true);
  expect(emptyTitle.errors.some(err=>err.lineNumber===2&&err.message.includes('隐藏标记'))).toBe(true);

  const overLimit=parseBatchOutline(Array.from({length:101},(_,i)=>'任务 '+(i+1)).join('\n'),{
   baseDepth:1,now:NOW,today:TODAY,defaults:EMPTY_DEFAULTS,defaultList:'工作',visibleLists:['工作'],
  });
  expect(overLimit.errors.some(err=>err.lineNumber===0&&err.message.includes('100'))).toBe(true);
 });

 it('目标模式下不把 #标签 误判为日常清单切换',()=>{
  const result=parseBatchOutline('推进目标 #工作 !高',{
   baseDepth:1,now:NOW,today:TODAY,defaults:EMPTY_DEFAULTS,visibleLists:['工作'],isGoal:true,
  });
  expect(result.errors).toEqual([]);
  expect(result.roots[0].title).toBe('推进目标 #工作');
  expect(result.roots[0].list).toBeUndefined();
 });

 it('Tab / Shift+Tab 支持单行与多行选区缩进调整',()=>{
  const a=indentOutlineText('第一行\n第二行\n第三行',0,7,false);
  expect(a.text).toBe('  第一行\n  第二行\n第三行');
  const b=indentOutlineText(a.text,a.start,a.end,true);
  expect(b.text).toBe('第一行\n第二行\n第三行');
 });
});

describe('批量树形写回与原子撤销',()=>{
 it('日常日记一次写入多棵三层任务树并支持跨清单分流与一键撤销',async()=>{
  const path='Daily/2026-10-14.md';
  const original='## 工作台\n### 工作\n- [ ] 已有任务 <!-- wb:id=old-1 -->\n';
  const f=fixture({[path]:original});
  f.visits.length=0;
  const added=await f.service.addTrees([
   {
    list:'工作',
    node:{
     title:'发布版本',
     priority:'high',
     due:'2026-10-16',
     focused:true,
     children:[
      {
       title:'跑验收',
       state:'doing',
       scheduled:'2026-10-14',
       children:[{title:'核对日志',priority:'medium'}],
      },
      {title:'写公告'},
     ],
    },
   },
   {
    list:'学习',
    node:{title:'复盘笔记',recurrence:'every week'},
   },
  ]);
  expect(added.total).toBe(5);
  expect(added.ids).toHaveLength(2);
  expect(f.visits.filter(v=>v==='process:'+path)).toHaveLength(1);

  const root1=await f.row(added.ids[0]);
  expect(root1).toMatchObject({title:'发布版本',list:'工作',priority:'high',due:'2026-10-16',focused:true,depth:1});
  expect(root1.children).toHaveLength(2);
  expect(root1.children[0]).toMatchObject({title:'跑验收',state:'doing',scheduled:'2026-10-14',depth:2});
  expect(root1.children[0].children[0]).toMatchObject({title:'核对日志',priority:'medium',depth:3});
  const root2=await f.row(added.ids[1]);
  expect(root2).toMatchObject({title:'复盘笔记',list:'学习',recurrence:'every week',depth:1});

  await added.undo();
  expect(f.files[path]).toBe(original);
 });

 it('给已有根任务与子任务批量追加子树，校验三层与祖先锁并支持原子撤销',async()=>{
  const path='Daily/2026-10-14.md';
  const original='## 工作台\n### 工作\n- [ ] 主任务 <!-- wb:id=root-1 -->\n  - [ ] 原有子任务 <!-- wb:id=sub-1 -->\n';
  const f=fixture({[path]:original});
  const root=await f.row('root-1');
  const added=await f.service.addSubtaskTrees(root,[
   {
    title:'新增子任务 A',
    priority:'high',
    children:[{title:'新增孙任务 A1',focused:true}],
   },
   {title:'新增子任务 B',due:'2026-10-18'},
  ]);
  expect(added.total).toBe(3);
  const updated=await f.row('root-1');
  expect(updated.children.map(c=>c.title)).toEqual(['原有子任务','新增子任务 A','新增子任务 B']);
  expect(updated.children[1].children[0]).toMatchObject({title:'新增孙任务 A1',focused:true,depth:3});

  const sub=await f.row('sub-1');
  await expect(f.service.addSubtaskTrees(sub,[{title:'孙任务',children:[{title:'越界第四层'}]}])).rejects.toThrow('三层');
  const grand=await f.service.addSubtaskTrees(sub,[{title:'合法孙一'},{title:'合法孙二'}]);
  expect(grand.total).toBe(2);
  expect((await f.row('sub-1')).children.map(c=>c.title)).toEqual(['合法孙一','合法孙二']);

  const grandNode=(await f.row('sub-1')).children[0];
  await expect(f.service.addSubtaskTrees(grandNode,[{title:'禁止'}])).rejects.toThrow('孙任务');

  await grand.undo();
  await added.undo();
  expect(f.files[path]).toBe(original);

  await f.service.setCompleted(await f.row('root-1'),true);
  await expect(f.service.addSubtaskTrees(await f.row('sub-1'),[{title:'被祖先锁定'}])).rejects.toThrow('先重新打开上层');
 });

 it('长期目标笔记支持批量添加任务树与子任务树，归档目标只读拦截',async()=>{
  const goalPath='Goals/架构升级.md';
  const original='---\nstatus: active\n---\n\n## 任务\n- [ ] 已有目标任务 <!-- wb:id=g-1 -->\n';
  const f=fixture({[goalPath]:original},goalPath);
  const added=await f.service.addTrees([
   {
    list:GOAL_TASK_SECTION.heading,
    node:{
     title:'里程碑一',
     priority:'high',
     children:[{title:'设计评审'},{title:'灰度发布'}],
    },
   },
   {
    list:GOAL_TASK_SECTION.heading,
    node:{title:'里程碑二',focused:true},
   },
  ]);
  expect(added.total).toBe(4);
  const milestone=await f.row(added.ids[0]);
  expect(milestone.children.map(c=>c.title)).toEqual(['设计评审','灰度发布']);

  const subAdded=await f.service.addSubtaskTrees(await f.row('g-1'),[{title:'目标子任务 1'},{title:'目标子任务 2'}]);
  expect(subAdded.total).toBe(2);
  expect((await f.row('g-1')).children.map(c=>c.title)).toEqual(['目标子任务 1','目标子任务 2']);

  await subAdded.undo();
  await added.undo();
  expect(f.files[goalPath]).toBe(original);

  f.files[goalPath]=original.replace('status: active','status: completed');
  await expect(f.service.addTrees([{list:GOAL_TASK_SECTION.heading,node:{title:'归档不可写'}}])).rejects.toThrow('重新开启目标');
 });
});

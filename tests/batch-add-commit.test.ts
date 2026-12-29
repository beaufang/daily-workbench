import { describe, expect, it, vi } from 'vitest';
import { commitBatch, toBatchNodeInput } from '../src/view/batch-add/commit';
import type { BatchTaskNode } from '../src/workbench/batch-outline';
import { GOAL_TASK_SECTION, type WorkbenchRecord } from '../src/workbench/parse';
import type { BatchTaskNodeInput, WorkbenchService } from '../src/workbench/service';

const TARGET={kind:'daily' as const,path:'Daily/Workbench/2026-12-29.md'};
const UNDO=vi.fn(async()=>{});

function node(partial:Partial<BatchTaskNode> & {title:string},children:BatchTaskNode[]=[]):BatchTaskNode{
 return {lineNumber:1,depth:1,priority:'normal',scheduled:'',due:'',state:'pending',focused:false,pinned:false,...partial,children};
}

function parentRow(partial:Partial<WorkbenchRecord>={}):WorkbenchRecord{
 return {id:'root-1',list:'工作',depth:1,title:'既有根任务',path:'Daily/Workbench/2026-12-29.md',ancestors:[],children:[],version:'v1',...partial} as unknown as WorkbenchRecord;
}

function source(overrides:Partial<Record<keyof WorkbenchService,unknown>>={}){
 const addTrees=vi.fn(async(requests:readonly {list:string;node:BatchTaskNodeInput}[],_expected?:unknown)=>({target:TARGET,ids:requests.map((_,index)=>'new-'+index),total:requests.length,undo:UNDO}));
 const addSubtaskTrees=vi.fn(async(_row:WorkbenchRecord,nodes:readonly BatchTaskNodeInput[])=>({...TARGET,ids:nodes.map((_,index)=>'sub-'+index),total:nodes.length,undo:UNDO}));
 return {addTrees,addSubtaskTrees,...overrides} as unknown as WorkbenchService & {addTrees:typeof addTrees;addSubtaskTrees:typeof addSubtaskTrees};
}

describe('批量添加写入编排',()=>{
 it('根任务模式按清单分流写入并回报默认清单、ID 与撤销',async()=>{
  const service=source();
  const info=await commitBatch({source:service,defaultList:'工作',goalName:'',roots:[node({title:'甲',list:'工作'}),node({title:'乙',list:'学习'}),node({title:'丙'})],target:TARGET});
  expect(service.addSubtaskTrees).not.toHaveBeenCalled();
  const [requests,target]=service.addTrees.mock.calls[0];
  expect(requests.map(request=>request.list)).toEqual(['工作','学习','工作']);
  expect(requests[2].node).toEqual({title:'丙',priority:'normal',due:'',scheduled:'',focused:false,pinned:false,state:'pending',recurrence:undefined});
  expect(target).toBe(TARGET);
  expect(info).toEqual({list:'工作',ids:['new-0','new-1','new-2'],total:3,undo:UNDO});
 });

 it('目标模式把全部根任务写入目标小节并回报目标名与路径',async()=>{
  const service=source();
  const info=await commitBatch({source:service,defaultList:'工作',goalPath:'Notes/Goals/发布.md',goalName:'发布',roots:[node({title:'甲',list:'学习'})],target:TARGET});
  const [requests]=service.addTrees.mock.calls[0];
  expect(requests.map(request=>request.list)).toEqual([GOAL_TASK_SECTION.heading]);
  expect(info).toMatchObject({list:'发布',goalPath:'Notes/Goals/发布.md',total:1});
 });

 it('子任务模式挂到父任务下，回报父清单并透传目标路径',async()=>{
  const service=source();
  const parent=parentRow({depth:1});
  const plain=await commitBatch({source:service,parent,defaultList:'工作',goalName:'',roots:[node({title:'子'})],target:TARGET});
  expect(service.addTrees).not.toHaveBeenCalled();
  expect(plain).toEqual({list:'工作',ids:['sub-0'],total:1,undo:UNDO});
  const goal=await commitBatch({source:service,parent,defaultList:'任务',goalPath:'Notes/Goals/发布.md',goalName:'发布',roots:[node({title:'子'})],target:TARGET});
  expect(goal).toMatchObject({list:'工作',goalPath:'Notes/Goals/发布.md',total:1});
  expect(Object.keys(goal).sort()).toEqual(['goalPath','ids','list','total','undo']);
 });

 it('子树按层级递归转换，空子级不输出 children 字段，单行覆盖全部保留',()=>{
  const input=toBatchNodeInput(node({title:'根',priority:'high',due:'2026-12-30',scheduled:'2026-12-29',state:'doing',focused:true,pinned:true,recurrence:'every week'},[
   node({title:'子',priority:'low',depth:2}),
  ]));
  expect(input).toEqual({
   title:'根',priority:'high',due:'2026-12-30',scheduled:'2026-12-29',state:'doing',focused:true,pinned:true,recurrence:'every week',
   children:[{title:'子',priority:'low',due:'',scheduled:'',focused:false,pinned:false,state:'pending',recurrence:undefined}],
  });
  expect(toBatchNodeInput(node({title:'叶'}))).not.toHaveProperty('children');
 });

 it('写入失败时原样抛出，由弹窗保留输入',async()=>{
  const service=source({addTrees:async()=>{throw new Error('来源不可写');}});
  await expect(commitBatch({source:service,defaultList:'工作',goalName:'',roots:[node({title:'甲'})],target:TARGET})).rejects.toThrow('来源不可写');
 });
});

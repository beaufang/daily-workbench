import { GOAL_TASK_SECTION } from '../../workbench/parse';
import type { BatchTaskNode } from '../../workbench/batch-outline';
import type { BatchTaskNodeInput } from '../../workbench/service';
import type { BatchAddResultInfo, BatchCommitInput } from './types';

export function toBatchNodeInput(item:BatchTaskNode):BatchTaskNodeInput {
 return {
  title:item.title,
  priority:item.priority,
  due:item.due,
  scheduled:item.scheduled,
  focused:item.focused,
  pinned:item.pinned,
  state:item.state,
  recurrence:item.recurrence,
  ...(item.children.length?{children:item.children.map(toBatchNodeInput)}:{}),
 };
}

export async function commitBatch(input:BatchCommitInput):Promise<BatchAddResultInfo> {
 const {source,parent,goalPath,goalName,defaultList,roots,target}=input;
 if(parent){
  const added=await source.addSubtaskTrees(parent,roots.map(toBatchNodeInput));
  return {list:parent.list,...(goalPath?{goalPath}:{}),ids:added.ids,total:added.total,undo:added.undo};
 }
 const added=await source.addTrees(
  roots.map(root=>({list:goalPath?GOAL_TASK_SECTION.heading:(root.list||defaultList),node:toBatchNodeInput(root)})),
  target
 );
 return {list:goalPath?goalName:defaultList,...(goalPath?{goalPath}:{}),ids:added.ids,total:added.total,undo:added.undo};
}

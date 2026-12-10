import type { WorkbenchRecord } from './parse';
export function* walk(node:WorkbenchRecord):Generator<WorkbenchRecord>{yield node;for(const child of node.children)yield* walk(child);}
export function descendants(node:WorkbenchRecord):WorkbenchRecord[]{const result:WorkbenchRecord[]=[];for(const child of node.children)result.push(child,...descendants(child));return result;}
export function scopedDescendants(node:WorkbenchRecord){return descendants(node).filter(child=>child.depth<=3);}
const subtaskRank=(row:WorkbenchRecord)=>row.state==='done'?3:row.state==='abandoned'?4:row.state==='paused'?2:row.pinned?0:1;
export function sortSubtasks(children:readonly WorkbenchRecord[]):WorkbenchRecord[]{
 return [...children].sort((a,b)=>{
  const diff=subtaskRank(a)-subtaskRank(b);
  if(diff)return diff;
  if(a.state==='done'&&b.state==='done')return (b.completed||'').localeCompare(a.completed||'');
  return 0;
 });
}

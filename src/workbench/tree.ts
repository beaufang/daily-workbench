import type { WorkbenchRecord } from './parse';
export function* walk(node:WorkbenchRecord):Generator<WorkbenchRecord>{yield node;for(const child of node.children)yield* walk(child);}
export function descendants(node:WorkbenchRecord):WorkbenchRecord[]{const result:WorkbenchRecord[]=[];for(const child of node.children)result.push(child,...descendants(child));return result;}
export function scopedDescendants(node:WorkbenchRecord){return descendants(node).filter(child=>child.depth<=3);}
const subtaskRank=(row:WorkbenchRecord)=>row.state==='done'?2:row.state==='abandoned'?3:row.pinned?0:1;
export function sortSubtasks(children:readonly WorkbenchRecord[]):WorkbenchRecord[]{return [...children].sort((a,b)=>subtaskRank(a)-subtaskRank(b));}

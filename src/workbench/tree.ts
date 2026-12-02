import type { WorkbenchRecord } from './parse';
export function* walk(node:WorkbenchRecord):Generator<WorkbenchRecord>{yield node;for(const child of node.children)yield* walk(child);}
export function descendants(node:WorkbenchRecord):WorkbenchRecord[]{const result:WorkbenchRecord[]=[];for(const child of node.children)result.push(child,...descendants(child));return result;}
export function scopedDescendants(node:WorkbenchRecord){return descendants(node).filter(child=>child.depth<=3);}

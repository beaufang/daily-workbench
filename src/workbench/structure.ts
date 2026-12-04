import { markdownLines } from '../markdown';
import { SourceError } from '../source';
import { taskSpan } from './metadata';
import { sameChain, scanWorkbench, type TaskSection, type WorkbenchRecord } from './parse';
import { alignBlock, assertSpanCovers, indentString, listSection, reparse, spliceBlock, subtreeSpan } from './text';
import { descendants, walk } from './tree';

export interface StructurePlan {apply:(text:string,row:WorkbenchRecord)=>string;expected:{ancestors:string[];list:string}}
export type SubtreeHost={kind:'node';row:WorkbenchRecord}|{kind:'list';name:string};
export function insertSubtree(text:string,parent:SubtreeHost,block:string,index?:number,workbenchHeading:TaskSection='工作台'):string{
 if(parent.kind==='list'){
  const section=listSection(text,parent.name,workbenchHeading);const roots=[...reparse(section.text,workbenchHeading).values()].filter(row=>row.list===parent.name&&!row.parentId);
  if(index===undefined||index===roots.length)return spliceBlock(section.text,section.end,alignBlock(block,''));
  if(index<0||index>roots.length)throw new SourceError('conflict');
  return spliceBlock(section.text,markdownLines(section.text)[roots[index].line].start,alignBlock(block,indentString(roots[index].raw)));
 }
 const row=reparse(text,workbenchHeading).get(parent.row.id);if(!row)throw new SourceError('conflict');
 const children=row.children;
 if(index!==undefined&&(index<0||index>children.length))throw new SourceError('conflict');
 if(index===undefined||index===children.length){const span=taskSpan(text,row);assertSpanCovers(row,span);return spliceBlock(text,span.end,alignBlock(block,indentString(row.raw)+'  '));}
 const sibling=children[index];
 return spliceBlock(text,markdownLines(text)[sibling.line].start,alignBlock(block,indentString(sibling.raw)));
}
export function moveSubtree(text:string,node:WorkbenchRecord,parent:SubtreeHost,index?:number,workbenchHeading:TaskSection='工作台'):string{
 const span=subtreeSpan(text,node);assertSpanCovers(node,span);
 const block=text.slice(span.start,span.end);
 return insertSubtree(text.slice(0,span.start)+text.slice(span.end),parent,block,index,workbenchHeading);
}
export function siblingsOf(text:string,node:WorkbenchRecord,workbenchHeading:TaskSection='工作台'):WorkbenchRecord[]{
 const parsed=scanWorkbench(text,'',workbenchHeading);const row=parsed.byId.get(node.id);if(!row)throw new SourceError('conflict');
 if(row.parentId)return parsed.byId.get(row.parentId)?.children??[];
 return parsed.items.filter(item=>item.list===row.list&&!item.parentId);
}
export function reorderSiblingBlock(text:string,node:WorkbenchRecord,delta:1|-1,workbenchHeading:TaskSection='工作台'):string{
 const siblings=siblingsOf(text,node,workbenchHeading);const index=siblings.findIndex(sibling=>sibling.id===node.id);const target=index+delta;
 if(index<0||target<0||target>=siblings.length)throw new SourceError('conflict');
 const [first,second]=delta===1?[siblings[index],siblings[target]]:[siblings[target],siblings[index]];
 const a=subtreeSpan(text,first),b=subtreeSpan(text,second);if(b.start<a.end)throw new SourceError('conflict');
 return text.slice(0,a.start)+text.slice(b.start,b.end)+text.slice(a.end,b.start)+text.slice(a.start,a.end)+text.slice(b.end);
}
export function removeSubtree(text:string,node:WorkbenchRecord):string{
 const span=subtreeSpan(text,node);assertSpanCovers(node,span);
 return text.slice(0,span.start)+text.slice(span.end);
}
export function assertSubtree(text:string,path:string,expected:{id:string;ancestors:string[];list:string;ids:string[]},workbenchHeading:TaskSection='工作台'):WorkbenchRecord{
 const parsed=scanWorkbench(text,path,workbenchHeading);const matches=parsed.items.flatMap(item=>[...walk(item)]).filter(item=>item.id===expected.id);const row=matches[0];
 if(matches.length!==1||!row||row.problem||!sameChain(row.ancestors,expected.ancestors)||row.list!==expected.list)throw new SourceError('conflict');
 const ids=[...walk(row)].map(node=>node.id);
 if(ids.length!==expected.ids.length||ids.some((id,position)=>id!==expected.ids[position]))throw new SourceError('conflict');
 return row;
}
export function maxRelativeDepth(row:WorkbenchRecord){return descendants(row).reduce((max,node)=>Math.max(max,node.depth-row.depth),0);}

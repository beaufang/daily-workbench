import { appendSection, markdownLines, splitRawLines } from '../markdown';
import { SourceError } from '../source';
import { taskSpan, type TaskSpan } from './metadata';
import { scanWorkbench, type TaskSection, type WorkbenchRecord } from './parse';
import { walk } from './tree';

export function subtreeSpan(text:string,row:WorkbenchRecord):TaskSpan{return taskSpan(text,row);}
function blockIndent(block:string){return (block.split('\n',1)[0].match(/^[ \t]*/)||[''])[0];}
export function indentString(raw:string){return raw.match(/^\s*/)?.[0]||'';}
export function assertSpanCovers(node:Pick<WorkbenchRecord,'line'|'children'>,span:TaskSpan){
 for(const child of node.children)for(const descendant of walk(child))if(descendant.line<node.line||descendant.line>span.lastLine)throw new SourceError('conflict');
}
function indentCols(prefix:string){return prefix.replace(/\t/g,'    ').length;}
export function reindent(block:string,delta:number):string{
 if(!delta)return block;
 return splitRawLines(block).map(raw=>{
  const body=raw.replace(/\r?\n$/,'');const ending=raw.slice(body.length);
  if(!body.trim())return raw;
  const prefix=(body.match(/^[ \t]*/)||[''])[0];
  const nextCols=indentCols(prefix)+delta;
  if(nextCols<0)throw new SourceError('conflict');
  return ' '.repeat(nextCols)+body.slice(prefix.length)+ending;
 }).join('');
}
export function alignBlock(block:string,target:string){
 const base=blockIndent(block);
 const delta=indentCols(target)-indentCols(base);
 if(!delta&&target===base)return block;
 return reindent(block,delta);
}
export function spliceBlock(text:string,offset:number,block:string):string{
 const nl=text.includes('\r\n')?'\r\n':'\n';const before=text.slice(0,offset);const body=block.replace(/\r?\n/g,nl).replace(/\r?\n$/,'');
 return before+(before&&!before.endsWith('\n')?nl:'')+body+nl+text.slice(offset);
}
export function listSection(text:string,list:string,scope:TaskSection='工作台'):{text:string;end:number}{
 const workbenchHeading=typeof scope==='string'?scope:scope.heading;
 const nl=text.includes('\r\n')?'\r\n':'\n';let output=text;let lines=markdownLines(output);
 const rootHeadings=()=>lines.filter(line=>line.heading?.level===2&&line.heading.text===workbenchHeading);
 let roots=rootHeadings();
 if(!roots.length){output=(output?(output.endsWith('\n')?'':nl)+nl:'')+'## '+workbenchHeading+nl;lines=markdownLines(output);roots=rootHeadings();}
 if(roots.length!==1)throw new SourceError('conflict');
 const root=roots[0];const rootEnd=lines.find(line=>line.start>root.start&&line.heading&&line.heading.level<=2)?.start??output.length;
 if(typeof scope!=='string'){if(list!==scope.heading)throw new SourceError('conflict');return {text:output,end:rootEnd};}
 let sections=lines.filter(line=>line.start>root.start&&line.start<rootEnd&&line.heading?.level===3&&line.heading.text===list);
 if(sections.length>1)throw new SourceError('conflict');
 if(!sections.length){
  const before=output.slice(0,rootEnd);output=before+(before.endsWith('\n')?'':nl)+'### '+list+nl+output.slice(rootEnd);lines=markdownLines(output);
  const nextRoots=lines.filter(line=>line.heading?.level===2&&line.heading.text===workbenchHeading);
  if(nextRoots.length!==1)throw new SourceError('conflict');
  const nextRoot=nextRoots[0];
  const nextRootEnd=lines.find(line=>line.start>nextRoot.start&&line.heading&&line.heading.level<=2)?.start??output.length;
  sections=lines.filter(line=>line.start>nextRoot.start&&line.start<nextRootEnd&&line.heading?.level===3&&line.heading.text===list);
 }
 if(sections.length!==1)throw new SourceError('conflict');
 const section=sections[0];
 const end=lines.find(line=>line.start>section.start&&line.heading&&line.heading.level<=3)?.start??output.length;
 return {text:output,end};
}
export function reparse(text:string,workbenchHeading:TaskSection='工作台'){return scanWorkbench(text,'',workbenchHeading).byId;}
export function replaceLine(text:string,line:number,raw:string){const rows=markdownLines(text);const row=rows[line];if(!row)throw new SourceError('conflict');const ending=text.slice(row.start,row.end).match(/\r?\n$/)?.[0]||'';return text.slice(0,row.start)+raw+ending+text.slice(row.end);}
export function appendEntry(text:string,list:string,addition:string,workbenchHeading:TaskSection='工作台'):string {
 if(typeof workbenchHeading!=='string'){
  if(list!==workbenchHeading.heading)throw new SourceError('conflict');
  return appendSection(text,workbenchHeading.heading,addition,2);
 }
 const nl=text.includes('\r\n')?'\r\n':'\n';let lines=markdownLines(text);let roots=lines.filter(l=>l.heading?.level===2&&l.heading.text===workbenchHeading);
 if(roots.length>1)throw new SourceError('conflict');
 if(!roots.length){text+=(text?(text.endsWith('\n')?'':nl)+nl:'')+'## '+workbenchHeading+nl;lines=markdownLines(text);roots=lines.filter(l=>l.heading?.level===2&&l.heading.text===workbenchHeading);}
 if(roots.length!==1)throw new SourceError('conflict');const root=roots[0];const rootEnd=lines.find(l=>l.start>root.start&&l.heading&&l.heading.level<=2)?.start??text.length;
 const sections=lines.filter(l=>l.start>root.start&&l.start<rootEnd&&l.heading?.level===3&&l.heading.text===list);if(sections.length>1)throw new SourceError('conflict');
 const section=sections[0];const offset=section?(lines.find(l=>l.start>section.start&&l.heading&&l.heading.level<=3)?.start??text.length):rootEnd;
 const before=text.slice(0,offset);return before+(before.endsWith('\n')?'':nl)+(section?'':nl+'### '+list+nl)+addition.replace(/\n/g,nl)+nl+text.slice(offset);
}

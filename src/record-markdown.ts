import type { TextSelection } from './format-text';

export type MarkdownAction='enter'|'break'|'indent'|'outdent'|'bullet'|'ordered'|'task'|'heading4'|'quote'|'codeblock';
interface MarkdownEdit {text:string;selection:TextSelection}
const listPattern=/^(\s*)([-+*]|\d+[.)]) (\[[ xX]\] )?/;
const heading4Pattern=/^(\s*)#### /;
const anyHeadingPattern=/^(\s*)#{1,6}\s+/;
const quotePattern=/^(\s*)> ?/;
export function editRecordMarkdown(text:string,selection:TextSelection,action:MarkdownAction):MarkdownEdit|undefined {
 const start=Math.min(selection.anchor,selection.head),end=Math.max(selection.anchor,selection.head);
 const lineStart=start===0?0:text.lastIndexOf('\n',start-1)+1;
 const replace=(from:number,to:number,value:string,cursor=from+value.length):MarkdownEdit=>({text:text.slice(0,from)+value+text.slice(to),selection:{anchor:cursor,head:cursor}});
 const before=text.slice(lineStart,start),prefix=listPattern.exec(before);
 const fences=text.slice(0,lineStart).split('\n').reduce<string|undefined>((open,line)=>{const match=/^\s*(`{3,}|~{3,})/.exec(line);if(!match)return open;if(!open)return match[1];return match[1][0]===open[0]&&match[1].length>=open.length?undefined:open;},undefined);
 if(action==='break')return replace(start,end,'\n');
 if(action==='codeblock'){
  if(end>start){
   const selected=text.slice(start,end);
   const pre=start>0&&text[start-1]!=='\n'?'\n':'';
   const post=end<text.length&&text[end]!=='\n'?'\n':'';
   const open=pre+'```\n';
   const inserted=open+selected+'\n```'+post;
   const innerStart=start+open.length;
   const innerEnd=innerStart+selected.length;
   const reversed=selection.anchor>selection.head;
   return {text:text.slice(0,start)+inserted+text.slice(end),selection:reversed?{anchor:innerEnd,head:innerStart}:{anchor:innerStart,head:innerEnd}};
  }
  const currentEnd=text.indexOf('\n',start)<0?text.length:text.indexOf('\n',start);
  if(!text.slice(lineStart,currentEnd).trim())return replace(lineStart,currentEnd,'```\n\n```',lineStart+4);
  const pre=start>0&&text[start-1]!=='\n'?'\n':'';
  const post=start<text.length&&text[start]!=='\n'?'\n':'';
  const open=pre+'```\n';
  return replace(start,start,open+'\n```'+post,start+open.length);
 }
 if(action==='enter'){
  if(fences)return replace(start,end,'\n'+(/^\s*/.exec(before)?.[0]||''));
  if(prefix){
   if(before.slice(prefix[0].length).trim()===''&&text.slice(start,text.indexOf('\n',start)<0?text.length:text.indexOf('\n',start)).trim()==='')return replace(lineStart,end,'');
   const marker=/^\d/.test(prefix[2])?String(Number.parseInt(prefix[2],10)+1)+prefix[2].slice(-1):prefix[2];
   return replace(start,end,'\n'+prefix[1]+marker+' '+(prefix[3]?'[ ] ':''));
  }
  return replace(start,end,'\n');
 }
 if((action==='indent'||action==='outdent')&&!listPattern.test(text.slice(lineStart,text.indexOf('\n',start)<0?text.length:text.indexOf('\n',start)))&&start===end)return undefined;
 const last=end>start&&text[end-1]==='\n'?end-1:end;
 const lineEnd=text.indexOf('\n',last)<0?text.length:text.indexOf('\n',last);
 const lines=text.slice(lineStart,lineEnd).split('\n');let offset=lineStart;
 const allH4=action==='heading4'&&lines.every(line=>heading4Pattern.test(line));
 const nonEmpty=lines.filter(line=>line.trim().length>0);
 const allQuote=action==='quote'&&(nonEmpty.length?nonEmpty:lines).every(line=>quotePattern.test(line));
 const changes=lines.map((line,index)=>{
  let remove=0,add='';
  if(action==='indent')add='  ';
  else if(action==='outdent')remove=/^(?: {1,2}|\t)/.exec(line)?.[0].length||0;
  else if(action==='heading4'){
   const h4=heading4Pattern.exec(line);
   if(allH4&&h4){remove=h4[0].length;add=h4[1];}
   else{const anyH=anyHeadingPattern.exec(line);const indent=anyH?.[1]??(/^\s*/.exec(line)?.[0]||'');remove=anyH?.[0].length??indent.length;add=indent+'#### ';}
  }else if(action==='quote'){
   const quoted=quotePattern.exec(line);
   if(allQuote){if(quoted){remove=quoted[0].length;add=quoted[1];}}
   else if(!quoted){const indent=/^\s*/.exec(line)?.[0]||'';remove=indent.length;add=indent+'> ';}
  }else{const old=listPattern.exec(line);remove=old?.[0].length||(/^\s*/.exec(line)?.[0].length||0);add=(old?.[1]||/^\s*/.exec(line)?.[0]||'')+(action==='bullet'?'- ':action==='ordered'?String(index+1)+'. ':'- [ ] ');}
  const change={at:offset,remove,add};offset+=line.length+1;return change;
 });
 const position=(value:number)=>changes.reduce((result,change)=>value<change.at?result:result+change.add.length-Math.min(change.remove,value-change.at),value);
 return {text:text.slice(0,lineStart)+lines.map((line,index)=>changes[index].add+line.slice(changes[index].remove)).join('\n')+text.slice(lineEnd),selection:{anchor:position(selection.anchor),head:position(selection.head)}};
}

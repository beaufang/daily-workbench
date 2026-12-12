import { SourceError } from './source';
export interface MarkdownLine { text:string; start:number; end:number; line:number; active:boolean; heading?:{level:number;text:string} }
export function splitRawLines(text:string):string[] {
 if(!text)return [''];
 const lines:string[]=[];
 let start=0;
 for(let i=0;i<text.length;i++){
  if(text.charCodeAt(i)===10){lines.push(text.slice(start,i+1));start=i+1;}
 }
 if(start<text.length)lines.push(text.slice(start));
 return lines;
}
function findClosingTicks(text:string,start:number,count:number,allowEmpty:boolean,stopAtBlankLine:boolean):number {
 const limit=stopAtBlankLine?(() => {const blank=text.slice(start).search(/\r?\n[ \t]*\r?\n/);return blank<0?text.length:start+blank;})():text.length;
 let i=allowEmpty?start:start+1;
 while(i<limit){
  if(text.charCodeAt(i)===96){
   let j=i;
   while(j<text.length&&text.charCodeAt(j)===96)j++;
   if(j-i===count&&j<=limit)return i;
   i=j;
  }else i++;
 }
 return -1;
}
const HIGHLIGHT_NON_CODE=/\\[\\=]|<!--[\s\S]*?(?:-->|$)|%%[\s\S]*?(?:%%|$)|<(?<code>pre|code)\b[^>]*>[\s\S]*?<\/\k<code>>|<\/?[a-z][^>\r\n]*>|!?\[\[[^\]\r\n]+\]\]|\]\([^\r\n)]*\)/giy;
export function maskHighlightText(text:string):string {
 let out='';
 let i=0;
 while(i<text.length){
  if(text.charCodeAt(i)===96){
   let j=i;
   while(j<text.length&&text.charCodeAt(j)===96)j++;
   const close=findClosingTicks(text,j,j-i,true,true);
   if(close>=0){
    const end=close+(j-i);
    out+=text.slice(i,end).replace(/[^\r\n]/g,'\0');
    i=end;
   }else{
    out+=text.slice(i,j);
    i=j;
   }
   continue;
  }
  HIGHLIGHT_NON_CODE.lastIndex=i;
  const match=HIGHLIGHT_NON_CODE.exec(text);
  if(match){
   out+=match[0].replace(/[^\r\n]/g,'\0');
   i=HIGHLIGHT_NON_CODE.lastIndex;
   continue;
  }
  out+=text[i++];
 }
 return out;
}
export function findHighlightSpans(masked:string):{open:number;close:number}[] {
 const spans:{open:number;close:number}[]=[];
 let i=0;
 while(i<masked.length-3){
  if(masked[i]==='='&&masked[i+1]==='='&&(i===0||masked[i-1]!=='=')&&masked[i+2]!=='='&&!/\s/.test(masked[i+2])){
   const nextEq=masked.indexOf('==',i+2);
   const blank=masked.slice(i+2).search(/\r?\n[ \t]*\r?\n/);
   const limit=blank<0?masked.length:i+2+blank;
   if(nextEq>i+2&&nextEq<limit&&masked[nextEq+2]!=='='&&!/\s/.test(masked[nextEq-1])){
    spans.push({open:i,close:nextEq});
    i=nextEq+2;
    continue;
   }
   i+=2;
   continue;
  }
  i++;
 }
 return spans;
}
const PROSE_COMMENT=/<!--[\s\S]*?-->|%%[\s\S]*?%%/gy;
export function stripProseNoise(text:string):string {
 let out='';
 let i=0;
 while(i<text.length){
  if(text.charCodeAt(i)===96){
   let j=i;
   while(j<text.length&&text.charCodeAt(j)===96)j++;
   const close=findClosingTicks(text,j,j-i,false,false);
   if(close>=0){
    out+=' ';
    i=close+(j-i);
   }else{
    out+=text.slice(i,j);
    i=j;
   }
   continue;
  }
  PROSE_COMMENT.lastIndex=i;
  if(PROSE_COMMENT.exec(text)){
   out+=' ';
   i=PROSE_COMMENT.lastIndex;
   continue;
  }
  out+=text[i++];
 }
 return out;
}
let parsedText:string|null=null;let parsedLines:MarkdownLine[]=[];
export function markdownLines(text:string):MarkdownLine[] {
 if(text===parsedText)return parsedLines;
 const lines:MarkdownLine[]=[];let start=0;let fence:{mark:string;length:number}|undefined;let frontmatter=false;let comment=false;const lists:{indent:number;content:number}[]=[];
 for(const [line,raw] of splitRawLines(text).entries()){
  const body=raw.replace(/\r?\n$/,'');let active=true;
  if(line===0&&/^\uFEFF?---\s*$/.test(body))frontmatter=true;
  if(frontmatter){active=false;if(line>0&&/^(---|\.\.\.)\s*$/.test(body))frontmatter=false;}
  else if(comment||body.trimStart().startsWith('<!--')){active=false;comment=!body.includes('-->');}
  else if(fence){active=false;if(new RegExp('^\\s*'+fence.mark+'{'+fence.length+',}\\s*$').test(body))fence=undefined;}
  else {
   const indent=(body.match(/^\s*/)?.[0]||'').replace(/\t/g,'    ').length;while(lists.length&&indent<=lists.at(-1)!.indent&&body.trim())lists.pop();const parent=lists.at(-1);const nested=!!parent&&indent>=parent.content&&indent<parent.content+4;
   const open=body.match(/^\s*(`{3,}|~{3,})(.*)$/);if(open&&(indent<4||nested)&&!(open[1][0]==='`'&&open[2].includes('`'))){fence={mark:open[1][0],length:open[1].length};active=false;}
   else if(indent>=4&&!nested)active=false;
   const list=body.match(/^\s*((?:[-+*]|\d+[.)])\s+)/);if(active&&list)lists.push({indent,content:indent+list[1].replace(/\t/g,'    ').length});
   else if(body.trim()&&indent===0)lists.length=0;
  }
  const match=active?body.match(/^ {0,3}(#{1,6})\s+(.+?)\s*$/):null;
  lines.push({text:body,start,end:start+raw.length,line,active,heading:match?{level:match[1].length,text:match[2].replace(/\s+#+\s*$/,'').trim()}:undefined});start+=raw.length;
 }
 parsedText=text;parsedLines=lines;return lines;
}
export function fenceOpen(line:string):{mark:string;length:number}|null {
 const match=line.match(/^( {0,3})(`{3,}|~{3,})(.*)$/);if(!match)return null;
 if(match[2][0]==='`'&&match[3].includes('`'))return null;
 return {mark:match[2][0],length:match[2].length};
}
export function fenceClose(line:string,fence:{mark:string;length:number}):boolean {
 return new RegExp('^ {0,3}'+fence.mark+'{'+fence.length+',}[ \\t]*$').test(line);
}
export function appendSection(text:string,heading:string,content:string,level?:number):string {
 const newline=text.includes('\r\n')?'\r\n':'\n';const addition=content.replace(/\r?\n/g,newline);
 const lines=markdownLines(text);const matches=lines.filter(x=>x.heading?.text===heading.trim()&&(level===undefined||x.heading.level===level));
 if(matches.length>1)throw new SourceError('conflict');
 if(!matches.length)return (text?text+(text.endsWith('\n')?'':newline)+newline:'')+'#'.repeat(level??2)+' '+heading+newline+addition+newline;
 const matched=matches[0];const next=lines.find(x=>x.start>matched.start&&x.heading&&x.heading.level<=matched.heading!.level);const offset=next?.start??text.length;
 const before=text.slice(0,offset);return before+(before.endsWith('\n')?'':newline)+addition+newline+text.slice(offset);
}

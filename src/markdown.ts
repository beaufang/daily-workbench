import { SourceError } from './source';
export interface MarkdownLine { text:string; start:number; end:number; line:number; active:boolean; heading?:{level:number;text:string} }
let parsedText:string|null=null;let parsedLines:MarkdownLine[]=[];
export function markdownLines(text:string):MarkdownLine[] {
 if(text===parsedText)return parsedLines;
 const lines:MarkdownLine[]=[];let start=0;let fence:{mark:string;length:number}|undefined;let frontmatter=false;let comment=false;const lists:{indent:number;content:number}[]=[];
 for(const [line,raw] of text.split(/(?<=\n)/).entries()){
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

import { RangeSet, RangeValue, type Range } from '@codemirror/state';
import { Lexer, type Token } from 'marked';

class Mark extends RangeValue {
 constructor(readonly kind:string,readonly start:number,readonly end:number){super();}
}
export interface LiveRun {from:number;to:number;style:string;source?:Mark}

function lineMarks(line:string){
 const ranges:Range<Mark>[]=[];
 const add=(kind:string,from:number,to:number,left=0,right=0)=>{
  if(from+left>=to-right)return;
  const source=new Mark('syntax',from,to);
  if(left)ranges.push(source.range(from,from+left));
  if(right)ranges.push(source.range(to-right,to));
  ranges.push(new Mark(kind,from,to).range(from+left,to-right));
 };
 const block=/^(\s*)(#{1,6}|>|[-*+]|\d+[.)])([ \t]+)/.exec(line);
 let start=0;
 if(block){
  start=block[0].length;
  const marker=block[2];
  if(marker.startsWith('#'))add('heading',block[1].length,line.length,marker.length+1);
  else if(marker==='>'){
   add('quote-prefix',block[1].length,start);
   add('quote',start,line.length);
  }
  else{
   const task=/^\[([xX ])\] /.exec(line.slice(start));
   const numbered=/^\d/.test(marker);
   if(!task||numbered)add('list',block[1].length,block[1].length+marker.length);
   if(task){
    add(task[1]===' '?'todo':'done',numbered?start:block[1].length,start+3);
    start+=4;
    if(task[1]!==' ')add('checked',start,line.length);
   }
  }
 }
 const inline=(tokens:Token[],offset:number)=>{
  for(const token of tokens){
   const {raw,type}=token;
   const from=offset,to=offset+raw.length;
   offset=to;
   if(type==='codespan'){
    const ticks=raw.match(/^`+/)?.[0].length??1;
    add('code',from,to,ticks,ticks);
   }else if(type==='strong'||type==='em'||type==='del'){
    const width=type==='strong'?2:type==='em'?1:(raw.startsWith('~~')?2:1);
    add(type,from,to,width,width);
    if(token.tokens)inline(token.tokens,from+width);
   }else if(type==='link'){
    const close=raw.lastIndexOf('](');
    if(raw.startsWith('[')&&close>1)add('link',from,to,1,raw.length-close);
    else add('link',from,to);
   }else if(type==='text'){
    for(const match of raw.matchAll(/\[\[([^[\]\n]+)\]\]|==([^=\n]+)==|#[\p{L}\p{N}_/-]+/gu)){
     const a=from+match.index,b=a+match[0].length;
     if(match[1]){
      if(line[a-1]==='!')continue;
      const divider=match[0].lastIndexOf('|');
      add('link',a,b,divider<0?2:divider+1,2);
     }else if(match[2])add('highlight',a,b,2,2);
     else if(a===0||/\s/.test(line[a-1]))add('tag',a,b);
    }
   }
  }
 };
 if(/[*_`~#[=]/.test(line.slice(start)))inline(Lexer.lexInline(line.slice(start)),start);
 const runs:LiveRun[]=[];
 if(ranges.length)RangeSet.spans([RangeSet.of(ranges,true)],0,line.length,{
  span(from,to,active){
   if(!active.length)return;
   const source=active.find(mark=>mark.kind==='syntax'||mark.kind==='quote-prefix'||mark.kind==='todo'||mark.kind==='done');
   runs.push({from,to,style:active.map(mark=>'wb-md-'+mark.kind).join(' '),source});
  },
  point(){}
 });
 return runs;
}

export function recordLiveRuns(text:string,cache=new Map<string,LiveRun[]>()){
 const runs:LiveRun[]=[];
 const used=new Set<string>();
 let base=0,fence='';
 for(const line of text.split('\n')){
  const open=/^\s*(`{3,}|~{3,})(.*)$/.exec(line);
  if(open||fence){
   if(!fence)fence=open![1];
   else if(open&&open[1][0]===fence[0]&&open[1].length>=fence.length&&!open[2].trim())fence='';
   if(line.length)runs.push({from:base,to:base+line.length,style:'wb-md-fence'});
  }else if(line.length>0&&line.length<=4096){
   used.add(line);
   let parts=cache.get(line);
   if(!parts){parts=lineMarks(line);cache.set(line,parts);}
   for(const {from,to,style,source} of parts){
    runs.push({from:base+from,to:base+to,style,source:source&&new Mark(source.kind,base+source.start,base+source.end)});
   }
  }
  base+=line.length+1;
 }
 for(const line of cache.keys())if(!used.has(line))cache.delete(line);
 return runs;
}

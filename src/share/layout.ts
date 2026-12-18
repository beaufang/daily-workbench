import type { Block, Span } from './content';
import type { Theme } from './art';

const sans='-apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'grapheme'}):null;
type Glyph=Span&{font:string;width:number};
export type Row={kind:Block['kind']|'title';height:number;gap:number;runs:Glyph[];bullet?:string;indent:number;image?:HTMLCanvasElement};
type Measure=(font:string,text:string)=>number;
const closing=/^[，。？！、；：）》】”’…,.!?;:%)]/;
const opening=/[（《【“‘(]$/;
const word=/^[a-zA-Z0-9_]$/;

function wrap(runs:Span[],width:number,measure:Measure,fontFor:(span:Span)=>string){
 const lines:Glyph[][]=[];
 let line:Glyph[]=[],used=0;
 function emit(at=line.length){
  lines.push(line.splice(0,at));
  used=line.reduce((sum,r)=>sum+r.width,0);
 }
 for(const run of runs){
  const font=fontFor(run);
  const units=segmenter?segmenter.segment(run.text):run.text;
  for(const unit of units){
   const text=typeof unit==='string'?unit:unit.segment;
   if(text==='\n'){emit();continue;}
   const w=measure(font,text);
   if(used+w>width&&line.length){
    let at=line.length;
    if(word.test(text)){
     while(at&&word.test(line[at-1].text))at--;
     if(!at)at=line.length;
    }
    if(closing.test(text)&&at>1)at--;
    while(at>1&&opening.test(line[at-1].text))at--;
    emit(at);
    if(used+w>width)emit();
    if(text===' '&&!run.mono)continue;
   }
   line.push({...run,text,font,width:w});used+=w;
  }
 }
 if(line.length)emit();
 return lines;
}

export function paginate(title:string,blocks:Block[],theme:Theme,height:number,measure:Measure,images:Map<string,HTMLCanvasElement>){
 const pages:Row[][]=[];
 const max=height-286;
 const brief=blocks.reduce((n,b)=>n+b.runs.reduce((sum,r)=>sum+r.text.length,0),0)<80&&blocks.length<=4;
 const base=brief?52:42;
 const widths=new Map<string,number>();
 const cached:Measure=(font,text)=>{
  const key=font+'|'+text;
  if(!widths.has(key))widths.set(key,measure(font,text));
  return widths.get(key)!;
 };
 const rows:Row[]=[];
 const content:(Omit<Block,'kind'>&{kind:Row['kind']})[]=[...blocks];
 if(title.trim())content.unshift({kind:'title',runs:[{text:title.trim()}]});
 for(const block of content){
  const {kind,bullet}=block;
  const indent=bullet?Math.max(58,measure('bold 40px '+sans,bullet)+18):kind==='quote'?45:kind==='code'?22:0;
  const image=block.image?images.get(block.image):undefined;
  if(kind==='rule'||image){
   rows.push({kind,indent,image,gap:24,runs:[],height:image?Math.min(max-160,Math.round(896*image.height/image.width)):32});
   continue;
  }
  if(kind==='image')continue;
  const heading=kind==='heading'||kind==='title';
  const size=kind==='title'?(brief?87:76):kind==='heading'?52:kind==='code'?35:base;
  const lines=wrap(block.runs,896-indent-(kind==='code'?22:0),cached,span=>{
   const face=span.mono?'Menlo,Consolas,monospace':heading?theme.face:sans;
   return (heading||span.bold?'bold ':'')+size+'px '+face;
  });
  lines.forEach((runs,index)=>rows.push({
   kind,indent,runs,bullet:index===0?bullet:undefined,height:Math.round(size*(heading?1.32:1.59)),
   gap:index?0:kind==='heading'||rows.at(-1)?.kind==='title'?38:bullet?12:26
  }));
 }
 let page:Row[]=[],used=0;
 for(let i=0;i<rows.length;i++){
  const row=rows[i],next=rows[i+1];
  const keep=next&&(row.kind==='heading'||row.kind==='title'||(row.gap&&!next.gap)||(!next.gap&&rows[i+2]?.gap!==0));
  const extra=keep&&next.height+next.gap+row.height<=max?next.height+next.gap:0;
  if(page.length&&used+row.gap+row.height+extra>max){
   pages.push(page);page=[];used=0;
  }
  if(!page.length)row.gap=0;
  page.push(row);used+=row.gap+row.height;
 }
 if(page.length)pages.push(page);
 return pages;
}

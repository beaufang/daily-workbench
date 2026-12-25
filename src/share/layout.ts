import type { Block, ShareMetric, ShareVisual, Span, Table } from './content';
import { mono, type Theme } from './art';

export const WIDTH=1600;
export const formats=[{height:2000,label:'4:5 竖版'},{height:2133,label:'3:4 竖版'},{height:1600,label:'1:1 方形'}];
const words=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'word'}):null;
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'grapheme'}):null;
type Glyph=Span&{font:string;width:number};
export type Row={
 table?:{header:boolean;widths:number[];lines:Row[];repeat?:Row};
 metrics?:ShareMetric[];
 visual?:ShareVisual;
 kind:Block['kind']|'title';height:number;gap:number;runs:Glyph[];bullet?:string;indent:number;image?:HTMLCanvasElement;
 x:number;y:number;width:number;size:number;section?:number;drop?:number;dropSize?:number;inset:number;last:boolean;first:boolean;
};
export type Page={rows:Row[];annotation:boolean;headerLabel?:string;divider?:number;columns?:{top:number;bottom:number};short:boolean;aphorism:boolean;vertical:boolean};
type Measure=(font:string,text:string)=>number;
const closing=/^[，。？！、；：）》】”’…,.!?;:%)]/;
const opening=/[（《【“‘(]$/;
const word=/^[a-zA-Z0-9_]$/;

function wrap(runs:Span[],width:number,measure:Measure,fontFor:(span:Span)=>string,drop=0){
 const lines:Glyph[][]=[];
 let line:Glyph[]=[],used=0;
 const available=()=>width-(lines.length<2?drop:0);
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
   if(used+w>available()&&line.length){
    let at=line.length;
    if(word.test(text)){
     while(at&&word.test(line[at-1].text))at--;
     if(!at)at=line.length;
    }
    if(closing.test(text)&&at>1)at--;
    while(at>1&&opening.test(line[at-1].text))at--;
    emit(at);
    if(used+w>available())emit();
    if(text===' '&&!run.mono)continue;
   }
   line.push({...run,text,font,width:w});used+=w;
  }
 }
 if(line.length)emit();
 return lines;
}

function balancePhrase(lines:Glyph[][],room:number){
 const glyphs=lines.flat(),count=glyphs.length;
 const phrase=glyphs.map(g=>g.text).join('');
 const boundaries=new Set<number>();
 if(words)for(const unit of words.segment(phrase))boundaries.add(unit.index);
 const offsets:number[]=[];
 let offset=0;
 for(const g of glyphs){offset+=g.text.length;offsets.push(offset);}
 const total=glyphs.reduce((n,g)=>n+g.width,0);
 const target=total/lines.length;
 const scores=Array<number>(count+1).fill(Infinity);
 const breaks=Array<number>(count+1).fill(0);
 scores[count]=0;
 for(let i=count-1;i>=0;i--){
  let used=0;
  for(let j=i;j<count;j++){
   const end=glyphs[j].text,next=glyphs[j+1]?.text??'';
   used+=glyphs[j].width;
   if(used>room)break;
   if(next&&(opening.test(end)||closing.test(next)||word.test(end)&&word.test(next)))continue;
   const penalty=!next||/[。！？；]/.test(end)?0:/[，、：\s]/.test(end)?0.03:0.65;
   const splitWord=next&&words&&!boundaries.has(offsets[j]);
   const hanging=next&&/^[在沿和及与而或从向把被就的]$/.test(end);
   const orphan=j===i||j===i+1&&closing.test(end);
   const cost=scores[j+1]+(used/target-1)**2+penalty+(orphan?1:0)+(splitWord||hanging?0.45:0);
   if(cost<=scores[i]){scores[i]=cost;breaks[i]=j+1;}
  }
 }
 if(!breaks[0])return lines;
 const result:Glyph[][]=[];
 for(let i=0;i<count;i=breaks[i])result.push(glyphs.slice(i,breaks[i]));
 return result;
}

function headline(text:string):Span[]{
 return text.trim().split(/(==[^=\n]+==)/g).filter(Boolean).map(piece=>
  /^==[^=\n]+==$/.test(piece)?{text:piece.slice(2,-2),mark:true}:{text:piece});
}

function tableRows(table:Table,width:number,size:number,space:number,measure:Measure,font:(span:Span)=>string){
 const result:Row[]=[];
 const pad=Math.round(size*.44),lineHeight=Math.round(size*1.4);
 const maxColumns=Math.max(1,Math.floor(width/(size*3+2*pad)));
 for(let start=0;start<table.align.length;start+=maxColumns){
  const align=table.align.slice(start,start+maxColumns);
  const cells=table.rows.map(row=>row.slice(start,start+maxColumns));
  const minimum=Math.min(size*4,width/align.length-2*pad);
  const demands=align.map((_,i)=>{
   let needed=minimum;
   for(const row of cells){
    const length=row[i].reduce((n,run)=>n+measure(font(run),run.text),0);
    needed=Math.max(needed,Math.min(length,width*.6));
   }
   return needed-minimum;
  });
  const total=demands.reduce((n,w)=>n+w,0);
  const extra=width-(minimum+2*pad)*align.length;
  const widths=demands.map(demand=>minimum+2*pad+(
   total>extra?extra*demand/total:demand+(extra-total)/align.length
  ));
  let repeat:Row|undefined;
  cells.forEach((row,index)=>{
   const columns=row.map((cell,i)=>wrap(cell,widths[i]-2*pad,measure,font));
   const count=Math.max(1,...columns.map(lines=>lines.length));
   const limit=Math.max(1,Math.floor((space-(repeat?.height??0)-2*pad)/lineHeight));
   for(let from=0;from<count;from+=limit){
    const height=Math.min(limit,count-from)*lineHeight+2*pad;
    const lines:Row[]=[];
    const common={kind:'table' as const,size,indent:0,inset:0,first:true,last:true,gap:0};
    let x=0;
    columns.forEach((column,i)=>{
     const part=column.slice(from,from+limit);
     const top=(height-part.length*lineHeight)/2;
     part.forEach((runs,j)=>{
      const length=runs.reduce((n,g)=>n+g.width,0);
      const free=widths[i]-2*pad-length;
      const offset=align[i]==='right'?free:align[i]==='center'?free/2:0;
      lines.push({...common,runs,x:x+pad+offset,y:top+j*lineHeight,width:length,height:lineHeight});
     });
     x+=widths[i];
    });
    const header=index===0;
    const entry:Row={...common,x:0,y:0,width,height,runs:[],gap:header&&!from?size:0,
     table:{header,widths,lines,repeat}};
    if(header&&!from&&height<=space/2)repeat=entry;
    result.push(entry);
   }
  });
 }
 return result;
}

function fitDiagrams(rows:Row[],space:number,titleSpace:number){
 let room=space-titleSpace;
 for(let i=0;i<rows.length;i++){
  const row=rows[i],next=rows[i+1];
  if(i&&room<space)room-=row.gap;
  if(row.kind==='mermaid'){
   const minimum=row.height*.7;
   if(room<minimum)room=space;
   const caption=next?.kind==='text'&&next.first&&next.last?next.gap+next.height:0;
   row.height=Math.min(row.height,room-caption>=minimum?room-caption:room);
  }
  if(room<row.height)room=space;
  room-=row.height;
 }
}

function columnEnd(rows:Row[],start:number,limit:number){
 let used=rows[start]?.table?.repeat?.height??0,i=start;
 while(i<rows.length){
  const row=rows[i],next=rows[i+1];
  const step=(i===start?0:row.gap)+row.height;
  let reserve=0;
  if(next&&(row.kind==='heading'||next.table?.repeat===row||(!row.last&&(row.first||next.last))))reserve=next.gap+next.height;
  if(row.kind==='heading'&&next?.drop)reserve+=next.height;
  if(row.drop)reserve=row.height;
  if(used+step+(row.drop||next?.table?.repeat===row||step+reserve<=limit?reserve:0)>limit)break;
  used+=step;i++;
 }
 return {end:i,used};
}

type LayoutOptions={typeScale?:number;diagrams?:ReadonlyMap<string,HTMLCanvasElement>;annotation?:boolean;headerLabel?:string};

export function paginate(title:string,blocks:Block[],theme:Theme,height:number,measure:Measure,images:Map<string,HTMLCanvasElement>,{typeScale=1,diagrams=new Map<string,HTMLCanvasElement>(),annotation=false,headerLabel}:LayoutOptions={}){
 const widths=new Map<string,number>();
 const cached:Measure=(font,text)=>{
  const key=font+'|'+text;
  if(!widths.has(key))widths.set(key,measure(font,text));
  return widths.get(key)!;
 };
 const visible=blocks.filter(b=>b.kind!=='image'||images.has(b.image!)).map((block):Block=>
  block.kind==='mermaid'&&!diagrams.has(block.source)
   ?{kind:'code',runs:[{text:block.source.replace(/\t/g,'  ')||'mermaid',mono:true}]}:block);
 const length=visible.reduce((sum,b)=>sum+b.runs.reduce((n,r)=>n+Array.from(r.text).length,0),0);
 const hasTable=visible.some(b=>b.kind==='table');
 const hasDiagram=visible.some(b=>b.kind==='mermaid');
 const hasStructured=visible.some(b=>b.kind==='metrics'||b.kind==='visual');
 const fullWidth=hasTable||hasDiagram||hasStructured;
 const short=!fullWidth&&length<=115&&visible.length<=5&&!visible.some(b=>b.kind==='image'||b.kind==='code');
 const aphorism=!annotation&&short&&!title.trim()&&visible.length===1&&!visible[0].bullet&&
  (visible[0].kind==='text'||visible[0].kind==='quote');
 const two=!fullWidth&&theme.columns===2&&!short&&length+visible.length*12>=270;
 const vertical=aphorism&&theme.verticalAphorism&&!visible[0].runs.some(r=>r.text.includes('\n'));
 const margin=theme.margin;
 const full=WIDTH-margin-theme.right;
 const gutter=76;
 const column=two?(full-gutter)/2:full;
 const displaySize=length<=5?214:length<=10?Math.min(192,Math.floor(full/length)):length<=16?139:length<=24?105:length<=36?85:length<=60?74:64;
 const body=aphorism?displaySize:two?(length<360?45:40):short?(length<=32?68:length<=82?56:52):hasTable?42:length<240?48:45;
 const top=theme.top,bottom=height-theme.bottomPad;
 const measureRows=(scale:number)=>{
  const headings:Row[]=[],rows:Row[]=[];
  let section=0,prose=false;
  let prevKind:Block['kind']|undefined;
  const base=Math.round(body*scale*typeScale);
  const titleSize=Math.round((two?98:short?Math.max(theme.baseTitleSize,Math.round(body*1.56)):theme.baseTitleSize)*scale);
  const parts=headline(title);
  const titleFont=(span:Span)=>(span.mark&&theme.titleMarkLight?'400 ':theme.titleWeight+' ')+titleSize+'px '+(span.mark?theme.emphasis:theme.display);
  let titleLines=wrap(parts,full,cached,titleFont);
  if(!title.includes('\n')){
   const accented=parts.length===3&&parts[1].mark&&parts.every(p=>!closing.test(p.text)&&p.text.trim().length>=2)&&(titleLines.length>1||title.length>=12);
   if(accented)titleLines=parts.flatMap(part=>wrap([part],full,cached,titleFont));
   else if(titleLines.length>1&&title.length<100)titleLines=balancePhrase(titleLines,full);
  }
  titleLines.forEach((runs,index)=>headings.push({
   kind:'title',height:Math.round(titleSize*1.28),runs,gap:0,indent:0,x:margin,y:0,width:full,size:titleSize,
   inset:0,first:index===0,last:index===titleLines.length-1
  }));
  for(const block of visible){
   const {bullet}=block;
   const kind=aphorism?'text':block.kind;
   const image=block.kind==='mermaid'?diagrams.get(block.source):block.image?images.get(block.image):undefined;
   const heading=kind==='heading',quote=kind==='quote',code=kind==='code';
   const size=heading?Math.round(base*1.24):code||kind==='table'?Math.round(base*.84):base;
   const inset=quote?Math.round(base*theme.quoteInsetScale):code?Math.round(base*.64):0;
   const indent=bullet?(bullet==='☐'||bullet==='☑'?Math.round(size*1.35):bullet==='•'?Math.round(size*.82):Math.ceil(cached('600 '+size+'px '+theme.face,bullet)+size*.38)):0;
   const common={kind,indent,x:margin,y:0,width:column,size,inset};
   if(block.kind==='metrics'){
    const metrics=block.metrics.slice(0,8);
    if(metrics.length){
     const rowCount=metrics.length>4?2:1;
     const h=Math.min(bottom-top,Math.round(base*(rowCount>1?5.8:3.1)));
     rows.push({...common,metrics,gap:Math.round(base*.75),runs:[],height:h,first:true,last:true});
    }
    prevKind=kind;
    continue;
   }
   if(block.kind==='visual'){
    const vis=block.visual;
    let h:number;
    if(vis.kind==='bars'){
     h=Math.min(bottom-top,Math.round(base*5.6));
    }else{
     const cols=Math.max(1,vis.columns);
     const rowCount=Math.max(1,Math.ceil(vis.cells.length/cols));
     const cellGap=6;
     const cellSize=Math.max(10,Math.min(34,Math.floor((column-(cols-1)*cellGap)/cols)));
     h=Math.min(bottom-top,Math.max(150,rowCount*(cellSize+cellGap)+(vis.caption?64:26)));
    }
    rows.push({...common,visual:vis,gap:Math.round(base*.75),runs:[],height:h,first:true,last:true});
    prevKind=kind;
    continue;
   }
   if(kind==='rule'||image){
    const maxHeight=kind==='mermaid'&&image?Math.min(image.height,bottom-top):height*.44;
    const imageHeight=image?Math.max(1,Math.min(maxHeight,Math.round(column*image.height/image.width))):28;
    rows.push({...common,image,gap:Math.round(base*.85),runs:[],height:imageHeight,first:true,last:true});
    prevKind=kind;
    continue;
   }
   const quoteLead=quote?Math.round(base*theme.quoteLeadScale):0;
   const numbered=heading&&!short&&theme.numberedHeadings;
   const numberSpace=numbered?Math.round(base*1.95):0;
   const room=column-indent-2*inset-quoteLead-numberSpace;
   const font=(span:Span)=>{
    const weight=heading?'700':span.bold?'700':span.mark&&theme.boldMark?'700':aphorism?theme.aphorismWeight:'400';
    const sz=span.mono?Math.round(size*.88):size;
    const aphorismFamily=theme.aphorismFont==='emphasis'?theme.emphasis:theme.aphorismFont==='mark-emphasis'?(span.mark?theme.emphasis:theme.display):theme.display;
    const family=span.mono?mono:aphorism?aphorismFamily:(quote||span.italic)?theme.emphasis:theme.face;
    return weight+' '+sz+'px '+family;
   };
   if(block.kind==='table'){
    rows.push(...tableRows(block.table,column,size,bottom-top,cached,font));
    prevKind=kind;
    continue;
   }
   const opening=kind==='text'&&!bullet;
   const lead=opening&&!annotation&&theme.dropCap&&!short&&!prose&&/^[\u3400-\u9fff]/.test(block.runs[0]?.text)&&
    !block.runs[0].mono&&!block.runs[0].strike;
   if(opening)prose=true;
   const dropSize=lead?Math.round(base*(two?2.4:2.12)):0;
   const drop=lead?Math.round(dropSize+base*(two?.42:.78)):0;
   const runs=lead?[{...block.runs[0],text:block.runs[0].text.slice(1)},...block.runs.slice(1)]:block.runs;
   let lines=wrap(runs,room,cached,font,drop);
   const dropped=lead&&lines.length>=2;
   if(lead&&!dropped)lines=wrap(block.runs,room,cached,font);
   if(lines.length>1&&!runs.some(r=>r.text.includes('\n'))){
    if(short||!dropped&&(heading||bullet||quote)&&lines.length<=4)lines=balancePhrase(lines,room);
   }
   if(dropped)lines[0].unshift({text:block.runs[0].text[0],font:font({text:''}),width:0});
   if(heading)section++;
   const blockGap=heading?Math.round(base*.86):
    prevKind==='heading'?Math.round(base*.42):
    quote||prevKind==='quote'?Math.round(base*.88):
    bullet?Math.round(base*(annotation?.55:.34)):Math.round(base*.74);
   lines.forEach((runs,i)=>{
    const first=i===0,last=i===lines.length-1;
    const tag=first&&heading&&!short?section:undefined;
    const pad=(first?inset:0)+(last?inset:0);
    const lineHeight=Math.round(size*(heading?1.34:code?1.48:short?1.60:two?1.56:1.64));
    rows.push({...common,first,last,runs,section:tag,bullet:first?bullet:undefined,
     gap:!first?0:blockGap,
     height:lineHeight+pad,
     indent:indent+quoteLead+numberSpace+(dropped&&i<2?drop:0),drop:first&&dropped?drop:0,dropSize});
   });
   prevKind=kind;
  }
  return {headings,rows};
 };
 let {headings,rows}=measureRows(1);
 const space=bottom-top;
 const sum=(lines:Row[])=>lines.reduce((n,r,i)=>n+r.height+(i?r.gap:0),0);
 if(annotation&&!short&&!two&&!fullWidth&&length<=240&&typeScale===1&&sum(headings)+sum(rows)<=space){
  for(const scale of [1.12,1.06]){
   const larger=measureRows(scale);
   if(sum(larger.headings)+sum(larger.rows)+(larger.headings.length?84:0)<=space){
    ({headings,rows}=larger);
    break;
   }
  }
 }else if(short){
  for(const scale of [.88,.76,.65,.54,.43]){
   if(sum(headings)+sum(rows)+84<=space)break;
   ({headings,rows}=measureRows(scale));
  }
 }else if(!hasDiagram&&!two&&length<=240){
  const need=sum(headings)+sum(rows)+78;
  if(typeScale===1&&need>space&&need<=space*1.28){
   for(const scale of [.92,.86,.80]){
    ({headings,rows}=measureRows(scale));
    if(sum(headings)+sum(rows)+78<=space)break;
   }
  }
 }
 if(!rows.length&&!headings.length)return [];
 if(hasDiagram)fitDiagrams(rows,space,headings.length?sum(headings)+84:0);
 if(sum(headings)+(rows[0]?.drop?rows[0].height*2:rows[0]?.height??0)+84>space){
  rows=[...headings,...rows];headings=[];
 }
 const pages:Page[]=[];
 const capacity=two?2:1;
 function fit(start:number,available:number){
  for(let c=0;c<capacity&&start<rows.length;c++)start=columnEnd(rows,start,available).end;
  return start;
 }
 let cursor=0;
 do{
  const page:Page={rows:[],annotation,...(headerLabel?{headerLabel}:{}),short,aphorism,vertical};
  const first=!pages.length;
  const titles=first?headings:[];
  const gap=titles.length&&rows.length?(short?78:84):0;
  let y=top;
  if(short&&first){
   const totalHeight=sum(titles)+sum(rows)+gap;
   y+=Math.max(0,space-totalHeight)*(aphorism?.48:.46);
  }
  for(const row of titles){row.y=y;page.rows.push(row);y+=row.height;}
  if(gap){page.divider=y+Math.round(gap*.44);y+=gap;}
  const split=two&&rows[cursor]?.kind!=='title'&&rows.length>cursor;
  let limit=bottom-y;
  const available=limit;
  const nextPage=fit(cursor,limit);
  if(nextPage>cursor&&nextPage<rows.length&&fit(nextPage,space*.65)===rows.length&&rows[cursor]?.kind!=='title'){
   let lo=0,hi=Math.floor(limit*.28);
   while(lo<hi){
    const cut=Math.ceil((lo+hi)/2);
    const start=fit(cursor,limit-cut);
    if(start>cursor&&fit(start,space-cut)===rows.length)lo=cut;
    else hi=cut-1;
   }
   limit-=lo;
  }
  if(split){
   const left=columnEnd(rows,cursor,limit);
   if(left.end===rows.length||columnEnd(rows,left.end,limit).end===rows.length){
    let lo=rows[cursor].drop?rows[cursor].height*2:0,hi=limit;
    for(let i=cursor;i<rows.length;i++)lo=Math.max(lo,rows[i].height);
    while(lo<hi){
     const mid=Math.floor((lo+hi)/2);
     const cut=columnEnd(rows,cursor,mid).end;
     if(columnEnd(rows,cut,mid).end===rows.length)hi=mid;
     else lo=mid+1;
    }
    limit=hi;
   }
  }
  let deepest=y;
  for(let col=0;col<(split?2:1)&&cursor<rows.length;col++){
   const start=cursor;
   const end=columnEnd(rows,start,limit).end;
   if(end===start&&page.rows.length)break;
   const selected=rows.slice(start,Math.max(end,start+1));
   const repeat=rows[start].table?.repeat;
   if(repeat)selected.unshift({...repeat,gap:0});
   const spare=available-sum(selected);
   const gaps=selected.slice(1).reduce((n,r)=>n+r.gap,0);
   const stretch=short||!gaps?1:Math.min(1.27,1+Math.max(0,spare-36)/gaps);
   let pos=y;
   if(col)page.columns={top:y,bottom:deepest};
   for(const row of selected){
    if(row!==selected[0])pos+=row.gap*stretch;
    row.x=margin+col*(column+gutter);row.y=pos;
    page.rows.push(row);pos+=row.height;
   }
   cursor=Math.max(end,start+1);
   deepest=Math.max(deepest,pos);
  }
  if(page.columns)page.columns.bottom=deepest;
  if(!short&&!titles.length&&deepest<bottom-120){
   const shift=Math.floor((bottom-deepest)*(annotation?.46:.36));
   for(const row of page.rows)row.y+=shift;
   if(page.columns){page.columns.top+=shift;page.columns.bottom+=shift;}
  }
  pages.push(page);
 }while(cursor<rows.length);
 return pages;
}

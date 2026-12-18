import { serif, type Theme } from './art';
import { WIDTH, type Page } from './layout';

export function drawPage(canvas:HTMLCanvasElement,theme:Theme,height:number,pages:Page[],index:number,author:string){
 canvas.width=WIDTH;canvas.height=height;
 const c=canvas.getContext('2d')!;
 const page=pages[index],first=page.rows[0];
 const margin=first.x,full=WIDTH-margin*2;
 const {paper,ink,accent,id}=theme;
 const line=(x:number,y:number,w:number,h:number,color:string)=>{
  c.fillStyle=color;c.fillRect(x,y,w,h);
 };
 line(0,0,WIDTH,height,paper);
 c.textBaseline='middle';
 const signature=author.trim();
 const number=pages.length>1?[index+1,pages.length].map(n=>String(n).padStart(2,'0')).join('   /   '):'';
 const text=(value:string,x:number,y:number,font:string,color:string,align:CanvasTextAlign='left',max=full)=>{
  c.fillStyle=color;c.font=font;c.textAlign=align;c.fillText(value,x,y,max);
 };
 const meta=(page.short?'42px ':'32px ')+serif;
 if(id==='journal')line(margin,86,full,10,ink);
 if(id==='book'){
  line(margin,90,full,2,ink);line(margin,99,full,1,ink);
  line(margin,height-101,full,1,ink);line(margin,height-94,full,2,ink);
 }
 if(id==='type')line(margin,78,page.aphorism?full:154,22,accent);
 if(id==='noir')line(margin,88,full,2,accent);
 if(id==='letter')line(82,98,2,height-196,accent+'80');
 if(page.divider){
  const narrow=theme.center||id==='letter';
  line(theme.center?720:margin,page.divider,narrow?160:full,id==='type'?6:2,narrow?accent:ink+'55');
 }
 if(page.columns)line(799,page.columns.top,2,page.columns.bottom-page.columns.top,ink+'32');
 if(page.aphorism&&id==='book'&&pages.length===1){
  const glyphs=page.rows.flatMap(row=>row.runs);
  if(glyphs.length>0&&glyphs.length<=18&&glyphs.every(g=>/^[\u3400-\u9fff，。！？、；：]$/.test(g.text))){
   const columns=glyphs.length<=9?1:2;
   let cut=Math.ceil(glyphs.length/columns);
   if(columns===2&&/^[，。！？、；：]$/.test(glyphs[cut].text))cut++;
   const step=Math.min(216,Math.floor((height-510)/cut));
   const size=Math.floor(step*.86);
   glyphs.forEach((glyph,i)=>{
    const x=800+((columns-1)/2-Math.floor(i/cut))*step*1.55;
    const y=(height-(cut-1)*step)/2+(i%cut)*step;
    const punct=/^[，。！？、；：]$/.test(glyph.text);
    text(glyph.text,x+(punct?size*.21:0),y-(punct?size*.27:0),size+'px '+theme.face,punct||glyph.mark?accent:ink,'center');
   });
   if(signature)text(signature,800,height-185,meta,accent,'center',820);
   return;
  }
 }
 if(page.aphorism&&first.y>340&&id!=='type'){
  const x=theme.center||id==='noir'?800:margin;
  text('“',x,first.y-56,'286px Georgia,serif',accent,x===800?'center':'left');
 }
 const bylineAbove=signature&&first.kind==='title'&&!theme.center&&first.first&&
  first.runs.reduce((n,g)=>n+g.width,0)<full-410;
 if(bylineAbove)text(signature,WIDTH-margin,first.y+46,meta,accent,'right',370);
 for(const row of page.rows){
  const {kind,x,y,size,width,inset,indent,height:h,runs}=row;
  const middle=y+h/2;
  if(row.image){
   const w=Math.min(width,h*row.image.width/row.image.height);
   c.drawImage(row.image,x+(width-w)/2,y,w,h);continue;
  }
  if(kind==='rule'){line(x,middle,width,2,ink+'55');continue;}
  const heading=kind==='heading',title=kind==='title',quote=kind==='quote';
  const tag=row.section;
  if(tag)text('第  '+String(tag).padStart(2,'0')+'  节',x,y+13,'22px '+serif,accent);
  if(inset)line(x,y,width,h,kind==='code'?ink+'0b':theme.wash);
  if(quote&&id==='type')line(x,y,7,h,accent);
  const center=middle+((row.first?inset:0)-(row.last?inset:0)+(tag?34:0))/2;
  if(row.bullet)text(row.bullet,x+inset,center,'bold '+size+'px '+theme.face,accent);
  const capacity=width-indent-2*inset;
  const length=runs.reduce((n,g)=>n+g.width,0);
  const centered=(theme.center&&(title||heading||page.short)||page.aphorism&&id==='noir')&&!row.bullet&&!indent;
  let left=x+indent+inset+(centered?(capacity-length)/2:0);
  const spread=!row.last&&!title&&!heading&&!page.short&&kind!=='code'&&length>capacity*.88;
  const spaces=spread?runs.filter(g=>/^[\u3000-\u9fff，。！？；：、]/.test(g.text)).length:0;
  const track=spaces>2?Math.max(0,capacity-length)/(spaces-1):0;
  let distributed=0;
  for(const glyph of runs){
   if(row.drop&&glyph===runs[0]){
    text(glyph.text,x,center+h,'400 '+Math.round(size*3.48)+'px '+theme.display,ink);
    continue;
   }
   const endMark=page.aphorism&&/^[，。！？；：]$/.test(glyph.text);
   const color=glyph.mark||quote||heading&&id==='type'||endMark?accent:ink;
   if(glyph.mark&&!title&&id==='type')line(left,center+size*.6,glyph.width,4,accent);
   text(glyph.text,left,center,glyph.font,color);
   if(glyph.strike)line(left,center,glyph.width,Math.max(2,size*.05),color);
   left+=glyph.width;
   if(track&&distributed<spaces-1&&/^[\u3000-\u9fff，。！？；：、]/.test(glyph.text)){left+=track;distributed++;}
  }
 }
 if(page.aphorism&&id==='journal'){
  const end=page.rows.at(-1)!;
  line(margin,Math.min(height-135,end.y+end.height+38),full,2,ink+'55');
 }
 if(signature&&!bylineAbove){
  const bottom=page.rows.at(-1)!;
  const y=page.short?Math.min(height-155,bottom.y+bottom.height+110):height-59;
  if(theme.center)text(signature,800,y,meta,accent,'center',820);
  else{
   line(margin,y,64,2,accent);
   text(signature,margin+90,y,meta,accent,'left',full-370);
  }
 }
 if(number)text(number,WIDTH-margin,height-59,meta,accent,'right');
}

export function png(canvas:HTMLCanvasElement):Blob{
 const encoded=canvas.toDataURL('image/png');
 if(!encoded.startsWith('data:image/png;base64,'))throw Error('无法编码图片');
 const binary=atob(encoded.slice(encoded.indexOf(',')+1));
 const bytes=new Uint8Array(binary.length);
 for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
 return new Blob([bytes],{type:'image/png'});
}

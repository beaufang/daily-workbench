import { sans, serif, type Theme } from './art';
import { WIDTH, type Page, type Row } from './layout';

function rounded(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number){
 c.beginPath();
 c.roundRect(x,y,w,h,r);
}

function drawBackdrop(c:CanvasRenderingContext2D,theme:Theme,height:number){
 const {id}=theme;
 if(id==='lumen'){
  const bg=c.createLinearGradient(0,0,WIDTH,height);
  bg.addColorStop(0,'#cfdcd0');
  bg.addColorStop(.50,'#e7e2d7');
  bg.addColorStop(1,'#d3c8b8');
  c.fillStyle=bg;c.fillRect(0,0,WIDTH,height);
  const bloom1=c.createRadialGradient(220,180,40,220,180,980);
  bloom1.addColorStop(0,'rgba(255,253,248,0.62)');
  bloom1.addColorStop(1,'rgba(255,253,248,0)');
  c.fillStyle=bloom1;c.fillRect(0,0,WIDTH,height);
  const bloom2=c.createRadialGradient(WIDTH-180,height-200,60,WIDTH-180,height-200,920);
  bloom2.addColorStop(0,'rgba(136,162,134,0.30)');
  bloom2.addColorStop(1,'rgba(136,162,134,0)');
  c.fillStyle=bloom2;c.fillRect(0,0,WIDTH,height);
  const x=84,y=84,w=WIDTH-168,h=height-168,r=44;
  c.save();
  c.shadowColor='rgba(26,35,28,0.11)';c.shadowBlur=76;c.shadowOffsetY=28;
  rounded(c,x,y,w,h,r);c.fillStyle='#fdfcfa';c.fill();
  c.restore();
  c.save();
  c.shadowColor='rgba(26,35,28,0.06)';c.shadowBlur=22;c.shadowOffsetY=8;
  const cardGrad=c.createLinearGradient(0,y,0,y+h);
  cardGrad.addColorStop(0,'#ffffff');cardGrad.addColorStop(1,'#fbfaf6');
  rounded(c,x,y,w,h,r);c.fillStyle=cardGrad;c.fill();
  c.restore();
  c.strokeStyle='rgba(34,44,36,0.07)';c.lineWidth=1.5;rounded(c,x,y,w,h,r);c.stroke();
  c.strokeStyle='rgba(255,255,255,0.92)';c.lineWidth=2;rounded(c,x+1.5,y+1.5,w-3,h-3,r-1.5);c.stroke();
  ['#48663b','#8da483','#cad5c5'].forEach((dot,i)=>{
   c.fillStyle=dot;c.beginPath();c.arc(176+i*28,144,6.5,0,Math.PI*2);c.fill();
  });
  c.fillStyle=theme.rule;c.fillRect(168,190,WIDTH-336,1.5);
  return;
 }
 if(id==='editorial'){
  const bg=c.createLinearGradient(0,0,0,height);
  bg.addColorStop(0,'#f9f6ee');bg.addColorStop(.5,'#f6f2e9');bg.addColorStop(1,'#f1ebde');
  c.fillStyle=bg;c.fillRect(0,0,WIDTH,height);
  c.fillStyle='rgba(120,104,84,0.018)';
  for(let y=12;y<height;y+=8)c.fillRect(0,y,WIDTH,1);
  const m=theme.margin,w=WIDTH-m*2;
  c.fillStyle='#1d1a17';c.fillRect(m,90,w,3.5);
  c.fillStyle='rgba(29,26,23,0.42)';c.fillRect(m,99,w,1);
  c.fillStyle='rgba(29,26,23,0.36)';c.fillRect(m,height-124,w,1);
  c.fillStyle='#1d1a17';c.fillRect(m,height-117,w,2.5);
  return;
 }
 if(id==='nocturne'){
  const bg=c.createLinearGradient(0,0,WIDTH,height);
  bg.addColorStop(0,'#090b10');bg.addColorStop(.5,'#111520');bg.addColorStop(1,'#090b10');
  c.fillStyle=bg;c.fillRect(0,0,WIDTH,height);
  const topGlow=c.createRadialGradient(WIDTH/2,120,20,WIDTH/2,160,960);
  topGlow.addColorStop(0,'rgba(226,184,125,0.14)');
  topGlow.addColorStop(.55,'rgba(226,184,125,0.04)');
  topGlow.addColorStop(1,'rgba(226,184,125,0)');
  c.fillStyle=topGlow;c.fillRect(0,0,WIDTH,height);
  const sideGlow=c.createRadialGradient(180,height-180,20,180,height-180,820);
  sideGlow.addColorStop(0,'rgba(88,112,172,0.10)');
  sideGlow.addColorStop(1,'rgba(88,112,172,0)');
  c.fillStyle=sideGlow;c.fillRect(0,0,WIDTH,height);
  const x=76,y=76,w=WIDTH-152,h=height-152,r=36;
  c.save();
  c.shadowColor='rgba(0,0,0,0.58)';c.shadowBlur=72;c.shadowOffsetY=26;
  rounded(c,x,y,w,h,r);c.fillStyle='#141822';c.fill();
  c.restore();
  const cardGrad=c.createLinearGradient(0,y,0,y+h);
  cardGrad.addColorStop(0,'#171c27');cardGrad.addColorStop(.45,'#141822');cardGrad.addColorStop(1,'#10131c');
  rounded(c,x,y,w,h,r);c.fillStyle=cardGrad;c.fill();
  const rim=c.createLinearGradient(0,y,0,y+h);
  rim.addColorStop(0,'rgba(232,196,144,0.34)');
  rim.addColorStop(.35,'rgba(255,255,255,0.09)');
  rim.addColorStop(1,'rgba(255,255,255,0.04)');
  c.strokeStyle=rim;c.lineWidth=1.8;rounded(c,x,y,w,h,r);c.stroke();
  const beam=c.createLinearGradient(320,y,WIDTH-320,y);
  beam.addColorStop(0,'rgba(234,200,148,0)');
  beam.addColorStop(.5,'rgba(234,200,148,0.68)');
  beam.addColorStop(1,'rgba(234,200,148,0)');
  c.fillStyle=beam;c.fillRect(320,y-.5,WIDTH-640,2.5);
  return;
 }
 if(id==='atelier'){
  c.fillStyle='#f1f0ea';c.fillRect(0,0,WIDTH,height);
  c.strokeStyle='#16181d';c.lineWidth=2.5;c.strokeRect(64,64,WIDTH-128,height-128);
  c.fillStyle='#16181d';
  c.fillRect(64,152,WIDTH-128,2);
  c.fillRect(64,height-146,WIDTH-128,2);
  c.fillStyle='#d94b26';c.beginPath();c.arc(118,108,15,0,Math.PI*2);c.fill();
  c.strokeStyle='#16181d';c.lineWidth=2.4;c.beginPath();c.arc(146,108,14,0,Math.PI*2);c.stroke();
  c.fillStyle='rgba(22,24,29,0.16)';c.fillRect(194,64,1.5,88);
  return;
 }
 const bg=c.createLinearGradient(0,0,WIDTH,height);
 bg.addColorStop(0,'#eee7da');bg.addColorStop(1,'#e4dac8');
 c.fillStyle=bg;c.fillRect(0,0,WIDTH,height);
 const x=72,y=72,w=WIDTH-144,h=height-144,r=22;
 c.save();
 c.shadowColor='rgba(66,50,32,0.11)';c.shadowBlur=44;c.shadowOffsetY=16;
 rounded(c,x,y,w,h,r);c.fillStyle='#fcf9f2';c.fill();
 c.restore();
 c.strokeStyle='rgba(128,108,82,0.16)';c.lineWidth=1.5;rounded(c,x,y,w,h,r);c.stroke();
 c.fillStyle='rgba(140,118,92,0.21)';
 for(let dy=150;dy<=height-196;dy+=44){
  for(let dx=144;dx<=WIDTH-144;dx+=44){
   c.beginPath();c.arc(dx,dy,2.3,0,Math.PI*2);c.fill();
  }
 }
 c.save();
 c.shadowColor='rgba(76,46,24,0.18)';c.shadowBlur=12;c.shadowOffsetY=4;
 const rib=c.createLinearGradient(0,y,0,y+74);
 rib.addColorStop(0,'#c6724c');rib.addColorStop(1,'#ae5937');
 c.fillStyle=rib;
 c.beginPath();
 c.moveTo(WIDTH-216,y);c.lineTo(WIDTH-160,y);c.lineTo(WIDTH-160,y+74);
 c.lineTo(WIDTH-188,y+56);c.lineTo(WIDTH-216,y+74);
 c.closePath();c.fill();
 c.restore();
}

function drawBullet(c:CanvasRenderingContext2D,bullet:string,x:number,y:number,size:number,theme:Theme){
 if(bullet==='☐'||bullet==='☑'){
  const box=Math.round(size*.76);
  const bx=x,by=y-box/2,r=Math.max(5,Math.round(box*.22));
  if(bullet==='☑'){
   rounded(c,bx,by,box,box,r);c.fillStyle=theme.accent;c.fill();
   c.strokeStyle=theme.dark?'#141822':'#ffffff';
   c.lineWidth=Math.max(2.6,size*.085);c.lineCap='round';c.lineJoin='round';
   c.beginPath();
   c.moveTo(bx+box*.24,by+box*.52);
   c.lineTo(bx+box*.44,by+box*.72);
   c.lineTo(bx+box*.78,by+box*.30);
   c.stroke();
  }else{
   rounded(c,bx,by,box,box,r);
   c.strokeStyle=theme.muted;c.lineWidth=Math.max(2.2,size*.07);c.stroke();
  }
  return;
 }
 if(bullet==='•'){
  c.fillStyle=theme.accent;
  c.beginPath();c.arc(x+size*.22,y,Math.max(4.5,size*.12),0,Math.PI*2);c.fill();
  return;
 }
 c.fillStyle=theme.accent;c.font='600 '+size+'px '+theme.face;c.textAlign='left';c.fillText(bullet,x,y);
}

function drawBlockContainers(c:CanvasRenderingContext2D,rows:Row[],theme:Theme){
 for(let i=0;i<rows.length;i++){
  const start=rows[i];
  if(start.kind!=='quote'&&start.kind!=='code')continue;
  let end=i;
  while(end+1<rows.length&&rows[end+1].kind===start.kind&&rows[end+1].x===start.x&&!rows[end+1].first)end++;
  const top=start.y;
  const bottom=rows[end].y+rows[end].height;
  const h=bottom-top;
  const {x,width}=start;
  if(start.kind==='code'){
   const r=theme.id==='atelier'?4:16;
   rounded(c,x,top,width,h,r);c.fillStyle=theme.codeBg;c.fill();
   c.strokeStyle=theme.dark?'rgba(255,255,255,0.08)':'rgba(30,35,32,0.08)';
   c.lineWidth=1.5;rounded(c,x,top,width,h,r);c.stroke();
  }else if(theme.id==='editorial'){
   c.fillStyle='rgba(156,53,37,0.042)';c.fillRect(x,top,width,h);
   c.fillStyle='rgba(156,53,37,0.34)';
   c.fillRect(x,top,width,1.5);
   c.fillRect(x,bottom-1.5,width,1.5);
   c.fillStyle='rgba(156,53,37,0.24)';
   c.font='400 '+Math.round(start.size*2.3)+'px Georgia,serif';
   c.textAlign='left';c.fillText('“',x+14,top+start.size*.95);
  }else if(theme.id==='atelier'){
   c.fillStyle=theme.wash;c.fillRect(x,top,width,h);
   c.fillStyle=theme.accent;c.fillRect(x,top,8,h);
  }else if(theme.id==='nocturne'){
   rounded(c,x,top,width,h,18);c.fillStyle='rgba(255,255,255,0.035)';c.fill();
   c.strokeStyle='rgba(226,184,125,0.18)';c.lineWidth=1.4;rounded(c,x,top,width,h,18);c.stroke();
   rounded(c,x+18,top+18,5,Math.max(12,h-36),2.5);c.fillStyle=theme.accent;c.fill();
  }else{
   const r=theme.id==='lumen'?20:16;
   rounded(c,x,top,width,h,r);c.fillStyle=theme.wash;c.fill();
   rounded(c,x+20,top+18,5.5,Math.max(12,h-36),3);c.fillStyle=theme.accent;c.fill();
  }
  i=end;
 }
}

export const WATERMARK_TEXT='Obsidian Daily Workbench';
export type DrawOptions={watermark?:boolean};

function drawWatermark(c:CanvasRenderingContext2D,theme:Theme,height:number){
 const {id}=theme;
 const y=id==='lumen'?height-42:id==='nocturne'?height-38:id==='stationery'?height-36:height-32;
 const color=id==='nocturne'?'rgba(234,237,242,0.22)':
  id==='editorial'?'rgba(29,26,23,0.25)':
  id==='atelier'?'rgba(22,24,29,0.27)':
  id==='stationery'?'rgba(46,37,30,0.27)':'rgba(30,37,32,0.28)';
 const font=(id==='atelier'?'500 20px ':'400 21px ')+(id==='editorial'||id==='stationery'?serif:sans);
 c.save();
 c.fillStyle=color;
 c.font=font;
 c.textAlign='center';
 c.textBaseline='middle';
 c.fillText(WATERMARK_TEXT,WIDTH/2,y,WIDTH-200);
 c.restore();
}

export function drawPage(canvas:HTMLCanvasElement,theme:Theme,height:number,pages:Page[],index:number,author:string,options:DrawOptions={}){
 canvas.width=WIDTH;canvas.height=height;
 const c=canvas.getContext('2d')!;
 const page=pages[index],first=page.rows[0];
 const margin=theme.margin,full=WIDTH-margin*2;
 const {ink,muted,accent,id}=theme;
 const text=(value:string,x:number,y:number,font:string,color:string,align:CanvasTextAlign='left',max=full)=>{
  c.fillStyle=color;c.font=font;c.textAlign=align;c.fillText(value,x,y,max);
 };
 drawBackdrop(c,theme,height);
 if(options.watermark!==false)drawWatermark(c,theme,height);
 c.textBaseline='middle';
 const signature=author.trim();
 const number=pages.length>1?[index+1,pages.length].map(n=>String(n).padStart(2,'0')).join(' / '):'';
 const metaFont='500 28px '+(id==='editorial'||id==='stationery'?serif:sans);
 if(id==='nocturne'){
  if(page.aphorism){
   c.fillStyle=accent;c.font='400 28px Georgia,serif';c.textAlign='center';c.fillText('✦',WIDTH/2,144);
  }else{
   rounded(c,margin,144,54,5,2.5);c.fillStyle=accent;c.fill();
  }
 }
 if(page.aphorism&&id==='editorial'&&pages.length===1){
  const glyphs=page.rows.flatMap(row=>row.runs);
  if(glyphs.length>0&&glyphs.length<=18&&glyphs.every(g=>/^[\u3400-\u9fff，。！？、；：]$/.test(g.text))){
   const columns=glyphs.length<=9?1:2;
   let cut=Math.ceil(glyphs.length/columns);
   if(columns===2&&/^[，。！？、；：]$/.test(glyphs[cut].text))cut++;
   const step=Math.min(184,Math.floor((height-560)/cut));
   const size=Math.floor(step*.84);
   glyphs.forEach((glyph,i)=>{
    const x=WIDTH/2+((columns-1)/2-Math.floor(i/cut))*step*1.6;
    const y=(height-(cut-1)*step)/2+(i%cut)*step;
    const punct=/^[，。！？、；：]$/.test(glyph.text);
    text(glyph.text,x+(punct?size*.22:0),y-(punct?size*.26:0),size+'px '+theme.face,punct||glyph.mark?accent:ink,'center');
   });
   const sealX=WIDTH/2-((columns-1)/2)*step*1.6;
   const sealY=(height+(cut-1)*step)/2+step*.9;
   if(sealY<height-170){
    c.strokeStyle=accent;c.lineWidth=2.5;c.strokeRect(sealX-13,sealY-13,26,26);
    c.fillStyle=accent;c.fillRect(sealX-5,sealY-5,10,10);
   }
   if(signature)text(signature,WIDTH/2,height-80,metaFont,muted,'center',820);
   return;
  }
 }
 if(page.divider){
  if(id==='atelier'){
   c.fillStyle=accent;c.fillRect(margin,page.divider-2,136,5);
   c.fillStyle=ink;c.fillRect(margin+136,page.divider,full-136,2);
  }else if(id==='editorial'){
   c.fillStyle='rgba(29,26,23,0.22)';c.fillRect(margin,page.divider,full,1.5);
   c.save();c.translate(WIDTH/2,page.divider+.75);c.rotate(Math.PI/4);
   c.fillStyle=accent;c.fillRect(-6,-6,12,12);c.restore();
  }else if(id==='nocturne'){
   const divGrad=c.createLinearGradient(margin,0,WIDTH-margin,0);
   divGrad.addColorStop(0,'rgba(226,184,125,0.55)');
   divGrad.addColorStop(.35,'rgba(255,255,255,0.12)');
   divGrad.addColorStop(1,'rgba(255,255,255,0)');
   c.fillStyle=divGrad;c.fillRect(margin,page.divider,full,1.5);
  }else{
   c.fillStyle=theme.rule;c.fillRect(margin,page.divider,full,1.5);
   rounded(c,margin,page.divider-1,72,3.5,2);c.fillStyle=accent;c.fill();
  }
 }
 if(page.columns){
  c.fillStyle='rgba(29,26,23,0.14)';
  c.fillRect(WIDTH/2-.75,page.columns.top,1.5,page.columns.bottom-page.columns.top);
 }
 if(page.aphorism&&first.y>310&&id!=='atelier'){
  const gx=id==='nocturne'?WIDTH/2:margin;
  const gy=first.y-12;
  c.fillStyle=id==='nocturne'?'rgba(226,184,125,0.36)':id==='editorial'?'rgba(156,53,37,0.30)':id==='stationery'?'rgba(181,93,59,0.28)':'rgba(72,102,59,0.26)';
  c.font='400 184px Georgia,serif';c.textAlign=gx===WIDTH/2?'center':'left';
  c.fillText('“',gx,gy);
 }
 drawBlockContainers(c,page.rows,theme);
 const lines=page.rows.flatMap(row=>{
  if(!row.table)return [row];
  const {x,y,width,height,table}=row;
  if(table.header){
   c.fillStyle=theme.wash;c.fillRect(x,y,width,height);
   c.fillStyle=accent;c.fillRect(x,y,width,3);
  }
  c.strokeStyle=theme.rule;c.lineWidth=2;
  let left=x;
  for(const w of table.widths){
   c.strokeRect(left,y,w,height);
   left+=w;
  }
  return table.lines.map(line=>({...line,x:x+line.x,y:y+line.y}));
 });
 for(const row of lines){
  const {kind,x,y,size,width,inset,indent,height:h,runs}=row;
  const middle=y+h/2;
  if(row.image){
   const w=Math.min(width,h*row.image.width/row.image.height);
   const ix=x+(width-w)/2;
   const rad=id==='atelier'||id==='editorial'?4:16;
   c.save();rounded(c,ix,y,w,h,rad);c.clip();
   c.drawImage(row.image,ix,y,w,h);
   c.restore();
   c.strokeStyle=theme.dark?'rgba(255,255,255,0.12)':'rgba(26,30,28,0.10)';
   c.lineWidth=1.5;rounded(c,ix,y,w,h,rad);c.stroke();
   continue;
  }
  if(kind==='rule'){
   c.fillStyle=theme.rule;c.fillRect(x,middle,width,1.5);
   continue;
  }
  const heading=kind==='heading',title=kind==='title',quote=kind==='quote';
  const tag=row.section;
  if(tag){
   const num=String(tag).padStart(2,'0');
   if(id==='atelier'){
    c.fillStyle=ink;c.fillRect(x,y+2,44,24);
    text(num,x+22,y+14,'700 18px '+sans,'#f1f0ea','center',44);
    c.fillStyle=accent;c.fillRect(x+44,y+2,6,24);
   }else{
    c.fillStyle=accent;c.fillRect(x,y+14,22,2.5);
    text(num,x+32,y+14,'600 21px '+(id==='editorial'?serif:sans),accent);
   }
  }
  const center=middle+((row.first?inset:0)-(row.last?inset:0)+(tag?34:0))/2;
  if(row.bullet)drawBullet(c,row.bullet,x+inset,center,size,theme);
  const capacity=width-indent-2*inset;
  const length=runs.reduce((n,g)=>n+g.width,0);
  const centered=page.aphorism&&id==='nocturne'&&!row.bullet&&!indent;
  let left=x+indent+inset+(centered?(capacity-length)/2:0);
  const spread=!row.last&&!title&&!heading&&!page.short&&kind!=='code'&&length>capacity*.88;
  const spaces=spread?runs.filter(g=>/^[\u3000-\u9fff，。！？；：、]/.test(g.text)).length:0;
  const track=spaces>2?Math.max(0,capacity-length)/(spaces-1):0;
  let distributed=0;
  let spanStart=left;
  let markStart:number|null=null;
  let monoStart:number|null=null;
  const flushMark=(endX:number)=>{
   if(markStart===null)return;
   const mw=endX-markStart;
   if(mw>1){
    if(id==='lumen'||id==='stationery'||id==='nocturne'||id==='atelier'){
     const mh=id==='nocturne'?size*1.12:size*.44;
     const my=id==='nocturne'?center-mh/2:center+size*.10;
     rounded(c,markStart-3,my,mw+6,mh,id==='atelier'?2:7);
     c.fillStyle=theme.markBg;c.fill();
    }else if(id==='editorial'){
     c.fillStyle='rgba(156,53,37,0.22)';c.fillRect(markStart,center+size*.50,mw,3);
    }
   }
   markStart=null;
  };
  const flushMono=(endX:number)=>{
   if(monoStart===null)return;
   const mw=endX-monoStart;
   if(mw>1){
    rounded(c,monoStart-4,center-size*.52,mw+8,size*1.04,6);
    c.fillStyle=theme.codeBg;c.fill();
   }
   monoStart=null;
  };
  if(!title){
   let scanX=left,dist=0;
   for(const glyph of runs){
    if(row.drop&&glyph===runs[0])continue;
    if(glyph.mark&&markStart===null)markStart=scanX;
    if(!glyph.mark)flushMark(scanX);
    if(glyph.mono&&kind!=='code'&&monoStart===null)monoStart=scanX;
    if(!glyph.mono||kind==='code')flushMono(scanX);
    scanX+=glyph.width;
    if(track&&dist<spaces-1&&/^[\u3000-\u9fff，。！？；：、]/.test(glyph.text)){scanX+=track;dist++;}
   }
   flushMark(scanX);flushMono(scanX);
  }
  spanStart=left;
  for(const glyph of runs){
   if(row.drop&&glyph===runs[0]){
    const ds=row.dropSize||Math.round(size*3.15);
    text(glyph.text,x,y+h*1.32,'600 '+ds+'px '+theme.display,accent);
    continue;
   }
   const endMark=page.aphorism&&/^[，。！？；：]$/.test(glyph.text);
   const color=title?(glyph.mark?accent:ink):
    endMark?accent:
    glyph.mark?(id==='editorial'||id==='nocturne'?accent:ink):
    quote?(id==='nocturne'?'#ebd6b7':id==='stationery'?'#5c4332':id==='editorial'?'#6e2c21':id==='lumen'?'#344237':ink):
    kind==='code'?(theme.dark?'#c6d4ea':'#323c36'):ink;
   text(glyph.text,spanStart,center,glyph.font,color);
   if(glyph.strike){c.fillStyle=color;c.fillRect(spanStart,center,glyph.width,Math.max(2,size*.05));}
   spanStart+=glyph.width;
   if(track&&distributed<spaces-1&&/^[\u3000-\u9fff，。！？；：、]/.test(glyph.text)){spanStart+=track;distributed++;}
  }
 }
 if(id==='atelier'){
  if(number)text(number,WIDTH-104,108,'700 26px '+sans,ink,'right',260);
  else{
   c.fillStyle=ink;c.fillRect(WIDTH-144,103,40,10);
   c.fillStyle=accent;c.fillRect(WIDTH-164,103,14,10);
  }
  if(signature){
   c.fillStyle=accent;c.fillRect(104,height-112,14,14);
   text(signature,134,height-105,'500 28px '+sans,ink,'left',840);
  }
  if(number){
   text(number,WIDTH-104,height-105,'700 26px '+sans,accent,'right',240);
  }else{
   c.fillStyle=ink;c.fillRect(WIDTH-164,height-111,40,12);
   c.fillStyle=accent;c.fillRect(WIDTH-184,height-111,14,12);
   c.fillStyle=ink;c.fillRect(WIDTH-118,height-111,14,12);
  }
  return;
 }
 if(id==='editorial'){
  const fy=height-80;
  if(signature)text(signature,margin,fy,metaFont,muted,'left',820);
  if(number)text(number,WIDTH-margin,fy,metaFont,accent,'right',240);
  return;
 }
 const footerRuleY=id==='lumen'?height-190:id==='nocturne'?height-184:height-182;
 const footerY=id==='lumen'?height-140:id==='nocturne'?height-134:height-132;
 if(signature||number){
  c.fillStyle=theme.rule;c.fillRect(margin,footerRuleY,full,1.5);
 }
 if(signature){
  if(id==='lumen'||id==='nocturne'){
   c.fillStyle=accent;c.beginPath();c.arc(margin+7,footerY,5.5,0,Math.PI*2);c.fill();
   text(signature,margin+28,footerY,metaFont,muted,'left',full-260);
  }else{
   c.fillStyle=accent;c.fillRect(margin,footerY-1,30,2.5);
   text(signature,margin+44,footerY,metaFont,muted,'left',full-260);
  }
 }
 if(number){
  if(id==='lumen'||id==='nocturne'){
   const pillW=124,pillH=44,px=WIDTH-margin-pillW,py=footerY-pillH/2;
   rounded(c,px,py,pillW,pillH,22);
   c.fillStyle=id==='lumen'?'#eff3ec':'rgba(226,184,125,0.12)';c.fill();
   text(number,px+pillW/2,footerY,'600 24px '+sans,accent,'center',pillW);
  }else{
   text(number,WIDTH-margin,footerY,metaFont,accent,'right',220);
  }
 }
}

export function png(canvas:HTMLCanvasElement):Blob{
 const encoded=canvas.toDataURL('image/png');
 if(!encoded.startsWith('data:image/png;base64,'))throw Error('无法编码图片');
 const binary=atob(encoded.slice(encoded.indexOf(',')+1));
 const bytes=new Uint8Array(binary.length);
 for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
 return new Blob([bytes],{type:'image/png'});
}

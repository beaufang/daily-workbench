import { sans, serif, type Theme } from './art';
import { WIDTH, type Page, type Row } from './layout';

function rounded(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number){
 c.beginPath();
 c.roundRect(x,y,w,h,r);
}

function diamond(c:CanvasRenderingContext2D,x:number,y:number,size:number,color:string){
 c.save();c.translate(x,y);c.rotate(Math.PI/4);
 c.fillStyle=color;c.fillRect(-size/2,-size/2,size,size);c.restore();
}

function sprig(c:CanvasRenderingContext2D,x:number,y:number,ink:string){
 c.save();c.translate(x,y);c.rotate(-.38);
 c.strokeStyle=ink;c.lineWidth=2.8;c.lineCap='round';
 c.beginPath();c.moveTo(-34,0);c.lineTo(32,0);
 c.moveTo(-6,0);c.quadraticCurveTo(-17,-19,5,-21);c.quadraticCurveTo(11,-7,-6,0);
 c.moveTo(7,0);c.quadraticCurveTo(13,18,28,14);c.quadraticCurveTo(25,1,7,0);
 c.stroke();c.restore();
}

function grain(c:CanvasRenderingContext2D,height:number){
 const tile=c.canvas.ownerDocument.defaultView!.createEl('canvas');
 tile.width=tile.height=128;
 const brush=tile.getContext('2d')!;
 const pixels=brush.createImageData(128,128);
 let seed=13;
 for(let i=0;i<pixels.data.length;i+=4){
  seed=Math.imul(seed,1664525)+1013904223|0;
  if(((seed>>>16)&31)!==0)continue;
  const tone=seed<0?0:255;
  pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=tone;
  pixels.data[i+3]=6+(seed>>>27)%6;
 }
 brush.putImageData(pixels,0,0);
 c.fillStyle=c.createPattern(tile,'repeat')!;
 c.fillRect(0,0,WIDTH,height);
}

function drawBackdrop(c:CanvasRenderingContext2D,theme:Theme,height:number){
 const {id,paper,rule,accent,margin:m,ink}=theme;
 const w=WIDTH-m-theme.right;

 if(id==='nocturne'){
  const light=c.createLinearGradient(0,0,0,height*.92);
  light.addColorStop(0,'#302820');light.addColorStop(.5,'#1d1916');light.addColorStop(1,paper);
  c.fillStyle=light;c.fillRect(0,0,WIDTH,height);
  c.strokeStyle=rule;c.lineWidth=1.5;c.strokeRect(70,70,WIDTH-140,height-140);
  c.fillStyle=accent;
  for(const x of [70,WIDTH-70])for(const y of [70,height-70]){
   c.fillRect(x-1,y,2,y===70?30:-30);
   c.fillRect(x,y-1,x===70?30:-30,2);
  }
  c.fillStyle=rule;c.fillRect(m,height-180,w,1.5);
 }else if(id==='stationery'){
  const bg=c.createLinearGradient(0,0,WIDTH,height);
  bg.addColorStop(0,'#ebe3d4');bg.addColorStop(1,'#dfd4c2');
  c.fillStyle=bg;c.fillRect(0,0,WIDTH,height);
  c.save();c.shadowColor='#56483333';c.shadowBlur=50;c.shadowOffsetY=16;
  rounded(c,56,56,WIDTH-112,height-112,12);c.fillStyle=paper;c.fill();c.restore();
  c.strokeStyle=rule;c.lineWidth=1.4;c.strokeRect(80,82,WIDTH-160,height-164);
  c.fillStyle=accent;c.fillRect(58,56,WIDTH-116,8);
  c.fillStyle=rule;
  for(let x=m;x<WIDTH-m;x+=14){
   c.fillRect(x,182,5,1.5);c.fillRect(x,height-184,5,1.5);
  }
 }else{
  const bg=c.createLinearGradient(0,0,0,height);
  bg.addColorStop(0,paper);bg.addColorStop(1,id!=='atelier'?'#efe6d7':'#f2f1ed');
  c.fillStyle=bg;c.fillRect(0,0,WIDTH,height);
  if(id==='journal'||id==='editorial'){
   c.fillStyle=ink;c.fillRect(m,124,w,3.5);c.fillRect(m,height-143,w,3);
   c.fillStyle=rule;c.fillRect(m,134,w,2);c.fillRect(m,height-151,w,2);
  }else{
   c.fillStyle=rule;c.fillRect(116,156,WIDTH-232,1.5);c.fillRect(116,height-154,WIDTH-232,1.5);
   c.fillRect(m-62,156,1.5,height-310);
   c.fillStyle=accent;c.fillRect(116,101,15,15);
  }
 }
 grain(c,height);
}

export function specimen(c:CanvasRenderingContext2D,theme:Theme){
 c.save();
 c.scale(c.canvas.width/WIDTH,c.canvas.height/2000);
 drawBackdrop(c,theme,2000);
 const {id,margin,ink,accent}=theme;
 const w=WIDTH-margin-theme.right;
 c.fillStyle=ink;c.font=theme.titleWeight+' 380px '+theme.display;
 c.fillText('日',margin,735);
 c.fillStyle=accent;c.font='380px '+theme.emphasis;c.fillText('常',margin+400,735);
 c.fillRect(margin,848,w*.3,24);
 c.fillStyle=ink;c.globalAlpha=.48;
 const split=theme.columns===2;
 for(let i=0;i<5;i++){
  const width=(split?(w-100)/2:w)*(i===4?.68:1);
  c.fillRect(margin,1000+i*146,width,48);
  if(split)c.fillRect(WIDTH/2+50,1000+i*146,width,48);
 }
 c.globalAlpha=1;c.fillStyle=accent;
 if(id==='atelier')c.fillRect(120,1000,85,48);
 if(id==='stationery')sprig(c,WIDTH-margin-60,1770,accent);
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
  }else{
   rounded(c,x,top,width,h,theme.id==='stationery'?16:0);c.fillStyle=theme.wash;c.fill();
   if(theme.dark){
    c.fillStyle=theme.rule;c.fillRect(x,top,width,1.5);c.fillRect(x,bottom-1.5,width,1.5);
   }else if(theme.id==='stationery'){
    c.fillStyle=theme.accent;c.fillRect(x+22,top+16,4,h-32);
   }else{
    c.fillStyle=theme.accent;c.fillRect(x,top,5,h);
   }
  }
  i=end;
 }
}

export const WATERMARK_TEXT='Obsidian Daily Workbench';
export type DrawOptions={watermark?:boolean};

function drawWatermark(c:CanvasRenderingContext2D,theme:Theme,height:number){
 const {id}=theme;
 const y=id==='nocturne'||id==='stationery'?height-34:height-32;
 const color=id==='nocturne'?'rgba(234,224,204,0.42)':
  'rgba(30,32,32,0.33)';
 const font=(id==='atelier'?'500 20px ':'400 21px ')+(id!=='atelier'&&id!=='nocturne'?serif:sans);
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
 const margin=theme.margin,full=WIDTH-margin-theme.right;
 const {ink,muted,accent,id}=theme;
 const text=(value:string,x:number,y:number,font:string,color:string,align:CanvasTextAlign='left',max=full)=>{
  c.fillStyle=color;c.font=font;c.textAlign=align;c.fillText(value,x,y,max);
 };
 drawBackdrop(c,theme,height);
 if(options.watermark!==false)drawWatermark(c,theme,height);
 c.textBaseline='middle';
 const signature=author.trim();
 const number=pages.length>1?[index+1,pages.length].map(n=>String(n).padStart(2,'0')).join(' / '):'';
 const metaFont='500 28px '+(id!=='atelier'&&id!=='nocturne'?serif:sans);
 const label='600 23px '+sans;
 const folio='500 26px '+serif;
 const last=page.rows.at(-1)!;
 const end=last.y+last.height;
 const roomBelow=height-theme.bottomPad-end;
 const short=page.aphorism;
 const vertical=page.vertical&&pages.length===1&&page.rows.flatMap(r=>r.runs);
 const upright=vertical&&vertical.length>0&&vertical.length<=18&&vertical.every(g=>/^[\u3400-\u9fff，。！？、；：]$/.test(g.text));
 const side=(value:string,y:number)=>{
  text(value,116,y,label,accent,'left',130);
  diamond(c,margin-61,y,9,accent);
 };
 if(id==='journal'||id==='editorial'){
  text(short?'J O U R N A L    ·    E X C E R P T':id==='editorial'?'J O U R N A L    ·    F O L I O':'J O U R N A L    ·    E S S A Y',margin,92,label,muted);
  text(short?'摘   录':'随   笔',WIDTH-margin,92,metaFont,accent,'right');
  if(short&&!upright&&first.y>330){
   text('“',margin-12,first.y-8,'190px Georgia,serif','#a433214b');
   if(roomBelow>95){
    c.fillStyle=theme.rule;c.fillRect(margin,end+63,104,2);
    c.strokeStyle=accent;c.lineWidth=2;c.strokeRect(margin+128,end+45,36,36);
    text('记',margin+146,end+63,'600 26px '+serif,accent,'center');
   }
  }
  if(signature)text(signature,margin,height-97,metaFont,muted,'left',full-280);
  if(number)text(number,WIDTH-margin,height-97,folio,accent,'right',240);
 }else if(id==='atelier'){
  text('M O N O G R A P H',150,109,label,ink);
  text(number||(short?'摘   录':'随   笔'),WIDTH-116,109,label,accent,'right');
  if(short)side('TEXT',first.y+first.height/2);
  if(signature){
   text('NOTE',116,height-106,label,muted);
   text(signature,margin,height-106,metaFont,ink,'left',full);
  }
 }else if(id==='nocturne'){
  if(short){
   text('N O C T U R N E',WIDTH/2,137,folio,accent,'center');
   for(const sign of [-1,1])diamond(c,WIDTH/2+sign*172,137,9,accent);
   if(first.y>355){
    const ray=c.createLinearGradient(0,first.y-156,0,first.y-46);
    ray.addColorStop(0,'#e2b87800');ray.addColorStop(1,accent);
    c.fillStyle=ray;c.fillRect(WIDTH/2-1,first.y-156,2,110);
   }
   if(roomBelow>100){
    diamond(c,WIDTH/2,end+66,13,accent);
    c.fillStyle=theme.rule;
    for(const offset of [-106,30])c.fillRect(WIDTH/2+offset,end+65,76,2);
   }
  }else{
   text('N O C T U R N E    ·    N O T E S',margin,137,folio,accent);
  }
  if(number)text(number,WIDTH-margin,137,folio,muted,'right',228);
  if(signature)text(signature,short?WIDTH/2:margin,height-135,metaFont,muted,short?'center':'left',full-220);
 }else if(id==='stationery'){
  text('日 常 手 笺',margin,139,'28px '+serif,accent);
  if(number){
   c.strokeStyle=theme.rule;c.lineWidth=2;c.strokeRect(WIDTH-margin-156,115,156,46);
   text(number,WIDTH-margin-78,139,folio,accent,'center',134);
  }
  if(short&&first.y>350)sprig(c,WIDTH/2,first.y-72,accent);
  else sprig(c,WIDTH-margin-32,height-140,accent);
  if(signature){
   const fy=short&&roomBelow>100?end+74:height-139;
   text((short?'——  ':'')+signature,short?WIDTH-margin:margin,fy,metaFont,muted,short?'right':'left',full-100);
  }
 }
 if(upright){
   const glyphs=vertical;
   const columns=glyphs.length<=9?1:2;
   let cut=Math.ceil(glyphs.length/columns);
   if(columns===2&&/^[，。！？、；：]$/.test(glyphs[cut].text))cut++;
   const step=Math.min(first.size*1.15,Math.floor((height-650)/cut));
   const size=Math.floor(step*.84);
   glyphs.forEach((glyph,i)=>{
    const x=WIDTH/2+((columns-1)/2-Math.floor(i/cut))*step*1.6;
    const y=(height-(cut-1)*step)/2+(i%cut)*step;
    const punct=/^[，。！？、；：]$/.test(glyph.text);
    text(glyph.text,x+(punct?size*.22:0),y-(punct?size*.26:0),size+'px '+(glyph.mark?theme.emphasis:theme.face),punct||glyph.mark?accent:ink,'center');
   });
   const sealX=WIDTH/2-((columns-1)/2)*step*1.6;
   const sealY=(height+(cut-1)*step)/2+step*.9;
   if(sealY<height-210){
    c.strokeStyle=accent;c.lineWidth=2.5;c.strokeRect(sealX-13,sealY-13,26,26);
    c.fillStyle=accent;c.fillRect(sealX-5,sealY-5,10,10);
   }
   return;
 }
 if(page.divider){
  if(id==='atelier'){
   c.fillStyle=accent;c.fillRect(margin,page.divider-2,136,5);
   c.fillStyle=theme.rule;c.fillRect(margin+136,page.divider,full-136,1.5);
  }else if(id==='editorial'||id==='journal'){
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
   if(kind==='mermaid'){
    c.drawImage(row.image,ix,y,w,h);
    continue;
   }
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
  const center=middle+((row.first?inset:0)-(row.last?inset:0))/2;
  if(id==='atelier'&&row.first&&(title||quote))side(title?'TITLE':'QUOTE',center);
  if(tag){
   const num=String(tag).padStart(2,'0');
   if(id==='atelier')side(num,center);
   else if(id==='stationery'){
    rounded(c,x,center-20,indent-18,40,20);c.fillStyle='#40645119';c.fill();
    text(num,x+(indent-18)/2,center,label,accent,'center',indent-26);
   }else if(id==='nocturne'){
    diamond(c,x+10,center,12,accent);
    text(num,x+26,center,label,accent,'left',indent-32);
   }else{
    text(num,x,center,label,accent,'left',indent*.44);
    c.fillStyle=accent;c.fillRect(x+indent*.5,center-1,indent*.28,2);
   }
  }
  if(row.bullet)drawBullet(c,row.bullet,x+inset,center,size,theme);
  const capacity=width-indent-2*inset;
  const length=runs.reduce((n,g)=>n+g.width,0);
  const centered=page.aphorism&&(id==='nocturne'||id==='stationery')&&!row.bullet&&!indent;
  let left=x+indent+inset+(centered?(capacity-length)/2:0);
  const spread=!row.last&&!row.bullet&&!title&&!heading&&!page.short&&kind!=='code'&&length>capacity*.88;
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
    if(id!=='editorial'&&id!=='journal'){
     const mh=id==='nocturne'?size*1.12:size*.44;
     const my=id==='nocturne'?center-mh/2:center+size*.10;
     rounded(c,markStart-3,my,mw+6,mh,id==='atelier'?2:7);
     c.fillStyle=theme.markBg;c.fill();
    }else{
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
  {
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
    const ds=row.dropSize!;
    const edge=Math.min(indent-12,h*2-14);
    c.fillStyle=theme.markBg;c.fillRect(x,y+h-edge/2,edge,edge);
    text(glyph.text,x+edge/2,y+h,'500 '+ds+'px '+theme.display,accent,'center');
    continue;
   }
   const endMark=page.aphorism&&/^[，。！？；：]$/.test(glyph.text);
   const color=title?(glyph.mark&&id!=='stationery'?accent:ink):
    endMark?accent:
    glyph.mark?(id==='stationery'?ink:accent):
    quote?(id==='nocturne'?'#ebd6b7':id==='stationery'?'#5c4332':id==='atelier'?'#314f6a':'#6e2c21'):
    kind==='code'?(theme.dark?'#c6d4ea':'#323c36'):ink;
   text(glyph.text,spanStart,center,glyph.font,color);
   if(glyph.strike){c.fillStyle=color;c.fillRect(spanStart,center,glyph.width,Math.max(2,size*.05));}
   spanStart+=glyph.width;
   if(track&&distributed<spaces-1&&/^[\u3000-\u9fff，。！？；：、]/.test(glyph.text)){spanStart+=track;distributed++;}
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

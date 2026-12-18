import { illustrate, paperTexture, type Theme } from './art';
import type { Row } from './layout';

export function drawPage(canvas:HTMLCanvasElement,theme:Theme,height:number,pages:Row[][],index:number,author:string){
 canvas.width=1080;canvas.height=height;
 const c=canvas.getContext('2d')!;
 const rows=pages[index];
 c.fillStyle=theme.paper;c.fillRect(0,0,1080,height);
 const spare=height-rows.reduce((sum,row)=>sum+row.height+row.gap,0)-286;
 const art=Math.round(Math.min(height*.41,140+spare*.77));
 illustrate(c,theme,art);
 paperTexture(c,height);
 let y=art+36+(spare+140-art)*.39;
 c.textBaseline='middle';
 for(const row of rows){
  y+=row.gap;
  const middle=y+row.height/2;
  let x=92+row.indent;
  if(row.image){
   const w=Math.min(896,row.height*row.image.width/row.image.height);
   c.drawImage(row.image,(1080-w)/2,y,w,row.height);
  }
  if(row.kind==='rule'){
   c.fillStyle=theme.accent;
   for(const dx of [-30,0,30]){c.beginPath();c.arc(540+dx,middle,4,0,Math.PI*2);c.fill();}
  }
  if(row.kind==='quote'){
   c.fillStyle=theme.accent;c.fillRect(92,y,6,row.height);
  }
  if(row.kind==='code'){c.fillStyle=theme.ink+'0e';c.fillRect(92,y,896,row.height);}
  if(row.bullet){
   c.fillStyle=theme.accent;c.font='bold 40px sans-serif';c.fillText(row.bullet,93,middle);
  }
  const heading=row.kind==='title'||row.kind==='heading';
  const width=row.runs.reduce((n,g)=>n+g.width,0);
  if((theme.id==='bloom'||theme.id==='night')&&heading)x=(1080-width)/2;
  for(const glyph of row.runs){
   c.font=glyph.font;
   if(glyph.mark){
    c.fillStyle=theme.marker;c.fillRect(x,middle+1,glyph.width+1,row.height*.32);
   }
   c.fillStyle=heading||glyph.bold?theme.ink:theme.body;
   c.fillText(glyph.text,x,middle+2);
   if(glyph.strike)c.fillRect(x,middle,glyph.width,3);
   x+=glyph.width;
  }
  y+=row.height;
 }
 c.fillStyle=theme.accent;
 const foot=height-67;
 c.save();c.translate(108,foot);c.rotate(Math.PI/4);
 for(let i=0;i<4;i++){c.rotate(Math.PI/2);c.beginPath();c.ellipse(0,-10,5,10,0,0,Math.PI*2);c.fill();}
 c.restore();
 c.font='500 29px -apple-system,"Microsoft YaHei",sans-serif';
 const signature=author.trim();
 const len=Math.min(590,c.measureText(signature).width);
 if(signature)c.fillText(signature,145,foot,590);
 const number=[index+1,pages.length].map(v=>String(v).padStart(2,'0')).join('  /  ');
 c.font='bold 28px Georgia,serif';
 const end=pages.length>1?988-c.measureText(number).width:988;
 if(pages.length>1)c.fillText(number,end,foot);
 c.fillStyle=theme.ink+'52';
 const start=signature?175+len:148;
 c.fillRect(start,foot,end-start-(pages.length>1?26:0),2);
}

export function png(canvas:HTMLCanvasElement):Blob{
 const encoded=canvas.toDataURL('image/png');
 if(!encoded.startsWith('data:image/png;base64,'))throw Error('无法编码图片');
 const binary=atob(encoded.slice(encoded.indexOf(',')+1));
 const bytes=new Uint8Array(binary.length);
 for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
 return new Blob([bytes],{type:'image/png'});
}

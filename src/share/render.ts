import { resolveTheme, sans, serif, type ChromeStyle, type Theme } from './art';
import { alphaColor, type BackdropSpec, type ShareEffect, type TextureKind } from './effects';
import { WIDTH, type Page, type Row } from './layout';

type TextDraw=(value:string,x:number,y:number,font:string,color:string,align?:CanvasTextAlign,max?:number)=>void;
type ChromeContext={
 c:CanvasRenderingContext2D;
 theme:Theme;
 height:number;
 margin:number;
 full:number;
 first:Row;
 end:number;
 roomBelow:number;
 short:boolean;
 upright:boolean;
 signature:string;
 number:string;
 metaFont:string;
 label:string;
 folio:string;
 text:TextDraw;
};
type ChromeRenderer={
 backdrop:(c:CanvasRenderingContext2D,theme:Theme,height:number)=>void;
 header:(ctx:ChromeContext)=>void;
 divider:(c:CanvasRenderingContext2D,theme:Theme,y:number,margin:number,full:number)=>void;
 section:(c:CanvasRenderingContext2D,theme:Theme,tag:string,x:number,center:number,indent:number,label:string,text:TextDraw)=>void;
 ornament?:(c:CanvasRenderingContext2D,theme:Theme)=>void;
};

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

function sideLabel(c:CanvasRenderingContext2D,theme:Theme,value:string,y:number,label:string,text:TextDraw){
 text(value,116,y,label,theme.accent,'left',130);
 diamond(c,theme.margin-61,y,9,theme.accent);
}

function drawBackdropSpec(c:CanvasRenderingContext2D,spec:BackdropSpec,width:number,height:number){
 if(spec.kind==='linear'){
  const gradient=spec.angle==='diagonal'
   ?c.createLinearGradient(0,0,width,height)
   :c.createLinearGradient(0,0,0,height);
  for(const [stop,color] of spec.stops)gradient.addColorStop(stop,color);
  c.fillStyle=gradient;
  c.fillRect(0,0,width,height);
  return;
 }
 const base=spec.angle==='vertical'
  ?c.createLinearGradient(0,0,0,height)
  :spec.angle==='horizontal'
   ?c.createLinearGradient(0,0,width,0)
   :c.createLinearGradient(0,0,width,height);
 for(const [stop,color] of spec.base)base.addColorStop(stop,color);
 c.fillStyle=base;
 c.fillRect(0,0,width,height);
 for(const spot of spec.spots){
  const alpha=spot.alpha??1;
  c.save();
  c.translate(spot.x*width,spot.y*height);
  if(spot.rotation)c.rotate(spot.rotation);
  c.scale(spot.rx*width,spot.ry*height);
  const glow=c.createRadialGradient(0,0,0,0,0,1);
  glow.addColorStop(0,alphaColor(spot.color,alpha));
  glow.addColorStop(0.24,alphaColor(spot.color,alpha*0.82));
  glow.addColorStop(0.5,alphaColor(spot.color,alpha*0.45));
  glow.addColorStop(0.76,alphaColor(spot.color,alpha*0.14));
  glow.addColorStop(1,alphaColor(spot.color,0));
  c.beginPath();
  c.arc(0,0,1,0,Math.PI*2);
  c.fillStyle=glow;
  c.fill();
  c.restore();
 }
 if(spec.veil){
  c.fillStyle=alphaColor(spec.veil.color,spec.veil.alpha);
  c.fillRect(0,0,width,height);
 }
}

function drawPaperTexture(c:CanvasRenderingContext2D,height:number){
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

const grainLayers=new WeakMap<HTMLCanvasElement,HTMLCanvasElement>();

function drawSilkTexture(c:CanvasRenderingContext2D,height:number){
 if(c.canvas.width<WIDTH)return;
 let grain=grainLayers.get(c.canvas);
 if(!grain||grain.height<height){
  grain=c.canvas.ownerDocument.defaultView!.createEl('canvas');
  grain.width=WIDTH;grain.height=height;
  const brush=grain.getContext('2d')!;
  const pixels=brush.createImageData(WIDTH,height);
  const data=pixels.data;
  let seed=313;
  for(let i=0;i<data.length;i+=4){
   seed=Math.imul(seed,1664525)+1013904223|0;
   if((seed>>>29)>2)continue;
   const tone=seed&(1<<20)?255:0;
   data[i]=data[i+1]=data[i+2]=tone;
   data[i+3]=2+((seed>>>23)&3);
  }
  brush.putImageData(pixels,0,0);
  grainLayers.set(c.canvas,grain);
 }
 c.drawImage(grain,0,0);
}

function drawTexture(c:CanvasRenderingContext2D,kind:TextureKind,height:number){
 if(kind==='paper')drawPaperTexture(c,height);
 else if(kind==='silk')drawSilkTexture(c,height);
}

const chromeRenderers:Record<ChromeStyle,ChromeRenderer>={
 journal:{
  backdrop(c,theme,height){
   const w=WIDTH-theme.margin-theme.right;
   drawBackdropSpec(c,theme.backdrop,WIDTH,height);
   drawTexture(c,theme.texture,height);
   if(theme.frosted){
    c.fillStyle=theme.rule;c.fillRect(theme.margin,130,w,1.5);c.fillRect(theme.margin,height-146,w,1.5);
    return;
   }
   c.fillStyle=theme.ink;c.fillRect(theme.margin,124,w,3.5);c.fillRect(theme.margin,height-143,w,3);
   c.fillStyle=theme.rule;c.fillRect(theme.margin,134,w,2);c.fillRect(theme.margin,height-151,w,2);
  },
  header({c,theme,height,margin,full,first,end,roomBelow,short,upright,signature,number,metaFont,label,folio,text}){
   const eyebrow=theme.headerLabel?(short?theme.headerLabel.short:theme.headerLabel.long):'J O U R N A L';
   text(eyebrow,margin,92,label,theme.muted);
   text(short?'摘   录':'随   笔',WIDTH-margin,92,metaFont,theme.accent,'right');
   if(short&&!upright&&first.y>330){
    text('“',margin-12,first.y-8,'190px Georgia,serif',alphaColor(theme.accent,0.28));
    if(roomBelow>95){
     c.fillStyle=theme.rule;c.fillRect(margin,end+63,104,2);
     c.strokeStyle=theme.accent;c.lineWidth=2;c.strokeRect(margin+128,end+45,36,36);
     text('记',margin+146,end+63,'600 26px '+serif,theme.accent,'center');
    }
   }
   if(signature)text(signature,margin,height-97,metaFont,theme.muted,'left',full-280);
   if(number)text(number,WIDTH-margin,height-97,folio,theme.accent,'right',240);
  },
  divider(c,theme,y,margin,full){
   c.fillStyle=theme.rule;c.fillRect(margin,y,full,1.5);
   diamond(c,WIDTH/2,y+.75,12,theme.accent);
  },
  section(c,theme,num,x,center,indent,label,text){
   text(num,x,center,label,theme.accent,'left',indent*.44);
   c.fillStyle=theme.accent;c.fillRect(x+indent*.5,center-1,indent*.28,2);
  }
 },
 atelier:{
  backdrop(c,theme,height){
   drawBackdropSpec(c,theme.backdrop,WIDTH,height);
   drawTexture(c,theme.texture,height);
   c.fillStyle=theme.rule;c.fillRect(116,156,WIDTH-232,1.5);c.fillRect(116,height-154,WIDTH-232,1.5);
   c.fillRect(theme.margin-62,156,1.5,height-310);
   c.fillStyle=theme.accent;c.fillRect(116,101,15,15);
  },
  header({c,theme,height,margin,full,first,short,signature,number,metaFont,label,text}){
   text('M O N O G R A P H',150,109,label,theme.ink);
   text(number||(short?'摘   录':'随   笔'),WIDTH-116,109,label,theme.accent,'right');
   if(short)sideLabel(c,theme,'TEXT',first.y+first.height/2,label,text);
   if(signature){
    text('NOTE',116,height-106,label,theme.muted);
    text(signature,margin,height-106,metaFont,theme.ink,'left',full);
   }
  },
  divider(c,theme,y,margin,full){
   c.fillStyle=theme.accent;c.fillRect(margin,y-2,136,5);
   c.fillStyle=theme.rule;c.fillRect(margin+136,y,full-136,1.5);
  },
  section(c,theme,num,_x,center,_indent,label,text){
   sideLabel(c,theme,num,center,label,text);
  },
  ornament(c,theme){
   c.fillStyle=theme.accent;
   c.fillRect(120,1000,85,48);
  }
 },
 nocturne:{
  backdrop(c,theme,height){
   const w=WIDTH-theme.margin-theme.right;
   drawBackdropSpec(c,theme.backdrop,WIDTH,height);
   drawTexture(c,theme.texture,height);
   c.strokeStyle=theme.rule;c.lineWidth=1.5;c.strokeRect(70,70,WIDTH-140,height-140);
   c.fillStyle=theme.accent;
   for(const x of [70,WIDTH-70])for(const y of [70,height-70]){
    c.fillRect(x-1,y,2,y===70?30:-30);
    c.fillRect(x,y-1,x===70?30:-30,2);
   }
   c.fillStyle=theme.rule;c.fillRect(theme.margin,height-180,w,1.5);
  },
  header({c,theme,height,margin,full,first,end,roomBelow,short,signature,number,metaFont,folio,text}){
   if(short){
    text('N O C T U R N E',WIDTH/2,137,folio,theme.accent,'center');
    for(const sign of [-1,1])diamond(c,WIDTH/2+sign*172,137,9,theme.accent);
    if(first.y>355){
     const ray=c.createLinearGradient(0,first.y-156,0,first.y-46);
     ray.addColorStop(0,alphaColor(theme.accent,0));
     ray.addColorStop(1,theme.accent);
     c.fillStyle=ray;c.fillRect(WIDTH/2-1,first.y-156,2,110);
    }
    if(roomBelow>100){
     diamond(c,WIDTH/2,end+66,13,theme.accent);
     c.fillStyle=theme.rule;
     for(const offset of [-106,30])c.fillRect(WIDTH/2+offset,end+65,76,2);
    }
   }else{
    text('N O C T U R N E    ·    N O T E S',margin,137,folio,theme.accent);
   }
   if(number)text(number,WIDTH-margin,137,folio,theme.muted,'right',228);
   if(signature)text(signature,short?WIDTH/2:margin,height-135,metaFont,theme.muted,short?'center':'left',full-220);
  },
  divider(c,theme,y,margin,full){
   const divGrad=c.createLinearGradient(margin,0,WIDTH-margin,0);
   divGrad.addColorStop(0,alphaColor(theme.accent,0.55));
   divGrad.addColorStop(.35,theme.rule);
   divGrad.addColorStop(1,alphaColor(theme.accent,0));
   c.fillStyle=divGrad;c.fillRect(margin,y,full,1.5);
  },
  section(c,theme,num,x,center,indent,label,text){
   diamond(c,x+10,center,12,theme.accent);
   text(num,x+26,center,label,theme.accent,'left',indent-32);
  }
 },
 softlight:{
  backdrop(c,theme,height){
   drawBackdropSpec(c,theme.backdrop,WIDTH,height);
   drawTexture(c,theme.texture,height);
  },
  header({c,theme,height,margin,full,signature,number,metaFont,label,folio,text}){
   rounded(c,margin,104,216,62,31);
   c.fillStyle=theme.wash;c.fill();
   c.lineWidth=1.5;c.strokeStyle=theme.surfaceBorder;c.stroke();
   c.strokeStyle=theme.accent;c.lineWidth=2.5;
   c.beginPath();c.arc(margin+43,137,13,Math.PI,2*Math.PI);
   c.moveTo(margin+23,137);c.lineTo(margin+63,137);
   c.moveTo(margin+35,145);c.lineTo(margin+51,145);c.stroke();
   text('L U M E N',margin+82,135,label,theme.accent);
   if(number)text(number,WIDTH-margin,135,folio,theme.muted,'right',240);
   if(signature)text(signature,margin,height-132,metaFont,theme.muted,'left',full);
  },
  divider(c,theme,y,margin){
   const fade=c.createLinearGradient(margin,0,margin+244,0);
   fade.addColorStop(0,theme.accent);
   fade.addColorStop(1,alphaColor(theme.accent,0));
   c.fillStyle=fade;c.fillRect(margin,y,244,2);
  },
  section(){},
  ornament(c,theme){
   rounded(c,theme.margin,145,378,108,54);
   c.fillStyle=theme.wash;c.fill();
   c.strokeStyle=theme.surfaceBorder;c.lineWidth=10;c.stroke();
   c.fillStyle=theme.accent;c.beginPath();c.arc(theme.margin+67,199,22,0,Math.PI*2);c.fill();
   c.fillRect(theme.margin+128,190,186,18);
  }
 },
 stationery:{
  backdrop(c,theme,height){
   drawBackdropSpec(c,theme.backdrop,WIDTH,height);
   if(theme.frosted)drawTexture(c,theme.texture,height);
   const radius=theme.frosted?16:12;
   c.save();
   c.shadowColor=theme.dark?'rgba(0,0,0,0.34)':'rgba(40,48,60,0.16)';
   c.shadowBlur=50;
   c.shadowOffsetY=16;
   rounded(c,56,56,WIDTH-112,height-112,radius);
   c.fillStyle=theme.sheetBg??theme.paper;
   c.fill();
   c.restore();
   if(theme.sheetBorder){
    c.strokeStyle=theme.sheetBorder;
    c.lineWidth=1.5;
    rounded(c,56,56,WIDTH-112,height-112,radius);
    c.stroke();
   }
   if(!theme.frosted){
    c.save();
    rounded(c,56,56,WIDTH-112,height-112,radius);
    c.clip();
    c.fillStyle=theme.accent;
    c.fillRect(56,56,WIDTH-112,8);
    c.restore();
    c.strokeStyle=theme.rule;c.lineWidth=1.4;c.strokeRect(80,82,WIDTH-160,height-164);
   }
   c.fillStyle=theme.rule;
   for(let x=theme.margin;x<WIDTH-theme.margin;x+=14){
    c.fillRect(x,182,5,1.5);c.fillRect(x,height-184,5,1.5);
   }
   if(!theme.frosted)drawTexture(c,theme.texture,height);
  },
  header({c,theme,height,margin,full,first,end,roomBelow,short,signature,number,metaFont,folio,text}){
   text('日 常 手 笺',margin,139,'28px '+serif,theme.accent);
   if(number){
    c.strokeStyle=theme.rule;c.lineWidth=2;c.strokeRect(WIDTH-margin-156,115,156,46);
    text(number,WIDTH-margin-78,139,folio,theme.accent,'center',134);
   }
   if(short&&first.y>350)sprig(c,WIDTH/2,first.y-72,theme.accent);
   else sprig(c,WIDTH-margin-32,height-140,theme.accent);
   if(signature){
    const fy=short&&roomBelow>100?end+74:height-139;
    text((short?'——  ':'')+signature,short?WIDTH-margin:margin,fy,metaFont,theme.muted,short?'right':'left',full-100);
   }
  },
  divider(c,theme,y,margin,full){
   c.fillStyle=theme.rule;c.fillRect(margin,y,full,1.5);
   rounded(c,margin,y-1,72,3.5,2);c.fillStyle=theme.accent;c.fill();
  },
  section(c,theme,num,x,center,indent,label,text){
   rounded(c,x,center-20,indent-18,40,20);
   c.fillStyle=alphaColor(theme.accent,0.12);
   c.fill();
   text(num,x+(indent-18)/2,center,label,theme.accent,'center',indent-26);
  },
  ornament(c,theme){
   sprig(c,WIDTH-theme.margin-60,1770,theme.accent);
  }
 }
};

export function specimen(c:CanvasRenderingContext2D,theme:Theme){
 c.save();
 c.scale(c.canvas.width/WIDTH,c.canvas.height/2000);
 const renderer=chromeRenderers[theme.chrome];
 renderer.backdrop(c,theme,2000);
 const {margin,ink,accent}=theme;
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
 renderer.ornament?.(c,theme);
 c.restore();
}

export function effectSwatch(c:CanvasRenderingContext2D,baseTheme:Theme,effect:ShareEffect){
 const resolved=resolveTheme(baseTheme,effect);
 const w=c.canvas.width,h=c.canvas.height;
 c.save();
 drawBackdropSpec(c,resolved.backdrop,w,h);
 const padX=Math.round(w*0.14);
 const pillW=Math.round(w*0.72);
 const pillH=Math.round(h*0.44);
 const pillY=Math.round((h-pillH)/2);
 const radius=Math.round(pillH/2);
 rounded(c,padX,pillY,pillW,pillH,radius);
 c.fillStyle=resolved.frosted?resolved.wash:alphaColor(resolved.paper,0.82);
 c.fill();
 c.strokeStyle=resolved.frosted?resolved.surfaceBorder:resolved.rule;
 c.lineWidth=1.2;
 rounded(c,padX,pillY,pillW,pillH,radius);
 c.stroke();
 const dotR=Math.max(3,Math.round(pillH*0.28));
 const dotX=padX+Math.round(pillH*0.5);
 const midY=pillY+pillH/2;
 c.fillStyle=resolved.accent;
 c.beginPath();
 c.arc(dotX,midY,dotR,0,Math.PI*2);
 c.fill();
 const lineX=dotX+dotR+Math.max(4,Math.round(w*0.06));
 const lineW=Math.max(8,padX+pillW-lineX-Math.round(pillH*0.36));
 c.fillStyle=alphaColor(resolved.ink,0.72);
 rounded(c,lineX,midY-2,lineW,4,2);
 c.fill();
 c.restore();
}

function drawBullet(c:CanvasRenderingContext2D,bullet:string,x:number,y:number,size:number,theme:Theme){
 if(bullet==='☐'||bullet==='☑'){
  const box=Math.round(size*.76);
  const bx=x,by=y-box/2,r=Math.max(5,Math.round(box*.22));
  if(bullet==='☑'){
   rounded(c,bx,by,box,box,r);c.fillStyle=theme.accent;c.fill();
   c.strokeStyle=theme.dark?theme.paper:'#ffffff';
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
   const r=theme.codeRadius;
   rounded(c,x,top,width,h,r);c.fillStyle=theme.codeBg;c.fill();
   c.strokeStyle=theme.surfaceBorder;
   c.lineWidth=1.5;rounded(c,x,top,width,h,r);c.stroke();
  }else{
   const r=theme.frosted?14:theme.quoteStyle==='inset-bar'?16:0;
   rounded(c,x,top,width,h,r);c.fillStyle=theme.wash;c.fill();
   if(theme.frosted){
    const edge=c.createLinearGradient(0,top,0,bottom);
    edge.addColorStop(0,theme.surfaceBorder);
    edge.addColorStop(1,'rgba(255,255,255,0)');
    c.strokeStyle=edge;c.lineWidth=1.5;c.stroke();
    if(theme.quoteStyle!=='rules'){
     rounded(c,x+14,top+16,4,h-32,2);
     c.fillStyle=theme.accent;c.fill();
    }
   }else if(theme.quoteStyle==='rules'){
    c.fillStyle=theme.rule;c.fillRect(x,top,width,1.5);c.fillRect(x,bottom-1.5,width,1.5);
   }else if(theme.quoteStyle==='inset-bar'){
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
 const y=height-theme.watermarkOffset;
 const font=(theme.chrome==='atelier'?'500 20px ':'400 21px ')+(theme.metaSerif?serif:sans);
 c.save();
 c.fillStyle=theme.watermark;
 c.font=font;
 c.textAlign='center';
 c.textBaseline='middle';
 c.fillText(WATERMARK_TEXT,WIDTH/2,y,WIDTH-200);
 c.restore();
}

export function drawPage(canvas:HTMLCanvasElement,theme:Theme,height:number,pages:Page[],index:number,author:string,options:DrawOptions={}){
 canvas.width=WIDTH;canvas.height=height;
 const c=canvas.getContext('2d')!;
 const renderer=chromeRenderers[theme.chrome];
 const page=pages[index],first=page.rows[0];
 const margin=theme.margin,full=WIDTH-margin-theme.right;
 const {ink,accent}=theme;
 const text:TextDraw=(value,x,y,font,color,align='left',max=full)=>{
  c.fillStyle=color;c.font=font;c.textAlign=align;c.fillText(value,x,y,max);
 };
 renderer.backdrop(c,theme,height);
 if(options.watermark!==false)drawWatermark(c,theme,height);
 c.textBaseline='middle';
 const signature=author.trim();
 const number=pages.length>1?[index+1,pages.length].map(n=>String(n).padStart(2,'0')).join(' / '):'';
 const metaFont='500 28px '+(theme.metaSerif?serif:sans);
 const label='600 23px '+sans;
 const folio='500 26px '+serif;
 const last=page.rows.at(-1)!;
 const end=last.y+last.height;
 const roomBelow=height-theme.bottomPad-end;
 const short=page.aphorism;
 const vertical=page.vertical&&pages.length===1&&page.rows.flatMap(r=>r.runs);
 const upright=!!(vertical&&vertical.length>0&&vertical.length<=18&&vertical.every(g=>/^[\u3400-\u9fff，。！？、；：]$/.test(g.text)));
 renderer.header({c,theme,height,margin,full,first,end,roomBelow,short,upright,signature,number,metaFont,label,folio,text});
 if(upright&&vertical){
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
 if(page.divider)renderer.divider(c,theme,page.divider,margin,full);
 if(page.columns){
  c.fillStyle=theme.rule;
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
   const rad=theme.imageRadius;
   c.save();rounded(c,ix,y,w,h,rad);c.clip();
   c.drawImage(row.image,ix,y,w,h);
   c.restore();
   c.strokeStyle=theme.surfaceBorder;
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
  if(theme.chrome==='atelier'&&row.first&&(title||quote))sideLabel(c,theme,title?'TITLE':'QUOTE',center,label,text);
  if(tag)renderer.section(c,theme,String(tag).padStart(2,'0'),x,center,indent,label,text);
  if(row.bullet)drawBullet(c,row.bullet,x+inset,center,size,theme);
  const capacity=width-indent-2*inset;
  const length=runs.reduce((n,g)=>n+g.width,0);
  const centered=page.aphorism&&theme.centerAphorism&&!row.bullet&&!indent;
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
    if(theme.markStyle==='underline'){
     c.fillStyle=alphaColor(theme.accent,theme.frosted?.76:.24);
     if(theme.frosted){
      const weight=Math.max(4,size*.075);
      rounded(c,markStart,center+size*.51,mw,weight,weight/2);c.fill();
     }else c.fillRect(markStart,center+size*.50,mw,3);
    }else{
     const mh=theme.markStyle==='block'?size*1.12:size*.44;
     const my=theme.markStyle==='block'?center-mh/2:center+size*.10;
     rounded(c,markStart-3,my,mw+6,mh,theme.chrome==='atelier'?2:7);
     c.fillStyle=theme.markBg;c.fill();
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
   const color=title?(glyph.mark&&theme.titleMarkAccent?accent:ink):
    endMark?accent:
    glyph.mark?(theme.bodyMarkAccent?accent:ink):
    quote?theme.quoteInk:
    kind==='code'?theme.codeInk:ink;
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

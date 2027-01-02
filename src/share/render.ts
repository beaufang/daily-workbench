import { sans, serif, type ChromeStyle, type Theme } from './art';
import { alphaColor, type BackdropSpec, type TextureKind } from './effects';
import { WIDTH, type Page, type Row } from './layout';
import { bloom, branch, gallery, goldSun, nightfall, silk, star } from './illustration';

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
 annotationLabel:string;
 upright:boolean;
 signature:string;
 number:string;
 metaFont:string;
 label:string;
 folio:string;
 text:TextDraw;
};
type ChromeRenderer={
 backdrop:(c:CanvasRenderingContext2D,theme:Theme,height:number,end:number)=>void;
 header:(ctx:ChromeContext)=>void;
 divider:(c:CanvasRenderingContext2D,theme:Theme,y:number,margin:number,full:number)=>void;
 section?:(c:CanvasRenderingContext2D,theme:Theme,tag:string,x:number,center:number,indent:number,label:string,text:TextDraw)=>void;
 sample:(c:CanvasRenderingContext2D,theme:Theme)=>void;
};

function rounded(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number){
 c.beginPath();
 c.roundRect(x,y,w,h,r);
}

function diamond(c:CanvasRenderingContext2D,x:number,y:number,size:number,color:string){
 c.save();c.translate(x,y);c.rotate(Math.PI/4);
 c.fillStyle=color;c.fillRect(-size/2,-size/2,size,size);c.restore();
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
   if((seed>>>27)!==0)continue;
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

function seal(c:CanvasRenderingContext2D,x:number,y:number,size:number,color:string){
 c.save();c.translate(x,y);c.rotate(-.045);
 rounded(c,-size/2,-size/2,size,size,size*.09);c.fillStyle=color;c.fill();
 c.strokeStyle='#fff3db';c.lineWidth=size*.025;
 rounded(c,-size*.43,-size*.43,size*.86,size*.86,size*.05);c.stroke();
 c.fillStyle='#fff3db';c.font='600 '+size*.66+'px '+serif;
 c.textBaseline='middle';c.textAlign='center';c.fillText('记',0,0);
 c.restore();
}

function rule(c:CanvasRenderingContext2D,x:number,y:number,width:number,color:string,weight=1.5){
 c.fillStyle=color;c.fillRect(x,y,width,weight);
}

const chromeRenderers:Record<ChromeStyle,ChromeRenderer>={
 obsidian:{
  backdrop(c,theme,height){
   const w=WIDTH-theme.margin-theme.right;
   rule(c,theme.margin,138,w,theme.rule,1.5);
   rule(c,theme.margin,height-152,w,theme.rule,1.5);
   rounded(c,theme.margin,88,34,10,5);
   c.fillStyle=theme.accent;
   c.fill();
  },
  header({c,theme,height,margin,full,annotationLabel,first,end,roomBelow,short,signature,number,metaFont,label,text}){
   text(annotationLabel||(short?'摘   录':'随   笔'),margin+48,93,metaFont,theme.ink);
   text(theme.dark?'OBSIDIAN · DARK':'OBSIDIAN',WIDTH-margin,93,label,theme.muted,'right');
   if(short&&first.y>340){
    text('“',margin-8,first.y-10,'168px Georgia,serif',alphaColor(theme.accent,.36));
    if(roomBelow>100){
     rounded(c,margin,end+60,96,4,2);
     c.fillStyle=theme.accent;
     c.fill();
    }
   }
   if(signature)text(signature,margin,height-100,metaFont,theme.muted,'left',full-280);
   if(number)text(number,WIDTH-margin,height-100,label,theme.accent,'right',240);
  },
  divider(c,theme,y,margin,full){
   rule(c,margin,y,full,theme.rule);
   rounded(c,WIDTH/2-28,y-2,56,4,2);
   c.fillStyle=theme.accent;
   c.fill();
  },
  section(c,theme,num,x,center,indent,label,text){
   text(num,x,center,label,theme.accent,'left',indent*.46);
   rounded(c,x+indent*.54,center-1.5,indent*.24,3,1.5);
   c.fillStyle=theme.accent;
   c.fill();
  },
  sample(c,theme){
   rule(c,116,120,1368,theme.rule,6);
   rule(c,116,690,1368,theme.rule,6);
   rounded(c,116,256,28,288,14);
   c.fillStyle=theme.accent;
   c.fill();
  }
 },
 workbench:{
  backdrop(c,theme,height){
   const w=WIDTH-theme.margin-theme.right;
   rule(c,theme.margin,138,w,theme.rule,2);
   rule(c,theme.margin,height-152,w,theme.rule,2);
   rounded(c,theme.margin,86,14,24,5);
   c.fillStyle=theme.accent;
   c.fill();
  },
  header({c,theme,height,margin,full,annotationLabel,first,end,roomBelow,short,signature,number,metaFont,label,text}){
   text(annotationLabel||(short?'摘   录':'随   笔'),margin+30,98,metaFont,theme.ink);
   text(theme.dark?'WORKBENCH · DARK':'WORKBENCH',WIDTH-margin,98,label,theme.muted,'right');
   if(short&&first.y>340){
    text('“',margin-8,first.y-10,'168px Georgia,serif',alphaColor(theme.accent,.36));
    if(roomBelow>100){
     rounded(c,margin,end+60,96,4,2);
     c.fillStyle=theme.accent;
     c.fill();
    }
   }
   if(signature)text(signature,margin,height-100,metaFont,theme.muted,'left',full-280);
   if(number)text(number,WIDTH-margin,height-100,label,theme.accent,'right',240);
  },
  divider(c,theme,y,margin,full){
   rule(c,margin,y,full,theme.rule);
   rounded(c,WIDTH/2-28,y-2,56,4,2);
   c.fillStyle=theme.accent;
   c.fill();
  },
  section(c,theme,num,x,center,indent,label,text){
   text(num,x,center,label,theme.accent,'left',indent*.46);
   rounded(c,x+indent*.54,center-1.5,indent*.24,3,1.5);
   c.fillStyle=theme.accent;
   c.fill();
  },
  sample(c,theme){
   rule(c,116,120,1368,theme.rule,6);
   rule(c,116,690,1368,theme.rule,6);
   rounded(c,116,256,28,288,14);
   c.fillStyle=theme.accent;
   c.fill();
  }
 },
 journal:{
  backdrop(c,theme,height){
   const w=WIDTH-theme.margin-theme.right;
   for(const y of [140,height-156]){
    rule(c,theme.margin,y,w,theme.ink,2.5);
    rule(c,theme.margin,y+8,w,theme.rule);
   }
  },
  header({c,theme,height,margin,full,annotationLabel,first,end,roomBelow,short,upright,signature,number,metaFont,label,folio,text}){
   seal(c,margin+22,94,44,theme.accent);
   text(annotationLabel||(short?'摘   录':'随   笔'),margin+88,94,metaFont,theme.ink);
   text('J O U R N A L',WIDTH-margin,94,label,theme.muted,'right');
   if(short&&!upright&&first.y>340){
    text('“',margin-10,first.y-12,'180px Georgia,serif',alphaColor(theme.accent,.38));
    if(roomBelow>100)rule(c,margin,end+64,108,theme.accent,3);
   }
   if(signature)text(signature,margin,height-100,metaFont,theme.muted,'left',full-280);
   if(number)text(number,WIDTH-margin,height-100,folio,theme.accent,'right',240);
  },
  divider(c,theme,y,margin,full){
   rule(c,margin,y,full,theme.rule);
   diamond(c,WIDTH/2,y,11,theme.accent);
  },
  section(c,theme,num,x,center,indent,label,text){
   text(num,x,center,label,theme.accent,'left',indent*.44);
   rule(c,x+indent*.5,center-1,indent*.28,theme.accent,2);
  },
  sample(c,theme){
   rule(c,116,116,1368,theme.ink,8);rule(c,116,138,1368,theme.rule,5);
   rule(c,116,696,1368,theme.ink,8);seal(c,1270,500,140,theme.accent);
  }
 },
 atelier:{
  backdrop(c,theme,h){
   gallery(c,92,88,84,theme.accent);
   rule(c,theme.margin,132,WIDTH-theme.margin-theme.right,theme.ink,3);
   rule(c,theme.margin,h-155,WIDTH-theme.margin-theme.right,theme.rule);
  },
  header({c,theme,height,margin,full,annotationLabel,short,first,signature,number,metaFont,label,text}){
   if(annotationLabel)text(annotationLabel,margin,88,metaFont,theme.ink);
   if(short)text('“',88,first.y+38,'700 172px '+sans,theme.accent);
   if(signature)text(signature,margin,height-102,metaFont,theme.ink,'left',full-268);
   if(number)text(number,WIDTH-theme.right,height-102,label,theme.accent,'right',240);
   for(let i=0;i<9;i++)rule(c,92+i*9,height-149,3,theme.accent,41);
  },
  divider(c,theme,y,margin){
   rule(c,margin,y-4,122,theme.accent,8);
  },
  section(c,theme,num,_x,center,_indent,label,text){
   text(num,92,center,label,theme.accent);
   rule(c,137,center,49,theme.accent,3);
  },
  sample(c,theme){
   gallery(c,100,90,146,theme.accent);rule(c,322,138,1148,theme.ink,12);
   rule(c,394,672,345,theme.accent,33);
  }
 },
 nocturne:{
  backdrop(c,theme,h){
   const gold=theme.accent;
   for(const sign of [-1,1]){
    const x=WIDTH/2+sign*116;
    rule(c,x,129,sign*446,theme.rule);
    diamond(c,x,129,9,gold);
    rule(c,x,h-154,sign*446,theme.rule);
   }
   goldSun(c,WIDTH/2,129,53,gold);
   diamond(c,WIDTH/2,h-154,14,gold);
   for(const dx of [-32,32])diamond(c,WIDTH/2+dx,h-154,6,gold);
  },
  header({theme,height,margin,full,annotationLabel,signature,number,metaFont,folio,text}){
   if(annotationLabel)text(annotationLabel,margin,129,metaFont,theme.accent);
   if(signature)text(signature,WIDTH/2,height-100,metaFont,theme.muted,'center',full-336);
   if(number)text(number,WIDTH-margin,height-100,folio,theme.accent,'right',160);
  },
  divider(c,theme,y){
   for(const sign of [-1,1])rule(c,WIDTH/2+sign*28,y,sign*154,theme.rule);
   diamond(c,WIDTH/2,y,10,theme.accent);
  },
  section(c,theme,num,x,center,indent,label,text){
   diamond(c,x+10,center,12,theme.accent);
   text(num,x+26,center,label,theme.accent,'left',indent-32);
  },
  sample(c,theme){
   goldSun(c,800,164,93,theme.accent);
   rule(c,340,666,920,theme.rule,7);diamond(c,800,666,32,theme.accent);
  }
 },
 softlight:{
  backdrop(c,theme,h){
   silk(c,h);
   bloom(c,theme.margin+40,130,43,theme.accent);
  },
  header({theme,height,margin,full,annotationLabel,signature,number,metaFont,label,text}){
   text(annotationLabel||'F L O R A',margin+110,130,annotationLabel?metaFont:label,theme.accent);
   if(number)text(number,WIDTH-margin,130,label,theme.accent,'right',240);
   if(signature)text(signature,margin,height-128,metaFont,theme.ink,'left',full);
  },
  divider(c,theme,y,margin){
   const fade=c.createLinearGradient(margin,0,margin+330,0);
   fade.addColorStop(0,theme.accent);fade.addColorStop(1,alphaColor(theme.accent,0));
   c.fillStyle=fade;c.fillRect(margin,y,330,2);
  },
  sample(c,theme){
   silk(c,800);bloom(c,1270,247,178,theme.accent);
  }
 },
 stationery:{
  backdrop(c,theme,h){
   const {margin}=theme;
   c.save();
   c.shadowColor='rgba(119,58,25,.15)';c.shadowBlur=42;c.shadowOffsetY=15;
   c.fillStyle=theme.sheetBg??theme.paper;c.fillRect(64,58,WIDTH-128,h-116);
   c.restore();
   c.strokeStyle=theme.sheetBorder??theme.rule;c.lineWidth=2;c.strokeRect(64,58,WIDTH-128,h-116);
   branch(c,WIDTH-128,h-113,272,3.66,theme.accent);
   for(let x=margin;x<WIDTH-margin;x+=16)rule(c,x,201,6,theme.rule);
  },
  header({theme,height,margin,full,annotationLabel,signature,number,metaFont,folio,text}){
   text(annotationLabel||'日  常  手  笺',margin,142,'30px '+serif,theme.accent);
   if(number)text(number,WIDTH-margin,142,folio,theme.accent,'right',216);
   if(signature)text('—   '+signature,margin,height-159,metaFont,theme.quoteInk,'left',full-270);
  },
  divider(c,theme,y){
   branch(c,WIDTH/2-50,y+14,100,-.1,theme.accent);
  },
  section(c,theme,num,x,center,indent,label,text){
   text(num,x,center,label,theme.accent,'left',indent-18);
   diamond(c,x+indent*.63,center,7,theme.accent);
  },
  sample(c,theme){
   c.fillStyle=theme.sheetBg??theme.paper;c.fillRect(64,60,1472,680);
   branch(c,1550,698,510,4.05,theme.accent);
  }
 },
 twilight:{
  backdrop(c,_theme,h,end){
   nightfall(c,h,Math.min(h*.42,h-end-15));
  },
  header({theme,height,margin,full,annotationLabel,signature,number,metaFont,folio,text}){
   if(annotationLabel)text(annotationLabel,margin,122,metaFont,theme.ink);
   if(number)text(number,WIDTH-152,122,folio,theme.ink,'right',220);
   if(signature)text(signature,margin,height-100,metaFont,theme.ink,'left',full*.72);
  },
  divider(c,theme,y,margin){
   star(c,margin+12,y,16,theme.accent);rule(c,margin+49,y,264,theme.rule);
  },
  sample(c){
   nightfall(c,800,490);
  }
 }
};

export function specimen(c:CanvasRenderingContext2D,theme:Theme){
 c.save();
 if((theme.chrome==='obsidian'||theme.chrome==='workbench')&&c.canvas.width/Math.max(1,c.canvas.height)>2.2){
  const W=1440,H=540;
  c.scale(c.canvas.width/W,c.canvas.height/H);
  drawBackdropSpec(c,theme.backdrop,W,H);
  rounded(c,20,20,W-40,H-40,36);
  c.strokeStyle=theme.surfaceBorder;
  c.lineWidth=5;
  c.stroke();
  rounded(c,72,118,22,304,11);
  c.fillStyle=theme.accent;
  c.fill();
  c.textAlign='left';
  c.textBaseline='middle';
  c.font=theme.titleWeight+' 118px '+theme.display;
  c.fillStyle=theme.ink;
  c.fillText(theme.name,132,226,960);
  c.font='500 62px '+sans;
  c.fillStyle=theme.muted;
  const sub=theme.chrome==='obsidian'
   ?(theme.dark?'当前深色 · 同步配色':'当前浅色 · 同步配色')
   :(theme.dark?'内置深色纸页':'内置浅色纸页');
  c.fillText(sub,134,358,940);
  const swatchY=212,swatchSize=116,gap=24,rightX=W-76;
  const swatches=[theme.wash,theme.accent];
  swatches.forEach((fill,idx)=>{
   const sx=rightX-(swatches.length-idx)*swatchSize-(swatches.length-1-idx)*gap;
   rounded(c,sx,swatchY,swatchSize,swatchSize,28);
   c.fillStyle=fill;
   c.fill();
   c.strokeStyle=theme.surfaceBorder;
   c.lineWidth=5;
   c.stroke();
  });
  c.restore();
  return;
 }
 c.scale(c.canvas.width/WIDTH,c.canvas.height/800);
 drawBackdropSpec(c,theme.backdrop,WIDTH,800);
 chromeRenderers[theme.chrome].sample(c,theme);
 const center=theme.centerTitle??false;
 c.textAlign=center?'center':'left';c.textBaseline='middle';
 c.font=theme.titleWeight+' 218px '+theme.display;
 c.fillStyle=theme.ink;
 c.fillText(theme.name,center?800:(theme.chrome==='obsidian'||theme.chrome==='workbench')?184:theme.margin,center?442:theme.chrome==='twilight'?310:402,1100);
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
   const r=theme.frosted?18:0;
   rounded(c,x,top,width,h,r);c.fillStyle=theme.wash;c.fill();
   if(theme.frosted){
    const edge=c.createLinearGradient(0,top,0,bottom);
    edge.addColorStop(0,theme.surfaceBorder);
    edge.addColorStop(1,'rgba(255,255,255,0)');
    c.strokeStyle=edge;c.lineWidth=1.5;c.stroke();
    if(theme.quoteStyle==='inset-bar'){
     c.textAlign='left';c.font='96px Georgia,serif';c.fillStyle=theme.accent;c.fillText('“',x+14,top+57);
    }else if(theme.quoteStyle==='bar'){
     rounded(c,x+14,top+16,4,h-32,2);
     c.fillStyle=theme.accent;c.fill();
    }
   }else if(theme.quoteStyle==='rules'){
    c.fillStyle=theme.rule;c.fillRect(x,top,width,1.5);c.fillRect(x,bottom-1.5,width,1.5);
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
 const end=Math.max(...page.rows.map(row=>row.y+row.height));
 drawBackdropSpec(c,theme.backdrop,WIDTH,height);
 renderer.backdrop(c,theme,height,end);
 drawTexture(c,theme.texture,height);
 if(options.watermark!==false)drawWatermark(c,theme,height);
 c.textBaseline='middle';
 const signature=author.trim();
 const number=pages.length>1?[index+1,pages.length].map(n=>String(n).padStart(2,'0')).join(' / '):'';
 const metaFont='500 28px '+(theme.metaSerif?serif:sans);
 const label='600 23px '+sans;
 const folio='500 26px '+serif;
 const roomBelow=height-theme.bottomPad-end;
 const short=page.aphorism;
 const vertical=page.vertical&&pages.length===1&&page.rows.flatMap(r=>r.runs);
 const upright=!!(vertical&&vertical.length>0&&vertical.length<=18&&vertical.every(g=>/^[\u3400-\u9fff，。！？、；：]$/.test(g.text)));
 const annotationLabel=page.headerLabel??(page.annotation?'批   注':'');
 renderer.header({c,theme,height,margin,full,annotationLabel,first,end,roomBelow,short,upright,signature,number,metaFont,label,folio,text});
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
  if(kind==='metrics'&&row.metrics?.length){
   const items=row.metrics.slice(0,8);
   const cols=Math.min(4,items.length);
   const rowCount=Math.ceil(items.length/cols);
   const gap=18;
   const cardW=(width-gap*(cols-1))/cols;
   const cardH=(h-gap*(rowCount-1))/rowCount;
   items.forEach((metric,idx)=>{
    const rIdx=Math.floor(idx/cols);
    const cIdx=idx%cols;
    const cx=x+cIdx*(cardW+gap);
    const cy=y+rIdx*(cardH+gap);
    const rad=theme.chrome==='atelier'?6:14;
    rounded(c,cx,cy,cardW,cardH,rad);
    c.fillStyle=theme.wash;c.fill();
    c.strokeStyle=theme.surfaceBorder;c.lineWidth=1.5;c.stroke();
    const padX=22;
    const innerW=Math.max(40,cardW-padX*2);
    text(metric.label,cx+padX,cy+cardH*(metric.sub?0.24:0.29),'500 22px '+sans,theme.muted,'left',innerW);
    text(metric.value,cx+padX,cy+cardH*(metric.sub?0.56:0.64),'700 44px '+theme.display,theme.accent,'left',innerW);
    if(metric.sub)text(metric.sub,cx+padX,cy+cardH*0.81,'400 19px '+sans,theme.muted,'left',innerW);
   });
   continue;
  }
  if(kind==='visual'&&row.visual){
   const vis=row.visual;
   const capSpace=vis.caption?42:0;
   if(vis.caption)text(vis.caption,x,y+16,'600 22px '+sans,theme.muted,'left',width);
   const areaY=y+capSpace;
   const areaH=Math.max(40,h-capSpace);
   if(vis.kind==='heatmap'){
    const cols=Math.max(1,vis.columns);
    const rowCount=Math.max(1,Math.ceil(vis.cells.length/cols));
    const cellGap=6;
    const maxByW=Math.floor((width-(cols-1)*cellGap)/cols);
    const maxByH=Math.floor((areaH-16-(rowCount-1)*cellGap)/rowCount);
    const cellSize=Math.max(8,Math.min(34,maxByW,maxByH));
    const gridW=cols*cellSize+(cols-1)*cellGap;
    const gridH=rowCount*cellSize+(rowCount-1)*cellGap;
    const startX=x+(width-gridW)/2;
    const startY=areaY+(areaH-gridH)/2;
    const rad=Math.max(3,Math.round(cellSize*0.22));
    const alphas=[0,0.24,0.48,0.74,1];
    vis.cells.forEach((cell,idx)=>{
     if(cell.pad)return;
     const rIdx=Math.floor(idx/cols);
     const cIdx=idx%cols;
     const cx=startX+cIdx*(cellSize+cellGap);
     const cy=startY+rIdx*(cellSize+cellGap);
     rounded(c,cx,cy,cellSize,cellSize,rad);
     if(cell.future){
      c.save();
      if(typeof c.setLineDash==='function')c.setLineDash([4,4]);
      c.strokeStyle=alphaColor(theme.rule,0.65);c.lineWidth=1.5;c.stroke();
      if(typeof c.setLineDash==='function')c.setLineDash([]);
      c.restore();
      return;
     }
     c.fillStyle=cell.level===0?theme.wash:alphaColor(theme.accent,alphas[cell.level]);
     c.fill();
    });
   }else if(vis.items.length){
    const count=vis.items.length;
    const maxVal=Math.max(1,...vis.items.map(item=>item.value));
    const showValues=count<=12;
    const topPad=showValues?32:12;
    const labelSpace=34;
    const barAreaH=Math.max(24,areaH-topPad-labelSpace);
    const baseY=areaY+topPad+barAreaH;
    const slotW=width/count;
    const barW=Math.max(10,Math.min(44,slotW*0.58));
    c.fillStyle=theme.rule;c.fillRect(x,baseY,width,1.5);
    vis.items.forEach((item,idx)=>{
     const cx=x+idx*slotW+slotW/2;
     const bx=cx-barW/2;
     const rad=Math.min(8,Math.round(barW/4));
     rounded(c,bx,areaY+topPad,barW,barAreaH,rad);
     c.fillStyle=theme.wash;c.fill();
     if(item.value>0){
      const fillH=Math.max(8,Math.round(item.value/maxVal*barAreaH));
      rounded(c,bx,baseY-fillH,barW,fillH,rad);
      c.fillStyle=alphaColor(theme.accent,0.85);c.fill();
      if(showValues)text(String(item.value),cx,baseY-fillH-16,'600 18px '+sans,theme.muted,'center',slotW);
     }
     if(item.label)text(item.label,cx,baseY+20,'500 19px '+sans,theme.muted,'center',slotW+4);
    });
   }
   continue;
  }
  const heading=kind==='heading',title=kind==='title',quote=kind==='quote';
  const tag=row.section;
  const center=middle+((row.first?inset:0)-(row.last?inset:0))/2;
  if(tag)renderer.section?.(c,theme,String(tag).padStart(2,'0'),x,center,indent,label,text);
  if(row.bullet)drawBullet(c,row.bullet,x+inset,center,size,theme);
  const capacity=width-indent-2*inset;
  const length=runs.reduce((n,g)=>n+g.width,0);
  const centered=!row.bullet&&!indent&&(page.aphorism&&theme.centerAphorism||title&&theme.centerTitle||quote&&theme.centerQuote);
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
 const prefix='data:image/png;base64,';
 if(!encoded.startsWith(prefix))throw Error('无法编码图片');
 const data=encoded.slice(prefix.length);
 const array=Uint8Array as typeof Uint8Array&{fromBase64?:(value:string)=>Uint8Array<ArrayBuffer>};
 if(array.fromBase64)return new Blob([array.fromBase64(data)],{type:'image/png'});
 const raw=atob(data);
 const bytes=new Uint8Array(raw.length);
 for(let i=0;i<bytes.length;i++)bytes[i]=raw.charCodeAt(i);
 return new Blob([bytes],{type:'image/png'});
}

export const themes=[
 {id:'mist',name:'远山',paper:'#f6f3e9',ink:'#172f2e',body:'#304642',accent:'#b6442b',marker:'#f7dba5',face:'"Kaiti SC","KaiTi","STKaiti","Songti SC",serif'},
 {id:'sea',name:'海风',paper:'#fff8eb',ink:'#143d60',body:'#20445a',accent:'#bf4b2b',marker:'#ffda87',face:'"Songti SC","SimSun",serif'},
 {id:'night',name:'星野',paper:'#101931',ink:'#ffefca',body:'#dbe2f2',accent:'#eec480',marker:'#46507b',face:'Georgia,"Songti SC","SimSun",serif'},
 {id:'bloom',name:'花信',paper:'#fff1ea',ink:'#6f263d',body:'#532f36',accent:'#bd3e4d',marker:'#ffc9bb',face:'"Kaiti SC","KaiTi","STKaiti",serif'},
 {id:'print',name:'蓝调',paper:'#f7f7f2',ink:'#163bcc',body:'#142348',accent:'#173bc6',marker:'#e3f477',face:'Arial,"PingFang SC","Microsoft YaHei",sans-serif'}
] as const;
export type Theme=typeof themes[number];
type Brush=CanvasRenderingContext2D;

function noise(seed:number){
 return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
}

export function illustrate(c:Brush,theme:Theme,h:number){
 const rand=noise(71);
 const scale=h/400;
 c.save();
 c.beginPath();c.rect(0,0,1080,h);c.clip();
 c.scale(1,scale);
 function disk(x:number,y:number,r:number,color:string){
  c.fillStyle=color;c.beginPath();c.ellipse(x,y,r*Math.min(1,scale),r/Math.max(1,scale),0,0,Math.PI*2);c.fill();
 }
 function path(d:string,color:string,width=0){
  if(width){c.strokeStyle=color;c.lineWidth=width;c.stroke(new Path2D(d));}
  else{c.fillStyle=color;c.fill(new Path2D(d));}
 }
 function sky(...colors:string[]){
  const g=c.createLinearGradient(0,0,0,400);
  colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
  c.fillStyle=g;c.fillRect(0,0,1080,400);
 }
 function flock(x:number,y:number,color:string){
  for(const [dx,dy,r] of [[0,0,1],[58,-31,.65],[-63,-12,.52],[99,-16,.42],[-101,13,.32]]){
   c.save();c.translate(x+dx,y+dy);c.scale(r,r);c.rotate(-.13);
   path('M-28 -12 Q-10 -10 0 1 Q9 -9 28 -10 Q11 -5 0 7 Q-13 -6 -28 -12',color);c.restore();
  }
 }
 switch(theme.id){
  case 'mist':{
   sky('#cbdcd1','#f8e7ce',theme.paper);
   disk(768,136,76,'#da5b39');
   for(let i=0;i<18;i++){
    c.fillStyle='#fff6dc42';c.fillRect(rand()*1000,80+rand()*146,60+rand()*280,rand()*3);
   }
   const ranges=['#92aca0','#6d9387','#376964','#1b4747','#143c3b'];
   ranges.forEach((color,i)=>{
    const g=c.createLinearGradient(0,110+i*47,0,365+i*18);g.addColorStop(0,color);g.addColorStop(1,theme.paper);
    c.fillStyle=g;c.beginPath();c.moveTo(0,420);
    let jitter=0;
    for(let x=0;x<=1080;x+=2){
     jitter=jitter*.91+(rand()-.5)*5;
     const y=155+i*48+Math.sin(x*.008+i*2.1)*42+Math.sin(x*.021+i)*12+Math.cos(x*.054+i)*5+jitter;
     c.lineTo(x,y+Math.sin(Math.PI*x/1080)*i*19);
    }
    c.lineTo(1080,420);c.fill();
   });
   const mist=c.createLinearGradient(0,326,0,400);
   mist.addColorStop(0,theme.paper+'00');mist.addColorStop(1,theme.paper);
   c.fillStyle=mist;c.fillRect(0,326,1080,74);
   flock(433,105,'#213e3e');
   break;
  }
  case 'sea':{
   sky('#79c6d9','#ffe0ae','#fff0c9');
   disk(326,182,115,'#fff6cf');
   path('M0 191 Q110 190 165 179 Q192 142 242 168 Q256 178 342 181 L0 202 M540 118 Q630 105 705 106 Q755 69 816 96 L958 101Z','#fff7e7b8');
   path('M0 244 L1080 237 V400 H0Z','#3c99b1');
   for(let i=0;i<185;i++){
    const y=242+rand()*158,x=i<70?310+(rand()-.5)*(y-170)*1.6:rand()*1080;
    c.fillStyle=i<70?'#ffe8b3':'#a2dcd4';c.fillRect(x,y,rand()*68+5,rand()*4);
   }
   path('M0 340 Q200 311 378 350 T759 333 L1080 290 V400 H0Z','#166188');
   path('M0 399 Q225 349 480 395 T1080 331 V401 H0Z','#143e62');
   path('M600 322 L730 271 L777 266 L900 240 L986 194 L1080 180 V400 H952Z','#123e58');
   path('M620 315 L736 260 L909 229 L1080 148 V201 L891 252Z','#718c67');
   path('M790 249 L805 104 H846 L858 239Z','#fff3d4');
   path('M835 110 L846 108 L858 239 L843 242Z','#e7b68b');
   path('M800 155 H850 L853 185 H797Z M789 83 L825 53 L859 83Z','#ca4832');
   path('M793 110 H857 V118 H793Z M802 82 H849 V109 H802Z M818 209 H831 V245 H818Z','#163c57');
   path('M811 89 H840 V103 H811Z','#ffe294');
   flock(552,124,'#143e62');
   break;
  }
  case 'night':{
   sky('#0c1436','#343d79','#9d7fad','#ffc58d');
   for(let i=0;i<204;i++)disk(rand()*1080,rand()*310,rand()*2.3+.6,'#fff5d6bb');
   for(const [x,y,r] of [[146,136,14],[358,82,10],[436,182,18],[902,117,13],[636,234,8]]){
    c.save();c.translate(x,y);c.scale(r,r);path('M0 -1 Q.08 -.08 .72 0 Q.08 .08 0 1 Q-.08 .08 -.72 0 Q-.08 -.08 0 -1','#ffe9b7');c.restore();
   }
   path('M146 136 L358 82 L436 182 L636 234','#fff7e261',1.5);
   c.save();c.translate(729,144);c.scale(Math.min(1,scale),1/Math.max(1,scale));
   path('M24 -80 A84 84 0 1 0 81 22 A70 70 0 0 1 24 -80','#ffedbb');c.restore();
   path('M0 215 L82 245 L178 211 L297 269 L373 243 L518 312 L748 239 L820 270 L933 215 L1080 268 V400 H0Z','#4e4574');
   path('M0 240 Q231 244 531 358 Q765 284 1080 221 V410 H0Z','#262950');
   for(let i=0;i<210;i++){
    const x=rand()*1080,y=300+Math.sin(x*.003)*100,r=rand()*108+14;
    c.save();c.translate(x,y);c.scale(r/100,r/100);path('M0 -100 L-10 -64 L-5 -68 L-19 -38 L-11 -42 L-25 0 H25 L11 -42 L19 -38 L5 -68 L10 -64Z',theme.paper);c.restore();
   }
   path('M0 291 Q520 480 1080 290 V410 H0Z',theme.paper);
   break;
  }
  case 'bloom':{
   sky('#f6c8c2','#ffded0',theme.paper);
   disk(540,186,160,'#ffefd1');
   for(const flip of [false,true]){
    c.save();if(flip){c.translate(1080,-59);c.scale(-1,1);}
    path('M-20 375 Q160 54 501 153 M133 194 Q230 175 310 40 M253 148 Q382 168 433 282','#3a644f',5);
    for(const [x,y,a] of [[52,260,-1.7],[157,180,-2],[224,143,2],[276,99,-1.4],[340,165,.26],[400,227,1.65],[423,142,-.6],[141,193,.56]]){
     c.save();c.translate(x,y);c.rotate(a);path('M0 0 Q60 -59 142 -3 Q50 53 0 0',rand()>.45?'#32594c':'#658263');path('M0 0 L116 -4','#e2c5a4',2);c.restore();
    }
    for(const [x,y,r] of [[92,204,67],[293,101,54],[355,236,76],[198,304,33],[480,144,42]]){
     c.save();c.translate(x,y);const size=r/80*Math.min(1,scale);c.scale(size,size/scale);c.rotate(rand()*5);
     for(let j=0;j<8;j++){c.rotate(Math.PI/4);path('M0 12 C-57 -54 -18 -97 0 -77 C34 -99 39 -28 0 12',r>60?'#c84150':'#fff8df');}
     c.fillStyle='#772639';c.beginPath();c.arc(0,0,22,0,Math.PI*2);c.fill();
     for(let j=0;j<15;j++){c.rotate(.42);c.fillStyle='#ffcd67';c.beginPath();c.arc(0,23+rand()*8,4,0,Math.PI*2);c.fill();}
     c.restore();
    }
    c.restore();
   }
   break;
  }
  case 'print':{
   sky('#eaeefb','#ebecfb');
   for(let x=0;x<1080;x+=45)path('M'+x+' 0v400','#ced5f0',2);
   for(let y=0;y<400;y+=45)path('M0 '+y+'h1080','#ced5f0',2);
   disk(820,159,145,'#ff552e');
   path('M0 45 Q168 45 220 222 T501 251 T838 265 L1080 0 V400 H0Z','#193ad2');
   for(let i=0;i<15;i++){
    c.save();c.translate(0,i*15);path('M-10 100 C250 43 224 380 515 167 S790 404 1100 95','#f4f7ff',3);c.restore();
   }
   c.save();c.translate(366,119);c.scale(Math.min(1,scale),1/Math.max(1,scale));c.rotate(.26);
   for(let i=0;i<10;i++){c.rotate(Math.PI/10);c.fillStyle='#e1f55a';c.fillRect(-11,-98,22,196);}
   c.restore();
  }
 }
 c.restore();
}

export function paperTexture(c:Brush,height:number){
 const tile=c.canvas.ownerDocument.createElement('canvas');
 tile.width=tile.height=148;
 const brush=tile.getContext('2d')!,data=brush.createImageData(148,148),rand=noise(193);
 for(let i=0;i<data.data.length;i+=4){
  const v=rand()>.5?255:0;
  data.data.set([v,v,v,Math.floor(rand()*12)],i);
 }
 brush.putImageData(data,0,0);
 c.fillStyle=c.createPattern(tile,'repeat')!;c.fillRect(0,0,1080,height);
}

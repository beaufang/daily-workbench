import { alphaColor } from './effects';
import { WIDTH } from './layout';

type Brush=CanvasRenderingContext2D;

function randomStream(seed:number){
 return ()=>{
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return seed/4294967296;
 };
}

function disc(c:Brush,x:number,y:number,r:number,fill:string|CanvasGradient){
 c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fillStyle=fill;c.fill();
}

export function star(c:Brush,x:number,y:number,r:number,color:string){
 c.beginPath();c.moveTo(x,y-r);
 c.quadraticCurveTo(x,y,x+r*.72,y);
 c.quadraticCurveTo(x,y,x,y+r);
 c.quadraticCurveTo(x,y,x-r*.72,y);
 c.quadraticCurveTo(x,y,x,y-r);
 c.fillStyle=color;c.fill();
}

export function goldSun(c:Brush,x:number,y:number,r:number,ink:string){
 c.save();c.translate(x,y);
 c.strokeStyle=ink;c.lineWidth=r*.024;
 for(let i=0;i<72;i++){
  const a=i*Math.PI/36;
  const outer=r*(i%6===0?1.42:i%2===0?1.18:1.04);
  c.beginPath();c.moveTo(Math.cos(a)*r*.76,Math.sin(a)*r*.76);
  c.lineTo(Math.cos(a)*outer,Math.sin(a)*outer);c.stroke();
 }
 c.beginPath();c.arc(0,0,r*.63,0,Math.PI*2);c.stroke();
 star(c,0,0,r*.51,ink);
 c.restore();
}

export function gallery(c:Brush,x:number,y:number,size:number,ink:string){
 c.save();c.translate(x,y);c.scale(size/100,size/100);
 for(let i=0;i<3;i++){
  c.fillStyle=alphaColor(ink,1-i*.24);
  c.beginPath();c.moveTo(i*34,25);c.lineTo(i*34+28,0);
  c.lineTo(i*34+28,75);c.lineTo(i*34,100);c.fill();
 }
 c.restore();
}

export function branch(c:Brush,x:number,y:number,size:number,angle:number,ink:string){
 c.save();c.translate(x,y);c.rotate(angle);c.scale(size/300,size/300);
 c.strokeStyle=ink;c.lineWidth=2.3;
 c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(91,-50,262,-45);c.stroke();
 for(const [px,py,a,length] of [[29,-14,-1.1,72],[55,-24,.36,81],[93,-32,-.94,83],[122,-38,.44,90],[158,-42,-.67,85],[190,-44,.49,66],[223,-45,-.36,78]]){
  c.save();c.translate(px,py);c.rotate(a);
  c.beginPath();c.moveTo(0,0);
  c.quadraticCurveTo(length*.48,-length*.29,length,0);
  c.quadraticCurveTo(length*.44,length*.21,0,0);
  c.fillStyle=alphaColor(ink,.18);c.fill();c.lineWidth=1.8;c.stroke();
  c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(length*.33,-length*.06,length*.8,-1);c.lineWidth=1.2;c.stroke();
  c.restore();
 }
 c.restore();
}

export function silk(c:Brush,h:number){
 c.save();c.scale(WIDTH,h);
 for(const [x,y,k,strength] of [[.16,1.04,.86,.36],[.28,1.11,.76,.23],[-.16,.81,.98,.28],[.48,1.1,.77,.34]]){
  const shine=c.createLinearGradient(x,y,k,.16);
  shine.addColorStop(0,'rgba(255,255,255,0)');
  shine.addColorStop(.32,alphaColor('#ffffff',strength));
  shine.addColorStop(.76,alphaColor('#ffffff',strength*.5));
  shine.addColorStop(1,'rgba(255,255,255,0)');
  c.beginPath();c.moveTo(x,y);
  c.bezierCurveTo(x+.58,y-.28,k-.19,.24,1.25,.12);
  c.bezierCurveTo(k-.22,.44,x+.76,y-.25,x,y);
  c.fillStyle=shine;c.fill();
 }
 for(let i=0;i<22;i++){
  const t=i/21;
  c.beginPath();c.moveTo(.22+t*.35,1.1);
  c.bezierCurveTo(.83,.82-t*.1,.68,.56+t*.34,1.1,.42+t*.13);
  c.strokeStyle=alphaColor('#ffffff',.26-t*.18);c.lineWidth=.00064;c.stroke();
 }
 c.restore();
}

export function bloom(c:Brush,x:number,y:number,r:number,color:string){
 c.save();c.translate(x,y);c.scale(r,r);
 c.strokeStyle=color;c.lineWidth=.038;
 for(let i=0;i<8;i++){
  c.rotate(Math.PI/4);
  c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(-.52,-.94,0,-1);
  c.quadraticCurveTo(.52,-.94,0,0);c.stroke();
 }
 c.restore();
}

export function nightfall(c:Brush,h:number,depth:number){
 const random=randomStream(79);
 const horizon=h-depth*.36;
 const dusk=c.createLinearGradient(0,h-depth*1.46,0,h);
 for(const [stop,color] of [[0,'#78539100'],[.34,'#754f8580'],[.53,'#c27189b8'],[.68,'#ffb889'],[.79,'#645475'],[1,'#10162d']] as const)dusk.addColorStop(stop,color);
 c.fillStyle=dusk;c.fillRect(0,h-depth*1.46,WIDTH,depth*1.46);
 for(let i=0;i<172;i++){
  const x=random()*WIDTH,y=random()*(h-depth*.8);
  const bright=y<200||x>1420||x<116;
  disc(c,x,y,(bright?2.2:1.3)*random()+.5,alphaColor('#ffffff',random()*(bright?.84:.24)));
 }
 const mx=WIDTH*.74,my=h-depth*.84,mr=Math.min(70,depth*.105);
 const glow=c.createRadialGradient(mx,my,0,mx,my,mr*5);
 glow.addColorStop(0,'rgba(255,216,186,.78)');glow.addColorStop(.35,'rgba(255,168,148,.25)');glow.addColorStop(1,'rgba(255,178,162,0)');
 disc(c,mx,my,mr*5,glow);disc(c,mx,my,mr,'#ffead1');
 const lake=c.createLinearGradient(0,horizon,0,h);
 lake.addColorStop(0,'#cd8996');lake.addColorStop(.28,'#635780');
 lake.addColorStop(.68,'#2f3259');lake.addColorStop(1,'#13162e');
 c.fillStyle=lake;c.fillRect(0,horizon,WIDTH,h-horizon);
 for(let i=0;i<700;i++){
  const t=random(),length=random()*(18+145*t);
  c.fillStyle=alphaColor(i%2?'#f2b9bc':'#0c1234',random()*.13);
  c.fillRect(random()*WIDTH,horizon+t*depth*.36,length,random()*2+.5);
 }
 for(let i=0;i<128;i++){
  const t=random(),w=(1-t)*random()*mr*1.56;
  c.fillStyle=alphaColor('#ffdec0',(.08+random()*.62)*(1-t));
  c.fillRect(mx-w*.5+(random()-.5)*mr*(.6+t),horizon+t*depth*.32,w,1+random()*2);
 }
 const ridges=['#846484','#55496e','#343457','#151e39'];
 ridges.forEach((ink,i)=>{
  c.beginPath();
  const water=horizon+i*depth*.074;
  const bank=(t:number)=>water-depth*(i*.045)*Math.exp(-((t-.74)**2)/(.012+i*.029));
  const start=i*.051;
  for(let x=0;x<=WIDTH;x+=2){
   const t=x/WIDTH;
   let slope=.15*Math.cos(t*6+i*1.32)+.15;
   for(let j=1;j<8;j++)slope+=Math.sin(t*9*2**j+i*6.2+j*12.6)*.125/1.76**j;
   const shore=Math.min(1,Math.max(0,(Math.abs(t-.74)-start)*(i%2?3.6:2.4)));
   const y=bank(t)-depth*((i===0?.04:0)+(.12+slope)*shore*(1-i*.08));
   c.lineTo(x,Math.max(h-depth*.96,y));
  }
  for(let x=WIDTH;x>=0;x-=2){
   const t=x/WIDTH;
   const gap=Math.abs(t-.74);
   const edge=bank(t)+depth*Math.max(0,gap-start)*.14;
   c.lineTo(x,Math.min(water,edge));
  }
  const shade=c.createLinearGradient(0,horizon-depth*.26,0,h);
  shade.addColorStop(0,ink);shade.addColorStop(1,i===3?'#0d1228':ink);
  c.fillStyle=shade;c.fill();
 });
 for(let i=0;i<4;i++)star(c,[122,328,1270,1465][i],[136,87,103,211][i],i===2?14:8,'#ffebdd');
}

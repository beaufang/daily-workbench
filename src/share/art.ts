export const sans='"Inter","Segoe UI Variable",-apple-system,"PingFang SC","Noto Sans SC","HarmonyOS Sans SC","Microsoft YaHei UI",sans-serif';
export const serif='"Georgia","Source Serif 4","Noto Serif SC","Songti SC","Source Han Serif SC","STSong","SimSun",serif';
export const kai='"Kaiti SC","LXGW WenKai","KaiTi","STKaiti",'+serif;
export const mono='"Cascadia Code","JetBrains Mono","SF Mono","Menlo","Consolas",monospace';

export type ThemeId='lumen'|'editorial'|'nocturne'|'atelier'|'stationery';

export type Theme={
 id:ThemeId;
 name:string;
 paper:string;
 card:string;
 ink:string;
 muted:string;
 accent:string;
 wash:string;
 markBg:string;
 codeBg:string;
 rule:string;
 face:string;
 display:string;
 emphasis:string;
 titleWeight:string;
 columns:1|2;
 center:boolean;
 margin:number;
 top:number;
 bottomPad:number;
 dark:boolean;
};

export const themes:readonly Theme[]=[
 {
  id:'lumen',name:'光影',paper:'#e4e6e0',card:'#fdfcfa',ink:'#1e2520',muted:'#616e63',
  accent:'#48663b',wash:'#f2f5ef',markBg:'rgba(232,206,126,0.46)',codeBg:'#f1f3f2',
  rule:'rgba(34,44,36,0.09)',face:sans,display:sans,emphasis:sans,titleWeight:'700',
  columns:1,center:false,margin:168,top:248,bottomPad:214,dark:false
 },
 {
  id:'editorial',name:'刊页',paper:'#f6f2e9',card:'#f6f2e9',ink:'#1d1a17',muted:'#6f665c',
  accent:'#9c3525',wash:'#efe8dc',markBg:'rgba(156,53,37,0.14)',codeBg:'#ede6d8',
  rule:'rgba(29,26,23,0.18)',face:serif,display:serif,emphasis:kai,titleWeight:'600',
  columns:2,center:false,margin:132,top:156,bottomPad:168,dark:false
 },
 {
  id:'nocturne',name:'暗夜',paper:'#0c0e14',card:'#151923',ink:'#eaedf2',muted:'#8b95a7',
  accent:'#e2b87d',wash:'rgba(255,255,255,0.04)',markBg:'rgba(226,184,125,0.17)',codeBg:'#0b0e14',
  rule:'rgba(255,255,255,0.09)',face:sans,display:serif,emphasis:serif,titleWeight:'600',
  columns:1,center:false,margin:164,top:216,bottomPad:208,dark:true
 },
 {
  id:'atelier',name:'展签',paper:'#f1f0ea',card:'#f1f0ea',ink:'#16181d',muted:'#5f6570',
  accent:'#d94b26',wash:'#e6e4dc',markBg:'rgba(217,75,38,0.15)',codeBg:'#e6e4dc',
  rule:'rgba(22,24,29,0.18)',face:sans,display:sans,emphasis:sans,titleWeight:'800',
  columns:1,center:false,margin:132,top:218,bottomPad:196,dark:false
 },
 {
  id:'stationery',name:'手笺',paper:'#ebe4d6',card:'#fcf9f2',ink:'#2e251e',muted:'#7c6d5e',
  accent:'#b55d3b',wash:'#f4ecdf',markBg:'rgba(238,194,122,0.48)',codeBg:'#f3ece0',
  rule:'rgba(124,109,94,0.20)',face:serif,display:serif,emphasis:kai,titleWeight:'600',
  columns:1,center:false,margin:160,top:208,bottomPad:206,dark:false
 }
];

function roundRect(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number){
 c.beginPath();
 c.roundRect(x,y,w,h,r);
}

export function specimen(c:CanvasRenderingContext2D,theme:Theme){
 const w=180,h=180;
 c.clearRect(0,0,w,h);
 if(theme.id==='lumen'){
  const bg=c.createLinearGradient(0,0,w,h);
  bg.addColorStop(0,'#dce3db');bg.addColorStop(.52,'#ebe7df');bg.addColorStop(1,'#dcd4c8');
  c.fillStyle=bg;c.fillRect(0,0,w,h);
  c.save();
  c.shadowColor='rgba(28,36,30,0.18)';c.shadowBlur=16;c.shadowOffsetY=6;
  roundRect(c,18,18,144,144,14);c.fillStyle='#fdfcfa';c.fill();
  c.restore();
  c.strokeStyle='rgba(36,46,38,0.08)';c.lineWidth=1;roundRect(c,18,18,144,144,14);c.stroke();
  ['#48663b','#8ba380','#c8d3c2'].forEach((color,i)=>{
   c.fillStyle=color;c.beginPath();c.arc(34+i*11,34,2.8,0,Math.PI*2);c.fill();
  });
  c.fillStyle='rgba(34,44,36,0.1)';c.fillRect(30,46,120,1);
  c.fillStyle='#1e2520';roundRect(c,30,58,86,10,3);c.fill();
  c.fillStyle='rgba(30,37,32,0.34)';roundRect(c,30,78,118,5,2);c.fill();
  roundRect(c,30,90,104,5,2);c.fill();
  c.fillStyle='rgba(232,206,126,0.68)';roundRect(c,30,103,64,8,2);c.fill();
  c.fillStyle='#f1f4ee';roundRect(c,30,120,120,24,6);c.fill();
  c.fillStyle='#48663b';roundRect(c,36,125,3,14,1.5);c.fill();
  return;
 }
 if(theme.id==='editorial'){
  c.fillStyle='#f6f2e9';c.fillRect(0,0,w,h);
  c.fillStyle='#1d1a17';c.fillRect(18,20,144,3);
  c.fillStyle='rgba(29,26,23,0.45)';c.fillRect(18,26,144,1);
  c.fillStyle='#1d1a17';c.font='600 34px '+serif;c.textBaseline='middle';c.fillText('刊',22,60);
  c.fillStyle='#9c3525';c.font='34px '+kai;c.fillText('页',60,60);
  c.fillStyle='rgba(29,26,23,0.22)';c.fillRect(18,86,144,1);
  c.fillStyle='#9c3525';c.fillRect(85,84,10,5);
  c.fillStyle='rgba(29,26,23,0.42)';
  for(let i=0;i<5;i++){
   c.fillRect(18,100+i*10,64-(i===4?18:0),3.5);
   c.fillRect(98,100+i*10,64-(i===4?24:0),3.5);
  }
  c.fillStyle='rgba(29,26,23,0.18)';c.fillRect(90,98,1,52);
  c.fillStyle='rgba(29,26,23,0.45)';c.fillRect(18,158,144,1);
  c.fillStyle='#1d1a17';c.fillRect(18,162,144,2.5);
  return;
 }
 if(theme.id==='nocturne'){
  c.fillStyle='#0b0d13';c.fillRect(0,0,w,h);
  const glow=c.createRadialGradient(90,26,4,90,34,110);
  glow.addColorStop(0,'rgba(226,184,125,0.28)');glow.addColorStop(1,'rgba(226,184,125,0)');
  c.fillStyle=glow;c.fillRect(0,0,w,h);
  roundRect(c,18,18,144,144,13);c.fillStyle='#151a24';c.fill();
  const rim=c.createLinearGradient(0,18,0,162);
  rim.addColorStop(0,'rgba(232,196,142,0.48)');rim.addColorStop(1,'rgba(255,255,255,0.08)');
  c.strokeStyle=rim;c.lineWidth=1.2;roundRect(c,18,18,144,144,13);c.stroke();
  c.fillStyle='#e2b87d';roundRect(c,32,36,24,3,1.5);c.fill();
  c.fillStyle='#f3efe7';roundRect(c,32,52,92,10,3);c.fill();
  c.fillStyle='rgba(234,237,242,0.34)';roundRect(c,32,74,114,4.5,2);c.fill();
  roundRect(c,32,86,98,4.5,2);c.fill();
  c.fillStyle='rgba(226,184,125,0.18)';roundRect(c,32,102,116,28,6);c.fill();
  c.fillStyle='#e2b87d';roundRect(c,32,102,3,28,1.5);c.fill();
  c.fillStyle='rgba(226,184,125,0.72)';roundRect(c,43,113,74,5,2);c.fill();
  c.fillStyle='rgba(255,255,255,0.1)';c.fillRect(32,144,116,1);
  return;
 }
 if(theme.id==='atelier'){
  c.fillStyle='#f1f0ea';c.fillRect(0,0,w,h);
  c.strokeStyle='#16181d';c.lineWidth=1.8;c.strokeRect(15,15,150,150);
  c.fillStyle='#16181d';c.fillRect(15,39,150,1.4);c.fillRect(15,142,150,1.4);
  c.fillStyle='#d94b26';c.beginPath();c.arc(28,27,5.2,0,Math.PI*2);c.fill();
  c.strokeStyle='#16181d';c.lineWidth=1.4;c.beginPath();c.arc(38,27,5,0,Math.PI*2);c.stroke();
  c.fillStyle='#16181d';c.fillRect(26,52,96,12);
  c.fillStyle='#d94b26';c.fillRect(26,71,32,3.5);
  c.fillStyle='#16181d';c.fillRect(58,72.5,96,1.2);
  c.fillStyle='rgba(22,24,29,0.42)';c.fillRect(26,86,124,4.5);c.fillRect(26,97,104,4.5);
  c.fillStyle='#e4e2d9';c.fillRect(26,110,126,22);
  c.fillStyle='#d94b26';c.fillRect(26,110,4.5,22);
  c.fillStyle='#16181d';c.fillRect(132,151,18,4);
  c.fillStyle='#d94b26';c.fillRect(122,151,7,4);
  return;
 }
 c.fillStyle='#ebe4d6';c.fillRect(0,0,w,h);
 c.save();
 c.shadowColor='rgba(70,54,34,0.16)';c.shadowBlur=12;c.shadowOffsetY=4;
 roundRect(c,16,16,148,148,8);c.fillStyle='#fcf9f2';c.fill();
 c.restore();
 c.fillStyle='rgba(148,128,104,0.28)';
 for(let y=34;y<=146;y+=16)for(let x=30;x<=150;x+=16){
  c.beginPath();c.arc(x,y,1,0,Math.PI*2);c.fill();
 }
 c.fillStyle='#c47450';
 c.beginPath();c.moveTo(132,16);c.lineTo(148,16);c.lineTo(148,40);c.lineTo(140,34);c.lineTo(132,40);c.closePath();c.fill();
 c.fillStyle='#2e251e';roundRect(c,28,44,82,10,2);c.fill();
 c.fillStyle='rgba(46,37,30,0.36)';roundRect(c,28,66,116,4.5,2);c.fill();
 roundRect(c,28,78,104,4.5,2);c.fill();
 c.fillStyle='rgba(238,194,122,0.72)';roundRect(c,28,92,70,8,2);c.fill();
 c.fillStyle='#f3ebdd';roundRect(c,28,110,120,26,5);c.fill();
 c.fillStyle='#b55d3b';roundRect(c,28,110,3,26,1.5);c.fill();
}

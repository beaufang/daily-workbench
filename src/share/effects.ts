export type LinearBackdrop={
 kind:'linear';
 angle?:'vertical'|'diagonal';
 stops:readonly (readonly [number,string])[];
};

export type MeshSpot={
 x:number;
 y:number;
 rx:number;
 ry:number;
 color:string;
 alpha?:number;
 rotation?:number;
};

export type MeshBackdrop={
 kind:'mesh';
 base:readonly (readonly [number,string])[];
 angle?:'diagonal'|'vertical'|'horizontal';
 spots:readonly MeshSpot[];
 veil?:{color:string;alpha:number};
};

export type BackdropSpec=LinearBackdrop|MeshBackdrop;

export type TextureKind='none'|'paper'|'silk';

export type Palette={
 paper:string;
 ink:string;
 muted:string;
 accent:string;
 quoteInk:string;
 codeInk:string;
 wash:string;
 markBg:string;
 codeBg:string;
 rule:string;
 surfaceBorder:string;
 watermark:string;
 dark:boolean;
 sheetBg?:string;
 sheetBorder?:string;
 frosted?:boolean;
 backdrop:BackdropSpec;
 texture:TextureKind;
};

export type ShareEffect={
 id:string;
 name:string;
 palette?:Palette;
};

export function alphaColor(hex:string,alpha:number):string{
 const match=/^#([0-9a-f]{6})$/i.exec(hex);
 if(!match)return hex;
 const n=parseInt(match[1],16);
 const a=Math.round(Math.max(0,Math.min(1,alpha))*1000)/1000;
 return `rgba(${(n>>16)&255},${(n>>8)&255},${n&255},${a})`;
}

export const effects:readonly ShareEffect[]=[
 {id:'default',name:'默认'},
 {
  id:'glacier-rose',
  name:'霜玫',
  palette:{
   paper:'#f3f2f7',
   ink:'#1e2838',
   muted:'#53647a',
   accent:'#546e94',
   quoteInk:'#394b66',
   codeInk:'#273446',
   wash:'rgba(255,255,255,0.44)',
   markBg:'rgba(236,174,194,0.38)',
   codeBg:'rgba(255,255,255,0.54)',
   rule:'rgba(64,84,116,0.22)',
   surfaceBorder:'rgba(255,255,255,0.78)',
   sheetBg:'rgba(255,255,255,0.60)',
   sheetBorder:'rgba(255,255,255,0.84)',
   watermark:'rgba(30,40,56,0.38)',
   frosted:true,
   dark:false,
   texture:'silk',
   backdrop:{
    kind:'mesh',
    angle:'diagonal',
    base:[[0,'#fbf9fc'],[0.48,'#e8edf7'],[1,'#a9bdd8']],
    spots:[
     {x:0.92,y:0.08,rx:0.72,ry:0.48,color:'#f3d2db',alpha:0.92},
     {x:0.62,y:0.16,rx:0.56,ry:0.36,color:'#eed7e5',alpha:0.55},
     {x:0.06,y:0.52,rx:0.68,ry:0.62,color:'#fbf9fc',alpha:0.94},
     {x:0.52,y:0.74,rx:0.72,ry:0.50,color:'#b8cfe8',alpha:0.72},
     {x:0.96,y:0.96,rx:0.68,ry:0.56,color:'#6882a8',alpha:0.58}
    ]
   }
  }
 },
 {
  id:'apricot-linen',
  name:'杏纱',
  palette:{
   paper:'#faf1e8',
   ink:'#2d1f1b',
   muted:'#6e544b',
   accent:'#8f4f42',
   quoteInk:'#5c3c33',
   codeInk:'#3b2a24',
   wash:'rgba(255,252,247,0.44)',
   markBg:'rgba(239,174,132,0.38)',
   codeBg:'rgba(255,252,247,0.54)',
   rule:'rgba(110,80,70,0.22)',
   surfaceBorder:'rgba(255,252,247,0.78)',
   sheetBg:'rgba(255,252,247,0.60)',
   sheetBorder:'rgba(255,252,247,0.84)',
   watermark:'rgba(45,31,27,0.38)',
   frosted:true,
   dark:false,
   texture:'silk',
   backdrop:{
    kind:'mesh',
    angle:'diagonal',
    base:[[0,'#fdf6ee'],[0.46,'#f3dfd0'],[1,'#c89b8d']],
    spots:[
     {x:0.78,y:0.10,rx:0.78,ry:0.50,color:'#fad7b8',alpha:0.92},
     {x:0.06,y:0.66,rx:0.72,ry:0.66,color:'#fffbf5',alpha:0.95},
     {x:0.72,y:0.56,rx:0.66,ry:0.52,color:'#dfa594',alpha:0.64},
     {x:0.96,y:0.96,rx:0.68,ry:0.56,color:'#8f6a62',alpha:0.56}
    ]
   }
  }
 },
 {
  id:'mist-celadon',
  name:'青岚',
  palette:{
   paper:'#f1f5f2',
   ink:'#1b2b27',
   muted:'#4d655e',
   accent:'#376359',
   quoteInk:'#2f4f48',
   codeInk:'#233833',
   wash:'rgba(255,255,255,0.44)',
   markBg:'rgba(150,198,180,0.38)',
   codeBg:'rgba(255,255,255,0.54)',
   rule:'rgba(55,99,89,0.22)',
   surfaceBorder:'rgba(255,255,255,0.78)',
   sheetBg:'rgba(255,255,255,0.60)',
   sheetBorder:'rgba(255,255,255,0.84)',
   watermark:'rgba(27,43,39,0.38)',
   frosted:true,
   dark:false,
   texture:'silk',
   backdrop:{
    kind:'mesh',
    angle:'diagonal',
    base:[[0,'#f9fbf8'],[0.48,'#e6efe9'],[1,'#9fbab0']],
    spots:[
     {x:0.88,y:0.10,rx:0.74,ry:0.48,color:'#e6edd9',alpha:0.88},
     {x:0.08,y:0.56,rx:0.70,ry:0.64,color:'#fcfefc',alpha:0.94},
     {x:0.56,y:0.72,rx:0.70,ry:0.50,color:'#b7d2c6',alpha:0.70},
     {x:0.96,y:0.96,rx:0.68,ry:0.56,color:'#5c7e76',alpha:0.56}
    ]
   }
  }
 },
 {
  id:'twilight-silk',
  name:'暮霭',
  palette:{
   paper:'#1b1f30',
   ink:'#f3f0f8',
   muted:'#b3b6ca',
   accent:'#dfb7c7',
   quoteInk:'#dfd9ec',
   codeInk:'#d2dceb',
   wash:'rgba(255,255,255,0.08)',
   markBg:'rgba(223,183,199,0.24)',
   codeBg:'rgba(255,255,255,0.10)',
   rule:'rgba(224,218,242,0.22)',
   surfaceBorder:'rgba(255,255,255,0.18)',
   sheetBg:'rgba(18,21,34,0.58)',
   sheetBorder:'rgba(255,255,255,0.18)',
   watermark:'rgba(243,240,248,0.44)',
   frosted:true,
   dark:true,
   texture:'silk',
   backdrop:{
    kind:'mesh',
    angle:'diagonal',
    base:[[0,'#1c2033'],[0.5,'#191d2e'],[1,'#10131e']],
    spots:[
     {x:0.88,y:0.12,rx:0.74,ry:0.52,color:'#7d5378',alpha:0.48},
     {x:0.12,y:0.78,rx:0.76,ry:0.58,color:'#395a8a',alpha:0.46},
     {x:0.16,y:0.18,rx:0.58,ry:0.44,color:'#4d6082',alpha:0.30},
     {x:0.76,y:0.62,rx:0.56,ry:0.44,color:'#8c6170',alpha:0.24}
    ]
   }
  }
 }
];

export type EffectId=(typeof effects)[number]['id'];

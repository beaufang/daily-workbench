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

export function alphaColor(hex:string,alpha:number):string{
 const match=/^#([0-9a-f]{6})$/i.exec(hex);
 if(!match)return hex;
 const n=parseInt(match[1],16);
 const a=Math.round(Math.max(0,Math.min(1,alpha))*1000)/1000;
 return `rgba(${(n>>16)&255},${(n>>8)&255},${n&255},${a})`;
}

export const rose:Palette={
 paper:'#f3f2f7',
 ink:'#1e2838',
 muted:'#53647a',
 accent:'#395788',
 quoteInk:'#394b66',
 codeInk:'#273446',
 wash:'rgba(255,255,255,0.44)',
 markBg:'rgba(236,174,194,0.38)',
 codeBg:'rgba(255,255,255,0.54)',
 rule:'rgba(64,84,116,0.22)',
 surfaceBorder:'rgba(255,255,255,0.78)',
 sheetBg:'rgba(255,255,255,0.22)',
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
   {x:.96,y:.08,rx:.7,ry:.48,rotation:.28,color:'#f6b8ca',alpha:0.93},
   {x:.83,y:.64,rx:.36,ry:.84,rotation:.56,color:'#8eaddb',alpha:0.72},
   {x:.19,y:.62,rx:.42,ry:.9,rotation:.55,color:'#ffffff',alpha:1},
   {x:.44,y:.74,rx:.24,ry:.74,rotation:.7,color:'#fffafa',alpha:0.56},
   {x:1,y:.98,rx:.52,ry:.55,rotation:.28,color:'#6687b5',alpha:0.54}
  ]
 }
};

export const apricot:Palette={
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
 sheetBg:'rgba(255,250,233,0.51)',
 sheetBorder:'rgba(255,252,247,0.84)',
 watermark:'rgba(45,31,27,0.38)',
 frosted:true,
 dark:false,
 texture:'silk',
 backdrop:{
  kind:'mesh',
  angle:'diagonal',
  base:[[0,'#fdf6ee'],[0.46,'#f9ebe1'],[1,'#e0b7a1']],
  spots:[
   {x:.87,y:.08,rx:.65,ry:.54,rotation:.32,color:'#ffc793',alpha:0.9},
   {x:.94,y:.65,rx:.4,ry:.9,rotation:.52,color:'#eea184',alpha:0.66},
   {x:.18,y:.66,rx:.55,ry:.86,rotation:.45,color:'#fffefa',alpha:1},
   {x:.44,y:.62,rx:.24,ry:.91,rotation:.58,color:'#fffdf6',alpha:0.72},
   {x:1.04,y:.96,rx:.52,ry:.55,rotation:.2,color:'#aa7666',alpha:0.52}
  ]
 }
};

export const twilight:Palette={
 paper:'#1b1f30',
 ink:'#fcf8ff',
 muted:'#b3b6ca',
 accent:'#ffdbbb',
 quoteInk:'#fff0e5',
 codeInk:'#d2dceb',
 wash:'rgba(15,19,48,0.26)',
 markBg:'rgba(255,197,164,0.17)',
 codeBg:'rgba(255,255,255,0.10)',
 rule:'rgba(224,218,242,0.22)',
 surfaceBorder:'rgba(255,255,255,0.18)',
 sheetBg:'rgba(18,21,34,0.25)',
 sheetBorder:'rgba(255,255,255,0.18)',
 watermark:'rgba(243,240,248,0.44)',
 frosted:true,
 dark:true,
 texture:'silk',
 backdrop:{
  kind:'mesh',
  angle:'diagonal',
  base:[[0,'#1c2033'],[0.5,'#202541'],[1,'#10172e']],
  spots:[
   {x:.9,y:.08,rx:.64,ry:.55,rotation:.34,color:'#935a90',alpha:0.62},
   {x:.14,y:.72,rx:.48,ry:.82,rotation:.58,color:'#36528e',alpha:0.66},
   {x:.18,y:.65,rx:.24,ry:.76,rotation:.54,color:'#7192d9',alpha:0.24},
   {x:.62,y:.37,rx:.26,ry:.9,rotation:.68,color:'#7877ce',alpha:0.42},
   {x:.96,y:.94,rx:.58,ry:.46,rotation:.1,color:'#163a60',alpha:0.64}
  ]
 }
};

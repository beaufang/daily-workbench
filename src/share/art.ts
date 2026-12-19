import type { Palette, ShareEffect } from './effects';

export const sans='"Inter","Segoe UI Variable",-apple-system,"PingFang SC","Noto Sans SC","HarmonyOS Sans SC","Microsoft YaHei UI",sans-serif';
export const serif='"Georgia","Source Serif 4","Noto Serif SC","Songti SC","Source Han Serif SC","STSong","SimSun",serif';
export const kai='"Kaiti SC","LXGW WenKai","KaiTi","STKaiti",'+serif;
export const mono='"Cascadia Code","JetBrains Mono","SF Mono","Menlo","Consolas",monospace';

export type ThemeId='journal'|'editorial'|'nocturne'|'atelier'|'stationery';
export type ChromeStyle='journal'|'atelier'|'nocturne'|'stationery';
export type MarkStyle='underline'|'bar'|'block';
export type QuoteStyle='bar'|'inset-bar'|'rules';

export type Theme=Palette&{
 id:ThemeId;
 name:string;
 chrome:ChromeStyle;
 markStyle:MarkStyle;
 quoteStyle:QuoteStyle;
 headerLabel?:{short:string;long:string};
 face:string;
 display:string;
 emphasis:string;
 titleWeight:string;
 aphorismWeight:string;
 columns:1|2;
 right:number;
 margin:number;
 top:number;
 bottomPad:number;
 baseTitleSize:number;
 quoteInsetScale:number;
 quoteLeadScale:number;
 codeRadius:number;
 imageRadius:number;
 watermarkOffset:number;
 dropCap:boolean;
 verticalAphorism:boolean;
 numberedHeadings:boolean;
 titleMarkLight:boolean;
 boldMark:boolean;
 centerAphorism:boolean;
 titleMarkAccent:boolean;
 bodyMarkAccent:boolean;
 metaSerif:boolean;
 aphorismFont:'display'|'emphasis'|'mark-emphasis';
};

const journalBase={
 paper:'#f8f4ed',
 ink:'#241e19',
 muted:'#77695c',
 accent:'#a43321',
 quoteInk:'#6e2c21',
 codeInk:'#323c36',
 wash:'#f1e5d9',
 markBg:'rgba(170,53,30,.15)',
 codeBg:'#ece5d9',
 rule:'rgba(57,36,21,.22)',
 surfaceBorder:'rgba(30,35,32,0.08)',
 watermark:'rgba(30,32,32,0.33)',
 dark:false,
 texture:'paper' as const,
 backdrop:{kind:'linear' as const,angle:'vertical' as const,stops:[[0,'#f8f4ed'],[1,'#efe6d7']] as const},
 chrome:'journal' as const,
 markStyle:'underline' as const,
 quoteStyle:'bar' as const,
 face:serif,
 display:serif,
 emphasis:kai,
 titleWeight:'700',
 aphorismWeight:'400',
 top:196,
 bottomPad:196,
 baseTitleSize:92,
 quoteLeadScale:0,
 codeRadius:16,
 imageRadius:16,
 watermarkOffset:32,
 dropCap:true,
 numberedHeadings:true,
 titleMarkLight:true,
 boldMark:false,
 centerAphorism:false,
 titleMarkAccent:true,
 bodyMarkAccent:true,
 metaSerif:true,
 aphorismFont:'mark-emphasis' as const
};

export const themes:readonly Theme[]=[
 {
  ...journalBase,
  id:'journal',
  name:'精装',
  headerLabel:{short:'J O U R N A L    ·    E X C E R P T',long:'J O U R N A L    ·    E S S A Y'},
  columns:1,
  margin:144,
  right:144,
  quoteInsetScale:0.74,
  verticalAphorism:false
 },
 {
  ...journalBase,
  id:'editorial',
  name:'刊页',
  headerLabel:{short:'J O U R N A L    ·    E X C E R P T',long:'J O U R N A L    ·    F O L I O'},
  columns:2,
  margin:132,
  right:132,
  quoteInsetScale:0.60,
  imageRadius:4,
  verticalAphorism:true
 },
 {
  id:'atelier',
  name:'美术馆',
  paper:'#faf9f6',
  ink:'#181d22',
  muted:'#576879',
  accent:'#254f79',
  quoteInk:'#314f6a',
  codeInk:'#323c36',
  wash:'#eaeef0',
  markBg:'rgba(47,88,126,.15)',
  codeBg:'#eaeef0',
  rule:'rgba(34,56,74,.16)',
  surfaceBorder:'rgba(30,35,32,0.08)',
  watermark:'rgba(30,32,32,0.33)',
  dark:false,
  texture:'paper',
  backdrop:{kind:'linear',angle:'vertical',stops:[[0,'#faf9f6'],[1,'#f2f1ed']]},
  chrome:'atelier',
  markStyle:'bar',
  quoteStyle:'bar',
  face:sans,
  display:sans,
  emphasis:sans,
  titleWeight:'800',
  aphorismWeight:'500',
  columns:1,
  margin:320,
  right:116,
  top:222,
  bottomPad:200,
  baseTitleSize:82,
  quoteInsetScale:0.74,
  quoteLeadScale:0,
  codeRadius:4,
  imageRadius:4,
  watermarkOffset:32,
  dropCap:false,
  verticalAphorism:false,
  numberedHeadings:false,
  titleMarkLight:false,
  boldMark:true,
  centerAphorism:false,
  titleMarkAccent:true,
  bodyMarkAccent:true,
  metaSerif:false,
  aphorismFont:'display'
 },
 {
  id:'nocturne',
  name:'墨夜',
  paper:'#12100f',
  ink:'#f4ebdd',
  muted:'#b6a68f',
  accent:'#e2b878',
  quoteInk:'#ebd6b7',
  codeInk:'#c6d4ea',
  wash:'rgba(239,205,152,.055)',
  markBg:'rgba(228,185,122,.15)',
  codeBg:'#282420',
  rule:'rgba(228,185,122,.23)',
  surfaceBorder:'rgba(255,255,255,0.08)',
  watermark:'rgba(234,224,204,0.42)',
  dark:true,
  texture:'paper',
  backdrop:{kind:'linear',angle:'vertical',stops:[[0,'#302820'],[0.5,'#1d1916'],[1,'#12100f']]},
  chrome:'nocturne',
  markStyle:'block',
  quoteStyle:'rules',
  face:sans,
  display:serif,
  emphasis:serif,
  titleWeight:'600',
  aphorismWeight:'400',
  columns:1,
  margin:154,
  right:154,
  top:205,
  bottomPad:214,
  baseTitleSize:92,
  quoteInsetScale:0.74,
  quoteLeadScale:0,
  codeRadius:16,
  imageRadius:16,
  watermarkOffset:34,
  dropCap:false,
  verticalAphorism:false,
  numberedHeadings:true,
  titleMarkLight:false,
  boldMark:false,
  centerAphorism:true,
  titleMarkAccent:true,
  bodyMarkAccent:true,
  metaSerif:false,
  aphorismFont:'display'
 },
 {
  id:'stationery',
  name:'素笺',
  paper:'#faf6ed',
  ink:'#332923',
  muted:'#766655',
  accent:'#406451',
  quoteInk:'#5c4332',
  codeInk:'#323c36',
  wash:'#f1ebdf',
  markBg:'rgba(236,177,95,.36)',
  codeBg:'#efe8dc',
  rule:'rgba(105,92,68,.20)',
  surfaceBorder:'rgba(30,35,32,0.08)',
  sheetBg:'#faf6ed',
  watermark:'rgba(30,32,32,0.33)',
  dark:false,
  texture:'paper',
  backdrop:{kind:'linear',angle:'diagonal',stops:[[0,'#ebe3d4'],[1,'#dfd4c2']]},
  chrome:'stationery',
  markStyle:'bar',
  quoteStyle:'inset-bar',
  face:serif,
  display:serif,
  emphasis:kai,
  titleWeight:'600',
  aphorismWeight:'400',
  columns:1,
  margin:163,
  right:163,
  top:234,
  bottomPad:231,
  baseTitleSize:92,
  quoteInsetScale:0.74,
  quoteLeadScale:0.28,
  codeRadius:16,
  imageRadius:16,
  watermarkOffset:34,
  dropCap:false,
  verticalAphorism:false,
  numberedHeadings:true,
  titleMarkLight:false,
  boldMark:false,
  centerAphorism:true,
  titleMarkAccent:false,
  bodyMarkAccent:false,
  metaSerif:true,
  aphorismFont:'emphasis'
 }
];

export function resolveTheme(theme:Theme,effect?:ShareEffect):Theme{
 return effect?.palette?{...theme,...effect.palette}:theme;
}

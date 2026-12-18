export const sans='"Inter","Segoe UI Variable",-apple-system,"PingFang SC","Noto Sans SC","HarmonyOS Sans SC","Microsoft YaHei UI",sans-serif';
export const serif='"Georgia","Source Serif 4","Noto Serif SC","Songti SC","Source Han Serif SC","STSong","SimSun",serif';
export const kai='"Kaiti SC","LXGW WenKai","KaiTi","STKaiti",'+serif;
export const mono='"Cascadia Code","JetBrains Mono","SF Mono","Menlo","Consolas",monospace';

export type ThemeId='journal'|'editorial'|'nocturne'|'atelier'|'stationery';

export type Theme={
 id:ThemeId;
 name:string;
 paper:string;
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
 right:number;
 margin:number;
 top:number;
 bottomPad:number;
 dark:boolean;
};

const journal={
 paper:'#f8f4ed',ink:'#241e19',muted:'#77695c',accent:'#a43321',
 wash:'#f1e5d9',markBg:'rgba(170,53,30,.15)',codeBg:'#ece5d9',
 rule:'rgba(57,36,21,.22)',face:serif,display:serif,emphasis:kai,titleWeight:'700',
 top:196,bottomPad:196,dark:false
};

export const themes:readonly Theme[]=[
 {...journal,id:'journal',name:'精装',columns:1,margin:144,right:144},
 {...journal,id:'editorial',name:'刊页',columns:2,margin:132,right:132},
 {
  id:'atelier',name:'美术馆',paper:'#faf9f6',ink:'#181d22',muted:'#576879',
  accent:'#254f79',wash:'#eaeef0',markBg:'rgba(47,88,126,.15)',codeBg:'#eaeef0',
  rule:'rgba(34,56,74,.16)',face:sans,display:sans,emphasis:sans,titleWeight:'800',
  columns:1,margin:320,right:116,top:222,bottomPad:200,dark:false
 },
 {
  id:'nocturne',name:'墨夜',paper:'#12100f',ink:'#f4ebdd',muted:'#b6a68f',
  accent:'#e2b878',wash:'rgba(239,205,152,.055)',markBg:'rgba(228,185,122,.15)',codeBg:'#282420',
  rule:'rgba(228,185,122,.23)',face:sans,display:serif,emphasis:serif,titleWeight:'600',
  columns:1,margin:154,right:154,top:205,bottomPad:214,dark:true
 },
 {
  id:'stationery',name:'素笺',paper:'#faf6ed',ink:'#332923',muted:'#766655',
  accent:'#406451',wash:'#f1ebdf',markBg:'rgba(236,177,95,.36)',codeBg:'#efe8dc',
  rule:'rgba(105,92,68,.20)',face:serif,display:serif,emphasis:kai,titleWeight:'600',
  columns:1,margin:163,right:163,top:234,bottomPad:231,dark:false
 }
];

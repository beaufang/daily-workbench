export const serif='"Times New Roman","Noto Serif SC","Songti SC","Source Han Serif SC","SimSun",serif';
export const kai='"Kaiti SC","KaiTi","STKaiti",'+serif;
const sans='Arial,"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';

export const themes=[
 {id:'journal',name:'学刊',paper:'#ffffff',ink:'#141313',accent:'#921617',wash:'#f6ebeb',face:serif,display:serif,emphasis:kai,columns:2,center:false},
 {id:'book',name:'书页',paper:'#f8f4e9',ink:'#292721',accent:'#95522c',wash:'#ede6d7',face:serif,display:serif,emphasis:kai,columns:1,center:true},
 {id:'type',name:'论点',paper:'#f9fafc',ink:'#0b1020',accent:'#163ccb',wash:'#e8edff',face:sans,display:sans,emphasis:sans,columns:1,center:false},
 {id:'noir',name:'夜读',paper:'#151619',ink:'#f5f1e9',accent:'#efac78',wash:'#302924',face:serif,display:serif,emphasis:serif,columns:2,center:false},
 {id:'letter',name:'手札',paper:'#f1f5ef',ink:'#162f29',accent:'#226950',wash:'#e0ebe1',face:kai,display:kai,emphasis:kai,columns:1,center:false}
] as const;
export type Theme=typeof themes[number];

export function specimen(c:CanvasRenderingContext2D,theme:Theme){
 c.fillStyle=theme.paper;c.fillRect(0,0,180,180);
 c.fillStyle=theme.id==='journal'?theme.ink:theme.accent;
 if(theme.id==='type')c.fillRect(16,18,8,144);
 else c.fillRect(18,18,144,theme.id==='journal'?5:2);
 c.fillStyle=theme.ink;
 c.font=(theme.id==='type'?'800 ':'400 ')+'66px '+theme.display;
 c.fillText('文',theme.id==='type'?31:20,124);
 c.fillStyle=theme.accent;c.font='64px '+theme.emphasis;c.fillText('字',94,124);
 if(theme.id!=='type')c.fillRect(18,158,144,2);
}

import { describe, expect, it } from 'vitest';
import { shareContent } from '../src/share/content';
import { paginate, formats } from '../src/share/layout';
import { preferredTheme, themes, type Theme } from '../src/share/art';
import { obsidianFallbackTheme, parseCssColor, resolveObsidianShareTheme, resolveWorkbenchShareTheme, sanitizeFontStack, themeRenderKey, workbenchShareTheme } from '../src/share/obsidian-theme';
import { drawPage, specimen, WATERMARK_TEXT } from '../src/share/render';

const fontMeasure=(font:string)=>Number(font.match(/(\d+)px/)![1]);

describe('分享图片',()=>{
 it('清理属性和批注元数据，保留双链显示名、任务、重点和本地图片',()=>{
  const {title,blocks}=shareContent('---\nsecret: hidden\n---\n# 有风的日子\n\n<!-- wb:star -->\n%%注释%%\n[[目录/书|读书]]与**旅行**，==明天== ^block\n\n> 海边\n\n- [x] 完成\n\n![[照片.png|200]]',{title:'文件'});
  expect(title).toBe('有风的日子');
  expect(blocks.map(b=>b.kind)).toEqual(['text','quote','text','image']);
  expect(blocks[0].runs.map(r=>r.text).join('')).toBe('读书与旅行，明天');
  expect(blocks[0].runs.find(r=>r.bold)?.text).toBe('旅行');
  expect(blocks[0].runs.find(r=>r.mark)?.text).toBe('明天');
  expect(blocks[2].bullet).toBe('☑');
  expect(blocks[3].image).toBe('照片.png');
 });
 it('记录批注仅去掉首行关联，保留正文、列表和用户自己的链接，不猜标题',()=>{
  const link='[[日记#09:00:00|批注]]';
  const body='《海岸观察》—— 潮汐\n1. 退潮时的石滩\n2. 回看[[笔记|昨天的记录]]';
  const {title,blocks,annotation}=shareContent(link+'\r\n'+body,{annotation:'record'});
  expect(annotation).toBe(true);
  expect(title).toBe('');
  expect(blocks.map(b=>b.runs.map(r=>r.text).join(''))).toEqual(['《海岸观察》—— 潮汐','退潮时的石滩','回看昨天的记录']);
  expect(blocks.map(b=>b.bullet)).toEqual([undefined,'1.','2.']);
  expect(shareContent(link,{annotation:'record'}).blocks).toEqual([]);
  expect(shareContent(link+'\n# 标题\n\n> 引文',{annotation:'record'})).toMatchObject({title:'标题',blocks:[{kind:'quote'}]});
  expect(shareContent(link+'\n'+body).blocks[0].runs[0].text).toBe('批注');
 });
 it('文章批注保留出处和引文，短批注不套用摘录排版',()=>{
  const source=shareContent('[[书架/海岸观察#夏天]]\n> 潮声\n\n**清晨**',{annotation:'note'});
  expect(source.blocks.map(b=>b.kind)).toEqual(['text','quote','text']);
  expect(source.blocks[0].runs[0].text).toBe('海岸观察#夏天');
  expect(source.blocks[2].runs[0].bold).toBe(true);
  const {blocks,annotation}=shareContent('[[日记#09:00|批注]]\n> 潮声',{annotation:'record'});
  const [page]=paginate('',blocks,themes[0],2000,fontMeasure,new Map(),{annotation});
  expect(page).toMatchObject({annotation:true,aphorism:false,vertical:false,rows:[{kind:'quote'}]});
 });
 it('批注空间充足时放大正文，六种样式分页均保留全文且不下沉首字',()=>{
  const body='沿着岸边走，观察潮水退去的方向。'.repeat(8);
  const {blocks,annotation}=shareContent('[[日记#09:00|批注]]\n'+body,{annotation:'record'});
  const [page]=paginate('',blocks,themes[0],2000,fontMeasure,new Map(),{annotation});
  expect(page.rows[0].size).toBeGreaterThan(paginate('',blocks,themes[0],2000,fontMeasure,new Map())[0].rows[0].size);
  for(const theme of themes)for(const {height} of formats){
   const pages=paginate('',Array(6).fill(blocks[0]),theme,height,fontMeasure,new Map(),{annotation});
   expect(pages.length).toBeGreaterThan(1);
   expect(pages.every(p=>p.annotation)).toBe(true);
   const rows=pages.flatMap(p=>p.rows);
   expect(rows.every(r=>!r.drop&&r.y+r.height<=height-theme.bottomPad)).toBe(true);
   expect(rows.flatMap(r=>r.runs.map(g=>g.text)).join('')).toBe(body.repeat(6));
  }
 });
 it('保留三列表格的空单元格、强调、双链和对齐，长表续页重复表头',()=>{
  const data='| **观察系统** | [[书\\|边界]] | ==思考== |\n| | 行为 | 结构 |';
  const {blocks}=shareContent('| 层次 | 子技能 | 核心能力 |\n| --- | :---: | ---: |\n'+Array(20).fill(data).join('\n'));
  for(const theme of themes)for(const {height} of formats){
   const pages=paginate('',blocks,theme,height,fontMeasure,new Map());
   expect(pages.length).toBeGreaterThan(1);
   const rows=pages.flatMap(p=>p.rows.slice(1));
   expect(rows).toHaveLength(40);
   for(const page of pages){
    expect(page.rows[0].table?.header).toBe(true);
    expect(page.rows.length).toBeGreaterThan(1);
    expect(page.rows.at(-1)!.y+page.rows.at(-1)!.height).toBeLessThanOrEqual(height-theme.bottomPad);
   }
   const first=rows[0].table!,second=rows[1].table!;
   expect(first.lines.map(line=>line.runs.map(g=>g.text).join(''))).toEqual(['观察系统','边界','思考']);
   expect(first.lines[0].runs.every(g=>g.bold)).toBe(true);
   expect(first.lines[2].runs.every(g=>g.mark)).toBe(true);
   expect(second.lines[0].x).toBe(first.lines[1].x);
   expect(second.lines[1].x).toBe(first.lines[2].x);
   expect(first.widths).toHaveLength(3);
  }
 });
 it('总宽度足够时把空余宽度留给长列，不拆开英文词或单个尾字',()=>{
  const {blocks}=shareContent('| 阶段 | 活动 | 目标 |\n| --- | --- | --- |\n| 选书准备 | 个人提名Nominations | 写下一个可以立即实践的想法 |');
  const [page]=paginate('',blocks,themes[0],2000,(font,text)=>Array.from(text).reduce((sum,ch)=>sum+(/[a-z]/i.test(ch)?30:fontMeasure(font)),0),new Map());
  const lines=page.rows[1].table!.lines;
  expect(lines.map(line=>line.runs.map(g=>g.text).join(''))).toEqual(['选书准备','个人提名Nominations','写下一个可以立即实践的想法']);
 });
 it('超高单元格跨页保留所有字形，超宽表格分组后不越界',()=>{
  const text='长'.repeat(1700);
  const titles=Array.from({length:14},(_,i)=>'列'+i);
  const wide=[titles,titles.map(()=>'---'),titles.map(()=>'值')].map(row=>row.join('|')).join('\n');
  const {blocks}=shareContent('| 甲 | 乙 |\n| --- | --- |\n| '+text+' | 末尾 |\n\n'+wide);
  const theme=themes[0],height=1600;
  const pages=paginate('',blocks,theme,height,fontMeasure,new Map());
  const rows=pages.flatMap(p=>p.rows);
  const glyphs=rows.flatMap(r=>r.table!.lines.flatMap(l=>l.runs.map(g=>g.text)));
  expect(glyphs.filter(g=>g==='长')).toHaveLength(text.length);
  expect(glyphs.filter(g=>g==='值')).toHaveLength(14);
  expect(glyphs.filter(g=>g==='末')).toHaveLength(1);
  for(const row of rows){
   expect(row.y+row.height).toBeLessThanOrEqual(height-theme.bottomPad);
   for(const line of row.table!.lines){
    expect(line.x+line.width).toBeLessThanOrEqual(row.width);
    expect(line.y+line.height).toBeLessThanOrEqual(row.height);
   }
  }
 });
 it('区分 Mermaid 与普通代码，图内注释不吞掉后面的节点或正文',()=>{
  const {blocks}=shareContent('~~~Mermaid\nflowchart LR\n  %% 图内备注\n A --> B\n~~~\n\n图后正文 %%不分享%%\n\n~~~ts\nlet a=1\n~~~');
  expect(blocks.map(b=>b.kind)).toEqual(['mermaid','text','code']);
  expect(blocks[0]).toMatchObject({source:'flowchart LR\n A --> B'});
  expect(blocks[1].runs.map(r=>r.text).join('').trim()).toBe('图后正文');
  expect(blocks[2].runs[0].mono).toBe(true);
  const quote=shareContent('> ~~~mermaid\n> flowchart TD\n> %% 注释\n> A --> B\n> ~~~\n\n结束');
  expect(quote.blocks.map(b=>b.kind)).toEqual(['mermaid','text']);
  expect(quote.blocks[0]).toMatchObject({source:'flowchart TD\nA --> B'});
 });
 it('完整排版大图，解析失败时保留源码，前后正文与重复图不丢失',()=>{
  const diagram='~~~mermaid\nflowchart TD\n A --> B\n~~~';
  const {blocks}=shareContent(['起点'.repeat(170),diagram,'~~~mermaid\n错误语法\n~~~',diagram,'结尾'].join('\n\n'));
  const image={width:500,height:2400} as HTMLCanvasElement;
  const diagrams=new Map([['flowchart TD\n A --> B',image]]);
  for(const theme of themes)for(const {height} of formats){
   const pages=paginate('图表',blocks,theme,height,fontMeasure,new Map(),{diagrams});
   const rows=pages.flatMap(p=>p.rows);
   expect(pages.every(page=>!page.columns)).toBe(true);
   expect(rows.filter(row=>row.image===image)).toHaveLength(2);
   expect(rows.every(row=>row.y+row.height<=height-theme.bottomPad+.01)).toBe(true);
   expect(rows.flatMap(row=>row.runs.map(g=>g.text)).join('')).toBe('图表'+'起点'.repeat(170)+'错误语法结尾');
  }
 });
 it('长图适当缩小，与标题、短说明一起排版，避免单句占满一页',()=>{
  const diagram='~~~mermaid\nflowchart TD\nA --> B\n~~~';
  const {blocks}=shareContent(['说明',diagram,'下图',diagram,'结尾'].join('\n\n'));
  const diagrams=new Map([['flowchart TD\nA --> B',{width:400,height:1800} as HTMLCanvasElement]]);
  for(const theme of themes){
   const pages=paginate('标题',blocks,theme,1600,fontMeasure,new Map(),{diagrams});
   expect(pages).toHaveLength(2);
   for(const page of pages){
    expect(page.rows.find(row=>row.image)!.height).toBeGreaterThan(780);
    expect(page.rows.at(-1)!.y+page.rows.at(-1)!.height).toBeLessThanOrEqual(1600-theme.bottomPad+.01);
   }
  }
 });
 it('各比例按字形分页，无漏段、超宽、重复或孤立的小标题',()=>{
  const text='春天来了，去海边。👨‍👧‍👦'.repeat(73)+'x'.repeat(91);
  const {blocks}=shareContent(text+'\n\n## 末章\n\n最后一行');
  for(const theme of themes)for(const {height} of formats){
   const pages=paginate('标题',blocks,theme,height,()=>46,new Map());
   expect(pages.length).toBeGreaterThan(1);
   expect(pages.flatMap(p=>p.rows).flatMap(r=>r.runs.map(g=>g.text)).join('')).toBe('标题'+text+'末章最后一行');
   for(const {rows:page} of pages){
    expect(page.at(-1)?.kind).not.toBe('heading');
    expect(page.every(r=>r.y+r.height<=height-theme.bottomPad)).toBe(true);
    expect(page.every(r=>r.runs.reduce((sum,g)=>sum+g.width,0)<=r.width-r.indent-r.inset*2)).toBe(true);
    expect(page.every(r=>!/^([，。]|‍)/.test(r.runs[0]?.text))).toBe(true);
   }
  }
 });
 it('短记录主动放大，单栏居中，不添加标题或署名',()=>{
  for(const theme of themes)for(const {height} of formats){
   const {blocks}=shareContent('今早沿湖慢跑。');
   const pages=paginate('',blocks,theme,height,fontMeasure,new Map());
   expect(pages).toHaveLength(1);
   const [page]=pages;
   expect(page.columns).toBeUndefined();
   expect(page.aphorism).toBe(true);
   expect(page.rows[0].size).toBeGreaterThan(100);
   const last=page.rows.at(-1)!;
   const center=(theme.top+height-theme.bottomPad)/2;
   expect(Math.abs((page.rows[0].y+last.y+last.height)/2-center)).toBeLessThan(height*.08);
   expect(page.rows.every(r=>r.kind==='text')).toBe(true);
   expect(page.rows.map(r=>r.runs.map(g=>g.text).join(''))).toEqual(['今早沿湖慢跑。']);
   expect(page.rows.flatMap(r=>r.runs.map(g=>g.text)).join('')).toBe('今早沿湖慢跑。');
  }
 });
 it('标题保留强调，支持主动分行，刊页长文从左栏顺序流向右栏',()=>{
  const editorial:Theme={...themes[0],columns:2};
  const {blocks,title}=shareContent('# 如何用==一页纸的方法==读懂一篇论文\n\n'+'正文内容测试，'.repeat(97));
  expect(title).toContain('==一页纸的方法==');
  const [first]=paginate('如何用\n==一页纸的方法==\n读懂一篇论文',blocks,editorial,2000,fontMeasure,new Map());
  expect(first.rows.filter(r=>r.kind==='title')).toHaveLength(3);
  expect(first.rows[1].runs.every(g=>g.mark)).toBe(true);
  expect(first.columns).toBeDefined();
  expect(first.rows.find(r=>r.kind==='text')?.drop).toBeGreaterThan(90);
  expect(first.rows.at(-1)!.x).toBeGreaterThan(800);
 });
 it('短段尽量在语义停顿处分行，标题中的强调可单独成行',()=>{
  const phrases=['把注意力放回手里正在做的事。','哪怕只读完一页，','写下一句真正想说的话，','也算没有辜负这个下午。'];
  const {blocks}=shareContent(phrases.join(''));
  const [page]=paginate('',blocks,themes[0],2000,fontMeasure,new Map());
  expect(page.rows.map(r=>r.runs.map(g=>g.text).join(''))).toEqual(phrases);
  const [article]=paginate('如何用==一页纸的方法==读懂一篇论文',blocks,themes[0],2000,fontMeasure,new Map());
  expect(article.rows.filter(r=>r.kind==='title')).toHaveLength(3);
 });
 it('短笔记中的引用不会将单个尾字和句号留在一行',()=>{
  const {title,blocks}=shareContent('# 允许自己慢一点\n\n今天绕远路回家，沿河走了四十分钟。风从桥洞里穿过，水面上全是碎金。\n\n> 有些风景，只在步行的速度里出现。\n\n回家后，我在日历上圈出一个下午，写下四个字：留给自己。');
  for(const theme of themes){
   const [page]=paginate(title,blocks,theme,2000,fontMeasure,new Map());
   const quotes=page.rows.filter(r=>r.kind==='quote');
   expect(quotes.every(r=>r.runs.length>=3)).toBe(true);
   expect(quotes.flatMap(r=>r.runs).map(g=>g.text).join('')).toBe('有些风景，只在步行的速度里出现。');
  }
 });
 it('手动分行和独立引文按短句排版，保留强调和断句',()=>{
  const {blocks}=shareContent('> 岁岁年年，\n> ==如常==。');
  for(const theme of themes){
   const [page]=paginate('',blocks,theme,2000,fontMeasure,new Map());
   expect(page.aphorism).toBe(true);
   expect(page.rows.map(row=>row.runs.map(g=>g.text).join(''))).toEqual(['岁岁年年，','如常。']);
   expect(page.rows[1].runs[0].mark).toBe(true);
  }
 });
 it('带章节的长文在三档字号下完整分页，首字下沉与正文不重叠',()=>{
  const text='很多时候我们打开笔记，只想留一块属于自己的安静空间。'.repeat(30);
  const {blocks}=shareContent('# 日记\n\n## 记下此刻\n\n'+text);
  for(const theme of themes)for(const {height} of formats)for(const scale of [.88,1,1.16]){
   const pages=paginate('',blocks,theme,height,fontMeasure,new Map(),{typeScale:scale});
   const rows=pages.flatMap(p=>p.rows);
   expect(rows.flatMap(row=>row.runs.map(g=>g.text)).join('')).toBe('记下此刻'+text);
   expect(rows.every(r=>r.x+r.width<=1600-theme.right&&r.y+r.height<=height-theme.bottomPad)).toBe(true);
   if(theme.dropCap){
    const first=pages[0].rows[1],second=pages[0].rows[2];
    expect(first.drop).toBeGreaterThan(first.dropSize!);
    expect(second.indent).toBe(first.indent);
   }
  }
 });
 it('不把正文中的分隔线当作文件属性',()=>{
  expect(shareContent('开场\n\n---\n\n保留\n\n---\n\n结尾').blocks.map(b=>b.kind)).toEqual(['text','rule','text','rule','text']);
 });
 it('默认绘制底部细水印，并支持通过选项关闭以预留去水印能力',()=>{
  const {blocks}=shareContent('今早沿湖慢跑。');
  const noop=()=>{};
  const grad=()=>({addColorStop:noop});
  const makeCtx=(texts:string[])=>({
   fillStyle:'',strokeStyle:'',lineWidth:1,lineCap:'butt',lineJoin:'miter',globalAlpha:1,
   shadowColor:'',shadowBlur:0,shadowOffsetY:0,font:'',textAlign:'left',textBaseline:'middle',
   canvas:{width:0,height:0,ownerDocument:{defaultView:{createEl:()=>({width:0,height:0,getContext:()=>({
    createImageData:()=>({data:[]}),putImageData:noop
   })})}}},createPattern:noop,quadraticCurveTo:noop,bezierCurveTo:noop,
   createLinearGradient:grad,createRadialGradient:grad,
   fillRect:noop,strokeRect:noop,beginPath:noop,closePath:noop,moveTo:noop,lineTo:noop,
   arc:noop,roundRect:noop,fill:noop,stroke:noop,save:noop,restore:noop,translate:noop,rotate:noop,scale:noop,clip:noop,drawImage:noop,
   fillText:(value:string)=>{texts.push(value);}
  });
  const run=(theme:typeof themes[number],watermark?:boolean,annotation=false)=>{
   const texts:string[]=[];
   const ctx=makeCtx(texts);
   const canvas={width:0,height:0,getContext:()=>ctx} as unknown as HTMLCanvasElement;
   const pages=paginate('',blocks,theme,2000,fontMeasure,new Map(),{annotation});
   drawPage(canvas,theme,2000,pages,0,'',watermark===undefined?{}:{watermark});
   return texts;
  };
  for(const theme of themes){
   const thumbnail=makeCtx([]);
   thumbnail.canvas.width=400;thumbnail.canvas.height=200;
   specimen(thumbnail as unknown as CanvasRenderingContext2D,theme);
   expect(run(theme)).toContain(WATERMARK_TEXT);
   expect(run(theme,false)).not.toContain(WATERMARK_TEXT);
   expect(run(theme,true,true)).toContain('批   注');
   expect(run(theme)).not.toContain('批   注');
  }
 });
 it('六款图片样式按固定顺序展示，未知样式回退精装',()=>{
  expect(themes.map(t=>t.name)).toEqual(['精装','美术馆','墨夜','霜玫','杏纱','暮霭']);
  expect(new Set(themes.map(t=>t.chrome)).size).toBe(6);
  for(const theme of themes)expect(preferredTheme(theme.id)).toBe(theme);
  for(const unknown of [null,undefined,'editorial','mist-celadon',{}])expect(preferredTheme(unknown)).toBe(themes[0]);
 });
 it('仅为精装的无标题中文短句启用竖排候选',()=>{
  const {blocks}=shareContent('闲看庭前花开花落。');
  for(const theme of [...themes,obsidianFallbackTheme(false),obsidianFallbackTheme(true)]){
   const pages=paginate('',blocks,theme,2000,fontMeasure,new Map());
   expect(pages[0].vertical).toBe(theme.id==='journal');
   expect(paginate('题记',blocks,theme,2000,fontMeasure,new Map())[0].vertical).toBe(false);
  }
 });
 it('支持解析 Obsidian 主题与工作台主题并生成深浅双色分享样式',()=>{
  expect(parseCssColor('#2b7de9')).toEqual([43,125,233,1]);
  expect(parseCssColor('#abc')).toEqual([170,187,204,1]);
  expect(parseCssColor('rgba(16, 32, 48, 0.5)')).toEqual([16,32,48,0.5]);
  expect(parseCssColor('rgb(10 20 30 / 50%)')).toEqual([10,20,30,0.5]);
  expect(parseCssColor('color(srgb 0.2 0.4 0.8 / 0.9)')).toEqual([51,102,204,0.9]);
  expect(parseCssColor('transparent')).toBeNull();
  expect(sanitizeFontStack('"LXGW WenKai", var(--font-text), Inter')).toContain('"LXGW WenKai", Inter');
  const light=obsidianFallbackTheme(false);
  const dark=obsidianFallbackTheme(true);
  const wbLight=workbenchShareTheme(false);
  const wbDark=workbenchShareTheme(true);
  expect(light.id).toBe('obsidian');
  expect(light.name).toBe('Obsidian 主题');
  expect(wbLight.id).toBe('workbench');
  expect(wbLight.name).toBe('工作台主题');
  expect(wbLight.paper).toBe('#f6f5f0');
  expect(wbLight.accent).toBe('#4a653c');
  expect(wbDark.paper).toBe('#191c18');
  expect(wbDark.accent).toBe('#a2c08d');
  expect(themeRenderKey(light)).not.toBe(themeRenderKey(dark));
  expect(themeRenderKey(wbLight)).not.toBe(themeRenderKey(wbDark));
  expect(resolveObsidianShareTheme(null)).toEqual(light);
  expect(resolveWorkbenchShareTheme(null)).toEqual(wbLight);
  const {blocks}=shareContent('# 主题同步\n\n> 引文内容\n\n正文包含 ==重点== 与 `code`。');
  const noop=()=>{};
  const grad=()=>({addColorStop:noop});
  for(const theme of [light,dark,wbLight,wbDark]){
   const texts:string[]=[];
   const ctx={
    fillStyle:'',strokeStyle:'',lineWidth:1,lineCap:'butt',lineJoin:'miter',globalAlpha:1,
    shadowColor:'',shadowBlur:0,shadowOffsetY:0,font:'',textAlign:'left',textBaseline:'middle',
    canvas:{width:480,height:180,ownerDocument:{defaultView:{createEl:()=>({width:0,height:0,getContext:()=>({createImageData:()=>({data:[]}),putImageData:noop})})}}},
    createPattern:noop,quadraticCurveTo:noop,bezierCurveTo:noop,createLinearGradient:grad,createRadialGradient:grad,
    fillRect:noop,strokeRect:noop,beginPath:noop,closePath:noop,moveTo:noop,lineTo:noop,arc:noop,roundRect:noop,
    fill:noop,stroke:noop,save:noop,restore:noop,translate:noop,rotate:noop,scale:noop,clip:noop,drawImage:noop,
    fillText:(value:string)=>{texts.push(value);},
   };
   specimen(ctx as unknown as CanvasRenderingContext2D,theme);
   expect(texts).toContain(theme.name);
   const pages=paginate('主题同步',blocks,theme,2000,fontMeasure,new Map());
   expect(pages.length).toBeGreaterThanOrEqual(1);
   texts.length=0;
   drawPage({width:0,height:0,getContext:()=>ctx} as unknown as HTMLCanvasElement,theme,2000,pages,0,'林深');
   expect(texts).toContain(WATERMARK_TEXT);
   const expectedHeader=theme.id==='obsidian'
    ?(theme.dark?'OBSIDIAN · DARK':'OBSIDIAN')
    :(theme.dark?'WORKBENCH · DARK':'WORKBENCH');
   expect(texts).toContain(expectedHeader);
  }
 });
});

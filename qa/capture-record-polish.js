(async()=>{
 const expected=globalThis.qaExpectedVault;
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const root=globalThis.qaCaptureRoot?String(globalThis.qaCaptureRoot).replace(/\/+$/,''):require('os').tmpdir()+'/daily-workbench-verify';
 const output=root+'/.scratch/obsidian-home-record-polish/verify/capture-0.24.0';const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const dark=document.body.classList.contains('theme-dark');const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const delay=(ms=420)=>new Promise(r=>setTimeout(r,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<140;i++){if(await predicate())return;await delay(50);}throw Error('Timeout: '+name);};
 const p=app.plugins.plugins['daily-workbench'];if(!p?.records)throw Error('Records build not loaded');const original=structuredClone(p.settings);
 const save=async(path,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(path,buffer);return;}catch(error){if(attempt>=4)throw error;await delay(200);}}};
 const stable=async()=>{for(let i=0;i<60;i++){const canvas=view.contentEl.querySelector('.wb-canvas');const pane=canvas?.querySelector('.wb-pane');const ready=document.visibilityState==='visible'&&!view.renderQueued&&canvas&&canvas.getBoundingClientRect().height>100&&pane&&pane.getBoundingClientRect().height>100;if(ready)return;await delay(60);}};
 const settle=async(ms=460)=>{await stable();await delay(ms);await stable();};
 const theme=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const fmt=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
 const shift=days=>{const date=new Date();date.setDate(date.getDate()+days);return fmt(date);};
 const rgba=value=>{const hit=String(value).match(/rgba?\(([^)]+)\)/);if(!hit)return null;const parts=hit[1].split(',').map(Number);return {r:parts[0],g:parts[1],b:parts[2],a:parts.length>3?parts[3]:1};};
 const flatten=(...values)=>{const canvas=document.createElement('canvas');canvas.width=1;canvas.height=1;const ctx=canvas.getContext('2d');for(const value of values){if(!value||value==='rgba(0, 0, 0, 0)'||value==='transparent')continue;ctx.fillStyle=value;ctx.fillRect(0,0,1,1);}const data=ctx.getImageData(0,0,1,1).data;return {r:data[0],g:data[1],b:data[2],a:data[3]/255};};
 const paperStack=el=>{const stack=[];let node=el;while(node&&node!==document.documentElement){const value=getComputedStyle(node).backgroundColor;if(value&&value!=='rgba(0, 0, 0, 0)'&&value!=='transparent')stack.unshift(value);node=node.parentElement;}return stack;};
 const channelDelta=(a,b)=>Math.max(Math.abs(a.r-b.r),Math.abs(a.g-b.g),Math.abs(a.b-b.b));
 const lum=c=>{const channel=value=>{const v=value/255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);};return 0.2126*channel(c.r)+0.7152*channel(c.g)+0.0722*channel(c.b);};
 const contrast=(fg,bg)=>{const a=lum(fg),b=lum(bg);return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);};
 const report={outputDir:output,shots:[],checks:[],skipped:[],widths:[],today:fmt(new Date()),windowVisible:!win.isMinimized()&&win.isVisible(),windowSize:size};
 const ok=(label,pass,detail)=>{report.checks.push({label,pass:!!pass,detail});return !!pass;};
 let view;
 const paneOf=mod=>view.contentEl.querySelector('.wb-pane[data-wb-mod="'+mod+'"]');
 const paneBody=()=>paneOf('records')?.querySelector('.wb-pane-body');
 const canvasEl=()=>view.contentEl.querySelector('.wb-canvas');
 const column=()=>view.contentEl.querySelector('.wb-records-col');
 const rows=()=>[...view.contentEl.querySelectorAll('.wb-record')];
 const rowOf=text=>rows().find(el=>el.textContent.includes(text));
 const rectOf=el=>{if(!el)return null;const b=el.getBoundingClientRect();return {w:Math.round(b.width),h:Math.round(b.height),x:Math.round(b.x),y:Math.round(b.y),top:Math.round(b.top),bottom:Math.round(b.bottom)};};
 const cssOf=(el,prop)=>el?getComputedStyle(el)[prop]:null;
 const overflowOf=el=>el?Math.round(el.scrollWidth-el.clientWidth):null;
 const shotPane=async name=>{await settle(420);const image=await win.webContents.capturePage();const b=paneOf('records').getBoundingClientRect();const scale=image.getSize().width/(window.innerWidth||1);const cropped=image.crop({x:Math.round(b.x*scale),y:Math.round(b.y*scale),width:Math.round(b.width*scale),height:Math.round(b.height*scale)});await save(output+'/'+name+'.png',cropped.toPNG());win.webContents.sendInputEvent({type:'mouseMove',x:6,y:6});await delay(160);report.shots.push(name);return name;};
 const shotCrop=async(name,selector)=>{await settle(360);const image=await win.webContents.capturePage();const scale=image.getSize().width/(window.innerWidth||1);const el=typeof selector==='string'?document.querySelector(selector):selector;let target=image;if(el){const b=el.getBoundingClientRect();target=image.crop({x:Math.round(b.x*scale),y:Math.round(b.y*scale),width:Math.round(b.width*scale),height:Math.round(b.height*scale)});}await save(output+'/'+name+'.png',target.toPNG());report.shots.push(name);return name;};
 const hoverAt=async rect=>{win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(rect.x+rect.w/2),y:Math.round(rect.y+rect.h/2)});await delay(340);};
 const ensureVisible=async el=>{const host=paneBody();const port=host.getBoundingClientRect();const rect=el.getBoundingClientRect();if(rect.top<port.top+60)host.scrollTop+=Math.round(rect.top-port.top-140);else if(rect.bottom>port.bottom-60)host.scrollTop+=Math.round(rect.bottom-port.bottom+140);await delay(260);};
 const closeModals=async()=>{for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();await delay(320);};
 const setRecordsWidth=async target=>{const layout=p.settings.layout||p.ensureLayout?.();const tree=layout.tree;const total=canvasEl().clientWidth||canvasEl().getBoundingClientRect().width;const aWidth=tree.a?.mod==='records'?target:total-target-6;tree.size=String(Math.round(Math.max(0,aWidth)))+'px';layout.preset=undefined;await view.render();await settle(560);};
 const overflowAt=()=>{const parts=[['文档',document.documentElement],['body',document.body],['画布',canvasEl()],['屏',paneOf('records')],['屏体',paneBody()],['记录列',column()],['时间流',view.contentEl.querySelector('.wb-records')],['记录工具行',view.contentEl.querySelector('.wb-record-tools')],['记录框条',view.contentEl.querySelector('.wb-capture-bar')]];return parts.map(([name,el])=>({name,overflow:overflowOf(el),scrollWidth:el?.scrollWidth,clientWidth:el?.clientWidth})).filter(item=>item.overflow!==null);};
 const scrollOverflowAt=()=>{const parts=[['文档',document.documentElement],['body',document.body],['画布',canvasEl()],['屏',paneOf('records')],['屏体',paneBody()]];return parts.map(([name,el])=>({name,overflow:overflowOf(el),scrollWidth:el?.scrollWidth,clientWidth:el?.clientWidth})).filter(item=>item.overflow!==null);};
 const maxOverflow=(selector,root)=>{const list=root?[...root.querySelectorAll(selector)]:[];return list.length?Math.max(...list.map(el=>overflowOf(el))):null;};
 const paneBleedAt=()=>[...view.contentEl.querySelectorAll('.wb-pane')].map(el=>({mod:el.dataset.wbMod,cell:overflowOf(el.closest('.wb-cell')),pane:overflowOf(el),body:overflowOf(el.querySelector('.wb-pane-body')),rows:maxOverflow('.wb-item',el),steps:maxOverflow('.wb-subtask',el)})).filter(item=>item.cell>1||item.pane>1||item.body>1||item.rows>1||item.steps>1);
 const demoFiles=[];
 try{
  await closeModals();
  
  await p.save();
  const today=await p.workbench.preview();const folder=today.path.slice(0,today.path.lastIndexOf('/')+1);
  const dayA=folder+shift(-2)+'.md';const dayB=folder+shift(-3)+'.md';
  const longBody='这一段正文用来把一条记录撑到十二行以上，好让默认收敛与「展开全文」在真实 DOM 上可被断言。'.repeat(30);
  const linesA=['## 记录','','### 21:30','记录屏留档·长记录：'+longBody,'','### 20:00','记录屏留档·悬停目标 #留档 [[Notes/Workbench/示例笔记|示例笔记]]','','### 08:00','记录屏留档·当天最早一条'];
  for(let i=0;i<23;i++)linesA.push('','### '+String(9+Math.floor(i/4)).padStart(2,'0')+':'+String((i%4)*15).padStart(2,'0'),'记录屏留档·填充 '+String(i+1).padStart(2,'0'));
  await write(dayA,linesA.join('\n'));demoFiles.push(dayA);
  const linesB=['## 记录',''];for(let i=0;i<6;i++)linesB.push('### 1'+i+':00','记录屏留档·次日分组 '+String(i+1),'');linesB.push('');
  await write(dayB,linesB.join('\n'));demoFiles.push(dayB);
  p.records.resetIndex();p.data.invalidate();
  const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('daily-workbench')[0].view;
  if(maximized)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  view.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await delay(500);
  view.module='records';view.recordText='';view.recordRange='all';view.recordLimit=200;view.recordMessage='';view.recordUndo=undefined;view.expandedRecords?.clear?.();
  await view.render();await wait(()=>rowOf('记录屏留档·长记录')&&rowOf('记录屏留档·当天最早一条'),'record fixture rows');
  await settle(560);
  ok('测试库窗口处于可见状态（最小化时 setSize 与 :hover 都不生效）',report.windowVisible&&!win.isMinimized(),JSON.stringify({visible:win.isVisible(),minimized:win.isMinimized()}));

  const tasksPane=paneOf('tasks');ok('写作预设下两屏在场（宽屏留档的前提）',!!tasksPane&&!!paneOf('records'),JSON.stringify([...view.contentEl.querySelectorAll('.wb-pane')].map(el=>el.dataset.wbMod)));
  await qaShell.action(tasksPane,'close');await settle(600);
  const widePane=rectOf(paneOf('records'));
  ok('关屏后记录屏独占画布（宽屏留档是「记录屏自己的宽」）',!paneOf('tasks')&&widePane.w>900,JSON.stringify(widePane));
  report.widths.push({target:'wide',pane:paneOf('records').getBoundingClientRect().width,scroll:scrollOverflowAt(),overflow:overflowAt(),rowOverflow:maxOverflow('.wb-record',column()),textOverflow:maxOverflow('.wb-record-text',column())});
  const wideBad=report.widths[0].scroll.filter(item=>item.overflow>1);
  ok('1440 宽屏：文档 / 画布 / 屏 / 屏体没有横向滚动（scrollWidth ≤ clientWidth）',wideBad.length===0,JSON.stringify(wideBad));
  await shotPane('record-polish-wide');

  view.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await settle(600);
  for(const target of [587,384,368]){
   await setRecordsWidth(target);
   await wait(()=>Math.abs(Math.round(paneOf('records').getBoundingClientRect().width)-target)<=8,'records pane '+target);
   await wait(()=>!!rowOf('记录屏留档·悬停目标'),'fixture at '+target);
   const reading={target,pane:Math.round(paneOf('records').getBoundingClientRect().width),scroll:scrollOverflowAt(),overflow:overflowAt(),rowOverflow:maxOverflow('.wb-record',column()),textOverflow:maxOverflow('.wb-record-text',column()),headOverflow:maxOverflow('.wb-day-head',column()),menuRect:rectOf(rowOf('记录屏留档·悬停目标').querySelector('.wb-record-menu')),panes:[...view.contentEl.querySelectorAll('.wb-pane')].map(el=>el.dataset.wbMod+':'+Math.round(el.getBoundingClientRect().width)),paneBleed:paneBleedAt()};
   report.widths.push(reading);
   const bad=reading.scroll.filter(item=>item.overflow>1);
   ok(target+'px：文档 / 画布 / 屏 / 屏体没有横向滚动（scrollWidth ≤ clientWidth）',bad.length===0,JSON.stringify(bad));
   ok(target+'px：每一屏（含任务屏）与它的单元格 / 屏体 / 任务行都不横向溢出（共享的 .wb-cell{overflow:visible}）',reading.paneBleed.length===0,JSON.stringify({panes:reading.panes,bleed:reading.paneBleed}));
   ok(target+'px：记录行与正文都没有横向溢出',reading.rowOverflow<=1&&reading.textOverflow<=1,JSON.stringify({rows:reading.rowOverflow,text:reading.textOverflow}));
   ok(target+'px：日期头不横向溢出',reading.headOverflow<=1,String(reading.headOverflow));
   ok(target+'px：⋯ 命中区不小于 24×24',reading.menuRect.w>=24&&reading.menuRect.h>=24,JSON.stringify(reading.menuRect));
   if(target===368){
    const text=rowOf('记录屏留档·悬停目标').querySelector('.wb-record-text'),tag=text.querySelector('a.tag');
    const bounds=rectOf(tag);
    ok('368px：句中标签实际可见，正文保留标签文字',bounds?.w>0&&bounds.h>0&&text.innerText.includes('#留档'),JSON.stringify({bounds,text:text.innerText}));
   }
   await shotPane('record-polish-'+target);
  }

  await setRecordsWidth(587);
  const hoverRow=rowOf('记录屏留档·悬停目标');await ensureVisible(hoverRow);
  const hoverMenu=hoverRow.querySelector('.wb-record-menu');
  const hoverBefore={row:cssOf(hoverRow,'backgroundColor'),menu:cssOf(hoverMenu,'opacity'),display:cssOf(hoverMenu,'display'),time:cssOf(hoverRow.querySelector('.wb-record-time'),'color')};
  ok('⋯ 常驻但安静（默认半透明且不隐藏）',parseFloat(hoverBefore.menu)<1&&hoverBefore.display!=='none'&&cssOf(hoverMenu,'visibility')!=='hidden',JSON.stringify(hoverBefore));
  await hoverAt(rectOf(hoverRow));
  const hoverAfter={row:cssOf(hoverRow,'backgroundColor'),menu:cssOf(hoverMenu,'opacity'),time:cssOf(hoverRow.querySelector('.wb-record-time'),'color')};
  report.hover={before:hoverBefore,after:hoverAfter};
  ok('鼠标经过时整行换底色（真实 mouseMove + 计算样式）',hoverAfter.row!==hoverBefore.row&&rgba(hoverAfter.row)?.a>0.5,JSON.stringify(hoverAfter.row));
  ok('悬停该行时 ⋯ 恢复满强度',parseFloat(hoverAfter.menu)===1,hoverAfter.menu);
  ok('悬停只换行底色，时间列颜色不变',hoverAfter.time===hoverBefore.time,JSON.stringify({before:hoverBefore.time,after:hoverAfter.time}));
  await shotPane('record-polish-hover');
  await hoverAt({x:8,y:8,w:1,h:1});await delay(220);
  ok('鼠标离开后 ⋯ 回到安静态',parseFloat(cssOf(hoverMenu,'opacity'))<1,cssOf(hoverMenu,'opacity'));

  const victim=rowOf('记录屏留档·填充 01');
  victim.querySelector('.wb-record-menu').click();await wait(()=>document.querySelector('.menu-item'),'record menu for delete');
  [...document.querySelectorAll('.menu-item')].find(item=>item.textContent.trim()==='删除')?.click();
  await wait(()=>document.querySelector('.modal-content.wb-modal'),'delete modal');
  for(const button of document.querySelectorAll('.modal-content.wb-modal button'))if(button.textContent.trim()==='确认删除')button.click();
  await wait(()=>!!view.contentEl.querySelector('.wb-status-undo'),'undo status row');
  await wait(()=>!rowOf('记录屏留档·填充 01'),'victim row removed');
  const sticky=await(async()=>{
   for(const ratio of [0.28,0.42,0.58,0.72]){
    const host=paneBody();
    host.scrollTop=Math.round((host.scrollHeight-host.clientHeight)*ratio);
    await delay(220);
    if(host!==paneBody()||!host.isConnected)continue;
    const port=host.getBoundingClientRect();
    const undo=host.querySelector('.wb-status-undo');
    if(!undo)continue;
    const targetTop=undo.getBoundingClientRect().bottom;
    const hit=[...host.querySelectorAll('.wb-day')].map(day=>({day,head:day.querySelector('.wb-day-head')})).find(({day,head})=>{
     if(!head)return false;
     const dayBox=day.getBoundingClientRect();
     const headHeight=head.getBoundingClientRect().height;
     return headHeight>0&&dayBox.top<targetTop-8&&dayBox.bottom>=targetTop+headHeight+8&&targetTop+headHeight<=port.bottom;
    });
    if(hit)return {hit,port,undo,targetTop,ratio,scrollTop:Math.round(host.scrollTop)};
   }
   return null;
  })();
  report.sticky=sticky?{ratio:sticky.ratio,scrollTop:sticky.scrollTop,head:rectOf(sticky.hit.head),port:{top:Math.round(sticky.port.top),bottom:Math.round(sticky.port.bottom)},undo:rectOf(sticky.undo),day:rectOf(sticky.hit.day),targetTop:sticky.targetTop,dayTopVar:getComputedStyle(column()).getPropertyValue('--wb-day-top')}:null;
  ok('滚动到列表中部后找到仍有空间完整吸顶的日期分组',!!sticky,JSON.stringify(report.sticky));
  if(sticky){const head=sticky.hit.head.getBoundingClientRect();ok('吸顶的日期头完整落在可视区内',head.top>=sticky.port.top-1&&head.bottom<=sticky.port.bottom+1,JSON.stringify({head:rectOf(sticky.hit.head),port:{top:Math.round(sticky.port.top),bottom:Math.round(sticky.port.bottom)}}));
   ok('吸顶的日期头与撤销状态行不重叠',head.top>=sticky.undo.getBoundingClientRect().bottom-1,JSON.stringify({headTop:Math.round(head.top),undoBottom:Math.round(sticky.undo.getBoundingClientRect().bottom),offset:report.sticky.dayTopVar}));
   ok('吸顶的日期头紧贴撤销状态行下缘',Math.abs(head.top-sticky.targetTop)<=1,JSON.stringify(report.sticky));
   await shotPane('record-polish-sticky');}
  view.contentEl.querySelector('.wb-status-undo button')?.click();
  await wait(()=>!!rowOf('记录屏留档·填充 01'),'undo restored record');
  paneBody().scrollTop=0;await delay(200);

  const longRow=rowOf('记录屏留档·长记录');await ensureVisible(longRow);
  const longText=longRow.querySelector('.wb-record-text');const longMore=longRow.querySelector('.wb-record-more');
  const collapsedHeight=longText.getBoundingClientRect().height;
  report.clamp={collapsedHeight:Math.round(collapsedHeight),lineHeight:parseFloat(cssOf(longText,'lineHeight')),shown:getComputedStyle(longText).getPropertyValue('--wb-clamp-shown'),aria:longMore.getAttribute('aria-expanded'),label:longMore.textContent.trim()};
  ok('超长记录默认收敛并给出「展开全文」（aria-expanded=false）',longText.classList.contains('is-clamped')&&longMore.getAttribute('aria-expanded')==='false'&&longMore.textContent.trim()==='展开全文'&&!longMore.hidden,JSON.stringify(report.clamp));
  await shotPane('record-polish-clamped');
  longMore.click();await delay(240);
  report.clamp.expandedHeight=Math.round(longText.getBoundingClientRect().height);report.clamp.expandedAria=longMore.getAttribute('aria-expanded');
  ok('「展开全文」把正文完整展开（高度显著变大、按钮读出 true）',!longText.classList.contains('is-clamped')&&longMore.getAttribute('aria-expanded')==='true'&&longText.getBoundingClientRect().height>collapsedHeight*1.5,JSON.stringify(report.clamp));
  await shotPane('record-polish-expanded');
  longMore.click();await delay(240);
  ok('「收起」回到默认行高',Math.abs(longText.getBoundingClientRect().height-collapsedHeight)<2,String(Math.round(longText.getBoundingClientRect().height)));

  theme(true);await delay(420);
  const untimed=view.contentEl.querySelector('.wb-record-untimed');
  report.dark={placeholder:{absent:!untimed}};
  ok('无时间记录已退役：深色主题下不再渲染灰色「—」占位时间片',!untimed,String(!!untimed));
  const darkTimeRow=rowOf('记录屏留档·当天最早一条');await ensureVisible(darkTimeRow);
  const darkTime=darkTimeRow?.querySelector('.wb-record-time');
  const timeContrast=darkTime?contrast(flatten(...paperStack(darkTime),cssOf(darkTime,'color')),flatten(...paperStack(darkTime))):0;
  report.dark.timeSlice={text:darkTime?.textContent,title:darkTime?.getAttribute('title'),contrast:Number(timeContrast.toFixed(2))};
  ok('深色主题下时间片文字对比度达标（'+report.dark.timeSlice.contrast+':1 ≥ 3）',!!darkTime&&timeContrast>=3,JSON.stringify(report.dark.timeSlice));
  const darkRow=rowOf('记录屏留档·悬停目标');await ensureVisible(darkRow);
  const darkStack=paperStack(darkRow);const darkBase=flatten(...darkStack);
  const darkBefore=cssOf(darkRow,'backgroundColor');await hoverAt(rectOf(darkRow));const darkAfter=cssOf(darkRow,'backgroundColor');
  const darkHover=flatten(...darkStack,darkAfter);const darkDelta=channelDelta(darkHover,darkBase);
  report.dark.hover={before:darkBefore,after:darkAfter,base:`rgb(${darkBase.r}, ${darkBase.g}, ${darkBase.b})`,hovered:`rgb(${darkHover.r}, ${darkHover.g}, ${darkHover.b})`,delta:darkDelta};
  ok('深色主题下整行悬停同样换底色（合成后与底色有可见差 '+darkDelta+'/255）',darkAfter!==darkBefore&&darkDelta>=6,JSON.stringify(report.dark.hover));
  const darkSearch=view.contentEl.querySelector('[data-wb-focus="records-search"]');darkSearch.value='填充 02';darkSearch.dispatchEvent(new Event('input',{bubbles:true}));
  await wait(()=>!!view.contentEl.querySelector('.wb-record-text mark.wb-hit'),'dark hit mark');
  const hitMark=view.contentEl.querySelector('.wb-record-text mark.wb-hit');const hitRow=hitMark.closest('.wb-record');
  const hitPaper=flatten(...paperStack(hitRow));const hitBase=flatten(...paperStack(hitRow),cssOf(hitRow,'backgroundColor'));const hitBg=flatten(...paperStack(hitRow),cssOf(hitMark,'backgroundColor'));
  report.dark.hit={background:cssOf(hitMark,'backgroundColor'),rowBackground:cssOf(hitRow,'backgroundColor'),color:cssOf(hitMark,'color'),base:`rgb(${hitBase.r}, ${hitBase.g}, ${hitBase.b})`,highlight:`rgb(${hitBg.r}, ${hitBg.g}, ${hitBg.b})`,delta:channelDelta(hitBg,hitBase)};
  ok('深色主题下命中高亮有底色且文字不透明（合成差 '+report.dark.hit.delta+'/255）',report.dark.hit.background!==report.dark.hit.rowBackground&&report.dark.hit.delta>=6&&rgba(report.dark.hit.color)?.a!==0,JSON.stringify(report.dark.hit));
  await shotPane('record-polish-dark');
  darkSearch.value='';darkSearch.dispatchEvent(new Event('input',{bubbles:true}));await delay(420);
  theme(false);await delay(300);

  const anchor=()=>{try{if(typeof activeDocument!=='undefined'&&activeDocument!==document){activeWindow=window;activeDocument=document;}}catch{}};
  anchor();
  ok('宿主命令面板可用（command-palette:open 已注册）',!!app.commands.commands['command-palette:open'],String(!!app.commands.commands['command-palette:open']));
  const captureCommand=app.commands.commands['daily-workbench:capture'];
  ok('快速记录已注册为宿主命令（daily-workbench:capture，命令名含「快速记录」）',!!captureCommand&&String(captureCommand.name).includes('快速记录'),JSON.stringify({id:'daily-workbench:capture',name:captureCommand?.name}));
  let defaultHotkeys='n/a';try{defaultHotkeys=app.hotkeyManager?.getDefaultHotkeys?.('daily-workbench:capture');}catch{}
  report.defaultHotkeys=defaultHotkeys===undefined?null:defaultHotkeys;
  ok('闪记没有预置默认热键（交使用者自行绑定，不与宿主默认热键冲突）',!report.defaultHotkeys||report.defaultHotkeys.length===0,JSON.stringify(report.defaultHotkeys));
  let paletteUi=false;
  try{
   app.commands.executeCommandById('command-palette:open');
   await wait(()=>!!document.querySelector('.prompt-input'),'command palette');
   const paletteInput=document.querySelector('.prompt-input');paletteInput.value='快速记录';paletteInput.dispatchEvent(new Event('input',{bubbles:true}));
   await wait(()=>[...document.querySelectorAll('.suggestion-item')].some(el=>el.textContent.includes('快速记录')),'palette hit 快速记录');
   report.palette={hits:[...document.querySelectorAll('.suggestion-item')].map(el=>el.textContent.trim()),root:(document.querySelector('.prompt')?'prompt':document.querySelector('.prompt-container')?'prompt-container':'modal-container')};
   ok('命令面板里搜「快速记录」能搜到这条命令',report.palette.hits.some(text=>text.includes('快速记录')),JSON.stringify(report.palette.hits));
   await shotCrop('record-polish-palette',document.querySelector('.prompt')||document.querySelector('.prompt-container'));
   const hit=[...document.querySelectorAll('.suggestion-item')].find(el=>el.textContent.includes('快速记录'));hit.click();
   await wait(()=>!!document.querySelector('.modal-content.wb-modal'),'capture modal from palette');
   const captureModal=document.querySelector('.modal-content.wb-modal');
   const destination=captureModal.querySelector('.wb-destination')?.textContent.trim()||'';
   report.palette.modalTitle=(captureModal.closest('.modal')||document).querySelector('.modal-title')?.textContent;
   report.palette.destination=destination;
   ok('执行面板里的「快速记录」打开闪记模态',report.palette.modalTitle==='闪记',JSON.stringify(report.palette.modalTitle));
   ok('闪记模态写明写入目标（今日日记的「记录」章节）',destination.includes('将写入')&&destination.includes('记录'),destination);
   await shotCrop('record-polish-capture-modal',captureModal);
   paletteUi=true;
  }catch(error){report.paletteError=String(error?.message||error);report.skipped.push('命令面板 UI 路径（'+report.paletteError+'）：退回命令清单 API 与直接执行命令核对');}
  report.paletteUi=paletteUi;
  if(!paletteUi){
   try{app.commands.executeCommandById('daily-workbench:capture');await wait(()=>!!document.querySelector('.modal-content.wb-modal'),'capture modal from command id');ok('执行命令 daily-workbench:capture 打开闪记模态（面板 UI 驱动失败时的回退口径）',document.querySelector('.modal-title')?.textContent==='闪记',String(document.querySelector('.modal-title')?.textContent));}catch(error){ok('执行命令 daily-workbench:capture 打开闪记模态',false,String(error?.message||error));}
  }
  await closeModals();

  const access=window.qaHomeAccess?.summary();if(access){report.access=access;ok('没有禁止访问',access.blocked===0,JSON.stringify(access));ok('没有全库枚举',access.broadEnumeration===0,String(access.broadEnumeration));}
  report.passed=report.checks.filter(check=>check.pass).length;report.failed=report.checks.filter(check=>!check.pass);
  await save(output+'/record-polish.json',Buffer.from(JSON.stringify(report,null,2),'utf8'));
  return {passed:report.passed,failed:report.failed.map(check=>check.label),skipped:report.skipped,shots:report.shots,widths:report.widths,sticky:report.sticky,clamp:report.clamp,dark:report.dark,hover:report.hover,paletteUi:report.paletteUi,palette:report.palette,outputDir:output};
 }finally{
  theme(dark);
  await closeModals();
  const live=app.plugins.plugins['daily-workbench']||p;
  const current=app.workspace.getLeavesOfType('daily-workbench')[0]?.view;
  if(current){current.recordText='';current.recordRange='all';current.recordLimit=20;current.recordMessage='';current.recordUndo=undefined;current.expandedRecords?.clear?.();await current.render();}
  live.settings=original;await live.save();
  for(const path of demoFiles){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  live.records.resetIndex();live.data.invalidate();
  win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttled);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

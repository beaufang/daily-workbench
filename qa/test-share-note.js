(async()=>{
 const fs=require('fs'),qa=eval(fs.readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {assert,wait,click,closeModal,type,btn}=qa;
 const win=require('@electron/remote').getCurrentWindow(),bounds=win.getBounds(),maximized=win.isMaximized();
 const root=()=>document.querySelector('.wb-share');
 const img=()=>root()?.querySelector('.wb-share-preview');
 const ready=async previous=>wait(()=>img()?.complete&&img().naturalWidth===1600&&img().src!==previous&&img(),'PNG');
 const command=async()=>{
  assert(app.commands.executeCommandById('daily-workbench:share-note-image'),'命令可用');
  return ready('');
 };
 const folder=globalThis.qaCaptureRoot;
 const key='daily-workbench:share-style',preference=app.loadLocalStorage(key);
 const baselineAuthor=qa.plugin.settings.shareAuthor;
 fs.mkdirSync(folder,{recursive:true});
 const sample='# 允许自己慢一点\n\n今天绕远路回家，沿河走了四十分钟。风从桥洞里穿过，水面上全是碎金。\n\n> 有些风景，只在步行的速度里出现。\n\n回家后，我在日历上圈出一个下午，写下四个字：==留给自己==。';
 const essay=['# 如何用==一页纸的方法==读懂一篇论文',
  '读论文的时候，我们很容易把精力花在逐句翻译上。读完最后一页，回头却说不清作者解决了什么问题。换一种读法：拿出一张白纸，先把真正想知道的事写下来。',
  '纸的上半部留给问题和方法，下半部留给证据与疑问。写不下的时候，先试着删掉一句无关紧要的背景介绍。',
  '## 先看图，还是先看摘要？',
  '拿到一篇实验论文，我会先翻到结果页，找到作者最想让我看见的那张图。读横轴和纵轴，辨认每条线代表的实验条件，再用自己的话复述一次变化的方向。',
  '回到摘要，找出与这张图对应的那句话。如果作者说新方法有明显优势，就要追问：和什么比较？样本有多大？优势在什么条件下消失？',
  '## 把结论写成一个问题',
  '有些论文的标题写得很宽泛，真正的证据却很具体。比如一项关于记忆的研究，可能只测了二十名学生在短时间内记住单词的数量。',
  '> 把论文合上。如果还能用两句话说清它的发现和局限，这一页纸就有了价值。',
  '## 留下一个反例',
  '最后，在纸的右下角留一点位置，写下一个可能推翻结论的场景。下次遇到相近的研究，就从这里开始读。'
 ].join('\n\n');
 const richNote=['# 本周产品思考：==做减法==比做加法难十倍',
  '很多工具越做越重，不是因为团队不懂极简，而是因为**每一个新增按钮背后都有一个真实用户**。',
  '> 好的设计不是没有东西可加，而是没有东西可减。',
  '## 三个自检清单',
  '- [x] 默认路径是否 3 秒内就能看懂？',
  '- [x] 高频操作是否放在指尖最近的位置？',
  '- [ ] 是否用 `视觉层次` 替代了多余的边框和文字说明？',
  '## 一条经验',
  '把页面截一张图缩小到 25%，如果第一眼抓不住重点，就该先砍掉一半装饰元素。'
 ].join('\n\n');
 const article=sample+'\n\n'+('## 再走一段\n\n后来才发现，那条小路一直通向旧书店。\n\n'.repeat(12));
 const file=await app.vault.create('QA-share-'+Date.now()+'.md',article);
 const leaf=app.workspace.getLeaf('tab'),saved=[];
 const capture=async name=>{
  await new Promise(resolve=>setTimeout(resolve,280));
  const rect=root().closest('.modal').getBoundingClientRect();
  const shot=await win.webContents.capturePage({x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.width),height:Math.round(rect.height)});
  fs.writeFileSync(folder+'/'+name+'.png',shot.toPNG());
 };
 try{
  app.saveLocalStorage(key,null);
  qa.plugin.settings.shareAuthor='';await qa.plugin.save();
  await leaf.openFile(file,{active:false,state:{mode:'source'}});
  app.workspace.setActiveLeaf(leaf,{focus:false});
  await wait(()=>leaf.view.editor?.getValue()===article,'笔记就绪');
  const editor=leaf.view.editor;
  editor.setSelection({line:0,ch:0},editor.offsetToPos(sample.length));
  await command();
  assert(root().querySelector('textarea').value==='允许自己慢一点','选区标题');
  const choices=Array.from(root().querySelectorAll('.wb-share-theme'));
  assert(choices.map(b=>b.ariaLabel).join(',')==='Obsidian 主题,工作台主题,精装,美术馆,墨夜,霜玫,杏纱,暮霭','动态主题加六款成品样式');
  assert(choices[2].getAttribute('aria-pressed')==='true','首次打开默认精装');
  assert(!/自定义|配色效果|排版模板/.test(root().textContent),'无需二次选配色');
  const checkGrid=()=>{
   const rects=choices.map(b=>b.getBoundingClientRect());
   const topRow=rects.slice(0,2),grid=rects.slice(2);
   assert(new Set(topRow.map(r=>Math.round(r.top))).size===1&&topRow[0].bottom<=grid[0].top+1,'Obsidian 主题与工作台主题并排置顶');
   assert(topRow.every(r=>r.width>=120&&r.height>=40),'顶部双主题卡尺寸可点击');
   assert(new Set(grid.map(r=>Math.round(r.top))).size===2&&new Set(grid.map(r=>Math.round(r.left))).size===3,'六款样式两行三列');
   assert(grid.every(r=>r.height>=40&&r.width>=80),'样式卡尺寸可点击');
  };
  checkGrid();
  const specimens=()=>Array.from(root().querySelectorAll('.wb-share-theme'),b=>b.querySelector('canvas').toDataURL());
  const nativeSpecimens=specimens();
  assert(new Set(nativeSpecimens).size===8,'八款缩略图各不相同');
  const old=img().src;
  type(root().querySelector('input'),'林间来信');
  await ready(old);
  for(const b of choices){
   const before=img().src;b.click();await ready(before);
   assert(img().naturalHeight===2000&&root().querySelector('.wb-share-pager').textContent.includes('1 / 1'),b.ariaLabel+' 单页');
   assert(b.getAttribute('aria-pressed')==='true'&&choices.filter(item=>item.getAttribute('aria-pressed')==='true').length===1,b.ariaLabel+' 单选');
   assert(specimens().every((url,i)=>url===nativeSpecimens[i]),b.ariaLabel+' 缩略图稳定');
   assert(app.loadLocalStorage(key)!==null,b.ariaLabel+' 写入设备偏好');
   const blob=await (await fetch(img().src)).arrayBuffer();
   fs.writeFileSync(folder+'/'+b.ariaLabel+'.png',Buffer.from(blob));
  }
  const beforeRose=img().src;
  choices[6].click();choices[3].click();choices[5].click();await ready(beforeRose);
  assert(choices[5].getAttribute('aria-pressed')==='true','快速切换样式以最后一次为准');
  assert(root().querySelector('.wb-share-pager').hidden,'单页隐藏翻页控件');
  await capture('desktop');
  assert(Buffer.from(await (await fetch(img().src)).arrayBuffer()).equals(fs.readFileSync(folder+'/霜玫.png')),'再次选择霜玫，导出一致');
  const imgBeforeSize=img().src;
  await click(()=>btn(root(),'大字'),'放大字号');
  await ready(imgBeforeSize);
  root().querySelector('.wb-share-zoom').click();
  const detail=await wait(()=>document.querySelector('.wb-share-detail img'),'放大预览');
  assert(detail.src===img().src,'放大查看同一张图片');
  detail.click();await wait(()=>!document.querySelector('.wb-share-detail'),'关闭放大预览');
  if(maximized){win.unmaximize();await wait(()=>!win.isMaximized(),'退出最大化');}
  win.setSize(500,850);
  await wait(()=>innerWidth<=520,'窄窗');
  await capture('narrow');checkGrid();
  assert(root().scrollWidth<=root().clientWidth+1,'窄窗不横溢');
  await closeModal(root(),'关闭选区');await wait(()=>!root(),'选区关闭');
  assert(!leaf.view.containerEl.querySelector('.wb-share-article'),'桌面文章不增加手机按钮');
  const remote='# 整篇文章\n\n![](https://images.example.invalid/photo?width=300)\n\n选中的文字';
  const mobileFile=await app.vault.create('QA-mobile-share-'+Date.now()+'.md',remote);
  const mobile=app.workspace.getLeaf('tab');
  try{
   await mobile.openFile(mobileFile,{active:false,state:{mode:'source'}});
   const holder=mobile.view.containerEl;
   holder.classList.add('is-phone','is-mobile');
   app.workspace.setActiveLeaf(mobile,{focus:false});
   await wait(()=>mobile.view.editor?.getValue()===remote,'手机文章就绪');
   mobile.view.editor.setSelection({line:4,ch:0},{line:4,ch:5});
   assert(!holder.querySelector('.wb-share-article'),'手机文章不显示正文上方分享按钮');
   const moreBtn=holder.querySelector('.view-action[aria-label="更多选项"], .view-action[aria-label="More options"]');
   assert(moreBtn,'笔记标题栏存在更多选项入口');
   moreBtn.click();
   await qa.menu(qa.plugin.t('shareImage'));await ready('');
   assert(root().querySelector('textarea').value==='整篇文章','文件菜单整篇分享忽略选区');
   assert(root().querySelector('.wb-share-load')?.textContent.includes('加载外链图片'),'含无扩展名的图床链接时先让用户选择是否加载');
   await capture('mobile-share');
   await closeModal(root(),'关闭手机分享');await wait(()=>!root(),'手机分享关闭');
  }finally{
   app.workspace.setActiveLeaf(leaf,{focus:false});
   mobile.detach();await app.vault.delete(mobileFile);
  }
  editor.setCursor({line:0,ch:0});
  await command();
  assert(root().querySelector('.wb-share-theme[aria-pressed=true]').ariaLabel==='霜玫','重新打开沿用上次样式');
  assert(!root().querySelector('input').value,'不会保存署名');
  const change=img().src;
  await click(()=>btn(root(),'1:1 方形'),'选择方形');await ready(change);
  const total=Number(root().querySelector('.wb-share-pager').textContent.split('/').pop());
  assert(total>1&&img().naturalHeight===1600&&!root().querySelector('.wb-share-pager').hidden,'多页方形显示翻页控件');
  const cover=Buffer.from(await (await fetch(img().src)).arrayBuffer());
  const first=img().src;
  root().querySelector('.wb-share-pager button:last-child').click();await ready(first);
  assert(root().querySelector('.wb-share-pager').textContent.startsWith('2 /'),'翻页');
  const preview=Buffer.from(await (await fetch(img().src)).arrayBuffer());
  const onCreate=app.vault.on('create',f=>{if(/^Note-\d+-\d+\.png$/.test(f.name))saved.push(f);});
  try{
   await click(()=>btn(root(),'保存全部到附件'),'保存');
   await wait(()=>root().textContent.includes('已保存 '+total+' 张到'),'保存完成');
  }finally{app.vault.offref(onCreate);}
  assert(saved.length===total,'全部分页落盘');
  assert(cover.equals(Buffer.from(await app.vault.readBinary(saved[0]))),'重新绘制第一页与初次预览逐字节相同');
  assert(preview.equals(Buffer.from(await app.vault.readBinary(saved[1]))),'保存与预览逐字节相同');
  assert(await app.vault.read(file)===article,'笔记原文不变');
  fs.writeFileSync(folder+'/page-2.png',preview);
  await closeModal(root(),'关闭整篇');await wait(()=>!root(),'整篇关闭');
  win.setBounds(bounds);if(maximized)win.maximize();
  const table=[
   '# 读书会计划','',
   '| 阶段 | 活动 | 目标 |','| --- | --- | --- |',
   '| **选书准备** | ① 个人提名（Nominations） | ==说明推荐理由== |',
   '| | ② 投票（Voting） | 选出本月共读书目 |',
   '| **小组讨论** | ③ 问题清单（Questions） | 写下最想讨论的三个问题 |',
   '| | ④ 交流（Discussion） | 比较不同的理解和例子 |',
   '| **读后回顾** | ⑤ 复盘（Reflection） | 写下一个可以立即实践的想法 |'
  ].join('\n');
  editor.setValue(table);
  await wait(()=>editor.getValue()===table,'表格笔记');
  editor.setCursor({line:0,ch:0});await command();
  assert(root().querySelector('.wb-share-pager').textContent.includes('1 / 1'),'带空单元格和强调的三列表格单页显示');
  fs.writeFileSync(folder+'/table.png',Buffer.from(await (await fetch(img().src)).arrayBuffer()));
  await closeModal(root(),'关闭表格');await wait(()=>!root(),'表格关闭');
  const flow=['# 问题处理流程','','~~~mermaid','flowchart TD',' %% 备注',' A[收集问题] --> B{已有答案？}',' B -->|有| C[写下结论]',' B -->|无| D[继续查证]','~~~','','把待查的问题留到下次讨论。'].join('\n');
  editor.setValue(flow);await wait(()=>editor.getValue()===flow,'流程图笔记');
  editor.setCursor({line:0,ch:0});await command();
  const diagramThemes=Array.from(root().querySelectorAll('.wb-share-theme'));
  const palette=[null,'#4a653c','#a43321','#2149ae','#e2b878','#395788','#8f4f42','#ffdbbb'];
  const colorPixels=(color)=>{
   const canvas=createEl('canvas');canvas.width=1600;canvas.height=2000;
   const ctx=canvas.getContext('2d');ctx.drawImage(img(),0,0);
   const pixels=ctx.getImageData(320,480,1100,1000).data;
   const rgb=parseInt(color.slice(1),16);
   let matches=0;
   for(let i=0;i<pixels.length;i+=4)if(((pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2])===rgb)matches++;
   return matches;
  };
  for(const [i,b] of diagramThemes.entries()){
   const before=img().src;b.click();await ready(before);
   if(palette[i])assert(!root().querySelector('.wb-share-warning:not([hidden])')&&colorPixels(palette[i])>500,b.ariaLabel+' 的 PNG 中有模板配色的流程图边框');
   else assert(!root().querySelector('.wb-share-warning:not([hidden])'),b.ariaLabel+' 流程图正常绘制');
   assert(root().querySelector('.wb-share-pager').textContent.includes('1 / 1'),b.ariaLabel+' 流程图完整单页');
   fs.writeFileSync(folder+'/mermaid-'+b.ariaLabel+'.png',Buffer.from(await (await fetch(img().src)).arrayBuffer()));
  }
  const previousTheme=img().src;
  diagramThemes[4].click();diagramThemes[5].click();await ready(previousTheme);
  assert(colorPixels(palette[5])>500,'连续切换模板保留最后的图表配色');
  await closeModal(root(),'关闭流程图');await wait(()=>!root(),'流程图关闭');
  const mixed=['# 讨论记录','','~~~mermaid','sequenceDiagram',' 小林->>小雨: 明天开会吗？',' 小雨-->>小林: 好的','~~~','','~~~mermaid','not-a-graph','~~~','','会议结束。'].join('\n');
  editor.setValue(mixed);await wait(()=>editor.getValue()===mixed,'混合图表笔记');
  editor.setCursor({line:0,ch:0});await command();
  assert(root().querySelector('.wb-share-warning:not([hidden])')?.textContent.includes('1 张 Mermaid 图未能绘制'),'仅无效图表回退源码并提示');
  fs.writeFileSync(folder+'/mermaid-fallback.png',Buffer.from(await (await fetch(img().src)).arrayBuffer()));
  await closeModal(root(),'关闭混合图表');await wait(()=>!root(),'混合图表关闭');
  await editor.setValue(essay);
  await wait(()=>editor.getValue()===essay,'长文编辑');
  editor.setCursor({line:0,ch:0});await command();
  const essayChoices=Array.from(root().querySelectorAll('.wb-share-theme'));
  const previous=img().src;
  type(root().querySelector('textarea'),'如何用\n==一页纸的方法==\n读懂一篇论文');
  await ready(previous);
  for(const b of essayChoices){
   const before=img().src;b.click();await ready(before);
   assert(img().naturalHeight===2000&&img().naturalWidth===1600,b.ariaLabel+' 长文尺寸');
   fs.writeFileSync(folder+'/essay-'+b.ariaLabel+'.png',Buffer.from(await (await fetch(img().src)).arrayBuffer()));
  }
  await closeModal(root(),'关闭长文');await wait(()=>!root(),'长文关闭');
  await editor.setValue(richNote);
  await wait(()=>editor.getValue()===richNote,'结构化笔记');
  editor.setCursor({line:0,ch:0});await command();
  const richOld=img().src;type(root().querySelector('input'),'产品手记');await ready(richOld);
  for(const b of root().querySelectorAll('.wb-share-theme')){
   const before=img().src;b.click();await ready(before);
   fs.writeFileSync(folder+'/rich-'+b.ariaLabel+'.png',Buffer.from(await (await fetch(img().src)).arrayBuffer()));
  }
  await closeModal(root(),'关闭结构化笔记');await wait(()=>!root(),'结构化笔记关闭');
  const excerpt='真正让人长大的，不是宏大的计划，而是日复一日==微小的诚实==。';
  editor.setValue(excerpt);
  await wait(()=>editor.getValue()===excerpt,'摘录就绪');
  editor.setSelection({line:0,ch:0},editor.offsetToPos(excerpt.length));
  await command();
  const excerptOld=img().src;type(root().querySelector('input'),'林深 · 随笔手记');await ready(excerptOld);
  for(const b of root().querySelectorAll('.wb-share-theme')){
   const before=img().src;b.click();await ready(before);
   assert(root().querySelector('.wb-share-pager').textContent.includes('1 / 1'),b.ariaLabel+' 摘录单页');
   fs.writeFileSync(folder+'/excerpt-'+b.ariaLabel+'.png',Buffer.from(await (await fetch(img().src)).arrayBuffer()));
  }
  await closeModal(root(),'关闭摘录');await wait(()=>!root(),'摘录关闭');
  const daily=await qa.plugin.capture.preview('daily');
  const comment='《湖边手记》—— 清晨\n1. 跑到木桥时，天刚亮，桥下的水很静，可以看清对岸的树影。沿着北岸多走了一段，发现一条从没留意过的小路。\n2. 经过湿地时听到了几种不同的鸟叫。停下来听了两分钟，才发现有一只就藏在身边的芦苇里。\n3. 下次带上望远镜，早点出门，看看晨雾散去之前的湖面。';
  const diary='## 记录\n### 08:00:00\n今早沿湖慢跑。\n### 08:10:00\n另一条不应出现的记录。\n### 08:20:00\n[['+daily.path.slice(0,-3)+'#08:00:00|批注]]\n'+comment+'\n';
  await qa.write(daily.path,diary);
  const home=await qa.home(),entries=qa.definitions(home);
  await click(()=>entries.record('今早沿湖慢跑')?.querySelector('.wb-record-menu'),'记录操作');
  await qa.menu(qa.plugin.t('shareImage'));await ready('');
  assert(root().querySelector('textarea').value===''&&root().querySelector('.wb-share-pager').textContent.includes('1 / 1'),'单条记录不带日记标题');
  for(const b of root().querySelectorAll('.wb-share-theme')){
   const before=img().src;b.click();await ready(before);
   fs.writeFileSync(folder+'/short-'+b.ariaLabel+'.png',Buffer.from(await (await fetch(img().src)).arrayBuffer()));
  }
  await closeModal(root(),'关闭记录');await wait(()=>!root(),'记录关闭');
  await click(()=>entries.record('跑到木桥时')?.querySelector('.wb-record-menu'),'批注操作');
  await qa.menu(qa.plugin.t('shareImage'));await ready('');
  assert(root().querySelector('textarea').value==='','批注不从书名或分隔符自动提取标题');
  for(const b of root().querySelectorAll('.wb-share-theme')){
   const before=img().src;b.click();await ready(before);
   assert(root().querySelector('.wb-share-pager').textContent.includes('1 / 1'),b.ariaLabel+' 批注单页');
   fs.writeFileSync(folder+'/annotation-'+b.ariaLabel+'.png',Buffer.from(await (await fetch(img().src)).arrayBuffer()));
  }
  qa.plugin.setRecordPrivacy(true);await wait(()=>!root(),'隐私模式关闭预览');
  assert(await qa.read(daily.path)===diary,'分享记录未改日记');
  qa.plugin.setRecordPrivacy(false);
  app.workspace.setActiveLeaf(leaf,{focus:false});
  await command();
  const authorInput=()=>root().querySelector('input');
  const authorBtn=()=>root().querySelector('.wb-share-author-action');
  const diskSettings=async()=>JSON.parse(await app.vault.adapter.read('.obsidian/plugins/daily-workbench/data.json'));
  type(authorInput(),'默认手记');
  await wait(()=>authorBtn()?.textContent.trim()==='设为默认'&&!authorBtn().disabled,'显示设为默认按钮');
  authorBtn().click();
  await wait(()=>qa.plugin.settings.shareAuthor==='默认手记'&&authorBtn()?.textContent.trim()==='清除默认','保存默认署名');
  assert((await diskSettings()).shareAuthor==='默认手记','默认署名写入共享配置');
  await closeModal(root(),'关闭分享默认署名');await wait(()=>!root(),'弹窗已关闭');
  await command();
  assert(authorInput().value==='默认手记','重开分享弹窗自动填入默认署名');
  await closeModal(root(),'关闭二次打开');await wait(()=>!root(),'二次关闭');
  qa.plugin.openSettings();
  await wait(()=>app.setting.activeTab?.containerEl?.querySelector('[data-wb-setting="share-author"]'),'设置页署名控件');
  const settingInput=app.setting.activeTab.containerEl.querySelector('[data-wb-setting="share-author"]');
  assert(settingInput.value==='默认手记','设置页回显默认署名');
  settingInput.value='设置页署名';
  settingInput.dispatchEvent(new settingInput.ownerDocument.defaultView.Event('input',{bubbles:true}));
  settingInput.dispatchEvent(new settingInput.ownerDocument.defaultView.Event('change',{bubbles:true}));
  await wait(()=>qa.plugin.settings.shareAuthor==='设置页署名'&&app.setting.activeTab.containerEl.getAttribute('aria-busy')==='false','设置页保存默认署名');
  app.setting.close();
  await wait(()=>!app.setting.activeTab,'关闭设置页');
  await command();
  assert(authorInput().value==='设置页署名','分享弹窗同步读取设置页署名');
  await click(authorBtn,'清除默认署名');
  await wait(()=>qa.plugin.settings.shareAuthor===''&&root().querySelector('.wb-share-author-bar')?.textContent.includes('设为默认'),'清除后恢复可设为默认');
  await closeModal(root(),'关闭清除验证');await wait(()=>!root(),'清除验证关闭');
  await command();
  assert(!authorInput().value,'清除后重开不再带出署名');
  return {passed:qa.results.length,results:qa.results};
 }finally{
  app.setting.close();
  qa.plugin.settings.shareAuthor=baselineAuthor;await qa.plugin.save();
  app.saveLocalStorage(key,preference);
  if(root())await closeModal(root(),'关闭分享');
  qa.plugin.setRecordPrivacy(false);await qa.cleanup();
  leaf.detach();
  for(const f of [...saved,file])await app.vault.delete(f);
  win.setBounds(bounds);if(maximized&&!win.isMaximized())win.maximize();
 }
})().catch(error=>({error:error.message,stack:error.stack}))

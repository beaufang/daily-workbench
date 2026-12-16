(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,assert,wait,click,closeModal,read}=qa;
 const win=require('@electron/remote').getCurrentWindow();
 const bounds=win.getBounds(),maximized=win.isMaximized();
 const dark=document.body.classList.contains('theme-dark');
 const foldersBefore=[...p.settings.reviewVaultFolders],excludedBefore=[...p.settings.policy.excludePaths];
 const folder='Notes/QA-Highlight-Review',emptyFolder=folder+'/Empty',excludedFolder=folder+'/Excluded';
 const outside='Notes/QA-Highlight-Outside.md';
 const tick=String.fromCharCode(96),fence=tick.repeat(3);
 const samples=[
  {path:folder+'/阅读笔记.md',marks:[
   {marker:'🔴',text:'先写清楚 **问题**，再看 🔴 标出的分歧。',color:'red'},
   {marker:'🟡\uFE0F ',text:'保留 **论据**，方便下次查阅。',color:'yellow'},
   {marker:'🟠',text:'给关键结论留一条 **原文链接**。',color:'orange'},
  ]},
  {path:folder+'/发布复盘.md',marks:[
   {marker:'🟡',text:'从 **恢复步骤** 倒推演练范围。',color:'yellow'},
   {marker:'',text:tick+'🔴'+tick+' 是代码里的符号，核对 **运行日志**。'},
   {marker:'',text:'把 **未解问题** 🟡 留给下一次复盘。'},
  ]},
 ];
 const displayText=text=>text.replaceAll('**','').replaceAll(tick,'');
 const expectedColors=new Map(samples.flatMap(sample=>sample.marks.map(mark=>[displayText(mark.text),mark.color])));
 const made=[],screenshots=[];
 const failures=[];
 const restore=async action=>{
  try{await action();}catch(error){failures.push(error);}
 };
 const removeEmptyFolder=async relativePath=>{
  const fs=require('fs').promises,path=require('path');
  const base=path.resolve(app.vault.adapter.basePath);
  const root=await fs.realpath(base);
  const target=path.resolve(root,relativePath);
  const child=path.relative(root,target);
  if(path.relative(base,root)||!child||path.isAbsolute(child)||child.split(path.sep)[0]==='..')throw Error('Fixture folder outside the QA vault');
  if(path.relative(target,await fs.realpath(target)))throw Error('Fixture folder resolves to another path');
  await fs.rmdir(target);
 };
 const visits=[];
 const priorRead=p.data.read;
 const rememberRead=function(path){visits.push(path);return priorRead.call(this,path);};
 const modal=()=>document.querySelector('.wb-record-review');
 const control=key=>modal()?.querySelector('[data-wb-focus="'+key+'"]');
 const excerpts=()=>Array.from(modal()?.querySelectorAll('.wb-review-highlight')??[]);
 const batch=()=>excerpts().map(el=>el.textContent.trim());
 const checkExcerptColors=label=>{
  const rendered=excerpts().map(el=>({text:el.textContent.trim(),color:el.dataset.highlightColor,background:getComputedStyle(el).backgroundColor}));
  assert(rendered.length===3&&rendered.every(({text})=>expectedColors.has(text)),label+'保留正文和行内圆点，省略段首颜色标记');
  assert(rendered.every(({text,color})=>color===expectedColors.get(text)),label+'按段首标记设置颜色');
  return rendered;
 };
 const setTheme=isDark=>{
  document.body.classList.toggle('theme-dark',isDark);
  document.body.classList.toggle('theme-light',!isDark);
 };
 const resizeForCapture=async(width,height,ready,label)=>{
  if(win.isMinimized()||!win.isVisible())win.showInactive();
  if(win.isMaximized())win.unmaximize();
  await wait(()=>win.isVisible()&&!win.isMinimized()&&!win.isMaximized(),label+'窗口可调整');
  await wait(()=>{
   if(Math.abs(win.getBounds().width-width)<=4)return ready();
   win.setSize(width,height);
   return false;
  },label+'窗口尺寸就绪');
 };
 const capture=async name=>{
  const m=modal().closest('.modal');
  const {left,top,right,bottom}=m.getBoundingClientRect();
  const x=Math.ceil(Math.max(0,left)),y=Math.ceil(Math.max(0,top));
  const image=await win.webContents.capturePage({x,y,width:Math.floor(Math.min(right,innerWidth))-x,height:Math.floor(Math.min(bottom,innerHeight))-y});
  assert(!image.isEmpty(),'高亮回顾截图可读 '+name);
  const path=globalThis.qaCaptureRoot+'/'+name+'.png';
  require('fs').writeFileSync(path,image.toPNG());screenshots.push(path);
 };
 const create=async(path,text)=>{
  if(app.vault.getAbstractFileByPath(path))throw Error('Fixture already exists: '+path);
  const file=text===undefined?await app.vault.createFolder(path):await app.vault.create(path,text);
  made.push(file);
  return file;
 };
 try{
  if(!app.vault.getAbstractFileByPath('Notes'))await create('Notes');
  await create(folder);await create(emptyFolder);await create(excludedFolder);
  for(const sample of samples){
   sample.text=['---','probe: "==属性中的标记=="','---',fence+'md','==代码中的标记==',fence,'%% ==注释中的标记== %%','','# 摘录','',...sample.marks.map(mark=>'回顾 =='+mark.marker+mark.text+'=='),''].join('\n');
   await create(sample.path,sample.text);
  }
  await create(emptyFolder+'/空笔记.md','这篇笔记还没有高亮。\n');
  await create(excludedFolder+'/排除笔记.md','==排除目录高亮==\n');
  await create(outside,'==范围外高亮==\n');
  p.settings.policy.excludePaths=[...excludedBefore,excludedFolder];
  p.settings.reviewVaultFolders=[folder,emptyFolder];
  await p.save();
  const home=await qa.home();
  const {control:homeControl}=qa.definitions(home);
  await click(()=>homeControl('records-review'),'打开记录栏回顾');
  p.data.read=rememberRead;
  await click(()=>control('review-mode-highlights'),'切换到笔记高亮');
  await wait(()=>control('review-highlight-source-2'),'首批三张高亮卡片就绪');
  assert(control('review-mode-highlights').getAttribute('aria-pressed')==='true','笔记高亮以选中按钮状态呈现');
  const first=checkExcerptColors('首批高亮');
  const cards=excerpts().map(el=>el.closest('article'));
  const titles=cards.map(card=>card.querySelector('header button'));
  assert(excerpts().every(el=>el.querySelector('strong'))&&titles.every(title=>title?.textContent.trim()),'摘录保留行内格式并注明笔记名');
  assert(excerpts().every(el=>getComputedStyle(el).borderRadius==='6px'),'高亮摘录沿用工作台的控件圆角');
  assert(titles.every(title=>title instanceof HTMLButtonElement&&!title.disabled&&title.tabIndex===0&&title.getAttribute('aria-description')==='打开原文中的高亮'),'笔记标题是可用 Tab 聚焦的原文入口');
  assert(cards.every(card=>card.querySelectorAll('button').length===2&&card.querySelector('.wb-highlight-annotate-btn')&&!card.textContent.includes('定位原文')),'高亮卡片提供原文标题与批注入口');
  assert(visits.every(path=>path!==outside&&!path.startsWith(excludedFolder+'/')),'抽样期间未读取范围外或排除的笔记');
  assert(await Promise.all(samples.map(async sample=>(await read(sample.path))===sample.text)).then(results=>results.every(Boolean)),'回顾不改写来源笔记');

  setTheme(false);
  await resizeForCapture(1150,900,()=>innerWidth>850&&innerWidth<1300,'浅色宽');
  await capture('highlights-light');
  setTheme(true);
  await resizeForCapture(580,840,()=>innerWidth<650,'深色窄');
  const narrow=modal().closest('.modal');
  assert(narrow.scrollWidth<=narrow.clientWidth+2&&excerpts().every(el=>el.scrollWidth<=el.clientWidth+2),'窄窗回顾标签和摘录无横向溢出');
  await capture('highlights-dark-narrow');
  win.setBounds(bounds);setTheme(dark);if(maximized)win.maximize();

  control('review-highlights-next').focus();
  await click(()=>control('review-highlights-next'),'换一批笔记高亮');
  await wait(()=>control('review-highlight-source-2')&&batch().every(text=>!first.some(excerpt=>excerpt.text===text)),'高亮充足时下一批跳过上一批');
  assert(document.activeElement===control('review-highlights-next'),'重新抽取后焦点回到换一批');
  const second=checkExcerptColors('换批高亮');
  const backgrounds=new Map([...first,...second].map(({color,background})=>[color,background]));
  assert(backgrounds.size===4&&new Set(backgrounds.values()).size===4&&![...backgrounds.values()].includes('rgba(0, 0, 0, 0)'),'红黄橙高亮底色各异，也区别于无色标摘录');
  const shown=second[0].text;
  const source=samples.find(sample=>sample.marks.some(mark=>displayText(mark.text)===shown));
  const updated=source.text.replace('\n# 摘录','\n前言新增一行。\n\n# 摘录');
  await app.vault.modify(app.vault.getAbstractFileByPath(source.path),updated);
  p.data.invalidate(source.path);
  const line=updated.split('\n').findIndex(text=>displayText(text).includes(shown));
  await click(()=>excerpts()[0],'点击第一张卡片的摘录打开原文');
  const opened=await wait(()=>app.workspace.getLeavesOfType('markdown').find(leaf=>leaf.view.file?.path===source.path),'打开正确的来源笔记');
  await wait(()=>opened.view.editor?.getCursor().line===line||opened.getEphemeralState?.().line===line,'原文移动后仍定位到更新后的高亮行');
  assert(!modal(),'原文定位后关闭回顾弹窗');
  assert(await read(source.path)===updated,'打开原文后保留源笔记中的色标和正文');
  opened.detach();

  p.settings.reviewVaultFolders=[emptyFolder];
  await p.save();
  assert(app.commands.executeCommandById('daily-workbench:highlight-review'),'命令面板注册回顾笔记高亮');
  await wait(()=>control('review-mode-highlights')?.getAttribute('aria-pressed')==='true'&&modal().textContent.includes('暂无可回顾的高亮'),'命令直达高亮并展示空目录状态');
  await closeModal(modal(),'关闭空目录回顾');
  p.settings.reviewVaultFolders=[];
  await p.save();
  app.commands.executeCommandById('daily-workbench:highlight-review');
  await wait(()=>qa.btn(modal(),'前往设置'),'未配置范围时展示设置入口');
  assert(control('review-highlights-next').disabled,'范围为空时暂停抽样');
 }catch(error){failures.push(error);}
 finally{
  p.data.read=priorRead;
  await restore(async()=>{if(modal())await closeModal(modal(),'收起高亮回顾');});
  await restore(()=>{
   for(const leaf of app.workspace.getLeavesOfType('markdown'))if(made.includes(leaf.view.file))leaf.detach();
  });
  for(const file of made.reverse())await restore(async()=>{
   if(Array.isArray(file.children))await removeEmptyFolder(file.path);
   else await app.vault.delete(file);
  });
  await restore(async()=>{
   p.settings.reviewVaultFolders=foldersBefore;
   p.settings.policy.excludePaths=excludedBefore;
   p.data.invalidate();
   await p.save();
  });
  await restore(()=>{
   if(win.isMaximized()&&!maximized)win.unmaximize();
   win.setBounds(bounds);setTheme(dark);if(maximized&&!win.isMaximized())win.maximize();
  });
 }
 if(failures.length)return {
  error:failures.map(error=>String(error?.message??error)).join('\n'),
  stack:failures.map(error=>error?.stack).filter(Boolean).join('\n\n'),
  passed:qa.results.length,results:qa.results,
 };
 return {passed:qa.results.length,results:qa.results,screenshots};
})().catch(error=>({error:error.message,stack:error.stack}))

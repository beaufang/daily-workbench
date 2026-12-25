(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,assert,wait,read,write,cleanup,click,menu,closeModal}=qa;
 const target=await p.capture.preview('daily');
 const today=qa.dateFrom(target.path);
 const yesterday=qa.dateShift(today,-1);
 const tomorrow=qa.dateShift(today,1);
 const futureDefer=qa.dateShift(today,14);
 const view=await qa.home();
 const {root,q,control,record}=qa.definitions(view);
 const prevReviewFolders=[...p.settings.reviewVaultFolders];
 const prevReviewFm=structuredClone(p.settings.reviewFrontmatter);
 const noteBackups=new Map();
 const writeNote=async(path,text)=>{
  if(!noteBackups.has(path))noteBackups.set(path,await read(path));
  const parts=path.split('/');
  for(let i=1;i<parts.length;i++){
   const dir=parts.slice(0,i).join('/');
   if(!app.vault.getAbstractFileByPath(dir))await app.vault.createFolder(dir);
  }
  const file=app.vault.getAbstractFileByPath(path);
  if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);
  p.data.invalidate(path);
  if(text.startsWith('---')){
   await wait(()=>{const f=app.vault.getAbstractFileByPath(path);return !!(f&&app.metadataCache.getFileCache(f)?.frontmatter);},'frontmatter 索引就绪：'+path);
  }
 };
 const cleanupNotes=async()=>{
  for(const [path,before] of noteBackups){
   const file=app.vault.getAbstractFileByPath(path);
   if(before===null){if(file)await app.vault.delete(file);}
   else if(file)await app.vault.modify(file,before);else await app.vault.create(path,before);
   p.data.invalidate(path);
  }
  for(const dir of ['QA-Digest/AutoDir','QA-Digest/Clippings','QA-Digest/Inbox','QA-Digest']){
   const folder=app.vault.getAbstractFileByPath(dir);
   if(folder&&folder.children?.length===0)await app.vault.delete(folder).catch(()=>undefined);
  }
 };
 const clipDone='QA-Digest/Clippings/QA 已消化文章.md';
 const clipTodo='QA-Digest/Clippings/QA 待消化文章.md';
 const clipDefer='QA-Digest/Clippings/QA 暂缓文章.md';
 const inboxTodo='QA-Digest/Inbox/QA 待整理收件箱.md';
 const inboxRaw='QA-Digest/Inbox/QA 无属性普通笔记.md';
 const statusProp='wb'+'-status';
 const createdBareParent=app.fileManager.getNewFileParent(target.path,'QA 待创建随想.md');
 const createdBarePath=(createdBareParent&&!createdBareParent.isRoot()&&createdBareParent.path!=='/'?createdBareParent.path+'/':'')+'QA 待创建随想.md';
 const createdNestedPath='QA-Digest/AutoDir/QA 嵌套新建笔记.md';
 const createdPaths=[createdBarePath,createdNestedPath];
 const createdBackups=new Map();
 const detachCreatedLeaves=()=>{
  for(const leaf of app.workspace.getLeavesOfType('markdown')){
   const leafPath=leaf.view?.file?.path;
   if(leafPath&&createdPaths.includes(leafPath))leaf.detach();
  }
 };
 try{
  for(const pth of createdPaths)createdBackups.set(pth,await read(pth));
  await writeNote(clipDone,'---\n'+statusProp+': done\ncreated: 2026-10-01\ndescription: 已读过的文章摘要\n---\n# QA 已消化文章\n正文\n');
  await writeNote(clipTodo,'---\n'+statusProp+': unread\ncreated: 2026-11-01\ndescription: 这是来自 frontmatter 的核心摘要\nsource: https://example.com/article\ntags:\n  - AI\n---\n# QA 待消化文章\n很长的正文\n');
  await writeNote(clipDefer,'---\n'+statusProp+': todo\nreview_after: '+futureDefer+'\ncreated: 2026-12-01\n---\n# QA 暂缓文章\n正文\n');
  await writeNote(inboxTodo,'---\n'+statusProp+': todo\ncreated: 2026-12-10\n---\n# QA 待整理收件箱\n收件箱待整理正文\n');
  await writeNote(inboxRaw,'---\ncreated: 2026-12-11\n---\n# QA 无属性普通笔记\n普通笔记内容不应进入待消化或已消化\n');
  const dailyName=target.path.replace(/\.md$/i,'').split('/').pop();
  await write(target.path,[
   '## 记录',
   '### 09:00:00',
   '周会拆出多项行动项 https://example.com/meeting-notes',
   '',
   '### 10:00:00',
   '整理参考双链 [[QA 待消化文章]]',
   '',
   '### 11:00:00',
   '纯文字灵感记录',
   '',
   '### 12:00:00',
   '未创建双链 [[QA 待创建随想]] [[QA 待创建别名|自定义显示名]] [[QA-Digest/AutoDir/QA 嵌套新建笔记]] [[Private/不可创建私密]]',
   '',
   '## 工作台',
   '### 工作',
   '- [/] QA 多任务进行中 📅 '+tomorrow+' <!-- wb:id=qa-ux-doing -->',
   '  > 来源：[['+dailyName+'#09:00:00|'+today+' 09:00]]',
   '- [ ] QA 多任务已逾期 📅 '+yesterday+' <!-- wb:id=qa-ux-over -->',
   '  > 来源：[['+dailyName+'#09:00:00|'+today+' 09:00]]',
   '- [x] QA 多任务已完成 ✅ '+today+' <!-- wb:id=qa-ux-done -->',
   '  > 来源：[['+dailyName+'#09:00:00|'+today+' 09:00]]',
   '- [ ] QA 单任务关联 <!-- wb:id=qa-ux-single -->',
   '  > 来源：[['+dailyName+'#10:00:00|'+today+' 10:00]]',
   ''
  ].join('\n'));
  p.settings.reviewVaultFolders=[];
  p.settings.reviewFrontmatter={enabled:true,property:statusProp,pendingValues:['todo','unread','reading','false'],deferProperty:'review_after'};
  await p.save();
  view.mode='dual';
  view.taskScope={scope:'smart',smart:'all'};
  view.recordText='';
  view.recordRange='all';
  await view.render();

  await wait(()=>record('周会拆出多项行动项')&&record('整理参考双链')&&record('纯文字灵感记录'),'记录夹具渲染就绪');

  const quickBtn=record('周会拆出多项行动项').querySelector('.wb-rec-act-btn[aria-label="快速转为任务"]');
  assert(!!quickBtn,'快捷转任务按钮文案更新为快速转为任务');
  assert(!root.querySelector('[aria-label="一秒转为任务"]'),'界面不再存在一秒转为任务文案');

  const multiWrap=record('周会拆出多项行动项').querySelector('.wb-record-tasks.is-multi');
  assert(!!multiWrap,'关联多个任务时渲染折叠聚合条');
  const toggleText=multiWrap.querySelector('.wb-rec-tasks-toggle')?.textContent||'';
  assert(toggleText.includes('关联 3 个任务')&&toggleText.includes('1 进行中')&&toggleText.includes('1 逾期')&&toggleText.includes('1/3'),'多任务聚合条显示总数、进行中、逾期与完成进度');
  assert(!multiWrap.querySelector('.wb-rec-tasks-list'),'多任务默认折叠不撑开时间流');

  await click(()=>record('周会拆出多项行动项')?.querySelector('.wb-rec-tasks-toggle'),'展开多任务列表');
  await wait(()=>record('周会拆出多项行动项')?.querySelectorAll('.wb-rec-tasks-list .wb-rec-task-row').length===3,'展开后显示全部 3 条关联任务');
  const orderedTitles=Array.from(record('周会拆出多项行动项').querySelectorAll('.wb-rec-tasks-list .wb-rec-task-title')).map(el=>el.textContent);
  assert(orderedTitles[0]==='QA 多任务进行中'&&orderedTitles[1]==='QA 多任务已逾期'&&orderedTitles[2]==='QA 多任务已完成','多任务按进行中、逾期、已完成排序');

  await click(()=>record('周会拆出多项行动项')?.querySelectorAll('.wb-rec-tasks-list .wb-rec-task-check')[1],'在记录侧直接勾选完成逾期任务');
  await wait(async()=>(await read(target.path)).includes('- [x] QA 多任务已逾期'),'记录侧勾选直接写回日记正本');
  assert((await read(target.path)).includes('- [x] QA 多任务已逾期'),'记录侧勾选写回日记正本');
  await wait(()=>record('周会拆出多项行动项')?.querySelector('.wb-rec-tasks-toggle')?.textContent.includes('2/3'),'记录侧勾选后聚合进度实时更新为 2/3');
  assert(record('周会拆出多项行动项')?.querySelector('.wb-rec-tasks-toggle')?.textContent.includes('2/3'),'记录侧聚合进度实时更新为 2/3');

  const singleWrap=record('整理参考双链').querySelector('.wb-record-tasks.is-single');
  assert(!!singleWrap&&singleWrap.querySelectorAll('.wb-rec-task-row').length===1,'单关联任务直接展示紧凑单行');
  await click(()=>record('整理参考双链')?.querySelector('.wb-rec-task-open'),'点击记录侧关联任务打开右侧详情');
  await wait(()=>q('.wb-task-detail [data-wb-focus="detail-name"]')?.value==='QA 单任务关联','点击记录侧任务直达右侧任务详情');
  assert(!!record('整理参考双链'),'打开任务详情不关闭左侧记录栏');

  await click(()=>control('records-link'),'一键开启仅网页链接筛选');
  await wait(()=>!!record('周会拆出多项行动项')&&!record('整理参考双链')&&!record('纯文字灵感记录'),'默认一键仅保留含网页链接的记录');
  assert(!!record('周会拆出多项行动项')&&!record('整理参考双链')&&!record('纯文字灵感记录'),'仅网页链接筛选精确命中 URL 记录');
  assert(q('.wb-filter-chip-group .wb-filter-chip-main')?.textContent.includes('仅网页链接'),'筛选胶囊显示仅网页链接');

  await click(()=>control('records-link-chip'),'打开链接筛选类型切换菜单');
  await menu('仅笔记双链');
  await wait(()=>!record('周会拆出多项行动项')&&!!record('整理参考双链')&&!record('纯文字灵感记录'),'切换为仅笔记双链精确筛选双链记录');
  assert(!record('周会拆出多项行动项')&&!!record('整理参考双链')&&!record('纯文字灵感记录'),'仅笔记双链筛选精确命中双链记录');

  await click(()=>q('.wb-filter-chip-group .wb-filter-chip-clear'),'清除链接筛选');
  await wait(()=>!!record('周会拆出多项行动项')&&!!record('整理参考双链')&&!!record('纯文字灵感记录'),'清除后恢复全部记录');

  await click(()=>control('records-review'),'打开回顾弹窗');
  await wait(()=>document.querySelector('.wb-record-review'),'回顾弹窗打开');
  await click(()=>document.querySelector('[data-wb-focus="review-mode-vault"]'),'切换至待消化笔记页签');
  await wait(()=>document.querySelector('.wb-review-vault-summary')&&document.querySelectorAll('.wb-review-vault-card').length===2,'无需配置回顾目录，按工作台允许目录正向过滤出 2 篇待消化笔记');
  const summaryText=document.querySelector('.wb-review-vault-summary').textContent||'';
  assert(summaryText.includes('待消化 2 篇')&&summaryText.includes('已消化 1 篇')&&summaryText.includes('暂缓 1 篇'),'顶部统计仅计入带状态属性的笔记，准确展示待消化、已消化与暂缓篇数');
  const cardsText=Array.from(document.querySelectorAll('.wb-review-vault-card')).map(el=>el.textContent).join('\n');
  assert(cardsText.includes('这是来自 frontmatter 的核心摘要'),'卡片优先展示 frontmatter description 摘要');
  assert(!cardsText.includes('QA 已消化文章')&&!cardsText.includes('QA 暂缓文章')&&!cardsText.includes('QA 无属性普通笔记'),'已消化、暂缓中与未设属性的普通笔记均自动排除');
  const folderOptions=Array.from(document.querySelectorAll('[data-wb-focus="review-vault-folder"] option')).map(el=>el.value);
  assert(folderOptions.includes('QA-Digest/Clippings')&&folderOptions.includes('QA-Digest/Inbox'),'目录筛选自动聚合含状态属性笔记的所在目录');

  const todoCard=Array.from(document.querySelectorAll('.wb-review-vault-card')).find(el=>el.textContent.includes('QA 待消化文章'));
  assert(!!todoCard,'找到待消化文章卡片');
  await click(()=>Array.from(todoCard.querySelectorAll('button')).find(el=>el.textContent.includes('标为已消化')),'一键标为已消化');
  await wait(async()=>(await read(clipTodo)).includes(statusProp+': done'),'标为已消化通过 processFrontMatter 写回 done');
  assert((await read(clipTodo)).includes(statusProp+': done'),'标为已消化写回原生 frontmatter');
  await wait(()=>document.querySelector('.wb-review-vault-summary')?.textContent.includes('待消化 1 篇'),'标为已消化后顶部计数实时刷新');

  await click(()=>document.querySelector('[data-wb-focus="review-undo"]'),'点击撤销上次操作');
  await wait(async()=>(await read(clipTodo)).includes(statusProp+': unread'),'撤销后精确还原原 unread 属性');
  assert((await read(clipTodo)).includes(statusProp+': unread'),'撤销精确还原原 frontmatter 属性');
  await wait(()=>document.querySelector('.wb-review-vault-summary')?.textContent.includes('待消化 2 篇'),'撤销后待消化计数恢复为 2 篇');

  const filterSel=document.querySelector('[data-wb-focus="review-vault-filter"]');
  filterSel.value='digested';
  filterSel.dispatchEvent(new Event('change',{bubbles:true}));
  await wait(()=>document.querySelectorAll('.wb-review-vault-card').length===1&&document.querySelector('.wb-review-vault-card').textContent.includes('QA 已消化文章'),'已消化筛选仅显示带非待消化属性值的笔记，不含无属性普通笔记');
  assert(!document.querySelector('.wb-review-vault-card').textContent.includes('QA 无属性普通笔记'),'无属性普通笔记既不进入待消化也不进入已消化');

  const modalEl=document.querySelector('.wb-record-review');
  if(modalEl)await closeModal(modalEl,'关闭回顾弹窗');

  const unresolvedRow=()=>record('未创建双链');
  await wait(()=>unresolvedRow()?.querySelectorAll('a.wb-record-link.is-unresolved').length===3,'渲染 3 个允许创建的未存在双链');
  const unresolvedLinks=Array.from(unresolvedRow().querySelectorAll('a.wb-record-link.is-unresolved'));
  const labels=unresolvedLinks.map(a=>a.textContent);
  assert(labels.includes('QA 待创建随想')&&labels.includes('自定义显示名')&&labels.includes('QA 嵌套新建笔记'),'未创建双链保留短名与别名文案');
  assert(unresolvedLinks.every(a=>!a.hasAttribute('title')),'未创建双链不写入浏览器 title 属性');
  assert(!Array.from(unresolvedRow().querySelectorAll('a')).some(a=>(a.textContent||'').includes('不可创建私密')),'私密路径未创建双链保持纯文本');
  const homeLeaf=app.workspace.getLeavesOfType('daily-workbench')[0];
  const editorReady=targetPath=>{
   const leaf=app.workspace.getLeavesOfType('markdown').find(item=>item.view?.file?.path===targetPath);
   return app.workspace.getActiveFile()?.path===targetPath&&!!leaf?.view?.editor?.cm?.dom?.isConnected;
  };
  const bareAnchor=unresolvedLinks.find(a=>a.textContent==='QA 待创建随想');
  await click(()=>bareAnchor,'点击裸双链直接创建笔记');
  await wait(()=>editorReady(createdBarePath),'裸双链创建并打开目标笔记');
  await new Promise(resolve=>setTimeout(resolve,250));
  assert(!!app.vault.getAbstractFileByPath(createdBarePath),'裸双链文件创建于 Obsidian 默认新笔记目录');
  app.workspace.setActiveLeaf(homeLeaf,{focus:false});
  await wait(()=>{const a=Array.from(unresolvedRow()?.querySelectorAll('a.wb-record-link')||[]).find(el=>el.textContent==='QA 待创建随想');return !!a&&!a.classList.contains('is-unresolved');},'创建后原记录双链自动转为已存在态');
  const nestedAnchor=Array.from(unresolvedRow().querySelectorAll('a.wb-record-link.is-unresolved')).find(el=>el.textContent==='QA 嵌套新建笔记');
  await click(()=>nestedAnchor,'点击带路径未创建双链自动建目录并创建笔记');
  await wait(()=>editorReady(createdNestedPath),'嵌套路径双链创建并打开目标笔记');
  await new Promise(resolve=>setTimeout(resolve,250));
  assert(!!app.vault.getAbstractFileByPath(createdNestedPath),'嵌套路径笔记已在目标子目录创建');
  app.workspace.setActiveLeaf(homeLeaf,{focus:false});
  detachCreatedLeaves();
 }finally{
  view.records.expandedRecordTasks.clear();
  const openModal=document.querySelector('.wb-record-review');
  if(openModal)await closeModal(openModal,'清理回顾弹窗').catch(()=>undefined);
  detachCreatedLeaves();
  for(const [pth,before] of createdBackups){
   const file=app.vault.getAbstractFileByPath(pth);
   if(before===null){if(file)await app.vault.delete(file);}
   else if(file)await app.vault.modify(file,before);else await app.vault.create(pth,before);
   p.data.invalidate(pth);
  }
  p.settings.reviewVaultFolders=prevReviewFolders;
  p.settings.reviewFrontmatter=prevReviewFm;
  await p.save();
  await cleanupNotes();
  await cleanup();
 }
 return {passed:qa.results.length,results:qa.results};
})().catch(error=>({error:error.message,stack:error.stack}));

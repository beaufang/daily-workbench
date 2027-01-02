(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,assert,wait,read,write,cleanup,click,btn,menu,closeModal,type,key}=qa;
 const fs=require('fs');
 const target=await p.capture.preview('daily');
 const today=qa.dateFrom(target.path);
 const yesterday=qa.dateShift(today,-1);
 const weekAgo=qa.dateShift(today,-7);
 const monthAgo=qa.dateShift(today,-35);
 const twoMonthsAgo=qa.dateShift(today,-70);
 const yesterdayPath=qa.dailyPath(yesterday);
 const weekAgoPath=qa.dailyPath(weekAgo);
 const monthAgoPath=qa.dailyPath(monthAgo);
 const twoMonthsAgoPath=qa.dailyPath(twoMonthsAgo);
 const notePath='Notes/QA-打磨文章.md';
 const threadDistillPath='Notes/QA-线程沉淀目标.md';
 const studioType='daily-workbench-record-studio';
 const noteBackups=new Map();
 const writeNote=async(path,text)=>{
  if(!noteBackups.has(path))noteBackups.set(path,await read(path));
  const parts=path.split('/');
  for(let i=1;i<parts.length;i++){
   const dir=parts.slice(0,i).join('/');
   if(!app.vault.getAbstractFileByPath(dir))await app.vault.createFolder(dir);
  }
  const existing=app.vault.getAbstractFileByPath(path);
  if(existing)await app.vault.modify(existing,text);
  else await app.vault.create(path,text);
  p.data.invalidate(path);
 };
 const cleanupNotes=async()=>{
  for(const [path,before] of noteBackups){
   const file=app.vault.getAbstractFileByPath(path);
   if(before===null){if(file)await app.vault.delete(file);}
   else if(file)await app.vault.modify(file,before);
   else await app.vault.create(path,before);
   p.data.invalidate(path);
  }
 };
 const captureShot=async name=>{
  if(!globalThis.qaCaptureRoot)return;
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  await new Promise(resolve=>setTimeout(resolve,80));
  fs.mkdirSync(globalThis.qaCaptureRoot,{recursive:true});
  const png=(await require('@electron/remote').getCurrentWindow().webContents.capturePage()).toPNG();
  fs.writeFileSync(globalThis.qaCaptureRoot+'/'+name+'.png',png);
 };
 const closeModals=async()=>{
  for(const m of Array.from(document.querySelectorAll('.modal-container'))){
   m.querySelector('.modal-close-button, .modal-header-button')?.click();
  }
  await wait(()=>!document.querySelector('.modal-container'),'关闭所有弹窗');
 };
 const savedFiltersBefore=structuredClone(p.settings.savedRecordFilters);
 const distillBefore=structuredClone(p.settings.distill);
 const privacyBefore=p.recordPrivacy;
 const layoutBefore=structuredClone(app.workspace.getLayout());
 const revealBefore=app.workspace.revealLeaf;
 app.workspace.revealLeaf=async()=>{};
 const view=await qa.home();
 const {root,q,control,record}=qa.definitions(view);
 const clearFilters=(limit=200)=>{
  p.settings.recordView={text:'',range:'all',limit};
  view.records.restoreRecordView();
  view.records.captureDate=undefined;
 };
 const tick=String.fromCharCode(96),fence=tick.repeat(3);
 const longTail='尾部独特命中词QA尾巴';
 const longParagraph=('这是一段用于测试长记录多词命中后自动展开收敛区的合成正文内容。').repeat(34)+longTail;
 try{
  p.setRecordPrivacy(false);
  p.settings.distill={defaultFolder:'Notes',includeSourceLink:true,markOriginal:true};
  await p.save();
  await writeNote(notePath,[
   '# QA 打磨文章',
   '',
   '第一段核心论述：工作台需要极致的纯文本记录体验。',
   '',
   '第二段核心论述：无意图批注也可以事后随时补标意图。',
   '',
  ].join('\n'));
  noteBackups.set(threadDistillPath,await read(threadDistillPath));
  const dailyFolder=app.vault.getAbstractFileByPath('Daily/Workbench');
  const thisMonth=today.slice(5,7);
  for(const child of Array.from(dailyFolder?.children??[])){
   const m=child.path.match(/^Daily\/Workbench\/(\d{4})-(\d{2})-\d{2}\.md$/);
   if(m&&m[1]<today.slice(0,4)&&m[2]===thisMonth)await write(child.path,'');
  }
  await write(weekAgoPath,[
   '## 记录',
   '### 10:00:00',
   'QA 时光切片七天前记录 [[QA-打磨文章]] #复盘',
   '',
   '### 09:10:00',
   '[[QA-打磨文章]]',
   '> 无意图批注也可以事后随时补标意图。',
   '',
   'QA 历史未标意图批注',
   '<!-- wb:quote pre="第二段核心论述：" -->',
   '',
   '### 09:20:00',
   '[[QA-打磨文章]]',
   '> 工作台需要极致的纯文本记录体验。',
   '',
   'QA 历史金句批注',
   '<!-- wb:quote kind="quote" -->',
   '',
   '### 09:30:00',
   'QA 历史已沉淀记录',
   '<!-- wb:distilled=[[Notes/QA-打磨文章]] -->',
   '',
  ].join('\n'));
  await write(yesterdayPath,[
   '## 记录',
   '### 08:00:00',
   'QA 原始线程根记录 #复盘',
   '',
   '### 08:10:00',
   'QA 碎片合并一 #整理',
   '',
   '### 08:20:00',
   'QA 碎片合并二',
   '',
  ].join('\n'));
  await write(target.path,[
   '## 记录',
   '### 09:00:00',
   'QA Agent 评估新方案 "精准短语 词组" #复盘',
   '',
   '### 09:05:00',
   'QA Agent 评估旧版方案应当被排除',
   '',
   '### 09:10:00',
   'QA 长文收敛测试：'+longParagraph,
   '',
   '### 09:15:00',
   '[[QA-打磨文章]]',
   '> 工作台需要极致的纯文本记录体验。',
   '',
   'QA 金句批注内容',
   '<!-- wb:quote kind="quote" -->',
   '',
   '### 09:20:00',
   '[[QA-打磨文章]]',
   '> 无意图批注也可以事后随时补标意图。',
   '',
   'QA 无意图批注内容',
   '<!-- wb:quote pre="第二段核心论述：" -->',
   '',
   '### 09:25:00',
   '[['+yesterday+'#08:00:00|批注]]',
   'QA 一级追评思考',
   '',
   '### 09:30:00',
   '[['+today+'#09:25:00|批注]]',
   'QA 二级延伸追评',
   '',
   '### 09:35:00',
   '手工名言摘录：',
   '> 外部摘录名言内容',
   '',
   '### 09:40:00',
   '带附件记录 ![[qa-sample.png]]',
   '<!-- wb:distilled=[[Notes/QA-打磨文章]] -->',
   '',
   '### 09:45:00',
   '行动清单记录：',
   '- [ ] QA 单独转任务待办',
   '- [ ] QA 保留另一条待办',
   '',
   '## 工作台',
   '### 工作',
   '- [ ] QA 初始任务 <!-- wb:id=qa-polish-init -->',
   '',
  ].join('\n'));

  view.mode='dual';
  clearFilters(200);
  await view.render();
  await wait(()=>record('QA Agent 评估新方案')&&record('QA 原始线程根记录'),'合成记录就绪');

  const search=control('records-search');
  type(search,'Agent 评估 -旧版');
  await wait(()=>record('QA Agent 评估新方案')&&!record('QA Agent 评估旧版方案'),'多词与排除搜索生效');
  assert(!!record('QA Agent 评估新方案')&&!record('QA Agent 评估旧版方案'),'多词与排除词搜索精准过滤');
  const hits=record('QA Agent 评估新方案').querySelectorAll('.wb-hit');
  assert(hits.length>=2,'多词搜索高亮多个命中词');

  type(search,'"精准短语 词组"');
  await wait(()=>record('QA Agent 评估新方案')&&!record('QA 金句批注内容'),'引号精准短语搜索生效');
  assert(!!record('QA Agent 评估新方案')&&!record('QA 金句批注内容'),'引号精准短语搜索命中正确记录');

  type(search,longTail);
  await wait(()=>{
   const row=record('QA 长文收敛测试');
   const body=row?.querySelector('.wb-record-text');
   return row&&body&&!body.classList.contains('is-clamped')&&row.querySelectorAll('.wb-hit').length>=1;
  },'长记录命中收敛区尾部后自动展开');
  assert(record('QA 长文收敛测试').querySelector('.wb-record-more')?.textContent?.trim()==='收起','自动展开的长记录提供收起按钮');

  type(search,'');
  await wait(()=>record('QA 金句批注内容')&&record('QA 碎片合并一'),'清空搜索恢复全部记录');

  await click(()=>control('records-topics'),'打开主题浮层测试形态筛选');
  const topicsPopup=await wait(()=>document.querySelector('.wb-topics-popup'),'主题浮层已打开');
  const topicBtn=label=>Array.from(topicsPopup.querySelectorAll('.wb-topic-chip')).find(el=>el.textContent.includes(label));
  assert(!!topicBtn('文章批注')&&!!topicBtn('记录追评')&&!!topicBtn('含引用')&&!!topicBtn('含图片/附件')&&!!topicBtn('未沉淀')&&!!topicBtn('已沉淀'),'主题浮层展示自动派生的记录形态与沉淀状态筛选');
  await click(()=>topicBtn('文章批注'),'筛选文章批注');
  await wait(()=>record('QA 金句批注内容')&&record('QA 无意图批注内容')&&!record('QA 碎片合并一'),'形态筛选命中全部文章批注');
  const subChips=await wait(()=>topicsPopup.querySelector('.wb-topics-subchips'),'展示文章批注意图二级筛选');
  assert(!!subChips.textContent.includes('未标意图')&&!!subChips.textContent.includes('金句'),'文章批注二级筛选含各意图与未标意图');
  await captureShot('records-polish-facets');
  await click(()=>Array.from(subChips.querySelectorAll('.wb-topic-chip')).find(el=>el.textContent.includes('未标意图')),'筛选未标意图批注');
  await wait(()=>record('QA 无意图批注内容')&&!record('QA 金句批注内容'),'二级筛选精确命中未标意图文章批注');
  assert(q('.wb-filter-chips').textContent.includes('未标意图'),'筛选胶囊展示文章批注与未标意图');

  await click(()=>topicsPopup.querySelector('[data-wb-topic-key="save-trigger"]'),'保存形态组合筛选器');
  const saveInput=await wait(()=>topicsPopup.querySelector('.wb-topics-save-input'),'筛选器名称输入框');
  type(saveInput,'QA 未标批注');
  await click(()=>topicsPopup.querySelector('.wb-topics-save-ok'),'提交保存形态筛选器');
  await wait(()=>p.settings.savedRecordFilters.some(f=>f.name==='QA 未标批注'&&f.kind==='annotation'&&f.annKind==='none'),'形态筛选器落盘持久化');
  assert(p.settings.savedRecordFilters.some(f=>f.name==='QA 未标批注'&&f.kind==='annotation'&&f.annKind==='none'),'形态与意图组合筛选器持久化保存');
  await click(()=>control('records-topics'),'关闭主题浮层');

  await click(()=>control('mode-records'),'切换到独立记录模式检查左侧栏形态筛选');
  await wait(()=>q('.wb-records-rail .wb-rail-facets'),'独立记录左侧栏渲染记录形态筛选');
  const railReply=Array.from(q('.wb-records-rail .wb-rail-facets').querySelectorAll('.wb-rail-chip')).find(el=>el.textContent.includes('记录追评'));
  assert(!!railReply,'左侧栏提供追评形态筛选');
  railReply.click();
  await wait(()=>record('QA 一级追评思考')&&!record('QA 无意图批注内容'),'左侧栏点击追评筛选生效');
  await click(()=>control('mode-dual'),'切回双栏模式');
  clearFilters(200);
  await view.render();
  await wait(()=>record('QA 碎片合并一'),'重置形态筛选恢复列表');

  const capInput=control('capture-input');
  type(capInput,['# QA一级降级标题','## QA二级降级标题',fence+'python','# QA代码块注释保留',fence].join('\n'));
  await click(()=>control('capture-submit'),'提交含一级二级标题的记录');
  await wait(async()=>{
   const txt=await read(target.path);
   return txt.includes('#### QA一级降级标题')&&txt.includes('#### QA二级降级标题')&&txt.includes('# QA代码块注释保留');
  },'标题自动降级写回且代码围栏内注释原样保留');
  const afterDemote=await read(target.path);
  assert(afterDemote.includes('#### QA一级降级标题')&&afterDemote.includes('#### QA二级降级标题')&&afterDemote.includes('# QA代码块注释保留'),'1–3 级标题自动降为四级且保留代码围栏内井号注释');
  assert(!afterDemote.includes('\n# QA一级降级标题'),'日记中不再残留破坏层级的 H1 标题');

  await click(()=>control('capture-backfill'),'打开补记日期菜单');
  await menu(/^昨天/);
  await wait(()=>q('.wb-capture-backfill-chip')?.textContent.includes(yesterday.slice(5)),'输入栏显示昨天补记胶囊');
  type(control('capture-input'),'QA 补记到昨天的记录');
  await click(()=>control('capture-submit'),'提交补记到昨天的记录');
  await wait(async()=>(await read(yesterdayPath)).includes('QA 补记到昨天的记录'),'补记内容写入昨天日记');
  assert(!(await read(target.path)).includes('QA 补记到昨天的记录'),'补记内容未误写入今日日记');
  assert(!q('.wb-capture-backfill-chip'),'提交补记后自动归位到今日');
  await click(()=>root.parentElement.querySelector('.wb-toast-undo'),'撤销昨天补记');
  await wait(async()=>!(await read(yesterdayPath)).includes('QA 补记到昨天的记录'),'撤销补记恢复昨天日记');
  assert(!(await read(yesterdayPath)).includes('QA 补记到昨天的记录'),'昨天补记可完整撤销');

  const rootRec=()=>record('QA 原始线程根记录');
  await click(()=>rootRec()?.querySelector('.wb-ann-toggle'),'展开根记录批注列表');
  await wait(()=>rootRec()?.querySelector('.wb-ann-thread-actions'),'展开后显示整条线程操作条');
  assert(rootRec().querySelectorAll('.wb-record-annotations button').length===2,'原批注列表结构保持向后兼容');
  await click(()=>rootRec().querySelector('.wb-ann-thread-actions button'),'打开完整追评线程视图');
  const threadModal=await wait(()=>{
   const m=document.querySelector('.wb-thread-modal');
   const ns=m?.querySelectorAll('.wb-thread-node');
   return ns&&ns.length===3&&ns[0].textContent.includes('QA 原始线程根记录')&&ns[1].textContent.includes('QA 一级追评思考')&&ns[2].textContent.includes('QA 二级延伸追评')&&m;
  },'完整线程弹窗按时间正序展示全部 3 层追评');
  const nodes=threadModal.querySelectorAll('.wb-thread-node');
  assert(nodes.length===3&&nodes[0].textContent.includes('QA 原始线程根记录')&&nodes[1].textContent.includes('QA 一级追评思考')&&nodes[2].textContent.includes('QA 二级延伸追评'),'完整线程弹窗按时间正序展示全部 3 层追评');
  await captureShot('records-polish-thread');

  await click(()=>threadModal.querySelector('[data-wb-focus="thread-share"]'),'从线程视图打开线程分享卡片');
  const shareImg=await wait(()=>{
   const img=document.querySelector('.wb-share .wb-share-preview');
   return img?.complete&&img.naturalWidth===1600&&img;
  },'线程分享卡片 1600px PNG 渲染就绪');
  assert(shareImg.naturalWidth===1600,'思考线程分享卡片成功渲染');
  await closeModals();

  await click(()=>rootRec().querySelector('.wb-ann-thread-actions [data-wb-focus*="thread-distill"]'),'打开整条线程沉淀弹窗');
  const distillModal=await wait(()=>document.querySelector('.wb-distill'),'线程沉淀弹窗打开');
  await click(()=>distillModal.querySelector('[data-wb-focus="distill-tab-create"]'),'切到新建笔记标签页');
  const nameInput=await wait(()=>distillModal.querySelector('[data-wb-focus="distill-title"]'),'等待新笔记标题输入框');
  type(nameInput,'QA-线程沉淀目标');
  await click(()=>distillModal.querySelector('[data-wb-focus="distill-submit"]'),'提交整条线程沉淀');
  await wait(async()=>{
   const txt=await read(threadDistillPath);
   return txt&&txt.includes('QA 原始线程根记录')&&txt.includes('QA 一级追评思考')&&txt.includes('QA 二级延伸追评');
  },'整条线程按正序写入沉淀笔记');
  const distilledThread=await read(threadDistillPath);
  assert(!distilledThread.includes('|批注]]'),'线程沉淀自动剥离冗余批注链接噪声');
  assert((await read(yesterdayPath)).includes('wb:distilled='),'根记录标记已沉淀回链');

  const todoRow=()=>record('行动清单记录');
  const todoPromoteBtn=await wait(()=>todoRow()?.querySelector('.wb-inline-todo-promote'),'未完成待办行挂载单独转任务按钮');
  todoPromoteBtn.click();
  await wait(async()=>(await read(target.path)).includes('- [ ] QA 单独转任务待办'),'点击单条待办转任务写入工作台');
  const afterTodo=await read(target.path);
  assert(afterTodo.includes('QA 单独转任务待办')&&!afterTodo.split('## 工作台')[1].includes('QA 保留另一条待办'),'单条待办转任务仅提升该条并保留其他待办');

  const beforeBatch=await read(yesterdayPath);
  await click(()=>control('records-select'),'开启多选模式');
  await wait(()=>record('QA 碎片合并一')?.querySelector('.wb-record-check'),'多选复选框就绪');
  record('QA 碎片合并一').querySelector('.wb-record-check').click();
  record('QA 碎片合并二').querySelector('.wb-record-check').click();
  await click(()=>control('records-batch-star'),'批量星标所选记录');
  await wait(async()=>((await read(yesterdayPath)).match(/<!-- wb:star -->/g)||[]).length>=2,'批量星标写入 2 条记录');
  await click(()=>root.parentElement.querySelector('.wb-toast-undo'),'撤销批量星标');
  await wait(async()=>(await read(yesterdayPath))===beforeBatch,'撤销批量星标完整还原');
  assert((await read(yesterdayPath))===beforeBatch,'批量星标写回与撤销完整还原');

  await click(()=>control('records-select'),'再次开启多选测试批量加标签');
  await wait(()=>record('QA 碎片合并一')?.querySelector('.wb-record-check'),'等待复选框');
  record('QA 碎片合并一').querySelector('.wb-record-check').click();
  record('QA 碎片合并二').querySelector('.wb-record-check').click();
  await click(()=>control('records-batch-tag'),'打开批量加标签弹窗');
  const tagModal=await wait(()=>document.querySelector('.wb-batch-tag-modal'),'批量加标签弹窗打开');
  type(tagModal.querySelector('[data-wb-focus="batch-record-tag-input"]'),'批次整理');
  await click(()=>tagModal.querySelector('[data-wb-focus="batch-record-tag-submit"]'),'确认批量添加标签');
  await wait(async()=>((await read(yesterdayPath)).match(/#批次整理/g)||[]).length===2,'批量添加标签写入两条记录');
  await click(()=>root.parentElement.querySelector('.wb-toast-undo'),'撤销批量添加标签');
  await wait(async()=>(await read(yesterdayPath))===beforeBatch,'撤销批量加标签完整还原');
  assert((await read(yesterdayPath))===beforeBatch,'批量加标签写回与撤销完整还原');

  await click(()=>control('records-select'),'开启多选测试合并碎片');
  await wait(()=>record('QA 碎片合并一')?.querySelector('.wb-record-check'),'等待合并复选框');
  record('QA 碎片合并一').querySelector('.wb-record-check').click();
  record('QA 碎片合并二').querySelector('.wb-record-check').click();
  await click(()=>control('records-batch-merge'),'点击合并碎片');
  const mergeConfirm=await wait(()=>Array.from(document.querySelectorAll('.modal button')).find(b=>b.textContent.trim()==='确认合并'),'合并确认弹窗');
  mergeConfirm.click();
  await wait(async()=>{
   const txt=await read(yesterdayPath);
   return txt.includes('QA 碎片合并一 #整理\n\nQA 碎片合并二')&&!txt.includes('### 08:20:00');
  },'合并碎片按时间先后合入最早一条并移除旧碎片');
  await click(()=>root.parentElement.querySelector('.wb-toast-undo'),'撤销合并碎片');
  await wait(async()=>(await read(yesterdayPath))===beforeBatch,'撤销合并完整恢复两条原始碎片');
  assert((await read(yesterdayPath))===beforeBatch,'合并碎片写回与撤销完整恢复原始两条记录');

  const unmarkedRow=()=>record('QA 无意图批注内容');
  await click(()=>unmarkedRow()?.querySelector('.wb-ann-kind-trigger'),'在记录流给无意图批注事后补标意图');
  await menu('待实践');
  await wait(async()=>(await read(target.path)).includes('kind="action"'),'记录流事后补标待实践意图写入日记');
  await wait(()=>unmarkedRow()?.querySelector('.wb-record-noteref .wb-ann-kind-badge.is-kind-action'),'记录流实时展示待实践意图徽标');
  await click(()=>root.parentElement.querySelector('.wb-toast-undo'),'撤销事后补标意图');
  await wait(async()=>!(await read(target.path)).includes('kind="action"'),'撤销补标恢复无意图状态');
  assert(!(await read(target.path)).includes('kind="action"'),'记录流事后补标意图与撤销闭环');

  await click(()=>control('records-review'),'打开回顾弹窗测试时光切片与意图抽样');
  const review=await wait(()=>document.querySelector('.wb-record-review'),'回顾弹窗打开');
  await click(()=>review.querySelector('[data-wb-focus="review-mode-history"]'),'切到历史上的今天');
  const sliceChip=await wait(()=>{
   const chips=Array.from(review.querySelectorAll('.wb-review-slice-chip'));
   return chips.find(el=>el.textContent.includes('7 天前'))&&review.textContent.includes('QA 时光切片七天前记录')&&chips[0];
  },'无往年同日时自动回退至时光切片');
  assert(!!sliceChip&&Array.from(review.querySelectorAll('.wb-review-slice-chip')).some(el=>el.textContent.includes('7 天前'))&&review.textContent.includes('QA 时光切片七天前记录'),'时光切片准确召回 7 天前记录并带切片标签');

  await click(()=>review.querySelector('[data-wb-focus="review-mode-random"]'),'切到随机漫步');
  const rangeSelect=await wait(()=>review.querySelector('[data-wb-focus="review-range"]'),'随机漫步范围下拉');
  rangeSelect.value='annotations';
  rangeSelect.dispatchEvent(new Event('change',{bubbles:true}));
  const annKindSelect=await wait(()=>review.querySelector('[data-wb-focus="review-ann-kind"]'),'随机漫步批注意图二级下拉');
  annKindSelect.value='none';
  annKindSelect.dispatchEvent(new Event('change',{bubbles:true}));
  await wait(()=>review.textContent.includes('QA 历史未标意图批注')&&!review.textContent.includes('QA 历史金句批注'),'随机漫步仅未标意图批注精确抽样');
  await click(()=>Array.from(review.querySelectorAll('.wb-review-card button')).find(b=>b.textContent.includes('设置批注意图')),'在回顾卡内直接补标批注意图');
  await menu('金句');
  await wait(async()=>{
   const block=(await read(weekAgoPath)).split('### 09:10:00')[1]?.split('### ')[0]||'';
   return block.includes('kind="quote"');
  },'回顾卡事后补标意图写入日记');
  await click(()=>review.querySelector('[data-wb-focus="review-undo"]'),'在回顾弹窗内撤销补标意图');
  await wait(async()=>{
   const block=(await read(weekAgoPath)).split('### 09:10:00')[1]?.split('### ')[0]||'';
   return !block.includes('kind=');
  },'回顾弹窗内撤销还原无意图批注');
  assert(!((await read(weekAgoPath)).split('### 09:10:00')[1]?.split('### ')[0]||'').includes('kind='),'回顾卡片事后补标意图与弹窗内撤销闭环');

  rangeSelect.value='undistilled';
  rangeSelect.dispatchEvent(new Event('change',{bubbles:true}));
  await wait(()=>review.querySelector('.wb-review-card')&&!review.textContent.includes('QA 历史已沉淀记录'),'随机漫步未沉淀模式排除已沉淀记录');
  assert(!!review.querySelector('.wb-review-card')&&!review.textContent.includes('QA 历史已沉淀记录'),'随机漫步未沉淀模式精确过滤');
  await closeModal(review,'关闭回顾弹窗');

  await click(()=>control('capture-studio'),'打开独立写作标签页测试本地回声');
  const studioLeaf=await wait(()=>app.workspace.getLeavesOfType(studioType)[0],'写作标签页已打开');
  await studioLeaf.loadIfDeferred();
  app.workspace.setActiveLeaf(studioLeaf,{focus:false});
  const sRoot=()=>studioLeaf.view.contentEl;
  const sInput=await wait(()=>sRoot().querySelector('[data-wb-focus="studio-input"]'),'写作输入框就绪');
  assert(!!sRoot().querySelector('[data-wb-focus="studio-backfill"]'),'写作标签页未落盘草稿支持补记日期入口');
  type(sInput,'继续推进 [[QA-打磨文章]] 的思考 #复盘');
  const echoBtn=await wait(()=>{
   const el=sRoot().querySelector('[data-wb-focus="studio-echoes"]');
   return el&&!el.hidden&&el.textContent.includes('相关回声')&&el;
  },'本地回声自动召回相关历史记录');
  echoBtn.click();
  const echoDrawer=await wait(()=>sRoot().querySelector('.wb-studio-echoes:not([hidden]) .wb-studio-echo-row'),'展开本地回声抽屉');
  assert(echoDrawer.closest('.wb-studio-echoes').textContent.includes('QA 时光切片七天前记录'),'本地回声展示共同双链或标签的历史记录');
  await captureShot('records-polish-studio-echoes');
  await click(()=>sRoot().querySelector('.wb-studio-echo-insert'),'点击回声引用插入双链');
  await wait(()=>sInput.textContent.includes('[['+weekAgo+'#10:00:00')||sInput.textContent.includes('#10:00:00]]'),'引用按钮向编辑器插入历史记录双链');
  assert(sInput.textContent.includes('#10:00:00'),'本地回声一键插入历史记录双链');
  studioLeaf.detach();

  await qa.home();
  const bulkMonth1=['## 记录'];
  for(let i=0;i<28;i++)bulkMonth1.push('### 10:'+String(i).padStart(2,'0')+':00','QA 虚拟滚动批次一 #'+i,'');
  await write(monthAgoPath,bulkMonth1.join('\n'));
  const bulkMonth2=['## 记录'];
  for(let i=0;i<28;i++)bulkMonth2.push('### 11:'+String(i).padStart(2,'0')+':00','QA 虚拟滚动批次二 #'+i,'');
  await write(twoMonthsAgoPath,bulkMonth2.join('\n'));
  clearFilters(20);
  await view.render();
  const jumpBar=await wait(()=>q('.wb-timeline-jump'),'跨 3 个月以上自动展示年月快跳条');
  const jumpPills=jumpBar.querySelectorAll('.wb-timeline-jump-pill');
  assert(jumpPills.length>=3,'年月快跳条包含至少 3 个月份胶囊');
  const loadAllBtn=await wait(()=>control('records-show-all'),'分页底部提供展开全部按钮');
  loadAllBtn.click();
  const vlist=await wait(()=>q('.wb-record-vlist'),'展开超过阈值条数后启用虚拟列表');
  const renderedSlots=vlist.querySelectorAll('.wb-record-vslot').length;
  assert(renderedSlots>0&&renderedSlots<60,'虚拟列表只挂载可视窗与缓冲区的记录节点');
  await captureShot('records-polish-virtual-jump');
  const oldestPill=jumpPills[jumpPills.length-1];
  oldestPill.click();
  await wait(()=>q('.wb-record-vlist')?.textContent.includes('QA 虚拟滚动批次二'),'点击最早月份快跳胶囊直达该月记录');
  assert(oldestPill.classList.contains('is-active')||q('.wb-timeline-jump-pill.is-active')?.textContent===oldestPill.textContent,'快跳后高亮目标月份胶囊');

  const access=window.qaHomeAccess?.summary();
  if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  return {passed:qa.results.length,results:qa.results,access};
 }finally{
  app.workspace.revealLeaf=revealBefore;
  try{await closeModals();}catch{}
  for(const leaf of app.workspace.getLeavesOfType(studioType))leaf.detach();
  p.setRecordPrivacy(privacyBefore);
  p.settings.savedRecordFilters=savedFiltersBefore;
  p.settings.distill=distillBefore;
  await p.save();
  await cleanupNotes();
  await cleanup();
  p.data.invalidate();
  p.records.resetIndex();
  p.workbench.resetIndex();
  await app.workspace.changeLayout(layoutBefore);
 }
})().catch(error=>({error:error.message,stack:error.stack}))

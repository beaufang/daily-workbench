(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,assert,wait,read,write,cleanup,click,menu,menuTitles,btn,closeModal,type,key}=qa;
 const target=await p.capture.preview('daily');
 const today=qa.dateFrom(target.path),tomorrow=qa.dateShift(today,1),yesterday=qa.dateShift(today,-1);
 const year=moment(today,'YYYY-MM-DD',true).subtract(1,'year').format('YYYY-MM-DD');
 const old=qa.dailyPath(year);
 const view=await qa.home();
 const {root,q,control,record,row}=qa.definitions(view);
 const settings=p.settings;
 const savedBefore=structuredClone(settings.savedRecordFilters);
 const previousLimit=settings.wipLimit;
 try{
  const tick=String.fromCharCode(96),fence=tick.repeat(3);
  const examples=['## 记录','### 08:00:00','QA 标签交集 #ai/agent #复盘','### 08:01:00','QA 其他标签 #air #复盘',
   '### 08:02:00','QA 仅一级标签 #ai','### 08:03:00','QA 代码忽略 '+tick+'#hidden'+tick+' https://example.invalid/page#urlfrag #aaffcc',fence+'text','#code-hidden',fence];
  const tasks=['## 工作台','### 工作','- [/] QA 专注甲 #ai/agent <!-- wb:id=qa-evolve-tag -->',
   '- [/] QA 专注乙 #air <!-- wb:id=qa-evolve-air -->','- [/] QA 专注丙 <!-- wb:id=qa-evolve-wip3 -->',
   '- [/] QA 专注丁 <!-- wb:id=qa-evolve-wip4 -->','- [ ] QA 拖拽卡片 <!-- wb:id=qa-evolve-schedule -->',
   '- [ ] QA 旧排期 📅 '+yesterday+' <!-- wb:id=qa-evolve-late -->'];
  await write(target.path,[...examples,'',...tasks,''].join('\n'));
  await write(old,'## 记录\n### 07:10:00\nQA 往年同日 #复盘\n');
  settings.wipLimit=3;
  view.mode='dual';view.boardGroup='stage';view.taskScope={scope:'smart',smart:'focus'};view.recordText='';view.recordRange='all';
  await view.render();
  await wait(()=>record('QA 标签交集')&&row('qa-evolve-tag'),'标签合成数据就绪');

  await click(()=>control('records-topics'),'打开主题标签');
  const topicsPopup=await wait(()=>document.querySelector('.wb-topics-popup'),'主题浮层已打开');
  const clearBtn=topicsPopup.querySelector('button[aria-label="清空筛选词"]');
  const topicSearch=topicsPopup.querySelector('input[aria-label="筛选主题"]');
  assert(!!clearBtn&&clearBtn.getClientRects().length===0,'空查询时隐藏筛选清空按钮');
  type(topicSearch,'ai');
  await wait(()=>clearBtn.getClientRects().length>0,'有查询时显示筛选清空按钮');
  clearBtn.click();
  await wait(()=>topicSearch.value===''&&clearBtn.getClientRects().length===0,'点击清空按钮恢复空查询并重新隐藏');
  const popupText=topicsPopup.textContent;
  assert(!/hidden|urlfrag|aaffcc/.test(popupText),'主题计数跳过代码、URL 片段和色值');
  const topicBtn=(pattern)=>Array.from(document.querySelectorAll('.wb-topics-popup button')).find(el=>typeof pattern==='string'?el.textContent.trim().includes(pattern):pattern.test(el.textContent.trim()));
  await click(()=>topicBtn(/^#ai\s*\d+$/),'选择一级标签 #ai');
  await wait(()=>!record('QA 其他标签')&&record('QA 仅一级标签'),'标签按层级精确命中');
  assert(!!record('QA 标签交集'),'父标签覆盖嵌套标签');
  assert(!!document.querySelector('.wb-topics-popup'),'多选标签保持主题浮层打开');
  await click(()=>topicBtn(/^#复盘\s*\d+$/),'直接叠加第二个标签 #复盘');
  await wait(()=>!record('QA 仅一级标签')&&record('QA 标签交集'),'取标签交集');
  assert(q('.wb-col-records').querySelectorAll('.wb-filter-chip').length===2,'两个筛选标签可以分别清除');
  await click(()=>topicBtn('保存当前筛选'),'打开主题就地保存入口');
  const filterInput=await wait(()=>document.querySelector('.wb-topics-popup input[aria-label="筛选器名称"]'),'筛选器就地命名输入框');
  type(filterInput,'QA AI 复盘');
  await click(()=>topicBtn('保存'),'保存筛选器');
  await wait(()=>!document.querySelector('.wb-topics-popup input[aria-label="筛选器名称"]')&&settings.savedRecordFilters.some(item=>item.name==='QA AI 复盘'),'共享筛选器已保存');
  await click(()=>control('records-topics'),'收起主题浮层');
  await wait(()=>!document.querySelector('.wb-topics-popup'),'主题浮层收起');
  await p.savePrefs();
  const shared=JSON.parse(await read('.obsidian/plugins/daily-workbench/data.json'));
  const device=JSON.parse(await read('.obsidian/plugins/daily-workbench/view-state.json'));
  assert(shared.savedRecordFilters.some(item=>item.name==='QA AI 复盘')&&device.recordView.tags.length===2&&!shared.recordView,'筛选器与临时标签按不同文件落盘');
  await click(()=>q('.wb-col-records button[aria-label="清除标签筛选 #ai"]'),'逐项清除标签');
  await wait(()=>record('QA 其他标签'),'取消一级标签后恢复其他复盘记录');
  await click(()=>control('records-topics'),'重新打开主题浮层');
  await wait(()=>document.querySelector('.wb-topics-popup'),'主题浮层重新打开');
  await click(()=>topicBtn('QA AI 复盘'),'重新应用保存的筛选');
  await wait(()=>!record('QA 其他标签')&&record('QA 标签交集'),'常用筛选器恢复交集');

  await click(()=>control('records-review'),'打开回顾');
  await click(()=>document.querySelector('.wb-record-review')?.querySelector('[data-wb-focus="review-mode-history"]'),'默认页随机漫步时显式切到历史同日');
  const review=await wait(()=>{
   const modal=document.querySelector('.wb-record-review');
   return modal?.querySelector('.wb-review-card')&&modal;
  },'历史上的今天列表');
  assert(review.textContent.includes('QA 往年同日'),'历史同日展示真实日记记录');
  assert(!review.querySelector('.wb-review-card > strong'),'回顾卡片不再重复展示首行粗体');
  await click(()=>btn(review,'随机漫步'),'随机漫步');
  assert(!!btn(review,'换一批'),'抽样提供换一批');
  await click(()=>btn(review,'换一批'),'更换样本');
  await click(()=>btn(review,'历史上的今天'),'回到历史同日');
  await click(()=>{
   const card=Array.from(review.querySelectorAll('.wb-review-card')).find(item=>item.textContent.includes('QA 往年同日'));
   return btn(card,'批注');
  },'对回顾记录添加批注');
  const annotation=await wait(()=>document.querySelector('[aria-label="批注内容"]'),'回顾里的批注输入');
  type(annotation,'QA 回顾添加的批注');
  key(annotation,'Enter',{ctrlKey:true});
  await wait(async()=>{
   const content=await read(target.path);
   return content.includes(year+'#07:10:00|批注]]')&&content.includes('QA 回顾添加的批注');
  },'批注写回今日日记');
  assert((await read(target.path)).includes('QA 回顾添加的批注'),'回顾可生成带原文链接的批注');
  await wait(()=>!document.querySelector('[aria-label="批注内容"]'),'批注提交完成');
  await closeModal(review,'关闭历史回顾');
  await wait(()=>!review.isConnected,'历史回顾关闭');

  await click(()=>row('qa-evolve-tag')?.querySelector('a.tag'),'任务内点击标签');
  await wait(()=>q('.wb-tasks .wb-filter-chip')?.textContent.includes('#ai/agent'),'任务屏显示标签筛选');
  assert(!row('qa-evolve-air'),'任务筛选在工作台内生效');
  let globalSearch='';
  const search=p.app.internalPlugins.plugins['global-search'].instance;
  const originalSearch=search.openGlobalSearch;
  try{
   search.openGlobalSearch=query=>{globalSearch=query;};
   row('qa-evolve-tag').querySelector('a.tag').dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true,cancelable:true}));
   assert(globalSearch==='tag:#ai/agent','Shift 点击才打开 Obsidian 全局搜索');
  }finally{search.openGlobalSearch=originalSearch;}
  await click(()=>q('.wb-tasks .wb-filter-chip'),'清除任务标签');
  await wait(()=>q('.wb-wip-hint')?.textContent.includes('建议先收口'),'聚焦列头存在 WIP 提示');
  await click(()=>control('smart-all'),'切到全部任务范围');
  await click(()=>control('smart-board'),'切换看板');
  await wait(()=>q('.wb-kanban-wrap[data-wb-board-group="stage"]'),'状态看板');
  assert(q('.wb-kanban-col[data-wb-col="doing"] .wb-wip-hint')?.textContent.includes('同时进行中'),'看板进行中列显示软提醒');
  await click(()=>control('board-group-due'),'按排期分组');
  const column=name=>q('.wb-kanban-col[data-wb-col="'+name+'"]');
  await wait(()=>column('undated')?.querySelector('[data-wb-id="qa-evolve-schedule"]'),'排期列显示无日期卡片');
  const drag=(id,from,to)=>{
   const card=column(from).querySelector('[data-wb-id="'+id+'"]');
   const transfer=new DataTransfer();
   card.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:transfer}));
   const over=new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:transfer});
   column(to).dispatchEvent(over);
   column(to).dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
   card.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:transfer}));
   return over.defaultPrevented;
  };
  const before=await read(target.path);
  const accepted=drag('qa-evolve-schedule','undated','overdue');
  assert(!accepted&&await read(target.path)===before,'禁止拖入逾期列');
  drag('qa-evolve-schedule','undated','today');
  await wait(async()=> (await read(target.path)).includes('QA 拖拽卡片 <!-- wb:id=qa-evolve-schedule --> 📅 '+today),'看板拖拽写回日期');
  await wait(()=>column('today')?.querySelector('[data-wb-id="qa-evolve-schedule"]')&&view.undoAction,'看板改期后登记撤销');
  await click(()=>root.parentElement.querySelector('.wb-toast-undo'),'撤销看板改期');
  await wait(async()=>await read(target.path)===before,'撤销恢复无日期与原始正本');
  assert(await read(target.path)===before,'排期拖拽写回可完整撤销');

  await click(()=>btn(column('tomorrow'),'添加任务'),'明天列的快捷录入');
  const boardInput=await wait(()=>control('board-add-tomorrow'),'看板列内输入框');
  type(boardInput,'QA 列内任务');
  key(boardInput,'Enter');
  await wait(async()=> (await read(target.path)).split('\n').some(line=>line.includes('QA 列内任务')&&line.includes('📅 '+tomorrow)),'列内添加继承明天截止');
  assert(!!column('tomorrow'),'可继续操作超过 WIP 阈值的看板');
  await click(()=>control('display-list'),'切回列表视图');
  const quick=await wait(()=>control('quick-add'),'任务快速添加框');
  type(quick,'QA 读完产品手册 #阅读 !高 @明天 *');
  const preview=q('.wb-quick-preview').textContent;
  assert(preview.includes('阅读')&&preview.includes('截止')&&preview.includes('高优先级')&&preview.includes('聚焦'),'录入前预览清单、截止、优先级与聚焦');
  key(quick,'Enter');
  const saved=await wait(async()=>{
   const text=await read(target.path);
   return text.includes('QA 读完产品手册')&&text;
  },'快捷语法落盘');
  const reading=saved.split(/^### 阅读$/m)[1]?.split(/^#{2,3} (?!#)/m)[0];
  const taskLine=reading?.split('\n').find(line=>line.startsWith('- [ ] QA 读完产品手册 '));
  assert(taskLine?.includes('📅 '+tomorrow)&&taskLine.includes('⏫')&&taskLine.includes('<!-- wb:focus -->'),'完整快捷语法写回目标任务的清单、日期、优先级与聚焦状态');
  const extra=await wait(()=>{const field=control('quick-add');return field&&!field.disabled&&field;},'连续快速录入');
  type(extra,'QA 保留未知 #不存在的标签');
  key(extra,'Enter');
  await wait(async()=> (await read(target.path)).includes('QA 保留未知 #不存在的标签'),'非清单标签保留在标题');
  assert((await read(target.path)).includes('#不存在的标签'),'未注册标签未被吞掉');
 }finally{
  settings.savedRecordFilters=savedBefore;settings.wipLimit=previousLimit;await p.save();
  await cleanup();
 }
 return {passed:qa.results.length,results:qa.results};
})().catch(error=>({error:error.message,stack:error.stack}))

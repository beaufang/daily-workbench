(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,assert,wait,read,write,cleanup,click,menu,type,key,btn,closeModal}=qa;
 const target=await p.workbench.preview();
 const today=qa.dateFrom(target.path),tomorrow=qa.dateShift(today,1),old=qa.dateShift(today,-2);
 const source=qa.dailyPath(old);
 const view=await qa.home();
 const {root,q,control,record,row}=qa.definitions(view);
 const never='QA 未排期积压 '+Date.now();
 try{
  await write(source,'## 记录\n### 09:20:00\nQA 可溯源观察\n\n### 10:18\nQA 重名甲\n\n### 10:18\nQA 重名乙\n');
  const seed='## 记录\n### 08:00:00\nQA 今日记录样例\n\n## 工作台\n### 进化演练\n- [/] QA 支持进展 <!-- wb:id=qa-evolve-doing -->\n- [ ] QA 今日到期 📅 '+today+' <!-- wb:id=qa-evolve-due -->\n- [ ] QA 手动聚焦 <!-- wb:focus --> <!-- wb:id=qa-evolve-focus -->\n- [x] QA 已完成 ✅ '+today+' <!-- wb:id=qa-evolve-done -->\n';
  await write(target.path,seed);
  view.mode='dual';view.taskScope={scope:'smart',smart:'focus'};
  await view.render();
  await wait(()=>record('QA 可溯源观察')&&row('qa-evolve-doing'),'记录与任务准备就绪');
  const meter=()=>control('pulse-completed')?.textContent;
  const baseline=meter();
  await write(target.path,seed+Array.from({length:12},(_,i)=>'- [ ] '+never+' '+i+' <!-- wb:id=qa-evolve-backlog-'+i+' -->').join('\n')+'\n');
  await view.render();
  assert(meter()===baseline&&/^今日完成\s*\d+\/\d+$/.test(baseline),'积压任务不进入今日完成分母');
  assert(root.querySelectorAll('.wb-pulse button[aria-pressed]').length===3,'脉搏三项均是可切换按钮');

  view.mode='tasks';await view.render();
  await click(()=>control('pulse-records'),'已记脉搏');
  await wait(()=>control('pulse-records')?.getAttribute('aria-pressed')==='true'&&record('QA 今日记录样例'),'从任务独屏切到今日记录');
  assert(!record('QA 可溯源观察'),'今天范围隐藏历史记录');
  await click(()=>control('pulse-records'),'恢复全部记录');
  await wait(()=>record('QA 可溯源观察'),'再次点击恢复全部时间');
  await click(()=>control('pulse-doing'),'进行中脉搏');
  await wait(()=>control('pulse-doing')?.getAttribute('aria-pressed')==='true'&&row('qa-evolve-doing'),'进入仅进行中');
  assert(!row('qa-evolve-due'),'仅进行中过滤掉未开始任务');
  await click(()=>control('pulse-doing'),'退出仅进行中');
  await wait(()=>row('qa-evolve-due'),'恢复未完成');
  await click(()=>control('pulse-completed'),'今日聚焦脉搏');
  await wait(()=>control('pulse-completed')?.getAttribute('aria-pressed')==='true'&&row('qa-evolve-done'),'今天完成列表');
  assert(!row('qa-evolve-doing'),'已完成视图只展示今日完成任务');
  await click(()=>control('pulse-completed'),'回到今日聚焦');
  await wait(()=>row('qa-evolve-doing'),'聚焦未完成视图恢复');

  const clipboard=navigator.clipboard;
  const writeClipboard=clipboard.writeText;
  let copied='';
  try{
   clipboard.writeText=async value=>{copied=value;};
   await click(()=>record('QA 可溯源观察')?.querySelector('.wb-record-menu'),'打开复制引用菜单');
   await menu('复制引用');
   await wait(()=>copied,'复制引用完成');
   assert(copied.includes(old+'#09:20:00|'+old+' 09:20]]'),'复制引用提供同款原生时间锚点');
  }finally{clipboard.writeText=writeClipboard;}

  await click(()=>record('QA 可溯源观察')?.querySelector('[aria-label="快速转为任务"]'),'快速转为任务');
  const converted=await wait(()=>Array.from(root.querySelectorAll('.wb-item-title')).find(el=>el.textContent==='QA 可溯源观察'),'转出的任务');
  const markdown=await read(target.path);
  assert(markdown.includes(old+'#09:20:00|'+old+' 09:20]]'),'转换任务的备注含原生时间锚点与别名');
  assert(!record('QA 可溯源观察').querySelector('.wb-record-annotations'),'记录流没有任务反显区域');
  converted.click();
  const sourceCard=await wait(()=>q('.wb-related-record'),'来源记录卡片');
  sourceCard.dispatchEvent(new MouseEvent('mouseenter'));
  await wait(()=>q('.wb-hover-card.is-open')?.textContent.includes('QA 可溯源观察'),'来源正文预览');
  assert(sourceCard.textContent.includes('QA 可溯源观察'),'来源摘要可见');
  await click(()=>q('.wb-related-record'),'由任务定位原记录');
  await wait(()=>record('QA 可溯源观察')?.classList.contains('wb-record-highlight'),'来源原文高亮');

  await click(()=>record('QA 重名甲')?.querySelector('.wb-record-menu'),'歧义记录菜单');
  await menu('转为任务（完整表单）');
  const taskForm=()=>document.querySelector('.modal-container .modal-content.wb-modal');
  const draft=await wait(()=>taskForm()?.querySelector('textarea[aria-label="备注"]'),'完整表单及原生引用');
  assert(draft.value.includes(old+'|'+old+' 10:18]]')&&!draft.value.includes('#10:18'),'同名时间标题降级成日记链接');
  assert(taskForm()?.textContent.includes('同名时间标题'),'完整表单说明降级原因');
  await click(()=>btn(taskForm(),'取消'),'关闭未改动的完整表单');
  await wait(()=>!taskForm(),'完整表单关闭');
  const original=(await read(source)).replace('### 09:20:00\nQA 可溯源观察\n\n','');
  await write(source,original);await view.render();
  await click(()=>Array.from(root.querySelectorAll('.wb-item-title')).find(el=>el.textContent==='QA 可溯源观察'),'打开已失去原记录的任务');
  await wait(()=>q('.wb-related-records')?.textContent.includes('来源记录已不存在'),'删除来源后显示提示');
  assert(!q('.wb-related-record'),'已删除来源不提供错误的跳转');
  await click(()=>control('detail-close'),'关闭已失去来源的任务详情');

  type(control('capture-input'),'QA 用户原有草稿');
  await click(()=>control('title-qa-evolve-doing'),'任务详情');
  await click(()=>control('detail-progress'),'记一笔');await menu('记进展');
  await wait(()=>control('capture-input')?.textContent.includes('#工作台|QA 支持进展]]'),'进展草稿追加');
  const capture=control('capture-input');
  assert(capture.textContent.startsWith('QA 用户原有草稿'),'进展入口保留已有草稿');
  type(capture,capture.textContent+'\nQA 进展核对完成');
  key(capture,'Enter',{ctrlKey:true});
  const logged=await wait(async()=>{const text=await read(target.path);return text.includes('QA 进展核对完成')&&text;},'写入进展记录');
  const recordSection=logged.split(/^## 记录$/m)[1]?.split(/^## (?!#)/m)[0];
  assert(recordSection?.includes('QA 进展核对完成')&&!recordSection.includes('<!-- wb:'),'进展记录不写隐形标记');
  await click(()=>control('title-qa-evolve-doing'),'重新打开任务详情');
  await wait(()=>q('.wb-related-records')?.textContent.includes('进展记录'),'新进展反显');
  assert(q('.wb-related-record')?.textContent.includes('QA 用户原有草稿'),'反显进展保留记录的首行摘要');
  await click(()=>control('detail-close'),'关闭任务详情');
  await click(()=>control('daily-review'),'今日收口入口');
  const review=await wait(()=>document.querySelector('.wb-daily-review')?.querySelector('[data-wb-focus="review-copy"]')?.closest('.wb-daily-review'),'收口快照');
  assert(review.textContent.includes('今日达成')&&review.textContent.includes('待收尾任务')&&review.textContent.includes('今日记录速览')&&review.textContent.includes('QA 已完成'),'收口显示三段并包含今日完成');
  assert(!!review.querySelector('[data-wb-focus="review-complete-qa-evolve-due"]'),'收口任务支持直接勾选完成');
  const beforeReview=await read(target.path);
  await click(()=>review.querySelector('[data-wb-focus="review-tomorrow-qa-evolve-due"]'),'将今日任务顺延至明天');
  await wait(async()=>{
   const text=await read(target.path);
   return text.includes('QA 今日到期 <!-- wb:id=qa-evolve-due --> ⏳ '+tomorrow+' 📅 '+today);
  },'顺延写入计划日期并保留原截止日期');
  await click(()=>review.querySelector('[data-wb-focus="review-undo"]'),'撤销顺延');
  await wait(async()=>await read(target.path)===beforeReview,'收口撤销恢复精确正文');
  assert(!!await wait(()=>review.getAttribute('aria-busy')!=='true'&&review.querySelector('[data-wb-focus="review-more-qa-evolve-doing"]'),'撤销后收口界面就绪'),'收口提供更多处理菜单');
  await click(()=>review.querySelector('[data-wb-focus="review-more-qa-evolve-doing"]'),'打开更多处理菜单');
  await menu('退出进行中');
  await wait(async()=> (await read(target.path)).includes('- [ ] QA 支持进展'),'进行中状态写回');
  const copy=await wait(()=>{
   const button=review.querySelector('[data-wb-focus="review-copy"]');
   return review.getAttribute('aria-busy')!=='true'&&review.querySelector('[data-wb-focus="review-undo"]')&&button&&!button.disabled&&button;
  },'收口写回后登记撤销');
  key(copy,'z',{ctrlKey:true});
  await wait(async()=>await read(target.path)===beforeReview,'Ctrl+Z 撤回收口操作');
  assert((await read(target.path)).includes('- [/] QA 支持进展'),'撤销恢复进行中状态');
  await wait(()=>review.getAttribute('aria-busy')!=='true','收口完成撤销');
  await closeModal(review,'关闭今日收口');
  await wait(()=>!document.querySelector('.wb-daily-review'),'关闭今日收口');
  const beginBatch=async()=>{
   assert(!q('.wb-task-tools .wb-batch-toggle')&&!q('.wb-task-tools [data-wb-focus="batch-toggle"]'),'普通模式工具栏没有常驻多选按钮');
   await click(()=>control('filters-toggle'),'打开任务筛选');
   await click(()=>document.querySelector('.wb-task-filter-popup [data-wb-focus="batch-toggle"]'),'从筛选进入批量选择');
   await click(()=>control('select-qa-evolve-doing'),'选择进行中任务');
   await click(()=>control('select-qa-evolve-due'),'选择到期任务');
  };
  await beginBatch();
  await click(()=>control('batch-due'),'批量改期');
  await menu('明天');
  await wait(async()=>{
   const text=await read(target.path);
   return text.includes('QA 今日到期 <!-- wb:id=qa-evolve-due --> 📅 '+tomorrow)&&text.includes('QA 支持进展 <!-- wb:id=qa-evolve-doing --> 📅 '+tomorrow);
  },'两条任务均改期');
  await wait(()=>!q('.wb-batch')&&view.undoAction&&control('pulse-doing'),'批量改期后登记组合撤销');
  key(control('pulse-doing'),'z',{ctrlKey:true});
  await wait(async()=>await read(target.path)===beforeReview,'一次撤销恢复批量改期');
  assert(await read(target.path)===beforeReview,'改期撤销恢复原日记逐字节内容');
  await beginBatch();
  await click(()=>control('batch-focus'),'批量加入今日聚焦');
  await wait(async()=>{
   const text=await read(target.path);
   return text.split('\n').filter(line=>/QA (支持进展|今日到期)/.test(line)&&line.includes('<!-- wb:focus -->')).length===2;
  },'两条任务均写入关注标记');
  await wait(()=>!q('.wb-batch')&&row('qa-evolve-due'),'批量聚焦后恢复任务行');
  await beginBatch();
  assert(control('batch-focus')?.textContent==='取消关注','全为关注任务时显示取消关注');
  await click(()=>control('batch-focus'),'批量取消关注');
  const afterBatchFocus=beforeReview.replace('QA 今日到期 📅 '+today+' <!-- wb:id=qa-evolve-due -->','QA 今日到期 <!-- wb:id=qa-evolve-due --> 📅 '+today);
  await wait(async()=>await read(target.path)===afterBatchFocus,'批量取消后移除两条任务的关注标记');
  assert(await read(target.path)===afterBatchFocus,'批量聚焦和取消保留选中任务的状态与截止日期');
 }finally{await cleanup();}
 return {passed:qa.results.length,results:qa.results};
})().catch(error=>({error:error.message,stack:error.stack}))

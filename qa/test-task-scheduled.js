(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,assert,wait,read,write,cleanup,click,menu,type,key,closeModal,home,definitions}=qa;
 const target=await p.workbench.preview();
 const today=qa.dateFrom(target.path);
 const tomorrow=qa.dateShift(today,1);
 const past=qa.dateShift(today,-2);
 const later=qa.dateShift(today,4);
 const plus2=qa.dateShift(today,2);
 const plus7=qa.dateShift(today,7);
 const plus9=qa.dateShift(today,9);
 const view=await home();
 const {root,q,control,row}=definitions(view);
 try{
  const seed=[
   '## 记录',
   '### 08:00:00',
   'QA 双日期夹具',
   '',
   '## 工作台',
   '### 双日期演练',
   '- [ ] QA 当日截止 📅 '+today+' <!-- wb:id=qa-sched-due -->',
   '- [ ] QA 逾期延后 ⏳ '+later+' 📅 '+past+' <!-- wb:id=qa-sched-overdue -->',
   '- [ ] QA 双日期循环 🔁 every week ⏳ '+today+' 📅 '+plus2+' <!-- wb:id=qa-sched-recur -->',
   '',
  ].join('\n');
  await write(target.path,seed);
  view.mode='dual';
  view.taskScope={scope:'smart',smart:'focus'};
  await view.render();
  await wait(()=>row('qa-sched-due')&&row('qa-sched-recur'),'双日期夹具加载就绪');

  assert(!row('qa-sched-overdue'),'计划推迟到未来的逾期任务退出今日聚焦');

  const quick=await wait(()=>control('quick-add'),'快速添加框就绪');
  type(quick,'QA 快添双日期 @计划今天 @'+later);
  const preview=q('.wb-quick-preview')?.textContent||'';
  assert(preview.includes('计划')&&preview.includes('截止'),'快速添加预览同时显示计划与截止');
  key(quick,'Enter');
  await wait(async()=>{
   const text=await read(target.path);
   return text.includes('QA 快添双日期')&&text.includes('⏳ '+today)&&text.includes('📅 '+later);
  },'快速添加写入双日期');
  const addedId=(await p.workbench.snapshot(true)).items.find(item=>item.title==='QA 快添双日期')?.id;
  assert(!!addedId,'新任务解析出稳定 ID');
  await wait(()=>row(addedId)?.querySelector('.wb-badge-sched')&&row(addedId)?.querySelector('.wb-badge-due, .wb-meta-due'),'列表同时显示计划与截止徽标');

  const tasksApi=app.plugins.plugins['obsidian-tasks-plugin']?.apiV1;
  assert(typeof tasksApi?.queryTasks==='function','合成库已加载 Tasks 查询 API');
  const tasksHit=()=>tasksApi.queryTasks('scheduled today').some(task=>task.originalMarkdown.includes('wb:id='+addedId+' '));
  await wait(tasksHit,'Tasks 读取到工作台写入的计划日期');
  assert(tasksHit(),'工作台 ⏳ 写回格式兼容 Tasks 原生查询');

  await click(()=>control('title-'+addedId),'打开双日期任务详情');
  await wait(()=>q('.wb-task-detail')&&control('detail-scheduled'),'任务详情显示计划日期入口');
  await click(()=>control('detail-scheduled'),'打开详情计划日期菜单');
  await menu('明天');
  await wait(async()=>{
   const text=await read(target.path);
   return text.includes('wb:id='+addedId+' --> ➕ '+today+' ⏳ '+tomorrow+' 📅 '+later);
  },'详情修改计划日期并保留原截止日期');
  assert((await p.workbench.snapshot(true)).byId.get(addedId)?.due===later,'修改计划日期后截止日期不变');
  await click(()=>control('detail-close'),'关闭任务详情');
  await wait(()=>!q('.wb-task-detail'),'任务详情关闭');

  await click(()=>control('smart-due'),'切到排期视图');
  await wait(()=>row('qa-sched-overdue'),'排期视图包含逾期延后任务');
  assert(!!row('qa-sched-overdue')?.querySelector('.wb-badge-due.wb-due-overdue'),'推迟计划日期不掩盖真实截止逾期红标');

  await click(()=>control('smart-all'),'切到全部任务视图');
  await wait(()=>control('filters-toggle'),'筛选按钮就绪');
  await click(()=>control('filters-toggle'),'打开任务筛选');
  const overduePill=()=>Array.from(document.querySelectorAll('.wb-task-filter-popup .wb-tfp-pill')).find(el=>el.textContent.trim()==='已逾期');
  await click(overduePill,'按已逾期筛选');
  await wait(()=>row('qa-sched-overdue'),'已逾期筛选命中逾期延后任务');
  assert(!row('qa-sched-due'),'今日截止任务不被误判为已逾期');

  const beforeReview=await read(target.path);
  await click(()=>control('daily-review'),'打开今日收口');
  const review=await wait(()=>document.querySelector('.wb-daily-review'),'收口弹窗就绪');
  await click(()=>review.querySelector('[data-wb-focus="review-tomorrow-qa-sched-due"]'),'顺延到明天');
  await wait(async()=>{
   const text=await read(target.path);
   return text.includes('QA 当日截止 <!-- wb:id=qa-sched-due --> ⏳ '+tomorrow+' 📅 '+today);
  },'今日收口顺延仅写入计划日期并保留原截止日期');
  assert((await read(target.path)).includes('QA 当日截止 <!-- wb:id=qa-sched-due --> ⏳ '+tomorrow+' 📅 '+today),'顺延后原截止日期保留');
  await click(()=>review.querySelector('[data-wb-focus="review-undo"]'),'撤销顺延');
  await wait(async()=>await read(target.path)===beforeReview,'撤销顺延恢复原文件');

  await click(()=>review.querySelector('[data-wb-focus="review-tomorrow-due-qa-sched-due"]'),'改截止至明天');
  await wait(async()=>{
   const text=await read(target.path);
   return text.includes('QA 当日截止 <!-- wb:id=qa-sched-due --> 📅 '+tomorrow);
  },'改截止至明天更新真实截止日期');
  assert((await read(target.path)).includes('QA 当日截止 <!-- wb:id=qa-sched-due --> 📅 '+tomorrow),'显式改截止更新截止日期');
  await click(()=>review.querySelector('[data-wb-focus="review-undo"]'),'撤销改截止');
  await wait(async()=>await read(target.path)===beforeReview,'撤销改截止恢复原文件');
  await closeModal(review,'关闭今日收口');
  await wait(()=>!document.querySelector('.wb-daily-review'),'收口弹窗关闭');

  const recurRow=(await p.workbench.snapshot(true)).byId.get('qa-sched-recur');
  assert(!!recurRow,'读取双日期重复任务');
  const doneToken=await p.workbench.setCompleted(recurRow,true);
  await wait(async()=>{
   const text=await read(target.path);
   return text.includes('⏳ '+plus7+' 📅 '+plus9);
  },'双日期重复任务按原偏移同步推进');
  assert((await read(target.path)).includes('⏳ '+plus7+' 📅 '+plus9),'双日期重复任务下期偏移一致');
  await doneToken.undo();
  assert(await read(target.path)===beforeReview,'撤销重复完成恢复原文件');

  const access=window.qaHomeAccess?.summary();
  if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  return {passed:qa.results.length,results:qa.results,access};
 }finally{
  for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();
  await cleanup();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

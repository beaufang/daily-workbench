(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,assert,wait,read,write,cleanup,click,menu,type,key,closeModal,home,definitions}=qa;
 const target=await p.workbench.preview();
 const today=qa.dateFrom(target.path);
 const tomorrow=qa.dateShift(today,1);
 const goalDir='Notes/长期目标';
 const goalTitle='投影演练';
 const goalPath=goalDir+'/'+goalTitle+'.md';
 const hadDir=!!app.vault.getAbstractFileByPath(goalDir);
 const baseline={folder:p.settings.longTermGoalsFolder,lastGoalPath:p.settings.lastGoalPath,projectGoalTasks:p.settings.projectGoalTasks,includeGoalTasks:p.settings.layout.includeGoalTasks};
 const view=await home();
 const {root,q,control,row}=definitions(view);
 const pulseNum=kind=>control('pulse-'+kind)?.querySelector('.wb-pulse-num')?.textContent?.trim();
 const parsePulse=()=>{const [d,t]=(pulseNum('completed')||'0/0').split('/').map(Number);return {d,t};};
 const findByTitle=text=>[...root.querySelectorAll('.wb-item-title,.wb-subtask-title')].find(el=>el.textContent.trim()===text);
 const rowByTitle=text=>findByTitle(text)?.closest('[data-wb-id]');
 try{
  if(app.vault.getAbstractFileByPath(goalPath))throw Error('投影测试目标已存在');
  p.settings.longTermGoalsFolder='';
  p.settings.lastGoalPath=undefined;
  p.settings.projectGoalTasks=true;
  delete p.settings.layout.includeGoalTasks;
  await p.save();
  await p.savePrefs();

  await write(target.path,[
   '## 记录',
   '### 08:30:00',
   'QA 投影夹具记录',
   '',
   '## 工作台',
   '### 工作',
   '- [ ] QA 日常对照任务 📅 '+today+' <!-- wb:id=qa-proj-daily -->',
   '',
  ].join('\n'));
  view.mode='dual';
  view.taskScope={scope:'smart',smart:'focus'};
  await view.render();
  await wait(()=>row('qa-proj-daily'),'日常对照任务就绪');
  const basePulse=parsePulse();
  if(!app.vault.getAbstractFileByPath(goalDir))await app.vault.createFolder(goalDir);
  await app.vault.create(goalPath,[
   '---',
   'type: long-term-goal',
   'status: active',
   'created: '+today,
   '---',
   '## 任务',
   '- [ ] QA 目标无日期积压 <!-- wb:id=qa-proj-backlog -->',
   '- [ ] QA 目标到期任务 📅 '+today+' <!-- wb:id=qa-proj-due -->',
   '',
  ].join('\n'));

  await view.render();
  await wait(()=>row('qa-proj-daily')&&row('qa-proj-due'),'今日聚焦同时加载日常与目标投影任务');
  assert(!row('qa-proj-backlog'),'无日期未关注的目标积压任务不进入今日聚焦');
  assert(row('qa-proj-due')?.querySelector('.wb-meta-goal')?.textContent?.trim()===goalTitle,'投影任务显示所属目标徽章');
  assert(pulseNum('completed')===`${basePulse.d}/${basePulse.t+1}`,'顶栏今日脉搏计入投影聚焦任务');

  await click(()=>control('quick-list'),'切换快添目标为长期目标');
  await menu(goalTitle);
  const quick=await wait(()=>control('quick-list')?.classList.contains('is-goal')&&control('quick-add'),'快添选中目标');
  type(quick,'QA 快添投影任务 @今天');
  key(quick,'Enter');
  await wait(()=>!!rowByTitle('QA 快添投影任务'),'日常快添目标任务立即投影进今日聚焦');
  const addedId=rowByTitle('QA 快添投影任务')?.dataset.wbId;
  assert(!!addedId&&rowByTitle('QA 快添投影任务')?.querySelector('.wb-meta-goal')?.textContent?.trim()===goalTitle,'新增投影任务带目标徽章');
  assert((await read(goalPath)).includes('QA 快添投影任务')&&!(await read(target.path)).includes('QA 快添投影任务'),'正本仅写入目标笔记，原日记零副本');
  assert(pulseNum('completed')===`${basePulse.d}/${basePulse.t+2}`,'快添投影任务同步更新今日脉搏');

  await click(()=>control('smart-due'),'切到排期列表');
  await wait(()=>row('qa-proj-due')&&!row('qa-proj-backlog'),'排期列表纳入目标到期任务且排除无日期积压');
  assert(!!row('qa-proj-due')?.querySelector('.wb-meta-goal'),'排期列表保留目标徽章');
  await click(()=>control('smart-board'),'切到排期看板');
  await wait(()=>q('.wb-kanban-wrap'),'排期看板渲染完成');
  const undatedCol=q('.wb-kanban-col[data-wb-col="none"]');
  assert(!undatedCol?.querySelector('[data-wb-id="qa-proj-backlog"]'),'无日期目标积压不进入排期看板无日期列');
  await click(()=>control('display-list'),'切回列表视图');
  await wait(()=>control('smart-all'),'返回列表视图');

  await click(()=>control('smart-all'),'切到全部任务');
  await wait(()=>row('qa-proj-daily')&&!row('qa-proj-backlog'),'全部任务默认不混入无日期目标积压');
  const incBtn=await wait(()=>control('all-goals-toggle'),'包含目标任务开关可见');
  assert(incBtn.getAttribute('aria-pressed')==='false'&&incBtn.classList.contains('wb-goal-include-toggle'),'开关初始未启用');
  await click(()=>control('all-goals-toggle'),'开启包含目标任务');
  await wait(()=>row('qa-proj-backlog')&&control('all-goals-toggle')?.getAttribute('aria-pressed')==='true','开启后显示目标积压任务');
  assert(!!row('qa-proj-backlog')?.querySelector('.wb-meta-goal'),'全部任务开启后目标积压带目标徽章');
  await click(()=>control('all-goals-toggle'),'关闭包含目标任务');
  await wait(()=>!row('qa-proj-backlog')&&control('all-goals-toggle')?.getAttribute('aria-pressed')==='false','关闭后恢复日常边界');
  assert(!row('qa-proj-backlog'),'关闭开关后目标积压再次隐藏');

  await click(()=>control('smart-focus'),'回到今日聚焦');
  await wait(()=>row('qa-proj-daily')&&row('qa-proj-due'),'今日聚焦就绪');
  const dragData=new DataTransfer();
  const srcEl=row('qa-proj-due').querySelector('.wb-row');
  const dstEl=row('qa-proj-daily').querySelector('.wb-row');
  const beforeDaily=await read(target.path);
  const beforeGoal=await read(goalPath);
  srcEl.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:dragData}));
  dstEl.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dragData}));
  assert(dstEl.classList.contains('is-subtask-drop-invalid')&&(dstEl.dataset.wbDropHint||'').includes('长期目标'),'跨文件拖拽目标任务到日常任务显示禁止提示');
  dstEl.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dragData}));
  srcEl.dispatchEvent(new DragEvent('dragend',{bubbles:true,cancelable:true,dataTransfer:dragData}));
  assert(await read(target.path)===beforeDaily&&await read(goalPath)===beforeGoal,'跨文件拖拽被拦截且两份正本未改动');

  await click(()=>control('check-'+addedId),'原地勾选投影任务');
  await wait(async()=>(await read(goalPath)).includes('- [x] QA 快添投影任务'),'勾选直接写回目标笔记');
  assert(!(await read(target.path)).includes('QA 快添投影任务'),'勾选后原日记无副本');
  await wait(()=>pulseNum('completed')===`${basePulse.d+1}/${basePulse.t+2}`,'完成后今日脉搏分子同步加一');
  await click(()=>view.containerEl.querySelector('.wb-toast-undo'),'点击撤销勾选');
  await wait(async()=>(await read(goalPath)).includes('- [ ] QA 快添投影任务'),'撤销恢复目标笔记');

  await click(()=>control('title-qa-proj-due'),'打开投影任务详情');
  await wait(()=>q('.wb-task-detail')&&control('detail-goal'),'详情显示所属目标入口');
  assert(control('detail-goal').textContent.includes(goalTitle),'详情所属目标显示目标名称');
  await click(()=>control('detail-goal'),'点击详情所属目标');
  await wait(()=>q('.wb-goal-switch')?.textContent.includes(goalTitle),'点击所属目标跳转进目标详情');

  await click(()=>control('smart-focus'),'返回今日聚焦验证徽章跳转');
  await wait(()=>control('task-goal-qa-proj-due'),'目标徽章按钮就绪');
  await click(()=>control('task-goal-qa-proj-due'),'点击行内目标徽章');
  await wait(()=>q('.wb-goal-switch')?.textContent.includes(goalTitle),'点击行内目标徽章跳转目标详情');

  await click(()=>control('smart-focus'),'回到今日聚焦打开今日收口');
  await wait(()=>row('qa-proj-due'),'投影任务仍在聚焦');
  const goalSnapshotBefore=await read(goalPath);
  await click(()=>control('daily-review'),'打开今日收口');
  const review=await wait(()=>document.querySelector('.wb-daily-review')?.querySelector('[data-wb-focus="review-copy"]')?.closest('.wb-daily-review'),'今日收口弹窗就绪');
  assert(review.textContent.includes('QA 目标到期任务')&&!!review.querySelector('[data-wb-focus="review-goal-badge-qa-proj-due"]'),'今日收口包含目标任务并显示目标徽章');
  await click(()=>review.querySelector('[data-wb-focus="review-tomorrow-qa-proj-due"]'),'收口顺延投影任务至明天');
  await wait(async()=>(await read(goalPath)).includes('⏳ '+tomorrow+' 📅 '+today),'收口顺延精确写回目标笔记并保留原截止日');
  assert((await read(goalPath)).includes('⏳ '+tomorrow+' 📅 '+today),'目标笔记正本保留真实截止日并写入明天计划日');
  assert(await read(target.path)===beforeDaily,'收口顺延不改动原日记');
  await click(()=>review.querySelector('[data-wb-focus="review-undo"]'),'收口撤销顺延');
  await wait(async()=>review.getAttribute('aria-busy')!=='true'&&await read(goalPath)===goalSnapshotBefore,'收口撤销恢复目标笔记');
  await closeModal(review,'关闭今日收口');
  await wait(()=>!document.querySelector('.wb-daily-review'),'收口弹窗已关闭');

  const goalFile=app.vault.getAbstractFileByPath(goalPath);
  await app.vault.modify(goalFile,(await read(goalPath)).replace('status: active','status: completed'));
  await wait(()=>!row('qa-proj-due')&&pulseNum('completed')===`${basePulse.d}/${basePulse.t}`,'归档目标后其任务立即退出今日聚焦与脉搏');
  assert(!row('qa-proj-due')&&pulseNum('completed')===`${basePulse.d}/${basePulse.t}`,'归档目标后聚焦与今日脉搏同步清零');
  await click(()=>control('smart-due'),'检查排期无归档目标残留');
  await wait(()=>control('smart-due')?.getAttribute('aria-selected')==='true'&&!row('qa-proj-due'),'归档目标任务退出排期');
  assert(!row('qa-proj-due'),'归档目标任务不再出现在排期');

  const access=window.qaHomeAccess?.summary();
  if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  return {passed:qa.results.length,results:qa.results,access};
 }finally{
  for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();
  const goalFile=app.vault.getAbstractFileByPath(goalPath);
  if(goalFile)await app.vault.delete(goalFile);
  if(!hadDir){
   const dir=app.vault.getAbstractFileByPath(goalDir);
   if(dir?.children?.length===0){
    const fs=require('fs').promises,path=require('path');
    const base=path.resolve(globalThis.qaExpectedVault),dirPath=path.join(base,goalDir);
    if(await fs.realpath(dirPath)!==dirPath||await fs.realpath(base)!==base)throw Error('目标测试目录解析到其他路径');
    await fs.rmdir(dirPath);
   }
  }
  p.settings.longTermGoalsFolder=baseline.folder;
  p.settings.lastGoalPath=baseline.lastGoalPath;
  p.settings.projectGoalTasks=baseline.projectGoalTasks;
  if(baseline.includeGoalTasks)p.settings.layout.includeGoalTasks=true;
  else delete p.settings.layout.includeGoalTasks;
  await p.save();
  await p.savePrefs();
  await cleanup();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

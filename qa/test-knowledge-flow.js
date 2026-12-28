(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,assert,wait,read,write,cleanup,click,btn,menu,submenu,type,closeModal}=qa;
 const target=await p.capture.preview('daily');
 const today=qa.dateFrom(target.path);
 const previousDue=qa.dateShift(today,-3);
 const oldDate='2024-01-01';
 const oldDaily=qa.dailyPath(oldDate);
 const notePath='Notes/QA 沉淀目标.md';
 const vaultTaskPath='Notes/QA 外部待办.md';
 const view=await qa.home();
 const {root,q,control,record,row}=qa.definitions(view);
 const prevVaultTasks=structuredClone(p.settings.vaultTasks);
 const prevStaleDays=p.settings.staleDays;
 const previousDismissal=p.settings.staleDismissedDate;
 const localPrefs=app.vault.configDir+'/plugins/'+p.manifest.id+'/view-state.json';
 const staleTrigger=()=>q('.wb-task-tools .wb-stale-trigger');
 const stalePopover=()=>root.ownerDocument.querySelector('.wb-stale-popover:popover-open');
 const prevReviewFolders=[...p.settings.reviewVaultFolders];
 const noteBackups=new Map();
 const writeNote=async(path,text)=>{
  if(!noteBackups.has(path))noteBackups.set(path,await read(path));
  const folder=path.slice(0,path.lastIndexOf('/'));
  if(folder&&!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);
  const file=app.vault.getAbstractFileByPath(path);
  if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);
  p.data.invalidate(path);
 };
 const cleanupNotes=async()=>{
  for(const [path,before] of noteBackups){
   const file=app.vault.getAbstractFileByPath(path);
   if(before===null){if(file)await app.vault.delete(file);}
   else if(file)await app.vault.modify(file,before);else await app.vault.create(path,before);
   p.data.invalidate(path);
  }
 };
 const tick=String.fromCharCode(96),fence=tick.repeat(3);
 try{
  await writeNote(notePath,'# QA 沉淀目标\n\n## 摘录\n已有要点\n');
  await writeNote(vaultTaskPath,'# QA 外部待办\n- [ ] QA 库内散落事项\n');
  await write(oldDaily,'## 工作台\n### 工作\n- [ ] QA 静置旧任务 <!-- wb:id=qa-kf-stale -->\n- [x] QA 周期巡检 ✅ '+oldDate+' <!-- wb:id=qa-kf-legacy-recur -->\n');
  await write(target.path,[
   '## 记录',
   '### 09:10:00',
   '[[QA 沉淀目标]]：这是值得沉淀的系统观察。',
   fence+'txt',
   'echo hello-workbench',
   fence,
   '',
   '## 工作台',
   '### 工作',
   '- [ ] QA 专注任务 <!-- wb:id=qa-kf-now -->',
   '- [ ] QA 周期巡检 🔼 📅 '+previousDue+' <!-- wb:id=qa-kf-recur -->',
   '  > QA 周期任务备注',
   ''
  ].join('\n'));
  delete p.settings.staleDismissedDate;
  p.settings.staleDays=14;
  p.settings.vaultTasks={enabled:true,folders:['Notes']};
  p.settings.reviewVaultFolders=['Notes'];
  await p.save();
  view.mode='dual';
  view.taskScope={scope:'smart',smart:'all'};
  view.recordText='';
  view.recordRange='all';
  await view.render();

  await wait(()=>record('这是值得沉淀的系统观察')&&row('qa-kf-now')&&row('qa-kf-recur'),'知识流夹具渲染就绪');
  assert(!!record('这是值得沉淀的系统观察').querySelector('.wb-code-copy'),'记录内代码块挂载一键复制按钮');

  await click(()=>record('这是值得沉淀的系统观察').querySelector('[aria-label="添加星标"]'),'给记录加星标');
  await wait(async()=>(await read(target.path)).includes('<!-- wb:star -->'),'星标写回日记正本');
  await wait(()=>record('这是值得沉淀的系统观察')?.classList.contains('is-starred'),'记录呈现星标状态');

  const recordActions=record('这是值得沉淀的系统观察').querySelectorAll('.wb-rec-act-btn');
  assert(recordActions.length===3&&recordActions[1].getAttribute('aria-label')==='快速转为任务','记录快捷操作仅保留星标、快速转为任务和更多');
  await click(()=>record('这是值得沉淀的系统观察')?.querySelector('.wb-record-menu'),'打开记录操作菜单');
  await menu('沉淀到笔记');
  const distillModal=await wait(()=>document.querySelector('.wb-distill [data-wb-focus="distill-submit"]')?.closest('.wb-distill'),'沉淀弹窗加载就绪');
  assert(distillModal.textContent.includes('QA 沉淀目标'),'沉淀弹窗自动推荐记录中提及的笔记');
  await click(()=>distillModal.querySelector('[data-wb-focus="distill-submit"]'),'确认追加到目标笔记');
  await wait(()=>!document.querySelector('.wb-distill'),'沉淀弹窗提交后关闭');
  const noteAfter=await read(notePath);
  assert(noteAfter.includes('这是值得沉淀的系统观察')&&noteAfter.includes(today+'#09:10:00'),'目标笔记写入正文与溯源双链');
  assert((await read(target.path)).includes('wb:distilled='),'原日记记录写入沉淀回链标记');
  await wait(()=>!!record('这是值得沉淀的系统观察')?.querySelector('.wb-distilled-badge'),'记录卡片渲染已沉淀胶囊');

  await click(()=>control('records-topics'),'打开主题浮层验证双链与星标');
  const topicsPopup=await wait(()=>document.querySelector('.wb-topics-popup'),'主题浮层已打开');
  assert(topicsPopup.textContent.includes('仅看星标'),'主题浮层提供仅看星标筛选');
  const noteChip=Array.from(topicsPopup.querySelectorAll('button')).find(el=>el.textContent.includes('QA 沉淀目标'));
  assert(!!noteChip,'高频提及笔记包含目标笔记');
  await click(()=>noteChip,'点击高频提及笔记进入专题线程');
  await click(()=>control('records-topics'),'收起主题浮层');
  const threadBar=await wait(()=>q('.wb-thread-bar'),'专题线程条已展示');
  assert(threadBar.textContent.includes('QA 沉淀目标'),'专题线程条显示笔记名与计数');
  await click(()=>q('[data-wb-focus="records-thread-order"]'),'切换专题正序阅读');
  await wait(()=>q('[data-wb-focus="records-thread-order"]')?.textContent.includes('正序'),'专题线程切换为按时间正序');
  await click(()=>q('.wb-col-records button[aria-label*="清除提及筛选"]'),'清除专题筛选');

  const recurRow=()=>row('qa-kf-recur');
  const recurLine=async()=>(await read(target.path)).split('\n').find(line=>line.includes('wb:id=qa-kf-recur'));
  await click(()=>control('source-qa-kf-recur'),'打开已有任务菜单');
  await submenu('排期与属性','设置重复');
  await menu('每周');
  const savedPreset=await wait(async()=>{const line=await recurLine();return line.includes('🔁 every week')&&line;},'任务菜单将每周周期写入日记');
  assert(savedPreset.includes('📅 '+previousDue)&&savedPreset.includes('🔼')&&(await read(target.path)).includes('  > QA 周期任务备注'),'修改周期保留原截止日期、优先级和备注');
  await wait(()=>recurRow()?.querySelector('.wb-row-metadata .wb-badge-recur')?.textContent==='每周','重绘后显示每周徽标');
  await click(()=>control('title-qa-kf-recur'),'打开任务详情');
  await wait(()=>control('detail-recurrence-count'),'任务详情显示累计完成字段');
  assert(control('detail-recurrence-count')?.textContent==='尚未开始统计','未关联的同名历史任务不会提前计入');
  await click(()=>control('detail-recurrence'),'打开详情周期菜单');
  await menu('自定义重复…');
  const customForm=await wait(()=>document.querySelector('.wb-modal form')?.querySelector('[name="interval"]')?.form,'自定义周期窗口');
  const field=name=>customForm.elements.namedItem(name);
  assert(field('unit').value==='week'&&field('interval').value==='1','自定义周期读取当前周期');
  field('unit').value='day';field('unit').dispatchEvent(new Event('input',{bubbles:true}));
  type(field('interval'),'3');
  field('anchor').value='done';field('anchor').dispatchEvent(new Event('input',{bubbles:true}));
  await click(()=>btn(customForm,'保存'),'保存每三天且按完成日期起算');
  await wait(async()=>(await recurLine()).includes('🔁 every 3 days when done'),'自定义周期写回原日记');
  await wait(()=>control('detail-recurrence')?.textContent.includes('按完成日期'),'详情重新渲染后显示自定义周期');
  assert(control('detail-recurrence').textContent.includes('每 3 天'),'详情显示当前间隔');
  await click(()=>control('detail-close'),'关闭详情');

  await click(()=>control('smart-board'),'切换到任务看板');
  const recurCard=()=>q('.wb-kcard[data-wb-id="qa-kf-recur"]');
  await wait(()=>recurCard()?.querySelector('.wb-badge-recur')?.textContent==='每 3 天','看板显示自定义周期');
  await click(()=>recurCard()?.querySelector('button[aria-label="更多操作 QA 周期巡检"]'),'打开看板卡片菜单');
  await submenu('排期与属性','设置重复');
  await menu('清除重复');
  await wait(async()=>!(await recurLine()).includes('🔁')&&recurCard()&&!recurCard().querySelector('.wb-badge-recur'),'清除周期同步更新日记和看板');
  assert((await recurLine()).includes('📅 '+previousDue),'清除周期保留原截止日期');
  await click(()=>view.containerEl.querySelector('.wb-toast-undo'),'撤销清除周期');
  await wait(async()=>(await recurLine()).includes('🔁 every 3 days when done')&&recurCard()?.querySelector('.wb-badge-recur'),'撤销恢复周期与徽标');
  assert((await recurLine()).includes('🔁 every 3 days when done'),'撤销恢复原周期规则');
  await click(()=>control('display-list'),'切回任务列表');
  await wait(()=>recurRow()?.querySelector('.wb-row-metadata .wb-badge-recur svg'),'任务列表显示周期徽标');
  assert(!recurRow().querySelector('.wb-warning'),'周期任务无异常警告');
  await click(()=>recurRow()?.querySelector('.wb-checkbox-btn'),'勾选完成周期任务');
  const nextDue=qa.dateShift(today,3);
  await wait(async()=>{
   const text=await read(target.path);
   return text.includes('- [x] QA 周期巡检')&&text.includes('📅 '+nextDue);
  },'完成重复任务自动生成下一期');
  assert((await read(target.path)).split('\n').some(line=>line.startsWith('- [ ] QA 周期巡检')&&line.includes('📅 '+nextDue)&&line.includes('🔁 every 3 days when done')),'下一期按实际完成日推进 3 天');
  const currentOccurrence=async()=>(await read(target.path)).split('\n').find(line=>line.startsWith('- [ ] QA 周期巡检'));
  const firstNext=await currentOccurrence();
  const series=firstNext.match(/wb:series=([\w-]+)/)?.[1];
  const nextId=firstNext.match(/wb:id=([\w-]+)/)?.[1];
  assert(series&&(await recurLine()).includes('wb:series='+series+' -->'),'两期的日记原文包含相同系列标识');
  const recurrenceCount=()=>control('detail-recurrence-count')?.textContent;
  await click(()=>control('title-'+nextId),'打开下一期详情');
  await wait(()=>recurrenceCount(),'下一期详情显示累计完成次数');
  assert(recurrenceCount()==='1 次','下一期只统计已完成的关联期次');
  await click(()=>control('detail-recurrence'),'修改下一期重复规则');
  await menu('每周');
  await wait(async()=>(await currentOccurrence()).includes('🔁 every week')&&control('detail-recurrence')?.textContent==='每周','修改重复规则已写回');
  assert(recurrenceCount()==='1 次','修改重复规则后保留累计完成次数');
  await click(()=>control('detail-close'),'关闭下一期详情');
  await click(()=>row(nextId)?.querySelector('.wb-checkbox-btn'),'完成第二期');
  const third=await wait(async()=>{const line=await currentOccurrence();return line&&line.match(/wb:id=([\w-]+)/)?.[1]!==nextId&&line;},'生成第三期');
  assert(third.includes('wb:series='+series+' -->'),'连续生成的各期共享系列标识');
  const thirdId=third.match(/wb:id=([\w-]+)/)[1];
  await click(()=>control('title-'+thirdId),'打开第三期详情');
  await wait(()=>recurrenceCount(),'第三期详情显示累计完成次数');
  assert(recurrenceCount()==='2 次','完成第二期后累计显示两次');
  await click(()=>view.containerEl.querySelector('.wb-toast-undo'),'撤销第二期完成');
  await wait(()=>!control('title-'+thirdId)&&!control('detail-recurrence-count'),'撤销移除生成的第三期');
  await click(()=>control('title-'+nextId),'重新打开第二期详情');
  await wait(()=>recurrenceCount(),'撤销后第二期详情显示累计完成次数');
  assert(recurrenceCount()==='1 次','撤销后重新读取的累计完成数回到一次');
  await click(()=>control('detail-close'),'关闭重复任务详情');

  await click(()=>row('qa-kf-now').querySelector('[aria-label="专注此任务"]'),'启动专注槽');
  const nowBar=await wait(()=>q('.wb-now-bar'),'专注槽出现');
  assert(nowBar.textContent.includes('QA 专注任务'),'专注槽展示当前任务名');
  await click(()=>q('[data-wb-focus="now-stop"]'),'结束专注');
  await wait(()=>!q('.wb-now-bar'),'结束后专注槽收起');

  await wait(staleTrigger,'任务工具栏显示静置提醒');
  assert(!q('.wb-col-tasks .wb-stale-banner'),'任务列表上方没有静置横幅');
  assert(/^[1-9]\d*$/.test(staleTrigger().querySelector('.wb-stale-count')?.textContent||''),'静置按钮显示任务数');
  await click(staleTrigger,'展开静置提醒');
  await click(()=>stalePopover()?.querySelector('[data-wb-focus="tasks-triage"]'),'从提醒打开静置任务分拣');
  const triageModal=await wait(()=>document.querySelector('.wb-triage .wb-triage-card')?.closest('.wb-triage'),'分拣弹窗加载就绪');
  assert(triageModal.textContent.includes('QA 静置旧任务'),'分拣弹窗展示静置旧任务');
  await click(()=>Array.from(triageModal.querySelectorAll('button')).find(b=>b.textContent.includes('以后再说')),'将静置任务移入暂停');
  await wait(async()=>(await read(oldDaily)).includes('- [=] QA 静置旧任务'),'分拣暂停写回原日记');
  await wait(()=>triageModal.querySelector('.wb-form-status')?.textContent.includes('已移入暂停'),'分拣操作完成');
  await closeModal(triageModal,'关闭静置分拣弹窗');
  await write(oldDaily,(await read(oldDaily))+'- [ ] QA 暂缓提醒 <!-- wb:id=qa-kf-dismiss -->\n');
  await view.render();
  await click(staleTrigger,'展开剩余静置任务提醒');
  await click(()=>stalePopover()?.querySelector('[data-wb-focus="tasks-stale-dismiss"]'),'今日不再提醒');
  await wait(()=>!staleTrigger()&&!stalePopover(),'暂缓后提醒收起');
  await wait(async()=>JSON.parse(await read(localPrefs))?.staleDismissedDate===today,'暂缓日期自动写入设备偏好');
  assert(p.settings.staleDismissedDate===today&&!staleTrigger(),'暂缓标记生效且工具栏隐藏静置提醒');
  await click(()=>control('filters-toggle'),'打开任务筛选');
  await click(()=>document.querySelector('.wb-task-filter-popup [data-wb-focus="filter-triage"]'),'暂缓后从筛选进入分拣');
  const manualTriage=await wait(()=>document.querySelector('.wb-triage .wb-triage-card')?.closest('.wb-triage'),'手动分拣加载');
  await closeModal(manualTriage,'关闭手动分拣');

  await click(()=>control('daily-review'),'打开收口并切换本周复盘');
  const dailyModal=await wait(()=>document.querySelector('.wb-daily-review'),'收口弹窗打开');
  await click(()=>dailyModal.querySelector('[data-wb-focus="review-period-weekly"]'),'切换本周复盘');
  await wait(()=>dailyModal.textContent.includes('本周脉搏')&&dailyModal.textContent.includes('本周值得沉淀的记录'),'本周复盘渲染脉搏与待沉淀候选');
  await closeModal(dailyModal,'关闭复盘弹窗');

  const vaultDetails=await wait(()=>q('.wb-vault-tasks'),'库内笔记任务折叠区出现');
  vaultDetails.open=true;
  vaultDetails.dispatchEvent(new Event('toggle'));
  const vaultRow=await wait(()=>q('.wb-vault-task-row'),'扫描出库内散落任务');
  assert(vaultRow.textContent.includes('QA 库内散落事项'),'显示非日记笔记中的任务');
  await click(()=>vaultRow.querySelector('.wb-checkbox-btn'),'原地勾选完成库内笔记任务');
  await wait(async()=>(await read(vaultTaskPath)).includes('- [x] QA 库内散落事项'),'库内笔记任务原地勾选写回');
  assert(!(await read(vaultTaskPath)).includes('wb:id='),'库内笔记不被注入 wb:id');
 }finally{
  p.settings.vaultTasks=prevVaultTasks;
  p.settings.staleDays=prevStaleDays;
  if(previousDismissal===undefined)delete p.settings.staleDismissedDate;
  else p.settings.staleDismissedDate=previousDismissal;
  await p.savePrefs();
  p.settings.reviewVaultFolders=prevReviewFolders;
  await p.save();
  await cleanup();
  await cleanupNotes();
 }
 return {passed:qa.results.length,results:qa.results};
})().catch(error=>({error:error.message,stack:error.stack}))

(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {assert,wait,read,write,cleanup,click,home}=qa;
 const pluginId='daily-workbench';
 const notePath='Notes/Workbench/示例笔记.md';
 const excludedPath='Notes/qa-excluded.md';
 const goalDir='Notes/长期目标';
 const activeGoalTitle='协议演练目标';
 const archivedGoalTitle='协议归档目标';
 const activeGoalPath=goalDir+'/'+activeGoalTitle+'.md';
 const archivedGoalPath=goalDir+'/'+archivedGoalTitle+'.md';
 const hadGoalDir=!!app.vault.getAbstractFileByPath(goalDir);
 const p=app.plugins.plugins[pluginId];
 const target=await p.workbench.preview();
 const today=qa.dateFrom(target.path);
 const dailyDir=target.path.includes('/')?target.path.slice(0,target.path.lastIndexOf('/')):'';
 const backDate='2024-06-15';
 const backPath=(dailyDir?dailyDir+'/':'')+backDate+'.md';
 const hadBackFile=!!app.vault.getAbstractFileByPath(backPath);
 const noteOriginal=await read(notePath);
 const baseline={
  folder:p.settings.longTermGoalsFolder,
  lastGoalPath:p.settings.lastGoalPath,
  protocolEnabled:p.settings.protocolEnabled,
  privacy:p.recordPrivacy,
 };
 const closeAllModals=async()=>{
  for(const modal of Array.from(document.querySelectorAll('.modal-container'))){
   const closeBtn=modal.querySelector('.modal-close-button, .modal-header-button');
   if(closeBtn)closeBtn.click();
  }
  await wait(()=>!document.querySelector('.modal-container'),'关闭弹窗');
 };
 const closeStudioTabs=async()=>{
  for(const leaf of app.workspace.getLeavesOfType('daily-workbench-record-studio')){
   await leaf.setViewState({type:'empty'});
  }
 };
 try{
  if(app.vault.getAbstractFileByPath(activeGoalPath)||app.vault.getAbstractFileByPath(archivedGoalPath))throw Error('协议测试目标已存在');
  p.settings.longTermGoalsFolder='';
  p.settings.lastGoalPath=undefined;
  p.settings.protocolEnabled=true;
  p.setRecordPrivacy(false);
  await p.save();
  await p.savePrefs();

  await write(target.path,[
   '## 记录',
   '### 08:10:00',
   'QA 协议基线记录',
   '',
   '## 工作台',
   '### 工作',
   '',
  ].join('\n'));

  if(!app.vault.getAbstractFileByPath(goalDir))await app.vault.createFolder(goalDir);
  await app.vault.create(activeGoalPath,[
   '---',
   'type: long-term-goal',
   'status: active',
   'checkin: true',
   'metric: 时长',
   'unit: 分钟',
   'created: '+today,
   '---',
   '## 任务',
   '',
   '## 打卡',
   '',
  ].join('\n'));
  await app.vault.create(archivedGoalPath,[
   '---',
   'type: long-term-goal',
   'status: completed',
   'checkin: true',
   'created: '+today,
   '---',
   '## 任务',
   '',
   '## 打卡',
   '',
  ].join('\n'));

  const view=await home();
  p.openSettings();
  const settingRoot=await wait(()=>app.setting.activeTab?.containerEl?.querySelector('.wb-settings-tabs')&&app.setting.activeTab.containerEl,'打开工作台设置');
  await click(()=>settingRoot.querySelector('[data-wb-setting="tab-general"]'),'切到常规页签');
  const toggleSelector='[data-wb-setting="protocol-enabled"]';
  const toggle=await wait(()=>settingRoot.querySelector(toggleSelector),'协议外部写入开关可见');
  assert(p.settings.protocolEnabled===true&&!!toggle,'协议外部写入总开关默认开启并在常规页签可见');
  await click(()=>app.setting.activeTab?.containerEl?.querySelector(toggleSelector),'关闭协议外部写入总开关');
  await wait(()=>p.settings.protocolEnabled===false,'关闭协议外部写入总开关');
  const blockedRec=await p.handleProtocol({action:'daily-workbench',op:'record',text:'被开关拒绝',silent:'1'});
  const blockedTask=await p.handleProtocol({action:'daily-workbench',op:'task',title:'被开关拒绝任务',silent:'1'});
  assert(!blockedRec.ok&&blockedRec.code==='disabled','关闭开关后拒绝 record 写入');
  assert(!blockedTask.ok&&blockedTask.code==='disabled','关闭开关后拒绝 task 写入');
  assert(!(await read(target.path)).includes('被开关拒绝'),'关闭开关后日记文件零改动');
  const allowedOpen=await p.handleProtocol({action:'daily-workbench',op:'open',view:'tasks'});
  assert(allowedOpen.ok,'关闭开关后 op=open 仍正常打开工作台');
  await click(()=>app.setting.activeTab?.containerEl?.querySelector(toggleSelector),'重新开启协议外部写入总开关');
  await wait(()=>p.settings.protocolEnabled===true,'重新开启协议外部写入总开关');
  app.setting.close();

  const noteFile=app.vault.getAbstractFileByPath(notePath);
  const noteLeaf=app.workspace.getLeaf('tab');
  await noteLeaf.openFile(noteFile,{active:true});
  await wait(()=>app.workspace.getActiveFile()?.path===notePath&&app.workspace.getMostRecentLeaf()?.view===noteLeaf.view,'切到普通笔记标签页');

  const recRes=await p.handleProtocol({
   action:'daily-workbench',
   op:'record',
   text:'URI 静默记录 <!-- wb:id=fake --> <!-- wb:star -->',
   tags:'灵感,协议',
   note:notePath,
   silent:'1',
  });
  assert(recRes.ok&&recRes.path===target.path,'op=record 写入今日日记');
  assert(app.workspace.getMostRecentLeaf()?.view===noteLeaf.view,'silent=1 不强行切换当前编辑页签');
  const diaryAfterRec=await read(target.path);
  assert(diaryAfterRec.includes('URI 静默记录')&&diaryAfterRec.includes('#灵感')&&diaryAfterRec.includes('#协议')&&diaryAfterRec.includes('[[示例笔记]]'),'record 自动补齐标签与双链');
  assert(!diaryAfterRec.includes('wb:id=fake')&&!diaryAfterRec.includes('wb:star'),'record 过滤伪造 HTML 注释');

  const backRes=await p.handleProtocol({action:'daily-workbench',op:'record',text:'历史补录测试',date:backDate,silent:'1'});
  assert(backRes.ok&&backRes.path===backPath&&(await read(backPath)).includes('历史补录测试'),'op=record 支持指定 date 创建并写入目标日记');

  const taskRes=await p.handleProtocol({
   action:'daily-workbench',
   op:'task',
   title:'URI 双日期任务',
   scheduled:today,
   due:today,
   priority:'high',
   focus:'1',
   note:'来自协议',
   silent:'1',
  });
  assert(taskRes.ok&&!!taskRes.id,'op=task 写入日常清单并生成稳定 ID');
  const diaryAfterTask=await read(target.path);
  assert(diaryAfterTask.includes('URI 双日期任务')&&diaryAfterTask.includes('⏳ '+today)&&diaryAfterTask.includes('📅 '+today)&&diaryAfterTask.includes('<!-- wb:id='+taskRes.id+' -->'),'task 保留双日期、优先级与稳定 ID');

  const goalTaskRes=await p.handleProtocol({action:'daily-workbench',op:'task',title:'URI 目标任务',goal:activeGoalTitle,silent:'1'});
  assert(goalTaskRes.ok&&goalTaskRes.path===activeGoalPath&&(await read(activeGoalPath)).includes('URI 目标任务'),'op=task 支持写入进行中长期目标');
  const archivedTaskRes=await p.handleProtocol({action:'daily-workbench',op:'task',title:'归档拒绝任务',goal:archivedGoalTitle,silent:'1'});
  assert(!archivedTaskRes.ok&&archivedTaskRes.code==='conflict','op=task 拒绝写入已归档目标');

  const checkinRes=await p.handleProtocol({action:'daily-workbench',op:'checkin',goal:activeGoalTitle,value:'25',note:'URI 打卡',silent:'1'});
  assert(checkinRes.ok&&(await read(activeGoalPath)).includes('[时长:: 25 分钟]')&&(await read(activeGoalPath)).includes('URI 打卡'),'op=checkin 写入进行中目标数值打卡');
  const archivedCheckin=await p.handleProtocol({action:'daily-workbench',op:'checkin',goal:archivedGoalTitle,silent:'1'});
  assert(!archivedCheckin.ok&&archivedCheckin.code==='conflict','op=checkin 拒绝写入已归档目标');

  const firstLine=noteOriginal.split('\n').map(line=>line.trim()).find(line=>line&&!line.startsWith('#')&&!line.startsWith('---'))||'示例';
  const quoteText=firstLine.slice(0,18);
  const annRes=await p.handleProtocol({action:'daily-workbench',op:'annotate',note:notePath,quote:quoteText,comment:'URI 离岸批注',silent:'1'});
  assert(annRes.ok&&annRes.path===target.path,'op=annotate 写入今日日记');
  assert((await read(target.path)).includes('URI 离岸批注')&&(await read(notePath))===noteOriginal,'op=annotate 原文笔记字节零改动');
  const annDaily=await p.handleProtocol({action:'daily-workbench',op:'annotate',note:target.path,quote:'QA',silent:'1'});
  assert(!annDaily.ok&&annDaily.code==='forbidden','op=annotate 拒绝批注日记文件');

  for(const [bad,expectedCode] of [['../Private/secret.md','invalid'],[excludedPath,'forbidden'],['Private/a.md','forbidden'],['Notes/secret.mdenc','forbidden']]){
   const r=await p.handleProtocol({action:'daily-workbench',op:'record',text:'越权测试',note:bad,silent:'1'});
   assert(!r.ok&&r.code===expectedCode,'拒绝越权或排除路径: '+bad);
  }
  assert(!(await read(target.path)).includes('越权测试'),'越权路径请求零写入');

  const batchResults=await Promise.all([
   p.handleProtocol({action:'daily-workbench',op:'record',text:'并发记录-A',silent:'1'}),
   p.handleProtocol({action:'daily-workbench',op:'record',text:'并发记录-B',silent:'1'}),
   p.handleProtocol({action:'daily-workbench',op:'record',text:'并发记录-C',silent:'1'}),
   p.handleProtocol({action:'daily-workbench',op:'record',text:'并发记录-D',silent:'1'}),
   p.handleProtocol({action:'daily-workbench',op:'task',title:'并发任务-A',silent:'1'}),
   p.handleProtocol({action:'daily-workbench',op:'task',title:'并发任务-B',silent:'1'}),
   p.handleProtocol({action:'daily-workbench',op:'task',title:'并发任务-C',silent:'1'}),
   p.handleProtocol({action:'daily-workbench',op:'checkin',goal:activeGoalTitle,note:'并发打卡-A',silent:'1'}),
   p.handleProtocol({action:'daily-workbench',op:'checkin',goal:activeGoalTitle,note:'并发打卡-B',silent:'1'}),
  ]);
  assert(batchResults.every(r=>r.ok),'并发 9 条 URI 写入全部成功');
  const diaryAfterBatch=await read(target.path);
  const goalAfterBatch=await read(activeGoalPath);
  for(const label of ['并发记录-A','并发记录-B','并发记录-C','并发记录-D','并发任务-A','并发任务-B','并发任务-C']){
   assert(diaryAfterBatch.includes(label),'并发写入完整保留: '+label);
  }
  const headingMatches=[...diaryAfterBatch.matchAll(/^### (\d{2}:\d{2}:\d{2})$/gm)].map(m=>m[1]);
  assert(new Set(headingMatches).size===headingMatches.length,'并发记录时间标题无重复');
  const taskIdMatches=[...diaryAfterBatch.matchAll(/<!-- wb:id=([a-zA-Z0-9_-]+) -->/g)].map(m=>m[1]);
  assert(new Set(taskIdMatches).size===taskIdMatches.length,'并发任务 ID 无重复');
  assert(goalAfterBatch.includes('并发打卡-A')&&goalAfterBatch.includes('并发打卡-B'),'并发目标打卡零丢失');

  await noteLeaf.detach();
  p.setRecordPrivacy(true);
  await p.handleProtocol({action:'daily-workbench',op:'open',view:'records',date:today});
  await wait(()=>view.mode==='records'&&!!view.contentEl.querySelector('.wb-page.is-record-privacy'),'op=open records 保持隐私遮罩');
  assert(!document.activeElement?.closest('.wb-record-input'),'隐私模式下 op=open records 不聚焦记录输入框');
  await p.handleProtocol({action:'daily-workbench',op:'open',view:'tasks'});
  await wait(()=>view.mode==='tasks','op=open tasks');
  await p.handleProtocol({action:'daily-workbench',op:'open',view:'goals'});
  await wait(()=>!!view.contentEl.querySelector('.wb-goal-heading'),'op=open goals');
  await p.handleProtocol({action:'daily-workbench',op:'open',view:'daily'});
  await wait(()=>!!document.querySelector('.wb-daily-review [data-wb-focus="review-copy"]'),'op=open daily');
  await wait(()=>document.querySelector('.wb-daily-review')?.getAttribute('aria-busy')!=='true','daily 弹窗加载完成');
  await closeAllModals();
  await p.handleProtocol({action:'daily-workbench',op:'open',view:'weekly'});
  await wait(()=>!!document.querySelector('.wb-daily-review [data-wb-focus="weekly-copy"]'),'op=open weekly');
  await wait(()=>document.querySelector('.wb-daily-review')?.getAttribute('aria-busy')!=='true','weekly 弹窗加载完成');
  await closeAllModals();
  await p.handleProtocol({action:'daily-workbench',op:'open',view:'review'});
  await wait(()=>!!document.querySelector('.wb-record-review'),'op=open review');
  await closeAllModals();
  await p.handleProtocol({action:'daily-workbench',op:'open',view:'studio'});
  await wait(()=>app.workspace.getLeavesOfType('daily-workbench-record-studio').length>0,'op=open studio');
  await closeStudioTabs();
  await p.handleProtocol({action:'daily-workbench',op:'open',view:'dual'});
  await wait(()=>view.mode==='dual'&&!!view.contentEl.querySelector('.wb-page.is-record-privacy'),'op=open dual 恢复双栏并维持隐私遮罩');
  assert(!view.contentEl.querySelector('.wb-goal-heading'),'op=open dual 退出长期目标页');
  p.setRecordPrivacy(false);

  const access=window.qaHomeAccess?.summary();
  if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  return {passed:qa.results.length,results:qa.results,access};
 }finally{
  try{app.setting.close();}catch{}
  try{await closeAllModals();}catch{}
  try{await closeStudioTabs();}catch{}
  p.settings.longTermGoalsFolder=baseline.folder;
  p.settings.lastGoalPath=baseline.lastGoalPath;
  p.settings.protocolEnabled=baseline.protocolEnabled;
  p.setRecordPrivacy(baseline.privacy);
  await p.save();
  await p.savePrefs();
  for(const path of [activeGoalPath,archivedGoalPath]){
   const file=app.vault.getAbstractFileByPath(path);
   if(file)await app.vault.delete(file);
  }
  if(!hadBackFile){
   const file=app.vault.getAbstractFileByPath(backPath);
   if(file)await app.vault.delete(file);
  }
  if(!hadGoalDir){
   const dir=app.vault.getAbstractFileByPath(goalDir);
   if(dir?.children?.length===0){
    const fs=require('fs').promises,path=require('path');
    const base=path.resolve(globalThis.qaExpectedVault),dirPath=path.join(base,goalDir);
    if(await fs.realpath(dirPath)!==dirPath||await fs.realpath(base)!==base)throw Error('目标测试目录解析到其他路径');
    await fs.rmdir(dirPath);
   }
  }
  await cleanup();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

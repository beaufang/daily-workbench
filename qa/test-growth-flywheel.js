(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {assert,wait,read,write,cleanup,click,type,home,definitions}=qa;
 const p=app.plugins.plugins['daily-workbench'];
 const now=p.capture.environment.now();
 const today=moment(now).format('YYYY-MM-DD');
 const dailyPath='Daily/Workbench/'+today+'.md';
 const articlePath='Notes/QA-批注分享测试.md';
 const goalPath='Notes/QA-目标战报测试.md';
 const sandboxDir='Daily Workbench 示例';
 const sandboxArticle=sandboxDir+'/精读示范 · 把一天过成一条线.md';
 const sandboxGoal=sandboxDir+'/示例目标 · 每天阅读 20 分钟.md';
 const sampleProp='wb'+'-sample';
 const initialArticle=[
  '# 精读分享样张',
  '',
  '## 第一节',
  '这段文字将被批注并排成系列精读分享图。',
  '',
 ].join('\n');
 const baselinePrivacy=p.recordPrivacy;
 const baselineDismissed=p.settings.onboardingDismissed;
 const baselineSandbox=p.settings.onboardingSandbox?structuredClone(p.settings.onboardingSandbox):undefined;
 const baselineLinked=[...p.settings.linkedGoalPaths];
 const baselineStyle=app.loadLocalStorage('daily-workbench:share-style');
 const noteBackups=new Map();
 let noteLeaf;
 const ensureFile=async(path,content)=>{
  const parts=path.split('/');
  for(let i=1;i<parts.length;i++){
   const folder=parts.slice(0,i).join('/');
   if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);
  }
  const existing=app.vault.getAbstractFileByPath(path);
  if(existing){if(!noteBackups.has(path))noteBackups.set(path,await read(path));await app.vault.modify(existing,content);}
  else{if(!noteBackups.has(path))noteBackups.set(path,null);await app.vault.create(path,content);}
 };
 const closeShare=async()=>{
  const modal=document.querySelector('.wb-share-modal');
  if(!modal)return;
  modal.querySelector('.modal-close-button, .modal-header-button')?.click();
  await wait(()=>!document.querySelector('.wb-share'),'关闭分享弹窗');
 };
 const closeModals=async()=>{
  for(const modal of Array.from(document.querySelectorAll('.modal-container'))){
   const btn=modal.querySelector('.modal-close-button, .modal-header-button');
   if(btn)btn.click();
  }
  await wait(()=>!document.querySelector('.modal-container'),'关闭全部弹窗');
 };
 const shareImg=()=>document.querySelector('.wb-share .wb-share-preview');
 const shareReady=prev=>wait(()=>shareImg()?.complete&&shareImg().naturalWidth===1600&&shareImg().src!==prev&&shareImg(),'分享图 1600px PNG 就绪');
 try{
  p.setRecordPrivacy(false);
  p.settings.onboardingDismissed=false;
  delete p.settings.onboardingSandbox;
  p.onboardingSharedPreviewed=false;
  if(!p.settings.linkedGoalPaths.includes(goalPath))p.settings.linkedGoalPaths.push(goalPath);
  await p.save();

  await ensureFile(articlePath,initialArticle);
  await ensureFile(goalPath,[
   '---',
   'type: long-term-goal',
   'status: active',
   'checkin: true',
   'metric: 时长',
   'unit: 分钟',
   '---',
   '## 打卡',
   '- '+today+' 09:00 [时长:: 25 分钟] 专注阅读',
   '## 任务',
   '- [x] QA 战报示例任务 ✅ '+today+' <!-- wb:id=qa-b7-1 -->',
   '',
  ].join('\n'));
  await write(dailyPath,[
   '## 记录',
   '### 08:30:00',
   '[[QA-批注分享测试#第一节]]',
   '> 这段文字将被批注并排成系列精读分享图。',
   '',
   '精读批注分享验证 #sharetest',
   '<!-- wb:quote kind="quote" -->',
   '',
   '### 09:15:00',
   '[[QA-批注分享测试]] 合集分享测试记录 #sharetest',
   '',
   '## 工作台',
   '### 工作',
   '- [x] QA 飞轮完成任务 ✅ '+today+' <!-- wb:id=qa-b7-2 -->',
   '',
  ].join('\n'));

  const view=await home();
  const {control}=definitions(view);

  await p.openDailyReview('weekly');
  const reviewModal=await wait(()=>document.querySelector('.wb-daily-review'),'打开复盘弹窗');
  await click(()=>reviewModal.querySelector('[data-wb-focus="period-share-card"]'),'打开周复盘战报图');
  const firstSrc=(await shareReady('')).src;
  assert(shareImg().naturalWidth===1600,'周复盘战报图导出 1600px PNG');
  const reflectionInput=document.querySelector('[data-wb-focus="share-reflection"]');
  assert(!!reflectionInput,'复盘战报卡提供可选一句感悟输入框');
  type(reflectionInput,'稳住节奏比赶进度更重要');
  await shareReady(firstSrc);
  assert(shareImg().src!==firstSrc,'填写一句感悟后战报图实时重绘');
  p.setRecordPrivacy(true);
  await wait(()=>!document.querySelector('.wb-share'),'隐私模式自动关闭复盘战报图');
  assert(!document.querySelector('.wb-share'),'隐私模式自动关闭复盘战报图');
  reviewModal.querySelector('[data-wb-focus="period-share-card"]').click();
  await new Promise(r=>setTimeout(r,200));
  assert(!document.querySelector('.wb-share'),'隐私模式下禁止重新打开复盘战报图');
  await closeModals();

  await p.openLongTermGoals();
  await wait(()=>document.querySelector('[data-wb-goal-path="'+goalPath+'"]')||document.querySelector('[data-wb-focus="goal-stats"]'),'目标页就绪');
  const goalCard=document.querySelector('[data-wb-goal-path="'+goalPath+'"]');
  if(goalCard){goalCard.click();await wait(()=>document.querySelector('[data-wb-focus="goal-stats"]'),'进入目标详情');}
  await click(()=>document.querySelector('[data-wb-focus="goal-stats"]'),'打开目标统计');
  await wait(()=>document.querySelector('[data-wb-focus="goal-share-card"]'),'目标统计展示分享战报图按钮');
  assert(p.recordPrivacy===true,'此时记录隐私模式仍开启');
  await click(()=>document.querySelector('[data-wb-focus="goal-share-card"]'),'隐私模式下打开目标战报图');
  await shareReady('');
  assert(shareImg().naturalWidth===1600,'目标战报图豁免记录隐私模式并正常出图');
  assert(!!document.querySelector('[data-wb-focus="share-reflection"]'),'目标战报图提供坚持感悟输入框');
  await closeShare();

  p.setRecordPrivacy(false);
  const noteFile=app.vault.getAbstractFileByPath(articlePath);
  noteLeaf=app.workspace.getLeaf('tab');
  await noteLeaf.openFile(noteFile,{active:true});
  await p.openRecordSidebar();
  const sideLeaf=app.workspace.getLeavesOfType('daily-workbench-record')[0];
  await sideLeaf.loadIfDeferred();
  app.workspace.setActiveLeaf(noteLeaf,{focus:true});
  const sideShareBtn=await wait(()=>sideLeaf.view.contentEl.querySelector('[data-wb-focus="sidebar-share-annotations"]'),'侧栏展示分享批注图按钮');
  p.setRecordPrivacy(true);
  sideShareBtn.click();
  await new Promise(r=>setTimeout(r,200));
  assert(!document.querySelector('.wb-share'),'隐私模式下拦截侧栏分享批注图');
  p.setRecordPrivacy(false);
  await click(()=>sideLeaf.view.contentEl.querySelector('[data-wb-focus="sidebar-share-annotations"]'),'点击侧栏分享批注图');
  await shareReady('');
  assert(shareImg().naturalWidth===1600,'文章批注集图集正常渲染 1600px PNG');
  assert(!document.querySelector('[data-wb-focus="share-reflection"]'),'文章批注集不展示感悟输入框');
  await closeShare();
  sideLeaf.detach();
  noteLeaf.detach();noteLeaf=undefined;

  await home();
  await click(()=>control('mode-dual'),'切换到双栏视图');
  view.records.recordNote=articlePath;
  await view.render();
  await wait(()=>view.contentEl.querySelector('[data-wb-focus="records-thread-share"]'),'专题线程条展示合集分享按钮');
  await click(()=>view.contentEl.querySelector('[data-wb-focus="records-thread-share"]'),'打开专题合集分享');
  await shareReady('');
  assert(shareImg().naturalWidth===1600,'专题线程合集分享正常渲染 1600px PNG');
  await closeShare();
  view.records.recordNote=undefined;
  await view.render();

  await click(()=>control('records-select')||view.contentEl.querySelector('.wb-record-select-toggle'),'开启记录多选');
  const firstCheck=await wait(()=>view.contentEl.querySelector('.wb-record-check'),'等待多选复选框');
  firstCheck.click();
  await wait(()=>view.contentEl.querySelector('[data-wb-focus="records-batch-share"]')&&!view.contentEl.querySelector('[data-wb-focus="records-batch-share"]').disabled,'多选工具栏合集分享按钮启用');
  await click(()=>view.contentEl.querySelector('[data-wb-focus="records-batch-share"]'),'点击多选合集分享');
  await shareReady('');
  assert(shareImg().naturalWidth===1600,'多选记录合集分享正常渲染 1600px PNG');
  await closeShare();
  const exitSelectBtn=Array.from(view.contentEl.querySelectorAll('.wb-record-batch-bar button')).find(b=>b.textContent?.trim()==='退出多选');
  if(exitSelectBtn)exitSelectBtn.click();
  await wait(()=>!view.contentEl.querySelector('.wb-record-batch-bar'),'退出多选模式');

  const dailyFolder=app.vault.getAbstractFileByPath('Daily/Workbench');
  for(const child of Array.from(dailyFolder?.children??[])){
   if(/^Daily\/Workbench\/\d{4}-\d{2}-\d{2}\.md$/.test(child.path))await write(child.path,'');
  }
  p.data.invalidate();
  p.records.resetIndex();
  p.workbench.resetIndex();
  p.settings.onboardingDismissed=false;
  p.onboardingSharedPreviewed=false;
  delete p.settings.onboardingSandbox;
  await view.render();
  const onboard=await wait(()=>view.contentEl.querySelector('.wb-onboarding'),'渲染首日 3 分钟轻引导卡');
  assert(onboard.querySelectorAll('.wb-onboarding-checklist .wb-onboarding-step').length===3,'引导卡展示 3 步轻清单');
  await click(()=>onboard.querySelector('[data-wb-focus="onboarding-go-share"]'),'点击引导卡示例分享');
  await shareReady('');
  assert(shareImg().naturalWidth===1600,'引导卡示例分享图正常出图');
  assert(p.onboardingSharedPreviewed===true,'预览示例分享图后标记步骤完成');
  await closeShare();
  await click(()=>view.contentEl.querySelector('[data-wb-focus="onboarding-sandbox-create"]'),'点击创建临时体验样例');
  const confirmBtn=await wait(()=>Array.from(document.querySelectorAll('.modal button')).find(b=>b.textContent?.trim()==='确认创建'),'等待创建确认弹窗');
  confirmBtn.click();
  await wait(async()=>!!(await read(sandboxArticle))&&!!(await read(sandboxGoal)),'独立沙盒示例文章与目标已创建');
  assert(!!(await read(sandboxArticle))&&!!(await read(sandboxGoal)),'独立沙盒示例文章与目标已创建');
  assert((await read(sandboxArticle)).includes(sampleProp+':'),'示范文章携带示例标识');
  assert(p.settings.linkedGoalPaths.includes(sandboxGoal),'示例目标自动关联至长期目标');
  assert((await read(dailyPath)).includes('首日体验示例批注'),'今日日记写入示范离岸批注');
  await wait(()=>!!view.contentEl.querySelector('[data-wb-focus="onboarding-sandbox-clean"]'),'等待沙盒操作条');
  assert(!!view.contentEl.querySelector('[data-wb-focus="onboarding-sandbox-article"]')&&!!view.contentEl.querySelector('[data-wb-focus="onboarding-sandbox-goal"]')&&!!view.contentEl.querySelector('[data-wb-focus="onboarding-sandbox-clean"]'),'引导卡切换为沙盒操作条');

  const artFile=app.vault.getAbstractFileByPath(sandboxArticle);
  await app.vault.modify(artFile,(await read(sandboxArticle))+'\n用户追加的笔记行\n');
  await click(()=>view.contentEl.querySelector('[data-wb-focus="onboarding-sandbox-clean"]'),'点击一键清理示例');
  await wait(()=>!p.settings.onboardingSandbox,'清理状态完成');
  assert(!(await read(sandboxGoal)),'未修改的示例目标被安全清理');
  assert(!p.settings.linkedGoalPaths.includes(sandboxGoal),'示例目标已自动解除关联');
  assert(!(await read(dailyPath))?.includes('首日体验示例批注'),'未修改的示范批注已安全清除');
  assert(!!(await read(sandboxArticle))&&(await read(sandboxArticle)).includes('用户追加的笔记行'),'已编辑的示例文章被安全保留');

  await view.render();
  await click(()=>view.contentEl.querySelector('[data-wb-focus="onboarding-dismiss"]'),'关闭引导卡');
  await wait(()=>p.settings.onboardingDismissed===true&&!view.contentEl.querySelector('.wb-onboarding'),'引导卡关闭并持久化');
  assert(p.settings.onboardingDismissed===true&&!view.contentEl.querySelector('.wb-onboarding'),'引导卡关闭并持久化');

  const access=window.qaHomeAccess?.summary();
  if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  return {passed:qa.results.length,results:qa.results,access};
 }finally{
  try{await closeModals();}catch{}
  try{for(const leaf of app.workspace.getLeavesOfType('daily-workbench-record'))leaf.detach();}catch{}
  try{if(noteLeaf)noteLeaf.detach();}catch{}
  p.setRecordPrivacy(baselinePrivacy);
  p.settings.onboardingDismissed=baselineDismissed;
  if(baselineSandbox)p.settings.onboardingSandbox=baselineSandbox;
  else delete p.settings.onboardingSandbox;
  p.settings.linkedGoalPaths=baselineLinked;
  p.onboardingSharedPreviewed=false;
  app.saveLocalStorage('daily-workbench:share-style',baselineStyle);
  await p.save();
  for(const path of [articlePath,goalPath,sandboxArticle,sandboxGoal]){
   const file=app.vault.getAbstractFileByPath(path);
   const backup=noteBackups.has(path)?noteBackups.get(path):null;
   if(backup!==null){if(file)await app.vault.modify(file,backup);else await app.vault.create(path,backup);}
   else if(file)await app.vault.delete(file);
  }
  await cleanup();
  p.data.invalidate();
  p.records.resetIndex();
  p.workbench.resetIndex();
  try{const dir=app.vault.getAbstractFileByPath(sandboxDir);if(dir&&dir.children&&dir.children.length===0)await app.vault.delete(dir);}catch{}
 }
})().catch(error=>({error:error.message,stack:error.stack}));

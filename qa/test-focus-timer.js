(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {assert,wait,read,write,cleanup,click,type,home}=qa;
 const pluginId='daily-workbench';
 const storageKey='daily-workbench:focus-session';
 const dataPath=app.vault.configDir+'/plugins/'+pluginId+'/data.json';
 const notePath='Notes/Workbench/示例笔记.md';
 const goalDir='Notes/长期目标';
 const goalTitle='专注打卡演练';
 const goalPath=goalDir+'/'+goalTitle+'.md';
 const hadGoalDir=!!app.vault.getAbstractFileByPath(goalDir);
 let p=app.plugins.plugins[pluginId];
 const target=await p.workbench.preview();
 const today=qa.dateFrom(target.path);
 const baseline={folder:p.settings.longTermGoalsFolder,lastGoalPath:p.settings.lastGoalPath,projectGoalTasks:p.settings.projectGoalTasks,focusChime:p.settings.focusChime,privacy:p.recordPrivacy,stored:app.loadLocalStorage(storageKey)};
 const statusBar=()=>document.querySelector('.status-bar-item.wb-status-focus');
 const isStatusVisible=()=>{const el=statusBar();return !!el&&!el.hidden&&el.getClientRects().length>0;};
 const openWorkbench=async()=>{
  await p.openHome();
  const leaf=app.workspace.getLeavesOfType(pluginId)[0];
  await leaf.loadIfDeferred();
  window.qaHomeAccess?.hookRenders();
  return leaf.view;
 };
 const restartPlugin=async()=>{
  for(const leaf of app.workspace.getLeavesOfType(pluginId))await leaf.setViewState({type:'empty'});
  await app.plugins.disablePlugin(pluginId);
  await wait(()=>!statusBar(),'卸载插件后状态栏专注胶囊彻底移除');
  await app.plugins.enablePlugin(pluginId);
  p=app.plugins.plugins[pluginId];
  await wait(()=>!!p?.focus&&!!p.workbench,'插件重载就绪');
  window.qaHomeAccess?.hookRenders();
 };
 const ctrl=(view,key)=>view.contentEl.querySelector('[data-wb-focus="'+key+'"]');
 try{
  if(app.vault.getAbstractFileByPath(goalPath))throw Error('专注测试目标已存在');
  p.focus.clear();
  app.saveLocalStorage(storageKey,null);
  p.settings.longTermGoalsFolder='';
  p.settings.lastGoalPath=undefined;
  p.settings.projectGoalTasks=true;
  p.settings.focusChime=false;
  p.setRecordPrivacy(false);
  await p.save();
  await p.savePrefs();

  await write(target.path,[
   '## 记录',
   '### 08:30:00',
   'QA 专注夹具记录',
   '',
   '## 工作台',
   '### 工作',
   '- [ ] QA 专注任务 📅 '+today+' <!-- wb:id=qa-focus-daily -->',
   '',
  ].join('\n'));

  let view=await home();
  view.mode='dual';
  view.taskScope={scope:'smart',smart:'focus'};
  await view.render();
  await wait(()=>ctrl(view,'title-qa-focus-daily'),'日常专注任务就绪');
  assert(!isStatusVisible(),'空闲状态下底部状态栏专注胶囊隐藏');

  await click(()=>view.contentEl.querySelector('.wb-item[data-wb-id="qa-focus-daily"] [aria-label="标记为进行中"]'),'启动日常任务专注');
  await wait(()=>view.contentEl.querySelector('.wb-now-bar')&&isStatusVisible(),'顶部专注条与底部状态栏同步显现');
  assert(statusBar().textContent.includes('QA 专注任务'),'状态栏显示当前专注任务名');

  await click(()=>ctrl(view,'now-timer-mode'),'打开计时模式浮层');
  await wait(()=>document.querySelector('.wb-now-timer-popup'),'计时模式浮层展开');
  await click(()=>document.querySelector('.wb-now-timer-popup [data-wb-focus="now-preset-25"]'),'切换为 25 分钟倒计时');
  await wait(()=>view.contentEl.querySelector('.wb-now-elapsed')?.textContent?.includes('25:00')||view.contentEl.querySelector('.wb-now-elapsed')?.textContent?.includes('24:5'),'切换 25 分钟倒计时生效');
  assert(/^(25:00|24:5\d)$/.test(view.contentEl.querySelector('.wb-now-elapsed')?.textContent?.trim()||''),'25 分钟倒计时显示准确');

  await click(()=>ctrl(view,'now-timer-mode'),'再次打开计时模式浮层');
  const customInput=await wait(()=>document.querySelector('.wb-now-timer-popup [data-wb-focus="now-custom-min"]'),'自定义分钟输入框可见');
  type(customInput,'18');
  await click(()=>document.querySelector('.wb-now-timer-popup [data-wb-focus="now-custom-start"]'),'应用自定义 18 分钟倒计时');
  await wait(()=>/^1[78]:/.test(view.contentEl.querySelector('.wb-now-elapsed')?.textContent?.trim()||''),'自定义 18 分钟倒计时生效');
  assert(/^1[78]:/.test(view.contentEl.querySelector('.wb-now-elapsed')?.textContent?.trim()||''),'自定义 18 分钟倒计时显示准确');

  await click(()=>ctrl(view,'now-pause'),'暂停专注计时');
  await wait(()=>view.contentEl.querySelector('.wb-now-bar.is-paused')&&statusBar()?.classList.contains('is-paused'),'专注条与状态栏同步进入暂停态');
  assert(statusBar().classList.contains('is-paused'),'状态栏反映暂停状态');
  await click(()=>ctrl(view,'now-pause'),'继续专注计时');
  await wait(()=>!view.contentEl.querySelector('.wb-now-bar.is-paused')&&!statusBar()?.classList.contains('is-paused'),'继续专注后恢复运行态');

  const noteFile=app.vault.getAbstractFileByPath(notePath);
  const noteLeaf=app.workspace.getLeaf('tab');
  await noteLeaf.openFile(noteFile,{active:true});
  await wait(()=>app.workspace.getActiveFile()?.path===notePath,'切到普通笔记标签页');
  assert(isStatusVisible(),'切到其他笔记时状态栏专注胶囊保持可见');
  p.setRecordPrivacy(true);
  assert(isStatusVisible()&&getComputedStyle(statusBar()).filter==='none','隐私模式下任务专注胶囊保持可见且不模糊');
  p.setRecordPrivacy(false);
  statusBar().click();
  await wait(()=>app.workspace.getMostRecentLeaf()?.view===view&&view.contentEl.getClientRects().length>0&&!!ctrl(view,'title-qa-focus-daily'),'点击状态栏胶囊回到工作台并定位任务');
  await noteLeaf.detach();

  const persisted=app.loadLocalStorage(storageKey);
  assert(typeof persisted==='string'&&persisted.includes('qa-focus-daily'),'专注会话写入本机 localStorage');
  const diskData=await app.vault.adapter.read(dataPath);
  assert(!diskData.includes('qa-focus-daily')&&!diskData.includes('focus-session'),'data.json 不包含本机专注会话状态');

  await restartPlugin();
  view=await openWorkbench();
  await wait(()=>view.contentEl.querySelector('.wb-now-bar')&&isStatusVisible(),'插件重载后自动恢复活跃专注倒计时');
  assert(p.focus.state?.phase==='running'&&p.focus.state?.mode==='countdown','重载后保持倒计时运行态');

  const overdue=JSON.stringify({
   taskId:'qa-focus-daily',
   taskPath:target.path,
   title:'QA 专注任务',
   mode:'countdown',
   phase:'running',
   durationMs:25*60000,
   startedAt:Date.now()-26*60000,
   elapsedMs:0,
   resumedAt:Date.now()-26*60000,
  });
  app.saveLocalStorage(storageKey,overdue);
  await restartPlugin();
  view=await openWorkbench();
  const settleBar=await wait(()=>view.contentEl.querySelector('.wb-now-bar.is-settling'),'关闭期间超时的倒计时自动进入待结算态');
  assert(settleBar.textContent.includes('25 分钟')&&!document.querySelector('.modal-container .modal'),'超时恢复为无弹窗轻结算条并显示 25 分钟');

  const captureInput=await wait(()=>ctrl(view,'capture-input'),'记录输入框就绪');
  type(captureInput,'保留草稿内容');
  await click(()=>ctrl(view,'now-settle-progress'),'点击记为进展');
  await wait(()=>ctrl(view,'capture-input')?.textContent?.includes('专注 25 分钟'),'记录框预填任务双链与专注时长');
  const staged=ctrl(view,'capture-input').textContent;
  assert(staged.includes('保留草稿内容')&&staged.includes('进展：[[')&&staged.includes('专注 25 分钟'),'记为进展不覆盖已有草稿并带出双链与时长');
  type(ctrl(view,'capture-input'),'');

  await click(()=>ctrl(view,'now-settle-done'),'结算条直接完成任务');
  await wait(async()=>(await read(target.path)).includes('- [x] QA 专注任务'),'完成任务写回原日记');
  await wait(()=>!view.contentEl.querySelector('.wb-now-bar')&&!isStatusVisible(),'完成后专注条与状态栏同步收起');
  assert(!isStatusVisible()&&(await read(target.path)).includes('- [x] QA 专注任务'),'完成后日记落盘且状态栏收起');

  if(!app.vault.getAbstractFileByPath(goalDir))await app.vault.createFolder(goalDir);
  await app.vault.create(goalPath,[
   '---',
   'type: long-term-goal',
   'status: active',
   'checkin: true',
   'metric: 时长',
   'unit: 分钟',
   'created: '+today,
   '---',
   '## 任务',
   '- [ ] QA 目标专注任务 📅 '+today+' <!-- wb:id=qa-focus-goal -->',
   '',
  ].join('\n'));
  await view.render();
  await wait(()=>ctrl(view,'title-qa-focus-goal'),'目标投影任务就绪');
  await click(()=>view.contentEl.querySelector('.wb-item[data-wb-id="qa-focus-goal"] [aria-label="标记为进行中"]'),'启动目标任务专注');
  await wait(()=>view.contentEl.querySelector('.wb-now-bar'),'目标任务专注条出现');
  p.focus.restoreState({...p.focus.state,elapsedMs:30*60000,resumedAt:Date.now()});
  await click(()=>ctrl(view,'now-stop'),'结束 30 分钟目标专注进入结算态');
  const checkinBtn=await wait(()=>ctrl(view,'now-settle-checkin'),'时长指标目标出现计入目标打卡入口');
  assert(checkinBtn.textContent.includes('30 分钟'),'计入打卡按钮显示换算后的 30 分钟');
  await click(()=>ctrl(view,'now-settle-checkin'),'点击计入目标打卡');
  await wait(async()=>(await read(goalPath)).includes('[时长:: 30 分钟]'),'目标笔记写入时长打卡记录');
  assert((await read(goalPath)).includes('## 打卡')&&(await read(goalPath)).includes('[时长:: 30 分钟]'),'打卡仅写入目标笔记正本');
  await click(()=>view.containerEl.querySelector('.wb-toast-undo'),'撤销目标专注打卡');
  await wait(async()=>!(await read(goalPath)).includes('[时长:: 30 分钟]'),'撤销移除目标时长打卡');
  assert(!(await read(goalPath)).includes('[时长:: 30 分钟]'),'撤销后目标笔记无残留打卡');
  await click(()=>ctrl(view,'now-settle-clear'),'清除结算条');
  await wait(()=>!view.contentEl.querySelector('.wb-now-bar')&&!isStatusVisible(),'清除结算条后完全收起');
  assert(!isStatusVisible()&&!p.focus.state,'清除后状态栏与会话均归零');

  p.openSettings();
  const settingRoot=await wait(()=>app.setting.activeTab?.containerEl?.querySelector('.wb-settings-tabs')&&app.setting.activeTab.containerEl,'打开工作台设置');
  await click(()=>settingRoot.querySelector('[data-wb-setting="tab-general"]'),'切到常规页签');
  const chimeToggle=await wait(()=>settingRoot.querySelector('[data-wb-setting="focus-chime"]'),'专注提示音开关可见');
  assert(p.settings.focusChime===false&&!!chimeToggle,'专注倒计时提示音默认关闭且在常规设置提供开关');
  app.setting.close();

  const access=window.qaHomeAccess?.summary();
  if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  return {passed:qa.results.length,results:qa.results,access};
 }finally{
  try{app.setting.close();}catch{}
  const cur=app.plugins.plugins[pluginId];
  if(cur){
   cur.focus?.clear();
   cur.settings.longTermGoalsFolder=baseline.folder;
   cur.settings.lastGoalPath=baseline.lastGoalPath;
   cur.settings.projectGoalTasks=baseline.projectGoalTasks;
   cur.settings.focusChime=baseline.focusChime;
   cur.setRecordPrivacy(baseline.privacy);
   await cur.save();
   await cur.savePrefs();
  }
  app.saveLocalStorage(storageKey,baseline.stored??null);
  const goalFile=app.vault.getAbstractFileByPath(goalPath);
  if(goalFile)await app.vault.delete(goalFile);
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

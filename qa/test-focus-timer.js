(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {assert,wait,read,write,cleanup,click,type,key,home,closeModal}=qa;
 const pluginId='daily-workbench';
 const storageKey='daily-workbench:focus-session';
 const prefKey='daily-workbench:focus-pref';
 const dataPath=app.vault.configDir+'/plugins/'+pluginId+'/data.json';
 const notePath='Notes/Workbench/示例笔记.md';
 const goalDir='Notes/长期目标';
 const goalTitle='专注打卡演练';
 const goalPath=goalDir+'/'+goalTitle+'.md';
 const hadGoalDir=!!app.vault.getAbstractFileByPath(goalDir);
 let p=app.plugins.plugins[pluginId];
 const target=await p.workbench.preview();
 const today=qa.dateFrom(target.path);
 const baseline={folder:p.settings.longTermGoalsFolder,lastGoalPath:p.settings.lastGoalPath,projectGoalTasks:p.settings.projectGoalTasks,focusChime:p.settings.focusChime,privacy:p.recordPrivacy,stored:app.loadLocalStorage(storageKey),pref:app.loadLocalStorage(prefKey)};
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
 const ctrl=(view,keyName)=>view.contentEl.querySelector('[data-wb-focus="'+keyName+'"]');
 const rowEl=(view,id)=>view.contentEl.querySelector('.wb-item[data-wb-id="'+id+'"]');
 try{
  if(app.vault.getAbstractFileByPath(goalPath))throw Error('专注测试目标已存在');
  p.focus.clear();
  p.focus.resetPreference();
  app.saveLocalStorage(storageKey,null);
  app.saveLocalStorage(prefKey,null);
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
   '  - [ ] QA 专注子任务 <!-- wb:id=qa-focus-sub -->',
   '- [/] QA 并行进行中任务 📅 '+today+' <!-- wb:id=qa-focus-doing -->',
   '- [ ] QA 待完成专注任务 📅 '+today+' <!-- wb:id=qa-focus-complete -->',
   '',
  ].join('\n'));

  let view=await home();
  view.mode='dual';
  view.taskScope={scope:'smart',smart:'focus'};
  await view.render();
  await wait(()=>ctrl(view,'title-qa-focus-daily'),'日常专注任务就绪');
  assert(!isStatusVisible(),'空闲状态下底部状态栏专注胶囊隐藏');

  await click(()=>rowEl(view,'qa-focus-daily')?.querySelector('[aria-label="专注此任务"]'),'对未开始任务启动专注');
  await wait(()=>view.contentEl.querySelector('.wb-now-bar')&&isStatusVisible(),'顶部专注条与底部状态栏同步显现');
  assert(statusBar().textContent.includes('QA 专注任务'),'状态栏显示当前专注任务名');
  assert((await read(target.path)).includes('- [ ] QA 专注任务'),'开始专注不改写待开始任务 Markdown 状态');
  assert(rowEl(view,'qa-focus-daily')?.classList.contains('is-focusing')&&!!rowEl(view,'qa-focus-daily')?.querySelector('.wb-badge-focusing'),'任务行显示唯一专注高亮与计时胶囊');

  await click(()=>ctrl(view,'now-timer-mode'),'打开计时模式浮层');
  await wait(()=>document.querySelector('.wb-now-timer-popup'),'计时模式浮层展开');
  await click(()=>document.querySelector('.wb-now-timer-popup [data-wb-focus="now-preset-25"]'),'切换为 25 分钟倒计时');
  await wait(()=>/^(25:00|24:5\d)$/.test(view.contentEl.querySelector('.wb-now-elapsed')?.textContent?.trim()||''),'切换 25 分钟倒计时生效');
  assert(/^(25:00|24:5\d)$/.test(view.contentEl.querySelector('.wb-now-elapsed')?.textContent?.trim()||''),'25 分钟倒计时显示准确');
  assert(!!view.contentEl.querySelector('.wb-now-bar .wb-now-progress'),'倒计时专注条展示底部进度细线');

  await click(()=>ctrl(view,'now-timer-mode'),'打开计时浮层准备续时');
  await click(()=>document.querySelector('.wb-now-timer-popup [data-wb-focus="now-extend-5"]'),'倒计时续时 +5 分钟');
  await wait(()=>/^(30:00|29:5\d)$/.test(view.contentEl.querySelector('.wb-now-elapsed')?.textContent?.trim()||''),'续时 5 分钟生效');
  assert(/^(30:00|29:5\d)$/.test(view.contentEl.querySelector('.wb-now-elapsed')?.textContent?.trim()||''),'+5 分钟续时更新剩余时长');

  await click(()=>ctrl(view,'now-timer-mode'),'再次打开计时模式浮层');
  const customInput=await wait(()=>document.querySelector('.wb-now-timer-popup [data-wb-focus="now-custom-min"]'),'自定义分钟输入框可见');
  type(customInput,'18');
  await click(()=>document.querySelector('.wb-now-timer-popup [data-wb-focus="now-custom-start"]'),'应用自定义 18 分钟倒计时');
  await wait(()=>/^1[78]:/.test(view.contentEl.querySelector('.wb-now-elapsed')?.textContent?.trim()||''),'自定义 18 分钟倒计时生效');
  assert(/^1[78]:/.test(view.contentEl.querySelector('.wb-now-elapsed')?.textContent?.trim()||''),'自定义 18 分钟倒计时显示准确');
  assert(typeof app.loadLocalStorage(prefKey)==='string'&&app.loadLocalStorage(prefKey).includes('"minutes":18'),'计时习惯持久化至 localStorage');

  await click(()=>ctrl(view,'now-pause'),'暂停专注计时');
  await wait(()=>view.contentEl.querySelector('.wb-now-bar.is-paused')&&statusBar()?.classList.contains('is-paused'),'专注条与状态栏同步进入暂停态');
  assert(statusBar().classList.contains('is-paused'),'状态栏反映暂停状态');
  app.commands.executeCommandById('daily-workbench:focus-toggle-pause');
  await wait(()=>!view.contentEl.querySelector('.wb-now-bar.is-paused')&&!statusBar()?.classList.contains('is-paused'),'全局命令恢复专注计时');
  assert(p.focus.state?.phase==='running','全局命令 focus-toggle-pause 切换运行态');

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

  key(ctrl(view,'title-qa-focus-daily'),'s');
  await wait(async()=>(await read(target.path)).includes('- [/] QA 专注任务'),'快捷键 S 独立切换为进行中');
  assert(p.focus.state?.taskId==='qa-focus-daily'&&p.focus.state?.phase==='running','切换进行中状态不中断专注计时');
  key(ctrl(view,'title-qa-focus-daily'),'s');
  await wait(async()=>(await read(target.path)).includes('- [ ] QA 专注任务'),'快捷键 S 独立切回待开始');

  await click(()=>ctrl(view,'title-qa-focus-daily'),'打开专注任务详情');
  const detailFocusBtn=await wait(()=>ctrl(view,'detail-focus-timer'),'详情侧栏展示独立专注按钮');
  assert(detailFocusBtn.textContent.includes('正在专注'),'详情按钮反映当前专注状态');
  await click(()=>ctrl(view,'detail-close'),'关闭任务详情');

  await click(()=>ctrl(view,'now-immersive'),'进入沉浸专注画布');
  const canvas=await wait(()=>view.contentEl.querySelector('.wb-focus-canvas'),'沉浸专注画布渲染');
  assert(!!canvas.querySelector('.wb-focus-canvas-clock'),'沉浸画布展示大号计时器');
  await click(()=>ctrl(view,'focus-canvas-stage'),'沉浸画布独立切换为进行中');
  await wait(async()=>(await read(target.path)).includes('- [/] QA 专注任务'),'画布状态切换写回日记');
  assert(p.focus.state?.phase==='running','画布切换状态不影响计时运行');
  await click(()=>view.contentEl.querySelector('.wb-focus-canvas [data-wb-focus="check-qa-focus-sub"]'),'沉浸画布原位勾选子任务');
  await wait(async()=>(await read(target.path)).includes('- [x] QA 专注子任务'),'沉浸画布子任务勾选落盘');
  type(await wait(()=>ctrl(view,'focus-canvas-note'),'沉浸画布进展输入框就绪'),'画布推进纪要');
  await click(()=>ctrl(view,'focus-canvas-log'),'沉浸画布记一条进展');
  await wait(()=>ctrl(view,'capture-input')?.textContent?.includes('画布推进纪要'),'沉浸画布进展写入左侧草稿');
  assert(ctrl(view,'capture-input').textContent.includes('画布推进纪要'),'画布进展保留补充正文与双链');
  type(ctrl(view,'capture-input'),'');
  await click(()=>ctrl(view,'focus-exit-immersive'),'返回任务列表');
  await wait(()=>!view.contentEl.querySelector('.wb-focus-canvas')&&!!ctrl(view,'title-qa-focus-doing'),'成功退出沉浸画布回到任务列表');

  const persisted=app.loadLocalStorage(storageKey);
  assert(typeof persisted==='string'&&persisted.includes('qa-focus-daily'),'专注会话写入本机 localStorage');
  const diskData=await app.vault.adapter.read(dataPath);
  assert(!diskData.includes('qa-focus-daily')&&!diskData.includes('focus-session')&&!diskData.includes('focus-pref'),'data.json 不包含本机专注会话或偏好');

  p.focus.restoreState({...p.focus.state,elapsedMs:5*60000,resumedAt:Date.now()});
  await click(()=>rowEl(view,'qa-focus-doing')?.querySelector('[aria-label="专注此任务"]'),'对另一任务发起专注触发防丢保护');
  const guardBar=await wait(()=>view.contentEl.querySelector('.wb-now-bar.is-guard'),'显示切换专注防丢确认条');
  assert(!!guardBar.querySelector('.wb-now-guard-text'),'确认条提示当前已专注时长');
  await click(()=>ctrl(view,'now-guard-cancel'),'取消切换专注');
  await wait(()=>!view.contentEl.querySelector('.wb-now-bar.is-guard')&&p.focus.state?.taskId==='qa-focus-daily','取消切换保留原专注任务');
  await click(()=>rowEl(view,'qa-focus-doing')?.querySelector('[aria-label="专注此任务"]'),'再次点击进行中任务专注');
  await click(()=>ctrl(view,'now-guard-switch'),'确认直接切换到进行中任务');
  await wait(()=>p.focus.state?.taskId==='qa-focus-doing'&&!view.contentEl.querySelector('.wb-now-bar.is-guard'),'成功切换到已在进行的任务专注');
  await wait(async()=>(await read(target.path)).includes('wb:spent='+today+':5')&&!!rowEl(view,'qa-focus-daily')?.querySelector('.wb-meta-spent'),'直接切换自动将上一段 5 分钟写入原任务行并显示胶囊');
  assert((await read(target.path)).includes('wb:spent='+today+':5')&&!!rowEl(view,'qa-focus-daily')?.querySelector('.wb-meta-spent'),'原任务行写入 wb:spent 且列表显示累计时长胶囊');
  assert(p.focus.state?.mode==='countdown'&&p.focus.state?.durationMs===18*60000,'新任务自动沿用记住的 18 分钟倒计时习惯');
  await click(()=>ctrl(view,'now-stop'),'结束进行中任务的短时专注');
  await wait(()=>!p.focus.state&&!view.contentEl.querySelector('.wb-now-bar'),'短时专注直接收起');
  assert((await read(target.path)).includes('- [/] QA 并行进行中任务'),'结束专注绝不把进行中任务退回待开始');

  await click(()=>rowEl(view,'qa-focus-daily')?.querySelector('[aria-label="专注此任务"]'),'重新启动专注测试重载');
  await wait(()=>view.contentEl.querySelector('.wb-now-bar'),'专注条出现');
  await restartPlugin();
  view=await openWorkbench();
  await wait(()=>view.contentEl.querySelector('.wb-now-bar')&&isStatusVisible(),'插件重载后自动恢复活跃专注倒计时');
  assert(p.focus.state?.phase==='running'&&p.focus.state?.mode==='countdown'&&p.focus.preference.minutes===18,'重载后保持倒计时运行态与习惯记忆');

  key(ctrl(view,'title-qa-focus-daily'),'s');
  await wait(async()=>(await read(target.path)).includes('- [ ] QA 专注任务'),'将测试任务恢复待开始以测结算标为进行中');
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
  await wait(()=>view.contentEl.querySelector('.wb-now-bar.is-settling'),'关闭期间超时的倒计时自动进入待结算态');
  await wait(()=>p.focus.state?.spentLogged===25&&!!ctrl(view,'now-settle-undo-spent'),'超时到期重载后自动补记 25 分钟并展示撤销按钮');
  const freshSettle=view.contentEl.querySelector('.wb-now-bar.is-settling');
  assert(!!freshSettle&&freshSettle.textContent.includes('25 分钟')&&!document.querySelector('.modal-container .modal'),'超时恢复为无弹窗轻结算条并显示 25 分钟');
  assert((await read(target.path)).includes(today+':30'),'超时 25 分钟与此前 5 分钟累计为 30 分钟');
  assert(!!ctrl(view,'now-settle-doing')&&!!ctrl(view,'now-settle-again'),'待开始任务结算条提供标为进行中与再来一轮');

  await click(()=>ctrl(view,'now-settle-undo-spent'),'点击不计入此次精确撤回 25 分钟');
  await wait(async()=>p.focus.state?.spentDismissed===true&&(await read(target.path)).includes(today+':5')&&!(await read(target.path)).includes(today+':30'),'撤回此次专注时长后精确回退至 5 分钟');
  assert((await read(target.path)).includes(today+':5'),'撤销仅撤回本次 25 分钟，不影响之前 5 分钟');

  const captureInput=await wait(()=>ctrl(view,'capture-input'),'记录输入框就绪');
  type(captureInput,'保留草稿内容');
  await click(()=>ctrl(view,'now-settle-progress'),'点击记为进展');
  await wait(()=>ctrl(view,'capture-input')?.textContent?.includes('专注 25 分钟'),'记录框预填任务双链与专注时长');
  const staged=ctrl(view,'capture-input').textContent;
  assert(staged.includes('保留草稿内容')&&staged.includes('进展：[[')&&staged.includes('专注 25 分钟'),'记为进展不覆盖已有草稿并带出双链与时长');
  type(ctrl(view,'capture-input'),'');

  await click(()=>ctrl(view,'now-settle-doing'),'结算条一键标为进行中');
  await wait(async()=>(await read(target.path)).includes('- [/] QA 专注任务'),'结算条显式标为进行中写回日记');
  await click(()=>ctrl(view,'now-settle-again'),'点击再来一轮');
  await wait(()=>p.focus.state?.phase==='running'&&!view.contentEl.querySelector('.wb-now-bar.is-settling'),'再来一轮按偏好重新开始计时');
  await click(()=>ctrl(view,'now-stop'),'结束当前短时专注');
  await wait(()=>!p.focus.state&&!view.contentEl.querySelector('.wb-now-bar'),'收起当前专注');

  await click(()=>rowEl(view,'qa-focus-complete')?.querySelector('[aria-label="专注此任务"]'),'启动待完成任务专注');
  await wait(()=>p.focus.state?.taskId==='qa-focus-complete'&&ctrl(view,'now-title')?.textContent?.includes('QA 待完成专注任务'),'待完成任务专注就绪');
  p.focus.restoreState({...p.focus.state,elapsedMs:12*60000,resumedAt:Date.now()});
  await click(()=>ctrl(view,'now-done'),'直接完成专注中的任务');
  await wait(()=>view.contentEl.querySelector('.wb-now-bar.is-settling'),'完成后转入保留时长结算条');
  await wait(async()=>(await read(target.path)).includes('wb:spent='+today+':12'),'完成任务原子写入 12 分钟专注时长');
  const freshDone=view.contentEl.querySelector('.wb-now-bar.is-settling');
  assert(!!freshDone&&freshDone.textContent.includes('已完成')&&freshDone.textContent.includes('12 分钟')&&!ctrl(view,'now-settle-done'),'完成结算条保留时长且隐藏完成任务按钮');
  await restartPlugin();
  view=await openWorkbench();
  await wait(()=>view.contentEl.querySelector('.wb-now-bar.is-settling'),'重载后仍保留已完成任务的待结算条');
  assert(p.focus.state?.completedDuringFocus===true&&!!view.contentEl.querySelector('.wb-now-bar.is-settling'),'重载未误清除已完成任务结算态');
  await click(()=>ctrl(view,'now-settle-clear'),'关闭完成结算条');
  await wait(()=>!view.contentEl.querySelector('.wb-now-bar')&&!isStatusVisible(),'完成后结算条与状态栏同步收起');

  await click(()=>rowEl(view,'qa-focus-doing')?.querySelector('[aria-label="专注此任务"]'),'测试 3 小时忘关正计时保护');
  await wait(()=>p.focus.state?.taskId==='qa-focus-doing'&&ctrl(view,'now-title')?.textContent?.includes('QA 并行进行中任务'),'进行中任务专注条就绪');
  p.focus.restoreState({...p.focus.state,mode:'stopwatch',durationMs:0,elapsedMs:195*60000,resumedAt:Date.now()});
  await click(()=>ctrl(view,'now-stop'),'结束超过 3 小时的正计时');
  const confirmInput=await wait(()=>ctrl(view,'now-settle-spent-input'),'超 3 小时正计时进入确认态并显示分钟输入框');
  const doingLineBefore=(await read(target.path)).split('\n').find(line=>line.includes('qa-focus-doing'))||'';
  assert(!doingLineBefore.includes('wb:spent='),'超过 3 小时正计时未自动盲写文件');
  type(confirmInput,'40');
  await click(()=>ctrl(view,'now-settle-spent-confirm'),'修改为 40 分钟并确认计入');
  await wait(async()=>(await read(target.path)).includes('qa-focus-doing')&&(await read(target.path)).split('\n').some(line=>line.includes('qa-focus-doing')&&line.includes(today+':40')),'确认后写入修改的 40 分钟');
  await click(()=>ctrl(view,'now-settle-clear'),'清除确认后结算条');
  await wait(()=>!view.contentEl.querySelector('.wb-now-bar'),'结算条已清除');

  await click(()=>ctrl(view,'title-qa-focus-doing'),'打开详情验证手动校准专注时长');
  const spentChip=await wait(()=>ctrl(view,'detail-spent'),'详情面板显示专注时长属性');
  assert(spentChip.textContent.includes('40 分钟'),'详情显示当前累计 40 分钟');
  await click(()=>ctrl(view,'detail-spent'),'打开专注时长菜单');
  await click(()=>Array.from(document.querySelectorAll('.menu .menu-item')).find(item=>item.textContent?.includes('补记 +15 分钟')),'选择补记 +15 分钟');
  await wait(async()=>(await read(target.path)).split('\n').some(line=>line.includes('qa-focus-doing')&&line.includes(today+':55')),'补记 +15 分钟落盘为 55 分钟');
  await click(()=>ctrl(view,'detail-spent'),'再次打开专注时长菜单修改总时长');
  await click(()=>Array.from(document.querySelectorAll('.menu .menu-item')).find(item=>item.textContent?.includes('修改总时长')),'进入内联编辑总时长');
  const detailInput=await wait(()=>ctrl(view,'detail-spent-input'),'总时长输入框可见');
  type(detailInput,'70');
  await click(()=>ctrl(view,'detail-spent-save'),'保存总时长 70 分钟');
  await wait(async()=>(await read(target.path)).split('\n').some(line=>line.includes('qa-focus-doing')&&line.includes(today+':70')),'自定义总时长写回为 70 分钟');
  await click(()=>ctrl(view,'detail-spent'),'打开专注时长菜单清零');
  await click(()=>Array.from(document.querySelectorAll('.menu .menu-item')).find(item=>item.textContent?.includes('清零专注时长')),'点击清零专注时长');
  await wait(async()=>(await read(target.path)).split('\n').some(line=>line.includes('qa-focus-doing')&&!line.includes('wb:spent=')),'清零后任务行移除 wb:spent');
  await click(()=>ctrl(view,'detail-close'),'关闭任务详情');

  await p.openDailyReview('daily');
  const dailyModal=await wait(()=>document.querySelector('.wb-daily-review'),'打开今日收口核验今日专注统计');
  await wait(()=>dailyModal.querySelector('[data-wb-focus="review-today-spent"]'),'今日收口显示今日专注总计');
  assert(dailyModal.querySelector('[data-wb-focus="review-today-spent"]').textContent.includes('17 分钟')&&!!dailyModal.querySelector('[data-wb-focus="review-today-spent-list"]'),'今日收口准确汇总今日专注 17 分钟并列出任务');
  await closeModal(dailyModal,'点击关闭今日收口弹窗');
  await wait(()=>!document.querySelector('.wb-daily-review'),'关闭今日收口弹窗');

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
   '- [/] QA 目标专注任务 📅 '+today+' <!-- wb:id=qa-focus-goal -->',
   '',
  ].join('\n'));
  await view.render();
  await wait(()=>ctrl(view,'title-qa-focus-goal'),'进行中的目标投影任务就绪');
  await click(()=>rowEl(view,'qa-focus-goal')?.querySelector('[aria-label="专注此任务"]'),'直接专注已进行中的目标任务');
  await wait(()=>ctrl(view,'now-title')?.textContent?.includes('QA 目标专注任务'),'目标任务专注条出现');
  p.focus.restoreState({...p.focus.state,mode:'stopwatch',durationMs:0,elapsedMs:30*60000,resumedAt:Date.now()});
  await click(()=>ctrl(view,'now-stop'),'结束 30 分钟目标专注进入结算态');
  const checkinBtn=await wait(()=>ctrl(view,'now-settle-checkin'),'时长指标目标出现计入目标打卡入口');
  await wait(async()=>p.focus.state?.spentLogged===30&&(await read(goalPath)).includes('wb:spent='+today+':30'),'目标任务专注 30 分钟自动沉淀至目标笔记');
  assert(checkinBtn.textContent.includes('30 分钟'),'计入打卡按钮显示换算后的 30 分钟');
  await click(()=>ctrl(view,'now-settle-checkin'),'点击计入目标打卡');
  await wait(async()=>(await read(goalPath)).includes('[时长:: 30 分钟]'),'目标笔记写入时长打卡记录');
  assert((await read(goalPath)).includes('## 打卡')&&(await read(goalPath)).includes('[时长:: 30 分钟]'),'打卡仅写入目标笔记正本');
  await click(()=>view.containerEl.querySelector('.wb-toast-undo'),'撤销目标专注打卡');
  await wait(async()=>!(await read(goalPath)).includes('[时长:: 30 分钟]'),'撤销移除目标时长打卡');
  assert(!(await read(goalPath)).includes('[时长:: 30 分钟]'),'撤销后目标笔记无残留打卡');
  await click(()=>ctrl(view,'now-settle-clear'),'清除结算条');
  await wait(()=>!view.contentEl.querySelector('.wb-now-bar')&&!isStatusVisible(),'清除结算条后完全收起');
  assert(!isStatusVisible()&&!p.focus.state&&(await read(goalPath)).includes('- [/] QA 目标专注任务'),'清除后状态栏归零且目标任务保持进行中');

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
  for(const m of Array.from(document.querySelectorAll('.modal-container .modal')))m.querySelector('.modal-close-button,.modal-header-button')?.click();
  try{app.setting.close();}catch{}
  const cur=app.plugins.plugins[pluginId];
  if(cur){
   cur.focus?.clear();
   cur.focus?.resetPreference?.();
   cur.settings.longTermGoalsFolder=baseline.folder;
   cur.settings.lastGoalPath=baseline.lastGoalPath;
   cur.settings.projectGoalTasks=baseline.projectGoalTasks;
   cur.settings.focusChime=baseline.focusChime;
   cur.setRecordPrivacy(baseline.privacy);
   await cur.save();
   await cur.savePrefs();
  }
  app.saveLocalStorage(storageKey,baseline.stored??null);
  app.saveLocalStorage(prefKey,baseline.pref??null);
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

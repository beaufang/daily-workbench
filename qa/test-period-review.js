(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {assert,wait,read,write,cleanup,click,type,home,definitions}=qa;
 const p=app.plugins.plugins['daily-workbench'];
 const now=p.capture.environment.now();
 const today=moment(now).format('YYYY-MM-DD');
 const year=today.slice(0,4);
 const thisMonday=moment(today,'YYYY-MM-DD',true).isoWeekday(1).format('YYYY-MM-DD');
 const lastWeekDay=moment(thisMonday,'YYYY-MM-DD',true).subtract(4,'days').format('YYYY-MM-DD');
 const prevMonthDay=moment(today,'YYYY-MM-DD',true).startOf('month').subtract(15,'days').format('YYYY-MM-DD');
 const earlyYearDay=year+'-01-12';
 const dailyPath=d=>'Daily/Workbench/'+d+'.md';
 const goalActivePath='Notes/QA-周期活跃目标.md';
 const goalDonePath='Notes/QA-周期完成里程碑.md';
 const periodicNotePath='Notes/QA-周期手写月记.md';
 const initialPeriodic='# 手写月记标题\n\n这段手写正文绝不能被覆盖。\n';
 const baselinePrivacy=p.recordPrivacy;
 const baselinePeriod=structuredClone(p.settings.periodNotes);
 const baselineLinked=[...p.settings.linkedGoalPaths];
 const noteFiles=[goalActivePath,goalDonePath,periodicNotePath];
 const backups=new Map();
 const createdDirs=[];
 const ensureFile=async(path,content)=>{
  const parts=path.split('/');
  for(let i=1;i<parts.length;i++){
   const folder=parts.slice(0,i).join('/');
   if(!app.vault.getAbstractFileByPath(folder)){await app.vault.createFolder(folder);createdDirs.push(folder);}
  }
  const existing=app.vault.getAbstractFileByPath(path);
  if(existing){if(!backups.has(path))backups.set(path,await read(path));await app.vault.modify(existing,content);}
  else{if(!backups.has(path))backups.set(path,null);await app.vault.create(path,content);}
 };
 const closeModals=async()=>{
  for(const modal of Array.from(document.querySelectorAll('.modal-container'))){
   const btn=modal.querySelector('.modal-close-button, .modal-header-button');
   if(btn)btn.click();
  }
  await wait(()=>!document.querySelector('.modal-container'),'关闭所有弹窗');
 };
 try{
  p.setRecordPrivacy(false);
  p.settings.periodNotes={
   heading:'周期复盘',
   weekly:{folder:'',format:'',template:''},
   monthly:{folder:periodicNotePath,format:'',template:''},
   yearly:{folder:'',format:'',template:''},
  };
  if(!p.settings.linkedGoalPaths.includes(goalActivePath))p.settings.linkedGoalPaths.push(goalActivePath);
  if(!p.settings.linkedGoalPaths.includes(goalDonePath))p.settings.linkedGoalPaths.push(goalDonePath);
  await p.save();

  await ensureFile(goalActivePath,[
   '---',
   'type: long-term-goal',
   'status: active',
   'checkin: true',
   'metric: 时长',
   'unit: 分钟',
   'plan_cadence: monthly',
   'plan_kind: days',
   'plan_target: 4',
   'plan_since: '+today.slice(0,7)+'-01',
   '---',
   '## 打卡',
   '- '+today+' 08:30 [时长:: 30 分钟]',
   '- '+lastWeekDay+' 08:30 [时长:: 45 分钟]',
   '## 任务',
   '',
  ].join('\n'));
  await ensureFile(goalDonePath,[
   '---',
   'type: long-term-goal',
   'status: completed',
   'closed_on: '+today,
   '---',
   '## 任务',
   '- [x] QA 里程碑收官任务 ✅ '+today+' <!-- wb:spent='+prevMonthDay+':30 --> <!-- wb:id=qa-ms-1 -->',
   '',
  ].join('\n'));
  await ensureFile(periodicNotePath,initialPeriodic);

  await write(dailyPath(lastWeekDay),[
   '## 记录',
   '### 09:10:00',
   '上周回望专属记录 #lastweek',
   '<!-- wb:star -->',
   '',
   '## 工作台',
   '### 工作',
   '- [x] QA 上周完成任务 ✅ '+lastWeekDay+' <!-- wb:spent='+lastWeekDay+':45 --> <!-- wb:id=qa-lw-1 -->',
   '',
  ].join('\n'));
  await write(dailyPath(prevMonthDay),[
   '## 记录',
   '### 10:15:00',
   '上月沉淀测试记录 #prevmonth',
   '<!-- wb:star -->',
   '',
  ].join('\n'));
  if(earlyYearDay<prevMonthDay&&earlyYearDay.slice(0,4)===year){
   await write(dailyPath(earlyYearDay),[
    '## 记录',
    '### 08:05:00',
    '年初基线记录 #q1topic',
    '<!-- wb:star -->',
    '',
   ].join('\n'));
  }
  await write(dailyPath(today),[
   '## 记录',
   '### 11:20:00',
   '本周今日回望记录 #thisweek',
   '<!-- wb:star -->',
   '',
   '## 工作台',
   '### 工作',
   '- [x] QA 本周完成任务 ✅ '+today+' <!-- wb:spent='+today+':50 --> <!-- wb:id=qa-tw-1 -->',
   '',
  ].join('\n'));

  const view=await home();
  const {control}=definitions(view);

  await click(()=>control('navigation'),'打开功能菜单搜索月度与年度回望');
  const navSearch=await wait(()=>document.querySelector('.wb-nav-search'),'导航搜索框就绪');
  type(navSearch,'月度回望');
  await wait(()=>document.querySelector('.wb-nav-hits [data-nav="monthly"]'),'搜月度回望直达月度回望入口');
  type(navSearch,'年度回望');
  await wait(()=>document.querySelector('.wb-nav-hits [data-nav="yearly"]'),'搜年度回望直达年度回望入口');
  assert(!!document.querySelector('.wb-nav-hits [data-nav="yearly"]'),'功能菜单支持直达月度回望与年度回望');
  document.querySelector('.wb-nav-close')?.click();
  await wait(()=>!document.querySelector('.wb-nav-search'),'关闭功能菜单');

  await p.openDailyReview('weekly');
  const modal=await wait(()=>document.querySelector('.wb-daily-review'),'打开复盘弹窗');
  await wait(()=>modal.querySelector('.wb-period-nav'),'周复盘渲染周期切换条');
  assert(modal.querySelector('[data-wb-focus="period-next"]')?.disabled,'本周禁止跳向未来空周');
  assert(modal.textContent.includes('本周脉搏'),'当前周保持本周脉搏标题');
  assert(modal.querySelector('[data-wb-focus="review-period-spent"]')?.textContent?.includes('50 分钟')&&modal.querySelector('[data-wb-focus="review-spent-breakdown"]')?.textContent?.includes('工作'),'周复盘展示专注总计与专注去向');

  await click(()=>modal.querySelector('[data-wb-focus="period-prev"]'),'切到上一周');
  await wait(()=>modal.querySelector('.wb-period-range')?.textContent?.includes(lastWeekDay.slice(0,4))&&!modal.textContent.includes('本周脉搏'),'上一周区间切换生效');
  const sharedCompletion=(await p.workbench.snapshot()).byId.get('qa-doing-sub1')?.completed;
  const priorMonday=moment(thisMonday).subtract(7,'days').format('YYYY-MM-DD');
  const expectedDone=sharedCompletion>=priorMonday&&sharedCompletion<thisMonday?2:1;
  assert(modal.textContent.includes('上周回望专属记录')&&modal.textContent.includes('完成 '+expectedDone+' 项'),'上一周准确汇总记录与完成任务');
  assert(modal.querySelector('[data-wb-focus="review-period-spent"]')?.textContent?.includes('45 分钟'),'上一周准确汇总 45 分钟专注');
  assert(!modal.querySelector('[data-wb-focus="period-next"]')?.disabled,'历史周可点击下一周返回');
  await click(()=>modal.querySelector('[data-wb-focus="period-today"]'),'回到当前周');
  await wait(()=>modal.textContent.includes('本周脉搏'),'回到本周恢复本周脉搏');

  await click(()=>modal.querySelector('[data-wb-focus="review-period-monthly"]'),'切换到月度回望');
  await wait(()=>modal.querySelector('.wb-period-month-cal'),'月度热力日历渲染');
  assert(modal.querySelectorAll('.wb-period-cal-cell.is-heat-1,.wb-period-cal-cell.is-heat-2,.wb-period-cal-cell.is-heat-3,.wb-period-cal-cell.is-heat-4').length>=1,'月度日历存在活跃热力格');
  assert(modal.querySelector('.wb-goal-weekly')?.textContent?.includes('QA-周期活跃目标'),'月度回望显示长期目标投入与配额');
  assert(modal.querySelector('.wb-period-milestones')?.textContent?.includes('QA-周期完成里程碑'),'月度回望显示已达成目标里程碑');
  await click(()=>modal.querySelector('[data-wb-focus="period-prev"]'),'切换到上一月');
  await wait(()=>modal.textContent.includes('上月沉淀测试记录'),'上一月准确显示上月记录');
  await click(()=>modal.querySelector('[data-wb-focus="period-today"]'),'返回当前月');
  await wait(()=>modal.querySelector('.wb-period-month-cal'),'返回当前月日历');

  await click(()=>modal.querySelector('[data-wb-focus="review-period-yearly"]'),'切换到年度回望');
  await wait(()=>modal.querySelector('.wb-period-year-heat'),'年度热力图渲染');
  assert(modal.querySelectorAll('.wb-period-kpi-grid > div').length===4,'年度回望展示 4 个核心数字卡');
  assert(!!modal.querySelector('[data-wb-focus="review-period-spent"]')&&!!modal.querySelector('[data-wb-focus="review-spent-breakdown"]'),'年度回望独立展示全年专注与去向且不破坏 4 卡结构');
  assert(modal.querySelectorAll('.wb-period-heat-cell[data-date]').length>=365,'年度热力图覆盖全年 365+ 天');
  assert(modal.querySelectorAll('.wb-period-heat-months .wb-period-heat-month').length===12,'年度热力图展示 12 个月份坐标');
  assert(modal.querySelectorAll('.wb-period-heat-cell.is-heat-1,.wb-period-heat-cell.is-heat-2,.wb-period-heat-cell.is-heat-3,.wb-period-heat-cell.is-heat-4').length>=(today.endsWith('-01-01')?1:2),'年度热力图标记活跃日期');
  const monthCols=modal.querySelectorAll('.wb-period-month-bars button.wb-period-bar-col');
  assert(monthCols.length===12,'年度节奏柱状图包含 12 个可下钻月份按钮');
  assert(!!modal.querySelector('.wb-period-quarters'),'年度回望展示季度高频主题演变');
  assert(modal.querySelector('.wb-period-milestones')?.textContent?.includes('QA-周期完成里程碑'),'年度回望保留归档里程碑');
  await click(()=>monthCols[0],'点击一月柱条下钻月度回望');
  await wait(()=>modal.querySelector('.wb-period-month-cal')&&modal.querySelector('[data-wb-focus="review-period-monthly"]')?.getAttribute('aria-pressed')==='true','点击年度柱条直达对应月度回望');
  await click(()=>modal.querySelector('[data-wb-focus="review-period-yearly"]'),'切回年度回望验证隐私保护');
  await wait(()=>modal.querySelector('.wb-period-year-heat'),'恢复年度回望');

  p.setRecordPrivacy(true);
  await wait(()=>modal.classList.contains('is-record-privacy'),'隐私模式同步到年度回望');
  const excerptEl=modal.querySelector('.wb-review-rec-excerpt');
  const topicChip=modal.querySelector('.wb-weekly-topics .wb-chip');
  const quarterChip=modal.querySelector('.wb-period-quarters .wb-chip');
  assert(!excerptEl||getComputedStyle(excerptEl).filter.includes('blur'),'隐私模式下年度高光记录模糊');
  assert(!topicChip||getComputedStyle(topicChip).filter.includes('blur'),'隐私模式下高频主题模糊');
  assert(!quarterChip||getComputedStyle(quarterChip).filter.includes('blur'),'隐私模式下季度主题演变模糊');
  assert(!getComputedStyle(modal.querySelector('.wb-goal-weekly')).filter.includes('blur'),'隐私模式下长期目标统计保持可见');
  assert(!getComputedStyle(modal.querySelector('.wb-period-milestones')).filter.includes('blur'),'隐私模式下归档里程碑保持可见');
  assert(modal.querySelector('[data-wb-focus="period-share-card"]')?.disabled,'隐私模式下禁用周期战报分享按钮');
  p.setRecordPrivacy(false);

  await click(()=>modal.querySelector('[data-wb-focus="review-period-monthly"]'),'切回月度回望准备写入周期笔记');
  await wait(()=>modal.querySelector('[data-wb-focus="period-write-note"]'),'写入周期笔记按钮就绪');
  await click(()=>modal.querySelector('[data-wb-focus="period-write-note"]'),'打开写入周期笔记弹窗');
  const writeModal=await wait(()=>document.querySelector('.wb-period-write-modal'),'写入周期笔记弹窗打开');
  const pathInput=writeModal.querySelector('[data-wb-focus="period-write-path"]');
  assert(pathInput.value===periodicNotePath,'自动读取手动配置的单篇月记路径');

  p.setRecordPrivacy(true);
  await wait(()=>writeModal.classList.contains('is-record-privacy'),'隐私模式同步到写入预览弹窗');
  assert(getComputedStyle(writeModal.querySelector('.wb-period-write-preview')).filter.includes('blur'),'隐私模式下周期笔记预览模糊保护');
  p.setRecordPrivacy(false);

  const excludedBefore=await read('Notes/qa-excluded.md');
  type(pathInput,'Notes/qa-excluded.md');
  await wait(()=>writeModal.querySelector('[data-wb-focus="period-write-submit"]')?.disabled,'排除路径禁用确认写入');
  assert((await read('Notes/qa-excluded.md'))===excludedBefore,'排除路径文件零改动');

  type(pathInput,periodicNotePath);
  await wait(()=>!writeModal.querySelector('[data-wb-focus="period-write-submit"]')?.disabled,'恢复合法月记路径后允许写入');
  await click(()=>writeModal.querySelector('[data-wb-focus="period-write-submit"]'),'确认写入月记');
  await wait(async()=>!writeModal.isConnected&&(await read(periodicNotePath)).includes('## 周期复盘'),'复盘安全追加到周期笔记');
  const written=await read(periodicNotePath);
  assert(written.includes('这段手写正文绝不能被覆盖。')&&written.includes('### 月度回望'),'周期笔记保留原有手写正文并写入三级月度回望标题');
  assert(written.includes('专注投入：')&&written.includes('专注去向：'),'写入周期笔记包含专注投入与专注去向');

  await click(()=>modal.querySelector('[data-wb-focus="review-undo"]'),'撤销周期笔记写入');
  await wait(async()=>(await read(periodicNotePath))===initialPeriodic,'撤销恢复周期笔记字节原状');
  assert((await read(periodicNotePath))===initialPeriodic,'撤销后周期笔记与初始内容完全一致');

  const access=window.qaHomeAccess?.summary();
  if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  return {passed:qa.results.length,results:qa.results,access};
 }finally{
  try{await closeModals();}catch{}
  p.setRecordPrivacy(baselinePrivacy);
  p.settings.periodNotes=baselinePeriod;
  p.settings.linkedGoalPaths=baselineLinked;
  await p.save();
  for(const [path,before] of backups){
   const file=app.vault.getAbstractFileByPath(path);
   if(before===null){if(file)await app.vault.delete(file);}
   else if(file)await app.vault.modify(file,before);
   else await app.vault.create(path,before);
  }
  await cleanup();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

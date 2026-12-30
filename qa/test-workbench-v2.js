(async()=>{
 const expected=globalThis.qaExpectedVault;
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const qaWindow=require('@electron/remote').getCurrentWindow();qaWindow.webContents.setBackgroundThrottling(false);
 const results=[];const assert=(ok,name)=>{if(!ok)throw Error(name);results.push(name);};
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async(pred,name,tries=80)=>{for(let i=0;i<tries;i++){if(pred())return;await sleep(50);}throw Error('Timeout: '+name);};
 try{
  const p=app.plugins.plugins['daily-workbench'];if(!p?.workbench)throw Error('Plugin not loaded');
  let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];
  if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:true});}
  app.workspace.setActiveLeaf?.(leaf,{focus:false});
  const view=leaf.view;
  const root=()=>view.contentEl;
  const control=key=>root().querySelector('[data-wb-focus="'+key+'"]');
  const menuItem=label=>[...document.querySelectorAll('.menu-item')].find(item=>item.textContent.trim()===label);
  const chooseDate=async label=>{await wait(()=>menuItem(label),'日期菜单项 '+label);menuItem(label).click();};
  view.mode='dual';view.boardGroup='stage';view.taskScope={scope:'smart',smart:'focus'};
  await view.render();
  await wait(()=>root().querySelector('.wb-top')&&root().querySelector('.wb-col-records')&&root().querySelector('.wb-col-tasks'),'v2 shell ready');

  assert(root().querySelector('.wb-today-btn')&&root().querySelector('.wb-pulse'),'顶栏包含今日日期与今日脉搏');
  assert(!root().querySelector('[data-wb-focus="quick"]')&&!root().querySelector('.wb-popover'),'顶栏已彻底移除快捷入口');
  assert(root().querySelectorAll('.wb-mode-btn').length===3,'顶栏三态模式切换：双栏/记录/任务');
  assert(!root().querySelector('.wb-pane-head'),'已移除冗余单栏头部');
  assert(root().querySelectorAll('.wb-task-tab').length===4,'任务栏四范围视图：今日聚焦/排期/全部任务/目标');
  const displays=[...root().querySelectorAll('.wb-task-tools .wb-display-switch .wb-display-btn')];
  assert(displays.length===2&&displays.every(btn=>!btn.textContent.trim()&&btn.querySelector('svg')&&btn.getAttribute('aria-label')),'工具栏内列表、看板切换均为有名称的图标按钮');
  const navBounds=root().querySelector('.wb-task-nav').getBoundingClientRect();
  const toolsBounds=root().querySelector('.wb-task-tools').getBoundingClientRect();
  assert(toolsBounds.left>=navBounds.right&&toolsBounds.top<navBounds.bottom&&toolsBounds.bottom>navBounds.top,'双栏任务页签与工具位于同一行');

  const recBefore=root().querySelector('.wb-col-records .wb-record');
  assert(recBefore,'双栏下已有记录节点');
  control('smart-all').click();
  await wait(()=>control('smart-all')?.getAttribute('aria-selected')==='true'&&control('title-qa-work'),'切到全部任务并加载任务行');
  assert(root().querySelector('.wb-col-records .wb-record')===recBefore,'切换任务范围保留记录节点');
  control('search-toggle').click();
  await wait(()=>control('search')===document.activeElement,'展开任务搜索');
  const query=control('search');
  query.value='完成接口评审';query.dispatchEvent(new Event('input',{bubbles:true}));
  await wait(()=>root().querySelector('.wb-col-tasks .wb-filter-chip')&&control('title-qa-work')&&!control('title-qa-overdue'),'任务搜索只显示匹配项');
  assert(root().querySelector('.wb-col-records .wb-record')===recBefore,'输入任务搜索保留记录节点');
  root().querySelector('.wb-col-tasks .wb-filter-chip').click();
  await wait(()=>control('title-qa-overdue'),'清除搜索恢复任务');
  const taskBefore=root().querySelector('.wb-col-tasks .wb-item');
  const recordTag=root().querySelector('.wb-record-text a.tag');
  assert(taskBefore&&recordTag,'双栏下已有任务节点与可筛选的记录标签');
  recordTag.click();
  await wait(()=>root().querySelector('.wb-col-records .wb-filter-chip'),'按标签筛选记录');
  assert(root().querySelector('.wb-col-tasks .wb-item')===taskBefore,'筛选记录保留任务节点');
  root().querySelector('.wb-col-records .wb-filter-chip').click();
  await wait(()=>!root().querySelector('.wb-col-records .wb-filter-chip'),'清除记录标签');
  control('smart-focus').click();
  await wait(()=>control('smart-focus')?.getAttribute('aria-selected')==='true'&&control('focus-qa-goal'),'恢复今日聚焦');

  const openedDates=[];
  const origOpenDaily=p.openDaily.bind(p);
  p.openDaily=async(date)=>{openedDates.push(date||'today');};
  try{
   const dailyMore=root().querySelector('.wb-daily-more');
   assert(dailyMore&&dailyMore.getAttribute('aria-haspopup')==='dialog','顶栏日期下拉声明弹层语义');
   dailyMore.click();
   await wait(()=>root().querySelector('.wb-daily-popup'),'打开顶栏日期跳转弹层');
   const dp=()=>root().querySelector('.wb-daily-popup');
   assert(dp().matches(':popover-open'),'日期跳转弹层在顶层渲染');
   assert(dp().querySelectorAll('.wb-daily-chip').length===4,'提供前天/昨天/今天/明天四个快捷跳转');
   assert(dp().querySelectorAll('.wb-calendar-day').length===42,'内嵌六周 42 格月历');
   assert(dp().querySelectorAll('.wb-calendar-day .wb-daily-dot').length>=1,'已有日记的日期显示圆点标记');
   dp().querySelector('.wb-calendar-ym').click();
   await wait(()=>dp().querySelector('.wb-calendar-months'),'点击年月标题切到 12 月快选');
   assert(dp().querySelectorAll('.wb-calendar-month').length===12,'月份快选包含 12 个月');
   dp().querySelector('.wb-calendar-month[data-month$="-05"]').click();
   await wait(()=>dp().querySelector('.wb-calendar-day')&&dp().querySelector('.wb-calendar-title').textContent.endsWith('5月'),'选择月份切回该月日历');
   const jumpInput=dp().querySelector('.wb-daily-jump-input');
   jumpInput.value='2026-02-30';jumpInput.dispatchEvent(new Event('input',{bubbles:true}));
   dp().querySelector('.wb-daily-jump-go').click();
   assert(dp().querySelector('.wb-daily-jump-error').textContent.includes('日期无效'),'非法日期给出行内错误提示');
   jumpInput.value='2026-05-01';jumpInput.dispatchEvent(new Event('input',{bubbles:true}));
   jumpInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
   await wait(()=>!dp()&&openedDates.at(-1)==='2026-05-01','回车直达指定日期日记并关闭弹层');
   dailyMore.click();
   await wait(()=>dp(),'重新打开日期跳转弹层');
   dp().querySelector('.wb-daily-chip[aria-label*="昨天"]').click();
   await wait(()=>!dp()&&openedDates.length===2,'点击昨天快捷项立即跳转并关闭');
   dailyMore.click();
   await wait(()=>dp(),'再次打开日期跳转弹层');
   dp().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
   await wait(()=>!dp(),'Esc 关闭日期跳转弹层');
   assert(document.activeElement===dailyMore,'Esc 关闭后焦点回到日期下拉按钮');
  }finally{p.openDaily=origOpenDaily;}

  assert(root().querySelector('.wb-item[data-wb-id="qa-doing"].is-doing'),'今日聚焦包含进行中任务');
  assert(root().querySelector('.wb-item[data-wb-id="qa-overdue"]'),'今日聚焦包含已逾期任务');
  assert(root().querySelector('.wb-item[data-wb-id="qa-goal"]'),'今日聚焦包含手动关注任务');

  const focusChild=()=>root().querySelector('.wb-item[data-wb-id="qa-goal"] .wb-subtask-title[data-wb-focus="title-qa-step-2"]');
  assert(focusChild()&&!focusChild().closest('.wb-subtask').querySelector('.wb-ancestor-chip'),'树内子任务省去重复祖先路径');
  assert(control('quick-list').querySelector('svg')?.getBoundingClientRect().width>0,'快添清单图标在双栏可见');
  const childCount=()=>root().querySelectorAll('[data-wb-focus="title-qa-step-2"]').length;
  const pressTask=(id,key)=>control('title-'+id).dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  assert(focusChild()&&!control('focus-qa-step-2')&&control('title-qa-step-1'),'关注父任务展开显示未完成与已完成子任务，保留原有星标');
  assert(control('smart-focus').getAttribute('aria-label')==='今日聚焦：未完成 4 项','随父任务展示的节点不额外计入聚焦数字');
  pressTask('qa-goal','t');
  await wait(()=>control('pin-qa-goal')&&focusChild(),'置顶父任务后子任务跟随');
  assert(root().querySelector('.wb-list .wb-item')?.contains(focusChild())&&childCount()===1,'子任务只在置顶父任务下显示一次');
  pressTask('qa-step-2','f');
  await wait(()=>control('focus-qa-step-2'),'子任务独立加星');
  assert(focusChild()&&childCount()===1,'父子同时关注时子任务不重复分组');
  control('steps-toggle-qa-goal').click();
  await wait(()=>control('steps-toggle-qa-goal')?.getAttribute('aria-expanded')==='false','收起聚焦父任务');
  assert(!childCount()&&!control('title-qa-step-1'),'收起隐藏整棵树，子任务不会出现在其他分组');
  control('steps-toggle-qa-goal').click();
  await wait(focusChild,'展开聚焦父任务');
  control('focus-qa-goal').click();
  await wait(()=>!control('title-qa-goal')&&control('focus-qa-step-2'),'仅关注子任务');
  assert(control('title-qa-step-2').closest('.wb-item').querySelector('.wb-ancestor-chip'),'独立命中的子任务保留祖先路径');
  assert(root().querySelector('.wb-item[data-wb-id="qa-step-2"]')&&childCount()===1,'仅关注子任务时独立成行');
  view.containerEl.querySelector('.wb-toast-undo').click();
  await wait(()=>focusChild()&&control('focus-qa-goal'),'撤销后子任务回到父任务下');
  control('focus-qa-step-2').click();
  await wait(()=>focusChild()&&!control('focus-qa-step-2'),'清除子任务独立星标');
  control('pin-qa-goal').click();
  await wait(()=>focusChild()&&!control('pin-qa-goal'),'恢复父任务置顶状态');
  control('smart-board').click();
  await wait(()=>root().querySelector('.wb-kcard[data-wb-id="qa-step-2"]'),'聚焦看板显示子任务');
  assert(root().querySelectorAll('.wb-kcard[data-wb-id="qa-step-2"]').length===1,'聚焦看板中子任务只出现一次');
  control('display-list').click();
  await wait(focusChild,'返回聚焦列表');
  const starredRow=()=>root().querySelector('.wb-item[data-wb-id="qa-goal"]');
  const starredTask=(await p.workbench.snapshot()).byId.get('qa-goal');
  const readStarredLine=async()=>(await app.vault.adapter.read(starredTask.path)).split(/\r?\n/).find(line=>line.includes('<!-- wb:id=qa-goal -->'));
  const originalStarredLine=await readStarredLine();
  const star=control('focus-qa-goal');
  star.scrollIntoView({block:'center',inline:'nearest'});
  qaWindow.webContents.sendInputEvent({type:'mouseMove',x:2,y:2});
  const hoverActions=starredRow().querySelector('.wb-row-hover-actions');
  await wait(()=>Number(getComputedStyle(hoverActions).opacity)===0,'悬停工具条初始隐藏');
  const title=starredRow().querySelector('.wb-item-title');
  const titleBefore=title.getBoundingClientRect();
  const starBounds=star.getBoundingClientRect();
  const point={x:Math.round(starBounds.x+starBounds.width/2),y:Math.round(starBounds.y+starBounds.height/2)};
  qaWindow.webContents.sendInputEvent({type:'mouseMove',...point});
  await wait(()=>starredRow()?.querySelector('.wb-row:hover'),'鼠标移入聚焦任务行');
  await wait(()=>Number(getComputedStyle(hoverActions).opacity)===1,'移入后显示行操作');
  const titleDuring=title.getBoundingClientRect();
  assert(titleBefore.width===titleDuring.width&&titleBefore.height===titleDuring.height,'显示悬停操作时任务标题宽高均保持不变');
  assert(star.contains(document.elementFromPoint(point.x,point.y)),'任务行悬停后，鼠标仍命中星标');
  const more=control('source-qa-goal');
  assert(hoverActions.querySelectorAll('button').length===3&&hoverActions.contains(more)&&hoverActions.contains(control('step-add-entry-qa-goal'))&&hoverActions.querySelector('[aria-label="专注此任务"]'),'任务悬停区仅保留添加子任务、专注和更多');
  assert(titleDuring.right<=hoverActions.getBoundingClientRect().left+1,'悬停操作不遮挡标题');
  assert(more.getAttribute('aria-label')?.startsWith('更多操作：')&&!more.hasAttribute('title'),'更多操作保留可访问名称，移除原生 title 提示');
  qaWindow.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});
  qaWindow.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});
  qaWindow.webContents.sendInputEvent({type:'mouseMove',x:8,y:8});
  await wait(()=>!starredRow()&&view.containerEl.querySelector('.wb-toast')?.textContent.includes('已取消关注'),'点星标后任务移出今日聚焦');
  assert(!childCount(),'取消关注后仅随父任务显示的子任务也移出聚焦');
  assert(await readStarredLine()===originalStarredLine.replace(' <!-- wb:focus -->',''),'取消关注只移除日记任务行的聚焦标记');
  view.containerEl.querySelector('.wb-toast-undo').click();
  await wait(()=>control('focus-qa-goal'),'撤销后任务及星标回到今日聚焦');
  await wait(focusChild,'撤销后未完成子任务恢复显示');
  assert(await readStarredLine()===originalStarredLine,'撤销恢复日记任务行原文');

  assert(root().querySelector('.wb-quick-input'),'智能快速添加栏可见');
  const quick=root().querySelector('.wb-quick-input');
  quick.value='速记短语法任务 !高 @今天';
  quick.dispatchEvent(new Event('input',{bubbles:true}));
  quick.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await wait(()=>Array.from(root().querySelectorAll('.wb-item-title')).some(el=>el.textContent.includes('速记短语法任务')),'速记短语法创建任务');
  const addedItem=Array.from(root().querySelectorAll('.wb-item')).find(el=>el.querySelector('.wb-item-title')?.textContent.includes('速记短语法任务'));
  assert(addedItem&&addedItem.querySelector('.wb-priority-high')&&addedItem.querySelector('.wb-due-today'),'短语法正确解析 !高 与 @今天');
  const tasksApi=app.plugins.plugins['obsidian-tasks-plugin']?.apiV1;
  assert(typeof tasksApi?.queryTasks==='function','合成库已加载 Tasks 查询 API');
  const queryAddedTask=()=>tasksApi.queryTasks('due today\npriority is high\nhas created date')
   .some(task=>task.originalMarkdown.includes('wb:id='+addedItem.dataset.wbId+' '));
  await wait(queryAddedTask,'Tasks 读到工作台新任务的创建日、截止日和优先级');
  assert(queryAddedTask(),'工作台写回格式可按 Tasks 原生字段过滤');


  const taskSnapshot=await p.workbench.snapshot();
  const originalDue=taskSnapshot.byId.get('qa-doing').due;
  const todayLabel=originalDue.slice(5),tomorrowLabel=taskSnapshot.byId.get('qa-read').due.slice(5);
  const quickDate=()=>control('quick-due')?.getAttribute('aria-label')??'';
  control('quick-due').click();await wait(()=>menuItem('截止明天'),'快速添加日期菜单');
  assert(!menuItem('下周一')&&['截止今天','选截止日期…','计划今天','计划明天','选计划日期…'].every(menuItem),'快速添加分别提供截止与计划日期预设和自选入口');
  await chooseDate('截止明天');await wait(()=>quickDate().includes('截止')&&quickDate().endsWith(tomorrowLabel),'草稿设置截止日');
  control('quick-due').click();await chooseDate('计划今天');
  await wait(()=>quickDate().includes(todayLabel)&&quickDate().includes(tomorrowLabel),'草稿同时显示计划与截止日');
  assert(quickDate().includes('计划')&&quickDate().includes('截止'),'草稿中计划今天和截止明天有独立的可访问名称');
  control('quick-due').click();await chooseDate('清除截止日期');
  await wait(()=>quickDate().includes(todayLabel)&&!quickDate().includes(tomorrowLabel),'清除截止日期保留计划日');
  assert(control('quick-due').classList.contains('is-set'),'仅有计划日期时仍高亮日期入口');
  control('quick-due').click();await chooseDate('截止明天');
  await wait(()=>quickDate().includes(todayLabel)&&quickDate().includes(tomorrowLabel),'恢复双日期');
  control('quick-due').click();await chooseDate('清除计划日期');
  await wait(()=>quickDate().includes(tomorrowLabel)&&!quickDate().includes(todayLabel),'清除计划日期保留截止日');
  control('quick-due').click();await chooseDate('清除截止日期');
  await wait(()=>control('quick-due')&&!control('quick-due').classList.contains('is-set'),'快速添加草稿清除全部日期');
  assert((await p.workbench.snapshot()).byId.get('qa-doing').due===originalDue,'草稿日期不会改写现有任务');

  control('date-qa-doing').click();await wait(()=>menuItem('下周一'),'任务行日期菜单');
  assert(!!menuItem('清除截止日期'),'任务行提供下周一和清除截止日期');
  await chooseDate('明天');
  await wait(()=>control('date-qa-doing')?.textContent.includes('明天到期'),'任务行改期后立即更新');
  control('date-qa-doing').click();await chooseDate('今天');
  await wait(()=>control('date-qa-doing')?.textContent.includes('今天到期'),'任务行恢复今天');

  control('priority-qa-doing').click();
  await wait(()=>document.querySelectorAll('.menu-item.wb-prio-item').length===6,'优先级菜单渲染六级矢量图标');
  const prioItems=[...document.querySelectorAll('.menu-item.wb-prio-item')];
  assert(prioItems.every(el=>el.querySelector('.menu-item-icon svg')&&!/[🔺⏫🔼🔽⏬]/.test(el.textContent||'')),'优先级菜单统一使用矢量图标而非系统 Emoji');
  prioItems.find(el=>el.classList.contains('is-high')).click();
  await wait(()=>!document.querySelector('.menu-item.wb-prio-item'),'关闭优先级菜单');

  root().querySelector('[data-wb-focus="smart-all"]').click();
  await wait(()=>root().querySelector('[data-wb-focus="smart-all"]')?.getAttribute('aria-selected')==='true','切换到全部任务范围');
  await wait(()=>control('title-qa-work'),'全部任务就绪');
  root().querySelector('.wb-item[data-wb-id="qa-work"] [aria-label="专注此任务"]').click();
  await wait(()=>root().querySelector('.wb-now-bar'),'开始专注');
  control('filters-toggle').click();
  const priority=()=>[...document.querySelectorAll('.wb-task-filter-popup .wb-tfp-pill')].find(btn=>btn.textContent==='高');
  await wait(priority,'优先级筛选已打开');
  priority().click();
  await wait(()=>root().querySelector('.wb-now-bar .wb-slot-overflow'),'专注与筛选同时启用');
  const quickAdd=root().querySelector('.wb-quick-add');
  const strips=[...root().querySelectorAll('.wb-col-tasks :is(.wb-now-bar,.wb-clip-banner,.wb-day-slice-bar,.wb-filter-chips)')].filter(el=>el.compareDocumentPosition(quickAdd)&Node.DOCUMENT_POSITION_FOLLOWING);
  assert(strips.length===1&&strips[0].matches('.wb-task-status-slot .wb-now-bar'),'快速添加栏之前只有专注状态条');
  root().querySelector('.wb-slot-overflow').click();
  const suppressed=()=>document.querySelector('.wb-slot-overflow-popup:popover-open .wb-filter-chip');
  await wait(suppressed,'溢出菜单显示筛选');
  assert(suppressed().textContent.includes('优先级'),'溢出菜单说明被折叠的筛选');
  suppressed().click();
  await wait(()=>!root().querySelector('.wb-slot-overflow')&&control('title-qa-work'),'清除折叠筛选并恢复任务');
  control('now-stop').click();
  await wait(()=>!root().querySelector('.wb-now-bar')&&root().querySelector('.wb-item[data-wb-id="qa-work"]:not(.is-focusing)'),'结束专注且不改变任务状态');
  root().querySelector('[data-wb-focus="smart-board"]').click();
  await wait(()=>root().querySelector('.wb-kanban-wrap'),'切换到统一看板视图');
  assert(!root().querySelector('.wb-quick-add'),'看板模式下隐藏快速添加栏');
  assert(root().querySelectorAll('.wb-kanban-col').length>=3,'按状态看板包含待开始/进行中/已完成三列');
  assert(root().querySelector('.wb-kanban-col[data-wb-col="doing"] .wb-kcard[data-wb-id="qa-doing"]'),'进行中任务落在进行中列');

  const savedRange=()=>p.settings.taskViews['smart:all']?.query.boardDays;
  const boardRange=days=>[...document.querySelectorAll('.wb-task-filter-popup .wb-tfp-pill')].find(btn=>btn.textContent==='近'+days+'天');
  const rangeChip=()=>root().querySelector('.wb-col-tasks .wb-filter-chip[aria-label="清除近90天"]');
  control('filters-toggle').click();
  await wait(()=>boardRange(90),'打开看板时间筛选');
  assert(boardRange(30)&&boardRange(180)&&boardRange(90).getAttribute('aria-pressed')==='false','看板提供三个时间范围，初始不限时间');
  boardRange(90).click();
  await wait(rangeChip,'看板显示当前时间范围');
  assert(root().querySelector('.wb-kcard[data-wb-id="qa-doing"]')&&savedRange()===90,'时间筛选保留进行中任务并保存偏好');
  control('filters-toggle').click();
  await wait(()=>boardRange(90)?.getAttribute('aria-pressed')==='true','重新打开后标记已选范围');
  boardRange(90).click();
  await wait(()=>rangeChip()&&!boardRange(90),'关闭筛选浮层');
  rangeChip().click();
  await wait(()=>!rangeChip()&&root().querySelector('.wb-kcard[data-wb-id="qa-work"]'),'清除时间范围恢复全部任务');
  assert(savedRange()===undefined,'清除时间范围同步更新偏好');
  const workCard=root().querySelector('.wb-kcard[data-wb-id="qa-work"]');
  assert(workCard,'待开始列包含 qa-work 卡片');
  const doingCol=root().querySelector('.wb-kanban-col[data-wb-col="doing"]');
  const dt=new DataTransfer();dt.setData('text/plain','qa-work');
  workCard.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));
  doingCol.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));
  doingCol.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
  await wait(()=>root().querySelector('.wb-kanban-col[data-wb-col="doing"] .wb-kcard[data-wb-id="qa-work"]'),'拖拽卡片到进行中列');
  const movedRow=(await p.workbench.snapshot(true)).byId.get('qa-work');
  assert(movedRow&&movedRow.state==='doing','看板拖拽已写回日记 [/]');
  assert(view.containerEl.querySelector('.wb-toast .wb-toast-undo'),'操作后显示底部悬浮撤销胶囊');
  view.containerEl.querySelector('.wb-toast .wb-toast-undo').click();
  await wait(()=>root().querySelector('.wb-kanban-col[data-wb-col="pending"] .wb-kcard[data-wb-id="qa-work"]'),'点击撤销恢复卡片到待开始');

  root().querySelector('[data-wb-focus="board-group-priority"]').click();
  await wait(()=>root().querySelector('.wb-kanban-wrap[data-wb-board-group="priority"]'),'看板切换为按优先级分组');
  assert(root().querySelector('.wb-kanban-col[data-wb-col="high"]'),'按优先级看板包含高优先级列');
  root().querySelector('[data-wb-focus="board-group-list"]').click();
  await wait(()=>root().querySelector('.wb-kanban-wrap[data-wb-board-group="list"]'),'看板切换为按清单分组');
  root().querySelector('[data-wb-focus="board-group-stage"]').click();
  await wait(()=>root().querySelector('.wb-kanban-wrap[data-wb-board-group="stage"]'),'看板切回按状态分组');

  root().querySelector('[data-wb-focus="board-wide"]').click();
  await wait(()=>root().querySelector('.wb-studio[data-wb-mode="tasks"]'),'宽屏看板按钮切到纯任务模式');
  assert(root().querySelector('[data-wb-focus="capture"]'),'纯任务模式下顶栏保留闪记按钮');
  root().querySelector('[data-wb-focus="board-wide"]').click();
  await wait(()=>root().querySelector('.wb-studio[data-wb-mode="dual"]'),'回到双栏模式');

  root().querySelector('.wb-kcard[data-wb-id="qa-doing"] .wb-kcard-title').click();
  await wait(()=>root().querySelector('.wb-task-detail .wb-detail-editor'),'点击卡片打开即时同步详情抽屉');
  assert(root().querySelector('.wb-insp-sync.is-saved'),'详情抽屉显示已即时同步至日记');
  control('detail-due').click();await wait(()=>menuItem('下周一'),'任务详情日期菜单');
  assert(!!menuItem('清除截止日期'),'详情提供与任务行相同的日期选项');
  await chooseDate('明天');
  await wait(()=>control('detail-due')?.textContent.includes('明天到期'),'任务详情改期后立即更新');
  control('detail-due').click();await chooseDate('今天');
  await wait(()=>control('detail-due')?.textContent.includes('今天到期'),'任务详情恢复今天');
  const focusChip=root().querySelector('[data-wb-focus="detail-focus"]');
  const wasFocused=focusChip.classList.contains('is-starred');
  focusChip.click();
  await wait(()=>root().querySelector('[data-wb-focus="detail-focus"]')?.classList.contains('is-starred')!==wasFocused,'详情抽屉点击聚焦即时写回');
  root().querySelector('[data-wb-focus="detail-focus"]').click();
  await wait(()=>root().querySelector('[data-wb-focus="detail-focus"]')?.classList.contains('is-starred')===wasFocused,'详情抽屉恢复聚焦状态');
  root().querySelector('[data-wb-focus="detail-close"]').click();
  await wait(()=>!root().querySelector('.wb-task-detail'),'关闭详情抽屉');

  root().querySelector('[data-wb-focus="records-calendar"]').click();
  await wait(()=>root().querySelector('.wb-calendar-popup'),'打开记录热力日历');
  assert(root().querySelector('.wb-calendar-legend'),'热力日历包含密度图例');
  root().querySelector('[data-wb-focus="records-calendar"]').click();
  await wait(()=>!root().querySelector('.wb-calendar-popup'),'关闭热力日历');

  const tagLink=root().querySelector('.wb-record-text a.tag');
  assert(tagLink,'记录流内嵌标签渲染为胶囊');
  tagLink.click();
  await wait(()=>root().querySelector('.wb-col-records .wb-filter-chip'),'点击标签原位筛选记录');
  root().querySelector('.wb-col-records .wb-filter-chip').click();
  await wait(()=>!root().querySelector('.wb-col-records .wb-filter-chip'),'清除标签筛选');

  const promoteBtn=root().querySelector('.wb-record .wb-rec-act-btn[aria-label="快速转为任务"]');
  assert(promoteBtn,'记录悬浮操作胶囊包含快速转为任务');
  promoteBtn.click();
  await wait(()=>view.containerEl.querySelector('.wb-toast')?.textContent.includes('已转为任务'),'记录快速转为任务并显示撤销胶囊');

  const hadCollapsed=p.settings.layout?.recordsRailCollapsed;
  const origPrivacy=p.recordPrivacy;
  try{
   control('mode-records').click();
   await wait(()=>root().querySelector('.wb-records-solo-shell')&&root().querySelector('.wb-records-rail'),'单栏记录模式显示丰富侧边栏');
   const railStats=[...root().querySelectorAll('.wb-rail-stat')];
   assert(railStats.length===3,'侧边栏包含三格记录统计');
   const railHeights=railStats.map(el=>el.getBoundingClientRect().height);
   assert(Math.max(...railHeights)-Math.min(...railHeights)<=1,'侧边栏三格记录统计卡片等高对齐');
   assert(railStats.every(el=>el.scrollHeight<=el.clientHeight+1),'侧边栏记录统计卡片内容完整不裁切');
   const railReviewLabels=[...root().querySelectorAll('.wb-rail-review-btn span:last-child')];
   assert(railReviewLabels.length===3&&railReviewLabels.every(el=>el.scrollWidth<=el.clientWidth+1),'侧边栏快捷回顾按钮文案完整不截断');
   const soloShellRect=root().querySelector('.wb-records-solo-shell').getBoundingClientRect();
   const soloColBefore=root().querySelector('.wb-records-solo-shell .wb-records-col').getBoundingClientRect();
   const soloRailRect=root().querySelector('.wb-records-rail').getBoundingClientRect();
   assert(Math.abs(soloColBefore.left-soloRailRect.right-28)<=2,'侧边栏紧邻主栏左侧并保持稳定间距');
   if(soloShellRect.width>=1332){
    assert(Math.abs((soloColBefore.left+soloColBefore.right)/2-(soloShellRect.left+soloShellRect.right)/2)<=2,'宽屏下记录主栏严格居中');
   }
   assert(root().querySelectorAll('.wb-rail-calendar .wb-calendar-day').length===42,'侧边栏内嵌 42 格热力日历');
   assert(root().querySelectorAll('.wb-rail-range-btn').length===4,'侧边栏包含四个时间范围胶囊');
   const railChip=root().querySelector('.wb-records-rail .wb-rail-chip');
   assert(!!railChip,'侧边栏包含快捷筛选或标签芯片');
   railChip.click();
   await wait(()=>root().querySelector('.wb-col-records .wb-filter-chip'),'侧边栏筛选与主栏联动');
   const resetBtn=control('rail-reset-filters');
   assert(!!resetBtn,'激活筛选后侧边栏显示重置按钮');
   resetBtn.click();
   await wait(()=>!root().querySelector('.wb-col-records .wb-filter-chip'),'点击重置清除全部记录筛选');
   const nameEl=root().querySelector('.wb-rail-chip-name');
   if(nameEl){
    p.setRecordPrivacy(true);
    await wait(()=>root().querySelector('.wb-page.is-record-privacy'),'开启记录隐私模式');
    assert(getComputedStyle(root().querySelector('.wb-rail-chip-name')).filter.includes('blur'),'隐私模式模糊侧边栏标签与笔记名');
    p.setRecordPrivacy(false);
    await wait(()=>!root().querySelector('.wb-page.is-record-privacy'),'关闭记录隐私模式');
   }
   control('records-rail-toggle').click();
   await wait(()=>!root().querySelector('.wb-records-rail')&&root().querySelector('.wb-records-solo-shell.is-rail-collapsed'),'收起记录侧边栏');
   if(soloShellRect.width>=1332){
    const soloColCollapsed=root().querySelector('.wb-records-solo-shell .wb-records-col').getBoundingClientRect();
    assert(Math.abs(soloColCollapsed.left-soloColBefore.left)<=2,'宽屏收起侧边栏时记录主栏保持居中不跳动');
   }
   assert(p.settings.layout.recordsRailCollapsed===true,'记录侧边栏收起状态写入布局偏好');
   control('records-rail-toggle').click();
   await wait(()=>root().querySelector('.wb-records-rail')&&!p.settings.layout.recordsRailCollapsed,'重新展开记录侧边栏');
   control('mode-dual').click();
   await wait(()=>root().querySelector('.wb-col-tasks')&&!root().querySelector('.wb-records-rail'),'切回双栏模式隐藏单栏侧边栏');
  }finally{
   if(p.recordPrivacy!==origPrivacy)p.setRecordPrivacy(origPrivacy);
   if(p.settings.layout){if(hadCollapsed)p.settings.layout.recordsRailCollapsed=true;else delete p.settings.layout.recordsRailCollapsed;}
   view.mode='dual';
   await p.savePrefs();
   await view.render();
  }

  const access=window.qaHomeAccess?.summary();
  if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  return {passed:results.length,results,access};
 }finally{qaWindow.webContents.setBackgroundThrottling(true);}
})().catch(error=>({error:error.message,stack:error.stack}))

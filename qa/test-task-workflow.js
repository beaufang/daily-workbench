(async()=>{
 const expected=globalThis.qaExpectedVault;
 if(!expected||app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const fs=require('fs');const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const dark=document.body.classList.contains('theme-dark');
 const plugin=app.plugins.plugins['daily-workbench'];const settings=structuredClone(plugin.settings);const results=[];const shots=[];
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));const wait=async(predicate,label)=>{for(let n=0;n<120;n++){if(await predicate())return;await pause(50);}throw Error('Timeout: '+label);};
 const assert=(ok,label)=>{if(!ok)throw Error(label);results.push(label);};
 const format=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');const today=format(new Date());
 const path='Daily/Workbench/2026-10-07.md';const backup=await app.vault.adapter.exists(path)?await app.vault.adapter.read(path):null;let target;let todayBackup;let view;
 const text='## 工作台\n### 工作\n- [ ] WF·任务方案 <!-- wb:id=wf-root -->\n  > 保留备注\n  - [ ] WF·新增与筛选 📅 '+today+' <!-- wb:focus --> <!-- wb:id=wf-child -->\n  - [ ] WF·详情与窄屏 <!-- wb:focus --> <!-- wb:id=wf-second -->\n- [ ] WF·未关注任务 <!-- wb:id=wf-other -->\n### 阅读\n- [ ] WF·阅读第四章 <!-- wb:focus --> <!-- wb:id=wf-read -->\n';
 const write=async(path,text)=>{const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const read=()=>app.vault.adapter.read(path);const root=()=>view.contentEl;const pane=()=>root().querySelector('.wb-pane[data-wb-mod="tasks"]');
 const row=id=>root().querySelector('.wb-item[data-wb-id="'+id+'"],.wb-subtask[data-wb-id="'+id+'"]');const detail=()=>root().querySelector('.wb-detail-editor');
 const visible=el=>!!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden';
 const focus=name=>{const selector='[data-wb-focus="'+name+'"]';let el=root().querySelector(selector);if(!el)throw Error('Missing focus '+name);const picker=el.closest('details');if(picker&&!picker.open&&!el.matches('summary'))picker.querySelector('summary').click();el=root().querySelector(selector);if(!visible(el))throw Error('Hidden focus '+name);el.click();};
 const viewPicker=()=>pane().querySelector('.wb-smart-row > details.wb-task-view-picker');
 const viewSummary=()=>viewPicker()?.querySelector('summary[data-wb-focus="task-view-summary"]');
 const openViewPicker=()=>{if(!viewPicker()?.open)viewSummary().click();return viewPicker();};
 const key=(el,value)=>{el.focus();el.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}));};
 const set=(scope,label,value)=>{const el=scope.querySelector('[aria-label="'+label+'"]');if(!el)throw Error('Missing input '+label);el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return el;};
 const click=(scope,label)=>{const el=[...scope.querySelectorAll('button')].find(button=>button.textContent.trim()===label);if(!el)throw Error('Missing button '+label);el.click();};
 const settle=async()=>{await view.render();await wait(()=>!view.renderQueued,'render settled');};
 const search=async value=>{set(root(),'搜索任务',value);await pause(250);await settle();};
 const record=async id=>(await plugin.workbench.snapshot()).byId.get(id);
 const output=(globalThis.qaCaptureRoot||require('os').tmpdir())+'/task-workflow';fs.mkdirSync(output,{recursive:true});
 const shot=async (name,render=true)=>{if(render)await settle();win.webContents.sendInputEvent({type:'mouseMove',x:6,y:6});win.webContents.invalidate();await pause(200);await win.webContents.capturePage();await pause(120);const image=await win.webContents.capturePage();fs.writeFileSync(output+'/'+name+'.png',image.toPNG());shots.push(output+'/'+name+'.png');};
 try{
  await plugin.save();await write(path,text);plugin.data.invalidate(path);plugin.workbench.markDirty(path);
  target=await plugin.workbench.preview();todayBackup=await app.vault.adapter.exists(target.path)?await app.vault.adapter.read(target.path):null;
  let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}app.workspace.setActiveLeaf(leaf,{focus:false});view=leaf.view;
  view.module='tasks';view.taskScope={scope:'smart',smart:'focus'};view.taskViews.clear();await view.render();await wait(()=>row('wf-child'),'focus rows');
  assert(visible(viewSummary())&&!viewPicker().open&&viewSummary().getAttribute('aria-label')==='任务视图：当前关注','任务视图以具名当前范围摘要显示');
  const nav=[...viewPicker().querySelectorAll('.wb-smart-tab')];assert(nav.length===3&&nav[0].textContent.includes('当前关注')&&nav[1].textContent.includes('全部任务')&&nav[2].textContent.includes('截止日期')&&nav.every(el=>!visible(el)),'三个范围选项收在关闭的视图菜单内');
  assert(root().querySelector('[data-wb-focus="smart-focus"]').getAttribute('aria-label').includes('当前关注：未完成'),'关注页签读屏名称含范围与计数口径');
  const focusCount=root().querySelector('[data-wb-focus="smart-focus"] .wb-count')?.textContent.trim();assert(!!focusCount&&viewSummary().textContent.includes(focusCount),'当前关注摘要沿用范围选项的未完成计数');
  assert(/^共 \d+ 条$/.test(pane().querySelector('.wb-footer .wb-list-count').textContent),'当前关注的扁平清单按独立任务计数');
  assert(viewPicker().querySelector('.wb-smart-seg')?.getAttribute('role')==='group'&&viewPicker().querySelector('.wb-smart-seg')?.getAttribute('aria-label')==='任务视图','下拉选项声明为具名任务视图切换组');
  openViewPicker();assert([...viewPicker().querySelectorAll('.wb-smart-tab')].every(visible),'展开后所有范围选项可见');
  key(root().querySelector('[data-wb-focus="smart-focus"]'),'ArrowDown');
  assert(document.activeElement?.dataset.wbFocus==='smart-all'&&root().querySelector('[data-wb-focus="smart-focus"]').getAttribute('aria-pressed')==='true','方向键移动选项焦点且不提前改变范围');
  const webContents=win.webContents;let focusEmulated=false,debuggerAttached=false,enterTrusted=false;
  const observeEnter=event=>{if(event.key==='Enter'&&event.target?.dataset.wbFocus==='smart-all')enterTrusted=event.isTrusted;};
  try{
   if(!webContents.debugger.isAttached()){webContents.debugger.attach('1.3');debuggerAttached=true;}
   await webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});focusEmulated=true;
   root().querySelector('[data-wb-focus="smart-all"]').focus();document.addEventListener('keydown',observeEnter,true);
   await webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',unmodifiedText:'\r',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
   await webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
   await wait(()=>viewSummary()?.getAttribute('aria-label')==='任务视图：全部任务','trusted Enter selected all tasks');await settle();
   assert(enterTrusted,'后台 Enter 是到达范围选项的可信键盘事件');
   assert(root().querySelector('[data-wb-focus="smart-all"]').getAttribute('aria-pressed')==='true'&&!viewPicker().open&&document.activeElement===viewSummary()&&viewSummary().getAttribute('aria-label')==='任务视图：全部任务','Enter 选择范围并收起菜单、返回新摘要');
   const allCount=root().querySelector('[data-wb-focus="smart-all"] .wb-count').textContent.trim();
   assert(viewSummary().innerText.includes(allCount+' 项未完成')&&viewSummary().getAttribute('aria-description')?.includes('含子任务'),'全部任务摘要标明未完成数，辅助说明包含子任务');
  }finally{
   document.removeEventListener('keydown',observeEnter,true);
   if(focusEmulated)try{await webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:false});}catch{}
   if(debuggerAttached)try{webContents.debugger.detach();}catch{}
  }
  openViewPicker();key(root().querySelector('[data-wb-focus="smart-all"]'),'ArrowDown');assert(document.activeElement?.dataset.wbFocus==='smart-due','方向键可到截止日期选项');
  key(document.activeElement,'Home');assert(document.activeElement?.dataset.wbFocus==='smart-focus'&&root().querySelector('[data-wb-focus="smart-all"]').getAttribute('aria-pressed')==='true','Home 到首个选项且不改变范围');
  key(document.activeElement,'End');assert(document.activeElement?.dataset.wbFocus==='smart-due'&&root().querySelector('[data-wb-focus="smart-all"]').getAttribute('aria-pressed')==='true','End 到末个选项且不改变范围');key(document.activeElement,'Escape');
  assert(!viewPicker().open&&document.activeElement===viewSummary()&&root().querySelector('[data-wb-focus="smart-all"]').getAttribute('aria-pressed')==='true','Esc 收起视图菜单、返回摘要且保留原范围');
  focus('smart-due');await settle();assert(viewSummary().getAttribute('aria-label')==='任务视图：截止日期'&&!viewPicker().open&&document.activeElement===viewSummary(),'鼠标选择截止日期后显示当前范围并恢复摘要焦点');
  focus('smart-focus');await settle();assert(viewSummary().getAttribute('aria-label')==='任务视图：当前关注','菜单可返回当前关注');
  assert(row('wf-child')&&row('wf-second')&&row('wf-read')&&!row('wf-other'),'关注视图只显示已关注节点');assert(!row('wf-root'),'未关注的父任务仅作为上下文');
  assert(root().querySelector('.wb-task-group')?.textContent.includes('任务方案'),'关注视图保留父任务上下文');assert(row('wf-child').querySelector('.wb-task-star').getAttribute('aria-pressed')==='true','已关注星标可见且声明按下状态');
  assert((await record('wf-child')).focused&&!(await record('wf-other')).focused,'关注读取原任务标记');
  row('wf-second').querySelector('.wb-task-star').click();await wait(async()=>!(await record('wf-second')).focused,'unfocus write');await wait(()=>!row('wf-second'),'unfocus render');assert(!row('wf-second'),'取消关注后从关注视图移除');
  click(root().querySelector('.wb-status'),'撤销');await wait(async()=>(await record('wf-second')).focused,'unfocus undo');await wait(()=>row('wf-second'),'unfocus restored row');assert((await read())===text,'关注撤销逐字节恢复日记');
  await search('新增与筛选');assert(row('wf-child')&&!row('wf-second'),'搜索只显示匹配任务');assert(root().querySelector('.wb-filter-chip')?.textContent.includes('新增与筛选'),'搜索条件显式展示');root().querySelector('.wb-filter-chip').click();await wait(()=>row('wf-second'),'clear search');assert(root().querySelector('[data-wb-focus="search"]').value==='','清除搜索条件恢复范围');
  focus('smart-due');await settle();await wait(()=>row('wf-child'),'due view');assert(root().querySelector('[data-wb-focus="smart-due"]').getAttribute('aria-pressed')==='true','截止日期入口处于选中状态');
  set(root(),'新增任务的清单','阅读');const input=root().querySelector('[data-wb-focus="quick-add"]');input.value='WF·无日期阅读';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await wait(()=>root().querySelector('[data-wb-focus="quick-add"]')?.value===''&&root().querySelector('.wb-create-receipt')?.textContent.includes('阅读'),'new receipt');assert(root().querySelector('.wb-create-receipt').textContent.includes('阅读'),'新增回执说明实际清单');assert(root().querySelector('[data-wb-focus="smart-due"]').getAttribute('aria-pressed')==='true','新增后保留截止日期视图');
  assert((await app.vault.adapter.read(target.path)).includes('WF·无日期阅读'),'快捷新增写入今天日记');const added=[...(await plugin.workbench.snapshot()).byId.values()].find(node=>node.title==='WF·无日期阅读');assert(added?.list==='阅读'&&!added.due&&!added.focused,'截止日期视图新增不自动填写日期或关注');
  click(root().querySelector('.wb-create-receipt'),'查看任务');await wait(()=>detail()?.querySelector('[aria-label="名称"]')?.value==='WF·无日期阅读','view newly added');assert(detail().querySelector('[aria-label="清单"]').value==='阅读','查看新增任务保留正确归属');detail().querySelector('[aria-label="关闭任务详情"]').click();await wait(()=>!detail(),'close clean detail');
  const openFull=async()=>{
   if(!root().querySelector('.wb-quick-options')){root().querySelector('[aria-label="更多新增选项"]').click();await settle();}
   const full=[...root().querySelectorAll('.wb-quick-options button')].find(button=>button.textContent.trim()==='完整表单');if(!full)throw Error('Missing 完整表单');full.click();
   await wait(()=>document.querySelector('.modal-container .wb-modal'),'add modal');
   return document.querySelector('.modal-container');
  };
  const first=await openFull();const firstName=first.querySelector('[aria-label="名称"]');const addSubmit=first.querySelector('.wb-modal-actions .wb-primary');
  assert(firstName?.value===''&&addSubmit?.disabled,'完整表单以空名称打开时提交禁用');
  firstName.value='   ';firstName.dispatchEvent(new Event('input',{bubbles:true}));
  assert(addSubmit.disabled,'仅空白名称仍禁用提交');
  firstName.value='临时草稿';firstName.dispatchEvent(new Event('input',{bubbles:true}));
  assert(!addSubmit.disabled,'有名称后提交可用');
  firstName.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await wait(()=>first.querySelector('.wb-modal-gate'),'add gate');
  assert(first.querySelector('.wb-modal-gate').textContent.includes('放弃未保存的任务'),'有草稿时 Esc 先出闸门');assert(document.activeElement?.textContent==='继续编辑','新增闸门默认聚焦继续编辑');
  click(first.querySelector('.wb-modal-gate'),'继续编辑');assert(!first.querySelector('.wb-modal-gate')&&firstName.value==='临时草稿','继续编辑保留草稿');
  firstName.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await wait(()=>first.querySelector('.wb-modal-gate'),'add gate again');
  click(first.querySelector('.wb-modal-gate'),'放弃修改');await wait(()=>!document.querySelector('.modal-container .wb-modal'),'add modal closed');
  assert(!(await read()).includes('临时草稿'),'放弃新增不写日记');
  const second=await openFull();const secondName=second.querySelector('[aria-label="名称"]');
  assert(secondName?.value==='','重开完整表单仍是空草稿');
  secondName.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await wait(()=>!document.querySelector('.modal-container .wb-modal'),'clean add modal closed');
  assert(!document.querySelector('.modal-container .wb-modal-gate'),'未修改的表单直接关闭，不弹闸门');
  await settle();
  const carriedDate=new Date();carriedDate.setDate(carriedDate.getDate()+10);const carriedDue=format(carriedDate);
  set(root(),'新增任务的清单','阅读');set(root(),root().querySelector('[data-wb-focus="quick-add"]').getAttribute('aria-label'),'WF·完整表单承接');
  set(root(),'新增任务的截止日期',carriedDue);set(root(),'新增任务的优先级','high');
  const carried=await openFull();
  assert(carried.querySelector('[aria-label="名称"]').value==='WF·完整表单承接'&&carried.querySelector('[aria-label="写入清单"]').value==='阅读','完整表单承接名称与非默认清单');
  assert(carried.querySelector('[aria-label="截止日期"]').value===carriedDue&&carried.querySelector('[aria-label="优先级"]').value==='high','完整表单承接快捷日期与优先级');
  click(carried,'取消');await wait(()=>!document.querySelector('.modal-container .wb-modal'),'cancel carried draft');await settle();
  assert(root().querySelector('[data-wb-focus="quick-add"]').value==='WF·完整表单承接'&&root().querySelector('[aria-label="新增任务的清单"]').value==='阅读'&&root().querySelector('[aria-label="新增任务的截止日期"]').value===carriedDue&&root().querySelector('[aria-label="新增任务的优先级"]').value==='high','取消完整表单后快捷草稿四个字段均保留');
  const submitted=await openFull();await wait(()=>!submitted.querySelector('.wb-modal-actions .wb-primary').disabled,'carried submit ready');click(submitted,'创建任务');
  await wait(()=>!document.querySelector('.modal-container .wb-modal'),'carried saved');await settle();
  const carriedRows=[...(await plugin.workbench.snapshot()).byId.values()].filter(node=>node.title==='WF·完整表单承接');
  assert(carriedRows.length===1&&carriedRows[0].list==='阅读'&&carriedRows[0].due===carriedDue&&carriedRows[0].priority==='high','提交完整表单准确写回四个字段且只有一条任务');
  assert((await app.vault.adapter.read(target.path)).split('WF·完整表单承接').length===2,'日记正本只有一次完整表单写入');
  assert(root().querySelector('[data-wb-focus="quick-add"]').value===''&&root().querySelector('[aria-label="新增任务的截止日期"]').value===carriedDue&&root().querySelector('[aria-label="新增任务的优先级"]').value==='high','完整表单提交清空标题并保留连续录入日期与优先级');
  set(root(),'新增任务的截止日期','');set(root(),'新增任务的优先级','normal');
  focus('smart-due');await settle();
  for(const kind of ['today','overdue'])for(const state of ['done','abandoned','paused']){
   const k='smart:'+kind+'|list:阅读';plugin.settings.taskViews[k]={query:{text:'',priority:'all',date:'all',sort:'completed'},state,range:'all',limit:32};view.taskViews.delete(k);
   focus('smart-'+kind);await settle();
   assert(root().querySelector('.wb-state-fixed')?.textContent==='未完成'&&!root().querySelector('.wb-state-picker')&&!root().querySelector('[data-wb-focus="state-done"]'),kind+' 恢复 '+state+' 偏好时只显示固定未完成状态');
   assert(plugin.settings.taskViews[k].state==='active'&&plugin.settings.taskViews[k].query.sort==='source',kind+' 修正并保存旧 '+state+' 偏好');
   assert(![...pane().querySelectorAll('.wb-footer button')].some(el=>el.textContent==='查看已完成'),kind+' 页脚不提供无效的已完成入口');
   assert(root().querySelector('.wb-empty')?.textContent.includes('未完成'),kind+' 空态明确未完成范围');
  }
  focus('smart-due-range');await settle();focus('state-done');await settle();
  assert(root().querySelector('.wb-state-picker summary')?.textContent==='已完成','全部日期仍允许查看已完成历史');
  focus('smart-today');await settle();focus('smart-due-range');await settle();
  assert(root().querySelector('.wb-state-picker summary')?.textContent==='已完成','切换到期范围不覆盖全部日期的历史偏好');
  focus('state-active');await settle();
  focus('smart-all');await settle();focus('list-工作');await settle();await search('WF·');await wait(()=>row('wf-root'),'work list');
  const priorityControl=id=>root().querySelector('[data-wb-focus="priority-'+id+'"]');
  assert(priorityControl('wf-root')&&priorityControl('wf-child'),'父任务和子任务都有独立优先级入口');
  const titleNode=row('wf-root').querySelector('.wb-item-title'),unsetPriority=priorityControl('wf-root');
  assert(unsetPriority.innerText.trim()===''&&visible(unsetPriority.querySelector('svg'))&&unsetPriority.getBoundingClientRect().width>=24,'未设优先级只显示旗标，按钮仍有足够的点击宽度');
  assert(unsetPriority.title==='设置优先级'&&unsetPriority.getAttribute('aria-label')?.includes(titleNode.textContent.trim()),'空旗标的悬停提示说明动作，读屏名称包含任务名');
  titleNode.focus();
  assert(getComputedStyle(priorityControl('wf-root')).opacity==='1','键盘进入任务行后显示设置入口');
  for(let n=0;n<8&&document.activeElement!==priorityControl('wf-root');n++)document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  assert(document.activeElement===priorityControl('wf-root'),'左右方向键可到达优先级入口');
  for(const [value,label] of [['highest','🔺 最高'],['high','⏫ 高'],['medium','🔼 中'],['low','🔽 低'],['lowest','⏬ 最低'],['normal','无优先级']]){
   priorityControl('wf-root').click();await wait(()=>document.querySelector('.menu'),'priority menu');
   const option=[...document.querySelectorAll('.menu-item')].find(el=>el.textContent.trim()===label);assert(!!option,'菜单保留档位 '+label);option.click();
   await wait(async()=>(await record('wf-root')).priority===value,'priority write '+value);await settle();
   assert((await record('wf-root')).priority===value,'独立入口写回 '+value);
   if(value!=='normal')assert(priorityControl('wf-root').innerText.trim()===label.split(' ')[1],'已设置的优先级显示文字 '+value);
   assert(row('wf-root').querySelector('.wb-checkbox').className==='wb-checkbox','改优先级不改变完成框 '+value);
  }
  assert((await read())===text,'清除优先级后日记正文及其他字段保持原样');
  await shot('tasks-priority-blank');
  row('wf-root').querySelector('.wb-item-title').click();await wait(()=>detail(),'root detail');
  set(detail(),'名称','WF·任务方案（草稿）');set(detail(),'备注','草稿备注');detail().querySelector('[aria-label="完成子任务：WF·新增与筛选"]').click();
  assert((await read())===text,'详情字段和子任务在保存前不写日记');assert(detail().querySelector('[aria-label="名称"]').value==='WF·任务方案（草稿）'&&detail().querySelector('[aria-label="备注"]').value==='草稿备注','子任务草稿变化保留字段输入');
  assert(detail().querySelector('.wb-dirty').textContent.includes('未保存'),'所有草稿变化使用同一个未保存提示');detail().querySelector('[aria-label="关闭任务详情"]').click();assert(detail().querySelector('.wb-modal-gate'),'关闭草稿显示闸门');assert(detail().querySelector('.wb-modal-gate')?.nextElementSibling?.classList.contains('wb-detail-actions'),'详情闸门紧贴操作栏之前（Tab 顺序先到闸门）');assert(detail().querySelector('.wb-detail-actions .wb-kbd-hint')?.textContent==='Ctrl + Enter 保存','详情操作栏始终带保存快捷键提示');assert(document.activeElement?.textContent==='继续编辑','关闭闸门默认聚焦继续编辑');click(detail().querySelector('.wb-modal-gate'),'继续编辑');assert(!detail().querySelector('.wb-modal-gate'),'继续编辑保留详情');
  click(detail(),'保存修改');await wait(()=>!detail(),'saved detail closed');await wait(async()=>(await record('wf-child')).state==='done','saved child state');const saved=await read();assert(saved.includes('WF·任务方案（草稿）')&&saved.includes('> 草稿备注')&&saved.includes('- [x] WF·新增与筛选'),'保存一次提交字段与子任务状态');assert(saved.includes('wb:focus')&&saved.includes('wb:id=wf-child'),'统一保存保留 ID 与关注');
  click(root().querySelector('.wb-status'),'撤销');await wait(async()=>(await read())===text,'detail undo');assert((await read())===text,'详情保存可整体撤销');
  row('wf-root').querySelector('.wb-item-title').click();await wait(()=>detail(),'detail conflict');set(detail(),'名称','WF·冲突草稿');await write(path,text.replace('保留备注','外部改过备注'));plugin.data.invalidate(path);plugin.workbench.markDirty(path);click(detail(),'保存修改');await wait(()=>detail()?.querySelector('.wb-form-status')?.textContent.includes('草稿已保留'),'detail conflict feedback');assert(detail().querySelector('[aria-label="名称"]').value==='WF·冲突草稿','并发冲突保留输入');assert(!(await read()).includes('WF·冲突草稿'),'并发冲突不覆盖正本');
  detail().querySelector('[aria-label="关闭任务详情"]').click();click(detail().querySelector('.wb-modal-gate'),'放弃修改');await wait(()=>!detail(),'discard conflict draft');await write(path,text);plugin.data.invalidate(path);plugin.workbench.markDirty(path);await view.render();
  if(maximized)win.unmaximize();win.setSize(1440,1000);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();document.body.classList.remove('theme-dark');document.body.classList.add('theme-light');
  view.taskScope={scope:'smart',smart:'focus'};view.taskViews.clear();await view.render();await shot('tasks-focus-split');
  root().querySelector('[data-wb-focus="preset-plan"]')?.click();await settle();await qaShell.action(root().querySelector('.wb-pane[data-wb-mod="requirements"]'),'close');await settle();focus('smart-all');await settle();await search('WF·');row('wf-root').querySelector('.wb-item-title').click();await wait(()=>detail(),'capture detail');await shot('tasks-detail');
  assert(detail().closest('.wb-task-detail')&&detail().closest('.wb-pane[data-wb-mod="tasks"]'),'详情挂在所属任务屏内');assert(!document.querySelector('.modal-container .wb-detail-editor'),'任务详情不占用独立宿主模态');
  const taskPane=pane();const originalWidth=taskPane.style.width;taskPane.style.width='384px';taskPane.style.flex='none';await pause(250);assert(taskPane.clientWidth>=380&&taskPane.clientWidth<=390,'窄屏截图的真实任务屏宽为384px');assert(taskPane.scrollWidth<=taskPane.clientWidth+1,'384px 任务屏无横向溢出');assert(detail().scrollWidth<=detail().clientWidth+1,'384px 详情表单无横向溢出');await shot('tasks-detail-narrow',false);const body=detail().querySelector('.wb-form-status').parentElement;const remove=[...detail().querySelectorAll('button')].find(button=>button.textContent==='删除');body.scrollTop=body.scrollHeight;await pause(80);const bodyBounds=body.getBoundingClientRect();const removeBounds=remove.getBoundingClientRect();assert(removeBounds.top>=bodyBounds.top&&removeBounds.bottom<=bodyBounds.bottom+1,'窄屏详情滚动后可完整访问删除与来源操作');body.scrollTop=0;taskPane.style.width=originalWidth;taskPane.style.removeProperty('flex');
  detail().querySelector('[aria-label="关闭任务详情"]').click();await wait(()=>!detail(),'close capture detail');
  const snapshot=await plugin.workbench.snapshot();assert(snapshot.failures===0,'最终日记快照无读取失败');assert(!snapshot.byId.get('wf-root').problem,'最终任务结构有效');
  await settle();const navigationPane=pane();const navigationWidth=navigationPane.style.width;
  for(const theme of ['light','dark']){
   document.body.classList.toggle('theme-dark',theme==='dark');document.body.classList.toggle('theme-light',theme==='light');
   for(const width of [1024,384]){
    navigationPane.style.width=width+'px';navigationPane.style.flex='none';await pause(250);
    const summary=viewSummary();const bounds=navigationPane.getBoundingClientRect();const summaryBounds=summary.getBoundingClientRect();
    assert(visible(summary)&&summaryBounds.width>0&&summaryBounds.left>=bounds.left-1&&summaryBounds.right<=bounds.right+1,theme+' '+width+'px：当前范围摘要完整可见');
    assert(summary.scrollWidth<=summary.clientWidth+1&&summary.getAttribute('aria-label')==='任务视图：全部任务'&&summary.textContent.includes('全部任务'),theme+' '+width+'px：摘要标签未裁切且读屏名称匹配');
    assert(!viewPicker().open&&[...viewPicker().querySelectorAll('.wb-smart-tab')].every(el=>!visible(el)),theme+' '+width+'px：关闭菜单时仅显示当前范围摘要');
    openViewPicker();
    assert([...viewPicker().querySelectorAll('.wb-smart-tab')].every(option=>{const rect=option.getBoundingClientRect();return visible(option)&&rect.left>=bounds.left-1&&rect.right<=bounds.right+1&&option.scrollWidth<=option.clientWidth+1;}),theme+' '+width+'px：展开后范围选项完整可达且不溢出');
    await shot('tasks-nav-open-'+theme+'-'+width,false);
    key(root().querySelector('[data-wb-focus="smart-all"]'),'Escape');assert(!viewPicker().open&&document.activeElement===viewSummary(),theme+' '+width+'px：Esc 返回当前摘要');
    assert(Math.abs(navigationPane.clientWidth-width)<=1,theme+' '+width+'px：验证实际任务屏宽度');
    assert(navigationPane.scrollWidth<=navigationPane.clientWidth+1,theme+' '+width+'px：任务屏无横向溢出');
    await shot('tasks-nav-'+theme+'-'+width,false);
   }
  }
  navigationPane.style.width=navigationWidth;navigationPane.style.removeProperty('flex');
  return {passed:results.length,results,shots,theme:app.customCss?.theme||'',outputDir:output};
 }catch(error){if(view)try{await shot('failure');}catch{}return {error:error.message,stack:error.stack,passed:results.length,results,shots};}
 finally{
  if(view){const editor=detail();if(editor){editor.querySelector('[aria-label="关闭任务详情"]')?.click();const gate=detail()?.querySelector('.wb-modal-gate');if(gate)click(gate,'放弃修改');await settle();}}
  if(backup===null){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}else await write(path,backup);
  if(target){if(todayBackup===null){const file=app.vault.getAbstractFileByPath(target.path);if(file)await app.vault.delete(file);}else if(todayBackup!==undefined)await write(target.path,todayBackup);}
  plugin.settings=settings;await plugin.save();plugin.data.invalidate();plugin.workbench.resetIndex();
  document.body.classList.toggle('theme-dark',dark);document.body.classList.toggle('theme-light',!dark);win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();if(view){view.usePreset('write');view.taskScope={scope:'list',list:'工作'};view.taskViews.clear();await view.render();}
 }
})()

(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['obsidian-home'];if(!p?.records||!p?.workbench)throw Error('Workbench build not loaded');
 const original=structuredClone(p.settings);
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const throttle=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const results=[];const assert=(value,name)=>{if(!value)throw Error(name);results.push(name);};
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<100;i++){if(await predicate())return;await sleep(50);}throw Error('Timeout: '+name);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const day=(text,delta)=>{const d=new Date(text+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);};
 const demoFiles=[];const prefix='QAreview';let today=null;
 try{
  for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();
  
  await p.save();
  today=await p.workbench.preview();const todayDate=today.path.split('/').pop().replace(/\.md$/,'');const folder=today.path.slice(0,today.path.lastIndexOf('/')+1);
  const recordDate=day(todayDate,-30);const recordDay=folder+recordDate+'.md';const taskDay=folder+day(todayDate,-32)+'.md';const failDay=folder+day(todayDate,-31)+'.md';
  await write(recordDay,['## 记录','','### 09:10',prefix+' 拆分讨论记录：把这次会议变成一条任务','','### 14:30',prefix+' 普通记录','','### 08:00',prefix+' 稍后一条记录',''].join('\n'));demoFiles.push(recordDay);
  await write(failDay,['## 记录','','### 08:00',prefix+' 另一天的记录',''].join('\n'));demoFiles.push(failDay);
  await write(taskDay,['## 工作台','','### 工作','- [ ] '+prefix+' 高优先任务 ⏫ <!-- wb:id=qa-review-high -->','- [ ] '+prefix+' 逾期未完成 📅 '+day(todayDate,-9)+' <!-- wb:id=qa-review-overdue -->','- [ ] '+prefix+' 其他任务 <!-- wb:id=qa-review-other -->','- [x] '+prefix+' 今天完成 ✅ '+todayDate+' <!-- wb:id=qa-review-today -->','- [x] '+prefix+' 上周完成 ✅ '+day(todayDate,-7)+' <!-- wb:id=qa-review-old -->','- [x] '+prefix+' 无完成日期 <!-- wb:id=qa-review-none -->','### 阅读','- [ ] '+prefix+' 待读条目 <!-- wb:id=qa-review-read -->',''].join('\n'));demoFiles.push(taskDay);
  p.data.invalidate();p.workbench.resetIndex();
  if(maximized)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();
const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  view.module='tasks';view.taskScope={scope:'list',list:'工作'};p.settings.taskViews={};view.taskViews.clear();view.filtersOpen={};view.pendingFocus=undefined;view.rowError=undefined;view.message='';
  view.recordText='';view.recordRange='all';view.recordLimit=20;view.recordMessage='';view.recordUndo=undefined;
  const root=()=>view.contentEl;
  const rows=()=>[...root().querySelectorAll('.wb-list .wb-item')];
  const rowOf=id=>root().querySelector('.wb-item[data-wb-id="'+id+'"]');
  const input=(label,value,scope=root())=>{const el=scope.querySelector('[aria-label="'+label+'"]');if(!el)throw Error('Missing field '+label);el.value=value;el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));return el;};
  const clickText=(label,scope)=>{const b=[...scope.querySelectorAll('button')].find(b=>b.textContent.trim()===label);if(!b)throw Error('Missing button '+label);b.click();return b;};
  const menuClick=label=>{const item=[...document.querySelectorAll('.menu-item')].find(el=>el.textContent.trim()===label);if(!item)throw Error('Missing menu item '+label);item.click();};
  const modal=()=>document.querySelector('.modal-content.wb-modal');
  const chooseTab=async(name)=>{qaShell.click('[data-wb-focus="'+name+'"]',root());await wait(()=>root().querySelector('[data-wb-focus="'+name+'"]')?.getAttribute('aria-pressed')==='true','tab '+name);await sleep(150);};
  const refreshView=async()=>{root().querySelector('[data-wb-focus="refresh"]')?.click();await sleep(450);};
  await view.render();await wait(()=>rows().length||root().querySelector('.wb-empty'),'work rows');
  input('搜索任务',prefix);await wait(()=>rowOf('qa-review-high')&&rows().length===3,'work search');
  assert(rows().map(el=>el.dataset.wbId).sort().join(',')==='qa-review-high,qa-review-other,qa-review-overdue','搜索按记录标题只留本轮三项未完成夹具');
  input('优先级筛选','high');await wait(()=>rows().length===1,'priority filter');assert(rowOf('qa-review-high')&&rows().length===1,'按优先级筛选');
  await chooseTab('list-阅读');await wait(()=>rowOf('qa-review-read'),'reading rows');
  assert(root().querySelector('[aria-label="搜索任务"]').value==='','切换清单后搜索文本不继承');
  assert(root().querySelector('[aria-label="优先级筛选"]').value==='all','切换清单后优先级条件不继承');
  assert(rows().length>1,'阅读清单不被工作清单的搜索筛空');
  await chooseTab('list-工作');await wait(()=>rowOf('qa-review-high'),'work restored');
  assert(root().querySelector('[aria-label="搜索任务"]').value===prefix,'切回清单后恢复原搜索');
  assert(root().querySelector('[aria-label="优先级筛选"]').value==='high','切回清单后恢复原优先级');
  input('优先级筛选','all');input('截止日期筛选','overdue');await wait(()=>rowOf('qa-review-overdue')&&rows().length===1,'overdue filter');assert(rowOf('qa-review-overdue'),'未完成视图按逾期筛选');
  root().querySelector('[data-wb-focus="state-done"]').click();await wait(()=>root().querySelector('[data-wb-focus="done-all"]'),'done view');
  assert(root().querySelector('[aria-label="截止日期筛选"]').value==='all','进入已完成视图移除不适用的逾期条件');
  assert(root().querySelector('[aria-label="排序"]').value==='completed','已完成视图默认按完成日期排序');
  assert(root().querySelector('[data-wb-focus="done-all"]').getAttribute('aria-pressed')==='true','已完成视图默认显示全部完成');
  await wait(()=>rowOf('qa-review-today'),'done rows');
  const order=rows().map(el=>el.dataset.wbId);assert(order.indexOf('qa-review-today')<order.indexOf('qa-review-old'),'按完成日期倒序：今天完成的在前');
  assert(rowOf('qa-review-today').querySelector('.wb-completed')?.textContent.startsWith('完成 '),'已完成条目显示完成日期');
  assert(root().querySelector('.wb-done-undated summary')?.textContent.includes('完成日期未知 · 1'),'缺完成日期的旧条目单列');
  root().querySelector('.wb-done-undated summary').click();await wait(()=>rowOf('qa-review-none'),'undated expanded');assert(rowOf('qa-review-none'),'展开后仍能找到缺少完成日期的条目');
  root().querySelector('[data-wb-focus="done-week"]').click();await wait(()=>!rowOf('qa-review-old')&&root().querySelector('[data-wb-focus="done-week"]').getAttribute('aria-pressed')==='true','week range');assert(!rowOf('qa-review-old')&&rowOf('qa-review-today'),'本周完成排除上周条目');
  root().querySelector('[data-wb-focus="done-today"]').click();await wait(()=>root().querySelector('[data-wb-focus="done-today"]').getAttribute('aria-pressed')==='true'&&rowOf('qa-review-today')&&!rowOf('qa-review-old'),'today range');assert(!rowOf('qa-review-old')&&rowOf('qa-review-today'),'今天完成只保留今天完成的条目');
  root().querySelector('[data-wb-focus="done-all"]').click();await wait(()=>rowOf('qa-review-old')&&root().querySelector('[data-wb-focus="done-all"]').getAttribute('aria-pressed')==='true','all range');
  const clickCheckbox=async(id,before)=>{const get=()=>rowOf(id)?.querySelector('.wb-checkbox');let box=get();for(let i=0;i<60;i++){if(box&&!box.disabled&&(before===undefined||box.checked===before))break;await sleep(50);box=get();}if(!box||box.disabled)throw Error('Checkbox unavailable '+id);if(before!==undefined&&box.checked!==before)throw Error('Checkbox state mismatch '+id);box.click();};
  let reopened=false;for(let attempt=0;attempt<3&&!reopened;attempt++){await clickCheckbox('qa-review-today',true);await sleep(650);reopened=!(await p.data.read(taskDay)).includes('✅ '+todayDate);if(!reopened)await refreshView();}
  assert(reopened,'重开后写回移除完成日期');
  await wait(()=>!rowOf('qa-review-today'),'row leaves done list');assert(!rowOf('qa-review-today'),'重开后退出已完成集合');
  root().querySelector('[data-wb-focus="done-today"]').click();await wait(()=>root().querySelector('.wb-empty'),'today empty');
  assert(root().querySelector('.wb-empty')?.textContent.includes('今天还没有完成的任务。'),'范围内没有条目时说明范围并给出出路');
  assert([...root().querySelectorAll('.wb-empty button')].some(b=>b.textContent.trim()==='查看全部完成'),'空态提供查看全部完成');
  clickText('查看全部完成',root());await wait(()=>rowOf('qa-review-old'),'all again');
  root().querySelector('[data-wb-focus="state-active"]').click();await wait(()=>rowOf('qa-review-today'),'active view');
  let completed=false;for(let attempt=0;attempt<3&&!completed;attempt++){await clickCheckbox('qa-review-today',false);await sleep(650);completed=(await p.data.read(taskDay)).includes('✅ '+todayDate);if(!completed)await refreshView();}
  assert(completed,'重新完成写回完成日期');assert((await p.workbench.snapshot()).items.find(r=>r.id==='qa-review-today').completed===todayDate,'重新完成写回今天的完成日期');
  input('搜索任务','没有这条任务 QAreview-none');await wait(()=>root().querySelector('.wb-empty'),'filtered empty');
  assert(root().querySelector('.wb-empty')?.textContent.includes('搜索「没有这条任务 QAreview-none」没有匹配')&&root().querySelector('.wb-empty')?.textContent.includes('范围含标题、备注、子任务与链接'),'搜索无结果时说明范围与下一步');
  input('搜索任务','');await wait(()=>rows().length>1,'search cleared');
  root().querySelector('[data-wb-focus="filters-toggle"]').click();await wait(()=>root().querySelector('[data-wb-focus="filter-priority"]'),'filters open');
  const filterSelect=root().querySelector('[data-wb-focus="filter-priority"]');filterSelect.value='lowest';filterSelect.dispatchEvent(new Event('change',{bubbles:true}));
  await wait(()=>root().querySelector('.wb-empty'),'filtered empty');
  assert(root().querySelector('.wb-empty')?.textContent.includes('没有符合筛选条件的任务。'),'筛选清空时显示筛选空态');
  input('搜索任务','没有这条任务 QAreview-none');await wait(()=>root().querySelector('.wb-empty'),'filtered empty again');
  clickText('清除全部筛选',root());await wait(()=>rows().length>1,'filters cleared');assert(root().querySelector('[aria-label="搜索任务"]').value==='','清除全部筛选清掉搜索文本');assert(rows().length>1&&!root().querySelector('.wb-empty'),'清除后列表恢复');
  const paneOf=mod=>[...root().querySelectorAll('.wb-pane')].find(el=>el.dataset.wbMod===mod);
  const paneBodyId=pane=>'wb-pane-body-'+pane.dataset.wbPane;
  const tasksTab=()=>paneOf('tasks').querySelector('[data-wb-pane-mod="tasks"]');
  assert(tasksTab().getAttribute('aria-controls')===paneBodyId(paneOf('tasks')),'当前模块按钮关联所在屏面板');
  assert(root().querySelector('#'+paneBodyId(paneOf('tasks')))?.getAttribute('role')==='region','屏面板标记为 region');
  assert(root().querySelector('#'+paneBodyId(paneOf('tasks')))?.getAttribute('aria-labelledby')===tasksTab().id,'屏面板与当前模块按钮互相引用');
  view.recordText=prefix;view.recordLimit=100;view.recordMessage='';await view.render();
  await wait(()=>root().querySelector('.wb-record'),'records page');
  const recordsTab=()=>paneOf('records').querySelector('[data-wb-pane-mod="records"]');
  assert(recordsTab().getAttribute('aria-haspopup')==='menu'&&paneOf('records').querySelectorAll('[data-wb-pane-mod]').length===1,'记录屏只显示当前模块菜单按钮');
  const recordsPaneId=paneOf('records').dataset.wbPane;
  recordsTab().focus();
  recordsTab().dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  await wait(()=>root().querySelector('.wb-pane[data-wb-pane="'+recordsPaneId+'"]')?.dataset.wbMod==='tasks','arrow swaps pane to tasks');
  assert(document.activeElement?.dataset?.wbFocus==='pane-mod-'+recordsPaneId+'-tasks','方向键快捷切换后焦点跟随当前模块按钮');
  assert(paneOf('records')&&paneOf('tasks'),'交换后两模块仍在场（一屏一模块）');
  await qaShell.module(root(),'records',recordsPaneId);
  await wait(()=>root().querySelector('.wb-pane[data-wb-pane="'+recordsPaneId+'"]')?.dataset.wbMod==='records','swap back to records');
  await wait(()=>root().querySelector('.wb-record'),'records page again');
  const recordRow=()=>[...root().querySelectorAll('.wb-record')].find(el=>el.textContent.includes(prefix+' 拆分讨论记录'));
  await wait(()=>recordRow(),'record row');
  const recordKeys=[...root().querySelectorAll('.wb-record')].map(el=>el.dataset.wbFocus);
  assert(recordKeys.length===new Set(recordKeys).size,'记录行的焦点键互不重复');
  assert(recordKeys.some(key=>key.includes(recordDate+'.md#')),'记录焦点键包含日记路径与行号');
  const originalSnapshot=p.records.snapshot;
  try{p.records.snapshot=async()=>{throw Error('QA 注入读取失败');};await view.render();}
  finally{p.records.snapshot=originalSnapshot;}
  assert(root().querySelector('.wb-record-error')?.textContent.includes('记录读取失败'),'读取失败时记录页给出原因');
  assert(root().querySelector('.wb-record-error')?.textContent.includes('上次成功读取'),'读取失败保留上次列表并注明可能不完整');
  assert(recordRow(),'读取失败时旧列表仍在');
  clickText('重试读取',root().querySelector('.wb-record-error'));
  await wait(()=>!root().querySelector('.wb-record-error'),'retry cleared');assert(recordRow()&&!root().querySelector('.wb-record-error'),'重试读取恢复列表并清除提示');
  const originalRead=p.data.read.bind(p.data);
  try{p.data.read=async path=>{if(path===failDay)throw Error('QA 部分读取失败');return originalRead(path);};p.records.markDirty(failDay);await view.render();}
  finally{p.data.read=originalRead;}
  assert(root().querySelector('.wb-record-error')?.textContent.includes('1 份日记暂时读取失败'),'部分日记失败时显示条数');assert(recordRow(),'部分失败时其余记录照常显示');assert(![...root().querySelectorAll('.wb-record')].some(el=>el.textContent.includes(prefix+' 另一天的记录')),'失败日记的记录不出现');
  clickText('重试读取',root().querySelector('.wb-record-error'));await wait(()=>!root().querySelector('.wb-record-error'),'partial retry cleared');assert([...root().querySelectorAll('.wb-record')].some(el=>el.textContent.includes(prefix+' 另一天的记录')),'重试后补回缺失日记的记录');
  const openDraft=async()=>{recordRow().querySelector('.wb-record-menu').click();await wait(()=>document.querySelector('.menu-item'),'record menu');menuClick('创建任务');await wait(()=>modal(),'draft modal');};
  await openDraft();
  assert(document.querySelector('.modal-title').textContent==='从记录创建任务','记录菜单提供创建任务');
  assert(modal().querySelector('[aria-label="名称"]').value.includes(prefix+' 拆分讨论记录'),'任务名称按记录首行预填');
  assert(modal().querySelector('[aria-label="备注"]').value==='来源：[['+recordDay.replace(/\.md$/,'')+']] · 09:10','备注预填来源日记链接与时间');
  assert(modal().textContent.includes('原记录不变'),'弹窗说明任务与来源记录的关系');
  clickText('取消',modal());await wait(()=>!modal(),'draft cancelled');
  assert(!(await p.workbench.snapshot()).items.some(r=>r.title.includes('从记录创建的行动')),'取消不写入任务');
  await openDraft();
  const titleField=modal().querySelector('[aria-label="名称"]');titleField.value=prefix+' 从记录创建的行动';titleField.dispatchEvent(new Event('input',{bubbles:true}));
  let written=false;for(let attempt=0;attempt<3&&!written;attempt++){const submit=[...document.querySelectorAll('.modal-content.wb-modal button')].find(b=>b.textContent.trim()==='创建任务');submit?.click();await sleep(700);written=(await p.data.read(today.path)).includes(prefix+' 从记录创建的行动');if(!written)await refreshView();}
  assert(written,'创建任务写入今天日记');
  const daily=await p.data.read(today.path);assert(daily.includes('> 来源：[['+recordDay.replace(/\.md$/,'')+']] · 09:10'),'任务备注写回来源日记链接');
  assert((await p.data.read(recordDay)).includes('### 09:10\n'+prefix+' 拆分讨论记录'),'原记录保持不变');
  const created=(await p.workbench.snapshot()).items.find(r=>r.title===prefix+' 从记录创建的行动');
  assert(created&&created.note.includes('[['+recordDay.replace(/\.md$/,'')+']]'),'工作台读回任务与来源备注');
  await view.show('work');view.recordText='';input('搜索任务',prefix+' 从记录创建');await wait(()=>rows().length===1,'created row');
  assert(root().querySelector('.wb-note-preview')?.textContent.includes('来源：'),'列表元信息显示来源备注');
  input('搜索任务','');
  view.recordText=prefix;await view.render();await wait(()=>recordRow(),'records page again');
  const neighbour=()=>[...root().querySelectorAll('.wb-record')].find(el=>el.textContent.includes(prefix+' 稍后一条记录'));
  const victim=recordRow();
  const victimLine=victim.dataset.wbRecord;
  victim.querySelector('.wb-record-menu').click();await wait(()=>document.querySelector('.menu-item'),'menu');menuClick('删除');
  await wait(()=>modal(),'delete modal');clickText('确认删除',modal());
  await wait(async()=>!(await p.data.read(recordDay)).includes(prefix+' 拆分讨论记录'),'record deleted');
  await wait(()=>document.activeElement?.classList.contains('wb-record'),'focus moved');
  assert(document.activeElement===neighbour(),'删除后焦点移到相邻记录行');
  assert(document.activeElement.dataset.wbRecord!==victimLine,'焦点不在已删除的条目上');
  clickText('撤销最近一次删除',root());await wait(async()=>(await p.data.read(recordDay)).includes(prefix+' 拆分讨论记录'),'record restored');
  const access=window.qaHomeAccess?.summary();if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  window.qaReviewResults={passed:results.length,results,access};
  return window.qaReviewResults;
 }finally{
  for(const el of document.querySelectorAll('.modal-container .modal-header-button, .modal-container .modal-close-button'))el.click();
  try{const created=(await p.workbench.snapshot()).items.find(r=>r.title===prefix+' 从记录创建的行动');if(created)await p.workbench.remove(created);}catch{}
  p.settings=original;await p.save();
  for(const path of demoFiles){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  p.data.invalidate();p.workbench.resetIndex();
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;
  if(current){current.recordText='';current.recordRange='all';current.recordLimit=20;current.recordMessage='';current.recordUndo=undefined;current.module='records';current.taskScope={scope:'list',list:'工作'};current.taskViews.clear();current.filtersOpen={};current.pendingFocus=undefined;current.rowError=undefined;current.message='';current.deletion=undefined;await current.render();}
  win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttle);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

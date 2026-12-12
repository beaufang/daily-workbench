(async()=>{
 const expected=globalThis.qaExpectedVault;
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const qaWindow=require('@electron/remote').getCurrentWindow();qaWindow.webContents.setBackgroundThrottling(false);
 let qaOriginalSettings;
 try{
  window.qaReloadResults=undefined;
  const results=[];const assert=(condition,name)=>{if(!condition)throw Error(name);results.push(name);};
  const wait=async(predicate,name)=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timeout: '+name);};
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const fmt=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
  const shift=days=>{const date=new Date();date.setDate(date.getDate()+days);return fmt(date);};
  const todayIso=fmt(new Date());const yesterdayIso=shift(-1);
  const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
  const p=app.plugins.plugins['daily-workbench'];if(!p?.workbench)throw Error('Workbench build not loaded');
  qaOriginalSettings=structuredClone(p.settings);
  const closeStrays=doc=>{for(const el of doc.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();};
  closeStrays(document);try{if(app.setting.popout?.win?.document)closeStrays(app.setting.popout.win.document);}catch{}
  await sleep(250);

  const daily=app.internalPlugins.getPluginById('daily-notes');if(!daily.enabled)await app.internalPlugins.enablePlugin('daily-notes');
  Object.assign(daily.instance.options,{folder:'Daily/Workbench',format:'YYYY-MM-DD',template:'Templates/Workbench'});
  p.settings.policy.excludePaths=['Notes/qa-excluded.md','Daily/Workbench/Skip.md'];p.settings.featureSettings.lists=[{name:'工作',hidden:false},{name:'阅读',hidden:false},{name:'学习',hidden:false}];await p.save();
  await write('Templates/Workbench.md','---\ncreated: {{date}}\ntags: [daily]\n---\n\n## 记录\n\n');
  await write('Notes/Workbench/示例笔记.md','# 合成阅读笔记\n这是独立测试资料。\n');
  const fixture='---\ncreated: 2026-10-13\ntags: [daily]\n---\n\n## 工作台\n\n### 工作\n- [ ] 完成接口评审 <!-- wb:id=qa-work -->\n- [ ] 逾期跟进 📅 '+yesterdayIso+' <!-- wb:id=qa-overdue -->\n- [ ] 今天到期 📅 '+todayIso+' <!-- wb:id=qa-today -->\n- [ ] 看 [[Notes/Workbench/示例笔记|示例笔记]] #qa-标签 <!-- wb:id=qa-link -->\n- [ ] 越界 [[Private/不可访问]] <!-- wb:id=qa-private -->\n- [x] 已完成任务 ✅ '+yesterdayIso+' <!-- wb:id=qa-done -->\n- [-] 已取消任务 ❌ '+yesterdayIso+' <!-- wb:id=qa-cancelled -->\n\n### 阅读\n- [ ] [并发模型入门](<https://example.invalid/concurrency>) <!-- wb:id=qa-read -->\n  > 备注 [[Notes/Workbench/示例笔记|示例笔记]] #qa-note\n\n### 学习\n- [ ] 理解异步并发机制 <!-- wb:id=qa-goal -->\n  - [x] 阅读事件循环的基础材料 ✅ 2026-10-13 <!-- wb:id=qa-step-1 -->\n  - [ ] 对比几种并发控制方式 <!-- wb:id=qa-step-2 -->\n\n### 副业\n- [ ] 副业手写任务 <!-- wb:id=qa-side -->\n\n## 记录\n- 09:00 合成记录保留\n';
  await write('Daily/Workbench/2026-10-13.md',fixture);
  p.data.invalidate();p.workbench.resetIndex();
  const version=p.manifest.version;
  p.settings.layout={preset:'plan',tree:{t:'split',dir:'row',size:'560px',a:{t:'pane',id:'pane-1',mod:'tasks'},b:{t:'pane',id:'pane-2',mod:'requirements'}}};
  await p.save();

 const qaHome0=async()=>{let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
 await qaHome0();const preView=app.workspace.getLeavesOfType('daily-workbench')[0].view;
 p.settings.taskViews={};preView.taskViews.clear();preView.taskScope={scope:'list',list:'阅读'};await preView.render();await sleep(250);
 const preSearch=preView.contentEl.querySelector('[data-wb-focus="search"]');preSearch.value='并发';preSearch.dispatchEvent(new Event('input',{bubbles:true}));
 for(let i=0;i<40&&p.settings.taskViews['list:阅读']?.query?.text!=='并发';i++)await sleep(50);
 assert(p.settings.taskViews['list:阅读']?.query?.text==='并发','视图偏好写入 settings.taskViews（搜索文本按视图键落盘）');
 assert(typeof p.settings.taskViews['list:阅读']?.limit==='number','已加载条数一并落盘');
 await p.save();

  await app.plugins.disablePlugin('daily-workbench');
  await app.plugins.enablePlugin('daily-workbench');
  await sleep(300);
  const p2=app.plugins.plugins['daily-workbench'];
  assert(p2&&p2.workbench&&p2.records,'重载后插件重新启用且服务可用');
  assert(p2.manifest.version===version,'重载前后版本一致（'+version+'）');
  assert(!!app.commands.commands['daily-workbench:open-home'],'重载后命令重新注册');
  assert(!!app.commands.commands['daily-workbench:add-task']&&!!app.commands.commands['daily-workbench:task-search']&&!!app.commands.commands['daily-workbench:tasks-due-today'],'重载后新增三条命令（添加任务 / 搜索任务 / 查看今天到期的任务）已注册');
  assert(!!app.commands.commands['daily-workbench:capture']&&app.commands.commands['daily-workbench:capture'].name.includes('快速记录'),'重载后快速记录仍是宿主命令（命令面板可搜到「快速记录」）');
  const names=p2.settings.featureSettings.lists.map(list=>list.name);
  assert(['工作','阅读','学习'].every(name=>names.includes(name))&&names.indexOf('工作')<names.indexOf('阅读')&&names.indexOf('阅读')<names.indexOf('学习'),'清单注册表在 data.json 中保留（内置三清单按序在前）');
  assert(p2.settings.policy.excludePaths.includes('Daily/Workbench/Skip.md'),'排除范围在 data.json 中保留');
  const viewState=JSON.parse(await app.vault.adapter.read(app.vault.configDir+'/plugins/daily-workbench/view-state.json'));
  assert(viewState.layout?.preset==='plan'&&viewState.layout.tree?.b?.mod==='requirements','分屏布局与预设键在设备本地 view-state.json 中保留');
  assert(!('layout' in JSON.parse(await app.vault.adapter.read(app.vault.configDir+'/plugins/daily-workbench/data.json'))),'重载后 data.json 不再携带布局');

  const snapshot=await p2.workbench.snapshot();
  const find=id=>snapshot.byId.get(id);
  assert(find('qa-work')?.state==='pending'&&find('qa-work')?.list==='工作','qa-work 保持未完成且归属工作清单');
  assert(find('qa-today')?.due===todayIso&&find('qa-overdue')?.due===yesterdayIso,'qa-today / qa-overdue 截止日期原样保留');
  assert(find('qa-done')?.state==='done'&&find('qa-done')?.completed===yesterdayIso,'qa-done 保持已完成与完成日期');
  assert(find('qa-cancelled')?.state==='abandoned'&&find('qa-cancelled')?.cancelled===yesterdayIso,'qa-cancelled 保持已取消与取消日期');
  assert(find('qa-read')?.list==='阅读'&&find('qa-read')?.reference==='https://example.invalid/concurrency'&&find('qa-read')?.note.includes('备注'),'qa-read 参考链接与备注保留');
  assert(find('qa-goal')?.state==='pending'&&find('qa-goal')?.list==='学习','qa-goal 保持未完成且归属学习清单');
  assert(find('qa-step-1')?.state==='done'&&find('qa-step-1')?.parentId==='qa-goal','子任务 qa-step-1 保持已完成并挂在父任务下');
  assert(find('qa-step-2')?.state==='pending'&&find('qa-step-2')?.parentId==='qa-goal','子任务 qa-step-2 保持未完成并挂在父任务下');
  assert(find('qa-side')?.list==='副业'&&snapshot.lists.includes('副业'),'手写副业章节重载后仍被识别并入清单');

const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();
  const view=app.workspace.getLeavesOfType('daily-workbench')[0].view;
  view.module='tasks';view.taskScope={scope:'list',list:'学习'};await view.render();
  const root=()=>view.containerEl.querySelector('.daily-workbench')||view.contentEl;
  await wait(()=>root().querySelector('.wb-item[data-wb-id="qa-goal"]'),'重载后 qa-goal 行');
  assert(root().querySelector('.wb-item[data-wb-id="qa-goal"]'),'重载后列表按稳定 ID 渲染任务行');
  assert(root().querySelector('.wb-subtask[data-wb-id="qa-step-2"]'),'重载后列表按稳定 ID 渲染子任务行');
  assert(root().querySelector('.wb-pane[data-wb-mod="requirements"]'),'重载后按落盘布局渲染分屏（需求屏在）');
  assert(root().querySelector('.wb-preset[aria-pressed="true"]')?.dataset.wbFocus==='preset-plan','重载后预设高亮为排期');
 view.taskScope={scope:'list',list:'阅读'};await view.render();await sleep(250);
 assert(view.contentEl.querySelector('[data-wb-focus="search"]')?.value==='并发','重载后同一视图的搜索文本从 settings.taskViews 恢复');
 const originalReveal=app.workspace.revealLeaf;try{app.workspace.revealLeaf=async()=>{};app.commands.executeCommandById('daily-workbench:tasks-due-today');await sleep(500);
  assert(view.taskScope.scope==='smart'&&view.taskScope.smart==='today','「查看今天到期的任务」把任务屏切到智能清单「今天到期」');
  assert(view.contentEl.querySelector('[data-wb-focus="smart-today"]')?.getAttribute('aria-pressed')==='true','今天到期页签处于选中态');
  app.commands.executeCommandById('daily-workbench:task-search');await sleep(500);
  assert(document.activeElement?.dataset?.wbFocus==='search','「搜索任务」把焦点交给任务搜索框');}finally{app.workspace.revealLeaf=originalReveal;}
   delete p2.settings.layout;p2.settings.taskViews={};await p2.save();

  window.qaReloadResults={passed:results.length,results};
  return window.qaReloadResults;
 }finally{qaWindow.webContents.setBackgroundThrottling(true);if(qaOriginalSettings){const plugin=app.plugins.plugins['daily-workbench'];plugin.settings=qaOriginalSettings;plugin.data.updateSettings(plugin.settings);await plugin.save();plugin.data.invalidate();}}
})().catch(error=>({error:error.message,stack:error.stack}))

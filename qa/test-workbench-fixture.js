(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const qaWindow=require('@electron/remote').getCurrentWindow();qaWindow.webContents.setBackgroundThrottling(false);
 let qaOriginalSettings;
 try{
 window.qaWorkbenchResults=undefined;
 const results=[];const assert=(condition,name)=>{if(!condition)throw Error(name);results.push(name);};
 const wait=async(predicate,name)=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timeout: '+name);};
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const fmt=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
 const shift=days=>{const date=new Date();date.setDate(date.getDate()+days);return fmt(date);};
 const todayIso=fmt(new Date());const yesterdayIso=shift(-1);const tomorrowIso=shift(1);
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');
 qaOriginalSettings=structuredClone(p.settings);
 window.qaHomeAccess?.reset();
 const closeStrays=doc=>{for(const el of doc.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();};
 closeStrays(document);try{if(app.setting.popout?.win?.document)closeStrays(app.setting.popout.win.document);}catch{}
 await sleep(250);

 const daily=app.internalPlugins.getPluginById('daily-notes');if(!daily.enabled)await app.internalPlugins.enablePlugin('daily-notes');
 Object.assign(daily.instance.options,{folder:'Daily/Workbench',format:'YYYY-MM-DD',template:'Templates/Workbench'});
 p.settings.policy.excludePaths=['Notes/qa-excluded.md'];
 p.settings.featureSettings.lists=[{name:'工作',hidden:false},{name:'阅读',hidden:false},{name:'学习',hidden:false}];
 p.settings.layout={mode:'dual',splitRatio:42,boardGroup:'stage'};
 await p.save();await p.savePrefs();
 for(const stale of app.vault.getFiles().filter(file=>file.path.startsWith('Daily/Workbench/')))await app.vault.delete(stale);
 await write('Templates/Workbench.md','---\ncreated: {{date}}\ntags: [daily]\n---\n\n## 记录\n\n');
 await write('Notes/Workbench/示例笔记.md','# 合成阅读笔记\n这是独立测试资料。\n');
 await write('Daily/Workbench/2025-01-01.md','## 工作台\n### 工作\n- [ ] 核对历史接口设计 <!-- wb:id=qa-old-work -->\n');
 const fixture='---\ncreated: 2026-10-13\ntags: [daily]\n---\n\n## 工作台\n\n### 工作\n- [/] 推进工作台 2.0 视觉与交互打磨 ⏫ 📅 '+todayIso+' <!-- wb:focus --> <!-- wb:id=qa-doing -->\n  - [x] 完成温润纸墨色板 ✅ '+yesterdayIso+' <!-- wb:id=qa-doing-sub1 -->\n  - [ ] 验证看板拖拽与即时详情抽屉 <!-- wb:id=qa-doing-sub2 -->\n- [ ] 完成接口评审 <!-- wb:id=qa-work -->\n- [ ] 逾期跟进 🔺 📅 '+yesterdayIso+' <!-- wb:id=qa-overdue -->\n- [ ] 今天到期 📅 '+todayIso+' <!-- wb:id=qa-today -->\n- [ ] 看 [[Notes/Workbench/示例笔记|示例笔记]] #qa-标签 <!-- wb:id=qa-link -->\n- [ ] [[示例笔记]] ➕ 2026-10-13 <!-- wb:id=qa-wiki -->\n- [ ] 越界 [[Private/不可访问]] <!-- wb:id=qa-private -->\n- [x] 已完成任务 ✅ '+todayIso+' <!-- wb:id=qa-done -->\n- [-] 已取消任务 ❌ '+yesterdayIso+' <!-- wb:id=qa-cancelled -->\n\n### 阅读\n- [ ] 读 [并发模型入门](https://example.invalid/concurrency) 并总结 🔼 📅 '+tomorrowIso+' <!-- wb:id=qa-read -->\n  > 备注 [[Notes/Workbench/示例笔记|示例笔记]] #qa-note\n\n### 学习\n- [ ] 理解异步并发机制 <!-- wb:focus --> <!-- wb:id=qa-goal -->\n  - [x] 阅读事件循环的基础材料 ✅ 2026-10-13 <!-- wb:id=qa-step-1 -->\n  - [ ] 对比几种并发控制方式 <!-- wb:id=qa-step-2 -->\n\n### 副业\n- [ ] 副业手写任务 <!-- wb:id=qa-side -->\n- [ ] 三层目标 <!-- wb:id=qa-tree -->\n  - [ ] 三层子任务 <!-- wb:id=qa-tree-step -->\n    - [ ] 三层孙任务 <!-- wb:id=qa-tree-grand -->\n\n## 记录\n### 09:00\n合成记录保留 #复盘\n';
 await write('Daily/Workbench/2026-10-13.md',fixture);
 const todayTarget=await p.workbench.preview();
 await write(todayTarget.path,'---\ncreated: '+todayTarget.path.split('/').pop().slice(0,-3)+'\ntags: [daily]\n---\n\n## 记录\n### 09:05\n工作台升级为温润纸墨 2.0，专注记录流与任务管理双支柱。 #设计 #工作台\n\n### 10:20\n看板直接复用日记任务正本，拖拽切换待开始、进行中与已完成。 #任务管理\n');
 const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
 let view=null;const home=async()=>{await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;return view;};
 p.data.invalidate();p.workbench.resetIndex();p.records.resetIndex();
 await home();
 view.mode='dual';view.boardGroup='stage';view.taskScope={scope:'smart',smart:'all'};p.settings.taskViews={};view.taskViews.clear();view.filtersOpen={};view.pendingFocus=undefined;view.rowError=undefined;view.message='';view.stepAdd=undefined;
 await view.render();await sleep(200);
 let root=()=>view.containerEl.querySelector('.obsidian-home')||view.contentEl;
 await wait(()=>root().querySelector('.wb-tasks')&&root().querySelector('.wb-records-col'),'dual columns ready');
 assert(root().querySelector('.wb-col-records')&&root().querySelector('.wb-col-tasks'),'夹具：双栏工作台（记录＋任务）就绪');
 await wait(()=>root().querySelector('.wb-item[data-wb-id="qa-work"]'),'夹具日记已入索引');
 assert(root().querySelector('.wb-item[data-wb-id="qa-doing"].is-doing'),'夹具：进行中任务 [/] 已渲染');
 const access=window.qaHomeAccess?.summary();
 if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
 return {passed:results.length,results,access};
 }finally{qaWindow.webContents.setBackgroundThrottling(true);if(qaOriginalSettings){const plugin=app.plugins.plugins['obsidian-home'];plugin.settings=qaOriginalSettings;plugin.data.updateSettings(plugin.settings);await plugin.save();plugin.data.invalidate();}}
})().catch(error=>({error:error.message,stack:error.stack}))

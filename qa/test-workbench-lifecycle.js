(async()=>{
 const expected=globalThis.qaExpectedVault||'D:/notes/codex-home-qa';
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench||!p?.records)throw Error('Workbench build not loaded');
 const results=[];const assert=(value,name)=>{if(!value)throw Error(name);results.push(name);};
 const wait=async(predicate,name)=>{for(let i=0;i<100;i++){if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('Timeout: '+name);};
 const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf(leaf,{focus:false});return leaf;};
 const input=(el,text)=>{if(!el)throw Error('Input unavailable');el.value=text;el.dispatchEvent(new Event('input',{bubbles:true}));};
 const original=structuredClone(p.settings);const daily=app.internalPlugins.getPluginById('daily-notes');
 const originalDaily=structuredClone(daily.instance.options);const originalSnapshot=p.records.snapshot;const originalWrite=app.vault.adapter.write.bind(app.vault.adapter);
 const path='Daily/Workbench/2098-12-29.md';let existed=false;let previous='';let fixtureReady=false;
 let release;let pending;let queued;let observer;let view;let active=0;let peak=0;let completed=0;
 const readPrefs=async()=>JSON.parse(await app.vault.adapter.read(app.vault.configDir+'/plugins/obsidian-home/view-state.json'));
 try{
  const file=app.vault.getAbstractFileByPath(path);existed=!!file;if(file)previous=await app.vault.read(file);
  for(const folder of ['Daily','Daily/Workbench'])if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);
  const fixture='## 工作台\n\n### 工作\n- [ ] QA 生命周期任务 <!-- wb:id=qa-lifecycle-task -->\n\n## 记录\n### 09:00\nQA 生命周期记录\n';
  if(file)await app.vault.modify(file,fixture);else await app.vault.create(path,fixture);fixtureReady=true;
  Object.assign(daily.instance.options,{folder:'Daily/Workbench',format:'YYYY-MM-DD'});
  
  const work=p.settings.featureSettings.lists.find(list=>list.name==='工作');if(work)work.hidden=false;else p.settings.featureSettings.lists.unshift({name:'工作',hidden:false});
  p.settings.taskViews={};p.settings.recordView={text:'',range:'all',limit:20};await p.save();
  p.data.invalidate(path);p.workbench.resetIndex();p.records.resetIndex();
  let leaf=await qaHome();view=leaf.view;view.taskScope={scope:'list',list:'工作'};view.taskViews.clear();view.recordText='';view.recordRange='all';view.recordLimit=20;await view.render();
  view.contentEl.querySelector('[data-wb-focus="preset-write"]').click();await view.render();
  assert(view.contentEl.querySelector('.wb-pane[data-wb-mod="records"]')&&view.contentEl.querySelector('.wb-pane[data-wb-mod="tasks"]'),'写作布局包含记录与任务两屏');
  assert(view.contentEl.querySelector('.wb-item[data-wb-id="qa-lifecycle-task"]'),'关闭前真实任务行可见');
  assert([...view.contentEl.querySelectorAll('.wb-record')].some(row=>row.textContent.includes('QA 生命周期记录')),'关闭前真实记录行可见');

  let entered=false;let sourceCalls=0;
  const gate=new Promise(resolve=>{release=resolve;});
  p.records.snapshot=async function(...args){sourceCalls++;if(!entered){entered=true;await gate;}return originalSnapshot.apply(this,args);};
  app.vault.adapter.write=async function(path,...args){if(!String(path).replace(/\\/g,'/').endsWith('view-state.json'))return originalWrite(path,...args);active++;peak=Math.max(peak,active);try{await new Promise(resolve=>setTimeout(resolve,40));const result=await originalWrite(path,...args);completed++;return result;}finally{active--;}};
  input(view.contentEl.querySelector('[data-wb-focus="search"]'),'生命周期任务');
  input(view.contentEl.querySelector('[data-wb-focus="records-search"]'),'生命周期记录');
  pending=view.render();await wait(()=>entered,'来源读取进入延迟');queued=view.render();
  assert(sourceCalls===1,'旧视图已有一次读取且后续渲染仍在排队');
  const closedView=view;const closedRoot=view.contentEl;leaf.detach();
  await wait(()=>!app.workspace.getLeavesOfType('obsidian-home').includes(leaf)&&!closedRoot.isConnected,'真实页签已关闭');
  const closedHtml=closedRoot.innerHTML;let staleMutations=0;observer=new MutationObserver(changes=>{staleMutations+=changes.length;});observer.observe(closedRoot,{childList:true,subtree:true,attributes:true,characterData:true});
  await wait(async()=>{const saved=await readPrefs();return saved.taskViews?.['list:工作']?.query?.text==='生命周期任务'&&saved.recordView?.text==='生命周期记录';},'关闭时最后输入已落盘');
  const saved=await readPrefs();
  assert(saved.taskViews['list:工作'].query.text==='生命周期任务','关闭时保存任务搜索的最后输入');
  assert(saved.recordView.text==='生命周期记录','关闭时保存记录搜索的最后输入');
  await wait(()=>completed>=2&&active===0,'两屏关闭触发的真实偏好写入已完成');
  assert(peak===1,'关闭时两屏偏好写入不重叠（峰值 '+peak+'，完成 '+completed+' 次）');
  app.vault.adapter.write=originalWrite;

  leaf=await qaHome();view=leaf.view;view.taskScope={scope:'list',list:'工作'};await view.render();
  assert(view!==closedView,'重新打开创建新的工作台视图');
  assert(view.contentEl.querySelector('[data-wb-focus="search"]')?.value==='生命周期任务','重开后任务搜索偏好恢复');
  assert(view.contentEl.querySelector('[data-wb-focus="records-search"]')?.value==='生命周期记录','重开后记录搜索偏好恢复');
  assert(view.contentEl.querySelector('.wb-item[data-wb-id="qa-lifecycle-task"]'),'旧读取未完成时新视图仍可显示任务');
  const callsBeforeRelease=sourceCalls;release();await Promise.all([pending,queued]);await Promise.resolve();
  assert(sourceCalls===callsBeforeRelease,'旧读取完成后不执行已关闭视图的排队读取');
  assert(closedRoot.innerHTML===closedHtml&&staleMutations===0,'旧读取完成后不再修改已关闭视图的 DOM');
  assert(app.workspace.getLeavesOfType('obsidian-home').length===1&&app.workspace.getLeavesOfType('obsidian-home')[0].view===view,'旧请求完成不会复活旧页签或替换新视图');
  observer.disconnect();observer=undefined;p.records.snapshot=originalSnapshot;

  const check=view.contentEl.querySelector('.wb-item[data-wb-id="qa-lifecycle-task"] .wb-checkbox');check.checked=true;check.dispatchEvent(new Event('change',{bubbles:true}));
  await wait(async()=>/^- \[x\] QA 生命周期任务/m.test(await app.vault.read(app.vault.getAbstractFileByPath(path))),'重开后勾选写回日记');
  assert(/^- \[x\] QA 生命周期任务/m.test(await app.vault.read(app.vault.getAbstractFileByPath(path))),'重新打开后真实勾选仍能写回日记');
  await wait(()=>!view.contentEl.querySelector('.wb-item[data-wb-id="qa-lifecycle-task"]'),'任务离开未完成列表');
  assert(!view.contentEl.querySelector('.wb-item[data-wb-id="qa-lifecycle-task"]'),'完成任务离开未完成列表');
  view.contentEl.querySelector('[data-wb-focus="state-done"]').click();await wait(()=>view.contentEl.querySelector('.wb-item[data-wb-id="qa-lifecycle-task"] .wb-checkbox')?.checked,'完成历史显示任务');
  assert(view.contentEl.querySelector('.wb-item[data-wb-id="qa-lifecycle-task"] .wb-checkbox')?.checked,'完成历史保留勾选结果');
  const fs=require('fs');const nodePath=require('path');const output=nodePath.join(globalThis.qaCaptureRoot||nodePath.join(require('os').tmpdir(),'obsidian-home-verify'),'lifecycle');fs.mkdirSync(output,{recursive:true});
  const screenshot=nodePath.join(output,'reopened.png');fs.writeFileSync(screenshot,(await require('@electron/remote').getCurrentWindow().webContents.capturePage()).toPNG());
  assert(fs.statSync(screenshot).size>0,'重开后的两屏截图已留证');
  const access=window.qaHomeAccess?.summary();if(access){assert(access.blocked===0,'生命周期旅程没有禁止访问');assert(access.broadEnumeration===0,'生命周期旅程没有全库枚举');}
  return {passed:results.length,results,access};
 }finally{
  app.vault.adapter.write=originalWrite;
  observer?.disconnect();p.records.snapshot=originalSnapshot;release?.();await Promise.allSettled([pending,queued].filter(Boolean));
  if(fixtureReady){const file=app.vault.getAbstractFileByPath(path);if(file){if(existed)await app.vault.modify(file,previous);else await app.vault.delete(file);}}
  Object.assign(daily.instance.options,originalDaily);p.settings=original;await p.save();p.data.invalidate(path);p.workbench.resetIndex();p.records.resetIndex();
  const leaf=await qaHome();view=leaf.view;view.recordText=original.recordView?.text||'';view.recordRange=original.recordView?.range||'all';view.recordLimit=original.recordView?.limit||20;view.taskScope={scope:'list',list:'工作'};view.taskViews.clear();await view.render();
  view.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await view.render();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

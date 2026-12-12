(async()=>{
 if(!globalThis.qaExpectedVault||app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 const pluginId='daily-workbench';
 const studioType='daily-workbench-record-studio';
 const fs=require('fs');
 const dir=app.vault.configDir+'/plugins/'+pluginId;
 const dataPath=dir+'/data.json';
 const viewPath=dir+'/view-state.json';
 const adapter=app.vault.adapter;
 const results=[];
 const assert=(ok,name)=>{if(!ok)throw Error(name);results.push(name);};
 const wait=async(test,name,limit=140)=>{
  for(let i=0;i<limit;i++){
   const value=await test();
   if(value)return value;
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw Error('Timeout: '+name);
 };
 const inputText=(el,text)=>{
  el.focus();
  el.textContent=text;
  const node=el.firstChild||el;
  document.getSelection().setBaseAndExtent(node,text.length,node,text.length);
  el.dispatchEvent(new Event('input',{bubbles:true}));
 };
 const press=(el,key,extra={})=>el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}));
 const readPlugin=()=>{
  const plugin=app.plugins.plugins[pluginId];
  if(!plugin?.records)throw Error('Workbench plugin not ready');
  return plugin;
 };
 const captureShot=async name=>{
  if(!globalThis.qaCaptureRoot)return;
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  await new Promise(resolve=>setTimeout(resolve,80));
  fs.mkdirSync(globalThis.qaCaptureRoot,{recursive:true});
  const png=(await require('@electron/remote').getCurrentWindow().webContents.capturePage()).toPNG();
  fs.writeFileSync(globalThis.qaCaptureRoot+'/'+name+'.png',png);
 };

 let p=readPlugin();
 const dailyTarget=await p.capture.preview('daily');
 const dailyPath=dailyTarget.path;
 const dailyBackup=await adapter.exists(dailyPath)?await adapter.read(dailyPath):null;
 const originalSettings=structuredClone(p.settings);
 const originalLayout=structuredClone(app.workspace.getLayout());
 const reveal=app.workspace.revealLeaf;
 app.workspace.revealLeaf=async()=>{};

 try{
  let home=app.workspace.getLeavesOfType(pluginId)[0];
  if(!home){home=app.workspace.getLeaf('tab');await home.setViewState({type:pluginId,active:false});}
  await home.loadIfDeferred();
  app.workspace.setActiveLeaf(home,{focus:false});
  p.setRecordPrivacy(false);
  await p.viewWriteTail;
  home.view.mode='dual';
  home.view.recordText='';
  home.view.recordRange='all';
  await home.view.render();

  const homeRoot=()=>home.view.contentEl;
  const privacyBtn=await wait(()=>homeRoot().querySelector('[data-wb-focus="record-privacy"]'),'顶栏记录隐私按钮就绪');
  const expandBtn=homeRoot().querySelector('[data-wb-focus="capture-expand"]');
  const studioEntryBtn=homeRoot().querySelector('[data-wb-focus="capture-studio"]');
  assert(!!expandBtn&&!!studioEntryBtn,'方案A：闪记框同时具备展开弹窗与独立标签页入口');

  const recordTextEl=await wait(()=>homeRoot().querySelector('.wb-col-records .wb-record-text'),'记录流条目就绪');
  const taskTitleEl=await wait(()=>homeRoot().querySelector('.wb-col-tasks .wb-item-title'),'任务列表条目就绪');

  privacyBtn.click();
  await wait(()=>homeRoot().querySelector('.wb-page.is-record-privacy'),'开启记录隐私模式');
  await p.viewWriteTail;
  assert(p.recordPrivacy===true,'点击顶栏按钮开启记录隐私模式');
  assert(privacyBtn.getAttribute('aria-pressed')==='true','隐私按钮 aria-pressed 同步为 true');
  assert(getComputedStyle(recordTextEl).filter.includes('blur'),'隐私模式下记录正文应用柔焦模糊');
  assert(getComputedStyle(taskTitleEl).filter==='none','隐私模式下任务栏完全不模糊');

  await captureShot('privacy-workbench-dual');
  const wasDark=document.body.classList.contains('theme-dark');
  document.body.classList.toggle('theme-dark',!wasDark);
  document.body.classList.toggle('theme-light',wasDark);
  await captureShot(wasDark?'privacy-workbench-dual-light':'privacy-workbench-dual-dark');
  document.body.classList.toggle('theme-dark',wasDark);
  document.body.classList.toggle('theme-light',!wasDark);

  const viewDisk=JSON.parse(await adapter.read(viewPath));
  const dataDisk=JSON.parse(await adapter.read(dataPath));
  assert(viewDisk.recordPrivacy===true,'recordPrivacy 写入本机 view-state.json');
  assert(!Object.hasOwn(dataDisk,'recordPrivacy'),'data.json 绝不包含 recordPrivacy 字段');

  privacyBtn.click();
  await wait(()=>!homeRoot().querySelector('.wb-page.is-record-privacy'),'关闭记录隐私模式');
  const captureInput=homeRoot().querySelector('[data-wb-focus="capture-input"]');
  inputText(captureInput,'QA隐私快捷键测试草稿');
  assert(document.activeElement===captureInput,'输入态下闪记框获得焦点');
  press(captureInput,'p',{altKey:true});
  await wait(()=>p.recordPrivacy===true&&homeRoot().querySelector('.wb-page.is-record-privacy'),'输入态按 Alt+P 瞬间开启隐私模式');
  assert(document.activeElement!==captureInput,'开启隐私瞬间聚焦记录框立即失焦');
  assert(getComputedStyle(captureInput).filter.includes('blur'),'失焦后的闪记草稿立即模糊');

  await p.viewWriteTail;
  await app.plugins.disablePlugin(pluginId);
  await app.plugins.enablePlugin(pluginId);
  p=readPlugin();
  home=app.workspace.getLeavesOfType(pluginId)[0];
  await home.loadIfDeferred();
  await wait(()=>home.view.contentEl.querySelector('.wb-page.is-record-privacy'),'重载后自动保持记录隐私模式');
  assert(p.recordPrivacy===true,'重载插件后从 view-state.json 恢复隐私态');

  press(home.view.contentEl,'p',{altKey:true});
  await wait(()=>p.recordPrivacy===false&&!home.view.contentEl.querySelector('.wb-page.is-record-privacy'),'Alt+P 关闭记录隐私模式');

  const cap2=await wait(()=>home.view.contentEl.querySelector('[data-wb-focus="capture-input"]'),'重载后闪记框就绪');
  inputText(cap2,'QA长文双阶流转首段');
  home.view.contentEl.querySelector('[data-wb-focus="capture-expand"]').click();
  const modal=await wait(()=>document.querySelector('.wb-longform-modal'),'一阶悬浮长文弹窗打开');
  assert(!!modal.querySelector('[data-wb-focus="fmt-heading4"]')&&!!modal.querySelector('[data-wb-focus="fmt-quote"]')&&!!modal.querySelector('[data-wb-focus="fmt-codeblock"]'),'悬浮弹窗具备四级标题、引用与代码块工具');
  assert(modal.querySelector('.wb-longform-metrics')?.textContent.includes('字'),'悬浮弹窗底栏显示字数统计');

  modal.querySelector('[data-wb-focus="fmt-heading4"]').click();
  await wait(()=>cap2.textContent.startsWith('#### '),'点击小节标题插入安全四级标题');
  await captureShot('longform-modal-upgraded');

  press(cap2,'e',{ctrlKey:true});
  await wait(()=>modal.querySelector('.wb-longform-preview:not([hidden]) h4'),'悬浮弹窗 Ctrl+E 切换实时 Markdown 预览');
  press(modal,'e',{ctrlKey:true});
  await wait(()=>modal.querySelector('.wb-longform-preview[hidden]'),'再次 Ctrl+E 返回编辑态');

  modal.querySelector('[data-wb-focus="compose-popout"]').click();
  const studioLeaf=await wait(()=>app.workspace.getLeavesOfType(studioType)[0],'从悬浮弹窗无损弹出为独立写作标签页');
  await studioLeaf.loadIfDeferred();
  app.workspace.setActiveLeaf(studioLeaf,{focus:false});
  await wait(()=>!document.querySelector('.wb-longform-modal'),'弹出标签页后悬浮弹窗自动关闭');
  assert(studioLeaf.getRoot()===app.workspace.rootSplit,'独立写作标签页位于原生主工作区而非浮层');

  const sRoot=()=>studioLeaf.view.contentEl;
  const sInput=()=>sRoot().querySelector('[data-wb-focus="studio-input"]');
  assert(sInput().textContent==='#### QA长文双阶流转首段','草稿无损迁移到独立写作标签页');
  assert(home.view.contentEl.querySelector('[data-wb-focus="capture-input"]').textContent==='','弹出后清空工作台闪记草稿避免重复');
  assert(sRoot().querySelector('[data-wb-focus="studio-mode-continuous"]').getAttribute('aria-pressed')==='true','独立写作标签页默认处于持续编辑模式');
  assert(studioLeaf.view.getDisplayText().includes('QA长文双阶流转首段'),'独立写作标签页动态推导语义标题');

  sRoot().querySelector('[data-wb-focus="studio-privacy"]').click();
  await wait(()=>sRoot().classList.contains('is-record-privacy'),'独立写作标签页同步开启隐私模式');
  assert(studioLeaf.view.getDisplayText()==='专注记录','隐私模式下写作标签页标题自动脱敏');
  sRoot().querySelector('[data-wb-focus="studio-privacy"]').click();
  await wait(()=>!sRoot().classList.contains('is-record-privacy'),'独立写作标签页关闭隐私模式');

  sRoot().querySelector('[data-wb-focus="studio-topic-add"]').click();
  const topicInput=await wait(()=>sRoot().querySelector('[data-wb-focus="studio-topic-input"]'),'打开话题锁定输入框');
  topicInput.value='#QA话题';
  press(topicInput,'Enter');
  await wait(()=>sRoot().querySelector('.wb-studio-topic-text')?.textContent==='#QA话题','锁定话题胶囊生效');
  assert(studioLeaf.view.getDisplayText()==='#QA话题','锁定话题后标签页标题优先显示话题');

  sRoot().querySelector('[data-wb-focus="studio-submit"]').click();
  await wait(()=>sRoot().querySelector('.wb-studio-badge.is-saved'),'持续编辑模式首次落盘成功');
  assert(sRoot().querySelector('[data-wb-focus="studio-submit"]').textContent==='已同步'&&sRoot().querySelector('[data-wb-focus="studio-submit"]').disabled,'落盘后正文保留在画布且按钮变为已同步');
  let dailyText=await adapter.read(dailyPath);
  assert(dailyText.includes('#### QA长文双阶流转首段'),'首次落盘写入今日日记正本');

  inputText(sInput(),'#### QA长文双阶流转首段\n\nQA持续补写第二段');
  await wait(()=>sRoot().querySelector('[data-wb-focus="studio-submit"]').textContent==='更新记录','继续打磨后主按钮切为更新记录');
  press(sInput(),'s',{ctrlKey:true});
  await wait(()=>sRoot().querySelector('[data-wb-focus="studio-submit"]').textContent==='已同步','Ctrl+S 原位更新同一条记录成功（btn='+sRoot().querySelector('[data-wb-focus="studio-submit"]')?.textContent+', fb='+sRoot().querySelector('.wb-studio-feedback')?.textContent+'）');
  dailyText=await adapter.read(dailyPath);
  const occurrences=dailyText.split('#### QA长文双阶流转首段').length-1;
  assert(occurrences===1&&dailyText.includes('QA持续补写第二段'),'原位更新日记中仍是同一条记录而非重复副本');

  sRoot().querySelector('[data-wb-focus="studio-mode-stream"]').click();
  await wait(()=>sRoot().querySelector('[data-wb-focus="studio-mode-stream"]').getAttribute('aria-pressed')==='true','切换到连续速记模式');
  sRoot().querySelector('[data-wb-focus="studio-new"]').click();
  await wait(()=>sInput().textContent==='#QA话题 ','新开一条自动预填锁定话题前缀');
  inputText(sInput(),'#QA话题 QA连续速记第一条');
  press(sInput(),'Enter',{ctrlKey:true});
  await wait(()=>sInput().textContent==='#QA话题 '&&sRoot().querySelector('[data-wb-focus="studio-log"]')?.textContent.includes('2 条'),'连续速记提交后清空回话题前缀并累计会话条数');

  sRoot().querySelector('[data-wb-focus="studio-log"]').click();
  await wait(()=>sRoot().querySelector('.wb-studio-drawer:not([hidden]) .wb-studio-log-row'),'展开本次会话已记记录抽屉');
  await captureShot('record-studio-tab');
  const studioDark=document.body.classList.contains('theme-dark');
  document.body.classList.toggle('theme-dark',!studioDark);
  document.body.classList.toggle('theme-light',studioDark);
  await captureShot(studioDark?'record-studio-tab-light':'record-studio-tab-dark');
  document.body.classList.toggle('theme-dark',studioDark);
  document.body.classList.toggle('theme-light',!studioDark);

  sRoot().querySelector('[data-wb-focus="studio-privacy"]').click();
  await wait(()=>sRoot().classList.contains('is-record-privacy'),'写作页开启隐私截图');
  await captureShot('record-studio-privacy');
  sRoot().querySelector('[data-wb-focus="studio-privacy"]').click();
  await wait(()=>!sRoot().classList.contains('is-record-privacy'),'写作页关闭隐私');

  inputText(sInput(),'#QA话题 重启恢复测试草稿');
  app.workspace.requestSaveLayout();
  await app.workspace.requestSaveLayout.run();
  const wsDisk=await adapter.read(app.vault.configDir+'/workspace.json');
  assert(wsDisk.includes(studioType)&&wsDisk.includes('重启恢复测试草稿'),'独立写作标签页草稿持久化到原生 workspace.json');

  await app.plugins.disablePlugin(pluginId);
  await app.plugins.enablePlugin(pluginId);
  p=readPlugin();
  const restoredStudio=await wait(()=>app.workspace.getLeavesOfType(studioType)[0],'插件重载后独立写作标签页保持打开不关闭');
  await restoredStudio.loadIfDeferred();
  await wait(()=>restoredStudio.view.contentEl.querySelector('[data-wb-focus="studio-input"]')?.textContent.includes('重启恢复测试草稿'),'重载后恢复写作标签页草稿');
  assert(restoredStudio.view.contentEl.querySelector('.wb-studio-topic-text')?.textContent==='#QA话题','重载后恢复锁定话题');

  return {passed:results.length,results};
 }finally{
  app.workspace.revealLeaf=reveal;
  const active=app.plugins.plugins[pluginId];
  if(active&&typeof active.setRecordPrivacy==='function'){
   active.setRecordPrivacy(false);
   await active.viewWriteTail;
  }
  for(const leaf of app.workspace.getLeavesOfType(studioType))leaf.detach();
  const file=app.vault.getAbstractFileByPath(dailyPath);
  if(dailyBackup===null){if(file)await app.vault.delete(file);}
  else if(file)await app.vault.modify(file,dailyBackup);
  if(active){
   active.data.invalidate(dailyPath);
   active.records.markDirty(dailyPath);
   active.settings=originalSettings;
   active.settings.recordPrivacy=false;
   await active.save();
   await active.savePrefs();
  }
  await app.workspace.changeLayout(originalLayout);
 }
})().catch(error=>({error:error.message,stack:error.stack}))

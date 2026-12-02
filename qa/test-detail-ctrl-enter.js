(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');const original=structuredClone(p.settings);
 const win=require('@electron/remote').getCurrentWindow();const throttle=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const results=[];const assert=(value,name)=>{if(!value)throw Error(name);results.push(name);};
 const wait=async(predicate,name)=>{for(let i=0;i<80;i++){if(predicate())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timeout: '+name)};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const realCtrlEnter=()=>{win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter',modifiers:['control']});win.webContents.sendInputEvent({type:'char',keyCode:'\r',modifiers:['control']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter',modifiers:['control']});};
 const fixture='Daily/Workbench/2026-09-30.md';
 let fixturePrevious=null;let fixtureExisted=false;let dailyPath='';let dailyPrevious='';
 const openDetail=async()=>{
  fixtureExisted=await app.vault.adapter.exists(fixture);
  if(fixtureExisted)fixturePrevious=await app.vault.adapter.read(fixture);
  await write(fixture,'## 工作台\n### 工作\n- [ ] Ctrl+Enter 原始任务 <!-- wb:id=qa-ctrlenter-row -->\n');p.data.invalidate();p.workbench.resetIndex();
  let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];
  if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}
  app.workspace.setActiveLeaf?.(leaf,{focus:false});
  const view=leaf.view;
  view.module='tasks';view.taskScope={scope:'list',list:'工作'};p.settings.taskViews={};view.taskViews.clear();view.taskView('list:工作').limit=200;view.filtersOpen={};view.pendingFocus=undefined;view.rowError=undefined;view.message='';await view.render();
  const root=view.contentEl;
  await wait(()=>root.querySelector('.wb-item[data-wb-id="qa-ctrlenter-row"]'),'fixture row');
  const row=root.querySelector('.wb-item[data-wb-id="qa-ctrlenter-row"] .wb-row');
  row.querySelector('.wb-source-button').click();await wait(()=>[...document.querySelectorAll('.menu-item')].find(item=>item.textContent.trim()==='编辑详情'),'row menu');
  [...document.querySelectorAll('.menu-item')].find(item=>item.textContent.trim()==='编辑详情').click();
  await wait(()=>document.querySelector('.wb-task-detail .wb-modal [aria-label="名称"]'),'inline detail editor');
  return view;
 };
 try{
  await openDetail();
  assert(!!document.querySelector('.wb-task-detail .wb-modal'),'屏内详情编辑器已打开');
  let nameInput=document.querySelector('.wb-task-detail .wb-modal [aria-label="名称"]');
  nameInput.focus();await new Promise(r=>setTimeout(r,120));
  const rename='Ctrl+Enter 已改名任务';
  nameInput.value=rename;nameInput.dispatchEvent(new Event('input',{bubbles:true}));
  await new Promise(r=>setTimeout(r,120));
  assert(document.querySelector('.wb-task-detail .wb-dirty')?.textContent==='有未保存的修改','修改后出现未保存标记');
  realCtrlEnter();
  let after='';
  for(let i=0;i<40;i++){after=await app.vault.adapter.read(fixture);if(after.includes(rename))break;await new Promise(r=>setTimeout(r,50));}
  assert(after.includes(rename),'真实 Ctrl+Enter 直接保存任务修改：日记已落盘新标题');
  const detailGone=!document.querySelector('.wb-task-detail .wb-modal');
  assert(detailGone,'保存后详情编辑器关闭');
  for(const el of document.querySelectorAll('.wb-task-detail [aria-label="关闭任务详情"]'))el.click();
  await new Promise(r=>setTimeout(r,250));
 }finally{
  win.webContents.setBackgroundThrottling(throttle);
  try{for(const el of document.querySelectorAll('.wb-task-detail [aria-label="关闭任务详情"], .modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();}catch{}
  try{
   if(fixtureExisted)await app.vault.adapter.write(fixture,fixturePrevious);
   else{const file=app.vault.getAbstractFileByPath(fixture);if(file)await app.vault.delete(file);}
   p.data.invalidate();p.workbench.resetIndex();
  }catch{}
 }
 try{
  win.webContents.setBackgroundThrottling(false);
  p.data.updateSettings(p.settings);
  const target=await p.workbench.preview();dailyPath=target.path;
  const dailyFile=app.vault.getAbstractFileByPath(dailyPath);dailyPrevious=dailyFile?await app.vault.adapter.read(dailyPath):'';
  p.addTaskFromCommand();
  await wait(()=>document.querySelector('.modal-container .wb-modal [aria-label="名称"]'),'添加任务弹窗');
  const title=document.querySelector('.modal-container .wb-modal [aria-label="名称"]');
  const created='Ctrl+Enter 快建任务';
  title.value=created;title.dispatchEvent(new Event('input',{bubbles:true}));
  await new Promise(r=>setTimeout(r,200));
  const submitDisabled=document.querySelector('.modal-container .wb-modal .wb-primary')?.disabled;
  assert(!submitDisabled,'填写名称后保存按钮可用');
  realCtrlEnter();
  await wait(()=>!document.querySelector('.modal-container .wb-modal'),'真实 Ctrl+Enter 提交后添加弹窗关闭');
  let snapshot;for(let i=0;i<40;i++){snapshot=await p.workbench.snapshot();if([...snapshot.byId.values()].some(row=>row.title===created))break;await new Promise(r=>setTimeout(r,50));}
  assert([...snapshot.byId.values()].some(row=>row.title===created),'真实 Ctrl+Enter 直接创建任务：清单快照出现新任务');
 }finally{
  win.webContents.setBackgroundThrottling(throttle);
  try{for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();}catch{}
  try{
   if(dailyPath){const file=app.vault.getAbstractFileByPath(dailyPath);if(file&&dailyPrevious!==null)await app.vault.modify(file,dailyPrevious.split('\n').filter(line=>!/- \[ \] Ctrl\+Enter 快建任务/.test(line)).join('\n'));}
  }catch{}
  p.settings=original;p.data.updateSettings(p.settings);p.workbench.resetIndex();
 }
 return {passed:results.length,results};
})()

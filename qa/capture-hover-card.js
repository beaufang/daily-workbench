(async()=>{
 if(!globalThis.qaExpectedVault||app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 let p=app.plugins.plugins['daily-workbench'];const settings=structuredClone(p.settings);const results=[];const shots=[];
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const assert=(ok,label)=>{if(!ok)throw Error(label);results.push(label);};
 const fs=require('fs');const path=require('path');const win=require('@electron/remote').getCurrentWindow();
 if(!globalThis.qaCaptureRoot)throw Error('Missing capture root');
 const output=path.join(globalThis.qaCaptureRoot,'hover-card');fs.mkdirSync(output,{recursive:true});
 const throttled=win.webContents.getBackgroundThrottling();
 const save=(file,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(file,buffer);return;}catch(error){if(attempt>=4)throw error;}}};
 const shot=async name=>{await pause(250);win.webContents.invalidate();await pause(500);const image=await win.webContents.capturePage();save(path.join(output,name+'.png'),image.toPNG());shots.push(name);};
 const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}await leaf.loadIfDeferred();app.workspace.setActiveLeaf(leaf,{focus:false});await leaf.view.render();return leaf.view;};
 let view;let target;let backup;
 const write=async text=>{const file=app.vault.getAbstractFileByPath(target.path);if(file)await app.vault.modify(file,text);else await app.vault.create(target.path,text);p.data.invalidate(target.path);p.workbench.markDirty(target.path);};
 const render=async()=>{await view.render();await pause(400);};
 const cardEl=()=>view.contentEl.querySelector('.wb-hover-card');
 const isOpen=()=>{const el=cardEl();return !!el&&el.classList.contains('is-open');};
 const hover=async title=>{title.dispatchEvent(new MouseEvent('mouseenter',{bubbles:false}));await pause(700);};
 const leave=async title=>{title.dispatchEvent(new MouseEvent('mouseleave',{bubbles:false}));await pause(400);};
 const rowTitle=id=>view.contentEl.querySelector('.wb-item[data-wb-id="'+id+'"] .wb-item-title');
 try{
  target=await p.workbench.preview();backup=await app.vault.adapter.exists(target.path)?await app.vault.adapter.read(target.path):null;
  win.webContents.setBackgroundThrottling(false);
  await write('## 工作台\n### 工作\n- [ ] 悬浮卡插件任务 <!-- wb:id=hover-a --> <!-- wb:created=2026-11-02T08:30:00.000Z -->\n  > 悬浮卡备注第一行\n  > 第二行备注\n  - [ ] 悬浮卡子任务 <!-- wb:id=hover-c -->\n- [ ] 悬浮卡手写任务 <!-- wb:id=hover-b -->\n');
  view=await qaHome();view.module='tasks';view.taskScope={scope:'smart',smart:'all'};view.taskViews.clear();view.collapsedSteps=new Set();await render();
  const titleA=rowTitle('hover-a');assert(titleA,'插件任务行已渲染');
  assert(!titleA.hasAttribute('aria-label')&&!titleA.hasAttribute('title'),'标题不再带 aria-label 与 title');
  const labelled=titleA.getAttribute('aria-labelledby');assert(!!labelled&&!!document.getElementById(labelled)&&document.getElementById(labelled).textContent==='任务详情：悬浮卡插件任务','可访问名走 aria-labelledby 且内容完整');
  document.querySelectorAll('.tooltip').forEach(el=>el.remove());
  await hover(titleA);
  assert(isOpen(),'悬停约半秒后悬浮卡出现');
  const card=cardEl();
  assert(card.getAttribute('aria-hidden')==='true'&&view.contentEl.contains(card),'悬浮卡挂在工作台容器且对读屏隐藏');
  const text=card.textContent;
  assert(text.includes('悬浮卡插件任务')&&text.includes('创建于 2026-11-02')&&text.includes('来源：'),'卡内含任务名、创建时间与来源');
  assert(text.includes('悬浮卡备注第一行')&&text.includes('第二行备注'),'卡内含备注全文');
  assert(card.querySelector('.wb-hover-card-source') instanceof HTMLButtonElement,'来源是可点按钮');
  const rect=card.getBoundingClientRect();
  assert(rect.width>0&&rect.left>=0&&rect.top>=0&&rect.right<=window.innerWidth&&rect.bottom<=window.innerHeight,'悬浮卡完整落在视口内');
  assert(!document.querySelector('.tooltip'),'Obsidian 原生 tooltip 未被触发');
  await shot('hover-card-plugin-task');
  card.dispatchEvent(new MouseEvent('mouseenter',{bubbles:false}));await pause(250);
  assert(isOpen(),'移入卡内保持显示');
  await leave(titleA);
  assert(!isOpen(),'离开标题后收起');
  await hover(titleA);
  assert(isOpen(),'再次悬停重新出现');
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await pause(150);
  assert(!isOpen(),'Esc 收起悬浮卡');
  const titleB=rowTitle('hover-b');assert(titleB,'手写任务行已渲染');
  await hover(titleB);
  const textB=cardEl().textContent;
  assert(textB.includes('悬浮卡手写任务')&&!textB.includes('创建于')&&textB.includes('来源：'),'手写任务的卡只有任务名与来源');
  await leave(titleB);
  const sub=view.contentEl.querySelector('.wb-subtask[data-wb-id="hover-c"] .wb-subtask-title');assert(sub,'子任务行已渲染');
  await hover(sub);
  assert(isOpen()&&cardEl().textContent.includes('悬浮卡子任务'),'子任务标题同样出悬浮卡');
  await shot('hover-card-subtask');
  await leave(sub);
  await hover(titleA);
  titleA.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));await pause(150);
  assert(!isOpen(),'点击标题时悬浮卡先收起');
  await leave(titleA);
  await hover(titleA);
  view.contentEl.dispatchEvent(new Event('scroll'));await pause(150);
  assert(!isOpen(),'滚动收起悬浮卡');
  return {passed:results.length,results,shots};
 }catch(error){return {error:String(error),stack:error.stack,results,shots};}
 finally{
  if(target&&backup!==undefined){if(backup===null){const file=app.vault.getAbstractFileByPath(target.path);if(file)await app.vault.delete(file);}else await write(backup);}
  p.settings=settings;p.data.updateSettings(settings);await p.save();p.data.invalidate();p.workbench.resetIndex();
  try{win.webContents.setBackgroundThrottling(throttled);}catch(e){}
 }
})()

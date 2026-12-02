(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const captureRoot=globalThis.qaCaptureRoot?String(globalThis.qaCaptureRoot).replace(/\/+$/,''):require('os').tmpdir()+'/obsidian-home-verify';
 const output=captureRoot+'/.scratch/obsidian-home-lists/layout';const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const dark=document.body.classList.contains('theme-dark');const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const delay=(ms=420)=>new Promise(r=>setTimeout(r,ms));const wait=async(predicate,name)=>{for(let i=0;i<90;i++){if(predicate())return;await delay(50);}throw Error('Timeout: '+name);};
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');const original=structuredClone(p.settings);
 const save=async(path,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(path,buffer);return;}catch(error){if(attempt>=4)throw error;await delay(200);}}};
 const shot=async(name,rect)=>{document.activeElement?.blur();await delay();await save(output+'/'+name+'.png',(await win.webContents.capturePage(rect)).toPNG());};
 const theme=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const fmt=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
 const shift=days=>{const date=new Date();date.setDate(date.getDate()+days);return fmt(date);};
 const day='Daily/Workbench/2026-09-18';
 const files={};
 files[day+'.md']=['## 工作台','### 工作','- [ ] QA·清单 完善任务页结构 ⏫ 📅 '+shift(1)+' <!-- wb:id=cap-work-a -->','  > 备注：[[Notes/Workbench/示例笔记|示例笔记]] #qa-capture','  - [ ] 第一步 <!-- wb:id=cap-step-1 -->','  - [ ] 第二步 <!-- wb:id=cap-step-2 -->','- [ ] QA·清单 整理实现笔记 📅 '+shift(0)+' <!-- wb:id=cap-work-b -->','- [x] QA·清单 已完成样例 ✅ '+shift(-1)+' <!-- wb:id=cap-work-c -->','- [-] QA·清单 已取消样例 ❌ '+shift(-1)+' <!-- wb:id=cap-work-d -->','### 阅读','- [ ] QA·清单 [资料：安静的任务页](<https://example.invalid/qa-lists>) <!-- wb:id=cap-read -->','### 学习','- [ ] QA·清单 理解异步机制 <!-- wb:id=cap-goal -->','  - [x] 阅读基础材料 ✅ 2026-10-13 <!-- wb:id=cap-goal-s1 -->','  - [ ] 做一个验证实验 <!-- wb:id=cap-goal-s2 -->',''].join('\n');
 const demoFiles=Object.keys(files);
 const structure=()=>{
  const root=view.contentEl;const smartRow=root.querySelector('.wb-smart-row');const listbar=root.querySelector('.wb-tabbar');const tools=root.querySelector('.wb-findrow');
  const visible=el=>!!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden';
  const picker=smartRow?.querySelector(':scope > details.wb-task-view-picker');const summary=picker?.querySelector('summary[data-wb-focus="task-view-summary"]');
  return {width:root.clientWidth,scrollWidth:root.scrollWidth,overflow:root.scrollWidth>root.clientWidth+1,bands:['wb-smart-row','wb-tabbar','wb-task-tools'].filter(name=>!!root.querySelector('.wb-tasks > .'+name)),
   smartSummary:summary?{text:summary.textContent.trim(),label:summary.getAttribute('aria-label'),visible:visible(summary),open:picker.open,width:summary.clientWidth,scrollWidth:summary.scrollWidth}:null,
   smartOptions:picker?[...picker.querySelectorAll('.wb-smart-tab')].map(el=>({text:el.textContent.trim(),selected:el.getAttribute('aria-pressed')==='true',visible:visible(el)})):[],
   listTabs:listbar?[...listbar.querySelectorAll('.wb-cat-tab')].map(el=>el.textContent.trim()).filter(text=>!text.startsWith('更多清单')):[],listPicker:!!root.querySelector('.wb-list-picker'),addInListbar:!!listbar?.querySelector('[data-wb-focus="add"]'),refreshInListbar:!!listbar?.querySelector('[data-wb-focus="refresh"]'),stateSummaryInFind:!!tools?.querySelector('.wb-state-picker > summary'),stateOptionsInFind:[...tools?.querySelectorAll('[data-wb-focus^="state-"]')||[]].map(el=>({text:el.textContent.trim(),visible:visible(el)})),filtersToggleInFind:!!tools?.querySelector('[data-wb-focus="filters-toggle"]'),rows:root.querySelectorAll('.wb-list .wb-item').length,subtaskRows:root.querySelectorAll('.wb-list .wb-subtask').length,listChips:[...root.querySelectorAll('.wb-list-chip')].map(el=>el.textContent),legacy:!!root.querySelector('.wb-legacy')};
 };
 const report={outputDir:output};let view;
 try{
  for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();await delay();
  
  await p.save();
  for(const path of demoFiles)await write(path,files[path]);
  p.workbench.resetIndex();p.data.invalidate();
const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  if(maximized)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  view.module='tasks';view.taskScope={scope:'list',list:'工作'};view.taskViews.clear();view.filtersOpen={};
  await view.render();
  view.taskView('list:工作').query={text:'QA·清单',priority:'all',date:'all',sort:'source'};
  await view.render();
  const settle=async()=>{let last=-1;for(let i=0;i<40;i++){await view.render();await delay(120);const count=view.contentEl.querySelectorAll('.wb-list .wb-item').length;if(count>0&&count===last)return count;last=count;}return view.contentEl.querySelectorAll('.wb-list .wb-item').length;};
  await wait(()=>view.contentEl.querySelector('.wb-item[data-wb-id="cap-work-a"]'),'demo row');await settle();
  view.contentEl.scrollTop=0;await shot('lists-work-light');report.workLight=structure();
  view.taskScope={scope:'smart',smart:'all'};view.taskView('smart:all').query={text:'QA·清单',priority:'all',date:'all',sort:'source'};await view.render();await settle();
  await wait(()=>view.contentEl.querySelector('.wb-list-chip'),'smart chips');
  view.contentEl.scrollTop=0;await shot('lists-smart-light');report.smartLight=structure();
  theme(true);view.taskScope={scope:'list',list:'工作'};await view.render();await settle();
  view.contentEl.scrollTop=0;await shot('lists-work-dark');report.workDark=structure();
  theme(false);
  view.contentEl.style.width='390px';view.contentEl.style.flex='none';await delay(400);
  const bounds=view.contentEl.getBoundingClientRect();
  await save(output+'/lists-work-narrow.png',(await win.webContents.capturePage({x:Math.floor(bounds.x),y:Math.floor(bounds.y),width:Math.floor(bounds.width),height:Math.floor(bounds.height)})).toPNG());report.narrow=structure();
  view.contentEl.style.removeProperty('width');view.contentEl.style.removeProperty('flex');await delay(300);
  fs.writeFileSync(output+'/layout.json',JSON.stringify(report,null,2));return report;
 }finally{
  for(const el of document.querySelectorAll('.modal-container .modal-header-button, .modal-container .modal-close-button'))el.click();
  const cur=app.plugins.plugins['obsidian-home'];
  if(cur){cur.settings=original;await cur.save();}
  for(const path of demoFiles){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  p.workbench.resetIndex();p.data.invalidate();
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;
  if(current){current.contentEl.style.removeProperty('width');current.contentEl.style.removeProperty('flex');current.module='records';current.taskScope={scope:'list',list:'工作'};current.taskViews.clear();current.filtersOpen={};await current.render();}
  theme(dark);win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttled);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

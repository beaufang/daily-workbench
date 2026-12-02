(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const captureRoot=globalThis.qaCaptureRoot?String(globalThis.qaCaptureRoot).replace(/\/+$/,''):require('os').tmpdir()+'/obsidian-home-verify';
 const output=captureRoot+'/.scratch/obsidian-home-subtasks/layout';const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const dark=document.body.classList.contains('theme-dark');const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const delay=(ms=420)=>new Promise(r=>setTimeout(r,ms));const wait=async(predicate,name)=>{for(let i=0;i<90;i++){if(predicate())return;await delay(50);}throw Error('Timeout: '+name);};
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');const original=structuredClone(p.settings);
 const save=async(path,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(path,buffer);return;}catch(error){if(attempt>=4)throw error;await delay(200);}}};
 const viewRect=()=>{const b=view.contentEl.getBoundingClientRect();return {x:Math.floor(b.x),y:Math.floor(b.y),width:Math.floor(b.width),height:Math.floor(b.height)};};
 const stable=async()=>{for(let i=0;i<50;i++){const canvas=view.contentEl.querySelector('.wb-canvas');const pane=canvas?.querySelector('.wb-pane');const ok=document.visibilityState==='visible'&&!view.renderQueued&&canvas&&canvas.getBoundingClientRect().height>100&&pane&&pane.getBoundingClientRect().height>100;if(ok)return true;await new Promise(r=>setTimeout(r,100));}return false;};
 const shot=async(name)=>{document.activeElement?.blur();win.webContents.sendInputEvent({type:'mouseMove',x:8,y:8});await stable();await new Promise(r=>setTimeout(r,900));win.webContents.invalidate();await new Promise(r=>setTimeout(r,250));await save(output+'/'+name+'.png',(await win.webContents.capturePage(viewRect())).toPNG());};
 const shotKeep=async(name)=>{win.webContents.sendInputEvent({type:'mouseMove',x:8,y:8});await stable();await new Promise(r=>setTimeout(r,900));win.webContents.invalidate();await new Promise(r=>setTimeout(r,250));await save(output+'/'+name+'.png',(await win.webContents.capturePage(viewRect())).toPNG());};
 const theme=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const fmt=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
 const shift=days=>{const date=new Date();date.setDate(date.getDate()+days);return fmt(date);};
 const day='Daily/Workbench/2026-09-16';
 const files={};
 files[day+'.md']=['## 工作台','### 工作','- [ ] QA·步骤 完善任务页结构 ⏫ 📅 '+shift(1)+' <!-- wb:id=cap-step-work -->','  > 备注：[[Notes/Workbench/示例笔记|示例笔记]] #qa-step','  - [ ] 第一步 <!-- wb:id=cap-step-s1 -->','  - [ ] 第二步 <!-- wb:id=cap-step-s2 -->','- [ ] QA·步骤 整理实现笔记 📅 '+shift(0)+' <!-- wb:id=cap-step-b -->','- [x] QA·步骤 已完成样例 ✅ '+shift(-1)+' <!-- wb:id=cap-step-c -->','- [-] QA·步骤 已取消样例 ❌ '+shift(-1)+' <!-- wb:id=cap-step-d -->',''].join('\n');
 const demoFiles=Object.keys(files);
 const structure=()=>{const root=view.contentEl;const item=id=>root.querySelector('.wb-item[data-wb-id="'+id+'"]');const kbd=root.querySelector('.wb-step-kbd');const opacity=id=>{const el=item(id)?.querySelector('.wb-step-entry');return el?getComputedStyle(el).opacity:null;};const rect=sel=>{const el=root.querySelector(sel);const b=el?.getBoundingClientRect();return b?Math.round(b.height):null;};const pane=root.querySelector('.wb-pane');return {width:root.clientWidth,scrollWidth:root.scrollWidth,overflow:root.scrollWidth>root.clientWidth+1,rootH:rect('.home-workbench')??Math.round(root.getBoundingClientRect().height),canvasH:rect('.wb-canvas'),paneH:rect('.wb-pane'),paneW:pane?Math.round(pane.getBoundingClientRect().width):null,rootDisplay:getComputedStyle(root).display,rootVis:document.visibilityState,entries:[...root.querySelectorAll('.wb-step-entry')].length,entryOnTaskWithSteps:!!item('cap-step-work')?.querySelector('.wb-step-entry'),entryOnTaskWithoutSteps:!!item('cap-step-b')?.querySelector('.wb-step-entry'),entryOnDone:!!item('cap-step-c')?.querySelector('.wb-step-entry'),entryOnCancelled:!!item('cap-step-d')?.querySelector('.wb-step-entry'),entryOpacity:opacity('cap-step-work'),inputOpen:!!root.querySelector('.wb-step-input'),kbdVisible:!!kbd&&getComputedStyle(kbd).display!=='none',subtaskRows:root.querySelectorAll('.wb-list .wb-subtask').length,priorityShown:(()=>{const el=item('cap-step-work')?.querySelector('.wb-priority');return el?getComputedStyle(el).display!=='none':null;})(),dateLines:(()=>{const el=item('cap-step-work')?.querySelector('.wb-date-inline');if(!el||getComputedStyle(el).display==='none')return null;const range=document.createRange();range.selectNodeContents(el);return [...range.getClientRects()].length;})()};};
 const report={outputDir:output};let view;
 try{
  for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();await delay();
  
  await p.save();
  for(const path of demoFiles)await write(path,files[path]);
  p.workbench.resetIndex();p.data.invalidate();
const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  if(maximized)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  view.module='tasks';view.taskScope={scope:'list',list:'工作'};view.taskViews.clear();view.filtersOpen={};view.stepAdd=undefined;
  await view.render();
  view.taskView('list:工作').query={text:'QA·步骤',priority:'all',date:'all',sort:'source'};
  await view.render();
  const settle=async()=>{let last=-1;for(let i=0;i<40;i++){await view.render();await delay(120);const count=view.contentEl.querySelectorAll('.wb-list .wb-item').length;if(count>0&&count===last)return count;last=count;}return view.contentEl.querySelectorAll('.wb-list .wb-item').length;};
  await wait(()=>view.contentEl.querySelector('.wb-item[data-wb-id="cap-step-work"]'),'demo row');await settle();
  const recordsPane=view.contentEl.querySelector('.wb-pane[data-wb-mod="records"]');if(recordsPane)await qaShell.action(recordsPane,'close');await delay(400);await settle();await delay(300);
  view.contentEl.scrollTop=0;await shot('step-entry-hidden-light');report.entryHidden=structure();
  const setKeyboardModality=async()=>{win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});await delay(90);};
  await setKeyboardModality();
  const focusCheckbox=view.contentEl.querySelector('.wb-item[data-wb-id="cap-step-work"] .wb-checkbox');
  focusCheckbox?.focus();await delay(320);
  win.webContents.sendInputEvent({type:'mouseMove',x:8,y:8});await delay(200);
  const ringShown=focusCheckbox?getComputedStyle(focusCheckbox).outlineStyle!=='none'&&parseFloat(getComputedStyle(focusCheckbox).outlineWidth)>0:false;
  await shotKeep('step-entry-focus-light');report.entryFocused={...structure(),focusPath:'keyboard-modality+focus',ringShown,activeOutline:document.activeElement?getComputedStyle(document.activeElement).outlineStyle+' '+getComputedStyle(document.activeElement).outlineWidth:null};
  document.activeElement?.blur();await delay(320);
  view.stepAdd='cap-step-b';await view.render();await settle();
  await wait(()=>view.contentEl.querySelector('.wb-item[data-wb-id="cap-step-b"] .wb-step-input'),'inline input');
  const input=view.contentEl.querySelector('.wb-item[data-wb-id="cap-step-b"] .wb-step-input');input.value='写收尾说明';
  view.contentEl.scrollTop=0;await shot('step-input-light');report.inputLight=structure();
  view.contentEl.style.width='390px';view.contentEl.style.flex='none';await delay(400);
  const bounds=view.contentEl.getBoundingClientRect();
  await save(output+'/step-input-narrow.png',(await win.webContents.capturePage({x:Math.floor(bounds.x),y:Math.floor(bounds.y),width:Math.floor(bounds.width),height:Math.floor(bounds.height)})).toPNG());report.narrow=structure();
  view.contentEl.style.removeProperty('width');view.contentEl.style.removeProperty('flex');await delay(300);
  fs.writeFileSync(output+'/layout.json',JSON.stringify(report,null,2));return report;
 }finally{
  for(const el of document.querySelectorAll('.modal-container .modal-header-button, .modal-container .modal-close-button'))el.click();
  const cur=app.plugins.plugins['obsidian-home'];
  if(cur){cur.settings=original;await cur.save();}
  for(const path of demoFiles){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  p.workbench.resetIndex();p.data.invalidate();
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;
  if(current){current.contentEl.style.removeProperty('width');current.contentEl.style.removeProperty('flex');current.module='records';current.taskScope={scope:'list',list:'工作'};current.taskViews.clear();current.filtersOpen={};current.stepAdd=undefined;await current.render();}
  theme(dark);win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttled);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

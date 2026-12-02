(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Pause build not loaded');
 const original=structuredClone(p.settings);
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const throttle=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const results=[];const assert=(value,name)=>{if(!value)throw Error(name);results.push(name);};
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<90;i++){if(await predicate())return;await sleep(50);}throw Error('Timeout: '+name);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const read=path=>app.vault.adapter.read(path);
 const day='Daily/Workbench/2026-09-19';
 let view;
 try{
  for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();
  
  await p.save();
  await write(day+'.md',['## 工作台','### 工作','- [ ] QA 暂停任务甲 ⏫ 📅 2026-10-30 <!-- wb:id=qa-pause-work-a -->','  > 备注要保留','- [ ] QA 暂停任务乙 <!-- wb:id=qa-pause-work-b -->','- [=] QA 手写暂停 ⏸ 2026-09-17 <!-- wb:id=qa-pause-c -->',''].join('\n'));
  p.data.invalidate();p.workbench.resetIndex();
  if(maximized)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();
const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  view.module='tasks';view.taskScope={scope:'list',list:'工作'};p.settings.taskViews={};view.taskViews.clear();view.filtersOpen={};view.pendingFocus=undefined;view.rowError=undefined;view.message='';await view.render();
  const root=()=>view.contentEl;
  const rowOf=id=>root().querySelector('.wb-item[data-wb-id="'+id+'"]');
  const countOf=value=>Number(root().querySelector('[data-wb-focus="state-'+value+'"] .wb-state-count')?.textContent??'-1');
  const input=(label,value)=>{const el=root().querySelector('[aria-label="'+label+'"]');if(!el)throw Error('Missing field '+label);el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));return el;};
  const clickFocus=name=>{const selector='[data-wb-focus="'+name+'"]';let el=root().querySelector(selector);if(!el)throw Error('Missing focus '+name);const picker=el.closest('details');if(picker&&!picker.open&&!el.matches('summary'))picker.querySelector('summary').click();el=root().querySelector(selector);if(!el?.getClientRects().length||getComputedStyle(el).visibility==='hidden')throw Error('Hidden focus '+name);el.click();return el;};
  const chooseTab=async(name)=>{clickFocus(name);await wait(()=>root().querySelector('[data-wb-focus="'+name+'"]')?.getAttribute('aria-pressed')==='true','tab '+name);await sleep(150);};
  const rec=async id=>{const snapshot=await p.workbench.snapshot();return snapshot.byId.get(id);};
  const menuClick=label=>{const item=[...document.querySelectorAll('.menu-item')].find(el=>el.textContent.trim()===label);if(!item)throw Error('Missing menu item '+label);item.click();};
  const dismissMenu=async()=>{if(!document.querySelector('.menu-item'))return;document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await sleep(150);if(document.querySelector('.menu-item')){document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));await sleep(150);}};
  const openRowMenu=async id=>{await dismissMenu();const button=root().querySelector('[data-wb-focus="source-'+id+'"]');if(!button)throw Error('Missing row menu '+id);button.click();await wait(()=>document.querySelector('.menu-item'),'row menu '+id);};
  const menuMutate=async(id,label,check)=>{for(let attempt=0;attempt<3;attempt++){await openRowMenu(id);await menuClick(label);await sleep(500);if(await check())return;clickFocus('refresh');await sleep(450);}throw Error('menu mutation not reached '+id+':'+label);};
  await wait(()=>root().querySelector('[data-wb-focus="state-paused"]'),'state seg, got tabs ['+[...root().querySelectorAll('.wb-state-tab')].map(t=>t.dataset.wbFocus)+'] version '+p.manifest.version+' hasSetPaused '+(typeof p.workbench?.setPaused));
  input('搜索任务','QA 暂停任务');await wait(()=>rowOf('qa-pause-work-a')&&rowOf('qa-pause-work-b'),'fixture work rows');
  const base={active:countOf('active'),done:countOf('done'),abandoned:countOf('abandoned'),paused:countOf('paused')};
  assert([base.active,base.done,base.abandoned,base.paused].every(value=>Number.isFinite(value)&&value>=0),'四态页签存在并给出计数（未完成 / 已完成 / 已取消 / 已暂停）');
  assert(base.paused===1,'夹具中的手写暂停计入已暂停计数，甲乙仍在未完成');
  await openRowMenu('qa-pause-work-a');
  assert([...document.querySelectorAll('.menu-item')].some(el=>el.textContent.trim()==='暂停'),'未完成行菜单提供暂停');
  await dismissMenu();
  await menuMutate('qa-pause-work-a','暂停',async()=>(await rec('qa-pause-work-a'))?.state==='paused');
  assert(countOf('paused')===base.paused+1,'暂停后计入已暂停');
  assert(countOf('active')===base.active-1,'暂停后离开未完成计数');
  assert(!rowOf('qa-pause-work-a'),'已暂停条目不再混排进未完成列表');
  let diary=await read(day+'.md');
  assert(/- \[=\] QA 暂停任务甲 ⏫ 📅 2026-10-30 ⏸ \d{4}-\d{2}-\d{2} <!-- wb:id=qa-pause-work-a -->/.test(diary),'暂停写回 [=] 与 ⏸ 日期，保留优先级与截止');
  assert(diary.includes('  > 备注要保留'),'暂停保留附属备注');
  await chooseTab('state-paused');
  await wait(()=>rowOf('qa-pause-work-a'),'paused row visible');
  assert(rowOf('qa-pause-work-a').classList.contains('is-paused'),'已暂停行在第四段可见且带暂停样式');
  assert(rowOf('qa-pause-work-a').querySelector('.wb-checkbox')?.classList.contains('is-paused'),'已暂停复选框带暂停标记类');
  assert(/暂停于 \d{4}-\d{2}-\d{2}/.test(rowOf('qa-pause-work-a').querySelector('.wb-paused')?.title??''),'元信息行「暂停 <date>」徽标注明日期');
  input('搜索任务','QA');await wait(()=>rowOf('qa-pause-c'),'handwritten paused row');
  assert(rowOf('qa-pause-c').querySelector('.wb-paused')?.title==='暂停于 2026-09-17','手写 ⏸ 日期解析为暂停徽标');
  await openRowMenu('qa-pause-work-a');
  assert([...document.querySelectorAll('.menu-item')].some(el=>el.textContent.trim()==='恢复'),'已暂停行菜单提供恢复');
  assert(![...document.querySelectorAll('.menu-item')].some(el=>el.textContent.trim()==='取消'),'已暂停行菜单不提供取消（先恢复再取消）');
  await dismissMenu();
  clickFocus('check-qa-pause-work-a');
  await wait(async()=>(await rec('qa-pause-work-a'))?.state==='pending','resume via checkbox');
  await sleep(450);
  assert(countOf('paused')===base.paused&&countOf('active')===base.active,'恢复后计数回退');
  diary=await read(day+'.md');
  assert(/- \[ \] QA 暂停任务甲 ⏫ 📅 2026-10-30 <!-- wb:id=qa-pause-work-a -->/.test(diary),'恢复写回 [ ] 并清除 ⏸ 日期');
  assert(rowOf('qa-pause-c')?.classList.contains('is-paused'),'未动的手写暂停仍保持暂停样式');
  const access=window.qaHomeAccess?.summary();if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  window.qaPauseResults={passed:results.length,results,access};
  return window.qaPauseResults;
 }finally{
  await dismissMenuSafe();
  for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();
  const cur=app.plugins.plugins['obsidian-home'];
  if(cur){cur.settings=original;await cur.save();}
  const file=app.vault.getAbstractFileByPath(day+'.md');if(file)await app.vault.delete(file);
  cur?.data.invalidate();cur?.workbench.resetIndex();
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;
  if(current){current.recordText='';current.recordRange='all';current.recordLimit=20;current.recordMessage='';current.recordUndo=undefined;current.module='records';current.taskScope={scope:'list',list:'工作'};current.taskViews.clear();current.filtersOpen={};current.pendingFocus=undefined;current.rowError=undefined;current.message='';current.deletion=undefined;await current.render();}
  win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttle);
 }
 function dismissMenuSafe(){return (async()=>{if(document.querySelector('.menu-item')){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await sleep(120);if(document.querySelector('.menu-item')){document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));await sleep(120);}}})().catch(()=>{});}
})().catch(error=>({error:error.message,stack:error.stack}));

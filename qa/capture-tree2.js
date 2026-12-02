(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const root=globalThis.qaCaptureRoot?String(globalThis.qaCaptureRoot).replace(/\/+$/,''):require('os').tmpdir()+'/obsidian-home-verify';
 const output=root+'/.scratch/obsidian-home-tree/verify';const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const delay=(ms=420)=>new Promise(r=>setTimeout(r,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<140;i++){if(await predicate())return;await delay(50);}throw Error('Timeout: '+name);};
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');const original=structuredClone(p.settings);
 const save=async(path,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(path,buffer);return;}catch(error){if(attempt>=4)throw error;await delay(200);}}};
 const {modal,mbutton,closeModals}=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/qa-modal.js','utf8'));
 const write=async(target,text)=>{const parts=target.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const found=app.vault.getAbstractFileByPath(target);if(found)await app.vault.modify(found,text);else await app.vault.create(target,text);};
 const fmt=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
 const today=fmt(new Date());
 const day='Daily/Workbench/2026-12-01';
 const lines=['## 工作台','### 工作',
  '- [ ] 三层目标 ⏫ <!-- wb:id=cap-tree-root -->',
  '  - [ ] 子任务甲 📅 '+today+' <!-- wb:id=cap-tree-step -->',
  '    - [ ] 孙任务一 <!-- wb:id=cap-tree-grand-1 -->',
  '    - [ ] 孙任务二 <!-- wb:id=cap-tree-grand-2 -->',
  '  - [ ] 子任务乙 <!-- wb:id=cap-tree-step-2 -->',
  ''].join('\n');
 const report={outputDir:output,shots:[],checks:[],today};
 const ok=(label,pass,detail)=>{report.checks.push({label,pass:!!pass,detail});return !!pass;};
 let view;
 const tasks=()=>[...view.contentEl.querySelectorAll('.wb-pane')].find(el=>el.dataset.wbMod==='tasks');
 const body=()=>tasks()?.querySelector('.wb-pane-body');
 const item=id=>view.contentEl.querySelector('.wb-item[data-wb-id="'+id+'"]');
 const sub=id=>view.contentEl.querySelector('.wb-subtask[data-wb-id="'+id+'"]');
 const rec=async id=>(await p.workbench.snapshot()).byId.get(id);
 const captureWindow=async()=>{win.webContents.invalidate();await delay(420);return win.webContents.capturePage();};
 const shotWindow=async(name,cropSelector)=>{await captureWindow();const image=await captureWindow();const scale=image.getSize().width/(window.innerWidth||1);let target=image;const el=cropSelector?document.querySelector(cropSelector):null;if(el){const b=el.getBoundingClientRect();target=image.crop({x:Math.round(b.x*scale),y:Math.round(b.y*scale),width:Math.round(b.width*scale),height:Math.round(b.height*scale)});}await save(output+'/'+name+'.png',target.toPNG());win.webContents.sendInputEvent({type:'mouseMove',x:8,y:8});await delay(160);report.shots.push(name);return name;};
 const cleanup=async()=>{const file=app.vault.getAbstractFileByPath(day+'.md');if(file)await app.vault.delete(file);p.data.invalidate();p.workbench.resetIndex();};
 try{
  await closeModals();
  await p.save();
  await write(day+'.md',lines);p.workbench.resetIndex();p.data.invalidate();
  const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  view.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await delay(500);
  view.module='tasks';view.taskScope={scope:'list',list:'工作'};view.taskViews.clear();view.filtersOpen={};view.searchOpen={};view.collapsedSteps=new Set();view.stepAdd=undefined;view.selecting=undefined;view.gate=undefined;
  await view.render();await delay(600);
  const search=text=>{const input=tasks()?.querySelector('[data-wb-focus="search"]');input.value=text;input.dispatchEvent(new Event('input',{bubbles:true}));};
  search('三层');await delay(600);
  await wait(()=>item('cap-tree-root')&&sub('cap-tree-step')&&sub('cap-tree-grand-1'),'三层夹具渲染');

  sub('cap-tree-step').querySelector('.wb-subtask-title').click();
  await wait(()=>modal()&&(modal().querySelectorAll('.wb-subtask-line').length===2),'第 2 层详情');
  const lines2=[...modal().querySelectorAll('.wb-subtask-line')];
  ok('第 2 层详情打开并列出它的两个子级',lines2.length===2,lines2.map(line=>line.textContent.trim().slice(0,12)).join(' | '));
  ok('第 2 层详情的抬头恒为「子任务」（0.35 起不再随深度写孙任务）',(modal().querySelector('.wb-subtask-heading')?.textContent||'')==='子任务',modal().querySelector('.wb-subtask-heading')?.textContent);
  const wide={scrollWidth:modal().scrollWidth,clientWidth:modal().clientWidth};
  ok('三层详情默认宽度不横向溢出',wide.scrollWidth<=wide.clientWidth+1,JSON.stringify(wide));
  await shotWindow('tree2-detail-level2',null);
  modal().style.maxWidth='380px';await delay(420);
  const narrow={width:Math.round(modal().getBoundingClientRect().width),scrollWidth:modal().scrollWidth,clientWidth:modal().clientWidth,titles:[...modal().querySelectorAll('.wb-subtask-title')].map(el=>({w:Math.round(el.getBoundingClientRect().width),clipped:el.scrollWidth>el.clientWidth+2}))};
  ok('380px 窄模态不横向溢出且名称不被截断',narrow.scrollWidth<=narrow.clientWidth+1&&narrow.titles.every(entry=>entry.w>0&&!entry.clipped),JSON.stringify(narrow));
  await shotWindow('tree2-detail-level2-380',null);
  modal().style.maxWidth='';await delay(200);
  mbutton('取消')?.click();await wait(()=>!modal(),'关闭第 2 层详情');

  const rootBox=item('cap-tree-root').querySelector('.wb-checkbox');
  rootBox.click();
  await wait(()=>item('cap-tree-root')?.querySelector('.wb-gate'),'未完成后代先确认');
  ok('完成未完成后代的第 1 层先给行内确认',(item('cap-tree-root').querySelector('.wb-gate')?.textContent||'').includes('未完成'),item('cap-tree-root').querySelector('.wb-gate')?.textContent);
  item('cap-tree-root').querySelector('[data-wb-focus="gate-confirm-cap-tree-root"]').click();
  await wait(async()=>(await rec('cap-tree-root'))?.state==='done','第 1 层完成');
  await delay(600);
  view.contentEl.querySelector('[data-wb-focus="state-done"]').click();await delay(600);
  await wait(()=>item('cap-tree-root')&&sub('cap-tree-step'),'已完成段里的三层树');
  ok('已完成祖先不再禁用后代复选框',!sub('cap-tree-step').querySelector('.wb-checkbox').disabled,null);
  ok('已完成祖先不给后代行内「＋」入口',!sub('cap-tree-step').querySelector('[data-wb-focus="step-add-entry-cap-tree-step"]'),null);
  ok('已完成祖先的后代菜单仍在（状态与字段可用）',!sub('cap-tree-step').querySelector('[data-wb-focus="source-cap-tree-step"]').disabled,null);
  await shotWindow('tree2-structure-lock','.wb-pane[data-wb-mod="tasks"]');
  const menuButton=sub('cap-tree-step').querySelector('[data-wb-focus="source-cap-tree-step"]');menuButton.click();
  await wait(()=>document.querySelector('.menu-item'),'后代行菜单');
  const structural=[...document.querySelectorAll('.menu-item')].filter(el=>/添加子任务|删除/.test(el.textContent));
  ok('结构项在菜单里禁用并写明「先重新打开上层的 <名称>」',structural.length>=1&&structural.every(el=>el.classList.contains('is-disabled')&&el.textContent.includes('先重新打开上层的 三层目标')),structural.map(el=>el.textContent.trim()).join(' | '));
  await shotWindow('tree2-menu-reason',null);
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await delay(250);
  const diaryNow=await p.data.read(day+'.md');
  ok('完成第 1 层只改这一行，后代正文逐字节不变',diaryNow.includes('  - [ ] 子任务甲 📅 '+today+' <!-- wb:id=cap-tree-step -->')&&diaryNow.includes('    - [ ] 孙任务一 <!-- wb:id=cap-tree-grand-1 -->')&&/^- \[x\] 三层目标 ⏫ ✅ \d{4}-\d{2}-\d{2} <!-- wb:id=cap-tree-root -->$/m.test(diaryNow),diaryNow.split('\n').slice(2,7).join(' / '));

  sub('cap-tree-step')&&item('cap-tree-root').querySelector('.wb-checkbox').click();
  await wait(async()=>(await rec('cap-tree-root'))?.state==='pending','第 1 层重新打开');
  await delay(400);
  report.passed=report.checks.filter(entry=>entry.pass).length;report.total=report.checks.length;
  await cleanup();
  await save(output+'/tree2.json',Buffer.from(JSON.stringify(report,null,1)));
  window.qaTree2Result=report;return report;
 }catch(error){
  report.error=String(error?.message||error);report.stack=String(error?.stack||'');
  try{await cleanup();}catch{}
  try{await save(output+'/tree2.json',Buffer.from(JSON.stringify(report,null,1)));}catch{}
  return report;
 }finally{win.webContents.setBackgroundThrottling(throttled);}
})();

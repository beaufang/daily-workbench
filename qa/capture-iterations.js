(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const output=(globalThis.qaCaptureRoot||require('os').tmpdir()+'/obsidian-home-verify')+'/.scratch/obsidian-home-redesign/requirements';const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const dark=document.body.classList.contains('theme-dark');const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const delay=(ms=420)=>new Promise(r=>setTimeout(r,ms));const p=app.plugins.plugins['obsidian-home'];const original=structuredClone(p.settings);
 const shot=async(name,rect)=>{document.activeElement?.blur();await delay();fs.writeFileSync(output+'/'+name+'.png',(await win.webContents.capturePage(rect)).toPNG());};
 const theme=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const fixture=lines=>'---\n'+lines.join('\n')+'\n---\n## 需求文档\n\n## 变更记录\n\n## 记录\n\n## 其他\n';
 const folder='Work/需求迭代';const demoFiles=[];
 const demo=[
  ['示例项目 v2.6 移动端注册流程与首次使用体验优化.md',['转测日期: 2026-10-22','上线日期: 2026-10-26','状态:','  - 待开始']],
  ['示例项目 v2.5 迭代.md',['转测日期: 2026-10-08','上线日期: 2026-10-12','状态:','  - 进行中']],
  ['示例项目 v2.4 迭代.md',['转测日期: 2026-10-01','上线日期: 2026-10-05','状态:','  - 进行中']],
  ['示例项目 v2.3 迭代.md',['转测日期: 2024-09-17','上线日期: 2024-09-22','状态:','  - 已完成']],
  ['示例项目 v2.2 迭代.md',['转测日期: 2024-09-03','上线日期: 2024-09-07','状态:','  - 已完成']],
  ['示例项目 v2.1 迭代.md',['转测日期:','上线日期:','状态:']]
 ];
 let view;
 const layout=()=>{const root=view.contentEl;const page=root.querySelector('.wb-page');return {width:root.clientWidth,scrollWidth:root.scrollWidth,overflow:root.scrollWidth>root.clientWidth+1,pageWidth:page.getBoundingClientRect().width,columns:root.querySelectorAll('.wb-col').length,cards:root.querySelectorAll('.wb-iter-card').length,background:getComputedStyle(root).backgroundColor};};
 try{
  for(const b of document.querySelectorAll('.wb-modal button'))if(b.textContent.trim()==='取消')b.click();await delay();
  
  await p.save();
  for(const [name,lines] of demo){const path=folder+'/'+name;await write(path,fixture(['categories:','  - "[[需求迭代]]"',...lines]));demoFiles.push(path);}
  p.data.invalidate();
  const until=async(predicate,name)=>{for(let i=0;i<90;i++){if(await predicate())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timeout: '+name);};
  await until(async()=>(await p.iterations.snapshot()).items.length===demo.length,'fixtures indexed');
const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  if(maximized)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  view.module='requirements';view.iterationView='board';view.iterationText='';view.iterationFilter='all';view.iterationMessage='';view.iterationError='';view.iterationPatch.clear();await view.render();await delay(520);
  view.contentEl.scrollTop=0;await shot('requirements-board-light');const report={board:layout(),checks:[]};
  const card=view.contentEl.querySelector('[data-wb-iteration="'+folder+'/'+demo[0][0]+'"]');
  const cardBox=card.getBoundingClientRect(),title=card.querySelector('.wb-iter-title'),titleBox=title.getBoundingClientRect(),menuBox=card.querySelector('.wb-iter-menu').getBoundingClientRect();
  const textRange=document.createRange();textRange.selectNodeContents(title);
  const lines=[...textRange.getClientRects()],dates=[...card.querySelectorAll('.wb-iter-meta-value')].map(el=>el.getBoundingClientRect());
  report.board.cardWidth=cardBox.width;report.board.titleLines=lines.length;
  const titleFits=lines.length>1&&lines.every(line=>line.left>=cardBox.left-1&&line.right<=cardBox.right+1&&line.bottom<=titleBox.bottom+1&&(line.right<=menuBox.left+1||line.top>=menuBox.bottom-1));
  report.checks.push({label:'多列看板长标题换行，并完整避开菜单',pass:titleFits});
  report.checks.push({label:'转测和上线日期均可见，完整落在卡片内',pass:dates.length===2&&dates.every(date=>date.width>0&&date.height>0&&date.left>=cardBox.left-1&&date.right<=cardBox.right+1)});
  await view.contentEl.querySelector('[data-wb-focus="req-view-schedule"]').click();await delay(460);await shot('requirements-schedule-light');
  await view.contentEl.querySelector('[data-wb-focus="req-view-archive"]').click();await delay(460);await shot('requirements-archive-light');
  await view.contentEl.querySelector('[data-wb-focus="req-view-board"]').click();await delay(460);
  theme(true);await shot('requirements-board-dark');theme(false);await delay(320);
  const menu=view.contentEl.querySelector('.wb-iter-menu');if(menu){menu.click();await delay(420);await shot('requirements-menu');document.body.click();await delay(240);}
  const source=view.contentEl.querySelector('.wb-iter-card');const column=[...view.contentEl.querySelectorAll('.wb-col')].find(el=>el.dataset.wbStatus==='已完成');
  if(source&&column){const data=new DataTransfer();source.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:data}));column.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:data}));await delay(360);await shot('requirements-drag');source.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:data}));await delay(240);}
  view.contentEl.style.width='390px';view.contentEl.style.flex='none';await delay();const bounds=view.contentEl.getBoundingClientRect();
  fs.writeFileSync(output+'/requirements-narrow-board.png',(await win.webContents.capturePage({x:Math.floor(bounds.x),y:Math.floor(bounds.y),width:Math.floor(bounds.width),height:Math.floor(bounds.height)})).toPNG());report.narrow=layout();
  await view.contentEl.querySelector('[data-wb-focus="req-view-schedule"]').click();await delay(420);fs.writeFileSync(output+'/requirements-narrow-schedule.png',(await win.webContents.capturePage({x:Math.floor(bounds.x),y:Math.floor(bounds.y),width:Math.floor(bounds.width),height:Math.floor(bounds.height)})).toPNG());
  view.contentEl.style.removeProperty('width');view.contentEl.style.removeProperty('flex');await delay();
  fs.writeFileSync(output+'/layout.json',JSON.stringify(report,null,2));return report;
 }finally{
  for(const el of document.querySelectorAll('.modal-container .modal-header-button, .modal-container .modal-close-button'))el.click();
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;if(current){current.contentEl.style.removeProperty('width');current.contentEl.style.removeProperty('flex');current.iterationView='board';current.iterationText='';current.iterationFilter='all';}
  p.settings=original;await p.save();
  for(const path of demoFiles){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  const folderFile=app.vault.getAbstractFileByPath(folder);if(folderFile)await app.vault.delete(folderFile,true).catch(()=>{});
  p.data.invalidate();theme(dark);win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttled);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

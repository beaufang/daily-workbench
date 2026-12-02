(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const output=(globalThis.qaCaptureRoot||require('os').tmpdir()+'/obsidian-home-verify')+'/.scratch/obsidian-home-split/layout';const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const dark=document.body.classList.contains('theme-dark');const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const delay=(ms=420)=>new Promise(r=>setTimeout(r,ms));const p=app.plugins.plugins['obsidian-home'];const original=structuredClone(p.settings);
 const save=async(path,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(path,buffer);return;}catch(error){if(attempt>=4)throw error;await delay(200);}}};
 const shot=async(name,rect)=>{document.activeElement?.blur();await delay();await save(output+'/'+name+'.png',(await win.webContents.capturePage(rect)).toPNG());};
 const viewRect=()=>{const b=view.contentEl.getBoundingClientRect();return {x:Math.floor(b.x),y:Math.floor(b.y),width:Math.floor(b.width),height:Math.floor(b.height)};};
 const shotView=async(name)=>{document.activeElement?.blur();await delay();await save(output+'/'+name+'.png',(await win.webContents.capturePage(viewRect())).toPNG());};
 const theme=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const day=(text,delta)=>{const d=new Date(text+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);};
 const report={};const demoFiles=[];const demoFolders=[];let view;
 const root=()=>view.contentEl;
 const paneOf=mod=>[...root().querySelectorAll('.wb-pane')].find(el=>el.dataset.wbMod===mod);
 const preset=async key=>{root().querySelector('[data-wb-focus="preset-'+key+'"]').click();await delay(520);};
 const layout=()=>{const panes=[...root().querySelectorAll('.wb-pane')].map(el=>({id:el.dataset.wbPane,mod:el.dataset.wbMod,w:Math.round(el.getBoundingClientRect().width),h:Math.round(el.getBoundingClientRect().height)}));return {window:win.getSize().join('x'),panes,handles:root().querySelectorAll('.wb-handle').length,preset:[...root().querySelectorAll('.wb-preset[aria-pressed="true"]')].map(b=>b.textContent).join('')||null,stacked:getComputedStyle(root().querySelector('.wb-canvas')).display==='block'};};
 try{
  for(const b of document.querySelectorAll('.wb-modal button'))if(b.textContent.trim()==='取消')b.click();await delay();
  
  await p.save();p.data.invalidate();
const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  if(maximized)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  const today=await p.workbench.preview();const todayDate=today.path.split('/').pop().replace(/\.md$/,'');
  const yesterday='Daily/Workbench/'+day(todayDate,-1)+'.md';
  await write(yesterday,['## 记录','','### 16:20','分屏要在工作台内部自由分配，缝由人拖定。 #设计','','### 15:40','评审聊到：字段命名要和写回契约对齐。 #接口评审','','### 13:05','子任务还是列表里直接加，进详情太重。 #工作台','','### 11:40','记录是唯一正本，四屏只是四种视图。 #设计','','### 09:12','先把工作台的信息架构定下来。 #工作台',''].join('\n'));
  demoFiles.push(yesterday);
  const reqFolder='Work/需求迭代';demoFolders.push(reqFolder);
  const reqFixture=lines=>'---\n'+lines.join('\n')+'\n---\n## 需求文档\n\n## 变更记录\n\n## 记录\n\n## 其他\n';
  const reqDemo=[['示例项目 v2.6 迭代.md',['转测日期: 2026-10-22','上线日期: 2026-10-26','状态:','  - 待开始']],['示例项目 v2.5 迭代.md',['转测日期: 2026-10-08','上线日期: 2026-10-12','状态:','  - 进行中']],['示例项目 v2.4 迭代.md',['转测日期: 2026-10-12','上线日期: 2026-10-18','状态:','  - 进行中']],['示例项目 v2.3 迭代.md',['转测日期: 2026-09-17','上线日期: 2026-09-22','状态:','  - 已完成']]];
  for(const [name,lines] of reqDemo){const path=reqFolder+'/'+name;await write(path,reqFixture(['categories:','  - "[[需求迭代]]"',...lines]));demoFiles.push(path);}
  const courseName='工作台设计（示例）';demoFolders.push('Learning/'+courseName);
  await write('Learning/'+courseName+'/'+courseName+'-课程目录.md','---\ncourse: '+courseName+'\ntype: catalog\ncreated: 2026-10-07\n---\n# 课程目录\n\n1. [[Learning/'+courseName+'/lessons/0001-paper|01 · 纸面语言]] —— 素线分层与尺寸阶梯。\n2. [[Learning/'+courseName+'/lessons/0002-split|02 · 自由分屏]] —— 缝、交换与降级。\n');
  await write('Learning/'+courseName+'/'+courseName+'-学习记录.md','---\ncourse: '+courseName+'\ntype: record\ncreated: 2026-10-07\n---\n# '+courseName+' 学习记录\n\n## 下一次从哪里开始\n\n先读 [[Learning/'+courseName+'/lessons/0002-split|02 · 自由分屏]]，再回看纸面语言的尺寸阶梯。\n');
  await write('Learning/'+courseName+'/lessons/0001-paper.md','---\ncourse: '+courseName+'\ntype: lesson\nlesson: 1\n---\n# 纸面语言\n');
  await write('Learning/'+courseName+'/lessons/0002-split.md','---\ncourse: '+courseName+'\ntype: lesson\nlesson: 2\n---\n# 自由分屏\n');
  for(const path of ['Learning/'+courseName+'/'+courseName+'-课程目录.md','Learning/'+courseName+'/'+courseName+'-学习记录.md','Learning/'+courseName+'/lessons/0001-paper.md','Learning/'+courseName+'/lessons/0002-split.md'])demoFiles.push(path);
  p.data.invalidate();
  const until=async(predicate,name)=>{for(let i=0;i<100;i++){if(await predicate())return;await delay(50);}throw Error('Timeout: '+name);};
  await until(async()=>(await p.iterations.snapshot()).items.length>=reqDemo.length,'iterations indexed');
  await until(async()=>(await p.courses.snapshot()).items.some(row=>row.name===courseName),'course indexed');
  await preset('write');root().scrollTop=0;await shotView('split-two-light');report.two=layout();
  await qaShell.action(paneOf('tasks'),'col');await delay(520);
  await until(async()=>paneOf('requirements'),'requirements pane');await shotView('split-three-light');report.three=layout();
  await preset('quad');await shotView('split-quad-light');report.quad=layout();
  theme(true);await shotView('split-quad-dark');report.quadDark=layout();theme(false);await delay(320);
  const dragSeam=async(path,dx,dy,name,reportKey)=>{const handle=[...root().querySelectorAll('.wb-handle')].find(el=>el.dataset.wbSplitPath===path);if(!handle)throw Error('No seam at '+path);const rect=handle.getBoundingClientRect();const startX=Math.round(rect.left+3),startY=Math.round(rect.top+20);const opts={bubbles:true,cancelable:true,button:0,buttons:1,pointerId:9,pointerType:'mouse',isPrimary:true};
   handle.dispatchEvent(new PointerEvent('pointerdown',{...opts,clientX:startX,clientY:startY}));
   window.dispatchEvent(new PointerEvent('pointermove',{...opts,clientX:startX+dx,clientY:startY+dy}));await delay(200);
   await shotView(name);report[reportKey]=layout();
   window.dispatchEvent(new PointerEvent('pointerup',{...opts,clientX:startX+dx,clientY:startY+dy,buttons:0}));await delay(240);};
  await dragSeam('r',-160,0,'split-drag','drag');
  await dragSeam('ra',0,120,'split-drag-v','dragV');
  await qaShell.module(paneOf('records'),'course');await delay(520);await shotView('split-swap');report.swap=layout();
  await preset('quad');win.setSize(640,1024);await delay(520);await shotView('split-narrow-stack');report.narrow=layout();
  win.setSize(1440,1024);await delay(400);
  fs.writeFileSync(output+'/layout.json',JSON.stringify(report,null,2));return report;
 }finally{
  for(const el of document.querySelectorAll('.modal-container .modal-header-button, .modal-container .modal-close-button'))el.click();app.setting.close();
  p.settings=original;await p.save();
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;if(current){current.quickOpen=false;await current.render();}
  for(const path of demoFiles){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  for(const folder of demoFolders){const entry=app.vault.getAbstractFileByPath(folder);if(entry)await app.vault.delete(entry,true).catch(()=>{});}
  p.data.invalidate();theme(dark);win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttled);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

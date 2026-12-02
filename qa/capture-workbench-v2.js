(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const fs=require('fs');const path=require('path');
 const qaWindow=require('@electron/remote').getCurrentWindow();
 const wasMax=qaWindow.isMaximized();
 const origBounds=qaWindow.getBounds();
 const outDir=globalThis.qaCaptureRoot||path.join(require('os').tmpdir(),'obsidian-home-v2-shots');
 fs.mkdirSync(outDir,{recursive:true});
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async(pred,name,tries=80)=>{for(let i=0;i<tries;i++){if(pred())return;await sleep(50);}throw Error('Timeout: '+name);};
 const snap=async name=>{await sleep(260);const img=await qaWindow.webContents.capturePage();const file=path.join(outDir,name+'.png');fs.writeFileSync(file,img.toPNG());return file;};
 const setTheme=async dark=>{document.body.classList.toggle('theme-dark',dark);document.body.classList.toggle('theme-light',!dark);await sleep(200);};
 const savedDark=document.body.classList.contains('theme-dark');
 const files=[];
 try{
  if(wasMax)qaWindow.unmaximize();
  qaWindow.setBounds({x:origBounds.x,y:origBounds.y,width:1400,height:880});await sleep(250);
  let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];
  if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:true});}
  app.workspace.setActiveLeaf?.(leaf,{focus:true});
  const view=leaf.view;const root=()=>view.contentEl;

  await setTheme(false);
  view.mode='dual';view.boardGroup='stage';view.taskScope={scope:'smart',smart:'focus'};
  await view.render();await wait(()=>root().querySelector('.wb-col-records')&&root().querySelector('.wb-col-tasks'),'light dual');
  files.push(await snap('v2-light-dual'));

  root().querySelector('.wb-daily-more')?.click();
  await wait(()=>root().querySelector('.wb-daily-popup'),'daily picker light');
  files.push(await snap('v2-light-daily-picker'));
  root().querySelector('.wb-daily-popup .wb-calendar-ym')?.click();
  await wait(()=>root().querySelector('.wb-daily-popup .wb-calendar-months'),'daily picker months');
  files.push(await snap('v2-light-daily-months'));
  root().querySelector('.wb-daily-more')?.click();
  await sleep(150);

  root().querySelector('[data-wb-focus="records-calendar"]')?.click();
  await wait(()=>root().querySelector('.wb-calendar-popup'),'calendar');
  files.push(await snap('v2-light-calendar'));
  root().querySelector('[data-wb-focus="records-calendar"]')?.click();
  await sleep(150);

  view.mode='tasks';view.taskScope={scope:'smart',smart:'board'};view.boardGroup='stage';
  await view.render();await wait(()=>root().querySelector('.wb-kanban-wrap'),'light kanban');
  root().querySelector('.wb-kcard[data-wb-id="qa-doing"] .wb-kcard-title')?.click();
  await wait(()=>root().querySelector('.wb-task-detail'),'inspector');
  files.push(await snap('v2-light-kanban-inspector'));
  root().querySelector('[data-wb-focus="detail-close"]')?.click();
  await sleep(150);

  await setTheme(true);
  view.mode='dual';view.taskScope={scope:'smart',smart:'focus'};
  await view.render();await wait(()=>root().querySelector('.wb-col-records')&&root().querySelector('.wb-col-tasks'),'dark dual');
  files.push(await snap('v2-dark-dual'));

  root().querySelector('[data-wb-focus="priority-qa-doing"]')?.click();
  await wait(()=>document.querySelectorAll('.menu-item.wb-prio-item').length===6,'priority menu dark');
  files.push(await snap('v2-dark-priority-menu'));
  document.querySelector('.menu-item.wb-prio-item.is-high')?.click();
  await sleep(150);

  root().querySelector('.wb-daily-more')?.click();
  await wait(()=>root().querySelector('.wb-daily-popup'),'daily picker dark');
  files.push(await snap('v2-dark-daily-picker'));
  root().querySelector('.wb-daily-more')?.click();
  await sleep(150);

  view.mode='tasks';view.taskScope={scope:'smart',smart:'board'};view.boardGroup='priority';
  await view.render();await wait(()=>root().querySelector('.wb-kanban-wrap[data-wb-board-group="priority"]'),'dark kanban priority');
  files.push(await snap('v2-dark-kanban-priority'));

  await setTheme(false);
  view.mode='dual';view.taskScope={scope:'smart',smart:'focus'};
  qaWindow.setBounds({x:origBounds.x,y:origBounds.y,width:820,height:860});await sleep(350);
  await view.render();await wait(()=>root().querySelector('.wb-narrow-switch'),'narrow switch');
  files.push(await snap('v2-narrow-dual'));

  return {captured:files.length,files};
 }finally{
  await setTheme(savedDark);
  qaWindow.setBounds(origBounds);
  if(wasMax)qaWindow.maximize();
 }
})().catch(error=>({error:error.message,stack:error.stack}))

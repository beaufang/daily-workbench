(async()=>{
 const type='daily-workbench-record',p=app.plugins.plugins['daily-workbench'],fs=require('fs'),win=require('@electron/remote').getCurrentWindow(),checks=[],shots=[];
 const layout=structuredClone(app.workspace.getLayout()),settings=structuredClone(p.settings),wasDark=document.body.classList.contains('theme-dark');const reveal=app.workspace.revealLeaf;app.workspace.revealLeaf=async()=>{};
 const pause=ms=>new Promise(r=>setTimeout(r,ms));const check=(label,pass)=>{checks.push({label,pass:!!pass});if(!pass)throw Error(label);};
 let side,priorStyle,attachment;const dock=app.workspace.rightSplit.containerEl;
 try{
  check('主题为与主库一致的 Minimal',app.customCss.theme==='Minimal');
  app.commands.executeCommandById('daily-workbench:open-record-sidebar');for(let n=0;n<80&&!app.workspace.getLeavesOfType(type).length;n++)await pause(50);side=app.workspace.getLeavesOfType(type)[0];await side.loadIfDeferred();app.workspace.rightSplit.expand();app.workspace.setActiveLeaf(side,{focus:false});priorStyle=dock.getAttribute('style');
  await p.save();if(!app.vault.getAbstractFileByPath('Attachments'))await app.vault.createFolder('Attachments');const path='Attachments/侧栏合成附件长名称-'+Date.now()+'.png';const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));attachment=await app.vault.createBinary(path,bytes.buffer);
  await side.view.setState({text:'阅读时随手记下一个想法。\n\n支持中文、**加粗**与 [[笔记关联]]。\n![['+path+']]',attachments:[path]},{history:false});
  for(const width of [340,240])for(const dark of [false,true]){
   document.body.classList.toggle('theme-dark',dark);document.body.classList.toggle('theme-light',!dark);dock.style.width=width+'px';dock.style.flexBasis=width+'px';await pause(400);
   const root=side.view.contentEl,field=root.querySelector('.wb-record-input'),submit=root.querySelector('[data-wb-focus="sidebar-submit"]');
   check(width+' '+dark+' 记录框无横向溢出',root.scrollWidth<=root.clientWidth+1);check(width+' '+dark+' 正文和提交按钮可见',field.getBoundingClientRect().width>80&&submit.getBoundingClientRect().width>30);check(width+' '+dark+' 状态文案完整换行',root.querySelector('.wb-sidebar-status').scrollWidth<=root.querySelector('.wb-sidebar-status').clientWidth+1);
   check(width+' '+dark+' 长附件名称不挤出移除按钮',root.querySelector('.wb-attachment-chip').getBoundingClientRect().right<=root.querySelector('.wb-sidebar-field').getBoundingClientRect().right+1);
   check(width+' '+dark+' 正常状态不显示重试入口',getComputedStyle(root.querySelector('.wb-text-button')).display==='none');
   fs.mkdirSync(globalThis.qaCaptureRoot,{recursive:true});const path=globalThis.qaCaptureRoot+'/record-sidebar-'+width+(dark?'-dark':'-light')+'.png';fs.writeFileSync(path,(await win.webContents.capturePage()).toPNG());shots.push(path);
  }
  return {checks,shots};
 }finally{
  app.workspace.revealLeaf=reveal;document.body.classList.toggle('theme-dark',wasDark);document.body.classList.toggle('theme-light',!wasDark);if(priorStyle===null)dock.removeAttribute('style');else if(priorStyle!==undefined)dock.setAttribute('style',priorStyle);side?.detach();if(attachment)await app.vault.delete(attachment);p.settings=settings;await p.save();await app.workspace.changeLayout(layout);
 }
})().catch(error=>({error:error.message,stack:error.stack}))

(async()=>{
 if(!globalThis.qaExpectedVault||app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['daily-workbench'],fs=require('fs'),win=require('@electron/remote').getCurrentWindow(),checks=[],shots=[];
 const settings=structuredClone(p.settings),layout=structuredClone(app.workspace.getLayout()),dark=document.body.classList.contains('theme-dark'),reveal=app.workspace.revealLeaf,bounds=win.getBounds(),maximized=win.isMaximized();
 const path='Daily/Workbench/2026-10-05.md',backup=await app.vault.adapter.exists(path)?await app.vault.adapter.read(path):null;
 const wait=async(test,name)=>{for(let n=0;n<120;n++){if(await test())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timeout: '+name);};
 const check=(label,pass)=>{checks.push({label,pass:!!pass});if(!pass)throw Error(label);};
 const dock=document.querySelector('.workspace-split.mod-right-split'),style=dock.getAttribute('style');let home,side;
 const theme=value=>{document.body.classList.toggle('theme-dark',value);document.body.classList.toggle('theme-light',!value);};
 const settle=async el=>{let previous='',stable=0;await wait(()=>{const rect=el.getBoundingClientRect(),key=[rect.x,rect.y,rect.width,rect.height].map(Math.round).join(':');stable=key===previous?stable+1:0;previous=key;return el.isConnected&&rect.width>0&&rect.height>0&&stable>=4;},'布局稳定');};
 const capture=async(el,name)=>{el.scrollIntoView({block:'nearest'});await settle(el);const rect=el.getBoundingClientRect(),file=globalThis.qaCaptureRoot+'/'+name+'.png';check(name+' 截图区域可见',rect.width>100&&rect.height>80);const shot=await win.webContents.capturePage({x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.width),height:Math.round(rect.height)}),after=el.getBoundingClientRect();check(name+' 截图期间布局不漂移',Math.abs(after.x-rect.x)<1&&Math.abs(after.width-rect.width)<1);fs.writeFileSync(file,shot.toPNG());shots.push(file);};
 app.workspace.revealLeaf=async()=>{};
 try{
  fs.mkdirSync(globalThis.qaCaptureRoot,{recursive:true});check('Minimal 主题与主库一致',app.customCss.theme==='Minimal');
  const content='## 记录\n### 09:20\nQA视觉编辑：阅读一段材料后，补充自己的理解。\n第二段：中文长正文可以持续修改，保留 **加粗**、[[笔记关联]] 和 #阅读 标签。\n';
  const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,content);else await app.vault.create(path,content);p.data.invalidate(path);p.records.markDirty(path);
  home=app.workspace.getLeavesOfType('daily-workbench')[0];await home.loadIfDeferred();home.view.recordText='QA视觉编辑';home.view.recordRange='all';await home.view.render();const row=()=>[...home.view.contentEl.querySelectorAll('.wb-record')].find(el=>el.textContent.includes('QA视觉编辑'));await wait(row,'视觉记录');
  if(maximized){win.unmaximize();await wait(()=>!win.isMaximized(),'窗口退出最大化');}
  row().querySelector('.wb-record-menu').click();
  const editItem=()=>[...document.querySelectorAll('.menu-item')].find(item=>item.textContent.trim()==='弹窗长文编辑');
  await wait(editItem,'记录编辑菜单项');editItem().click();await wait(()=>document.querySelector('.wb-record-modal'),'编辑弹窗');
  const modal=document.querySelector('.wb-record-modal'),field=modal.querySelector('.wb-record-input');
  field.textContent+='\n\n[参考材料](https://example.com/articles/productivity?source=desktop&context='+('long-reference-'.repeat(12))+')\n\n- 先整理观察，再补充判断。\n- 中文长正文和长链接均应自然换行。';field.dispatchEvent(new Event('input',{bubbles:true}));
  for(const width of [1180,500])for(const value of [false,true]){
   win.setSize(width,850);await wait(()=>{if(Math.abs(win.getBounds().width-width)<=4)return true;win.setSize(width,850);return false;},'窗口宽度 '+width);theme(value);await settle(modal);
   const expand=modal.querySelector('.wb-record-expand:not(.wb-record-popout)'),close=modal.querySelector('.modal-close-button, .modal-header-button'),title=modal.querySelector('.modal-title');
   const center=el=>{const r=el.getBoundingClientRect();return r.top+r.height/2;};
   check(width+' '+value+' 标题栏垂直居中',Math.abs(center(expand)-center(close))<1&&Math.abs(center(expand)-center(title))<2);
   check(width+' '+value+' 图标命中区一致',expand.clientWidth===32&&expand.clientHeight===32&&close.clientWidth===32&&close.clientHeight===32);
   check(width+' '+value+' 放大图标为16px',expand.querySelector('svg').getBoundingClientRect().width===16);
   check(width+' '+value+' 弹窗与长链接无横向溢出',modal.scrollWidth<=modal.clientWidth+1&&field.scrollWidth<=field.clientWidth+1);
   const hint=modal.querySelector('.wb-kbd-hint').getBoundingClientRect(),cancel=[...modal.querySelectorAll('button')].find(el=>el.textContent==='取消').getBoundingClientRect();
   check(width+' '+value+' 快捷键与操作按钮分组',hint.right<=cancel.left&&Math.abs(hint.top+hint.height/2-cancel.top-cancel.height/2)<2);
   const dirty=modal.querySelector('.wb-dirty').getBoundingClientRect();
   check(width+' '+value+' 未保存提示独占一行',dirty.height>0&&dirty.bottom<=hint.top);
   await capture(modal,'record-edit-modal-'+width+'-'+(value?'dark':'light'));
   expand.click();await wait(()=>modal.classList.contains('wb-longform-modal'),'编辑弹窗展开');await settle(modal);
   check(width+' '+value+' 展开后草稿保留',field.textContent.includes('long-reference-'));
   check(width+' '+value+' 展开后正文无横向溢出',field.scrollWidth<=field.clientWidth+1);
   await capture(modal,'record-edit-modal-expanded-'+width+'-'+(value?'dark':'light'));expand.click();await wait(()=>!modal.classList.contains('wb-longform-modal'),'编辑弹窗收起');
  }
  field.textContent=content.split('### 09:20\n')[1].trim();field.dispatchEvent(new Event('input',{bubbles:true}));[...modal.querySelectorAll('button')].find(el=>el.textContent==='取消').click();await wait(()=>!document.querySelector('.wb-record-modal'),'关闭编辑弹窗');
  win.setBounds(bounds);if(maximized&&!win.isMinimized())win.maximize();await home.view.render();await wait(row,'还原记录流');row().dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}));
  for(const value of [false,true]){theme(value);const el=home.view.contentEl.querySelector('.wb-record-editor');await settle(el);check('原位编辑无横向溢出 '+value,el.scrollWidth<=el.clientWidth+1);await capture(el,'record-inline-'+(value?'dark':'light'));}
  const cancel=[...home.view.contentEl.querySelectorAll('.wb-record-editor button')].find(el=>el.textContent==='取消');cancel.click();await wait(()=>row()?.querySelector('.wb-record-menu'),'原位关闭');row().querySelector('.wb-record-menu').click();await wait(()=>[...document.querySelectorAll('.menu-item')].some(el=>el.textContent.trim()==='在侧边栏编辑'),'侧栏菜单');[...document.querySelectorAll('.menu-item')].find(el=>el.textContent.trim()==='在侧边栏编辑').click();
  await wait(()=>app.workspace.getLeavesOfType('daily-workbench-record-editor').length,'历史侧栏');side=app.workspace.getLeavesOfType('daily-workbench-record-editor')[0];await side.loadIfDeferred();app.workspace.setActiveLeaf(side,{focus:false});app.workspace.rightSplit.expand();
  for(const width of [340,240])for(const value of [false,true]){
   dock.style.width=width+'px';dock.style.flexBasis=width+'px';theme(value);const root=side.view.contentEl;await settle(root);
   check(width+' '+value+' 侧栏无横向溢出',root.scrollWidth<=root.clientWidth+1);check(width+' '+value+' 正文自然换行',root.querySelector('.wb-record-input').scrollWidth<=root.querySelector('.wb-record-input').clientWidth+1);check(width+' '+value+' 操作和键位提示完整可见',[...root.querySelectorAll('button,.wb-kbd-hint')].filter(el=>el.getBoundingClientRect().width>0).every(el=>el.getBoundingClientRect().left>=root.getBoundingClientRect().left-1&&el.getBoundingClientRect().right<=root.getBoundingClientRect().right+1));await capture(root,'record-edit-sidebar-'+width+'-'+(value?'dark':'light'));
  }
  return {checks,shots};
 }finally{
  app.workspace.revealLeaf=reveal;side?.detach();theme(dark);win.setBounds(bounds);if(maximized&&!win.isMinimized())win.maximize();if(style===null)dock.removeAttribute('style');else dock.setAttribute('style',style);p.settings=settings;await p.save();const file=app.vault.getAbstractFileByPath(path);if(backup===null){if(file)await app.vault.delete(file);}else if(file)await app.vault.modify(file,backup);p.data.invalidate(path);p.records.markDirty(path);await app.workspace.changeLayout(layout);
 }
})().catch(error=>({error:error.message,stack:error.stack}))

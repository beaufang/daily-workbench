(async()=>{
 if(!globalThis.qaExpectedVault||app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 const id='daily-workbench',readPlugin=()=>app.plugins.plugins[id];
 let plugin=readPlugin();
 const results=[],shots=[];
 const assert=(value,label)=>{if(!value)throw Error(label);results.push(label);};
 const wait=async(test,label)=>{
  for(let attempt=0;attempt<140;attempt++){
   const value=await test();if(value)return value;
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw Error('等待超时：'+label);
 };
 const qaHome=async()=>{
  let leaf=app.workspace.getLeavesOfType(id)[0];
  if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:id,active:false});}
  await leaf.loadIfDeferred();app.workspace.setActiveLeaf(leaf,{focus:false});await leaf.view.render();return leaf;
 };
 const css=el=>el.ownerDocument.defaultView.getComputedStyle(el);
 const token=(el,key)=>css(el).getPropertyValue(key).trim();
 const readTheme=async()=>JSON.parse(await app.vault.adapter.read(app.vault.configDir+'/plugins/'+id+'/data.json')).theme;
 const changeTheme=async value=>{
  plugin.openSettings();
  const settings=()=>app.setting.activeTab?.containerEl;
  const general=await wait(()=>settings()?.querySelector('[data-wb-setting="tab-general"]'),'常规设置');
  if(general.getAttribute('aria-selected')!=='true')general.click();
  const select=()=>settings()?.querySelector('[data-wb-setting="workbench-theme"]');
  const el=await wait(()=>select()&&!select().disabled&&select(),'主题下拉框');
  el.value=value;el.dispatchEvent(new el.ownerDocument.defaultView.Event('change',{bubbles:true}));
  return {settings,select};
 };
 const closeSettings=()=>{app.setting.close();activeDocument=document;activeWindow=window;};
 const chooseTheme=async value=>{
  const {settings,select}=await changeTheme(value);
  await wait(()=>settings()?.getAttribute('aria-busy')==='false'&&select()?.value===value,'主题保存');
  assert(await readTheme()===value,'主题选择写入插件设置：'+value);
  const host=settings().ownerDocument.body;
  if(value==='obsidian')assert(token(settings(),'--interactive-accent')===token(host,'--interactive-accent'),'设置页跟随宿主强调色');
  closeSettings();
 };
 const capture=async(name,target)=>{
  if(!globalThis.qaCaptureRoot)return;
  const contents=require('@electron/remote').getCurrentWindow().webContents;
  const rect=target.getBoundingClientRect();
  const x=Math.max(0,Math.floor(rect.x)),y=Math.max(0,Math.floor(rect.y));
  const crop={x,y,width:Math.floor(Math.min(rect.width,innerWidth-x)),height:Math.floor(Math.min(rect.height,innerHeight-y))};
  contents.invalidate();await new Promise(resolve=>setTimeout(resolve,350));
  await contents.capturePage(crop);await new Promise(resolve=>setTimeout(resolve,150));
  const png=await contents.capturePage(crop);
  assert(!png.isEmpty(),'截图可见：'+name);
  const file=globalThis.qaCaptureRoot+'/'+name+'.png';
  require('fs').writeFileSync(file,png.toPNG());shots.push(file);
 };
 const original=structuredClone(plugin.settings),originalBase=app.vault.getConfig('theme');
 const {path}=await plugin.capture.preview('daily');
 const originalFile=app.vault.getFileByPath(path);
 const backup=originalFile?await app.vault.read(originalFile):null;
 const block=[
  '- [ ] QA 快速更改清单 📅 '+moment().add(2,'days').format('YYYY-MM-DD')+' <!-- wb:id=qa-theme-list -->',
  '  - [ ] QA 一同移动的子任务 <!-- wb:id=qa-theme-list-child -->',
  '    子任务备注',
 ].join('\n');
 const fixture='# QA 主题与清单\n\n## '+plugin.settings.sections.workbench+'\n\n### 工作\n\n'+block+'\n\n### 阅读\n';
 let file=originalFile,fixtureWritten=false;
 try{
  if(file)await app.vault.modify(file,fixture);else file=await app.vault.create(path,fixture);
  fixtureWritten=true;plugin.workbench.markDirty(path);
  await plugin.setTheme('builtin');
  plugin.settings.featureSettings.lists=['工作','阅读','学习','QA 隐藏'].map(name=>({name,hidden:name==='QA 隐藏'}));
  await plugin.save();
  let leaf=await qaHome();
  const root=()=>leaf.view.contentEl;
  const control=key=>root().querySelector('[data-wb-focus="'+key+'"]');
  const base=async(value,mode)=>{
   app.changeTheme(value);await wait(()=>document.body.classList.contains('theme-'+mode),'Obsidian '+mode+' 外观');
  };
  const checkPalette=label=>{
   const el=root();
   const expectedPaper=token(el,document.body.classList.contains('theme-dark')?'--background-primary':'--background-secondary');
   assert(token(el,'--wb-paper')===expectedPaper&&token(el,'--wb-ink')===token(el,'--text-normal'),'工作台继承背景与正文颜色：'+label);
   assert(token(el,'--wb-accent')===token(el,'--interactive-accent'),'工作台继承强调色：'+label);
   const fontProbe=document.createElement('span');
   fontProbe.style.fontFamily='var(--font-interface)';el.append(fontProbe);
   try{assert(css(el).fontFamily===css(fontProbe).fontFamily,'工作台继承界面字体：'+label);}finally{fontProbe.remove();}
  };
  await base('moonstone','light');
  (await wait(()=>control('smart-all'),'全部任务')).click();
  const badge=(kind='.wb-item')=>root().querySelector(kind+'[data-wb-id="qa-theme-list"] button.wb-meta-list');
  await wait(()=>badge(),'任务列表清单标签');
  assert(token(root(),'--wb-paper')==='#f6f5f0'&&token(root(),'--wb-accent')==='#4a653c','浅色内置主题保留原配色');
  const saveData=plugin.saveData;
  let attempted=false,release,otherSave;
  const gate=new Promise(resolve=>{release=resolve;});
  plugin.saveData=async function(data){
   if(!attempted&&data.theme==='obsidian'){attempted=true;await gate;throw Error('QA: theme save rejected');}
   return saveData.call(this,data);
  };
  try{
   const {settings,select}=await changeTheme('obsidian');
   await wait(()=>attempted,'主题写入已排队');
   otherSave=plugin.save();
   assert(plugin.settings.theme==='builtin'&&token(root(),'--wb-paper')==='#f6f5f0','等待写入时继续显示已保存的主题');
   release();
   await otherSave;
   await wait(()=>settings().getAttribute('aria-busy')==='false'&&select().value==='builtin','主题写入失败后还原设置项');
   assert(await readTheme()==='builtin'&&token(root(),'--wb-paper')==='#f6f5f0','并发保存与主题写入失败后保持界面和磁盘一致');
  }finally{release();plugin.saveData=saveData;await otherSave;closeSettings();}
  await chooseTheme('obsidian');checkPalette('浅色');
  await capture('theme-obsidian-light',root());
  await base('obsidian','dark');checkPalette('深色');
  await capture('theme-obsidian-dark',root());
  (await wait(()=>control('filters-toggle'),'任务筛选入口')).click();
  const popup=await wait(()=>document.querySelector('.wb-task-filter-popup:popover-open'),'任务筛选浮层');
  assert(token(popup,'--wb-accent')===token(popup,'--interactive-accent'),'分离的任务筛选浮层继承主题');
  control('filters-toggle').click();
  await wait(()=>!popup.isConnected,'关闭任务筛选浮层');
  app.commands.executeCommandById(id+':add-task');
  const modal=await wait(()=>document.querySelector('.modal .wb-modal'),'独立任务添加弹窗');
  assert(token(modal,'--wb-accent')===token(modal,'--interactive-accent'),'独立任务弹窗继承主题');
  (await wait(()=>Array.from(modal.querySelectorAll('button')).find(button=>button.textContent==='取消'),'取消添加任务')).click();
  await wait(()=>!modal.isConnected,'任务添加弹窗已关闭');
  const option=label=>Array.from(document.querySelectorAll('.menu-item')).find(item=>item.textContent.trim()===label);
  const chip=await wait(()=>badge(),'清单标签操作入口');
  assert(chip.textContent==='工作'&&chip.tabIndex===0&&chip.getAttribute('aria-haspopup')==='menu','任务清单标签是可聚焦的菜单按钮');
  chip.scrollIntoView({block:'center'});chip.click();
  await wait(()=>option('移到 阅读'),'列表标签打开清单菜单');
  assert(!option('移到 工作')&&!option('移到 QA 隐藏')&&!root().querySelector('.wb-task-detail'),'清单菜单只提供可选目标，直接操作任务');
  await capture('task-list-menu',root().querySelector('.wb-col-tasks'));
  option('移到 阅读').click();
  await wait(()=>badge()?.textContent==='阅读','列表中的清单立即更新');
  let text=await app.vault.read(file);
  assert(!text.split('### 阅读')[0].includes(block)&&text.split('### 阅读')[1]?.includes(block),'日记中的任务和子任务整块移动，保留任务 ID、截止日期与备注');
  (await wait(()=>control('smart-board'),'任务看板入口')).click();
  const cardBadge=()=>badge('.wb-kcard');
  (await wait(()=>cardBadge()?.textContent==='阅读'&&cardBadge(),'看板清单标签')).click();
  (await wait(()=>option('移到 工作'),'看板标签打开清单菜单')).click();
  await wait(()=>cardBadge()?.textContent==='工作','看板中的清单立即更新');
  text=await app.vault.read(file);
  assert(text.split('### 阅读')[0].includes(block),'看板操作也直接写回原日记');
  (await wait(()=>leaf.view.containerEl.querySelector('.wb-toast-undo'),'移动后显示撤销')).click();
  await wait(()=>cardBadge()?.textContent==='阅读','撤销后看板恢复清单');
  assert((await app.vault.read(file)).split('### 阅读')[1]?.includes(block),'撤销恢复移动前的日记位置与内容');
  await leaf.setViewState({type:'empty',active:false});
  await app.plugins.disablePlugin(id);
  assert(!document.body.classList.contains('wb-follow-obsidian'),'插件卸载时清理窗口主题标记');
  await app.plugins.enablePlugin(id);plugin=readPlugin();
  leaf=await qaHome();
  assert(plugin.settings.theme==='obsidian'&&document.body.classList.contains('wb-follow-obsidian'),'重载后恢复跟随 Obsidian');
  checkPalette('重载后');
  await chooseTheme('builtin');
  assert(token(root(),'--wb-paper')==='#191c18'&&token(root(),'--wb-accent')==='#a2c08d','切回内置主题后恢复深色原配色');
  await capture('theme-builtin-dark',root());
  return {passed:results.length,results,shots,obsidianTheme:app.customCss.theme};
 }finally{
  app.setting.close();
  app.changeTheme(originalBase);
  if(fixtureWritten){if(backup===null)await app.vault.delete(file);else await app.vault.modify(file,backup);}
  if(!readPlugin())await app.plugins.enablePlugin(id);
  plugin=readPlugin();plugin.settings=original;await plugin.setTheme(original.theme);await plugin.save();await plugin.savePrefs();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

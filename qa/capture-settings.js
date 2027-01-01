(async()=>{
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['daily-workbench'],original=structuredClone(p.settings),fs=require('fs'),path=require('path');
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),results=[],shots=[],alignments=[];
 const assert=(ok,label)=>{if(!ok)throw Error(label);results.push(label);};
 const wait=async(test,label)=>{for(let i=0;i<100;i++){if(test())return;await pause(80);}throw Error('Timeout: '+label);};
 let win,root,size,dark,doc,style;
 const output=path.join(globalThis.qaCaptureRoot,'settings');fs.mkdirSync(output,{recursive:true});
 const control=key=>root.querySelector('[data-wb-setting="'+key+'"]');
 const tabTo=async id=>{const button=()=>control('tab-'+id);await wait(()=>!!button(),'tab '+id);if(button().getAttribute('aria-selected')!=='true'){button().click();await pause(200);}await wait(()=>button().getAttribute('aria-selected')==='true','tab '+id+' active');};
 const shot=async(name,target)=>{
  if(target)(target.matches('input,textarea,select')?target.closest('.setting-item')||target:target).scrollIntoView({block:'start'});else root.scrollTop=0;
  await pause(350);win.webContents.invalidate();await win.webContents.capturePage();await pause(250);
  const rect=root.getBoundingClientRect(),bounds=win.getContentBounds();
  const crop={x:Math.max(0,Math.floor(rect.x)),y:Math.max(0,Math.floor(rect.y)),width:Math.floor(Math.min(rect.width,bounds.width-rect.x)),height:Math.floor(Math.min(rect.height,bounds.height-rect.y))};
  const img=await win.webContents.capturePage(crop);assert(!img.isEmpty()&&img.getSize().width>200,'截图可见：'+name);
  const file=path.join(output,name+'.png');fs.writeFileSync(file,img.toPNG());shots.push(file);
  if(!target){
   const left=selector=>{const el=root.querySelector(selector);if(!el)return null;const range=doc.createRange();range.selectNodeContents(el);return range.getClientRects()[0].left;};
   const edges=[':scope>.wb-settings-lead','.wb-settings-panel>.wb-settings-group .setting-item-name','.setting-item-name'].map(left).filter(edge=>edge!==null);
   const delta=Math.max(...edges)-Math.min(...edges);alignments.push({name,edges,delta});
   assert(delta<=1,'标题、说明、分组与设置项文字左边缘对齐：'+name+'（偏差 '+delta+'px）');
  }
 };
 const overflow=()=>[...root.querySelectorAll('.setting-item,.setting-item-control,.wb-settings-tabs,textarea,input,select,details,summary')].filter(el=>el.getBoundingClientRect().width>0&&el.scrollWidth>el.clientWidth+2&&!['INPUT','TEXTAREA','SELECT'].includes(el.tagName)).map(el=>el.className);
 const setPanelWidth=width=>{
  root.style.setProperty('width',width+'px','important');
  root.style.setProperty('max-width',width+'px','important');
  root.style.boxSizing='border-box';
 };
 const assertThemeLayout=(viewport,allowStack=false)=>{
  const theme=control('workbench-theme'),startup=control('startup');
  const label=el=>el.closest('.setting-item').querySelector('.setting-item-name').getBoundingClientRect();
  const themeName=label(theme),startupName=label(startup);
  const dropdown=theme.getBoundingClientRect(),toggle=startup.getBoundingClientRect();
  const centerY=rect=>rect.top+rect.height/2;
  const sameRow=Math.abs(centerY(themeName)-centerY(dropdown))<=1&&themeName.right<=dropdown.left+1;
  const stacked=themeName.bottom<=dropdown.top&&Math.abs(themeName.left-dropdown.left)<=1;
  const sameEdges=Math.abs(themeName.left-startupName.left)<=1&&Math.abs(dropdown.right-toggle.right)<=1;
  assert(dropdown.height>0&&sameEdges&&(sameRow||(allowStack&&stacked)),'主题标签和下拉框与启动项对齐：'+viewport);
 };
 try{
  app.setting.close();await p.setTheme('builtin');p.settings.recordLinks=[{name:'项目计划',path:'Notes/Workbench/示例笔记.md'}];await p.save();
  p.openSettings();await wait(()=>!!app.setting.popout?.win?.document?.querySelector('.wb-settings'),'settings popout');
  doc=app.setting.popout.win.document;win=app.setting.popout.win.electronWindow;
  await wait(()=>doc.querySelector('.wb-settings')?.getBoundingClientRect().width>200,'settings width');root=doc.querySelector('.wb-settings');
  size=win.getSize();dark=doc.body.classList.contains('theme-dark');style=root.getAttribute('style');
  doc.body.classList.remove('theme-dark');doc.body.classList.add('theme-light');win.setSize(1360,1000);await pause(400);
  const settingsStyle=()=>doc.defaultView.getComputedStyle(root);
  assert(settingsStyle().getPropertyValue('--interactive-accent').trim()==='#4a653c','浅色设置页强调色为工作台鼠尾草绿');
  assert(settingsStyle().getPropertyValue('--checkbox-color').trim()==='#4a653c','浅色设置页复选框同用鼠尾草绿');
  assert(root.scrollWidth<=root.clientWidth+2,'宽设置页无横向溢出');assert(overflow().length===0,'宽设置页控件无横向溢出：'+overflow().join(','));
  await tabTo('general');await shot('01-overview-light');assertThemeLayout('宽窗口');
  await tabTo('records');await shot('02-records-light',root.querySelector('.wb-shortcut-form'));
  await tabTo('daily');await shot('03-daily-light',root.querySelector('[data-wb-setting="excludePaths"]'));
  await tabTo('tasks');await shot('04-tasks-light');
  setPanelWidth(664);await pause(350);
  await tabTo('general');
  await shot('11-overview-compact-light');assertThemeLayout('664px 浅色');
  setPanelWidth(384);await pause(350);
  const narrow={width:root.clientWidth,scrollWidth:root.scrollWidth,overflow:overflow(),padding:doc.defaultView.getComputedStyle(root).padding,children:[...root.children].filter(el=>el.getBoundingClientRect().width).map(el=>({tag:el.tagName,cls:el.className,width:el.clientWidth,scrollWidth:el.scrollWidth,left:el.getBoundingClientRect().x-root.getBoundingClientRect().x}))};fs.writeFileSync(path.join(output,'layout.json'),JSON.stringify(narrow,null,2));
  await shot('09-overview-narrow-light');assertThemeLayout('384px 浅色',true);
  await tabTo('records');
  await shot('05-records-narrow-light',root.querySelector('.wb-shortcut-form'));
  doc.body.classList.remove('theme-light');doc.body.classList.add('theme-dark');await pause(250);
  assert(settingsStyle().getPropertyValue('--interactive-accent').trim()==='#a2c08d','深色设置页强调色为夜鼠尾草');
  assert(settingsStyle().getPropertyValue('--checkbox-color').trim()==='#a2c08d','深色设置页复选框随主题切换');
  await tabTo('daily');await shot('07-daily-narrow-dark',control('excludePaths'));
  await tabTo('general');await shot('10-overview-narrow-dark');assertThemeLayout('384px 深色',true);
  if(style===null)root.removeAttribute('style');else root.setAttribute('style',style);await pause(250);await shot('08-overview-dark');
  assert(narrow.scrollWidth<=narrow.width+2,'384px 设置页无横向溢出');assert(narrow.overflow.length===0,'384px 控件无横向溢出：'+narrow.overflow.join(','));return {passed:results.length,results,shots,alignments,theme:app.customCss?.theme||''};
 }finally{
  if(root){if(style===null)root.removeAttribute('style');else if(style!==undefined)root.setAttribute('style',style);}
  if(doc){doc.body.classList.toggle('theme-dark',dark);doc.body.classList.toggle('theme-light',!dark);}
  if(win&&size&&!win.isDestroyed()){
   win.setSize(...size);let previous='',stable=0;await wait(()=>{const next=win.getSize().join(':')+':'+doc.documentElement.clientWidth;stable=next===previous?stable+1:0;previous=next;return stable>=4;},'settings window restored');
  }
  app.setting.close();p.settings=original;await p.setTheme(original.theme);await p.save();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

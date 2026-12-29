(async mobile=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const fs=require('fs'),path=require('path');
 const win=require('@electron/remote').getCurrentWindow();
 const wc=win.webContents;
 const bounds=win.getBounds(),maximized=win.isMaximized(),throttled=win.webContents.getBackgroundThrottling();
 win.webContents.setBackgroundThrottling(false);
 const {plugin:p,assert,wait,write,cleanup,click,menu,type,home,definitions}=qa;
 const darkBefore=document.body.classList.contains('theme-dark');
 const themeBefore=app.customCss.theme||'';
 const settingsBefore={theme:p.settings.theme,longTermGoalsFolder:p.settings.longTermGoalsFolder,lastGoalPath:p.settings.lastGoalPath};
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const pictures=[];
 const geometry={capturedAt:new Date().toISOString(),devicePixelRatio:window.devicePixelRatio,states:{}};
 const modal=()=>document.querySelector('.modal-container .modal-content.wb-batch-add');
 const modalControl=name=>modal()?.querySelector('[data-wb-focus="'+name+'"]');
 const gateButton=label=>[...document.querySelectorAll('.modal-container .wb-modal .wb-modal-gate button')].find(button=>button.textContent.trim()===label);
 const setSelect=(el,value)=>{el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));};
 const setDate=(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));};
 const waitOpen=async title=>{
  await wait(()=>modal()&&modalControl('batch-add-input')&&modal().textContent.includes('写入：'),'批量添加弹窗打开并加载写入位置');
  assert(modal().closest('.modal')?.querySelector('.modal-title')?.textContent===title,'弹窗标题「'+title+'」');
  modalControl('batch-add-input').style.caretColor='transparent';
 };
 const closeBatch=async label=>{
  for(let i=0;i<4&&modal();i++){
   const abandon=gateButton('放弃修改');
   if(abandon)abandon.click();
   else modal()?.closest('.modal-container')?.querySelector('.modal-close-button,.modal-header-button')?.click();
   await sleep(220);
  }
  await wait(()=>!modal(),label);
 };
 const serialize=node=>{
  const out=[];
  for(const child of node.childNodes){
   if(child.nodeType===3){out.push({text:child.textContent});continue;}
   if(child.nodeType!==1)continue;
   const attrs={};
   for(const name of ['class','data-wb-focus','aria-label','aria-hidden','role','aria-live','type','hidden','disabled','rows','placeholder','selected'])if(child.hasAttribute(name))attrs[name]=child.getAttribute(name);
   if(child.tagName==='OPTION'||child.tagName==='SELECT'||child.tagName==='TEXTAREA'||(child.tagName==='INPUT'&&child.type!=='checkbox'&&child.type!=='radio'))attrs.value=child.value;
   if(child.tagName==='INPUT'&&(child.type==='checkbox'||child.type==='radio'))attrs.checked=child.checked;
   out.push({tag:child.tagName.toLowerCase(),attrs,text:child.children.length?undefined:(child.textContent||undefined),children:child.children.length?serialize(child):undefined});
  }
  return out;
 };
 const metricSelectors=['.wb-modal-title','.wb-batch-dest','.wb-destination-list','.wb-destination-list select','.wb-batch-dest .wb-hint','.wb-batch-dest .wb-text-button','.wb-batch-defaults','.wb-batch-defaults-grid','.wb-batch-defaults-grid .wb-field','.wb-batch-defaults-grid .wb-field select','.wb-batch-defaults-grid .wb-field input','.wb-batch-toggles','.wb-batch-toggle','.wb-batch-check','.wb-batch-input-field','.wb-batch-input-head','.wb-batch-input-head span:first-child','.wb-batch-input-tip','.wb-batch-textarea','.wb-batch-preview','.wb-batch-preview-head','.wb-batch-preview-body','.wb-batch-errors','.wb-batch-error-item','.wb-batch-tree','.wb-batch-preview-row','.wb-batch-preview-mark','.wb-batch-preview-mark .wb-icon','.wb-batch-preview-mark svg','.wb-batch-preview-title','.wb-batch-preview-meta','.wb-batch-chip','.wb-form-status','.wb-modal-actions','.wb-kbd-hint','.wb-modal-actions button','.wb-modal-gate','.wb-gate-text','.wb-modal-gate button'];
 const round=r=>({x:+r.x.toFixed(2),y:+r.y.toFixed(2),w:+r.width.toFixed(2),h:+r.height.toFixed(2)});
 const measure=()=>{
  const content=modal();if(!content)return null;
  const shell=content.closest('.modal');
  const out={shell:{rect:round(shell.getBoundingClientRect()),classes:shell.className},content:{rect:round(content.getBoundingClientRect()),classes:content.className,scrollHeight:content.scrollHeight,clientHeight:content.clientHeight},metrics:{}};
  for(const selector of metricSelectors){
   const list=[...shell.querySelectorAll(selector)];
   out.metrics[selector]=list.length?list.map(el=>{const cs=getComputedStyle(el);return {rect:round(el.getBoundingClientRect()),text:(el.textContent||'').trim().slice(0,80),fontSize:cs.fontSize,lineHeight:cs.lineHeight,fontWeight:cs.fontWeight,display:cs.display,padding:cs.padding,gap:cs.gap,height:cs.height,visibility:cs.visibility};}):null;
  }
  const status=content.querySelector('.wb-form-status');
  if(status)out.status={childNodes:status.childNodes.length,display:getComputedStyle(status).display};
  const body=content.querySelector('.wb-batch-preview-body');
  if(body)out.previewBody={childNodes:body.childNodes.length,display:getComputedStyle(body).display};
  const input=modalControl('batch-add-input');
  out.activeElement=document.activeElement===input?'batch-add-input':document.activeElement?.getAttribute('data-wb-focus')||document.activeElement?.tagName;
  out.gridColumns=getComputedStyle(content.querySelector('.wb-batch-defaults-grid')).gridTemplateColumns;
  return out;
 };
 const resize=async(width,height)=>{
  await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:0});
  await wait(()=>Math.abs(innerWidth-width)<=1&&Math.abs(innerHeight-height)<=1,'视口就绪 '+width+'×'+height+'（实际 '+innerWidth+'×'+innerHeight+'）');
 };
 const settleSheet=async()=>{
  const shell=modal().closest('.modal');
  const animations=shell.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity);
  await Promise.all(animations.map(a=>a.finished.catch(()=>{})));
  let last='',stable=0;
  await wait(()=>{
   const rect=JSON.stringify(round(shell.getBoundingClientRect()));
   stable=rect===last?stable+1:0;
   last=rect;
   return stable>=3;
  },'弹窗布局稳定');
 };
 const flatBackdrop=on=>{
  const id='qa-flat-backdrop';
  if(!on){document.getElementById(id)?.remove();return;}
  if(!document.getElementById(id)){const style=document.createElement('style');style.id=id;style.textContent='.app-container{visibility:hidden!important}';document.head.appendChild(style);}
 };
 const capture=async(name,full)=>{
  flatBackdrop(!full);
  await settleSheet();
  const box=full?{x:0,y:0,width:Math.floor(window.innerWidth),height:Math.floor(window.innerHeight)}:(()=>{const rect=modal().closest('.modal').getBoundingClientRect();return {x:Math.max(0,Math.floor(rect.x)-12),y:Math.max(0,Math.floor(rect.y)-12),width:Math.ceil(rect.width)+24,height:Math.ceil(rect.height)+24};})();
  const image=await win.webContents.capturePage(box);
  assert(!image.isEmpty(),'截图可读 '+name);
  const file=path.join(globalThis.qaCaptureRoot,name+'.png');
  fs.writeFileSync(file,image.toPNG());
  pictures.push(file);
  geometry.states[name]={box,viewport:{width:window.innerWidth,height:window.innerHeight},measure:measure(),tree:serialize(modal())};
  await sleep(60);
 };
 const setDark=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const goalDir='Notes/QA-Batch-Goals';
 const goalTitle='QA批添采集目标';
 const goalPath=goalDir+'/'+goalTitle+'.md';
 let goalCreated=false,dirCreated=false,attached=false;
 try{
  if(mobile!==document.body.classList.contains('is-phone'))throw Error('采集脚本与宿主界面不匹配');
  if(wc.debugger.isAttached())throw Error('调试器已占用，无法固定视口');
  wc.debugger.attach('1.3');attached=true;
  if(maximized)win.unmaximize();
  if(!mobile)win.setSize(1400,900);
  await resize(mobile?390:1400,mobile?844:900);
  if(mobile)geometry.mobile={innerWidth,innerHeight,dpr:devicePixelRatio,floatingNav:document.body.classList.contains('is-floating-nav')};
  wc.sendInputEvent({type:'mouseMove',x:2,y:2});
  const target=await p.workbench.preview();
  const today=qa.dateFrom(target.path);
  const tomorrow=qa.dateShift(today,1),plus2=qa.dateShift(today,2);
  await write(target.path,'---\ncreated: '+today+'\ntags: [daily]\n---\n\n## 记录\n### 08:10:00\n批量添加采集夹具 #复盘\n\n## 工作台\n### 工作\n- [ ] QA 采集既有任务 <!-- wb:id=qa-batch-capture-seed -->\n  - [ ] QA 采集既有子任务 <!-- wb:id=qa-batch-capture-child -->\n\n### 阅读\n- [ ] QA 采集阅读任务 <!-- wb:id=qa-batch-capture-read -->\n\n');
  const view=await home();
  const {control}=definitions(view);
  view.mode='dual';view.taskScope={scope:'list',list:'工作'};await view.render();
  const openRoot=async()=>{
   if(mobile){
   await wait(()=>control('narrow-tasks')?.getClientRects().length,'窄屏切换条就绪');
   await click(()=>control('narrow-tasks'),'窄屏切到任务');
   await wait(()=>control('quick-batch-add')?.getClientRects().length,'窄屏批量添加入口可见');
   }
   await click(()=>control('quick-batch-add'),'打开批量添加任务');await waitOpen('批量添加任务');
  };
  const openSubtask=async()=>{
   await click(()=>control('source-qa-batch-capture-seed'),'打开根任务行菜单');
   await menu('层级与移动…');await menu('批量添加子任务…');
   await waitOpen('批量添加子任务');
  };
  const openGrandchild=async()=>{
   await click(()=>control('title-qa-batch-capture-child'),'打开子任务详情');
   await wait(()=>view.contentEl.querySelector('.wb-task-detail')&&control('detail-batch-add-sub'),'详情子任务区显示批量添加入口');
   await click(()=>control('detail-batch-add-sub'),'点击详情批量添加孙任务');
   await waitOpen('批量添加孙任务');
  };
  const closeDetail=async()=>{await click(()=>control('detail-close'),'关闭任务详情');await wait(()=>!view.contentEl.querySelector('.wb-task-detail'),'任务详情已关闭');};
  const openGoal=async()=>{
   await click(()=>control('long-term-goals'),'切到长期目标页签');
   const goalCard=await wait(()=>Array.from(view.contentEl.querySelectorAll('[data-wb-goal-path]')).find(el=>el.dataset.wbGoalPath===goalPath),'新建目标出现在列表');
   goalCard.click();
   await wait(()=>control('goal-menu'),'目标详情任务页就绪');
   await click(()=>control('goal-menu'),'打开目标更多菜单');await menu('批量添加任务…');
   await wait(()=>modal()&&modal().textContent.includes(goalPath),'目标批量添加弹窗锁定目标笔记');
   await waitOpen(modal().closest('.modal').querySelector('.modal-title').textContent);
  };
  const applyDefaults=()=>{
   setSelect(modalControl('batch-add-priority'),'high');
   setDate(modalControl('batch-add-scheduled'),plus2);
   setDate(modalControl('batch-add-due'),tomorrow);
   setSelect(modalControl('batch-add-state'),'doing');
   if(!modalControl('batch-add-focus').checked)modalControl('batch-add-focus').click();
   if(modalControl('batch-add-descendants')&&!modalControl('batch-add-descendants').checked)modalControl('batch-add-descendants').click();
  };
  const readyOutline=[
   'QA 采集主线 @置顶 @每周',
   '  QA 采集子任务 @计划今天 !低',
   '    QA 采集孙任务 @聚焦',
   '2) QA 采集跨清单 #学习 !最高 @'+tomorrow,
   'QA 采集进行中 @进行中',
   '* QA 采集阅读任务 #阅读',
  ].join('\n');
  const fillReady=async(outline,total)=>{
   applyDefaults();type(modalControl('batch-add-input'),outline);
   await wait(()=>!modalControl('batch-add-submit').disabled&&modalControl('batch-add-submit').textContent.includes(String(total)),'预览通过并统计 '+total+' 条任务');
  };
  const variants=[
   {name:'follow-light',mode:'obsidian',theme:'',dark:false},
   {name:'follow-dark',mode:'obsidian',theme:'',dark:true},
   {name:'builtin-light',mode:'builtin',theme:'',dark:false},
   {name:'builtin-dark',mode:'builtin',theme:'',dark:true},
   ...(mobile?[]:[{name:'follow-minimal-light',mode:'obsidian',theme:'Minimal',dark:false},
   {name:'follow-minimal-dark',mode:'obsidian',theme:'Minimal',dark:true}]),
  ];
  geometry.variants=variants.map(variant=>variant.name);
  for(const variant of variants){
   if(p.settings.theme!==variant.mode)await p.setTheme(variant.mode);
   if((app.customCss.theme||'')!==variant.theme){app.customCss.setTheme(variant.theme);await sleep(600);}
   setDark(variant.dark);await sleep(300);
   if((app.customCss.theme||'')!==variant.theme)throw Error('主题切换失败 '+variant.name);
   if(mobile){
   await view.render();
   await openRoot();
   const shell=modal().closest('.modal').getBoundingClientRect();
   assert(shell.left>=0&&shell.right<=window.innerWidth+1&&getComputedStyle(modal().querySelector('.wb-batch-defaults-grid')).gridTemplateColumns.split(' ').length===2,'移动壳：弹窗不溢出且默认属性为两列');
   assert(!modalControl('batch-add-dest').closest('label').hidden&&modal().textContent.includes('清单「工作」'),'移动壳：写入清单可见并指向当前清单');
   await capture('mobile-'+variant.name+'-empty');
   await fillReady(readyOutline,6);
   const before=modal().scrollTop;
   modalControl('batch-add-submit').scrollIntoView({block:'center',behavior:'instant'});
   await sleep(120);
   await settleSheet();
   const reach=modalControl('batch-add-submit').getBoundingClientRect();
   const hit=modalControl('batch-add-submit').contains(document.elementFromPoint(reach.left+reach.width/2,reach.top+reach.height/2));
   geometry.states['mobile-'+variant.name+'-ready-scroll']={needed:modal().scrollHeight>modal().clientHeight,scrolled:modal().scrollTop!==before,submitHeight:reach.height};
   assert(hit,'移动壳：滚动到提交按钮后可点');
   assert(reach.height>=34,'移动壳：记录提交按钮高度 '+reach.height.toFixed(1)+'px'+(reach.height<40?'（低于 40px 触控下限，缺陷清单 DW-008）':''));
   await capture('mobile-'+variant.name+'-ready');
   [...modal().querySelectorAll('.wb-modal-actions button')].find(button=>button.textContent.trim()==='取消').click();
   await wait(()=>modal().querySelector('.wb-modal-gate'),'移动壳未保存时点取消弹出放弃确认');
   assert(modal().querySelector('.wb-gate-text')?.textContent==='放弃未保存的批量任务？','移动壳：放弃确认文案正确');
   modalControl('batch-add-input').style.caretColor='transparent';
   await capture('mobile-'+variant.name+'-gate');
   gateButton('继续编辑').click();
   await wait(()=>!modal().querySelector('.wb-modal-gate'),'移动壳继续编辑关闭确认条');
   await closeBatch('移动壳放弃后关闭批量添加');
   await openSubtask();
   await capture('mobile-'+variant.name+'-subtask-empty');
   await fillReady('QA 采集批量子一\n  QA 采集批量孙一\nQA 采集批量子二',3);
   await capture('mobile-'+variant.name+'-subtask-ready');
   await closeBatch('移动壳关闭批量子任务弹窗');
    continue;
   }
   await openRoot();
   await capture(variant.name+'-empty');
   if(variant.name==='follow-light')await capture(variant.name+'-empty-full',true);
   type(modalControl('batch-add-input'),'一层\n  二层\n    三层\n      四层');
   await wait(()=>modal().querySelector('.wb-batch-preview.has-errors'),'四层大纲触发错误预览');
   assert(modal().querySelector('.wb-batch-preview').textContent.includes('第 4 行')&&modalControl('batch-add-submit').disabled,'超出三层时标出行号并禁用提交');
   await capture(variant.name+'-errors');
   await fillReady(readyOutline,6);
   assert(modal().querySelector('.wb-batch-preview').textContent.includes('置顶')&&modal().querySelector('.wb-batch-preview').textContent.includes('每周'),'预览显示置顶与重复标签');
   await capture(variant.name+'-ready');
   const narrow=[];
   for(const width of [601,600,599]){
    await resize(width,900);
    await capture(variant.name+'-ready-'+width);
    const columns=geometry.states[variant.name+'-ready-'+width].measure.gridColumns.split(' ').length;
    narrow.push({width:window.innerWidth,columns});
    assert(columns===(window.innerWidth<=600?2:4),window.innerWidth+'px 下默认属性网格为 '+(window.innerWidth<=600?2:4)+' 列');
   }
   geometry.states[variant.name+'-ready-599'].narrow=narrow;
   await resize(1400,900);
   [...modal().querySelectorAll('.wb-modal-actions button')].find(button=>button.textContent.trim()==='取消').click();
   await wait(()=>modal().querySelector('.wb-modal-gate'),'未保存时点取消弹出放弃确认');
   assert(modal().querySelector('.wb-gate-text')?.textContent==='放弃未保存的批量任务？'&&document.activeElement?.textContent?.trim()==='继续编辑','放弃确认文案正确且焦点落在继续编辑');
   await capture(variant.name+'-gate');
   gateButton('继续编辑').click();
   await wait(()=>!modal().querySelector('.wb-modal-gate'),'继续编辑关闭确认');
   assert(document.activeElement===modalControl('batch-add-input'),'继续编辑后焦点回到大纲输入框');
   await closeBatch('放弃后关闭批量添加');
   await openSubtask();
   assert(!modalControl('batch-add-dest').getClientRects().length&&modal().textContent.includes('作为「QA 采集既有任务」的子任务'),'子任务模式隐藏写入清单并说明父任务');
   await capture(variant.name+'-subtask-empty');
   await fillReady('QA 采集批量子一\n  QA 采集批量孙一\nQA 采集批量子二',3);
   await capture(variant.name+'-subtask-ready');
   await closeBatch('关闭批量子任务弹窗');
   await openGrandchild();
   assert(!modalControl('batch-add-descendants')?.getClientRects().length&&modal().querySelector('.wb-batch-textarea').placeholder.includes('孙任务'),'孙任务模式隐藏下级开关并提示上限');
   await capture(variant.name+'-grandchild-empty');
   await closeBatch('关闭批量孙任务弹窗');
   await closeDetail();
   if(!app.vault.getAbstractFileByPath(goalDir)){
    const parts=goalDir.split('/');
    for(let i=1;i<=parts.length;i++){const partial=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(partial))await app.vault.createFolder(partial);}
    dirCreated=true;
   }
   p.settings.longTermGoalsFolder=goalDir;await p.save();
   if(app.vault.getAbstractFileByPath(goalPath))throw Error('采集目标路径已占用');
   await app.vault.create(goalPath,'---\ntype: long-term-goal\nstatus: active\ncreated: '+today+'\n---\n\n## 任务\n- [ ] QA 目标既有任务 <!-- wb:id=qa-batch-capture-goal -->\n\n');
   goalCreated=true;p.data.invalidate(goalPath);
   await view.render();
   await openGoal();
   assert(modal().querySelector('.wb-batch-toggles')?.textContent.includes('默认标记关注'),'目标模式文案为默认标记关注');
   await capture(variant.name+'-goal-empty');
   await fillReady('QA 采集目标里程碑一 !高\n  QA 采集目标拆解一步\nQA 采集目标里程碑二 *',3);
   await capture(variant.name+'-goal-ready');
   await closeBatch('关闭目标批量添加');
   await app.vault.delete(app.vault.getAbstractFileByPath(goalPath));goalCreated=false;
   view.taskScope={scope:'list',list:'工作'};await view.render();
   await wait(()=>control('quick-batch-add'),'任务列表恢复');
  }
  geometry.environment={innerWidth:window.innerWidth,innerHeight:window.innerHeight,baseTheme:themeBefore,obsidian:app.customCss.theme};
  fs.writeFileSync(path.join(globalThis.qaCaptureRoot,'geometry.json'),JSON.stringify(geometry,null,1));
  return {passed:qa.results.length,results:qa.results,pictures,output:path.join(globalThis.qaCaptureRoot,'geometry.json')};
 }catch(error){fs.writeFileSync(path.join(globalThis.qaCaptureRoot,'geometry.json'),JSON.stringify(geometry,null,1));return {error:String(error?.message||error),stack:error?.stack,pictures};}
 finally{
  try{
  try{for(let i=0;i<4&&modal();i++){const abandon=gateButton('放弃修改');if(abandon)abandon.click();else modal()?.closest('.modal-container')?.querySelector('.modal-close-button,.modal-header-button')?.click();await sleep(220);}}catch{}
  if(goalCreated){const file=app.vault.getAbstractFileByPath(goalPath);if(file)await app.vault.delete(file).catch(()=>{});}
  if(dirCreated){await sleep(80);const folder=app.vault.getAbstractFileByPath(goalDir);if(folder&&!folder.children?.length)await app.vault.delete(folder).catch(()=>{});}
  p.settings.longTermGoalsFolder=settingsBefore.longTermGoalsFolder;p.settings.lastGoalPath=settingsBefore.lastGoalPath;
  if(p.settings.theme!==settingsBefore.theme)await p.setTheme(settingsBefore.theme);else await p.save();
  if((app.customCss.theme||'')!==themeBefore)await app.customCss.setTheme(themeBefore);
  document.body.classList.toggle('theme-dark',darkBefore);document.body.classList.toggle('theme-light',!darkBefore);
  flatBackdrop(false);
  try{const view=await home();view.mode='dual';await view.render();}catch{}
  await cleanup();
  }finally{
   if(attached){try{await wc.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');}finally{wc.debugger.detach();}}
  win.webContents.setBackgroundThrottling(throttled);
  win.setBounds(bounds);if(maximized&&!win.isMinimized())win.maximize();
  }
 }
})

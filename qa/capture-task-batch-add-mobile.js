(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const fs=require('fs'),path=require('path');
 const win=require('@electron/remote').getCurrentWindow();
 const wc=win.webContents;
 const size=win.getSize(),maximized=win.isMaximized(),throttled=win.webContents.getBackgroundThrottling();
 win.webContents.setBackgroundThrottling(false);
 const {plugin:p,assert,wait,write,cleanup,click,menu,type,home,definitions}=qa;
 const darkBefore=document.body.classList.contains('theme-dark');
 const themeBefore=app.customCss.theme||'';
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
   const list=[...content.querySelectorAll(selector)];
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
 const settleSheet=async()=>{
  let last=null;
  for(let i=0;i<40;i++){
   const top=modal()?modal().closest('.modal').getBoundingClientRect().top:null;
   if(top!==null&&last!==null&&Math.abs(top-last)<0.05)return;
   last=top;
   await sleep(50);
  }
 };
 const capture=async(name,full)=>{
  await settleSheet();
  await sleep(100);
  const box=full?{x:0,y:0,width:Math.floor(window.innerWidth),height:Math.floor(window.innerHeight)}:(()=>{const rect=modal().closest('.modal').getBoundingClientRect();return {x:Math.max(0,Math.floor(rect.x)-12),y:Math.max(0,Math.floor(rect.y)-12),width:Math.ceil(rect.width)+24,height:Math.ceil(rect.height)+24};})();
  const image=await win.webContents.capturePage(box);
  assert(!image.isEmpty(),'截图可读 '+name);
  const file=path.join(globalThis.qaCaptureRoot,name+'.png');
  fs.writeFileSync(file,image.toPNG());
  pictures.push(file);
  geometry.states[name]={box,measure:measure(),tree:serialize(modal())};
  await sleep(60);
 };
 const setDark=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const goalDir='Notes/QA-Batch-Goals';
 const goalTitle='QA批添采集目标';
 const goalPath=goalDir+'/'+goalTitle+'.md';
 let goalCreated=false,dirCreated=false;
 try{
  if(!document.body.classList.contains('is-phone')||!document.body.classList.contains('is-mobile'))throw Error('需要先开启 Obsidian 移动仿真（Run-MigrationBatch.ps1 -EmulateMobile）');
  wc.sendInputEvent({type:'mouseMove',x:2,y:2});
  win.setMinimumSize(320,600);win.setSize(390,844);await sleep(500);
  geometry.mobile={innerWidth:window.innerWidth,innerHeight:window.innerHeight,dpr:window.devicePixelRatio,floatingNav:document.body.classList.contains('is-floating-nav')};
  const target=await p.workbench.preview();
  const today=qa.dateFrom(target.path);
  const tomorrow=qa.dateShift(today,1),plus2=qa.dateShift(today,2);
  await write(target.path,'---\ncreated: '+today+'\ntags: [daily]\n---\n\n## 记录\n### 08:10:00\n批量添加采集夹具 #复盘\n\n## 工作台\n### 工作\n- [ ] QA 采集既有任务 <!-- wb:id=qa-batch-capture-seed -->\n  - [ ] QA 采集既有子任务 <!-- wb:id=qa-batch-capture-child -->\n\n### 阅读\n- [ ] QA 采集阅读任务 <!-- wb:id=qa-batch-capture-read -->\n\n');
  const view=await home();
  const {control}=definitions(view);
  view.mode='dual';view.taskScope={scope:'list',list:'工作'};await view.render();
  const openRoot=async()=>{
   await wait(()=>control('narrow-tasks')?.getClientRects().length,'窄屏切换条就绪');
   await click(()=>control('narrow-tasks'),'窄屏切到任务');
   await wait(()=>control('quick-batch-add')?.getClientRects().length,'窄屏批量添加入口可见');
   await click(()=>control('quick-batch-add'),'打开批量添加任务');await waitOpen('批量添加任务');
  };
  const openSubtask=async()=>{
   await click(()=>control('source-qa-batch-capture-seed'),'打开根任务行菜单');
   await menu('层级与移动…');await menu('批量添加子任务…');
   await waitOpen('批量添加子任务');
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
  ];
  geometry.variants=variants.map(variant=>variant.name);
  for(const variant of variants){
   if(p.settings.theme!==variant.mode)await p.setTheme(variant.mode);
   setDark(variant.dark);await sleep(300);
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
   const reach=modalControl('batch-add-submit').getBoundingClientRect();
   const hit=modalControl('batch-add-submit').contains(document.elementFromPoint(reach.left+reach.width/2,reach.top+reach.height/2));
   geometry.states['mobile-'+variant.name+'-ready-scroll']={needed:modal().scrollHeight>modal().clientHeight,scrolled:modal().scrollTop!==before,submitHeight:reach.height};
   assert(hit,'移动壳：滚动到提交按钮后可点');
   assert(typeof reach.height==='number','移动壳：记录提交按钮高度 '+reach.height.toFixed(1)+'px'+(reach.height<40?'（低于 40px 触控下限，缺陷清单 DW-008）':''));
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
  }
  geometry.environment={innerWidth:window.innerWidth,innerHeight:window.innerHeight,baseTheme:themeBefore,obsidian:app.customCss.theme};
  fs.writeFileSync(path.join(globalThis.qaCaptureRoot,'geometry.json'),JSON.stringify(geometry,null,1));
  return {passed:qa.results.length,results:qa.results,pictures,output:path.join(globalThis.qaCaptureRoot,'geometry.json')};
 }catch(error){fs.writeFileSync(path.join(globalThis.qaCaptureRoot,'geometry.json'),JSON.stringify(geometry,null,1));return {error:String(error?.message||error),stack:error?.stack,pictures};}
 finally{
  try{for(let i=0;i<4&&modal();i++){const abandon=gateButton('放弃修改');if(abandon)abandon.click();else modal()?.closest('.modal-container')?.querySelector('.modal-close-button,.modal-header-button')?.click();await sleep(220);}}catch{}
  try{const view=await home();view.mode='dual';await view.render();}catch{}
  await cleanup();
  win.webContents.setBackgroundThrottling(throttled);
  win.setSize(size[0],size[1]);if(maximized&&!win.isMinimized())win.maximize();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

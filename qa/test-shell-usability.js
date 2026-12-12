(async()=>{
 const expected=globalThis.qaExpectedVault;
 if(!expected||app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['daily-workbench'];const original=structuredClone(p.settings);const results=[],shots=[];
 const win=require('@electron/remote').getCurrentWindow(),size=win.getSize(),maximized=win.isMaximized(),dark=document.body.classList.contains('theme-dark');
 const pause=(ms=80)=>new Promise(resolve=>setTimeout(resolve,ms));
 const wait=async(test,label)=>{for(let i=0;i<120;i++){if(await test())return;await pause(50);}throw Error('Timeout: '+label);};
 const assert=(ok,label)=>{if(!ok)throw Error(label);results.push(label);};
 let view;const root=()=>view.contentEl;const pane=mod=>root().querySelector('.wb-pane[data-wb-mod="'+mod+'"]');
 const settle=()=>wait(()=>!view.renderQueued,'render settled');
 const click=async selector=>{qaShell.click(selector,root());await settle();await pause();};
 const preset=key=>click('[data-wb-focus="preset-'+key+'"]');
 const feedback=()=>view.containerEl.querySelector('.wb-toast.is-visible')?.textContent;
 const theme=value=>{document.body.classList.toggle('theme-dark',value);document.body.classList.toggle('theme-light',!value);};
 const shot=async name=>{await pause(180);const fs=require('fs');fs.mkdirSync(globalThis.qaCaptureRoot,{recursive:true});const path=globalThis.qaCaptureRoot+'/'+name+'.png';fs.writeFileSync(path,(await win.webContents.capturePage()).toPNG());shots.push(path);};
 try{
  let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}await leaf.loadIfDeferred();app.workspace.setActiveLeaf(leaf,{focus:false});view=leaf.view;
  if(maximized)win.unmaximize();win.setSize(1440,1000);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);await pause(350);
  await preset('write');assert(feedback()==='已应用「写作」布局','应用布局显示具体结果');
  const top=root().querySelector('.wb-top'),presets=top.querySelector('.wb-presets'),utilities=top.querySelector('.wb-utilities');
  const topRect=top.getBoundingClientRect(),workspaceRect=presets.getBoundingClientRect(),utilitiesRect=utilities.getBoundingClientRect(),topPage=top.closest('.wb-page').getBoundingClientRect();
  assert(presets.getAttribute('role')==='group'&&presets.getAttribute('aria-label')==='工作空间'&&Math.abs(workspaceRect.x+workspaceRect.width/2-topPage.x-topPage.width/2)<=1,'宽屏工作空间组与工作台页面中心对齐');
  const brand=top.querySelector('.wb-brand').getBoundingClientRect(),selected=presets.querySelector('[aria-pressed="true"]').getBoundingClientRect();
  assert(Math.abs((brand.top+brand.height/2)-(selected.top+selected.height/2))<=2,'当前布局按钮与工作台标题垂直居中');
  assert(Math.abs(utilitiesRect.right-(topRect.right-parseFloat(getComputedStyle(top).paddingRight)))<=1,'工具区贴齐顶栏右侧内容边缘');
  const daily=utilities.querySelector('.wb-daily-group');assert(daily.getAttribute('role')==='group'&&daily.querySelector('[data-wb-focus="daily"]')&&daily.querySelector('.wb-daily-more'),'今日日记与其他日期同组');
  assert(daily.querySelector('.wb-daily-more').getAttribute('aria-haspopup')==='menu','日期下拉声明菜单语义');
  await qaShell.action(pane('tasks'),'row');assert(!!pane('requirements'),'分屏创建下一个可用模块');assert(feedback()==='已向右分屏：需求','分屏结果说明方向和模块');
  assert(document.activeElement===pane('requirements').querySelector('[data-wb-pane-mod]'),'分屏后焦点进入新屏模块按钮');
  await preset('quad');await shot('shell-wide-light');
  await qaShell.action(pane('tasks'),'close');assert(!pane('tasks'),'关闭移除指定屏');assert(feedback()==='已关闭「任务」屏','关闭屏显示具体结果');
  assert(document.activeElement===pane('requirements').querySelector('[data-wb-pane-mod]'),'关闭右上屏后焦点回到原兄弟需求屏');
  await preset('write');await qaShell.action(pane('tasks'),'col');assert(feedback()==='已向下分屏：需求','向下分屏也显示正确反馈');
  await preset('quad');
  const seam=root().querySelector('.wb-split.is-row > .wb-handle'),a=seam.previousElementSibling,box=seam.getBoundingClientRect();
  const opts={bubbles:true,cancelable:true,button:0,buttons:1,pointerId:18,pointerType:'mouse',isPrimary:true};
  seam.dispatchEvent(new PointerEvent('pointerdown',{...opts,clientX:box.x,clientY:box.y+20}));window.dispatchEvent(new PointerEvent('pointermove',{...opts,clientX:box.x-700,clientY:box.y+20}));window.dispatchEvent(new PointerEvent('pointerup',{...opts,clientX:box.x-700,clientY:box.y+20,buttons:0}));await pause();
  assert(a.getBoundingClientRect().width<=202,'真实拖动到约200px最小分屏');
  for(const mod of ['records','course']){
   const head=pane(mod).querySelector('.wb-pane-head'),rect=head.getBoundingClientRect(),modules=[...head.querySelectorAll('[data-wb-pane-mod]')],tools=[...head.querySelectorAll('[data-wb-pane-tools]')];
   assert(modules.length===1&&modules[0].dataset.wbPaneMod===mod&&modules[0].getAttribute('aria-haspopup')==='menu'&&modules.every(el=>{const b=el.getBoundingClientRect();return b.left>=rect.left&&b.right<=rect.right+1;}),mod+'：200px屏头完整显示当前模块按钮');
   assert(tools.length===1&&tools.every(el=>{const b=el.getBoundingClientRect();return b.left>=rect.left&&b.right<=rect.right+1&&b.bottom<=rect.bottom+1;}),mod+'：极窄屏头操作入口不裁切');
   modules[0].click();await wait(()=>document.querySelector('.menu-item'),'module menu');
   const labels=[...document.querySelectorAll('.menu-item-title')].map(el=>el.textContent.trim().split(' · ')[0]);
   assert(['记录','任务','需求','课程'].every(label=>labels.includes(label))&&labels.length===4,mod+'：模块菜单提供完整四模块');
   await qaShell.escape();await wait(()=>!document.querySelector('.menu-item'),'module menu dismissed');
   assert(document.activeElement===modules[0]&&modules[0].getAttribute('aria-expanded')==='false',mod+'：关闭菜单后焦点返回当前模块按钮');
  }
  const captureStatus=pane('records').querySelector('.wb-capture-status'),captureBar=captureStatus.closest('.wb-capture-bar');
  assert(captureStatus.textContent==='Ctrl + Enter'&&captureStatus.getBoundingClientRect().height<=parseFloat(getComputedStyle(captureStatus).lineHeight)+1,'200px记录屏的快捷键提示完整显示在一行');
  assert(captureStatus.getBoundingClientRect().width>=captureBar.clientWidth-1,'200px记录屏的提示单独占行，展开与记录操作保留');
  await shot('shell-min-pane-light');
  win.setSize(640,1000);await wait(()=>root().querySelector('.wb-jump'),'narrow navigation');await settle();await pause();
  const canvas=root().querySelector('.wb-canvas'),page=root().querySelector('.wb-page');canvas.scrollTop=0;canvas.dispatchEvent(new Event('scroll'));await pause();
  const current=()=>root().querySelector('[data-wb-jump][aria-current="location"]')?.dataset.wbJump;
  assert(current()==='records','窄窗顶部标记记录为当前位置');
  await click('[data-wb-jump="requirements"]');await wait(()=>current()==='requirements','last pane current');assert(canvas.scrollTop>0,'点击跳转滚到需求屏');
  assert(root().querySelectorAll('[data-wb-jump][aria-current]').length===1,'当前位置始终唯一');assert(root().querySelector('.wb-page')===page,'跳转状态更新不重绘整个工作台');
  assert(document.activeElement===pane('requirements').querySelector('[data-wb-pane-mod]'),'跳转后焦点进入目标模块');await shot('shell-narrow-last-light');
  canvas.scrollTop=0;canvas.dispatchEvent(new Event('scroll'));await wait(()=>current()==='records','scroll sync');assert(current()==='records','手动滚动同步当前位置');
  const ink=getComputedStyle(root().querySelector('[aria-current="location"]')).color;assert(ink!==getComputedStyle(root().querySelector('.wb-jump-label')).color,'当前跳转项具有独立的强调色');
  theme(true);await shot('shell-narrow-dark');
  for(const width of [430,400]){win.setSize(width,1000);await pause(350);assert(root().scrollWidth<=root().clientWidth+1,width+'px窗口没有横向溢出');const header=root().querySelector('.wb-top');assert(header.scrollWidth<=header.clientWidth+1,width+'px顶栏没有横向溢出');}
  return {passed:results.length,results,shots};
 }finally{
  p.settings=original;await p.save();theme(dark);win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();if(view)await view.render();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');
 const output=(globalThis.qaCaptureRoot?String(globalThis.qaCaptureRoot).replace(/\/+$/,''):require('os').tmpdir()+'/obsidian-home-verify')+'/.scratch/obsidian-home-narrow-topbar';
 const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const delay=(ms=350)=>new Promise(resolve=>setTimeout(resolve,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<120;i++){if(await predicate())return;await delay(50);}throw Error('Timeout: '+name);};
 const results=[];const shots=[];const widths=[];
 const assert=(value,name)=>{if(!value)throw Error(name);results.push(name);};
 const overflow=el=>el?Math.round(el.scrollWidth-el.clientWidth):null;
 const dark=document.body.classList.contains('theme-dark');
 const theme=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const save=async(path,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(path,buffer);return;}catch(error){if(attempt>=4)throw error;await delay(200);}}};
 const openHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});return leaf.view;};
 let view;
 const shotTop=async name=>{await delay(300);const image=await win.webContents.capturePage();const scale=image.getSize().width/(window.innerWidth||1);const box=view.contentEl.querySelector('header.wb-top').getBoundingClientRect();const cropped=image.crop({x:Math.round(box.x*scale),y:Math.round(box.y*scale),width:Math.round(box.width*scale),height:Math.round(box.height*scale)});await save(output+'/'+name+'.png',cropped.toPNG());shots.push(name);};
 try{
  if(maximized)win.unmaximize();app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  view=await openHome();await delay(500);
  let collapsed=false;let narrowest=false;
  for(const target of [720,620,540,480,430,400]){
   win.setSize(target,900);await delay(450);await view.render();await wait(()=>document.querySelector('.home-workbench header.wb-top'),'topbar '+target);
   await delay(400);
   const root=view.contentEl;const top=root.querySelector('header.wb-top');const quick=top.querySelector('[data-wb-focus="quick"]');const label=quick?.querySelector('.wb-quick-label');const workspace=top.querySelector('.wb-presets');const presets=[...top.querySelectorAll('.wb-preset')];const container=Math.round(root.clientWidth);
   widths.push({window:target,container,top:Math.round(top.getBoundingClientRect().height),overflow:{root:overflow(root),top:overflow(top)},quickLabel:label?getComputedStyle(label).display:null,workspaceLabel:workspace?.getAttribute('aria-label')});
   assert(overflow(top)<=1,target+'px 窗口（容器 '+container+'px）：顶栏没有横向滚动');
   assert(overflow(root)<=1,target+'px 窗口（容器 '+container+'px）：工作台没有横向滚动');
   assert(quick?.getAttribute('aria-label')==='快捷入口',target+'px：快捷入口触发器保留可访问名称');
   assert(presets.length===3&&presets.every(item=>item.getAttribute('aria-pressed')!==null),target+'px：三个布局预设全部保留');
   assert(workspace?.getAttribute('role')==='group'&&workspace.getAttribute('aria-label')==='工作空间',target+'px：布局预设保留具名工作空间组');
   assert(!!top.querySelector('[data-wb-focus="daily"]'),target+'px：今日日记入口保留');
   const unnamed=[...top.querySelectorAll('button')].filter(button=>!((button.getAttribute('aria-label')||'').trim()||(button.textContent||'').trim()||(button.title||'').trim()));
   assert(unnamed.length===0,target+'px：顶栏按钮均有可访问名称');
   if(container<=620){
    collapsed=true;
    assert(label&&getComputedStyle(label).display==='none','容器 '+container+'px：快捷入口收成图标并隐藏文字');
    const bounds=top.getBoundingClientRect();
    assert(presets.every(item=>{const rect=item.getBoundingClientRect();return item.title.startsWith('应用布局：')&&rect.width>0&&rect.height>0&&rect.left>=bounds.left&&rect.right<=bounds.right+1&&rect.bottom<=bounds.bottom+1;}),'容器 '+container+'px：三个工作空间入口完整可见并说明对应布局');
    await shotTop('narrow-'+container+'-light');
   }
   if(container<=380){
    narrowest=true;theme(true);await delay(250);
    assert(overflow(top)<=1&&overflow(root)<=1,'深色 + 容器 '+container+'px：顶栏与工作台仍无横向滚动');
    await shotTop('narrow-'+container+'-dark');
    theme(false);
   }
  }
  assert(collapsed,'至少一个宽度命中 ≤620px 容器断点');
  assert(narrowest,'至少一个宽度命中 ≤380px 容器断点');
  return {passed:results.length,results,widths,shots,outputDir:output};
 }finally{
  theme(dark);win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttled);
  if(view)await view.render();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

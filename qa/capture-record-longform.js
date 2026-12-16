(async()=>{
 const win=require('@electron/remote').getCurrentWindow(),fs=require('fs'),checks=[],shots=[],bounds=win.getBounds(),maximized=win.isMaximized(),dark=document.body.classList.contains('theme-dark');
 const home=app.workspace.getLeavesOfType('daily-workbench')[0];await home.loadIfDeferred();const state=structuredClone(home.view.getState());
 const wait=async(test,name)=>{for(let i=0;i<120;i++){if(await test())return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('Timeout: '+name);};
 const check=(label,pass)=>{checks.push({label,pass:!!pass});if(!pass)throw Error(label);};
 const theme=value=>{document.body.classList.toggle('theme-dark',value);document.body.classList.toggle('theme-light',!value);};
 const root=()=>document.querySelector('.wb-longform'),modal=()=>document.querySelector('.wb-longform-modal');
 const settle=async()=>{let previous='',stable=0;await wait(()=>{const rect=modal().getBoundingClientRect(),next=[rect.x,rect.y,rect.width,rect.height].map(Math.round).join(':');stable=next===previous?stable+1:0;previous=next;return stable>=4;},'布局稳定');};
 try{
  if(maximized){win.unmaximize();await wait(()=>!win.isMaximized(),'窗口退出最大化');}
  check('Minimal 主题与主库一致',app.customCss.theme==='Minimal');fs.mkdirSync(globalThis.qaCaptureRoot,{recursive:true});
  await home.view.render();const input=home.view.contentEl.querySelector('[data-wb-focus="capture-input"]');input.textContent='阅读后的几点想法\n\n长文记录需要看清前后文，也需要自然地组织段落。展开后可以继续写，不必在三行的小框里来回滚动。\n\n- 先写观察，再写判断\n- [[笔记关联]] 与 **重点** 都保留 Markdown 原文\n  - 补充一个具体例子\n\n1. 整理背景\n2. 列出行动\n\n- [ ] 核对材料\n- [ ] 下次继续\n\n'+Array.from({length:12},(_,i)=>'补充段落 '+(i+1)+'：保留完整草稿，提交时写入当日日记。').join('\n\n');input.dispatchEvent(new Event('input',{bubbles:true}));home.view.contentEl.querySelector('[data-wb-focus="capture-expand"]').click();await wait(root,'展开');
  for(const width of [1180,500])for(const value of [false,true]){
   win.setSize(width,850);await wait(()=>{if(Math.abs(win.getBounds().width-width)>4)win.setSize(width,850);return Math.abs(win.getBounds().width-width)<=4;},'窗口宽度 '+width);theme(value);await settle();const el=root(),field=el.querySelector('.wb-record-input'),rect=modal().getBoundingClientRect();
   check(width+' '+value+' 编辑区适应实际窗口宽度',modal().getBoundingClientRect().width<=width+4);
   check(width+' '+value+' 大编辑区无横向溢出',el.scrollWidth<=el.clientWidth+1&&field.scrollWidth<=field.clientWidth+1);
   check(width+' '+value+' 正文内部滚动',field.scrollHeight>field.clientHeight&&field.clientHeight>200);
   check(width+' '+value+' 操作按钮完整可见',[...el.querySelectorAll('button')].every(button=>{const r=button.getBoundingClientRect();if(!r.width&&!r.height)return true;return r.left>=rect.left&&r.right<=rect.right&&r.bottom<=rect.bottom;}));
   const path=globalThis.qaCaptureRoot+'/record-longform-'+width+'-'+(value?'dark':'light')+'.png';fs.writeFileSync(path,(await win.webContents.capturePage({x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.width),height:Math.round(rect.height)})).toPNG());shots.push(path);
  }
  return {checks,shots};
 }finally{root()?.querySelector('[data-wb-focus="capture-expand"]')?.click();theme(dark);win.setBounds(bounds);if(maximized&&!win.isMinimized())win.maximize();await home.view.setState(state,{history:false});await home.view.render();}
})().catch(error=>({error:error.message,stack:error.stack}))

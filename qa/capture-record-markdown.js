(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const output=(globalThis.qaCaptureRoot||require('os').tmpdir()+'/obsidian-home-verify')+'/.scratch/obsidian-home-redesign/record-markdown';const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const dark=document.body.classList.contains('theme-dark');const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const delay=(ms=420)=>new Promise(r=>setTimeout(r,ms));const p=app.plugins.plugins['obsidian-home'];const original=structuredClone(p.settings);
 const save=async(path,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(path,buffer);return;}catch(error){if(attempt>=4)throw error;await delay(200);}}};
 const shot=async(name,rect)=>{document.activeElement?.blur();await delay();await save(output+'/'+name+'.png',(await win.webContents.capturePage(rect)).toPNG());};
 const theme=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const day=(text,delta)=>{const d=new Date(text+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);};
 const layout=()=>{const root=view.contentEl;return {width:root.clientWidth,scrollWidth:root.scrollWidth,overflow:root.scrollWidth>root.clientWidth+1,background:getComputedStyle(root).backgroundColor,heading:getComputedStyle(root.querySelector('.wb-record-text h4')).fontSize,code:getComputedStyle(root.querySelector('.wb-record-text pre code')).fontSize};};
 const report={};const demoFiles=[];let view;
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const freeDay=async(todayDate)=>{const folder='Daily/Workbench/';for(let i=3;i<40;i++){const path=folder+day(todayDate,-i)+'.md';if(!app.vault.getAbstractFileByPath(path))return path;}throw Error('No free synthetic date for captures');};
 try{
  for(const b of document.querySelectorAll('.wb-modal button'))if(b.textContent.trim()==='取消')b.click();await delay();
  
  await p.save();p.data.invalidate();
const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  if(maximized)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  const today=await p.workbench.preview();const todayDate=today.path.split('/').pop().replace(/\.md$/,'');
  const yesterday='Daily/Workbench/'+day(todayDate,-1)+'.md';
  await write(yesterday,['## 记录','',
   '### 16:40','今天把几件事串起来了：**记录**用来积累，`任务`用来执行。 #工作台','',
   '### 15:20','阅读摘录：','> 好的工具应该像一张安静的纸。','',
   '### 14:05','清单：','- 整理记录格式','- 补一组渲染断言','',
   '### 13:10','关联 [[Notes/Workbench/示例笔记]]，范围外 [[Notes/qa-excluded.md|受限笔记]] 保持普通文字。','',
   '### 11:30','片段：','```ts','const note = "记录";','console.log(note);','```','',
   '### 10:15','#### 上午小结',''].join('\n'));demoFiles.push(yesterday);
  const older=await freeDay(todayDate);
  await write(older,['## 记录','','### 21:05','散步时想到：给记录留一点空白，也给思考留一点时间。 #随笔',''].join('\n'));demoFiles.push(older);
  p.data.invalidate();
  view.recordText='';view.recordRange='all';view.recordLimit=20;view.recordMessage='';view.module='records';view.quickOpen=false;
  await view.render();view.contentEl.scrollTop=0;await delay();
  await shot('records-markdown-light');report.light=layout();
  theme(true);await shot('records-markdown-dark');report.dark=layout();theme(false);
  const input=view.contentEl.querySelector('.wb-capture-input');
  if(input){input.textContent='想到什么就先记下来，支持 **粗体**、`行内代码` 与 #标签';input.dispatchEvent(new Event('input',{bubbles:true}));await delay();await shot('records-capture-no-hint');input.textContent='';input.dispatchEvent(new Event('input',{bubbles:true}));await delay();}
  view.contentEl.style.width='390px';view.contentEl.style.flex='none';await delay();
  const bounds=view.contentEl.getBoundingClientRect();await save(output+'/records-markdown-narrow.png',(await win.webContents.capturePage({x:Math.floor(bounds.x),y:Math.floor(bounds.y),width:Math.floor(bounds.width),height:Math.floor(bounds.height)})).toPNG());report.narrow=layout();
  view.contentEl.style.removeProperty('width');view.contentEl.style.removeProperty('flex');await delay();
  fs.writeFileSync(output+'/layout.json',JSON.stringify(report,null,2));return report;
 }finally{
  for(const el of document.querySelectorAll('.modal-container .modal-header-button, .modal-container .modal-close-button'))el.click();
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;if(current){current.contentEl.style.removeProperty('width');current.contentEl.style.removeProperty('flex');}
  p.settings=original;await p.save();
  for(const path of demoFiles){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  p.data.invalidate();
  theme(dark);win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttled);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

(async()=>{
 const expected=globalThis.qaExpectedVault||'D:/notes/codex-home-qa';
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');
 const nativeImage=(()=>{try{return require('electron').nativeImage;}catch{}return require('@electron/remote').require('electron').nativeImage;})();
 const results=[];const assert=(value,name)=>{if(!value)throw Error(name);results.push(name);};
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<100;i++){if(await predicate())return;await sleep(50);}throw Error('Timeout: '+name);};
 const suffix=Date.now().toString(36);
 const folder='Notes/Workbench/Link-'+suffix;
 const targetPath=folder+'/目标笔记-'+suffix+'.md';
 const targetLink=targetPath.replace(/\.md$/,'');
 const alias='唯一别名'+suffix;
 const excludedPath=folder+'/排除-'+suffix+'.md';
 const made=[];const madeFolders=[];const screenshots=[];const measurements={};
 const win=require('@electron/remote').getCurrentWindow();const originalSize=win.getSize();const maximized=win.isMaximized();const throttled=win.webContents.getBackgroundThrottling();
 win.webContents.setBackgroundThrottling(false);
 const shot=async name=>{require('fs').mkdirSync(globalThis.qaCaptureRoot,{recursive:true});const path=globalThis.qaCaptureRoot+'/'+name+'.png';const buffer=(await win.webContents.capturePage()).toPNG();require('fs').writeFileSync(path,buffer);screenshots.push(path);return buffer;};
 const darkBefore=document.body.classList.contains('theme-dark');const themeBefore=app.customCss.theme||'';
 const originalGetCache=app.metadataCache.getFileCache;const originalSettings=structuredClone(p.settings);
 let view=null;let todayPath=null;let todayOriginal=null;let todayExisted=false;
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const parent=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(parent)){await app.vault.createFolder(parent);madeFolders.push(parent);}}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else{await app.vault.create(path,text);made.push(path);}};
 const modal=()=>[...document.querySelectorAll('.modal-container .modal-content.wb-modal')].at(-1)||view?.contentEl.querySelector('.wb-detail-editor.wb-modal')||null;
 const mbutton=text=>[...(modal()?.querySelectorAll('button')||[])].find(button=>button.textContent.trim()===text)||null;
 const fieldOf=aria=>modal()?.querySelector('[aria-label="'+aria+'"]')||null;
 const setValue=(el,value)=>{const proto=el.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));};
 const typeLink=(el,text)=>{el.focus();el.value=text;const at=text.length;el.setSelectionRange(at,at);el.dispatchEvent(new Event('input',{bubbles:true}));};
 const suggestions=()=>[...document.querySelectorAll('.suggestion-container .suggestion-item')];
 const press=(el,key,extra={})=>el.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true,...extra}));
 const keyboardComplete=async(el,target,name,token)=>{
  for(let attempt=0;attempt<3;attempt++){
   typeLink(el,'');typeLink(el,token);
   await wait(()=>document.querySelector('.suggestion-container .suggestion-item'),name+' 建议出现');
   press(el,'ArrowDown');await sleep(250);press(el,'Enter');
   for(let i=0;i<80;i++){if(el.value===target)break;await sleep(100);}
   if(el.value===target)return;
   await sleep(500);
  }
  const codes=v=>[...v].map(c=>c.codePointAt(0).toString(16)).join(',');
  throw Error('Timeout: '+name+'（重试耗尽：len='+el.value.length+'/'+target.length+' val='+JSON.stringify(el.value)+' target='+JSON.stringify(target)+' codes='+codes(el.value).slice(0,260)+'/'+codes(target).slice(0,260)+'）');
 };
 const readDiary=()=>app.vault.read(app.vault.getAbstractFileByPath(todayPath));
 const analyzeInk=(buffer,box,cropRightCss)=>{
  const image=nativeImage.createFromBuffer(buffer);const raw=image.toBitmap();const dim=image.getSize();
  const scale=dim.width/(window.innerWidth||1);if(!scale)return null;
  const stride=dim.width*4;
  const inset=Math.ceil(1.6*scale),cropRight=Math.ceil((cropRightCss||0)*scale);
  const x0=Math.round(box.x*scale)+inset,y0=Math.round(box.y*scale)+inset;
  const x1=Math.round((box.x+box.w)*scale)-inset-cropRight,y1=Math.round((box.y+box.h)*scale)-inset;
  const w=x1-x0,h=y1-y0;if(w<=10||h<=4)return null;
  const lum=[];const hist=new Map();
  for(let row=0;row<h;row++){const line=new Float64Array(w);for(let col=0;col<w;col++){const o=((y0+row)*stride)+(x0+col)*4;const l=0.299*raw[o+2]+0.587*raw[o+1]+0.114*raw[o];line[col]=l;const bucket=Math.round(l/8)*8;hist.set(bucket,(hist.get(bucket)||0)+1);}lum.push(line);}
  let bg=0,best=-1;for(const [bucket,count] of hist)if(count>best){best=count;bg=bucket;}
  const rows=[];
  for(let row=0;row<h;row++){let count=0;for(let col=0;col<w;col++)if(Math.abs(lum[row][col]-bg)>=55)count++;if(count>=2)rows.push(row);}
  if(!rows.length)return null;
  const inkCenter=(y0+(rows[0]+rows[rows.length-1])/2+0.5)/scale;
  return {delta:+(inkCenter-(box.y+box.h/2)).toFixed(2)};
 };
 const closeAdd=async()=>{
  for(let i=0;i<12;i++){
   const gate=[...(modal()?.querySelectorAll('.wb-gate button')||[])].find(button=>button.textContent.trim()==='放弃修改');
   if(gate){gate.click();await sleep(250);continue;}
   const cancel=[...(modal()?.querySelectorAll('button')||[])].find(button=>button.textContent.trim()==='取消');
   if(cancel){cancel.click();await sleep(250);continue;}
   break;
  }
  try{await wait(()=>!modal(),'模态关闭');}catch(error){
   const root=modal();
   throw Error('模态未关闭：gate='+!!root?.querySelector('.wb-gate')+' status='+(root?.querySelector('.wb-form-status')?.textContent||'-')+' buttons='+[...(root?.querySelectorAll('button')||[])].map(b=>b.textContent.trim()+(b.disabled?'(禁用)':'')).join(',')+' busy='+!!root?.querySelector('[aria-label="名称"]')?.disabled);
  }
 };
 try{
  for(const file of app.vault.getMarkdownFiles())if(file.path.startsWith('Notes/Workbench/Link-'))await app.vault.delete(file);
  await write(targetPath,'---\naliases: ["'+alias+'"]\n---\n# 合成目标笔记\n补全旅程正文。\n');
  await write(excludedPath,'---\naliases: [禁止候选'+suffix+']\n---\n# 排除笔记\n');
  
  p.settings.policy.excludePaths=[...new Set([...p.settings.policy.excludePaths,excludedPath])];
  await p.save();
  await wait(()=>app.metadataCache.getFileCache(app.vault.getAbstractFileByPath(targetPath))?.frontmatter?.aliases?.length,'合成元数据就绪');
  const preview=await p.workbench.preview();todayPath=preview.path;
  const todayFile=app.vault.getAbstractFileByPath(todayPath);todayExisted=!!todayFile;if(todayFile)todayOriginal=await app.vault.read(todayFile);
  if(maximized)win.unmaximize();win.setSize(1440,900);
  let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});view=leaf.view;
  view.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await sleep(200);
  view.module='tasks';view.taskScope={scope:'list',list:'工作'};await view.render();await sleep(150);
  const openAdd=async()=>{app.commands.executeCommandById('obsidian-home:add-task');await wait(()=>modal()?.textContent.includes('写入：'),'添加任务模态');await sleep(150);};
  const openDetail=async title=>{
   const row=[...view.contentEl.querySelectorAll('.wb-item-title')].find(el=>el.textContent.includes(title));row.click();
   await wait(()=>view?.contentEl.querySelector('.wb-detail-editor.wb-modal'),'任务详情面板');
   await wait(()=>!document.querySelector('.modal-container .modal-content.wb-modal'),'详情打开前无残留活动模态');
   await sleep(150);
  };
  const closeDetail=async()=>{const editor=view?.contentEl.querySelector('.wb-detail-editor');if(!editor)return;for(let i=0;i<10;i++){const gate=editor.querySelector('.wb-gate button');if(gate){gate.click();await sleep(200);continue;}const close=editor.querySelector('[aria-label="关闭任务详情"]');if(!close)break;close.click();await sleep(250);}};
  const setTheme=async name=>{if((app.customCss.theme||'')!==name){app.customCss.setTheme(name);await sleep(600);}};

  await openAdd();
  const link=fieldOf('链接或笔记（可选）');
  typeLink(link,'[[目标');await wait(()=>suggestions().some(el=>el.textContent.includes('目标笔记-'+suffix)),'笔记检索建议');
  assert(suggestions().every(el=>!el.textContent.includes('禁止候选')),'排除的笔记不进入链接候选');
  await shot('qa-link-suggestions');
  await keyboardComplete(link,'[['+targetLink.split('/').pop()+']]','键盘补全笔记链接','[['+suffix);
  assert(link.value==='[['+targetLink.split('/').pop()+']]','Enter 键盘补全替换 [[ 起始 token 为标准短链接');
  setValue(fieldOf('名称'),'链接补全任务'+suffix);
  mbutton('添加任务').click();await wait(()=>!modal(),'任务写入');
  const stored=await readDiary();
  assert(stored.includes('[['+targetLink.split('/').pop()+'|链接补全任务'+suffix+']]'),'补全后的链接随任务写回日记正本');

  await openAdd();
  const link2=fieldOf('链接或笔记（可选）');
  typeLink(link2,'[[唯一别名');await wait(()=>suggestions().some(el=>el.firstElementChild?.textContent===alias),'别名检索建议');
  suggestions().find(el=>el.firstElementChild?.textContent===alias).click();
  assert(link2.value==='[['+targetLink.split('/').pop()+'|'+alias+']]','选择别名补全为 [[笔记|别名]]');
  setValue(fieldOf('名称'),'别名任务'+suffix);
  mbutton('添加任务').click();await wait(()=>!modal(),'别名任务写入');
  assert((await readDiary()).includes('别名任务'+suffix),'别名补全的任务写回日记正本');

  await openAdd();
  const link3=fieldOf('链接或笔记（可选）');
  typeLink(link3,'[[目标');await wait(()=>suggestions().length>0,'Esc 前建议打开');
  press(link3,'Escape');await wait(()=>document.querySelectorAll('.suggestion-container').length===0,'Esc 关闭建议列表');
  assert(modal()&&link3.value==='[[目标','Esc 只关闭建议列表，保留输入且不关闭模态');
  typeLink(link3,'[[目标');await wait(()=>suggestions().length>0,'Esc 后重新唤出建议');
  await keyboardComplete(link3,'[['+targetLink.split('/').pop()+']]','Enter 再次补全','[['+suffix);
  setValue(fieldOf('名称'),'直提任务'+suffix);
  typeLink(fieldOf('链接或笔记（可选）'),'[[目标');await wait(()=>suggestions().length>0,'Ctrl+Enter 前建议打开');
  press(fieldOf('链接或笔记（可选）'),'Enter',{ctrlKey:true});
  await wait(()=>(modal()?.querySelector('.wb-form-status')?.textContent||'').includes('网址'),'Ctrl+Enter 直接触发提交校验');
  assert(link3.value==='[[目标','Ctrl+Enter 不触发补全，字段保留原文');
  assert(modal(),'提交校验失败时模态保留输入');
  await closeAdd();

  await openDetail('链接补全任务');
  const detailLink=fieldOf('链接或笔记（可选）');
  typeLink(detailLink,'[[唯一别名');await wait(()=>suggestions().some(el=>el.firstElementChild?.textContent===alias),'任务详情中同样弹出检索');
  await keyboardComplete(detailLink,'[['+targetLink.split('/').pop()+'|'+alias+']]','任务详情键盘补全','[[唯一别名');
  const dirtyText=modal()?.querySelector('.wb-dirty')?.textContent||'(wb-dirty 不存在)';
  assert(dirtyText.includes('未保存'),'补全后详情正确标记未保存（实测 wb-dirty="'+dirtyText+'"，detailLink="'+detailLink.value+'"）');
  const save=mbutton('保存修改');save.click();
  await wait(()=>!view?.contentEl.querySelector('.wb-detail-editor'),'详情保存关闭');
  assert((await readDiary()).includes('链接补全任务'+suffix),'详情保存后任务仍在日记正本（reference 语义不变）');

  await openAdd();
  const link4=fieldOf('链接或笔记（可选）');
  link4.focus();link4.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
  typeLink(link4,'[[目标组合');await sleep(400);
  assert(document.querySelectorAll('.suggestion-container').length===0,'组合输入期间不弹出补全（IME 保护）');
  link4.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
  await sleep(200);
  assert(link4.value==='[[目标组合','组合结束后输入保留');
  await closeAdd();

  const assertSelectCentering=(scope,label)=>{
   const selects=[...scope.querySelectorAll('select')];
   const states=selects.map(el=>getComputedStyle(el).display+'/'+getComputedStyle(el).alignItems).join('，');
   assert(selects.length>=2&&selects.every(el=>getComputedStyle(el).display==='flex'&&getComputedStyle(el).alignItems==='center'),label+'：select 基线为 flex 垂直居中（实测 '+states+'）');
  };
  await openAdd();
  await shot('qa-fix-add-default-wide');
  assertSelectCentering(modal(),'添加任务模态');
  await closeAdd();
  await openDetail('链接补全任务');
  await shot('qa-fix-detail-default-wide');
  assertSelectCentering(modal(),'任务详情面板');
  await closeDetail();
  await setTheme('Minimal');
  await openAdd();
  await shot('qa-fix-add-minimal-wide');
  assertSelectCentering(modal(),'添加任务模态（Minimal）');
  await closeAdd();
  await setTheme('');

  const quickTarget=view.contentEl.querySelector('select.wb-quick-target');
  const filterSelect=view.contentEl.querySelector('.wb-filters select');
  const auditBuffer=await shot('qa-workbench-selects');
  if(quickTarget)measurements.quickTarget=analyzeInk(auditBuffer,quickTarget.getBoundingClientRect(),30)?.delta??null;
  if(filterSelect)measurements.filterSelect=analyzeInk(auditBuffer,filterSelect.getBoundingClientRect(),30)?.delta??null;

  leaf.detach();await wait(()=>!view.contentEl.isConnected,'工作台关闭');
  return {passed:results.length,results,measurements,screenshots};
 }catch(error){return {error:String(error?.message||error),stack:error?.stack,passed:results.length,results,screenshots};}
 finally{
  app.metadataCache.getFileCache=originalGetCache;
  try{await closeAdd();}catch{}
  const editor=view?.contentEl.querySelector('.wb-detail-editor');
  if(editor){for(let i=0;i<6;i++){const gate=editor.querySelector('.wb-gate button');if(gate){gate.click();await sleep(200);continue;}const close=editor.querySelector('[aria-label="关闭任务详情"]');if(!close)break;close.click();await sleep(200);}}
  for(const path of made.reverse()){try{const f=app.vault.getAbstractFileByPath(path);if(f)await app.vault.delete(f);}catch{}}
  try{if(todayPath){const file=app.vault.getAbstractFileByPath(todayPath);if(file){if(todayExisted)await app.vault.modify(file,todayOriginal);else await app.vault.delete(file);}}}catch{}
  for(const path of madeFolders.reverse()){const absolute=expected+'/'+path;if(require('fs').existsSync(absolute)&&require('fs').readdirSync(absolute).length===0)require('fs').rmdirSync(absolute);}
  if((app.customCss.theme||'')!==themeBefore)app.customCss.setTheme(themeBefore);
  document.body.classList.toggle('theme-dark',darkBefore);document.body.classList.toggle('theme-light',!darkBefore);
  p.settings=originalSettings;await p.save();p.data.invalidate();p.workbench.resetIndex();
  win.setSize(originalSize[0],originalSize[1]);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttled);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

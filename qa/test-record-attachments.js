(async()=>{
 const expected=globalThis.qaExpectedVault;
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['daily-workbench'];const original=structuredClone(p.settings);const results=[];
 const assert=(value,name)=>{if(!value)throw Error(name);results.push(name);};
 const wait=async(predicate,name)=>{for(let i=0;i<100;i++){if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('Timeout: '+name);};
 const screenshots=[];const made=[];
 const failures=[];
 const restore=async action=>{
  try{await action();}catch(error){failures.push(error);}
 };
 const removeEmptyFolder=async relativePath=>{
  const fs=require('fs').promises,path=require('path');
  const base=path.resolve(app.vault.adapter.basePath);
  const root=await fs.realpath(base);
  const target=path.resolve(root,relativePath);
  const child=path.relative(root,target);
  if(path.relative(base,root)||!child||path.isAbsolute(child)||child.split(path.sep)[0]==='..')throw Error('Fixture folder outside the QA vault');
  if(path.relative(target,await fs.realpath(target)))throw Error('Fixture folder resolves to another path');
  await fs.rmdir(target);
 };
 const attachmentBefore=app.vault.getConfig('attachmentFolderPath');
 const win=require('@electron/remote').getCurrentWindow();const originalSize=win.getSize();const maximized=win.isMaximized();
 const shot=async name=>{require('fs').mkdirSync(globalThis.qaCaptureRoot,{recursive:true});const path=globalThis.qaCaptureRoot+'/'+name+'.png';require('fs').writeFileSync(path,(await win.webContents.capturePage()).toPNG());screenshots.push(path);};
 const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
 const caret=(el,offset)=>{const locate=start=>{const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node;let last=el;let remaining=start;while((node=walker.nextNode())){last=node;if(remaining<=(node.textContent||'').length)return [node,remaining];remaining-=(node.textContent||'').length;}return [last,last===el?0:(last.textContent||'').length];};const a=locate(offset);document.getSelection().setBaseAndExtent(a[0],a[1],a[0],a[1]);};
 const pasteImage=el=>{el.focus();if(el.isContentEditable)caret(el,(el.textContent||'').length);else el.setSelectionRange((el.value||'').length,(el.value||'').length);const transfer=new DataTransfer();transfer.items.add(new File([bytes],'报错截图.png',{type:'image/png'}));el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));};
 const embedIn=text=>/!\[\[([^\]]+)\]\]/.exec(text);
 let createdFolder;
 let view;let leaf;let todayPath;let todayOriginal;let todayExisted=false;
 try{
  await p.save();
  app.vault.setConfig('attachmentFolderPath','Attachments');
  const target=await p.capture.preview('daily');todayPath=target.path;const today=app.vault.getAbstractFileByPath(todayPath);todayExisted=!!today;if(today)todayOriginal=await app.vault.read(today);
  if(maximized)win.unmaximize();win.setSize(1440,900);
  leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}app.workspace.setActiveLeaf(leaf,{focus:false});view=leaf.view;
  view.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();view.recordText='';view.recordRange='all';await view.render();
  const root=()=>view.contentEl;const field=()=>root().querySelector('[data-wb-focus="capture-input"]');const bar=()=>root().querySelector('.wb-attachment-bar');
  const input=(el,text)=>{el.focus();el.textContent=text;el.dispatchEvent(new Event('input',{bubbles:true}));};
  pasteImage(field());
  await wait(()=>bar()?.querySelector('.wb-attachment-chip'),'记录框出现附件预览片');
  const embed=embedIn(field().textContent);
  if(embed)made.push(embed[1]);
  assert(embed?.[1].startsWith('Attachments/'),'记录框使用 Obsidian 指定的附件目录');const savedPath=embed[1];
  const thumb=bar().querySelector('.wb-attachment-thumb');
  assert(thumb instanceof HTMLImageElement&&!!thumb.getAttribute('src'),'图片附件显示缩略图');
  assert(bar().querySelector('.wb-attachment-name')?.textContent===savedPath.split('/').pop(),'预览片显示文件名');
  const removeBtn=bar().querySelector('.wb-attachment-remove');
  assert(removeBtn&&getComputedStyle(removeBtn,'::after').position==='absolute'&&document.elementFromPoint(removeBtn.getBoundingClientRect().left-2,removeBtn.getBoundingClientRect().top+8)===removeBtn,'附件移除钮命中区扩到 24×24（视觉盒不变）');
  await shot('record-attachments-box');
  bar().querySelector('.wb-attachment-remove').click();
  await wait(()=>!bar()?.querySelector('.wb-attachment-chip'),'移除后预览片消失');
  assert(!field().textContent.includes(savedPath),'移除预览片同时删除正文嵌入引用');
  assert(app.vault.getAbstractFileByPath(savedPath),'移除引用不删除 Attachments 中的文件');
  pasteImage(field());
  await wait(()=>bar()?.querySelector('.wb-attachment-chip'),'再次粘贴重新出现预览片');
  const secondEmbed=embedIn(field().textContent);assert(secondEmbed,'再次粘贴写入新的嵌入引用');made.push(secondEmbed[1]);
  root().querySelector('[data-wb-focus="capture-submit"]').click();
  await wait(async()=>{const f=app.vault.getAbstractFileByPath(todayPath);return f&&(await app.vault.read(f)).includes('![['+secondEmbed[1]+']]');},'记录连附件引用写回日记');
  await wait(()=>!bar()?.querySelector('.wb-attachment-chip')&&field().textContent===''&&field().isContentEditable,'提交成功后清空预览条与输入');
  pasteImage(field());
  await wait(()=>bar()?.querySelectorAll('.wb-attachment-chip').length===1,'第三次粘贴保留单个预览片');
  made.push(embedIn(field().textContent)[1]);
  input(field(),field().textContent.replace(embedIn(field().textContent)[0],''));
  await wait(()=>!bar()?.querySelector('.wb-attachment-chip'),'手动删除正文引用后预览片同步消失');
  const cmdId=Object.keys(app.commands.commands).find(id=>app.commands.commands[id].name.includes('闪记'))||'daily-workbench:capture';
  app.commands.executeCommandById(cmdId);
  const flash=()=>document.querySelector('.modal-container .wb-record-input[aria-label="记录内容"]');
  const flashBar=()=>document.querySelector('.modal-container .wb-attachment-bar');
  await wait(()=>flash()&&document.querySelector('.modal-container .wb-hint')?.textContent.startsWith('写入：'),'闪记弹窗打开');assert(document.querySelectorAll('.modal-container .wb-capture-tools button').length===4&&document.querySelector('.modal-container .wb-hint')?.textContent.startsWith('写入：'),'闪记提供统一快捷工具栏与写入位置说明');
  const relativeFolder=todayPath.slice(0,todayPath.lastIndexOf('/')+1)+'QA Record Attachments';
  if(!app.vault.getAbstractFileByPath(relativeFolder))createdFolder=relativeFolder;
  app.vault.setConfig('attachmentFolderPath','./QA Record Attachments');
  pasteImage(flash());
  await wait(()=>flashBar()?.querySelector('.wb-attachment-chip'),'闪记出现附件预览片');
  const flashEmbed=embedIn(flash().textContent);
  if(flashEmbed)made.push(flashEmbed[1]);
  assert(flashEmbed?.[1].startsWith(relativeFolder+'/'),'闪记使用相对于目标日记的附件目录');
  assert(flashBar().querySelector('.wb-attachment-thumb') instanceof HTMLImageElement,'闪记图片附件显示缩略图');
  await shot('record-attachments-flash');
  flashBar().querySelector('.wb-attachment-remove').click();
  await wait(()=>!flashBar()?.querySelector('.wb-attachment-chip'),'闪记移除后预览片消失');
  assert(!flash().textContent.includes(flashEmbed[1]),'闪记移除同步删除正文引用');
  app.vault.setConfig('attachmentFolderPath','/');
  pasteImage(flash());
  await wait(()=>flashBar()?.querySelector('.wb-attachment-chip'),'根目录附件出现预览片');
  const rootEmbed=embedIn(flash().textContent);
  if(rootEmbed)made.push(rootEmbed[1]);
  assert(rootEmbed&&!rootEmbed[1].includes('/')&&app.vault.getAbstractFileByPath(rootEmbed[1]),'根目录设置将新附件保存到库根目录');
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  await wait(()=>!flash(),'闪记弹窗关闭');
 }catch(error){failures.push(error);}
 finally{
  await restore(()=>{
   for(const button of document.querySelectorAll('.modal-container .modal-close-button'))button.click();
   if(leaf)leaf.detach();
  });
  await restore(async()=>{
   const file=todayPath&&app.vault.getAbstractFileByPath(todayPath);
   if(file){if(todayExisted)await app.vault.modify(file,todayOriginal);else await app.vault.delete(file);}
  });
  for(const path of made.reverse())await restore(async()=>{
   const file=app.vault.getAbstractFileByPath(path);
   if(file)await app.vault.delete(file);
  });
  await restore(async()=>{
   if(createdFolder&&await app.vault.adapter.exists(createdFolder))await removeEmptyFolder(createdFolder);
  });
  await restore(()=>app.vault.setConfig('attachmentFolderPath',attachmentBefore));
  await restore(async()=>{p.settings=original;await p.save();});
  await restore(()=>{p.data.invalidate();p.records.resetIndex();});
  await restore(()=>{win.setSize(originalSize[0],originalSize[1]);if(maximized)win.maximize();});
 }
 if(failures.length)return {
  error:failures.map(error=>String(error?.message??error)).join('\n'),
  stack:failures.map(error=>error?.stack).filter(Boolean).join('\n\n'),
  passed:results.length,results,
 };
 return {passed:results.length,results,screenshots};
})()

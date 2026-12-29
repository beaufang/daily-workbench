(async()=>{
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 let plugin=app.plugins.plugins['daily-workbench'],view;
 const manager=app.hotkeyManager,linkCommand='editor:insert-link';
 const saved=['editor:toggle-bold','editor:toggle-italics',linkCommand].map(id=>[id,manager.getHotkeys(id)]);
 const original=structuredClone(plugin.settings),results=[];
 const assert=(passed,name)=>{if(!passed)throw Error(name);results.push(name);};
 const wait=async(predicate,name)=>{for(let i=0;i<100;i++){const value=await predicate();if(value)return value;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('Timeout: '+name);};
 const openHome=async()=>{let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}await leaf.loadIfDeferred();app.workspace.setActiveLeaf(leaf,{focus:false});leaf.view.taskScope={scope:'list',list:'工作'};await leaf.view.render();return leaf.view;};
 const modalUi=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/qa-modal.js','utf8'));
 const daily=await plugin.workbench.preview();
 const read=async()=>await app.vault.adapter.exists(daily.path)?await app.vault.adapter.read(daily.path):'';
 const backup=await read(),existed=await app.vault.adapter.exists(daily.path);
 const get=key=>view.contentEl.querySelector('[data-wb-focus="'+key+'"]');
 const form=()=>document.querySelector('.modal-container .wb-modal');
 const field=label=>form().querySelector('[aria-label="'+label+'"]');
 const set=(el,text,start=text.length,end=start)=>{el.focus();el.value=text;el.setSelectionRange(start,end);el.dispatchEvent(new Event('input',{bubbles:true}));};
 const press=(el,key,extra={})=>el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}));
 const mod=navigator.platform.startsWith('Mac')?{metaKey:true}:{ctrlKey:true};
 const keyboard=require('@electron/remote').getCurrentWindow().webContents.debugger;
 const realKey=async(key,code,virtualKey)=>{
  keyboard.attach('1.3');
  try{for(const type of ['rawKeyDown','keyUp'])await keyboard.sendCommand('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:virtualKey,modifiers:mod.metaKey?4:2});}
  finally{keyboard.detach();}
 };
 const url='https://example.invalid/task-format';
 const finishLink=()=>document.execCommand('insertText',false,url);
 const findTask=async title=>[...(await plugin.workbench.snapshot()).byId.values()].find(row=>row.title===title);
 try{
  for(const [id] of saved)manager.removeHotkeys(id);
  view=await openHome();
  const picker=get('quick-list');picker.value='工作';picker.dispatchEvent(new Event('change',{bubbles:true}));
  const quick=get('quick-add');
  set(quick,'QA 快速 链接 后文',6,8);
  await realKey('k','KeyK',75);
  await wait(()=>quick.value==='QA 快速 [链接]() 后文','原生 Ctrl+K 插入链接');
  assert(quick.selectionStart===11&&quick.selectionEnd===11,'常驻添加保留前后文，选中文字成为链接文字，光标进入网址位置');
  await realKey('z','KeyZ',90);await wait(()=>quick.value==='QA 快速 链接 后文','原生撤销');
  assert(quick.value==='QA 快速 链接 后文','快捷键只产生一次可撤销的输入编辑');
  set(quick,'QA 快速 链接 后文',6,8);press(quick,'k',mod);finishLink();press(quick,'Enter');
  await wait(async()=>(await read()).includes('QA 快速 [链接]('+url+') 后文'),'常驻添加写回');
  const root=await wait(()=>findTask('QA 快速 [链接]('+url+') 后文'),'常驻添加快照');
  assert(!!await wait(()=>view.contentEl.querySelector('[data-wb-id="'+root.id+'"] a[href="'+url+'"]'),'常驻添加链接渲染'),'写回的内联链接在任务行中可点击');
  get('step-add-entry-'+root.id).click();
  const child=await wait(()=>get('step-add-'+root.id),'行内子任务');
  set(child,'QA 内联子任务',3,8);press(child,'i',mod);
  assert(child.value==='QA *内联子任务*','行内子任务支持斜体');
  press(child,'Enter');await wait(async()=>(await read()).includes('QA *内联子任务*'),'行内子任务写回');
  assert((await read()).includes('  - [ ] QA *内联子任务*'),'格式化的子任务保留日记层级');

  const step=()=>get('step-add-'+root.id);
  await wait(()=>get('step-add-entry-'+root.id)&&!step(),'Enter 添加后自动收起');
  assert(!step(),'单条添加无需额外按 Esc');
  get('step-add-entry-'+root.id).click();
  set(await wait(step,'再次添加子任务'),'QA 连续录入');press(step(),'Enter',{shiftKey:true});
  await wait(()=>step()&&!step().value&&document.activeElement===step(),'连续添加后保留输入焦点');
  assert((await read()).includes('  - [ ] QA 连续录入'),'Shift+Enter 写回后可继续添加');
  set(step(),'QA 点击连加');get('step-more-'+root.id).click();
  await wait(()=>step()&&!step().value&&document.activeElement===step(),'点击添加并继续后保留输入焦点');
  assert((await read()).includes('  - [ ] QA 点击连加'),'点击添加并继续写回子任务');
  set(step(),'QA 最后一条');get('step-save-'+root.id).click();
  await wait(()=>!step()&&get('step-add-entry-'+root.id),'点击添加后收起');
  assert((await read()).includes('  - [ ] QA 最后一条'),'点击添加保存最后一条');
  get('step-add-entry-'+root.id).click();
  set(await wait(step,'点击取消前的输入'),'QA 未提交');get('step-cancel-'+root.id).click();
  await wait(()=>!step(),'点击取消后收起');
  assert(!(await read()).includes('QA 未提交'),'点击取消不会写回草稿');

  app.commands.executeCommandById('daily-workbench:add-task');await wait(form,'新增任务表单');
  const title=field('名称'),steps=field('子任务（可选）'),note=field('备注');
  set(title,'');press(title,'k',mod);
  assert(title.value==='[]()'&&title.selectionStart===1&&title.selectionEnd===1,'无选区时插入链接语法，光标停在链接文字位置');
  set(title,'QA 表单链接',0,7);press(title,'k',mod);finishLink();
  assert(title.value==='[QA 表单链接]('+url+')','新增任务表单名称支持插入完整的外链');
  const outline='QA 子任务\n  QA 孙任务';set(steps,outline,outline.indexOf('孙任务'),outline.length);press(steps,'b',mod);
  assert(steps.value==='QA 子任务\n  QA **孙任务**','子任务大纲内格式化保留换行和缩进');
  const custom={...mod,shiftKey:true};
  manager.setHotkeys(linkCommand,[{modifiers:['Mod','Shift'],key:'J'}]);set(note,'QA 备注',3,5);press(note,'k',mod);
  assert(note.value==='QA 备注','Obsidian 自定义按键替换默认链接按键');
  note.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));press(note,'j',custom);
  assert(note.value==='QA 备注','中文输入法组合期间暂缓格式化');
  note.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));press(note,'j',custom);
  assert(note.value==='QA [备注]()'&&note.selectionStart===8,'自定义按键在打开的表单中立即生效');
  const transfer=new DataTransfer();transfer.setData('text/plain',url);
  const paste=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:transfer});note.dispatchEvent(paste);
  assert(!paste.defaultPrevented,'在 Markdown 链接的括号中粘贴网址时保留普通粘贴');
  finishLink();
  await wait(()=>!form().querySelector('.wb-primary').disabled,'新增表单可以提交');
  await realKey('Enter','Enter',13);
  await wait(()=>!form(),'新增表单快捷键保存');
  assert((await read()).includes('QA [备注]('+url+')')&&(await read()).includes('    - [ ] QA **孙任务**'),'Ctrl+Enter 提交后备注链接与孙任务格式写回日记');

  const added=await wait(()=>findTask('QA 表单链接'),'查找保存的外链任务');
  await wait(()=>get('title-'+added.id),'已创建任务入口');get('title-'+added.id).click();
  const name=await wait(()=>get('detail-name'),'任务详情');
  const reference=get('detail-link');set(name,name.value);press(name,'j',custom);
  assert(document.activeElement===reference&&reference.value===url&&reference.selectionEnd===url.length&&reference.selectionStart===0,'已有引用时从名称聚焦并选中原网址');
  const renamed='QA 表单链接改名';
  set(name,renamed);press(name,'j',custom);
  await wait(async()=>(await read()).includes(renamed)&&view.contentEl.querySelector('.wb-insp-sync.is-saved'),'改名失焦写回完成');
  const refreshedReference=get('detail-link');
  assert(document.activeElement===refreshedReference&&refreshedReference.selectionStart===0&&refreshedReference.selectionEnd===url.length,'名称失焦刷新后引用仍保持全选');
  assert(!!view.containerEl.querySelector('.wb-toast-undo'),'详情改名后仍可从提示撤销');
  const edit=plugin.workbench.edit;let unpause;
  const paused=new Promise(resolve=>{unpause=resolve;});
  plugin.workbench.edit=async function(...args){await paused;return edit.apply(this,args);};
  const newestTitle='QA 表单链接再次改名',replacement=url+'#replacement';
  try{
   const currentName=get('detail-name');set(currentName,newestTitle);press(currentName,'j',custom);
   await wait(()=>view.contentEl.querySelector('.wb-insp-sync')?.textContent.includes('正在同步'),'改名进入写回');
   const pendingReference=get('detail-link');set(pendingReference,replacement,0,replacement.length);
   pendingReference.setSelectionRange(0,replacement.length,'backward');
   unpause();
   await wait(async()=>(await read()).includes(newestTitle)&&view.contentEl.querySelector('.wb-insp-sync.is-saved'),'在途改名写回完成');
   const currentReference=get('detail-link');
   await view.render();
   const selectedReference=get('detail-link');
   assert(document.activeElement===selectedReference&&currentReference.value===replacement&&selectedReference.value===replacement&&selectedReference.selectionStart===0&&selectedReference.selectionEnd===replacement.length&&selectedReference.selectionDirection==='backward','在途写回保留引用焦点、新草稿和反向选区');
   press(selectedReference,'Enter',mod);
   await wait(async()=>(await read()).includes(replacement)&&view.contentEl.querySelector('.wb-insp-sync.is-saved'),'新引用单独写回');
  }finally{unpause();plugin.workbench.edit=edit;}
  let finishWrite;
  const writing=new Promise(resolve=>{finishWrite=resolve;});
  plugin.workbench.edit=async function(...args){await writing;return edit.apply(this,args);};
  try{
   const nextName=get('detail-name');set(nextName,'QA 表单链接等待写回');press(nextName,'j',custom);
   await wait(()=>view.contentEl.querySelector('.wb-insp-sync')?.textContent.includes('正在同步'),'新一轮写回已开始');
   set(get('detail-link'),url+'#queued');
   get('detail-note').focus();
   finishWrite();
   await wait(async()=>(await read()).includes(url+'#queued')&&view.contentEl.querySelector('.wb-insp-sync.is-saved'),'写回期间失焦的引用进入后续保存');
   assert((await read()).includes('QA 表单链接等待写回'),'顺序写回保留名称和后续引用');
   assert(document.activeElement===get('detail-note'),'顺序写回后焦点停留在用户切换到的备注框');
  }finally{finishWrite();plugin.workbench.edit=edit;}
  let continueWrite,editCount=0;
  const gate=new Promise(resolve=>{continueWrite=resolve;});
  plugin.workbench.edit=async function(...args){editCount++;await gate;return edit.apply(this,args);};
  try{
   const originalName=get('detail-name').value;
   set(get('detail-name'),'QA 会被撤回的标题');press(get('detail-name'),'j',custom);
   await wait(()=>editCount===1,'临时标题开始写回');
   set(get('detail-name'),originalName);get('detail-link').focus();
   continueWrite();
   await wait(async()=>editCount===2&&!(await read()).includes('QA 会被撤回的标题')&&view.contentEl.querySelector('.wb-insp-sync.is-saved'),'在途恢复原标题也会顺序写回');
   assert(get('detail-name').value===originalName,'在途恢复原标题保留表单与日记一致');
  }finally{continueWrite();plugin.workbench.edit=edit;}
  await view.render();
  const detailNote=get('detail-note');
  manager.setHotkeys(linkCommand,[]);set(detailNote,'QA 更新',3,5);press(detailNote,'k',mod);press(detailNote,'j',custom);
  assert(detailNote.value==='QA 更新','显式解绑后任务输入不触发插入链接');
  manager.removeHotkeys(linkCommand);press(detailNote,'k',mod);
  assert(detailNote.value==='QA [更新]()'&&detailNote.selectionStart===8,'详情备注快捷键插入链接并把光标放入网址');
  detailNote.setRangeText(url,detailNote.selectionStart,detailNote.selectionEnd,'end');
  detailNote.dispatchEvent(new Event('input',{bubbles:true}));
  assert(detailNote.value==='QA [更新]('+url+')'&&!(await read()).includes('QA [更新]('+url+')'),'详情备注插入链接保留在输入中，等待同步');
  await realKey('Enter','Enter',13);
  await wait(async()=>(await read()).includes('QA [更新]('+url+')')&&view.contentEl.querySelector('.wb-insp-sync.is-saved'),'详情快捷键保存');
  assert(!!get('detail-note'),'详情即时同步后保持打开');
  await app.plugins.disablePlugin('daily-workbench');await app.plugins.enablePlugin('daily-workbench');
  plugin=app.plugins.plugins['daily-workbench'];view=await openHome();
  await wait(()=>get('title-'+added.id),'重载后任务入口');get('title-'+added.id).click();
  assert((await wait(()=>get('detail-note'),'重载后备注')).value==='QA [更新]('+url+')','重载后从日记恢复已保存的备注链接');
  const commitEdit=plugin.workbench.edit;let resumeClose;
  const closeGate=new Promise(resolve=>{resumeClose=resolve;});
  plugin.workbench.edit=async function(...args){await closeGate;return commitEdit.apply(this,args);};
  try{
   set(get('detail-name'),'QA 关闭前开始的保存');get('detail-close').click();
   await wait(()=>view.contentEl.querySelector('.wb-insp-sync')?.textContent.includes('正在同步'),'关闭时开始保存');
   set(get('detail-name'),'QA 关闭时继续编辑');
   resumeClose();
   const outcome=await wait(async()=>{
    const text=await read(),name=get('detail-name');
    const saved=text.includes('QA 关闭时继续编辑');
    if(saved||text.includes('QA 关闭前开始的保存')){
     if(!name||view.contentEl.querySelector('.wb-insp-sync.is-saved'))return {name,saved};
    }
    const error=view.contentEl.querySelector('.wb-insp-sync.is-error');
    if(error)throw Error('关闭测试发生写回错误：'+view.contentEl.querySelector('.wb-form-status')?.textContent);
    return null;
   },'关闭时的写回结束');
   assert(outcome.saved||outcome.name?.value==='QA 关闭时继续编辑','关闭期间的新草稿已写回或仍在详情中');
   get('detail-close')?.click();
   await wait(async()=>(await read()).includes('QA 关闭时继续编辑')&&!get('detail-note'),'再次关闭保存剩余草稿');
  }finally{resumeClose();plugin.workbench.edit=commitEdit;}
  return {passed:results.length,results};
 }catch(error){return {error:String(error),stack:error.stack,results};}
 finally{
  for(const [id,keys] of saved){if(keys===undefined)manager.removeHotkeys(id);else manager.setHotkeys(id,keys);}
  await modalUi.closeModals();
  const file=app.vault.getFileByPath(daily.path);
  if(file){if(existed)await app.vault.modify(file,backup);else await app.vault.delete(file);}
  plugin.settings=original;await plugin.save();plugin.data.invalidate();plugin.workbench.resetIndex();
 }
})()

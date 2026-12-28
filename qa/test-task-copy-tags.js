(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,results,assert,wait,read,write,cleanup,click,menu,submenu,type,key,home,definitions}=qa;
 const target=await p.workbench.preview();
 const today=qa.dateFrom(target.path);
 const tomorrow=qa.dateShift(today,1);
 const view=await home();
 const {root,q,control,row}=definitions(view);
 const copied=[];
 const origClipboard=navigator.clipboard;
 const origWriteText=origClipboard?.writeText?.bind(origClipboard);
 let clipboardPatched=false;
 if(origClipboard&&origWriteText){
  try{
   Object.defineProperty(origClipboard,'writeText',{
    configurable:true,
    writable:true,
    value:async text=>{copied.push(String(text));},
   });
   clipboardPatched=true;
  }catch{
   clipboardPatched=false;
  }
 }
 const tagModal=()=>document.querySelector('.modal-container .modal-content.wb-task-tags');
 const tagControl=name=>tagModal()?.querySelector('[data-wb-focus="'+name+'"]');
 const filterPop=()=>document.querySelector('.wb-task-filter-popup:popover-open');
 const windowRef=require('@electron/remote').getCurrentWindow();
 const capture=async name=>{
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const image=await windowRef.webContents.capturePage();
  assert(!image.isEmpty(),name+' 截图可读');
  require('fs').writeFileSync(globalThis.qaCaptureRoot+'/'+name+'.png',image.toPNG());
 };
 try{
  const seed=[
   '## 记录',
   '### 08:15:00',
   'QA 复制与标签夹具',
   '',
   '## 工作台',
   '### 工作',
   '- [/] QA 主线任务 ⏫ ⏳ '+today+' 📅 '+tomorrow+' <!-- wb:focus --> <!-- wb:id=qa-ct-root -->',
   '  - [ ] QA 子任务项 <!-- wb:id=qa-ct-child -->',
   '- [ ] QA 第二条任务 <!-- wb:id=qa-ct-other -->',
   '',
  ].join('\n');
  await write(target.path,seed);
  view.mode='dual';
  view.taskScope={scope:'list',list:'学习'};
  await view.render();
  await wait(()=>control('filters-toggle'),'学习清单就绪');

  await click(()=>control('filters-toggle'),'打开无标签清单筛选浮层');
  await wait(()=>filterPop(),'筛选浮层可见');
  assert(![...filterPop().querySelectorAll('.wb-tfp-title')].some(el=>el.textContent.trim()==='标签'),'无标签任务时不展示标签筛选区');
  key(filterPop(),'Escape');
  await wait(()=>!filterPop(),'关闭无标签筛选浮层');

  view.taskScope={scope:'list',list:'工作'};
  await view.render();
  await wait(()=>row('qa-ct-root')&&row('qa-ct-other'),'夹具任务渲染完成');

  await click(()=>control('source-qa-ct-root'),'打开方案 A 任务菜单');
  await wait(()=>qa.menuTitles().some(el=>el.textContent.trim()==='编辑详情'),'一级菜单打开');
  const topTitles=qa.menuTitles().map(el=>el.textContent.trim());
  assert(topTitles.length<=13,'方案 A 一级菜单精简在 13 项以内（实际 '+topTitles.length+' 项）');
  assert(topTitles.some(t=>/^复制/.test(t))&&topTitles.some(t=>/^排期与属性/.test(t)),'一级菜单包含复制与排期与属性分组');
  assert(!topTitles.includes('设置优先级')&&!topTitles.includes('设置重复')&&!topTitles.includes('置顶任务'),'低频属性已收纳至排期与属性子菜单');

  await submenu('复制','复制任务文本');
  await wait(()=>view.containerEl.querySelector('.wb-toast')?.textContent.includes('已复制任务文本'),'单条纯文本复制提示出现');
  if(clipboardPatched){
   assert(copied.at(-1)==='QA 主线任务','单条纯文本复制不含日期优先级与内部注释');
  }

  await click(()=>control('source-qa-ct-root'),'再次打开任务菜单复制 Markdown');
  await submenu('复制','复制为 Markdown');
  await wait(()=>view.containerEl.querySelector('.wb-toast')?.textContent.includes('已复制为 Markdown'),'单条 Markdown 复制提示出现');
  if(clipboardPatched){
   assert(copied.at(-1)==='- [/] QA 主线任务','单条 Markdown 复制保留进行中状态并剥离内部注释');
  }

  await click(()=>control('source-qa-ct-root'),'打开任务菜单设置标签');
  await submenu('排期与属性','设置标签');
  await wait(()=>tagModal()&&tagControl('tag-modal-input'),'设置标签弹窗打开');
  type(tagControl('tag-modal-input'),'bug');
  key(tagControl('tag-modal-input'),'Enter');
  await wait(()=>tagModal().textContent.includes('#bug'),'回车添加 #bug 预览');
  await capture('task-copy-tags-modal');
  await click(()=>tagControl('tag-modal-save'),'保存单条任务标签');
  await wait(()=>!tagModal(),'标签弹窗关闭');
  await wait(async()=>(await read(target.path)).includes('QA 主线任务 #bug'),'单条标签写回今日日记');

  await click(()=>control('filters-toggle'),'有标签后打开筛选浮层');
  await wait(()=>filterPop()&&filterPop().querySelector('.wb-tfp-tag-pill'),'筛选浮层自动浮现标签区');
  const bugPill=[...filterPop().querySelectorAll('.wb-tfp-tag-pill')].find(el=>el.textContent.includes('#bug'));
  assert(!!bugPill&&bugPill.textContent.includes('1'),'标签筛选显示 #bug 计数');
  await capture('task-copy-tags-filter');
  bugPill.click();
  await wait(()=>row('qa-ct-root')&&!row('qa-ct-other'),'点击 #bug 仅显示命中任务');
  assert(q('.wb-filter-chip')?.textContent.includes('#bug'),'筛选条展示当前标签胶囊');
  await click(()=>q('.wb-filter-chip'),'清除标签筛选');
  await wait(()=>row('qa-ct-root')&&row('qa-ct-other'),'清除标签筛选后恢复全部任务');

  await click(()=>control('title-qa-ct-root'),'打开任务详情');
  await wait(()=>q('.wb-task-detail')&&control('detail-copy')&&control('detail-tags'),'任务详情包含复制与标签入口');
  assert(q('.wb-task-detail .wb-insp-tag-chip')?.textContent.includes('#bug'),'任务详情展示 #bug 标签胶囊');
  await click(()=>control('detail-copy'),'点击详情复制菜单');
  await menu('复制任务文本');
  await wait(()=>view.containerEl.querySelector('.wb-toast')?.textContent.includes('已复制任务文本'),'详情复制任务文本成功');
  if(clipboardPatched){
   assert(copied.at(-1)==='QA 主线任务 #bug','详情复制输出最新任务文本');
  }
  await click(()=>control('detail-close'),'关闭任务详情');
  await wait(()=>!q('.wb-task-detail'),'详情关闭');

  await click(()=>control('filters-toggle'),'打开筛选进入多选');
  await click(()=>filterPop()?.querySelector('[data-wb-focus="batch-toggle"]'),'进入批量选择');
  await wait(()=>control('select-qa-ct-root')&&control('select-qa-ct-child')&&control('select-qa-ct-other'),'多选复选框就绪');
  await click(()=>control('select-qa-ct-root'),'勾选主线任务');
  await click(()=>control('select-qa-ct-child'),'勾选子任务');
  await click(()=>control('select-qa-ct-other'),'勾选第二条任务');
  await wait(()=>control('batch-copy')&&control('batch-tags'),'批量操作栏展示复制与标签按钮');

  await click(()=>control('batch-copy'),'打开批量复制菜单');
  await menu(/复制任务文本/);
  await wait(()=>view.containerEl.querySelector('.wb-toast')?.textContent.includes('已复制 3 条任务文本'),'批量纯文本复制提示');
  if(clipboardPatched){
   assert(copied.at(-1)==='QA 主线任务 #bug\nQA 子任务项\nQA 第二条任务','批量纯文本按列表顺序输出 3 行');
  }

  await click(()=>control('batch-copy'),'再次打开批量复制菜单');
  await menu(/复制为 Markdown/);
  await wait(()=>view.containerEl.querySelector('.wb-toast')?.textContent.includes('已复制 3 条任务为 Markdown'),'批量 Markdown 复制提示');
  if(clipboardPatched){
   assert(copied.at(-1)==='- [/] QA 主线任务 #bug\n  - [ ] QA 子任务项\n- [ ] QA 第二条任务','批量 Markdown 保留父子相对缩进与状态');
  }

  await click(()=>control('batch-tags'),'打开批量标签弹窗');
  await wait(()=>tagModal()&&tagControl('tag-modal-input'),'批量标签弹窗就绪');
  type(tagControl('tag-modal-input'),'发版');
  key(tagControl('tag-modal-input'),'Enter');
  await click(()=>tagControl('tag-modal-save'),'保存批量标签');
  await wait(()=>!tagModal(),'批量标签弹窗关闭');
  await wait(async()=>{
   const text=await read(target.path);
   return text.includes('QA 主线任务 #bug #发版')&&text.includes('QA 子任务项 #发版')&&text.includes('QA 第二条任务 #发版');
  },'批量添加 #发版 写回全部选中任务');

  const undoBtn=await wait(()=>view.containerEl.querySelector('.wb-toast-undo'),'批量标签后显示一键撤销');
  undoBtn.click();
  await wait(async()=>!(await read(target.path)).includes('#发版'),'一键撤销还原全部批量标签写回');
  assert(!(await read(target.path)).includes('#发版'),'撤销后原日记不再残留 #发版');
 }finally{
  if(clipboardPatched&&origClipboard&&origWriteText){
   try{Object.defineProperty(origClipboard,'writeText',{configurable:true,writable:true,value:origWriteText});}catch{}
  }
  await cleanup();
 }
 return {passed:true,results};
})()

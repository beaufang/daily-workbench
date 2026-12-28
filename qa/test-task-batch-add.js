(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,results,assert,wait,read,write,cleanup,click,menu,type,key,closeModal,home,definitions}=qa;
 const target=await p.workbench.preview();
 const today=qa.dateFrom(target.path);
 const tomorrow=qa.dateShift(today,1);
 const plus2=qa.dateShift(today,2);
 const view=await home();
 const {root,q,control,row}=definitions(view);
 const modal=()=>document.querySelector('.modal-container .modal-content.wb-batch-add');
 const modalControl=name=>modal()?.querySelector('[data-wb-focus="'+name+'"]');
 const setSelect=(el,value)=>{el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));};
 const setDate=(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));};
 const goalDir='Notes/QA-Batch-Goals';
 const goalTitle='QA批添目标'+Date.now().toString(36);
 const goalPath=goalDir+'/'+goalTitle+'.md';
 const goalBaseline={folder:p.settings.longTermGoalsFolder,lastGoalPath:p.settings.lastGoalPath};
 let goalCreated=false;
 let dirCreated=false;
 try{
  const seed=[
   '## 记录',
   '### 08:10:00',
   'QA 批量添加夹具',
   '',
   '## 工作台',
   '### 工作',
   '- [ ] QA 既有任务 <!-- wb:id=qa-batch-seed -->',
   '',
  ].join('\n');
  await write(target.path,seed);
  view.mode='dual';
  view.taskScope={scope:'list',list:'工作'};
  await view.render();
  await wait(()=>row('qa-batch-seed')&&control('quick-batch-add'),'工作清单与批量添加入口就绪');

  await click(()=>control('quick-batch-add'),'点击快速添加旁批量添加按钮');
  await wait(()=>modal()&&modalControl('batch-add-input')&&modal().textContent.includes('写入：'),'批量添加弹窗打开并加载写入位置');

  type(modalControl('batch-add-input'),'一层\n  二层\n    三层\n      四层');
  await wait(()=>modal().querySelector('.wb-batch-preview.has-errors'),'四层大纲触发错误预览');
  assert(modal().querySelector('.wb-batch-preview').textContent.includes('第 4 行')&&modalControl('batch-add-submit').disabled,'超出三层时标出行号并禁用提交');

  setSelect(modalControl('batch-add-priority'),'high');
  setDate(modalControl('batch-add-due'),tomorrow);
  if(!modalControl('batch-add-focus').checked)modalControl('batch-add-focus').click();
  const outline=[
   '- [ ] QA 批添主线',
   '  - [/] QA 子任务一 @计划今天',
   '    1. QA 孙任务一 !低',
   '  * QA 子任务二',
   '2) QA 跨清单任务 #学习 !最高 @'+plus2,
  ].join('\n');
  type(modalControl('batch-add-input'),outline);
  await wait(()=>!modal().querySelector('.wb-batch-preview.has-errors')&&modalControl('batch-add-submit').textContent.includes('5'),'预览通过并统计 5 条任务');
  assert(modal().querySelector('.wb-batch-preview').textContent.includes('2 条根任务')&&modal().querySelector('.wb-batch-preview').textContent.includes('2 条子任务')&&modal().querySelector('.wb-batch-preview').textContent.includes('1 条孙任务'),'预览准确统计三层数量');

  const beforeBatch=await read(target.path);
  await click(()=>modalControl('batch-add-submit'),'提交批量添加任务');
  await wait(()=>!modal(),'批量添加弹窗关闭');
  await wait(async()=>{
   const text=await read(target.path);
   return text.includes('QA 批添主线')&&text.includes('QA 跨清单任务');
  },'批量任务写入今日日记');

  const afterBatch=await read(target.path);
  assert(afterBatch.includes('### 工作')&&afterBatch.includes('### 学习'),'单行 #清单 将任务分流到对应清单小节');
  const snap1=await p.workbench.snapshot(true);
  const mainRoot=snap1.items.find(item=>item.title==='QA 批添主线');
  const studyRoot=snap1.items.find(item=>item.title==='QA 跨清单任务');
  assert(!!mainRoot&&mainRoot.priority==='high'&&mainRoot.due===tomorrow&&mainRoot.focused,'顶层根任务继承公共默认优先级、截止日期与聚焦');
  assert(mainRoot.children.length===2&&mainRoot.children[0].state==='doing'&&mainRoot.children[0].scheduled===today&&mainRoot.children[0].priority==='normal'&&!mainRoot.children[0].focused,'子任务不误继承顶层默认并应用单行覆盖');
  assert(mainRoot.children[0].children.length===1&&mainRoot.children[0].children[0].priority==='low'&&mainRoot.children[0].children[0].depth===3,'孙任务正确落为第 3 层并应用单行优先级');
  assert(!!studyRoot&&studyRoot.list==='学习'&&studyRoot.priority==='highest'&&studyRoot.due===plus2&&studyRoot.focused,'跨清单根任务单行覆盖生效并保留未覆盖默认');

  const undoBtn=await wait(()=>view.containerEl.querySelector('.wb-toast-undo'),'轻提示撤销按钮出现');
  undoBtn.click();
  await wait(async()=>await read(target.path)===beforeBatch,'一键撤销整批任务逐字节还原日记');
  assert(await read(target.path)===beforeBatch,'整批撤销后日记与写入前逐字节一致');

  assert(!!app.commands.commands['daily-workbench:batch-add-tasks'],'已注册批量添加任务命令');
  app.commands.executeCommandById('daily-workbench:batch-add-tasks');
  await wait(()=>modal()&&modalControl('batch-add-input')&&modal().textContent.includes('写入：'),'命令面板打开批量添加弹窗');
  type(modalControl('batch-add-input'),'QA 命令根任务\n  QA 命令初始子任务');
  await wait(()=>!modalControl('batch-add-submit').disabled,'命令批量提交就绪');
  await click(()=>modalControl('batch-add-submit'),'提交命令批量任务');
  await wait(()=>!modal(),'命令批量弹窗关闭');
  const cmdRoot=await wait(async()=>(await p.workbench.snapshot(true)).items.find(item=>item.title==='QA 命令根任务'),'命令根任务落盘');
  view.taskScope={scope:'list',list:cmdRoot.list};
  await view.render();
  await wait(()=>row(cmdRoot.id),'命令根任务在列表可见');

  await click(()=>control('source-'+cmdRoot.id),'打开根任务行菜单');
  await menu('层级与移动…');
  await menu('批量添加子任务…');
  await wait(()=>modal()&&modal().closest('.modal')?.querySelector('.modal-title')?.textContent.includes('批量添加子任务'),'行菜单打开批量添加子任务弹窗');
  setSelect(modalControl('batch-add-priority'),'medium');
  if(!modalControl('batch-add-descendants').checked)modalControl('batch-add-descendants').click();
  type(modalControl('batch-add-input'),'QA 批量子一\n  QA 批量孙一\nQA 批量子二');
  await wait(()=>modalControl('batch-add-submit').textContent.includes('3'),'批量子任务预览统计 3 条');
  await click(()=>modalControl('batch-add-submit'),'提交批量子任务');
  await wait(()=>!modal(),'批量子任务弹窗关闭');
  const afterSubs=await wait(async()=>{
   const node=(await p.workbench.snapshot(true)).byId.get(cmdRoot.id);
   return node&&node.children.length===3?node:null;
  },'根任务新增 2 条子任务与 1 条孙任务');
  const subOne=afterSubs.children.find(child=>child.title==='QA 批量子一');
  assert(!!subOne&&subOne.priority==='medium'&&subOne.children.length===1&&subOne.children[0].priority==='medium','开启应用到下级后子任务与孙任务均继承公共默认');

  await view.render();
  await wait(()=>control('title-'+subOne.id),'新增子任务行可见');
  await click(()=>control('title-'+subOne.id),'打开子任务详情');
  await wait(()=>q('.wb-task-detail')&&control('detail-batch-add-sub'),'详情子任务区显示批量添加入口');
  await click(()=>control('detail-batch-add-sub'),'点击详情批量添加孙任务');
  await wait(()=>modal()&&modal().closest('.modal')?.querySelector('.modal-title')?.textContent.includes('批量添加孙任务'),'详情打开批量添加孙任务弹窗');
  type(modalControl('batch-add-input'),'QA 孙 A\n  QA 越界第四层');
  await wait(()=>modal().querySelector('.wb-batch-preview.has-errors'),'孙任务模式拦截缩进');
  assert(modal().querySelector('.wb-batch-preview').textContent.includes('孙任务')&&modalControl('batch-add-submit').disabled,'孙任务模式禁止继续缩进');
  type(modalControl('batch-add-input'),'QA 孙 A\nQA 孙 B !高');
  await wait(()=>!modalControl('batch-add-submit').disabled&&modalControl('batch-add-submit').textContent.includes('2'),'平级孙任务可提交');
  await click(()=>modalControl('batch-add-submit'),'提交批量孙任务');
  await wait(()=>!modal(),'批量孙任务弹窗关闭');
  const afterGrand=await wait(async()=>{
   const node=(await p.workbench.snapshot(true)).byId.get(subOne.id);
   return node&&node.children.length===3?node:null;
  },'子任务下成功追加 2 条孙任务');
  assert(afterGrand.children.some(child=>child.title==='QA 孙 B'&&child.priority==='high'&&child.depth===3),'孙任务写回日记并保留单行高优先级');
  await click(()=>control('detail-close'),'关闭任务详情');
  await wait(()=>!q('.wb-task-detail'),'任务详情已关闭');

  if(!app.vault.getAbstractFileByPath(goalDir)){
   const parts=goalDir.split('/');
   for(let i=1;i<=parts.length;i++){
    const partial=parts.slice(0,i).join('/');
    if(!app.vault.getAbstractFileByPath(partial))await app.vault.createFolder(partial);
   }
   dirCreated=true;
  }
  p.settings.longTermGoalsFolder=goalDir;
  await p.save();
  const goalSeed=[
   '---',
   'type: long-term-goal',
   'status: active',
   'created: '+today,
   '---',
   '',
   '## 任务',
   '- [ ] QA 目标既有任务 <!-- wb:id=qa-goal-seed -->',
   '',
  ].join('\n');
  await app.vault.create(goalPath,goalSeed);
  goalCreated=true;
  p.data.invalidate(goalPath);
  await view.render();
  await click(()=>control('long-term-goals'),'切到长期目标页签');
  const goalCard=await wait(()=>Array.from(root.querySelectorAll('[data-wb-goal-path]')).find(el=>el.dataset.wbGoalPath===goalPath),'新建目标出现在列表');
  goalCard.click();
  await wait(()=>control('quick-batch-add')&&control('goal-menu'),'目标详情任务页显示批量添加入口');
  await click(()=>control('goal-menu'),'打开目标更多菜单');
  await menu('批量添加任务…');
  await wait(()=>modal()&&modal().textContent.includes(goalPath),'目标批量添加弹窗锁定目标笔记');
  type(modalControl('batch-add-input'),'QA 目标里程碑一 !高\n  QA 目标拆解一步\nQA 目标里程碑二 *');
  await wait(()=>modalControl('batch-add-submit').textContent.includes('3'),'目标批量预览统计 3 条');
  await click(()=>modalControl('batch-add-submit'),'提交目标批量任务');
  await wait(()=>!modal(),'目标批量添加弹窗关闭');
  await wait(async()=>(await read(goalPath))?.includes('QA 目标里程碑一')&&(await read(goalPath))?.includes('QA 目标拆解一步'),'目标批量任务写回目标笔记');
  const goalWritten=await read(goalPath);
  assert(goalWritten.includes('  - [ ] QA 目标拆解一步')&&goalWritten.includes('QA 目标里程碑二')&&goalWritten.includes('wb:focus'),'目标笔记写入多任务与子任务及属性');
  const goalUndo=await wait(()=>view.containerEl.querySelector('.wb-toast-undo'),'目标批添撤销按钮出现');
  goalUndo.click();
  await wait(async()=>await read(goalPath)===goalSeed,'撤销目标批量添加恢复目标笔记');
  assert(await read(goalPath)===goalSeed,'目标批量撤销后逐字节恢复');

  const access=window.qaHomeAccess?.summary();
  if(access){
   assert(access.blocked===0,'没有禁止访问');
   assert(access.broadEnumeration===0,'没有全库枚举');
  }
  return {passed:results.length,results,access};
 }finally{
  if(modal())await closeModal(modal(),'收尾关闭批量添加弹窗').catch(()=>{});
  if(goalCreated){
   const file=app.vault.getAbstractFileByPath(goalPath);
   if(file)await app.vault.delete(file).catch(()=>{});
  }
  if(dirCreated){
   await new Promise(resolve=>setTimeout(resolve,80));
   const folder=app.vault.getAbstractFileByPath(goalDir);
   if(folder&&!folder.children?.length)await app.vault.delete(folder).catch(()=>{});
  }
  p.settings.longTermGoalsFolder=goalBaseline.folder;
  p.settings.lastGoalPath=goalBaseline.lastGoalPath;
  await p.save().catch(()=>{});
  await cleanup();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

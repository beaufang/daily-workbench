(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench||!p?.records||!p?.iterations||!p?.courses)throw Error('Workbench build not loaded');
 const win=require('@electron/remote').getCurrentWindow();const throttle=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const results=[];const assert=(value,name)=>{if(!value)throw Error(name);results.push(name);};
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<120;i++){if(await predicate())return;await sleep(60);}throw Error('Timeout: '+name);};
 const until=async(predicate,name)=>{for(let i=0;i<120;i++){if(await predicate())return;await sleep(80);}throw Error('Timeout: '+name);};
 const write=async(target,text)=>{const parts=target.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const found=app.vault.getAbstractFileByPath(target);if(found)await app.vault.modify(found,text);else await app.vault.create(target,text);};
 const remove=async target=>{const file=app.vault.getAbstractFileByPath(target);if(file)await app.vault.delete(file);};
 const modal=()=>document.querySelector('.modal-container .modal-content.wb-modal')||document.querySelector('.modal-content.wb-modal');
 const mbutton=text=>[...document.querySelectorAll('.modal-content.wb-modal button')].find(b=>b.textContent.trim()===text);
 const menuClick=async text=>{await wait(()=>document.querySelector('.menu-item'),'menu '+text);const item=[...document.querySelectorAll('.menu-item')].find(el=>el.textContent.trim()===text);if(!item)throw Error('Missing menu item '+text);item.click();};
 const dailyPath='Daily/Workbench/2026-12-05.md';
 const iterationPath='Notes/Workbench/QA 恢复迭代.md';
 const catalogPath='Notes/Workbench/Learning/恢复课程-课程目录.md';
 const courseRecordPath='Notes/Workbench/Learning/恢复课程-学习记录.md';
 const demoFiles=[dailyPath,iterationPath,catalogPath,courseRecordPath];
 let attachment='';let view;
 let patched='';
 const patch=async(name,instance)=>{patched=name;instance.snapshot=async()=>{throw new Error('QA synthetic '+name+' failure');};};
 const unpatch=instance=>{if(patched)delete instance.snapshot;patched='';};
 try{
  window.qaHomeAccess?.reset();
  for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();
  await write(dailyPath,['## 工作台','### 工作',
   '- [ ] 恢复根任务 <!-- wb:id=recover-root -->',
   '  - [ ] 恢复阶段 <!-- wb:id=recover-stage -->',
   '    - [ ] 恢复孙任务甲 <!-- wb:id=recover-a -->',
   '    - [x] 恢复孙任务乙 ✅ 2026-10-08 <!-- wb:id=recover-b -->',
   '- [ ] 恢复带截止任务 📅 2026-12-01 <!-- wb:id=recover-due -->',
   '- [ ] 恢复长标题任务：这是一条需要在窄屏里完整换行显示、不能被省略号截断的验收标题 <!-- wb:id=recover-long -->',
   '- [ ] 恢复第二条 <!-- wb:id=recover-second -->',
   '','## 记录','','### 09:10','QA 恢复样例记录',''].join('\n'));
  await write(iterationPath,['---','categories:','  - "[[需求迭代]]"','状态: 进行中','转测日期: 2026-12-01','上线日期: 2026-12-10','---','## 需求文档','','## 记录',''].join('\n'));
  await write(catalogPath,['---','course: 恢复课程','type: catalog','created: 2026-10-01','---','# 恢复课程 课程目录','','1. [[Notes/Workbench/Learning/恢复课程-第01课|01 · 恢复第一课]] —— 恢复断言。',''].join('\n'));
  await write(courseRecordPath,['---','course: 恢复课程','type: record','created: 2026-10-01','---','# 恢复课程 学习记录','','## 当前路线','','1. **恢复第一课** — 讲义。','','## 下一次从哪里开始','','先读 [[Notes/Workbench/Learning/恢复课程-第01课|0001 · 恢复第一课]]。','','- 恢复检查一：说出一个要点。',''].join('\n'));
  p.data.invalidate();p.workbench.resetIndex();p.records.resetIndex();
  let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}
  app.workspace.setActiveLeaf?.(leaf,{focus:false});
  view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  const root=()=>view.contentEl;
  const pane=mod=>root().querySelector('.wb-pane[data-wb-mod="'+mod+'"]');
  const live=()=>view.containerEl.querySelector('.wb-live');
  const item=id=>root().querySelector('.wb-item[data-wb-id="'+id+'"]');
  const sub=id=>root().querySelector('.wb-subtask[data-wb-id="'+id+'"]');
  const rowOf=id=>item(id)||sub(id);
  const gate=id=>rowOf(id)?.querySelector('.wb-gate');
  const gateText=id=>gate(id)?.querySelector('.wb-gate-text')?.textContent||'';
  const pressGate=(id,text)=>{const target=[...(gate(id)?.querySelectorAll('button')||[])].find(el=>el.textContent.trim()===text);if(!target)throw Error('Missing gate button '+text);target.click();};

  view.module='tasks';view.taskScope={scope:'list',list:'工作'};p.settings.taskViews={};view.taskViews.clear();view.filtersOpen={};view.searchOpen={};view.collapsedSteps=new Set();view.stepAdd=undefined;view.selecting=undefined;view.gate=undefined;view.pendingFocus=undefined;view.echo=undefined;view.undoAction=undefined;view.message='';view.rowError=undefined;
  await view.render();
  await wait(()=>item('recover-root'),'recovery task rows');
  assert(live()&&!root().contains(live()),'工作台常驻播报区位于内容区之外');
  assert(live().getAttribute('role')==='status'&&live().getAttribute('aria-live')==='polite'&&live().getAttribute('aria-atomic')==='true','常驻播报区声明 status/polite/atomic');
  assert(!root().querySelector('.wb-status[role="status"]'),'重建式状态行不再重复声明 role=status');

  const widthBefore=view.contentEl.style.width;
  view.contentEl.style.width='384px';await sleep(120);await view.render();
  await wait(()=>pane('tasks').getBoundingClientRect().width<=400,'narrow task pane');
  const longTitle=item('recover-long')?.querySelector('.wb-item-title');
  assert(!!longTitle,'窄屏长标题任务仍渲染');
  const titleStyle=getComputedStyle(longTitle);
  assert(titleStyle.whiteSpace==='normal'&&titleStyle.textOverflow==='clip','窄屏任务标题允许换行且不显示省略号');
  assert(longTitle.scrollHeight>parseFloat(titleStyle.lineHeight)*1.4,'长标题在窄屏完整换行（'+longTitle.scrollHeight+'px）');
  const paneBody=pane('tasks').querySelector('.wb-pane-body');
  assert(paneBody.scrollWidth<=paneBody.clientWidth+1,'窄屏长标题不产生横向溢出');
  view.contentEl.style.width=widthBefore;await sleep(120);await view.render();

  sub('recover-stage').querySelector('.wb-checkbox').click();
  await wait(()=>gate('recover-stage'),'completion gate');
  assert(!!gate('recover-stage'),'有未完成子任务时先出完成闸门');
  assert(gateText('recover-stage')==='还有 1 项子任务未完成','闸门写明未完成的子任务数');
  assert((await p.workbench.snapshot()).byId.get('recover-stage').state==='pending','闸门出现前不写入完成状态');
  await until(()=>document.activeElement?.dataset?.wbFocus==='gate-confirm-recover-stage','gate focus');
  assert(document.activeElement?.dataset?.wbFocus==='gate-confirm-recover-stage','闸门把焦点放到「仍然完成」');
  await until(()=>live().textContent.includes('还有 1 项子任务未完成'),'gate announcement');
  assert(live().textContent.includes('完成「恢复阶段」前需确认')&&live().textContent.includes('按 Esc 取消'),'闸门通过常驻播报区说明后果与退出方式');
  pressGate('recover-stage','先不');
  await until(()=>!gate('recover-stage'),'gate dismissed');
  await until(()=>document.activeElement?.dataset?.wbFocus==='check-recover-stage','gate cancel focus');
  assert(document.activeElement?.dataset?.wbFocus==='check-recover-stage','取消闸门后焦点回到该行复选框');

  sub('recover-a').querySelector('.wb-checkbox').click();
  await wait(()=>gate('recover-stage'),'offer gate');
  assert(gateText('recover-stage')==='子任务已全部完成（2/2）','最后一个子任务完成后提示完成父任务');
  await until(()=>document.activeElement?.dataset?.wbFocus==='gate-confirm-recover-stage','offer focus');
  await until(()=>live().textContent.includes('子任务已全部完成，确认完成「恢复阶段」？'),'offer announcement');
  assert(live().textContent.includes('子任务已全部完成，确认完成「恢复阶段」？'),'完成建议同样经常驻播报区播报');
  pressGate('recover-stage','先不');
  await until(()=>!gate('recover-stage'),'offer dismissed');
  assert((await p.workbench.snapshot()).byId.get('recover-stage').state==='pending','拒绝完成建议后父任务保持未完成');
  sub('recover-a').querySelector('.wb-checkbox').click();
  await until(async()=>{p.data.invalidate(dailyPath);return (await p.workbench.snapshot()).byId.get('recover-a')?.state==='pending';},'reopen child');

  await patch('workbench',p.workbench);
  await view.render();
  await wait(()=>pane('tasks')?.querySelector('.wb-recovery.is-stale'),'stale task recovery');
  const taskRecovery=pane('tasks').querySelector('.wb-recovery');
  assert(taskRecovery.classList.contains('is-stale'),'任务读取失败时标出内容来自上次成功读取');
  assert(taskRecovery.textContent.includes('日记来源尚未就绪'),'任务恢复面板说明来源问题');
  assert(taskRecovery.textContent.includes('以下是上次成功读取的内容，可能不完整。'),'任务恢复面板说明缓存可能不完整');
  assert(!!item('recover-root'),'任务读取失败时保留上次成功的任务树');
  assert([...taskRecovery.querySelectorAll('button')].some(b=>b.textContent.trim()==='重新读取'),'任务恢复面板提供重新读取');
  unpatch(p.workbench);
  [...taskRecovery.querySelectorAll('button')].find(b=>b.textContent.trim()==='重新读取').click();
  await wait(()=>!pane('tasks')?.querySelector('.wb-recovery'),'task recovery cleared');
  assert(!!item('recover-root'),'重新读取成功后恢复实时任务列表');

  view.module='requirements';await view.render();
  await until(()=>[...root().querySelectorAll('.wb-iter-card')].some(el=>el.textContent.includes('QA 恢复迭代')),'iteration card');
  assert(!!pane('requirements'),'需求模块可驱动');
  await patch('iterations',p.iterations);
  await view.render();
  await wait(()=>pane('requirements')?.querySelector('.wb-recovery.is-stale'),'stale iteration recovery');
  const iterRecovery=pane('requirements').querySelector('.wb-recovery');
  assert(iterRecovery.classList.contains('is-stale'),'需求读取失败时标出缓存态');
  assert([...root().querySelectorAll('.wb-iter-card')].some(el=>el.textContent.includes('QA 恢复迭代')),'需求读取失败时保留上次成功的看板');
  unpatch(p.iterations);
  [...iterRecovery.querySelectorAll('button')].find(b=>b.textContent.trim()==='重新读取').click();
  await until(()=>!pane('requirements')?.querySelector('.wb-recovery'),'iteration recovery cleared');
  assert([...root().querySelectorAll('.wb-iter-card')].some(el=>el.textContent.includes('QA 恢复迭代')),'重新读取后需求看板保持可用');

  view.module='course';await view.render();
  await until(()=>[...root().querySelectorAll('.wb-course-row')].some(el=>el.textContent.includes('恢复课程')),'course row');
  await patch('courses',p.courses);
  await view.render();
  await wait(()=>pane('course')?.querySelector('.wb-recovery.is-stale'),'stale course recovery');
  const courseRecovery=pane('course').querySelector('.wb-recovery');
  assert(courseRecovery.classList.contains('is-stale'),'课程读取失败时标出缓存态');
  assert([...root().querySelectorAll('.wb-course-row')].some(el=>el.textContent.includes('恢复课程')),'课程读取失败时保留上次成功的课程行');
  unpatch(p.courses);
  [...courseRecovery.querySelectorAll('button')].find(b=>b.textContent.trim()==='重新读取').click();
  await until(()=>!pane('course')?.querySelector('.wb-recovery'),'course recovery cleared');
  assert([...root().querySelectorAll('.wb-course-row')].some(el=>el.textContent.includes('恢复课程')),'重新读取后课程列表保持可用');

  view.module='records';view.recordText='';view.recordRange='all';view.recordLimit=20;view.recordMessage='';view.recordUndo=undefined;
  await view.render();
  const recordRow=()=>[...root().querySelectorAll('.wb-record')].find(el=>el.textContent.includes('QA 恢复样例记录'));
  await until(()=>!!recordRow(),'record row');
  await patch('records',p.records);
  await view.render();
  await wait(()=>root().querySelector('.wb-record-error'),'record error');
  const recordError=root().querySelector('.wb-record-error');
  assert(recordError.textContent.includes('记录读取失败，请重试。'),'记录读取失败时给出可重试的错误说明');
  assert(recordError.textContent.includes('以下是上次成功读取的记录，可能不完整。'),'记录读取失败时说明缓存来源');
  assert(!!recordRow(),'记录读取失败时保留上次成功的记录');
  unpatch(p.records);
  [...recordError.querySelectorAll('button')].find(b=>b.textContent.trim()==='重试读取').click();
  await until(()=>!root().querySelector('.wb-record-error'),'record error cleared');
  assert(!!recordRow(),'重试读取后记录恢复');

  view.module='tasks';await view.render();
  await wait(()=>item('recover-root'),'tasks for batch');
  root().querySelector('.wb-select-toggle').click();
  await wait(()=>root().querySelector('[data-wb-focus="select-recover-second"]'),'selection mode');
  root().querySelector('[data-wb-focus="select-recover-second"]').click();
  await wait(()=>root().querySelector('.wb-batch-count')?.textContent==='已选 1 项','batch selection');
  assert(root().querySelector('.wb-batch-count').textContent==='已选 1 项','批量栏显示选中数量');
  root().querySelector('.wb-batch-danger').click();
  await wait(()=>modal(),'batch delete proposal');
  assert(document.querySelector('.modal-container .modal-title')?.textContent==='删除任务？','批量删除先出确认框');
  modal().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await sleep(250);
  assert(!!modal(),'批量删除弹窗内任意 Enter 不会直接执行删除');
  assert((await p.data.read(dailyPath)).includes('恢复第二条'),'未确认时日记保持不变');
  mbutton('先不').click();
  await wait(()=>!modal(),'batch proposal dismissed');
  await sleep(200);
  assert((await p.data.read(dailyPath)).includes('恢复第二条'),'取消批量删除后任务仍在日记中');
  [...root().querySelectorAll('.wb-batch button')].find(b=>b.textContent.trim()==='退出选择').click();
  await wait(()=>!root().querySelector('.wb-batch'),'selection exited');

  root().querySelector('[data-wb-focus="date-recover-due"]').click();
  await menuClick('选日期…');
  await wait(()=>modal(),'due date modal');
  const dueInput=modal().querySelector('input[aria-label="截止日期"]');
  assert(dueInput?.value==='2026-12-01','截止日期弹窗带入当前日期');
  assert(modal().textContent.includes('留空不会清除日期'),'截止日期弹窗说明留空不会清除');
  assert(!!mbutton('清除日期')&&!mbutton('清除日期').hidden,'已有截止日期时提供显式清除');
  dueInput.value='';dueInput.dispatchEvent(new Event('input',{bubbles:true}));
  await sleep(60);
  assert(mbutton('保存').disabled,'清空日期后保存按钮禁用');
  modal().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await sleep(200);
  assert(!!modal(),'截止日期弹窗内任意 Enter 不会静默清空日期');
  assert((await p.data.read(dailyPath)).includes('📅 2026-12-01'),'未确认时截止日期保持不变');
  mbutton('取消').click();
  await wait(()=>!modal(),'due modal closed');

  view.module='records';await view.render();
  await until(()=>!!recordRow(),'record for attachment');
  recordRow().querySelector('.wb-record-menu').click();
  await menuClick('编辑内容');
  await wait(()=>modal(),'record edit modal');
  const editInput=modal().querySelector('.wb-record-input');
  assert(!!editInput,'记录编辑提供可拖入的输入区');
  editInput.focus();
  const selection=window.getSelection();const range=document.createRange();range.selectNodeContents(editInput);range.collapse(false);selection.removeAllRanges();selection.addRange(range);
  const transfer=new DataTransfer();transfer.items.add(new File(['qa'],'qa-recovery.png',{type:'image/png'}));
  editInput.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:transfer}));
  assert(editInput.classList.contains('is-dropping'),'拖入文件时输入区给出落点反馈');
  editInput.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
  await until(()=>/!\[\[Attachments\/[^\]]+\]\]/.test(editInput.textContent),'attachment embed');
  attachment=(editInput.textContent.match(/!\[\[(Attachments\/[^\]]+)\]\]/)||[])[1];
  assert(!!attachment,'拖入截图后插入附件引用');
  const saved=app.vault.getAbstractFileByPath(attachment);
  assert(!!saved&&saved.stat.size===2,'附件写入 Attachments');
  mbutton('取消').click();
  await wait(()=>modal()?.querySelector('.wb-modal-gate'),'unsaved gate after attachment');
  assert(modal().querySelector('.wb-gate-text')?.textContent==='有未保存的修改','拖入附件后关闭先出未保存闸门');
  mbutton('放弃修改').click();
  await wait(()=>!modal(),'record edit closed');
  await remove(attachment);attachment='';
  return {passed:results.length,results};
 }finally{
  if(patched){delete p.workbench.snapshot;delete p.records.snapshot;delete p.iterations.snapshot;delete p.courses.snapshot;patched='';}
  for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();
  for(const b of document.querySelectorAll('.modal-content.wb-modal button'))if(b.textContent.trim()==='放弃修改')b.click();
  if(attachment)await remove(attachment);
  for(const target of demoFiles)await remove(target);
  p.data.invalidate();p.workbench.resetIndex();p.records.resetIndex();
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;
  if(current){current.recordText='';current.recordRange='all';current.recordLimit=20;current.recordMessage='';current.recordUndo=undefined;current.taskScope={scope:'list',list:'工作'};current.taskViews.clear();current.filtersOpen={};current.pendingFocus=undefined;current.rowError=undefined;current.message='';current.deletion=undefined;current.gate=undefined;current.module='records';window.clearTimeout(current.searchTimer);current.searchTimer=undefined;current.lastSearch=undefined;await current.render();}
  win.webContents.setBackgroundThrottling(throttle);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

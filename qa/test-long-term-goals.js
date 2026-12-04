(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin,assert,results,read,wait,click,home,type}=qa;
 const directory='QA-Long-Term-Goals';
 const goal=directory+'/副业验证.md';
 const ordinary=directory+'/普通笔记.md';
 const originalFolder=plugin.settings.longTermGoalsFolder;
 const originalVaultTasks=structuredClone(plugin.settings.vaultTasks);
 const viewType='obsidian-home-long-term-goals';
 const goals=()=>app.workspace.getLeavesOfType(viewType)[0]?.view.contentEl;
 const action=(name,root=goals())=>root?.querySelector('[data-wb-goal-action="'+name+'"]');
 const act=name=>click(()=>action(name),name);
 const currentStatus=()=>goals()?.querySelector('[data-wb-goal-status]')?.dataset.wbGoalStatus;
 const modal=()=>document.querySelector('.wb-goal-modal');
 const save=async (value,field='input')=>{
  const input=await wait(()=>modal()?.querySelector(field),'目标表单');
  type(input,value);
  await click(()=>modal()?.querySelector('button[type="submit"]'),'提交目标表单');
  await wait(()=>!modal(),'目标表单保存关闭');
 };
 const row=text=>[...goals()?.querySelectorAll('.wb-goals-task')??[]].find(el=>el.textContent.includes(text));
 const openGoal=()=>click(()=>[...goals()?.querySelectorAll('[data-wb-goal-path]')??[]].find(el=>el.dataset.wbGoalPath===goal),'打开副业验证目标');
 const checkStatus=async (status,expected)=>{
  await wait(()=>currentStatus()===status,expected);
  const data=await read(goal);
  assert(data.includes('status: '+status),expected+'写回状态');
  assert((status==='active')===!/^closed_on:/m.test(data),expected+'关闭日期符合状态');
  return data;
 };
 if(app.vault.getAbstractFileByPath(directory))throw Error('目标测试目录已占用');
 try{
  plugin.settings.longTermGoalsFolder=directory;
  plugin.settings.vaultTasks={enabled:true,folders:[directory]};
  await plugin.save();
  const view=await home();
  await click(()=>view.contentEl.querySelector('[data-wb-focus="long-term-goals"]'),'任务栏打开长期目标');
  await act('create');
  await save('副业验证');
  const initial=await checkStatus('active','创建目标');
  assert(initial.includes('type: long-term-goal'),'目标笔记保存约定类型');
  assert(/^created: ['"]?\d{4}-\d{2}-\d{2}/m.test(initial),'目标笔记保存创建日期');
  assert(await read(goal)!==null,'首次建目标创建目录和独立文件');

  await act('add-task');
  await save('验证需求 📅 2027-01-03');
  await click(()=>action('add-child',row('验证需求')),'添加子任务');
  await save('联系试用者');
  await click(()=>action('add-child',row('联系试用者')),'添加孙任务');
  await save('发送邀请');
  const taskText=await read(goal);
  assert(/^- \[ \] 验证需求 📅 2027-01-03 <!-- wb:id=/m.test(taskText),'根任务与截止日写入目标文件');
  assert(/^  - \[ \] 联系试用者 <!-- wb:id=/m.test(taskText),'子任务使用两格缩进和稳定 ID');
  assert(/^    - \[ \] 发送邀请 <!-- wb:id=/m.test(taskText),'孙任务使用四格缩进和稳定 ID');
  assert(!action('add-child',row('发送邀请')),'三层任务可执行且层级受限');
  await click(()=>row('发送邀请')?.querySelector('input[type=checkbox]'),'完成孙任务');
  await wait(()=>row('发送邀请')?.querySelector('input').checked,'孙任务完成显示');
  assert(/- \[x\] 发送邀请 ✅ \d{4}-\d{2}-\d{2}/.test(await read(goal)),'孙任务完成写回独立日期');
  assert(currentStatus()==='active','目标状态独立于任务状态');
  await act('add-progress');
  await save('首次访谈排上日程。\n下次核对使用场景。','textarea');
  const progress=await read(goal);
  assert(progress.includes('## 进展')&&progress.includes('首次访谈排上日程。\n  下次核对使用场景。'),'多行尝试结果写入原笔记');

  const goalFile=app.vault.getAbstractFileByPath(goal);
  await app.vault.modify(goalFile,progress.replace('status: active','status: active\ncustom: 保留此属性').replace('## 任务\n','## 任务\n\n- [ ] 手写试验\n'));
  await click(()=>row('手写试验')?.querySelector('input[type=checkbox]'),'完成手写任务');
  const beforeClose=await read(goal);
  assert(/- \[x\] 手写试验 ✅ \d{4}-\d{2}-\d{2} <!-- wb:id=/.test(beforeClose),'手写任务首次完成时获得 ID');
  await act('abandon');
  const closed=await checkStatus('abandoned','废弃目标');
  assert(closed.slice(closed.indexOf('## 任务'))===beforeClose.slice(beforeClose.indexOf('## 任务')),'废弃保留原任务和进展');
  assert(closed.includes('custom: 保留此属性'),'关闭保留自定义属性');
  assert(row('联系试用者')?.querySelector('input').disabled,'归档目标保留未完成任务');
  await act('back');
  await act('active');
  assert(!goals().querySelector('[data-wb-goal-path]'),'废弃目标从进行中移出');
  await act('archived');
  await openGoal();
  await act('reopen');
  await checkStatus('active','重新开启目标');

  await app.vault.create(ordinary,'- [ ] 普通笔记复选框\n');
  const workbench=await home();
  await click(()=>workbench.contentEl.querySelector('[data-wb-focus="smart-all"]'),'打开日常全部任务');
  const aggregated=await wait(()=>{
   const details=workbench.contentEl.querySelector('.wb-vault-tasks');
   if(details&&!details.open)details.querySelector('summary')?.click();
   const body=details?.querySelector('.wb-vault-tasks-body');
   return body?.textContent.includes('普通笔记复选框')&&body;
  },'其他笔记任务可见');
  assert(!aggregated.textContent.includes('验证需求'),'长期目标任务与其他笔记任务隔离');
  assert(!Array.from(workbench.contentEl.querySelectorAll('.wb-item')).some(item=>item.textContent.includes('验证需求')),'长期目标任务与日记视图隔离');
  await click(()=>workbench.contentEl.querySelector('[data-wb-focus="long-term-goals"]'),'返回长期目标');
  await act('complete');
  await checkStatus('completed','完成目标');
  app.workspace.getLeavesOfType(viewType)[0].detach();
  await app.plugins.disablePlugin('obsidian-home');
  await app.plugins.enablePlugin('obsidian-home');
  assert(app.plugins.plugins['obsidian-home'].settings.longTermGoalsFolder===directory,'重载后恢复目标目录');
  app.commands.executeCommandById('obsidian-home:long-term-goals');
  await act('archived');
  await openGoal();
  await checkStatus('completed','重载后恢复归档目标');
  assert(goals().querySelector('.wb-goals-progress')?.textContent.includes('下次核对使用场景'),'重载后进展从原笔记恢复');
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const image=await require('@electron/remote').getCurrentWindow().webContents.capturePage();
  assert(!image.isEmpty(),'目标界面可截图复核');
  require('fs').writeFileSync(globalThis.qaCaptureRoot+'/long-term-goals.png',image.toPNG());
 }catch(error){
  return {error:error.message,stack:error.stack,results};
 }finally{
  modal()?.closest('.modal')?.querySelector('.modal-close-button')?.click();
  for(const leaf of app.workspace.getLeavesOfType(viewType))leaf.detach();
  for(const path of [goal,ordinary]){
   const file=app.vault.getAbstractFileByPath(path);
   if(file)await app.vault.delete(file);
  }
  const folder=app.vault.getAbstractFileByPath(directory);
  if(folder?.children?.length===0){
   const fs=require('fs').promises,path=require('path');
   const root=path.resolve(globalThis.qaExpectedVault);
   const target=path.join(root,directory);
   if(await fs.realpath(target)!==target||await fs.realpath(root)!==root)throw Error('目标测试目录解析到其他路径');
   await fs.rmdir(target);
  }
  const current=app.plugins.plugins['obsidian-home'];
  if(current){
   current.settings.longTermGoalsFolder=originalFolder;
   current.settings.vaultTasks=originalVaultTasks;
   await current.save();
  }
 }
 return {passed:results.length,results};
})().catch(error=>({error:error.message,stack:error.stack}));

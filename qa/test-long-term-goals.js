(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin,assert,results,read,wait,click,home,type,key,menu}=qa;
 const directory='Notes/长期目标';
 const goal=directory+'/副业验证.md';
 const ordinary=directory+'/普通笔记.md';
 const baseline={folder:plugin.settings.longTermGoalsFolder,vaultTasks:structuredClone(plugin.settings.vaultTasks)};
 let view;
 const root=()=>view?.contentEl;
 const control=(name,host=root())=>host?.querySelector('[data-wb-focus="'+name+'"]');
 const act=name=>click(()=>control(name),name);
 const status=()=>root()?.querySelector('.wb-goal-heading[data-wb-goal-status]')?.dataset.wbGoalStatus;
 const goalLink=()=>[...root()?.querySelectorAll('[data-wb-goal-path]')??[]].find(el=>el.dataset.wbGoalPath===goal);
 const title=text=>[...root()?.querySelectorAll('.wb-item-title,.wb-subtask-title')??[]].find(el=>el.textContent.trim()===text);
 const row=text=>title(text)?.closest('[data-wb-id]');
 const step=text=>click(()=>control('step-add-entry-'+row(text)?.dataset.wbId,row(text)),'添加 '+text+' 的子任务');
 const enter=async(name,text,host)=>{
  const input=await wait(()=>control(name,host?.()),name);
  type(input,text);key(input,'Enter');
 };
 const currentBody=text=>text.slice(text.indexOf('## 任务'));
 const window=require('@electron/remote').getCurrentWindow();
 const capture=async name=>{
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const image=await window.webContents.capturePage();
  assert(!image.isEmpty(),name+' 截图可读');
  require('fs').writeFileSync(globalThis.qaCaptureRoot+'/'+name+'.png',image.toPNG());
 };
 const changeStatus=async(label,expected)=>{
  await act('goal-menu');await menu(label);
  await wait(()=>status()===expected,label);
  const text=await read(goal);
  assert(text.includes('status: '+expected),label+'写入状态');
  assert((expected==='active')===!/^closed_on:/m.test(text),label+'写入关闭日期');
  return text;
 };
 if(app.vault.getAbstractFileByPath(directory))throw Error('目标测试目录已占用');
 try{
  plugin.settings.longTermGoalsFolder='';
  plugin.settings.vaultTasks={enabled:true,folders:[directory]};
  await plugin.save();
  view=await home();
  const leafCount=app.workspace.getLeavesOfType('obsidian-home').length;
  await act('long-term-goals');
  await wait(()=>control('goal-create'),'目标列表');
  assert(!app.vault.getAbstractFileByPath(directory)&&!control('goal-create').disabled,'未配置目录时可直接新建目标');
  assert(control('smart-all').nextElementSibling===control('long-term-goals'),'目标排在全部任务右侧');
  assert(control('long-term-goals').getAttribute('aria-selected')==='true','任务栏内显示选中的目标范围');
  assert(root().querySelector('.wb-col-records'),'目标范围沿用工作台双栏');
  await act('goal-create');
  const form=await wait(()=>document.querySelector('.wb-modal form'),'新建目标表单');
  type(form.querySelector('input'),'副业验证');
  await click(()=>form.querySelector('button[type="submit"]'),'提交新目标');
  await wait(()=>status()==='active','打开新建目标');
  await wait(()=>control('quick-add')?.ownerDocument.activeElement===control('quick-add'),'新建后聚焦任务录入');
  const initial=await read(goal);
  assert(initial.includes('type: long-term-goal')&&initial.includes('status: active'),'独立目标笔记写入属性');
  assert(/^created: ['"]?\d{4}-\d{2}-\d{2}/m.test(initial),'目标笔记写入创建日期');
  assert(!initial.includes('## 进展'),'新建目标正文只初始化任务段落');
  assert(!root().textContent.includes('记录进展'),'目标任务区域没有进展卡片入口');
  assert(app.workspace.getLeavesOfType('obsidian-home').length===leafCount&&app.workspace.getLeavesOfType('obsidian-home-long-term-goals').length===0,'目标进入当前工作台');

  await enter('quick-add','验证需求 !高 @今天');
  await wait(()=>row('验证需求'),'快速添加任务行');
  const today=await wait(async()=>/(?:📅 )(\d{4}-\d{2}-\d{2})/.exec(await read(goal))?.[1],'任务截止日期');
  const created=await read(goal);
  assert(/^- \[ \] 验证需求 .*⏫.*📅/m.test(created),'快速录入支持日期和优先级并写回目标');
  const id=row('验证需求').dataset.wbId;
  const tasksApi=app.plugins.plugins['obsidian-tasks-plugin']?.apiV1;
  const findInTasks=()=>tasksApi.queryTasks('due today\npriority is high\nhas created date').some(task=>task.originalMarkdown.includes('wb:id='+id+' '));
  await wait(findInTasks,'Tasks 按原生字段找到目标任务');
  assert(findInTasks(),'目标写回格式可按 Tasks 的创建日、截止日和优先级查询');
  await step('验证需求');await enter('step-add-'+id,'联系试用者');
  const childId=await wait(()=>row('联系试用者')?.dataset.wbId,'子任务行');
  await step('联系试用者');await enter('step-add-'+childId,'发送邀请');
  const leafId=await wait(()=>row('发送邀请')?.dataset.wbId,'孙任务行');
  const tree=await read(goal);
  assert(/^  - \[ \] 联系试用者 .+wb:id=/m.test(tree),'子任务使用同一文件两格缩进');
  assert(/^    - \[ \] 发送邀请 .+wb:id=/m.test(tree),'孙任务使用同一文件四格缩进');
  assert(!control('step-add-entry-'+leafId,row('发送邀请')),'孙任务限制三层');
  await act('check-'+leafId);
  await wait(async()=>/- \[x\] 发送邀请 .*✅ \d{4}-\d{2}-\d{2}/.test(await read(goal)),'孙任务勾选写回');
  assert(status()==='active','完成任务不变更目标状态');

  await click(()=>title('验证需求'),'打开原有任务详情');
  const name=await wait(()=>control('detail-name'),'目标任务详情内容');
  type(name,'验证副业需求');key(name,'Enter',{ctrlKey:true});
  await wait(async()=> (await read(goal)).includes('验证副业需求'),'详情标题写回目标');
  assert(root().querySelector('.wb-task-detail'),'同一任务详情容器');
  await act('detail-due');await menu('明天');
  await wait(async()=>{const text=await read(goal);return text.includes('📅 ')&&!text.includes('📅 '+today);},'详情改期写回目标');
  assert((await read(goal)).includes('验证副业需求'),'详情编辑保留目标任务');
  await act('detail-close');
  await wait(()=>!control('detail-name'),'关闭目标任务详情');
  await enter('quick-add','今天核对样例 !中 @今天 *');
  await wait(()=>row('今天核对样例'),'目标内关注的今日到期任务');
  assert((await read(goal)).split('\n').some(line=>line.includes('今天核对样例')&&line.includes('📅 '+today)&&line.includes('wb:focus')),'关注和今日到期写入目标文件');
  await click(()=>row('今天核对样例')?.querySelector('[aria-label="标记为进行中"]'),'开始处理目标任务');
  await wait(()=>control('now-title')?.textContent.includes('今天核对样例'),'目标内使用专注条');
  assert(!control('now-progress'),'目标专注条也省去进展操作');
  await act('now-stop');
  await wait(()=>!control('now-title'),'结束专注并保留任务');
  await capture('goals-in-workbench');
  const originalSize=window.getSize();
  try{
   window.setSize(820,originalSize[1]);
   await wait(()=>control('narrow-tasks'),'进入窄屏布局');
   if(control('narrow-tasks').getAttribute('aria-pressed')!=='true')await act('narrow-tasks');
   await wait(()=>root().querySelector('.wb-narrow-switch')&&control('long-term-goals')?.getAttribute('aria-selected')==='true'&&row('验证副业需求'),'窄屏保留当前目标');
   assert(control('smart-all').nextElementSibling===control('long-term-goals'),'窄屏目标入口在全部任务右侧');
   await capture('goals-in-workbench-narrow');
  }finally{window.setSize(...originalSize);}
  await wait(()=>root().querySelector('.wb-col-records')&&control('quick-add'),'恢复双栏目标区');

  const goalFile=app.vault.getAbstractFileByPath(goal);
  await app.vault.modify(goalFile,(await read(goal)).replace('status: active','status: active\ncustom: 保留此属性').replace('## 任务\n','## 任务\n\n- [ ] 手写试验 📆 2028-03-06 ^qa-manual-goal\n')+'\n## 进展\n\n原笔记的自由记录。\n');
  const manual=await wait(()=>row('手写试验')?.dataset.wbId,'手写任务进入列表');
  await wait(()=>row('手写试验')?.dataset.wbId===manual&&!manual.startsWith('line:'),'手写任务补充 ID');
  assert(/^- \[ \] 手写试验 <!-- wb:id=[\w-]+ --> 📆 2028-03-06 \^qa-manual-goal$/m.test(await read(goal)),'补 ID 保留目标任务的原生日期字段和块引用');
  await act('check-'+manual);
  await wait(async()=>/- \[x\] 手写试验 .*✅ \d{4}-\d{2}-\d{2}/.test(await read(goal)),'手写任务可执行');
  assert(!root().textContent.includes('原笔记的自由记录'),'已有自由正文留在目标原笔记');
  const beforeClose=await read(goal);
  const archived=await changeStatus('废弃目标','abandoned');
  assert(currentBody(archived)===currentBody(beforeClose),'归档保留正文和任务历史');
  assert(archived.includes('custom: 保留此属性'),'归档保留自定义属性');
  assert(control('check-'+id)?.disabled,'归档任务保留状态供查看');
  await act('goal-back');
  await wait(()=>goalLink(),'归档列表可查目标');
  await act('goals-active');
  await wait(()=>control('goals-archive'),'切换到进行中列表');
  assert(!goalLink(),'废弃目标从进行中移出');
  await act('goals-archive');
  await click(()=>goalLink()?.parentElement.querySelector('[aria-label="副业验证的目标操作"]'),'打开列表里的目标操作');
  await menu('重新开启目标');
  await wait(()=>!goalLink()&&control('goals-active'),'重新开启后留在归档列表');
  await wait(()=>control('goals-active')?.ownerDocument.activeElement===control('goals-active'),'来源行移出后焦点回到进行中入口');
  const reopened=await read(goal);
  assert(reopened.includes('status: active')&&!/^closed_on:/m.test(reopened),'在列表重新开启目标并清除关闭日期');
  await act('goals-active');
  await wait(goalLink,'重新开启的目标返回进行中列表');
  await capture('goal-list-actions');
  await click(goalLink,'打开重新开启的目标');
  await wait(()=>status()==='active','查看重新开启的目标');

  await app.vault.create(ordinary,'- [ ] 普通笔记复选框\n');
  await act('smart-focus');
  await wait(()=>control('smart-focus')?.getAttribute('aria-selected')==='true','回到今日聚焦');
  assert(!title('今天核对样例'),'关注且今日到期的目标任务只留在目标范围');
  await act('smart-due');
  await wait(()=>control('smart-due')?.getAttribute('aria-selected')==='true','进入日常排期');
  assert(!title('验证副业需求')&&!title('今天核对样例'),'目标到期任务不进入日常排期');
  await act('smart-all');
  const aggregated=await wait(()=>{
   const details=root()?.querySelector('.wb-vault-tasks');
   if(details&&!details.open)details.querySelector('summary')?.click();
   const body=details?.querySelector('.wb-vault-tasks-body');
   return body?.textContent.includes('普通笔记复选框')&&body;
  },'其他笔记任务可见');
  assert(!aggregated.textContent.includes('验证副业需求')&&!title('验证副业需求'),'长期目标任务与日常聚合独立');
  await act('long-term-goals');await click(goalLink,'返回目标工作区');
  await changeStatus('完成目标','completed');
  await app.plugins.disablePlugin('obsidian-home');
  await app.plugins.enablePlugin('obsidian-home');
  assert(app.plugins.plugins['obsidian-home'].goals.folder===directory,'重载后继续使用默认目标目录');
  view=await home();
  app.commands.executeCommandById('obsidian-home:long-term-goals');
  await act('goals-archive');await click(goalLink,'重载后从原笔记打开归档目标');
  await wait(()=>status()==='completed','重载后恢复归档状态');
  assert((await read(goal)).includes('原笔记的自由记录。'),'重载后自由正文可查');
  await capture('long-term-goals');
 }catch(error){
  return {error:error.message,stack:error.stack,results};
 }finally{
  root()?.querySelector('[data-wb-focus="smart-focus"]')?.click();
  for(const path of [goal,ordinary]){
   const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);
  }
  const folder=app.vault.getAbstractFileByPath(directory);
  if(folder?.children?.length===0){
   const fs=require('fs').promises,path=require('path');
   const base=path.resolve(globalThis.qaExpectedVault),target=path.join(base,directory);
   if(await fs.realpath(target)!==target||await fs.realpath(base)!==base)throw Error('目标测试目录解析到其他路径');
   await fs.rmdir(target);
  }
  const current=app.plugins.plugins['obsidian-home'];
  if(current){current.settings.longTermGoalsFolder=baseline.folder;current.settings.vaultTasks=baseline.vaultTasks;await current.save();}
 }
 return {passed:results.length,results};
})().catch(error=>({error:error.message,stack:error.stack}));

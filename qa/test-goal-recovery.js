(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin,results,assert,read,home,definitions,click,btn,wait}=qa;
 const localKey='daily-workbench:goal-folder';
 const original={linked:plugin.settings.linkedGoalPaths,folder:plugin.settings.longTermGoalsFolder,last:plugin.settings.lastGoalPath,local:app.loadLocalStorage(localKey)};
 const folder='Notes/跨设备目标验收',archive=folder+'/往期';
 const note=folder+'/晨读.md',old=archive+'/慢跑.md';
 const source='---\ntype: long-term-goal\nstatus: active\ncheckin: true\n---\n## 任务\n- [ ] 阅读一章\n## 打卡\n- 2026-12-01 08:00\n';
 const modal=()=>document.querySelector('.wb-goal-recovery');
 const choose=path=>modal()?.querySelector('input[value="'+path+'"]');
 const confirm=()=>btn(modal(),'使用所选目录');
 const win=require('@electron/remote').getCurrentWindow();
 const capture=async name=>{
  win.webContents.invalidate();await new Promise(resolve=>setTimeout(resolve,350));
  const image=await win.webContents.capturePage();
  assert(!image.isEmpty(),name+' 截图可读');
  require('fs').writeFileSync(globalThis.qaCaptureRoot+'/'+name+'.png',image.toPNG());
 };
 if(app.vault.getAbstractFileByPath(folder)||original.local)throw Error('找回目标验收环境已占用');
 const created=[];
 try{
  plugin.settings.linkedGoalPaths=[];plugin.settings.longTermGoalsFolder='';plugin.settings.lastGoalPath=undefined;
  await plugin.save();
  created.push(await app.vault.createFolder(folder));
  created.push(await app.vault.createFolder(archive));
  const current=await app.vault.create(note,source);
  created.push(current);
  const history=await app.vault.create(old,source.replace('active','completed'));
  created.push(history);
  created.push(await app.vault.create(folder+'/说明.md','普通笔记'));
  await wait(()=>[current,history].every(file=>app.metadataCache.getFileCache(file)?.frontmatter?.type==='long-term-goal'),'目标笔记已索引');
  plugin.data.invalidate();
  const {root,control}=definitions(await home());
  const act=name=>click(()=>control(name),name);
  await act('long-term-goals');
  await wait(()=>control('goal-recover'),'空列表可找回目标');
  assert(root.textContent.includes('当前目录：Notes/长期目标')&&!root.textContent.includes('晨读.md'),'新设备显示默认目录');
  await capture('goal-recovery-empty');
  await act('goal-recover');
  await wait(()=>choose(folder)&&choose(archive),'按目录查找');
  assert(!confirm(),'多个匹配目录须明确选择');
  const label=choose(folder).closest('.wb-recovery-folder').textContent;
  assert(label.includes('2 个目标')&&label.includes('1 个归档')&&label.includes('慢跑')&&label.includes('晨读')&&!label.includes('说明'),'目录预览覆盖子目录和归档，排除普通笔记');
  await click(()=>choose(archive),'选择归档目录');
  await click(()=>btn(modal(),'取消'),'取消找回');
  assert(!modal()&&plugin.goals.folder==='Notes/长期目标'&&!app.loadLocalStorage(localKey),'取消不更改目录');
  await act('goal-recover');
  await click(()=>choose(folder),'选择原目录');
  const dialog=modal().closest('.modal');
  dialog.style.maxWidth='360px';
  await capture('goal-recovery-preview');
  assert(modal().scrollWidth<=modal().clientWidth+1&&confirm().getBoundingClientRect().right<=dialog.getBoundingClientRect().right,'窄弹窗目录和确认按钮未横向溢出');
  await click(confirm,'确认找回');
  const link=path=>root.querySelector('[data-wb-goal-path="'+path+'"]');
  await wait(()=>link(note),'找回的目标出现');
  assert((await read(note))===source&&!app.vault.getAbstractFileByPath('Notes/长期目标/晨读.md'),'原笔记未改写且没有复制目标');
  assert((await plugin.loadData()).longTermGoalsFolder===''&&app.loadLocalStorage(localKey)===folder,'仅更改设备目录');
  await act('goal-recover');
  await click(()=>choose(archive),'通过非空列表选择只有归档的目录');
  await click(confirm,'确认归档目录');
  await wait(()=>link(old)&&!link(note),'自动打开归档');
  assert(control('goals-archive').getAttribute('aria-pressed')==='true','仅有归档时自动显示归档');
  await act('goal-create');
  const add=()=>document.querySelector('.wb-goal-add');
  await click(()=>btn(add(),'关联已有'),'新建时切换到关联已有');
  const option=path=>add()?.querySelector('input[type=radio][value="'+path+'"]');
  await wait(()=>option(note)&&option(old),'显示目录外笔记和已关联笔记');
  assert(!option(folder+'/说明.md')&&!btn(add(),'关联目标'),'排除普通笔记且未选时不能确认');
  await click(()=>option(note),'选择目录外的晨读');
  await capture('goal-link-existing');
  qa.type(add().querySelector('input[type=search]'),'慢跑');
  assert(!option(note)&&!btn(add(),'关联目标'),'筛选清除旧选择');
  qa.type(add().querySelector('input[type=search]'),'晨读');
  await click(()=>option(note),'重新选择晨读');
  await click(()=>btn(add(),'关联目标'),'确认关联单篇目标');
  await wait(()=>control('goal-back')&&root.textContent.includes('晨读'),'关联后进入详情');
  assert((await plugin.loadData()).linkedGoalPaths.includes(note)&&plugin.goals.folder===archive,'单篇关联独立持久化，不切换目录');
  assert((await read(note)).includes('阅读一章')&&(await read(old))===source.replace('active','completed'),'保留任务和其他归档目标');
  await app.plugins.disablePlugin('daily-workbench');await app.plugins.enablePlugin('daily-workbench');
  const reloaded=app.plugins.plugins['daily-workbench'];
  const goals=await reloaded.goals.list();
  assert(reloaded.goals.folder===archive&&goals.length===2&&goals.some(g=>g.path===old)&&goals.some(g=>g.path===note&&g.checkins.length===1&&g.pending===1),'重载恢复目录、任务和打卡');
  await reloaded.setGoalFolder('Notes/长期目标');
  assert(!app.loadLocalStorage(localKey)&&reloaded.goals.folder==='Notes/长期目标','手动选择目录可清除本机覆盖');
 }catch(error){return {error:error.message,stack:error.stack,results};}
 finally{
  modal()?.closest('.modal')?.querySelector('.modal-close-button')?.click();
  app.saveLocalStorage(localKey,original.local);
  const active=app.plugins.plugins['daily-workbench'];
  if(active){
   active.goals.localFolder=undefined;
   active.settings.linkedGoalPaths=original.linked;active.settings.longTermGoalsFolder=original.folder;active.settings.lastGoalPath=original.last;
   await active.save();await active.savePrefs();
  }
  for(const item of created.reverse()){
   if(app.vault.getAbstractFileByPath(item.path)!==item)continue;
   if(!item.children){await app.vault.delete(item);continue;}
   const fs=require('fs').promises,path=require('path');
   const base=path.resolve(globalThis.qaExpectedVault),target=path.join(base,item.path);
   if(await fs.realpath(target)!==target||await fs.realpath(base)!==base)throw Error('目标测试目录解析到其他路径');
   await fs.rmdir(target);
   await wait(()=>!app.vault.getAbstractFileByPath(item.path),'清理临时目标目录');
  }
 }
 return {passed:results.length,results};
})().catch(error=>({error:error.message,stack:error.stack}));

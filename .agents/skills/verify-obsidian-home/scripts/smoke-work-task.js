// 冒烟：清单任务 —— 从工作台“添加任务”表单新增（写入「工作」清单），勾选完成，核对日记写回与已完成历史，
// 结束后移除合成条目（保留其他内容）。仅在独立测试库 codex-home-qa 内执行；
// 证据（两张截图）写入 %TEMP%/obsidian-home-verify，运行产物不入库。
(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const fs=require('fs'),os=require('os');
 const evidence=(os.tmpdir()+'/obsidian-home-verify').replaceAll('\\','/');fs.mkdirSync(evidence,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const results=[];const assert=(value,name)=>{if(!value)throw Error(name);results.push(name);};
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<80;i++){if(await predicate())return;await sleep(50);}throw Error('Timeout: '+name);};
 const closeModals=()=>{for(const b of document.querySelectorAll('.wb-modal button'))if(b.textContent.trim()==='取消')b.click();for(const b of document.querySelectorAll('.modal-header-button'))b.click();};
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');
 const daily=app.internalPlugins.getPluginById('daily-notes');if(!daily?.enabled)throw Error('Core daily notes disabled in QA vault');
 const title='QA 冒烟 '+new Date().toTimeString().slice(0,8);
 const file=path=>app.vault.getAbstractFileByPath(path);
 const modal=()=>document.querySelector('.modal-content.wb-modal');
 let todayPath='';let cleanup='not-run';let outcome=null;
 const rawLine=async()=>{const text=await app.vault.read(file(todayPath));return text.split(/\r?\n/).find(line=>line.includes(title))||'';};
 try{
  // 前置：对齐测试库基线（与既有 test-workbench.js 相同的来源设置，属测试前置而非被测路径）
  Object.assign(daily.instance.options,{folder:'Daily/Workbench',format:'YYYY-MM-DD',template:'Templates/Workbench'});
  p.settings.policy.allowPaths=['Daily/Workbench','Notes/Workbench','Templates/Workbench.md'];p.settings.policy.excludePaths=[];await p.save();
  for(const path of ['Daily/Workbench','Notes/Workbench'])if(!file(path))await app.vault.createFolder(path);
  if(!file('Templates/Workbench.md'))await app.vault.create('Templates/Workbench.md','---\ntags:\n  - daily\n---\n## 工作台\n\n### 工作\n\n### 阅读\n\n### 学习\n\n## 记录\n');
  closeModals();
  const target=await p.workbench.preview();todayPath=target.path;
  if(!file(todayPath)){const parts=todayPath.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!file(folder))await app.vault.createFolder(folder);}await app.vault.create(todayPath,'---\ncreated: '+todayPath.split('/').pop().slice(0,-3)+'\ntags: [daily]\n---\n\n## 记录\n');}
  assert(!!file(todayPath),'当天日记可用：'+todayPath);
  // 1) 打开工作台并停在“工作任务”
/* 后台驱动：不走 plugin.openHome()（revealLeaf 会抬窗口），用 setActiveLeaf 把工作台切成当前页签——
   后台标签 clientWidth 为 0，布局断言需要它可见；Obsidian 切页签内部会调 win.focus()，由 qa-window-guard.js 挡掉。 */
const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();const view=app.workspace.getLeavesOfType('obsidian-home')[0].view;await view.show('work');const root=view.contentEl;
  const rowNow=()=>[...root.querySelectorAll('.wb-item')].find(el=>el.textContent.includes(title));
  const click=async(label,scope=root)=>{const b=[...scope.querySelectorAll('button')].find(x=>x.textContent.trim()===label);if(!b)throw Error('Missing button '+label);b.click();await sleep(120);};
  // 2) 通过“添加任务”表单新增（真实用户路径）
  await click('添加任务');
  await wait(()=>modal()&&![...modal().querySelectorAll('button')].find(b=>b.textContent.trim()==='添加任务')?.disabled,'add modal ready');
  const nameInput=modal().querySelector('[aria-label="名称"]');if(!nameInput)throw Error('Missing name input');
  nameInput.value=title;nameInput.dispatchEvent(new Event('input',{bubbles:true}));
  await sleep(300);fs.writeFileSync(evidence+'/smoke-work-task-add.png',(await win.webContents.capturePage()).toPNG());
  await click('添加任务',modal());
  await wait(()=>!modal(),'add modal closed');
  await wait(()=>!!rowNow(),'new row visible');
  const id=rowNow().dataset.wbId;assert(!!id,'新增条目带稳定 ID');
  const pluginViewLine=(await p.data.read(todayPath)).split(/\r?\n/).find(line=>line.includes(title))||'';
  assert(pluginViewLine.includes(title),'日记写回任务名称');
  assert(pluginViewLine.includes('<!-- wb:id='+id+' -->'),'日记写回稳定 ID');
  // 3) 勾选完成（重查询再点，列表随时重渲染）
  for(let i=0;i<80&&rowNow();i++){const box=rowNow().querySelector('.wb-checkbox');if(box&&!box.disabled)box.click();await sleep(50);}
  assert(!rowNow(),'完成后退出未完成列表');
  await wait(async()=>/^- \[x\]/.test((await rawLine()).trim())&&(await rawLine()).includes('✅'),'completed line written');
  assert(true,'日记行从文件视角变为已完成 ✅');
  // 4) 已完成历史（可见证据 + 截图）
  const doneTab=root.querySelector('[data-wb-focus="state-done"]');if(!doneTab)throw Error('Missing state tab');
  doneTab.click();await wait(()=>root.querySelector('[data-wb-id="'+id+'"]'),'history shows row');
  assert(true,'已完成历史包含该条目');
  await sleep(300);fs.writeFileSync(evidence+'/smoke-work-task-done.png',(await win.webContents.capturePage()).toPNG());
 }catch(error){
  outcome={error:error.message,stack:error.stack,title:title,today:todayPath};
 }finally{
  try{
   closeModals();
   const back=document.querySelector('.obsidian-home [data-wb-focus="state-active"]');if(back)back.click();
   if(!todayPath){cleanup='not-needed (no target)';}
   else if(!file(todayPath)){cleanup='target file missing';}
   else{
    const text=await app.vault.read(file(todayPath));const kept=text.split(/\r?\n/).filter(line=>!line.includes(title)).join('\n');
    if(kept!==text){await app.vault.modify(file(todayPath),kept);p.data.invalidate(todayPath);}
    cleanup=(await app.vault.read(file(todayPath))).includes(title)?'still present':'removed';
   }
   const view=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;if(view)await view.render();
  }catch(error){cleanup='cleanup error: '+error.message;}
  win.webContents.setBackgroundThrottling(throttled);
 }
 if(!outcome)outcome={passed:results.length,results:results,title:title,today:todayPath,evidence:evidence};
 outcome.cleanup=cleanup;
 return outcome;
})().catch(error=>({error:error.message,stack:error.stack}))

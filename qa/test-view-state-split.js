(async()=>{
 if(!globalThis.qaExpectedVault||app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 const pluginId='daily-workbench';
 const dir=app.vault.configDir+'/plugins/'+pluginId;
 const dataPath=dir+'/data.json';
 const viewPath=dir+'/view-state.json';
 const historyPath=dir+'/history.json';
 const adapter=app.vault.adapter;
 const results=[];
 const assert=(value,label)=>{if(!value)throw Error(label);results.push(label);};
 const readJson=async path=>JSON.parse(await adapter.read(path));
 const wait=async(predicate,label)=>{
  for(let attempt=0;attempt<100;attempt++){
   const value=await predicate();
   if(value)return value;
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw Error('等待超时：'+label);
 };
 const viewKeys=['layout','taskViews','recordView'];
 const isShared=data=>viewKeys.every(key=>!Object.hasOwn(data,key));
 const readPlugin=()=>{
  const plugin=app.plugins.plugins[pluginId];
  if(!plugin?.workbench)throw Error('Workbench build not loaded');
  return plugin;
 };
 const stopPlugin=async()=>{
  const plugin=app.plugins.plugins[pluginId];
  if(!plugin)return;
  try{
   for(const leaf of app.workspace.getLeavesOfType(pluginId))await leaf.setViewState({type:'empty'});
  }finally{
   await app.plugins.disablePlugin(pluginId);
   await Promise.allSettled([plugin.settingsWriteTail,plugin.viewWriteTail,plugin.historyWriteTail]);
  }
 };
 const startPlugin=async()=>{
  await app.plugins.enablePlugin(pluginId);
  return readPlugin();
 };
 const plugin=readPlugin();
 await Promise.all([plugin.settingsWriteTail,plugin.viewWriteTail,plugin.historyWriteTail]);
 const originalData=await adapter.read(dataPath);
 const backups=new Map([[dataPath,originalData]]);
 for(const path of [viewPath,historyPath])backups.set(path,await adapter.exists(path)?await adapter.read(path):null);
 const trial={
  layout:{tree:{t:'pane',id:'legacy-task',mod:'tasks'}},
  taskViews:{'smart:all':{query:{text:'旧任务搜索',priority:'high',date:'dated',sort:'due'},state:'done',range:'week',limit:16}},
  recordView:{text:'旧记录搜索',range:'week',limit:40},
 };
 const sameLayout=layout=>layout?.mode==='tasks'&&layout.splitRatio===42&&layout.boardGroup==='stage';
 const sameTaskView=taskViews=>{
  const state=taskViews?.['smart:all'];const wanted=trial.taskViews['smart:all'];
  return state?.state===wanted.state&&state.range===wanted.range&&state.limit===wanted.limit&&Object.entries(wanted.query).every(([key,value])=>state.query?.[key]===value);
 };
 const sameRecordView=(state,text)=>state?.text===text&&state.range===trial.recordView.range&&state.limit===trial.recordView.limit;
 const installWriteFailure=()=>{
  const descriptor=Object.getOwnPropertyDescriptor(adapter,'write');
  const write=adapter.write;
  let finish;
  let attempted=false;
  const outcome=new Promise(resolve=>{finish=resolve;});
  adapter.write=async function(path,...args){
   if(path===viewPath&&!attempted){
    attempted=true;
    if(await outcome)throw Error('QA: device view state write failed');
   }
   return write.call(this,path,...args);
  };
  return {attempted:()=>attempted,finish,restore(){
   finish(false);
   if(descriptor)Object.defineProperty(adapter,'write',descriptor);
   else delete adapter.write;
  }};
 };
 const switchStartup=async active=>{
  const expected=!active.settings.openOnStartup;
  active.openSettings();
  const root=()=>app.setting.activeTab?.containerEl;
  (await wait(()=>root()?.querySelector('[data-wb-setting="startup"]'),'打开工作台常规设置')).click();
  await wait(async()=>active.settings.openOnStartup===expected&&(await readJson(dataPath)).openOnStartup===expected,'启动设置写入');
  await active.settingsWriteTail;
  await wait(()=>root()?.getAttribute('aria-busy')==='false','启动设置保存完成');
  app.setting.close();
 };
 const selectMode=async(active,mode)=>{
  await active.openHome();
  const top=()=>app.workspace.getLeavesOfType(pluginId)[0]?.view.contentEl;
  const button=await wait(()=>top()?.querySelector(`[data-wb-focus="mode-${mode}"]`),'打开工作台模式 '+mode);
  button.click();
  await wait(()=>active.settings.layout.mode===mode,'工作台模式切换 '+mode);
  await active.viewWriteTail;
 };
 let testError,deviceWrite;
 const cleanupErrors=[];
 const restore=async(label,action)=>{try{await action();return true;}catch(error){cleanupErrors.push(label+': '+String(error));return false;}};
 try{
  await stopPlugin();
  await adapter.write(dataPath,JSON.stringify({...JSON.parse(originalData),...trial}));
  if(await adapter.exists(viewPath))await adapter.remove(viewPath);
  const migrated=await startPlugin();
  await migrated.viewWriteTail;
  await migrated.settingsWriteTail;
  const shared=await adapter.read(dataPath);
  assert(isShared(JSON.parse(shared)),'启动迁移后，data.json 移除三个设备视图偏好字段');
  const disk=await readJson(viewPath);
  assert(sameLayout(disk.layout),'旧布局迁移到 view-state.json');
  assert(sameTaskView(disk.taskViews),'旧任务视图筛选迁移到 view-state.json');
  assert(sameRecordView(disk.recordView,trial.recordView.text),'旧记录偏好迁移到 view-state.json');
  const updated='写入后重载的记录搜索';
  migrated.settings.recordView.text=updated;
  await migrated.savePrefs();
  assert(await adapter.read(dataPath)===shared,'保存设备偏好时 data.json 逐字节不变');
  assert(sameRecordView((await readJson(viewPath)).recordView,updated),'记录偏好写入 view-state.json');
  await stopPlugin();
  const reloaded=await startPlugin();
  assert(sameLayout(reloaded.settings.layout),'重载从 view-state.json 恢复布局');
  assert(sameTaskView(reloaded.settings.taskViews),'重载从 view-state.json 恢复任务视图筛选');
  assert(sameRecordView(reloaded.settings.recordView,updated),'重载从 view-state.json 恢复最新记录偏好');

  await stopPlugin();
  const legacy={...trial,layout:{...trial.layout,unrecognized:'保留旧格式'}};
  await adapter.write(dataPath,JSON.stringify({...JSON.parse(originalData),...legacy}));
  await adapter.remove(viewPath);
  deviceWrite=installWriteFailure();
  const interrupted=await startPlugin();
  await wait(deviceWrite.attempted,'启动迁移尝试写入设备文件');
  const retainsLegacy=data=>viewKeys.every(key=>JSON.stringify(data[key])===JSON.stringify(legacy[key]));
  await switchStartup(interrupted);
  const sharedWhileCopying=await readJson(dataPath);
  assert(sharedWhileCopying.openOnStartup===interrupted.settings.openOnStartup,'设备文件写入期间，共享设置仍可独立保存');
  assert(retainsLegacy(sharedWhileCopying),'设备文件尚未写入时，共享设置保存保留三项原始旧偏好');
  deviceWrite.finish(true);
  const failed=await Promise.allSettled([interrupted.viewWriteTail]);
  assert(failed[0].status==='rejected'&&String(failed[0].reason).includes('QA: device view state write failed'),'启动迁移确实遭遇设备文件写入失败');
  assert(!await adapter.exists(viewPath),'写入失败时设备文件未生成');
  await switchStartup(interrupted);
  const sharedAfterFailure=await readJson(dataPath);
  assert(sharedAfterFailure.openOnStartup===interrupted.settings.openOnStartup&&retainsLegacy(sharedAfterFailure),'迁移失败后，普通共享设置保存继续保留原始旧偏好');
  const saveData=interrupted.saveData;
  interrupted.saveData=async function(data){
   if(isShared(data))throw Error('QA: shared settings cleanup failed');
   return saveData.call(this,data);
  };
  try{
   await selectMode(interrupted,'records');
   const [cleanup]=await Promise.allSettled([interrupted.settingsWriteTail]);
   assert(cleanup.status==='rejected'&&String(cleanup.reason).includes('QA: shared settings cleanup failed'),'设备偏好保存成功，独立的共享旧字段清理确实失败');
   const copied=await readJson(viewPath);
   assert(copied.layout?.mode==='records'&&sameTaskView(copied.taskViews)&&sameRecordView(copied.recordView,trial.recordView.text),'设备文件已包含重试后的布局和其余归一化偏好');
   assert(retainsLegacy(await readJson(dataPath)),'共享清理失败时仍保留原始旧偏好');
  }finally{interrupted.saveData=saveData;}
  await selectMode(interrupted,'dual');
  await interrupted.settingsWriteTail;
  assert((await readJson(viewPath)).layout?.mode==='dual','后续设备偏好保存正常落盘');
  const cleaned=await readJson(dataPath);
  assert(isShared(cleaned),'后续设备偏好保存重试清理共享文件中的旧字段');
  assert(cleaned.openOnStartup===sharedAfterFailure.openOnStartup,'清理后保留最近一次已保存的共享设置');
  await stopPlugin();
  const afterRetry=await startPlugin();
  assert(afterRetry.settings.layout.mode==='dual'&&sameTaskView(afterRetry.settings.taskViews)&&sameRecordView(afterRetry.settings.recordView,trial.recordView.text),'故障重试后重载恢复三项设备偏好');
 }catch(error){testError=error;}
 finally{
  await restore('关闭测试设置页',()=>app.setting.close());
  await restore('恢复设备文件写入',()=>deviceWrite?.restore());
  await restore('停止插件',stopPlugin);
  if(!app.plugins.plugins[pluginId]){
   const restored=await Promise.all([...backups].map(([path,contents])=>restore(path,async()=>{
    if(contents!==null)await adapter.write(path,contents);
    else if(await adapter.exists(path))await adapter.remove(path);
   })));
   if(restored.every(Boolean))await restore('恢复插件',startPlugin);
  }
 }
 if(testError||cleanupErrors.length)return {error:[testError?.message,...cleanupErrors].filter(Boolean).join('；'),stack:testError?.stack,results};
 return {passed:results.length,results};
})().catch(error=>({error:error.message,stack:error.stack}))

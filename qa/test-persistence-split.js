(async()=>{
 if(!globalThis.qaExpectedVault||app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 const dir='.obsidian/plugins/daily-workbench';const dataFile=dir+'/data.json';const historyFile=dir+'/history.json';
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const wait=async(fn,label)=>{for(let i=0;i<120;i++){if(await fn())return;await pause(50);}throw Error('Timeout: '+label);};
 const results=[];const assert=(ok,label)=>{if(!ok)throw Error(label);results.push(label);};
 let p=app.plugins.plugins['daily-workbench'];
 const dataBackup=await app.vault.adapter.read(dataFile);
 const hadHistory=await app.vault.adapter.exists(historyFile);
 const historyBackup=hadHistory?await app.vault.adapter.read(historyFile):null;
 let leaf;const paths=[];let outcome;
 try{
  const root='Notes/Workbench';
  const path=root+'/qa-persistence-split.md';
  paths.push(path);
  const existing=app.vault.getAbstractFileByPath(path);if(existing)await app.vault.delete(existing);
  const fixture=await app.vault.create(path,'持久化拆分验收夹具\n');
  assert(p.data.allowed(path),'夹具路径在允许范围内');
  const seeded=JSON.parse(dataBackup);
  await app.plugins.disablePlugin('daily-workbench');await pause(200);
  seeded.history=[{path,openedAt:1700000000000},{path,openedAt:1700000000002},{path:7},{openedAt:5}];
  await app.vault.adapter.write(dataFile,JSON.stringify(seeded));
  if(await app.vault.adapter.exists(historyFile))await app.vault.adapter.remove(historyFile);
  await app.plugins.enablePlugin('daily-workbench');p=app.plugins.plugins['daily-workbench'];
  await wait(async()=>{if(!await app.vault.adapter.exists(historyFile))return false;return !('history' in JSON.parse(await app.vault.adapter.read(dataFile)));},'迁移写两份文件');
  assert(JSON.stringify(JSON.parse(await app.vault.adapter.read(historyFile)))===JSON.stringify([{path,openedAt:1700000000000}]),'旧 data.json 的 history 迁移到 history.json 且去重剔非法');
  assert(!('history' in JSON.parse(await app.vault.adapter.read(dataFile))),'迁移后 data.json 不再含 history 键');
  assert(p.settings.history.length===1&&p.settings.history[0].path===path,'运行时设置恢复迁移后的打开历史');
  const before=await app.vault.adapter.read(dataFile);
  leaf=app.workspace.getLeaf('tab');await leaf.openFile(fixture);
  await wait(async()=>{const stored=JSON.parse(await app.vault.adapter.read(historyFile));return stored[0]&&stored[0].path===path&&stored[0].openedAt>1700000000000;},'打开文件记录到 history.json');
  await pause(500);
  assert((await app.vault.adapter.read(dataFile))===before,'打开文件不改写 data.json');
  const renamedPath=root+'/qa-persistence-split-renamed.md';
  paths.push(renamedPath);
  await app.vault.rename(fixture,renamedPath);
  await wait(async()=>{const stored=JSON.parse(await app.vault.adapter.read(historyFile));return stored.some(item=>item.path===renamedPath);},'重命名同步 history.json');
  assert(!('history' in JSON.parse(await app.vault.adapter.read(dataFile))),'重命名触发的保存仍不带 history 键');
  await app.vault.delete(app.vault.getAbstractFileByPath(renamedPath));
  await wait(async()=>{const stored=JSON.parse(await app.vault.adapter.read(historyFile));return !stored.some(item=>item.path===renamedPath);},'删除清理 history.json');
  assert(!('history' in JSON.parse(await app.vault.adapter.read(dataFile))),'删除触发的保存仍不带 history 键');
  outcome={passed:results.length,results};
 }catch(error){outcome={error:String(error),stack:error.stack,results};}
 finally{
  try{
   if(leaf)leaf.detach();
   for(const path of paths){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
   await app.plugins.disablePlugin('daily-workbench');await pause(200);
   await app.vault.adapter.write(dataFile,dataBackup);
   if(historyBackup===null){if(await app.vault.adapter.exists(historyFile))await app.vault.adapter.remove(historyFile);}
   else await app.vault.adapter.write(historyFile,historyBackup);
   await app.plugins.enablePlugin('daily-workbench');
  }catch(error){outcome=outcome||{results};outcome.errors=[...(outcome.errors||[]),'teardown: '+String(error)];}
 }
 return outcome;
})()

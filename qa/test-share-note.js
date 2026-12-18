(async()=>{
 const fs=require('fs'),qa=eval(fs.readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {assert,wait,click,closeModal,type,btn}=qa;
 const win=require('@electron/remote').getCurrentWindow(),bounds=win.getBounds(),maximized=win.isMaximized();
 const root=()=>document.querySelector('.wb-share');
 const img=()=>root()?.querySelector('.wb-share-preview');
 const ready=async previous=>wait(()=>img()?.complete&&img().naturalWidth===1080&&img().src!==previous&&img(),'PNG');
 const command=async()=>{
  assert(app.commands.executeCommandById('daily-workbench:share-note-image'),'命令可用');
  return ready('');
 };
 const folder=globalThis.qaCaptureRoot;
 fs.mkdirSync(folder,{recursive:true});
 const sample='# 允许自己慢一点\n\n今天绕远路回家，沿河走了四十分钟。风从桥洞里穿过，水面上全是碎金。\n\n> 有些风景，只在步行的速度里出现。\n\n回家后，我在日历上圈出一个下午，写下四个字：==留给自己==。';
 const article=sample+'\n\n'+('## 再走一段\n\n后来才发现，那条小路一直通向旧书店。\n\n'.repeat(12));
 const file=await app.vault.create('QA-share-'+Date.now()+'.md',article);
 const leaf=app.workspace.getLeaf('tab'),saved=[];
 const capture=async name=>{
  await new Promise(resolve=>setTimeout(resolve,280));
  const rect=root().closest('.modal').getBoundingClientRect();
  const shot=await win.webContents.capturePage({x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.width),height:Math.round(rect.height)});
  fs.writeFileSync(folder+'/'+name+'.png',shot.toPNG());
 };
 try{
  await leaf.openFile(file,{active:false,state:{mode:'source'}});
  app.workspace.setActiveLeaf(leaf,{focus:false});
  await wait(()=>leaf.view.editor?.getValue()===article,'笔记就绪');
  const editor=leaf.view.editor;
  editor.setSelection({line:0,ch:0},editor.offsetToPos(sample.length));
  await command();
  assert(root().querySelector('input').value==='允许自己慢一点','选区标题');
  const choices=Array.from(root().querySelectorAll('.wb-share-theme'));
  assert(choices.length===5,'五种模板');
  const old=img().src;
  type(root().querySelectorAll('input')[1],'林间来信');
  await ready(old);
  for(const b of choices){
   const before=img().src;b.click();await ready(before);
   assert(img().naturalHeight===1440&&root().querySelector('.wb-share-pager').textContent.includes('1 / 1'),b.textContent+' 单页');
   const blob=await (await fetch(img().src)).arrayBuffer();
   fs.writeFileSync(folder+'/'+b.textContent+'.png',Buffer.from(blob));
  }
  await capture('desktop');
  if(maximized){win.unmaximize();await wait(()=>!win.isMaximized(),'退出最大化');}
  win.setSize(500,850);
  await wait(()=>innerWidth<=520,'窄窗');
  await capture('narrow');
  assert(root().scrollWidth<=root().clientWidth+1,'窄窗不横溢');
  await closeModal(root(),'关闭选区');await wait(()=>!root(),'选区关闭');
  editor.setCursor({line:0,ch:0});
  await command();
  const change=img().src;
  await click(()=>btn(root(),'1:1  方形'),'选择方形');await ready(change);
  const total=Number(root().querySelector('.wb-share-pager').textContent.split('/').pop());
  assert(total>1&&img().naturalHeight===1080,'整篇多页方形');
  const first=img().src;
  root().querySelector('.wb-share-pager button:last-child').click();await ready(first);
  assert(root().querySelector('.wb-share-pager').textContent.startsWith('2 /'),'翻页');
  const preview=Buffer.from(await (await fetch(img().src)).arrayBuffer());
  const onCreate=app.vault.on('create',f=>{if(/^Note-\d+-\d+\.png$/.test(f.name))saved.push(f);});
  try{
   await click(()=>btn(root(),'保存全部到附件'),'保存');
   await wait(()=>root().textContent.includes('已保存 '+total+' 张到'),'保存完成');
  }finally{app.vault.offref(onCreate);}
  assert(saved.length===total,'全部分页落盘');
  assert(preview.equals(Buffer.from(await app.vault.readBinary(saved[1]))),'保存与预览逐字节相同');
  assert(await app.vault.read(file)===article,'笔记原文不变');
  fs.writeFileSync(folder+'/page-2.png',preview);
  await closeModal(root(),'关闭整篇');await wait(()=>!root(),'整篇关闭');
  win.setBounds(bounds);if(maximized)win.maximize();
  const daily=await qa.plugin.capture.preview('daily');
  const diary='## 记录\n### 08:00:00\n今早沿湖慢跑。\n### 08:10:00\n另一条不应出现的记录。\n';
  await qa.write(daily.path,diary);
  const home=await qa.home(),entries=qa.definitions(home);
  await click(()=>entries.record('今早沿湖慢跑')?.querySelector('.wb-record-menu'),'记录操作');
  await qa.menu(qa.plugin.t('shareImage'));await ready('');
  assert(root().querySelector('input').value===''&&root().querySelector('.wb-share-pager').textContent.includes('1 / 1'),'单条记录不带日记标题');
  qa.plugin.setRecordPrivacy(true);await wait(()=>!root(),'隐私模式关闭预览');
  assert(await qa.read(daily.path)===diary,'分享记录未改日记');
  return {passed:qa.results.length,results:qa.results};
 }finally{
  if(root())await closeModal(root(),'关闭分享');
  qa.plugin.setRecordPrivacy(false);await qa.cleanup();
  leaf.detach();
  for(const f of [...saved,file])await app.vault.delete(f);
  win.setBounds(bounds);if(maximized&&!win.isMaximized())win.maximize();
 }
})().catch(error=>({error:error.message,stack:error.stack}))

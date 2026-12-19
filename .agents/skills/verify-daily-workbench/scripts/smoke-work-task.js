// 紧接 test-workbench-fixture.js 运行。只在合成日记中新建、完成并清理一条任务。
(async()=>{
 const expected=globalThis.qaExpectedVault,evidence=globalThis.qaCaptureRoot;
 if(!expected||app.vault.adapter.basePath.replaceAll('\\','/')!==expected||!evidence)throw Error('Missing QA vault or evidence path');
 const results=[];
 const assert=(ok,name)=>{if(!ok)throw Error(name);results.push(name);};
 const wait=async(predicate,name)=>{
  for(let i=0;i<100;i++){
   const value=await predicate();if(value)return value;
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw Error('Timeout: '+name);
 };
 const win=require('@electron/remote').getCurrentWindow();
 const capture=async(name,element)=>{
  element.scrollIntoView({block:'center'});
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const image=await win.webContents.capturePage();
  if(image.isEmpty())throw Error('Empty screenshot: '+name);
  require('fs').writeFileSync(evidence+'/smoke-work-task-'+name+'.png',image.toPNG());
 };
 const p=app.plugins.plugins['daily-workbench'];
 const {path}=await p.workbench.preview();
 if(!/^Daily\/Workbench\/\d{4}-\d{2}-\d{2}\.md$/.test(path))throw Error('Unexpected fixture path');
 const file=app.vault.getAbstractFileByPath(path);
 const before=file&&await app.vault.read(file);
 if(!before?.includes('## 记录')||/^## 工作台$/m.test(before)||p.settings.sections.workbench!=='工作台')throw Error('Run test-workbench-fixture.js first');
 const title='QA 冒烟 '+Date.now();
 let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];
 if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}
 await leaf.loadIfDeferred();
 app.workspace.setActiveLeaf(leaf,{focus:false});
 const root=leaf.view.contentEl;
 const control=key=>root.querySelector('[data-wb-focus="'+key+'"]');
 const modal=()=>document.querySelector('.modal-container .wb-modal');
 const row=()=>Array.from(root.querySelectorAll('.wb-item')).find(el=>el.querySelector('.wb-item-title')?.textContent===title);
 const line=async()=>(await app.vault.read(file)).split(/\r?\n/).find(s=>s.includes(title))||'';
 const done=()=>control('done-toggle')?.getAttribute('aria-pressed')==='true';
 let id;
 try{
  (await wait(()=>control('smart-all'),'全部任务')).click();
  await wait(()=>control('done-toggle')&&!done(),'未完成列表');
  assert(app.commands.executeCommandById('daily-workbench:add-task'),'打开添加任务表单');
  const form=await wait(modal,'添加任务');
  const list=form.querySelector('[aria-label="写入清单"]');
  list.value='工作';list.dispatchEvent(new Event('change',{bubbles:true}));
  assert(list.value==='工作','选中工作清单');
  const input=form.querySelector('[aria-label="名称"]');
  input.value=title;input.dispatchEvent(new Event('input',{bubbles:true}));
  const submit=await wait(()=>form.querySelector('.wb-primary:not(:disabled)'),'可提交');
  await capture('add',input);
  submit.click();
  await wait(()=>!modal(),'表单关闭');
  id=(await wait(row,'新增任务')).dataset.wbId;
  const marker='<!-- wb:id='+id+' -->';
  const added=await line();
  assert(id&&added.startsWith('- [ ] '+title)&&added.includes(marker),'新增任务的界面 ID 和日记一致');
  assert((await app.vault.read(file)).replaceAll('\r\n','\n').includes('### 工作\n'+added),'写入工作小节');
  (await wait(()=>control('check-'+id)?.matches(':enabled')&&control('check-'+id),'任务复选框')).click();
  await wait(async()=>!row()&&(await line()).startsWith('- [x] '),'完成后退出未完成列表');
  const completed=await line();
  assert(completed.includes(marker)&&completed.includes('✅ '+file.basename),'完成日期与原 ID 写回日记');
  control('done-toggle').click();
  const history=await wait(()=>done()&&row(),'已完成历史');
  assert(history.dataset.wbId===id,'已完成列表显示同一任务');
  await capture('done',history);
 }finally{
  if(await line()){
   await app.vault.process(file,text=>{
    const tail=text.slice(before.length).trim().split(/\r?\n/).filter(Boolean);
    if(!text.startsWith(before)||tail.length!==3||tail[0]!=='## 工作台'||tail[1]!=='### 工作'||!tail[2].includes(title))throw Error('日记有其他改动，拒绝覆盖');
    return before;
   });
   p.data.invalidate(path);
  }
  assert(await app.vault.read(file)===before,'合成日记已原样恢复');
  if(done()){
   control('done-toggle').click();
   await wait(()=>control('done-toggle')&&!done(),'返回未完成列表');
  }
 }
 return {passed:results.length,results,id,today:path,evidence};
})().catch(error=>({error:error.message,stack:error.stack}));

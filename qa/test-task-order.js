(async()=>{
 if(!globalThis.qaExpectedVault||app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 let p=app.plugins.plugins['daily-workbench'];const settings=structuredClone(p.settings);const results=[];let view;let target;let backup;
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));const wait=async(fn,label)=>{for(let i=0;i<120;i++){if(await fn())return;await pause(50);}throw Error('Timeout: '+label);};
 const assert=(ok,label)=>{if(!ok)throw Error(label);results.push(label);};const root=()=>view.contentEl;const rows=()=>[...root().querySelectorAll('.wb-list > .wb-item')];const titles=()=>rows().map(el=>{const title=el.querySelector('.wb-item-title');if(!title)return undefined;const clone=title.cloneNode(true);for(const chip of clone.querySelectorAll('.wb-list-chip'))chip.remove();return clone.textContent;});
 const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}await leaf.loadIfDeferred();app.workspace.setActiveLeaf(leaf,{focus:false});await leaf.view.render();return leaf.view;};
 const write=async text=>{const file=app.vault.getAbstractFileByPath(target.path);if(file)await app.vault.modify(file,text);else await app.vault.create(target.path,text);p.data.invalidate(target.path);p.workbench.markDirty(target.path);};
 const render=async()=>{await view.render();await wait(()=>!view.renderQueued,'render');};
 const select=async(label,value)=>{const el=root().querySelector('[aria-label="'+label+'"]');if(!el)throw Error('Missing '+label);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));await render();};
 const add=async(name,list)=>{await select('新增任务的清单',list);const input=root().querySelector('[data-wb-focus="quick-add"]');input.value=name;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await wait(()=>root().querySelector('[data-wb-focus="quick-add"]')?.value==='','added '+name);await render();assert(titles()[0]===name,'连续新增置顶：'+name);};
 try{
  target=await p.workbench.preview();backup=await app.vault.adapter.exists(target.path)?await app.vault.adapter.read(target.path):null;
  await write('## 工作台\n### 工作\n'+Array.from({length:10},(_,i)=>'- [ ] 排序旧工作'+i+' <!-- wb:id=order-old-'+i+' -->').join('\n')+'\n### 阅读\n- [ ] 排序旧阅读 <!-- wb:id=order-read -->\n');
  view=await qaHome();view.module='tasks';view.taskScope={scope:'smart',smart:'all'};view.taskViews.clear();await render();
  assert(rows().length===8,'前置夹具达到首屏分页上限');
  await add('排序第一项','工作');await add('排序第二项','阅读');await add('排序第三项','工作');
  assert(titles().slice(0,3).join('|')==='排序第三项|排序第二项|排序第一项','跨清单创建顺序与列表顺序一致');
  assert(!root().querySelector('.wb-create-receipt'),'默认排序的新任务不会被分页隐藏');
  const text=await app.vault.adapter.read(target.path);const snapshot=await p.workbench.snapshot();const added=snapshot.items.filter(row=>/^排序[一二三第]/.test(row.title));
  assert(added.length===3&&added.every(row=>row.recordedAt),'创建时间实际写入日记且被解析');
  assert(text.indexOf('排序第二项')>text.indexOf('排序第三项'),'日记继续按清单保存，界面不依赖章节位置排序');
  root().querySelector('[data-wb-focus="refresh"]').click();await wait(()=>root().querySelector('[data-wb-focus="refresh"]')?.disabled===false&&titles()[0]==='排序第三项','refresh');await render();assert(titles().slice(0,3).join('|')==='排序第三项|排序第二项|排序第一项','全量刷新保持创建顺序');
  root().querySelector('[data-wb-focus="filters-toggle"]').click();await render();await select('排序','manual');
  assert(titles()[0]==='排序旧工作0','原日记顺序仍可显式选择');await select('排序','source');assert(titles()[0]==='排序第三项','切回记录日期恢复最新在前');
  root().querySelector('[data-wb-focus="list-summary"]').click();root().querySelector('[data-wb-focus="list-工作"]').click();await render();
  assert(titles().slice(0,2).join('|')==='排序第三项|排序第一项','单清单同日最新在前');
  const latest=(await p.workbench.snapshot()).items.find(row=>row.title==='排序第三项');const title=rows()[0].querySelector('.wb-item-title');title.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',altKey:true,bubbles:true,cancelable:true}));
  await wait(async()=>{const node=(await p.workbench.snapshot(true)).byId.get(latest.id);return node.line<latest.line;},'manual move');await render();
  assert(root().querySelector('.wb-filter-chip')?.textContent.includes('原日记顺序'),'根任务手动排序后切换到原日记顺序');
  await app.plugins.disablePlugin('daily-workbench');await app.plugins.enablePlugin('daily-workbench');p=app.plugins.plugins['daily-workbench'];view=await qaHome();view.module='tasks';view.taskScope={scope:'smart',smart:'all'};view.taskViews.clear();await render();
  assert(titles().slice(0,3).join('|')==='排序第三项|排序第二项|排序第一项','插件重载后从日记恢复创建顺序');
  assert((await p.workbench.snapshot()).byId.get(latest.id).recordedAt===latest.recordedAt,'手动移动和重载保留原创建时间');
  assert((await app.vault.adapter.read(target.path)).includes('<!-- wb:created='),'日记正本保留创建时间标记');
  return {passed:results.length,results};
 }catch(error){return {error:String(error),stack:error.stack,results};}
 finally{
  if(target&&backup!==undefined){if(backup===null){const file=app.vault.getAbstractFileByPath(target.path);if(file)await app.vault.delete(file);}else await write(backup);}
  p.settings=settings;p.data.updateSettings(settings);await p.save();p.data.invalidate();p.workbench.resetIndex();
 }
})()

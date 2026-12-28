(async function captureTaskScenario({name,scenario}) {
 const fs=require('fs');const path=require('path');
 if(!globalThis.qaExpectedVault||app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 if(!globalThis.qaCaptureRoot)throw Error('Missing capture root');
 const output=path.join(globalThis.qaCaptureRoot,'task-scenarios',name);fs.mkdirSync(output,{recursive:true});
 const plugin=app.plugins.plugins['daily-workbench'];if(!plugin?.workbench)throw Error('Workbench unavailable');
 const original=structuredClone(plugin.settings);const win=require('@electron/remote').getCurrentWindow();
 const size=win.getSize();const maximized=win.isMaximized();const dark=document.body.classList.contains('theme-dark');
 const report={scenario,checks:[],shots:[],skipped:[]};
 const pause=(ms=100)=>new Promise(resolve=>setTimeout(resolve,ms));
 const wait=async(predicate,label)=>{for(let i=0;i<120;i++){if(await predicate())return;await pause(60);}throw Error('Timeout: '+label);};
 const check=(label,pass,detail='')=>{report.checks.push({label,pass:!!pass,detail});if(!pass)throw Error(label+': '+detail);};
 const theme=value=>{document.body.classList.toggle('theme-dark',value);document.body.classList.toggle('theme-light',!value);};
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(part=>[part.type,part.value]));
 const today=parts.year+'-'+parts.month+'-'+parts.day;
 const tomorrow=new Date(Date.parse(today+'T12:00:00Z')+86400000).toISOString().slice(0,10);
 const prefix='QA·'+name;const id='cap-'+scenario;const fixture='Daily/Workbench/2032-10-18.md';
 const levels=[['highest','🔺','最高'],['high','⏫','高'],['medium','🔼','中'],['normal','','无'],['low','🔽','低'],['lowest','⏬','最低']];
 let view;let style;let narrowTab;let createdFixture=false;
 const body=()=>view.contentEl.querySelector('.wb-col-tasks');
 const row=key=>body()?.querySelector('[data-wb-id="'+id+'-'+key+'"]');
 const raw=()=>app.vault.read(app.vault.getAbstractFileByPath(fixture));
 const line=async key=>(await raw()).split('\n').find(text=>text.includes('wb:id='+id+'-'+key+' '))||'';
 const stable=async()=>{await wait(()=>!view.renderQueued&&body()?.getBoundingClientRect().width>100,'render');await pause(180);};
 const control=key=>body().querySelector('[data-wb-focus="'+key+'"]');
 const menuScopes=new Set();
 const anchor=element=>{if(!element)throw Error('Missing control');activeDocument=element.ownerDocument;activeWindow=activeDocument.defaultView;};
 const click=element=>{anchor(element);const picker=element.closest('details');if(picker&&!picker.open&&!element.matches('summary')){const selector=element.dataset.wbFocus?'[data-wb-focus="'+element.dataset.wbFocus+'"]':null;if(!selector)throw Error('Missing picker option handle');picker.querySelector('summary').click();element=body().querySelector(selector);anchor(element);}if(!element.getClientRects().length||getComputedStyle(element).visibility==='hidden')throw Error('Hidden click target');element.click();};
 const key=(element,value)=>{anchor(element);element.focus();return element.dispatchEvent(new KeyboardEvent('keydown',{key:value,code:value==='Enter'?'Enter':value==='Escape'?'Escape':'Key'+value.toUpperCase(),keyCode:value==='Enter'?13:value==='Escape'?27:value.toUpperCase().charCodeAt(0),which:value==='Enter'?13:value==='Escape'?27:value.toUpperCase().charCodeAt(0),bubbles:true,cancelable:true,view:activeWindow}));};
 const set=(element,value)=>{if(!element)throw Error('Missing input');element.value=value;element.dispatchEvent(new Event('input',{bubbles:true}));};
 const menuItems=()=>[...document.querySelectorAll('.menu .menu-item')];
 const mouseClick=element=>{anchor(element);for(const type of ['pointerdown','mousedown','pointerup','mouseup','click'])if(element.isConnected)element.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,button:0,view:activeWindow}));};
 const closeMenus=()=>{key(document.body,'Escape');const stack=app.keymap.getWindowStack(window);for(let i=0;i<10&&menuScopes.has(stack.scope);i++){const scope=stack.scope;if(scope.win&&scope.win!==window)throw Error('Menu scope belongs to another window');scope.win=window;app.keymap.popScope(scope);}menuScopes.clear();};
  const pick=async label=>{await wait(()=>{const p=document.querySelector('.wb-task-filter-popup');return (!!p&&[...p.querySelectorAll('.wb-tfp-pill,.wb-tfp-act')].some(item=>item.textContent.trim()===label))||menuItems().some(item=>item.querySelector('.menu-item-title')?.textContent.trim()===label);},'menu '+label);const p2=document.querySelector('.wb-task-filter-popup');const target=p2?[...p2.querySelectorAll('.wb-tfp-pill,.wb-tfp-act')].find(item=>item.textContent.trim()===label):null;if(target){anchor(target);target.click();}else{await wait(()=>['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter','Escape'].every(key=>app.keymap.getWindowStack(window).scope.keys.some(item=>item.key===key)),'menu keyboard scope ready');menuScopes.add(app.keymap.getWindowStack(window).scope);mouseClick(menuItems().find(item=>item.querySelector('.menu-item-title')?.textContent.trim()===label));closeMenus();}await stable();};
  const state=async label=>{const option=()=>[...document.querySelectorAll('.wb-task-filter-popup .wb-tfp-sec')].filter(sec=>sec.querySelector('.wb-tfp-title')?.textContent.trim()==='状态').flatMap(sec=>[...sec.querySelectorAll('.wb-tfp-pill')]).find(item=>item.textContent.trim().startsWith(label+' · '));click(control('filters-toggle'));await wait(option,'状态 '+label);anchor(option());option().click();await stable();};
 const closeModals=()=>{for(const button of document.querySelectorAll('.modal-close-button'))button.click();const detail=document.querySelector('.wb-task-detail .wb-modal');if(detail){detail.querySelector('[aria-label="关闭任务详情"]')?.click();const discard=[...detail.querySelectorAll('.wb-gate button')].find(button=>button.textContent.trim()==='放弃修改');if(discard)discard.click();}};
 const shot=async(label,wholeWindow=false)=>{
  await stable();win.webContents.invalidate();await pause(350);
  const rect=body().getBoundingClientRect();
  const crop=wholeWindow?undefined:{x:Math.max(0,Math.floor(rect.x)),y:Math.max(0,Math.floor(rect.y)),width:Math.floor(rect.width),height:Math.floor(Math.min(rect.height,700))};
  await win.webContents.capturePage(crop);await pause(200);win.webContents.invalidate();await pause(200);
  const file=path.join(output,label+'.png');const image=await win.webContents.capturePage(crop);
  check('截图有实际尺寸：'+label,!image.isEmpty()&&image.getSize().width>100,JSON.stringify(image.getSize()));
  fs.writeFileSync(file,image.toPNG());report.shots.push(file);
 };
 try {
  if(app.vault.getAbstractFileByPath(fixture))throw Error('Capture fixture already exists: '+fixture);
  const lines=['## 工作台','### 工作'];
  for(const [level,mark,label] of levels){
   lines.push('- [ ] '+prefix+' '+label+'优先级 '+mark+' <!-- wb:id='+id+'-'+level+' -->');
   if(level==='high')lines.push('  - [ ] '+prefix+' 子任务 📅 '+today+' <!-- wb:id='+id+'-child -->','    - [ ] '+prefix+' 孙任务 <!-- wb:id='+id+'-grand -->');
  }
  lines.push('- [x] '+prefix+' 已完成 ✅ '+today+' <!-- wb:id='+id+'-done -->','- [-] '+prefix+' 已取消 <!-- wb:id='+id+'-cancelled -->','');
  await app.vault.create(fixture,lines.join('\n'));createdFixture=true;
  plugin.data.invalidate();plugin.workbench.resetIndex();
  let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];
  if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}
   await leaf.loadIfDeferred();app.workspace.setActiveLeaf?.(leaf,{focus:false});view=leaf.view;style=view.contentEl.style.cssText;narrowTab=view.narrowTab;
  if(maximized)win.unmaximize();win.setSize(1440,1080);theme(false);
   const taskMode=()=>view.contentEl.querySelector('[data-wb-focus="mode-tasks"]');
   click(taskMode());await wait(()=>taskMode()?.getAttribute('aria-pressed')==='true'&&body(),'任务模式');await stable();
  view.taskScope={scope:'list',list:'工作'};view.taskViews.clear();view.searchOpen={'list:工作':true};
  Object.assign(view.taskView('list:工作'),{query:{text:prefix,priority:'all',date:'all',sort:'priority'},state:'active',range:'all',limit:100});
  await view.render();await stable();
  check('六个优先级根任务可见',levels.every(([level])=>row(level)),body().textContent);
  check('三层任务都可见',!!row('child')&&!!row('grand'));
  check('常驻添加行可用',!!control('quick-add'));
  check('行菜单可用',!!row('normal').querySelector('.wb-source-button'));
  await shot('wide-light');

  if(scenario==='priority'){
   for(const [level,,label] of levels){
    const badge=control('priority-'+id+'-'+level);
    if(level==='normal')check('未设置优先级时隐藏徽章，悬浮操作不重复展示优先级',!badge&&!row(level).querySelector('[aria-label="设置优先级"]'));
    else check(label+'优先级徽章可操作且有读屏名称',badge?.classList.contains('wb-priority-'+level)&&badge.getAttribute('aria-label').includes(label+'优先级'));
   }
   const color=level=>getComputedStyle(control('priority-'+id+'-'+level)).color;
   check('高、中、低优先级颜色不同',color('highest')!==color('medium')&&color('medium')!==color('low'));
   click(row('normal').querySelector('.wb-source-button'));
   const propsEntry=()=>menuItems().find(item=>/^排期与属性/.test(item.querySelector('.menu-item-title')?.textContent.trim()||''));
   await wait(propsEntry,'行菜单排期与属性分组');
   propsEntry().click();
   const priorityEntry=()=>menuItems().find(item=>item.querySelector('.menu-item-title')?.textContent.trim()==='设置优先级');
   await wait(priorityEntry,'行菜单可设置优先级');mouseClick(priorityEntry());
   await pick('无优先级');
   key(row('normal').querySelector('.wb-item-title'),'p');await shot('priority-menu',true);await pick('中');
   await wait(async()=>(await line('normal')).includes('🔼'),'priority write');await stable();
   check('菜单改优先级写回原日记',(await line('normal')).includes('🔼'));
   check('写回后独立优先级同步',control('priority-'+id+'-normal')?.classList.contains('wb-priority-medium'));
  }else if(scenario==='interaction'){
   key(row('normal').querySelector('.wb-item-title'),'d');await shot('due-menu',true);await pick('明天');
   await wait(async()=>(await line('normal')).includes('📅 '+tomorrow),'due write');await stable();
   check('D 键改期写回原日记',(await line('normal')).includes('📅 '+tomorrow));
   check('行内截止日期可见',!!control('date-'+id+'-normal'));
   click(control('date-'+id+'-normal'));await pick('清除截止日期');await wait(async()=>!(await line('normal')).includes('📅'),'clear due');
   check('行内菜单清除截止日期',!(await line('normal')).includes('📅'));
  }else if(scenario==='quick-add'){
   for(const suffix of ['连续添加一','连续添加二']){
    const title=prefix+' '+suffix;set(control('quick-add'),title);key(control('quick-add'),'Enter');
    await wait(async()=>{const file=app.vault.getAbstractFileByPath('Daily/Workbench/'+today+'.md');return file&&(await app.vault.read(file)).includes(title);},'quick add write');await stable();
    check('Enter 添加并写回：'+suffix,(await app.vault.read(app.vault.getAbstractFileByPath('Daily/Workbench/'+today+'.md'))).includes(title));
    check('添加后输入框清空并保持可用：'+suffix,control('quick-add').value===''&&!control('quick-add').disabled);
   }
   const before=await app.vault.read(app.vault.getAbstractFileByPath('Daily/Workbench/'+today+'.md'));
   key(control('quick-add'),'Enter');await pause(250);check('空 Enter 不写日记',await app.vault.read(app.vault.getAbstractFileByPath('Daily/Workbench/'+today+'.md'))===before);
   set(control('quick-add'),'未提交');key(control('quick-add'),'Escape');check('Esc 离开输入框并保留草稿',control('quick-add').value==='未提交'&&document.activeElement!==control('quick-add'));set(control('quick-add'),'');
  }else if(scenario==='management'){
   await state('已完成');await wait(()=>!!row('done'),'completed state');check('已完成视图只显示完成任务',!!row('done')&&!row('highest'));
   await state('已取消');await wait(()=>!!row('cancelled'),'cancelled state');check('已取消视图只显示取消任务',!!row('cancelled')&&!row('done'));
   await state('未完成');await wait(()=>!!row('highest'),'active state');
   set(body().querySelector('.wb-search'),prefix+' 最高');await wait(()=>!!row('highest')&&!row('normal'),'search');check('搜索只保留命中任务',!!row('highest')&&!row('normal'));
   set(body().querySelector('.wb-search'),prefix);await wait(()=>!!row('normal'),'clear search');
   click(control('filters-toggle'));await pick('中');
   await wait(()=>!!row('medium')&&!row('highest'),'priority filter');check('优先级筛选生效',!!row('medium')&&!row('highest'));
  }else if(scenario==='quick-actions'){
    click(row('highest').querySelector('.wb-source-button'));await wait(()=>menuItems().some(item=>item.querySelector('.menu-item-title')?.textContent.trim()==='层级与移动…'),'行菜单');mouseClick(menuItems().find(item=>item.querySelector('.menu-item-title')?.textContent.trim()==='层级与移动…'));await pick('添加子任务');
   await wait(()=>!!control('step-add-'+id+'-highest'),'inline child');
   const childInput=control('step-add-'+id+'-highest');set(childInput,prefix+' 新子任务');await shot('inline-child');key(childInput,'Enter');
   await wait(async()=>(await raw()).includes(prefix+' 新子任务')||!!view.rowError,'child write');
   await stable();check('行菜单添加子任务写回日记',(await raw()).includes(prefix+' 新子任务'),view.rowError?.text||'');
   const before=await raw();click(control('filters-toggle'));await pick('批量选择任务');await wait(()=>!!control('select-'+id+'-normal'),'selection');
   click(control('select-'+id+'-normal'));await stable();click(control('select-'+id+'-medium'));await stable();
   const bar=body().querySelector('.wb-batch');check('批量动作条显示两项',bar.querySelector('.wb-batch-count').textContent.includes('2'));
   click([...bar.querySelectorAll('button')].find(button=>button.textContent==='完成'));
   await wait(async()=>(await line('normal')).startsWith('- [x]')&&(await line('medium')).startsWith('- [x]'),'batch write');await stable();
   check('批量完成写回两条任务',(await line('normal')).startsWith('- [x]')&&(await line('medium')).startsWith('- [x]'));
   click(view.containerEl.querySelector('.wb-toast-undo'));await wait(async()=>(await line('normal')).startsWith('- [ ]')&&(await line('medium')).startsWith('- [ ]'),'batch undo');
   check('撤销恢复两条任务的未完成状态',!(await line('normal')).includes('✅')&&!(await line('medium')).includes('✅'));
   check('撤销保留任务优先级',(await line('medium')).includes('🔼'));
   const untouched=text=>text.split('\n').filter(line=>!line.includes('wb:id='+id+'-normal ')&&!line.includes('wb:id='+id+'-medium ')).join('\n');
   check('批量完成与撤销不改其他正文',untouched(await raw())===untouched(before));
  }else if(scenario==='review'){
   click(control('smart-due'));await wait(()=>!!control('smart-today'),'due scopes');click(control('smart-today'));await wait(()=>!!row('child')&&!row('high'),'smart today');
   check('智能清单按子任务自身日期命中',!!row('child')&&!row('high'));
   check('子任务给出祖先面包屑',!!row('child').querySelector('.wb-ancestor-chip'));
   click(control('smart-all'));await wait(()=>!!row('high'),'list');click(row('high').querySelector('.wb-item-title'));
   await wait(()=>!!document.querySelector('.wb-modal'),'detail');
   const boxes=[...document.querySelectorAll('.wb-insp-sub-row .wb-checkbox-btn')];
   check('详情中的子任务复选框可用',boxes.length>0&&boxes.every(box=>box.getBoundingClientRect().width>=16));
   await shot('task-detail',true);closeModals();
  }else if(!['polish','density','visual'].includes(scenario))throw Error('Unknown scenario: '+scenario);

  if(['polish','density','visual'].includes(scenario)){
   const left=levels.map(([level])=>Math.round(row(level).querySelector('.wb-row-body').getBoundingClientRect().left));
   check('有子任务和无子任务的标题轨对齐',new Set(left).size===1,JSON.stringify(left));
   check('每条根任务只有一个行首复选框',levels.every(([level])=>row(level).querySelectorAll(':scope > .wb-row > [role="checkbox"]').length===1));
   click(control('filters-toggle'));await wait(()=>{const acts=[...document.querySelectorAll('.wb-task-filter-popup .wb-tfp-act')];return acts.some(item=>item.textContent.trim()==='重新读取日记');},'筛选弹窗刷新入口');
   check('筛选弹窗提供重新读取日记',[...document.querySelectorAll('.wb-task-filter-popup .wb-tfp-act')].some(item=>item.textContent.trim()==='重新读取日记'));
   await pick('重新读取日记');await wait(()=>!document.querySelector('.wb-task-filter-popup'),'筛选弹窗已收起');
   theme(true);await shot('wide-dark');
   view.contentEl.style.width='384px';await pause(250);await view.render();await stable();
   await wait(()=>body().getBoundingClientRect().width<=384,'narrow pane');
   const bounds=body().getBoundingClientRect();
   const measure=element=>{const rect=element.getBoundingClientRect();const css=getComputedStyle(element);return {top:rect.top,left:rect.left,width:rect.width,height:rect.height,overflow:css.overflow,clientHeight:element.clientHeight,scrollHeight:element.scrollHeight,scrollTop:element.scrollTop};};
   report.narrow={clientWidth:body().clientWidth,scrollWidth:body().scrollWidth,width:bounds.width,geometry:{pane:measure(body()),list:measure(body().querySelector('.wb-list')),row:measure(row('highest')),viewport:measure(view.contentEl.querySelector('.wb-studio')),screen:measure(view.contentEl)},overflow:[...body().querySelectorAll('*')].filter(element=>element.getBoundingClientRect().right>bounds.right+1).map(element=>({tag:element.tagName,className:String(element.className),width:element.getBoundingClientRect().width,right:element.getBoundingClientRect().right-bounds.right,text:element.textContent.slice(0,60)}))};
   check('窄屏任务行位于可见画布内',report.narrow.geometry.row.top<report.narrow.geometry.viewport.top+report.narrow.geometry.viewport.height);
   await shot('narrow-dark');
   check('窄屏不横向溢出',body().scrollWidth<=body().clientWidth+1,body().scrollWidth+'/'+body().clientWidth);
   check('窄屏独立优先级仍可见',!!control('priority-'+id+'-highest')?.getClientRects().length);
   theme(false);await shot('narrow-light');
  }else{
   await shot('after-interaction');
   if(scenario==='quick-actions'){
    view.contentEl.style.width='320px';await pause(250);await view.render();await stable();
    const target=id+'-highest';
    click(control('step-add-entry-'+target));
    await wait(()=>!!control('step-add-'+target),'窄屏添加子任务');await stable();
    const input=control('step-add-'+target);set(input,'整理下一步计划');input.focus();
    const field=input.getBoundingClientRect(),save=control('step-save-'+target).getBoundingClientRect();
    check('窄屏子任务输入框独占一行，操作按钮在下方',field.width>180&&save.top>=field.bottom&&body().getBoundingClientRect().width<=320);
    check('窄屏取消按钮完整可见',control('step-cancel-'+target).getBoundingClientRect().right<=body().getBoundingClientRect().right);
    await shot('inline-child-narrow');
    click(control('step-cancel-'+target));await wait(()=>!control('step-add-'+target),'窄屏收起');
   }
  }
  report.passed=report.checks.length;report.results=report.checks.map(item=>item.label);return report;
 }finally{
  closeMenus();closeModals();theme(dark);
  if(createdFixture){
   const created=(await plugin.workbench.snapshot()).items.filter(item=>item.path!==fixture&&item.title.startsWith(prefix));
   for(const item of created)await plugin.workbench.remove(item);
   const file=app.vault.getAbstractFileByPath(fixture);if(file)await app.vault.delete(file);
  }
  if(view){view.contentEl.style.cssText=style;view.narrowTab=narrowTab;view.taskViews.clear();view.taskScope={scope:'list',list:'工作'};view.stepAdd=undefined;view.selecting=undefined;view.undoAction=undefined;view.message='';}
   plugin.settings=original;plugin.workbench.resetIndex();plugin.data.invalidate();await plugin.save();await plugin.savePrefs();if(view)await view.render();
  win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
 }
})

(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['obsidian-home'];if(!p?.courses)throw Error('Courses build not loaded');
 const original=structuredClone(p.settings);
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const throttle=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const results=[];const assert=(value,name)=>{if(!value)throw Error(name);results.push(name);};
 const wait=async(predicate,name)=>{for(let i=0;i<90;i++){if(predicate())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timeout: '+name);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const fm=lines=>'---\n'+lines.join('\n')+'\n---\n';
 const nameA='课程 QA·A',nameB='课程 QA·B';
 const paths={
  catalogA:'Learning/'+nameA+'/'+nameA+'-课程目录.md',
  recordA:'Learning/'+nameA+'/'+nameA+'-学习记录.md',
  lessonA1:'Learning/'+nameA+'/lessons/0001-开始.md',
  lessonA2:'Learning/'+nameA+'/lessons/0002-继续.md',
  socraticA2:'Learning/'+nameA+'/lessons/socratic-0002-继续.md',
  referenceA:'Learning/'+nameA+'/素材库.md',
  recordB:'Learning/'+nameB+'/'+nameB+'-学习记录.md',
  noCourse:'Learning/课程 QA·普通笔记.md',
  template:'Learning/Template 课程 QA.md'
 };
 const catalogA=fm(['course: '+nameA,'type: catalog','created: 2026-09-28'])
  +'# 课程目录\n\n1. [[Learning/'+nameA+'/lessons/0001-开始|01 · 开始：把问题写清楚]] —— 从问题开始。\n'
  +'2. [[Learning/'+nameA+'/lessons/0002-继续|02 · 继续：把判断写进流程]] —— 比较两种做法。\n'
  +'   - [[Learning/'+nameA+'/lessons/socratic-0002-继续|02s · 苏格拉底对照版]] —— 提问式读法。\n';
 const recordA=fm(['course: '+nameA,'type: record','created: 2026-09-27'])
  +'# '+nameA+' 学习记录\n\n## 当前路线\n\n1. **开始：把问题写清楚** — 讲义。\n2. **继续：把判断写进流程** — 讲义。\n3. **迁移：做一次真实改造** — 候课。\n\n'
  +'## 下一次从哪里开始\n\n先读 [[Learning/'+nameA+'/lessons/0002-继续|0002 · 继续]]，再练一组小题。\n\n'
  +'- 抽查一：口述两种做法。\n  - 子检查：带上触发条件。\n- 抽查二：指出一处失败信号。\n\n'
  +'续学可说：“继续'+nameA+'，从学习记录接着学。”\n';
 const recordB=fm(['course: '+nameB,'type: record','created: 2026-09-20'])
  +'# '+nameB+' 学习记录\n\n## 当前路线\n\n1. **第一步** — 讲义。\n\n## 下一步与复习\n\n- 待办一：先做一个检查。\n- 待办二：再做一个验证。\n';
 const files={};
 files[paths.catalogA]=catalogA;files[paths.recordA]=recordA;
 files[paths.lessonA1]=fm(['course: '+nameA,'type: lesson','lesson: 1'])+'# 开始\n';
 files[paths.lessonA2]=fm(['course: '+nameA,'type: lesson','lesson: 2'])+'# 继续\n';
 files[paths.socraticA2]=fm(['course: '+nameA,'type: lesson','lesson: 2'])+'# 对照版\n';
 files[paths.referenceA]=fm(['course: '+nameA,'type: reference'])+'# 素材库\n';
 files[paths.recordB]=recordB;
 files[paths.noCourse]='# 普通笔记\n没有 course frontmatter。\n';
 files[paths.template]=fm(['course: '+nameA,'type: record'])+'# 模板\n';
 const demoFiles=Object.keys(files);
 let view;
 try{
  
  p.settings.policy.excludePaths=[...new Set([...p.settings.policy.excludePaths.filter(path=>path!=='Learning'),'Notes'])];
  await p.save();
  for(const path of demoFiles)await write(path,files[path]);
  p.data.invalidate();
  if(maximized)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();
const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  const root=()=>view.contentEl;
  const untilRows=async(count,name)=>{for(let i=0;i<90;i++){if(root().querySelectorAll('.wb-course-row').length===count)return;p.data.invalidate();await view.render();await new Promise(r=>setTimeout(r,80));}throw Error('Timeout: '+name);};
  view.courseDetail=undefined;view.courseMessage='';
  const paneOf=mod=>[...root().querySelectorAll('.wb-pane')].find(el=>el.dataset.wbMod===mod);
  await qaShell.module(paneOf('records'),'course');
  await wait(()=>paneOf('course'),'course pane');
  assert(paneOf('course').querySelector('[data-wb-pane-mod="course"]')?.getAttribute('aria-haspopup')==='menu'&&paneOf('course').querySelectorAll('[data-wb-pane-mod]').length===1,'课程屏头只显示当前模块菜单按钮');
  await untilRows(2,'course rows');
  const rows=()=>[...root().querySelectorAll('.wb-course-row')];
  const row=(name)=>[...root().querySelectorAll('.wb-course-row')].find(el=>el.querySelector('.wb-course-name').textContent===name);
  assert(rows().map(el=>el.querySelector('.wb-course-name').textContent).join('/')===[nameA,nameB].join('/'),'有当前讲义的课程排最前');
  assert(root().querySelector('.wb-panel-sub')?.textContent.includes('2 门课程'),'列表标题显示课程数');
  assert(!root().textContent.includes('Template 课程 QA')&&!root().textContent.includes('普通笔记'),'模板与无 course 笔记不出现');
  const rowA=row(nameA),rowB=row(nameB);
  assert(rowA.querySelector('.wb-chip.is-live')?.textContent==='进行中','进行中课程显示状态章');
  assert(rowA.querySelector('.wb-course-meta').textContent.includes('开课 ')&&rowA.querySelector('.wb-course-meta').textContent.includes('已发布 2 / 3 课'),'课程行显示开课日期与发布进度');
  assert(rowA.querySelector('.wb-course-next-title').textContent==='先读 0002 · 继续，再练一组小题。','下一步摘要取学习记录章节首条');
  assert(!rowB.querySelector('.wb-chip.is-live')&&rowB.querySelector('.wb-course-next-title').textContent==='待办一：先做一个检查。','无当前讲义的课程不显示状态章，摘要取首条');
  assert(rowA.querySelector('.wb-course-side .wb-primary')?.textContent==='继续'&&rowB.querySelector('.wb-course-side .wb-primary')?.textContent==='打开记录','主按钮按有无当前讲义变化');
  assert(rowA.tabIndex===0&&rowA.querySelectorAll('[tabindex="0"]').length===0,'课程行只有一个 Tab 停靠点，行内按钮退居方向键');
  rowA.focus();rowA.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  assert(document.activeElement?.dataset.wbFocus==='course-name-'+nameA,'→ 把焦点送进行内名称按钮');
  rowA.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  assert(document.activeElement?.dataset.wbFocus==='course-open-'+nameA,'→ 继续到主按钮');
  rowA.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  assert(document.activeElement?.dataset.wbFocus==='course-menu-'+nameA,'→ 继续到行菜单');
  rowA.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  assert(document.activeElement?.dataset.wbFocus==='course-name-'+nameA,'→ 在行内控件间循环');
  rowA.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));
  assert(document.activeElement?.dataset.wbFocus==='course-menu-'+nameA,'← 反向循环到行菜单');
  rowA.focus();rowA.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await wait(()=>root().querySelector('.wb-course-back'),'course detail');
  assert(document.activeElement?.dataset.wbFocus==='course-back','打开详情后焦点落在返回按钮');
  assert(root().querySelector('.wb-course-title')?.textContent===nameA,'详情显示课程名');
  assert(root().querySelectorAll('.wb-course-items .wb-course-item').length===4,'继续学习列出章节条目');
  const items=()=>[...root().querySelectorAll('.wb-course-items .wb-course-item')];
  assert(items().map(el=>el.dataset.depth).join(',')==='0,0,1,0','嵌套列表作为子条缩进');
  assert(items()[0].textContent==='先读 0002 · 继续，再练一组小题。','条目保留原文并压平链接');
  const lessons=()=>[...root().querySelectorAll('.wb-course-lesson')];
  assert(lessons().length===4,'讲义列表包含已发布、对照版与候课');
  assert(lessons().map(el=>el.querySelector('.wb-course-lesson-no').textContent).join('/')==='0001/0002/0002/0003','讲义按编号排列，对照版同号在后');
  assert(lessons()[2].classList.contains('is-sub')&&lessons()[3].classList.contains('is-planned'),'对照版子行与候课样式');
  assert(lessons()[1].querySelector('.wb-chip.is-live')?.textContent==='当前'&&lessons()[1].querySelector('.wb-course-lesson-state').textContent==='已发布','当前讲义与已发布状态');
  assert(lessons()[3].querySelector('.wb-course-lesson-state').textContent==='候课'&&!lessons()[3].querySelector('.wb-text-button'),'候课讲义没有打开入口');
  assert(lessons()[3].querySelector('.wb-course-lesson-title').textContent==='迁移：做一次真实改造','候课标题取学习记录路线');
  assert(lessons()[2].querySelector('.wb-course-lesson-title').textContent==='苏格拉底对照版','对照版标题取课程目录');
  assert(lessons()[0].tabIndex===0&&lessons()[0].getAttribute('role')==='button'&&lessons()[0].querySelector('.wb-text-button')?.tabIndex===-1,'已发布讲义整行是一个 Tab 停靠点，内部「打开」退出顺序');
  assert(!lessons()[3].hasAttribute('tabindex')&&lessons()[3].getAttribute('role')!=='button','候课讲义不可聚焦，也不冒充按钮');
  assert([...root().querySelectorAll('.wb-course-links .wb-text-button')].map(el=>el.textContent).join('/')==='课程目录/学习记录/素材库','资料与入口列出目录、记录与资料');
  assert(root().querySelector('.wb-course-foot')?.textContent.includes('Learning/'+nameA+'/')&&root().querySelector('.wb-course-foot')?.textContent.includes('只读'),'页脚显示来源路径与只读');
  const originalOpen=p.openTarget;let opened;
  try{
   p.openTarget=async target=>{opened=target;};
   const detailButton=label=>[...root().querySelectorAll('.wb-course-head button, .wb-course-actions button')].find(el=>el.textContent===label);
   detailButton('继续学习').click();
   await wait(()=>opened,'open current');assert(opened.path===paths.lessonA2,'「继续学习」打开当前讲义');
   opened=undefined;detailButton('打开学习记录').click();await wait(()=>opened,'open record');assert(opened.path===paths.recordA,'详情可打开学习记录');
   opened=undefined;detailButton('打开课程目录').click();await wait(()=>opened,'open catalog');assert(opened.path===paths.catalogA,'详情可打开课程目录');
   opened=undefined;lessons()[0].focus();lessons()[0].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await wait(()=>opened,'open lesson');assert(opened.path===paths.lessonA1,'讲义行可用 Enter 直接打开');
   opened=undefined;[...root().querySelectorAll('.wb-course-links .wb-text-button')].find(el=>el.textContent==='素材库').click();await wait(()=>opened,'open reference');assert(opened.path===paths.referenceA,'资料入口打开资料笔记');
   root().querySelector('[data-wb-focus="course-back"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
   await wait(()=>root().querySelectorAll('.wb-course-row').length===2,'back to list');
   assert(document.activeElement?.dataset.wbFocus==='course-'+nameA,'详情按 Esc 返回列表并把焦点还给来源课程行');
   const openRowMenu=async name=>{row(name).querySelector('.wb-icon-button').click();await wait(()=>document.querySelector('.menu-item'),'row menu');};
   const menuClick=label=>{const item=[...document.querySelectorAll('.menu-item')].find(el=>el.textContent.trim()===label);if(!item)throw Error('Missing menu item '+label);item.click();};
   await openRowMenu(nameA);
   const menuLabels=[...document.querySelectorAll('.menu-item')].map(el=>el.textContent.trim());
   assert(menuLabels.join('/')==='打开课程目录/打开学习记录/复制续学指令','行菜单含目录、学习记录与续学指令（安排复习已休眠移除）');
   opened=undefined;menuClick('打开课程目录');await wait(()=>opened,'menu catalog');assert(opened.path===paths.catalogA,'菜单可打开课程目录');
   await openRowMenu(nameA);menuClick('复制续学指令');
   await wait(()=>root().querySelector('.wb-status')?.textContent.includes('已复制续学指令'),'copy message');
   let copied='';try{copied=require('@electron/remote').clipboard.readText();}catch{}
   if(copied)assert(copied==='继续'+nameA+'，从学习记录接着学。','复制的续学指令取学习记录原文');
  }finally{p.openTarget=originalOpen;}
  p.settings.policy.excludePaths=[...new Set([...p.settings.policy.excludePaths,'Learning'])];await p.save();p.data.invalidate();
  await view.render();await wait(()=>root().querySelector('.wb-empty'),'course empty');
  assert(root().querySelector('.wb-empty')?.textContent.includes('还没有课程笔记'),'排除来源后显示空状态');
  p.settings.policy.excludePaths=[...new Set([...original.policy.excludePaths,'Notes'])];await p.save();p.data.invalidate();
  await view.render();
  await untilRows(2,'course restored');
  root().style.width='390px';root().style.flex='none';
  await new Promise(r=>setTimeout(r,150));
  assert(root().scrollWidth<=root().clientWidth+1,'390px 课程列表没有横向溢出');
  row(nameA).querySelector('.wb-course-name').click();
  await wait(()=>root().querySelector('.wb-course-back'),'narrow detail');
  await new Promise(r=>setTimeout(r,150));
  assert(root().scrollWidth<=root().clientWidth+1,'390px 课程详情没有横向溢出');
  const access=window.qaHomeAccess?.summary();if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  return {passed:results.length,results,access};
 }finally{
  for(const el of document.querySelectorAll('.modal-container .modal-header-button, .modal-container .modal-close-button'))el.click();
  p.settings=original;await p.save();
  for(const path of demoFiles){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  const folderFile=app.vault.getAbstractFileByPath('Learning');if(folderFile)await app.vault.delete(folderFile,true).catch(()=>{});
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;
  if(current){current.contentEl.style.removeProperty('width');current.contentEl.style.removeProperty('flex');current.courseDetail=undefined;current.courseMessage='';}
  p.data.invalidate();
  win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttle);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

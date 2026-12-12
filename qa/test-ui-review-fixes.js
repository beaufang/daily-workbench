(async()=>{
 if(!globalThis.qaExpectedVault||app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['daily-workbench'],fs=require('fs'),path=require('path');
 const settings=structuredClone(p.settings),win=require('@electron/remote').getCurrentWindow(),size=win.getSize(),maximized=win.isMaximized(),dark=document.body.classList.contains('theme-dark');
 const results=[],shots=[],backups=new Map(),metrics={};let view,style,hostTab;
 const output=path.join(globalThis.qaCaptureRoot,'ui-review-fixes');fs.mkdirSync(output,{recursive:true});
 const pause=(ms=180)=>new Promise(resolve=>setTimeout(resolve,ms));
 const wait=async(test,label)=>{for(let n=0;n<120;n++){if(await test())return;await pause(50);}throw Error('Timeout: '+label);};
 const assert=(ok,label)=>{if(!ok)throw Error(label);results.push(label);};
 const root=()=>view.contentEl;const pane=mod=>root().querySelector('.wb-pane[data-wb-mod="'+mod+'"]');
 const settle=async()=>{await view.render();await pause();};
 const click=async(selector)=>{qaShell.click(selector,root());await settle();};
 const input=(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));};
 const backup=async file=>{if(!backups.has(file))backups.set(file,await app.vault.adapter.exists(file)?await app.vault.adapter.read(file):null);};
 const write=async(file,text)=>{await backup(file);const old=app.vault.getAbstractFileByPath(file);if(old)await app.vault.modify(old,text);else await app.vault.create(file,text);};
 const theme=night=>{document.body.classList.toggle('theme-dark',night);document.body.classList.toggle('theme-light',!night);};
 const shot=async(name,mod)=>{if(mod){const jump=root().querySelector('[data-wb-jump="'+mod+'"]');jump?.click();}await pause();const rect=root().getBoundingClientRect();const file=path.join(output,name+'.png');fs.writeFileSync(file,(await win.webContents.capturePage({x:Math.floor(rect.x),y:Math.floor(rect.y),width:Math.floor(rect.width),height:Math.floor(rect.height)})).toPNG());shots.push(file);};
 const taskPath='Daily/Workbench/2026-10-08.md',reqPath='Notes/Workbench/UI验收需求.md',course='UI验收课程';
 const longTitle='UI验收讲义：在多模块和窄屏之间保持完整上下文，区分名称相同但操作目标不同的连续案例';
 const lessonPath='Notes/Workbench/'+longTitle+'.md';
 const next='先完成中文与 English 混排的长说明，再核对末尾的关键动作：记录实际结果并继续下一讲。';
 try{
  let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}app.workspace.setActiveLeaf(leaf,{focus:false});view=leaf.view;style=root().getAttribute('style');
  await p.save();
  await write(taskPath,'## 工作台\n### 工作\n- [ ] UI验收焦点任务 <!-- wb:id=ui-review-root -->\n  - [ ] UI验收子任务 <!-- wb:id=ui-review-child -->\n- [ ] UI验收长标题根任务在窄屏保留完整操作上下文 ⏫ 📅 2026-11-09 <!-- wb:id=ui-read-root -->\n  - [ ] UI验收长标题子任务在窄屏保留完整操作上下文 🔼 📅 2026-11-09 <!-- wb:id=ui-read-child -->\n    - [ ] UI验收长标题孙任务在窄屏保留完整操作上下文 📅 2026-11-09 <!-- wb:id=ui-read-grand -->\n');
  await write(reqPath,'---\ncategories:\n  - "[[需求迭代]]"\n状态: 待开始\n转测日期: 2026-10-27\n上线日期: 2026-10-30\n---\n合成数据。\n');
  await write('Notes/Workbench/UI验收课程目录.md','---\ncourse: '+course+'\ntype: catalog\n---\n1. [['+lessonPath.replace(/\.md$/,'')+'|'+longTitle+']]\n');
  await write('Notes/Workbench/UI验收课程记录.md','---\ncourse: '+course+'\ntype: record\n---\n## 下一次从哪里开始\n\n'+next+'\n');
  await write(lessonPath,'---\ncourse: '+course+'\ntype: lesson\nlesson: 1\n---\n合成长讲义。\n');
  const today=await p.capture.preview('daily');await backup(today.path);
  p.data.invalidate();p.workbench.resetIndex();p.iterations.resetIndex();p.courses.resetIndex();
  await wait(async()=>(await p.courses.snapshot()).items.some(row=>row.name===course),'course indexed');
  if(maximized)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  await click('[data-wb-focus="preset-plan"]');await click('[data-wb-focus="smart-all"]');
  input(root().querySelector('[data-wb-focus="search"]'),'UI验收');await pause(260);await settle();
  const task=()=>root().querySelector('[data-wb-focus="title-ui-review-root"]');
  await wait(task,'task visible');
  const readIds=['ui-read-root','ui-read-child','ui-read-grand'];metrics.taskReadability={};
  for(const width of [390,560,200]){
   root().style.width=width+'px';root().style.flex='none';await pause();
   const measures=readIds.map(id=>{
    const title=root().querySelector('[data-wb-focus="title-'+id+'"]'),row=title.closest('.wb-subtask,.wb-item'),head=row.querySelector(':scope > .wb-row')||row,actions=head.querySelector(':scope > [data-wb-task-actions]'),menu=head.querySelector(':scope > .wb-source-button,:scope > .wb-step-menu'),titleBounds=title.getBoundingClientRect(),rowBounds=row.getBoundingClientRect();
    const controls=[...actions.querySelectorAll('button')],headCss=getComputedStyle(head),checkBounds=head.querySelector('.wb-checkbox').getBoundingClientRect(),menuBounds=menu.getBoundingClientRect();
    const paddingLeft=parseFloat(headCss.paddingLeft),paddingRight=parseFloat(headCss.paddingRight),columnGap=parseFloat(headCss.columnGap),availableTitleWidth=head.clientWidth-paddingLeft-paddingRight-checkBounds.width-menuBounds.width-columnGap*2;
    const geometry={requestedWidth:width,workbenchWidth:root().clientWidth,paneWidth:pane('tasks').clientWidth,headWidth:head.clientWidth,rowWidth:rowBounds.width,titleWidth:titleBounds.width,availableTitleWidth,paddingLeft,paddingRight,columnGap,checkboxWidth:checkBounds.width,menuWidth:menuBounds.width,display:headCss.display};
    assert(titleBounds.width>=availableTitleWidth-1&&(pane('tasks').clientWidth<350||titleBounds.width>=200),width+'px '+id+' 标题占满该行可用阅读宽度 '+JSON.stringify(geometry));
    assert(actions.getBoundingClientRect().top>=titleBounds.bottom-1,width+'px '+id+' 次要动作位于标题下方');
    assert(controls.every(control=>{const rect=control.getBoundingClientRect();return rect.width>0&&rect.height>0&&rect.left>=rowBounds.left-1&&rect.right<=rowBounds.right+1;}),width+'px '+id+' 操作组完整呈现且不溢出');
    assert(menu.getBoundingClientRect().top<titleBounds.bottom&&menu.getBoundingClientRect().right<=rowBounds.right+1,width+'px '+id+' 行尾菜单保留在标题行');
    const ring=[...head.querySelectorAll('[data-wb-focus]')].filter(control=>control.matches('button,input'));
    assert(ring.filter(control=>control.tabIndex===0).length===(id==='ui-read-root'?1:0),width+'px '+id+' 保留整行单一 Tab 入口');
    return {id,...geometry,titleLines:Math.round(titleBounds.height/parseFloat(getComputedStyle(title).lineHeight)),actionsHeight:actions.getBoundingClientRect().height};
   });
   metrics.taskReadability[width]=measures;if(width>=390)assert(measures.every(item=>item.titleLines<=2),width+'px 三层中文长标题最多两行');
   if(width===390){const title=root().querySelector('[data-wb-focus="title-ui-read-child"]');title.focus();title.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));assert(document.activeElement?.dataset.wbFocus==='step-add-entry-ui-read-child','窄屏子任务方向键仍可进入操作组');const menu=root().querySelector('[data-wb-focus="source-ui-read-child"]');menu.click();await wait(()=>document.querySelector('.menu-item'),'narrow task menu');assert([...document.querySelectorAll('.menu-item')].some(item=>item.textContent.includes('编辑详情')),'窄屏子任务菜单仍可操作');await qaShell.escape();await shot('00-task-readability-390-light','tasks');}
  }
  root().style.removeProperty('width');root().style.removeProperty('flex');await pause();
  hostTab=app.scope.register(null,'Tab',()=>false);
  for(const width of [390,560]){
   root().style.width=width+'px';root().style.flex='none';await pause();
   await click('[data-wb-focus="title-ui-review-root"]');
   const main=pane('tasks').querySelector('.wb-task-main'),detail=pane('tasks').querySelector('.wb-task-detail');
   await wait(()=>main.inert,'narrow inert');assert(main.inert,width+'px 详情隔离后台列表');assert(main.getAttribute('aria-hidden')==='true',width+'px 后台列表对辅助技术隐藏');
   assert(detail.getAttribute('role')==='dialog',width+'px 覆盖详情声明对话区域');
   const name=detail.querySelector('[data-wb-focus="detail-name"]');name.focus();main.querySelector('[data-wb-focus="search"]').focus();assert(document.activeElement===name,width+'px 被遮挡搜索不能夺取焦点');
   const controls=[...detail.querySelectorAll('button,input,textarea,select,a[href],[tabindex]')].filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&el.getClientRects().length);
   const first=controls[0],last=controls.at(-1);first.focus();const backwards=new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true});first.dispatchEvent(backwards);assert(backwards.defaultPrevented&&document.activeElement===last,width+'px Shift+Tab 留在详情');
   const forwards=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});last.dispatchEvent(forwards);assert(forwards.defaultPrevented&&document.activeElement===first,width+'px Tab 留在详情');
   first.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));assert(document.activeElement===controls[1],width+'px 宿主拦截时仍可前进到详情下一控件');
   controls[1].dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));assert(document.activeElement===first,width+'px 宿主拦截时仍可返回详情上一控件');
   if(width===390)await shot('01-detail-390-light');
   detail.querySelector('[aria-label="关闭任务详情"]').click();await wait(()=>!root().querySelector('.wb-task-detail'),'close detail');await wait(()=>document.activeElement===task(),'restore row focus');assert(document.activeElement===task(),width+'px 关闭详情返回来源任务');
  }
  app.scope.unregister(hostTab);hostTab=undefined;
  root().style.removeProperty('width');root().style.removeProperty('flex');await pause();
  await qaShell.action(pane('requirements'),'close');await settle();await click('[data-wb-focus="title-ui-review-root"]');
  await wait(()=>!pane('tasks').querySelector('.wb-task-main').inert,'wide detail');assert(pane('tasks').clientWidth>980,'宽屏任务区域超过覆盖断点');
  const wideMain=pane('tasks').querySelector('.wb-task-main');wideMain.querySelector('[data-wb-focus="search"]').focus();assert(wideMain.contains(document.activeElement),'宽屏并排保留列表交互');assert(root().querySelector('.wb-task-detail').getAttribute('role')==='region','宽屏详情为区域而非模态');
  await shot('02-detail-wide-light');
  root().querySelector('[data-wb-focus="detail-name"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await wait(()=>!root().querySelector('.wb-task-detail'),'escape detail');await wait(()=>document.activeElement===task(),'escape return');assert(document.activeElement===task(),'Esc 返回来源任务');
  const wideRow=root().querySelector('[data-wb-id="ui-read-root"] > .wb-row'),wideTitle=wideRow.querySelector('.wb-item-title').getBoundingClientRect(),widePriority=wideRow.querySelector('.wb-task-priority').getBoundingClientRect();assert(getComputedStyle(wideRow).display==='flex'&&getComputedStyle(wideRow.querySelector('[data-wb-task-actions]')).display==='contents','宽屏保持原有单行任务布局');assert(widePriority.top<wideTitle.bottom&&widePriority.bottom>wideTitle.top,'宽屏优先级与标题仍在同一行');await shot('00-task-readability-wide-light','tasks');
  await click('[data-wb-focus="title-ui-review-root"]');input(root().querySelector('[data-wb-focus="detail-note"]'),'保存后继续编辑相邻任务');await click('[data-wb-focus="detail-save"]');await wait(()=>document.activeElement===task(),'save source return');assert(document.activeElement===task(),'保存后仍可见时返回来源任务');
  input(root().querySelector('[data-wb-focus="search"]'),'UI验收焦点任务');await pause(260);await settle();
  await click('[data-wb-focus="title-ui-review-root"]');const renamed=root().querySelector('[data-wb-focus="detail-name"]');input(renamed,'已保存的新名称');await click('[data-wb-focus="detail-save"]');
  await wait(()=>!root().querySelector('.wb-task-detail'),'saved detail');await wait(()=>document.activeElement?.dataset.wbFocus==='search','filtered fallback');assert(document.activeElement.dataset.wbFocus==='search','保存后来源被筛除时回到搜索');assert((await app.vault.adapter.read(taskPath)).includes('已保存的新名称'),'保存修改写入原日记');
  await click('[data-wb-focus="preset-plan"]');input(root().querySelector('[data-wb-focus="req-search"]'),'UI验收需求');await pause(260);await settle();
  const cols=()=>[...pane('requirements').querySelectorAll('.wb-col')];assert(cols().map(el=>el.dataset.wbStatus).join('/')==='待开始/进行中/已完成','搜索后仍保留三种状态列');assert(cols().filter(el=>el.querySelector('.wb-count').textContent==='0').length===2,'空状态列显示零计数');
  const reqTitle=pane('requirements').querySelector('.wb-iter-title');reqTitle.focus();const slash=new KeyboardEvent('keydown',{key:'/',bubbles:true,cancelable:true});reqTitle.dispatchEvent(slash);assert(document.activeElement?.dataset.wbFocus==='req-search','需求屏斜线进入需求搜索');assert(slash.defaultPrevented,'已消费搜索快捷键阻止默认行为');
  const searchInput=document.activeElement;const typing=new KeyboardEvent('keydown',{key:'/',bubbles:true,cancelable:true});searchInput.dispatchEvent(typing);assert(!typing.defaultPrevented&&document.activeElement===searchInput,'输入框内斜线不被接管');
  const filter=root().querySelector('[data-wb-focus="req-filter"]');filter.value='待开始';filter.dispatchEvent(new Event('change',{bubbles:true}));await settle();
  const card=pane('requirements').querySelector('.wb-iter-card'),destination=cols().find(el=>el.dataset.wbStatus==='进行中');assert(!!destination,'状态筛选后仍可找到空目标列');
  const transfer=new DataTransfer();card.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:transfer}));destination.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:transfer}));destination.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
  await wait(async()=>(await p.iterations.snapshot()).items.find(row=>row.path===reqPath)?.status==='进行中','drag status');assert((await app.vault.adapter.read(reqPath)).includes('进行中'),'拖入空列后状态写回原笔记');
  const clearFilter=root().querySelector('[data-wb-focus="req-filter"]');clearFilter.value='all';clearFilter.dispatchEvent(new Event('change',{bubbles:true}));await settle();root().style.width='390px';root().style.flex='none';await pause();
  for(const mode of ['schedule','archive']){
   await click('[data-wb-focus="req-view-'+mode+'"]');
   if(mode==='archive'){await write(reqPath,'---\ncategories:\n  - "[[需求迭代]]"\n状态: 进行中\n转测日期: 2026-10-20\n上线日期: 2026-10-21\n---\n合成数据。\n');p.data.invalidate(reqPath);p.iterations.resetIndex();await settle();}
   await wait(()=>pane('requirements').querySelector('.wb-table tbody tr'),mode+' table');const wrap=pane('requirements').querySelector('.wb-table-wrap'),line=wrap.querySelector('tbody tr');
   assert(wrap.scrollWidth<=wrap.clientWidth+1,mode+' 390px 无横向滚动');assert(getComputedStyle(line).display==='grid',mode+' 窄屏使用紧凑列表');assert([...line.querySelectorAll('[data-label]')].map(el=>el.dataset.label).join('/')==='状态/转测日期/上线日期',mode+' 保留状态与日期字段标签');assert([...line.querySelectorAll('.wb-table-date')].every(el=>/\d{4}-\d{2}-\d{2}/.test(el.textContent)),mode+' 两个日期完整可读');
   await shot('03-'+mode+'-390-light','requirements');
  }
  root().style.removeProperty('width');root().style.removeProperty('flex');await pause();await click('[data-wb-focus="preset-write"]');
  root().style.width='390px';root().style.flex='none';root().querySelector('[data-wb-focus="records-search"]').focus();await pause();document.activeElement?.blur();
  const recordPane=pane('records');
  const captureInput=recordPane.querySelector('[data-wb-focus="capture-input"]');
  const captureBody=recordPane.querySelector('.wb-capture-body');
  const captureField=recordPane.querySelector('.wb-capture-field');
  const captureBar=recordPane.querySelector('.wb-capture-bar');
  const hint=captureBar.querySelector('.wb-capture-status');
  const measureComposer=()=>{
   const inputBounds=captureInput.getBoundingClientRect();
   const bodyBounds=captureBody.getBoundingClientRect();
   const barBounds=captureBar.getBoundingClientRect();
   const hintBounds=hint.getBoundingClientRect();
   return {
    inputWidth:inputBounds.width,inputHeight:inputBounds.height,fieldWidth:captureField.getBoundingClientRect().width,
    bodyWidth:bodyBounds.width,bodyHeight:bodyBounds.height,hintText:hint.textContent.trim(),
    hintVisible:hintBounds.width>0&&hintBounds.height>0&&getComputedStyle(hint).visibility==='visible',
    barBelowInput:barBounds.top>=inputBounds.bottom-1,
    hintInsideBar:hintBounds.left>=barBounds.left-1&&hintBounds.right<=barBounds.right+1&&hintBounds.top>=barBounds.top-1&&hintBounds.bottom<=barBounds.bottom+1,
    noOverflow:[root(),recordPane,captureBody,captureField,captureBar].every(el=>el.scrollWidth<=el.clientWidth+1)
   };
  };
  const idleComposer=measureComposer();
  assert(idleComposer.inputWidth>=200,'窄屏输入区至少 200px');
  assert(Math.abs(idleComposer.inputWidth-idleComposer.fieldWidth)<=1&&Math.abs(idleComposer.inputHeight-80)<=1,'窄屏正文占满字段宽度并保持 80px 高');
  captureInput.focus();assert(document.activeElement===captureInput,'正文获得 DOM 焦点');
  if(!document.hasFocus())captureInput.dispatchEvent(new FocusEvent('focus'));
  const focusedComposer=measureComposer();
  metrics.composer={idle:idleComposer,focused:focusedComposer};
  const composerStates=[idleComposer,focusedComposer];
  assert(composerStates.every(state=>state.hintVisible&&state.hintText==='Ctrl + Enter'),'窄屏聚焦前后均显示快捷键提示');
  assert(composerStates.every(state=>state.barBelowInput&&state.hintInsideBar),'窄屏提示始终在正文下方的工具栏内');
  assert(composerStates.every(state=>state.noOverflow),'窄屏记录框与工具栏无横向溢出');
  assert(['inputWidth','inputHeight','bodyWidth','bodyHeight'].every(key=>Math.abs(idleComposer[key]-focusedComposer[key])<=1),'聚焦前后正文和记录框宽高稳定');
  if(!document.hasFocus())captureInput.dispatchEvent(new FocusEvent('blur'));
  root().querySelector('[data-wb-focus="records-search"]').focus();root().querySelector('[data-wb-focus="records-search"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  await shot('04-records-390-light');
  const query=root().querySelector('[data-wb-focus="records-search"]');input(query,'不匹配的过滤条件');await pause(260);await settle();
  const recordText='UI验收新增记录 '+Date.now();const composer=root().querySelector('[data-wb-focus="capture-input"]');composer.focus();composer.textContent=recordText;composer.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:recordText}));
  await click('[data-wb-focus="capture-submit"]');await wait(()=>root().querySelector('.wb-record-receipt'),'hidden receipt');assert(root().querySelector('[data-wb-focus="records-search"]').value==='不匹配的过滤条件','提交后保留原搜索');assert(root().querySelector('.wb-record-receipt').textContent.includes('当前条件下不可见'),'不可见记录给出原因');assert((await app.vault.adapter.read(today.path)).split(recordText).length===2,'正本只新增一条记录');
  await shot('05-hidden-record-receipt');await click('[data-wb-focus="records-show-created"]');
  await wait(()=>document.activeElement?.classList.contains('wb-record'),'created record focused');assert(document.activeElement.textContent.includes(recordText),'查看记录定位刚写入条目');assert(root().querySelector('[data-wb-focus="records-search"]').value===''&&root().querySelector('[data-wb-focus="records-range"]').value==='all','主动查看时清除搜索和时间条件');assert(!root().querySelector('.wb-record-receipt'),'查看后收起回执');
  await shot('06-created-record-visible');
  await click('[data-wb-focus="preset-quad"]');const previousCourse=pane('course').querySelector('.wb-course-back');if(previousCourse){previousCourse.click();await settle();}await wait(()=>pane('course').querySelector('.wb-course-row'),'course row');
  const courseRow=[...pane('course').querySelectorAll('.wb-course-row')].find(el=>el.textContent.includes(course));const summary=courseRow.querySelector('.wb-course-next-title');assert(summary.textContent===next,'课程下一步完整保留');assert(getComputedStyle(summary).whiteSpace==='normal'&&getComputedStyle(summary).overflow==='visible','窄屏课程下一步允许完整换行');
  courseRow.querySelector('.wb-course-name').click();await settle();const lesson=pane('course').querySelector('.wb-course-lesson-title');assert(lesson.textContent.includes('连续案例'),'长讲义标题保留末尾差异');assert(getComputedStyle(lesson).whiteSpace==='normal','窄屏长讲义标题可换行');
  const narrowPanes=[...root().querySelectorAll('.wb-pane')].map(el=>el.getBoundingClientRect());assert(narrowPanes.every((rect,index)=>index===0||rect.top>=narrowPanes[index-1].bottom-1),'四屏堆叠时各模块不重叠');assert([...root().querySelectorAll('.wb-pane-body')].every(el=>el.scrollHeight<=el.clientHeight+1),'窄屏面板高度容纳完整正文');
  const seam=root().querySelector('.wb-split.is-col > .wb-handle'),upper=seam.previousElementSibling,beforeHeight=upper.getBoundingClientRect().height;seam.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));await pause();assert(upper.getBoundingClientRect().height>=beforeHeight+11,'自然堆叠仍保留纵向分隔键盘调整');await shot('07-course-390-light','course');
  const courseBack=pane('course').querySelector('.wb-course-back');courseBack.focus();const noSearch=new KeyboardEvent('keydown',{key:'/',bubbles:true,cancelable:true});courseBack.dispatchEvent(noSearch);assert(document.activeElement===courseBack&&!noSearch.defaultPrevented,'课程没有搜索时不跳到其他屏');
  courseBack.click();await settle();
  const rgb=value=>value.match(/[\d.]+/g).slice(0,3).map(Number);const lum=channels=>channels.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
  input(root().querySelector('[data-wb-focus="search"]'),'');await pause(260);await settle();metrics.priority={};metrics.star={};
  for(const night of [false,true]){
   theme(night);document.activeElement?.blur();await pause();const control=pane('tasks').querySelector('.wb-priority-normal'),css=getComputedStyle(control),bg=rgb(getComputedStyle(root()).backgroundColor),fg=rgb(css.color),alpha=Number(css.opacity),a=lum(fg.map((v,i)=>v*alpha+bg[i]*(1-alpha))),b=lum(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
   metrics.priority[night?'dark':'light']={ratio,opacity:alpha};assert(alpha===1,(night?'深':'浅')+'色未设优先级旗标不透明');assert(ratio>=4.5,(night?'深':'浅')+'色未设优先级旗标达到 4.5:1');
   const star=pane('tasks').querySelector('.wb-task-star[aria-pressed=false]'),starCss=getComputedStyle(star);let surface=star.parentElement;
   while(surface&&getComputedStyle(surface).backgroundColor==='rgba(0, 0, 0, 0)')surface=surface.parentElement;
   const starBg=rgb(getComputedStyle(surface).backgroundColor),starFg=rgb(starCss.color),starAlpha=Number(starCss.opacity),starLum=lum(starFg.map((v,i)=>v*starAlpha+starBg[i]*(1-starAlpha))),surfaceLum=lum(starBg),starRatio=(Math.max(starLum,surfaceLum)+.05)/(Math.min(starLum,surfaceLum)+.05);
   metrics.star[night?'dark':'light']={ratio:starRatio,opacity:starAlpha};assert(starAlpha===1&&starRatio>=3,(night?'深':'浅')+'色未选中星标对比度至少 3:1');
   star.focus();const focusRules=[...document.styleSheets].flatMap(sheet=>{try{return [...sheet.cssRules];}catch{return [];}}).filter(rule=>rule.selectorText?.includes('.home-workbench button:focus-visible'));assert(document.activeElement===star&&focusRules.some(rule=>parseFloat(rule.style.outline)>=2&&/\bsolid\b/.test(rule.style.outline)),(night?'深':'浅')+'色星标可聚焦，CSSOM 保留至少 2px 焦点轮廓规则');

  }
  await shot('08-quad-390-dark','requirements');
  root().style.removeProperty('width');root().style.removeProperty('flex');await settle();
  root().dispatchEvent(new KeyboardEvent('keydown',{key:'?',bubbles:true,cancelable:true}));await wait(()=>document.querySelector('.wb-shortcuts'),'shortcut modal');
  const modal=document.querySelector('.wb-shortcuts');const shortcutText=[...modal.querySelectorAll('dt')].map(el=>el.textContent);assert(shortcutText.includes('↑或↓')&&shortcutText.includes('←或→'),'替代方向键用或连接');assert(shortcutText.includes('Alt+↑或Alt+↓'),'组合键与替代组合区分');assert(!shortcutText.some(text=>text.includes('↑+↓')||text.includes('[+]')),'不再产生错误组合键说明');
  const taskKeys=[...modal.querySelectorAll('.wb-shortcut-group')].find(el=>el.querySelector('h3').textContent==='任务行').querySelector('dl').textContent;await shot('09-shortcuts');modal.querySelector('.wb-modal-actions button').click();await pause();
  p.openSettings();await wait(()=>app.setting.popout?.win?.document?.querySelector('.wb-settings'),'settings');const settingsDoc=app.setting.popout.win.document;settingsDoc.querySelector('[data-wb-setting="tab-help"]').click();const help=settingsDoc.querySelector('.wb-settings-panel');
  assert(help.textContent.includes('复选框表示完成状态；旗标与级别文字表示优先级；星标表示当前关注；行尾日期表示截止日期'),'设置图例对应四个独立控件');assert(!help.textContent.includes('复选框描边表示优先级'),'帮助不再解释旧复选框颜色');assert(help.querySelector('.wb-settings-keys').textContent===taskKeys,'设置与快捷键总览共用任务按键说明');app.setting.close();
  return {passed:results.length,results,shots,metrics,manual:['系统焦点下的视觉状态需手工体验；后台旅程使用 DOM 焦点事件']};
 }finally{
  if(hostTab)app.scope.unregister(hostTab);
  app.setting.close();for(const el of document.querySelectorAll('.wb-shortcuts .wb-modal-actions button'))el.click();
  const editor=root()?.querySelector('.wb-detail-editor');if(editor){editor.querySelector('[aria-label="关闭任务详情"]')?.click();[...editor.querySelectorAll('.wb-modal-gate button')].find(el=>el.textContent==='放弃修改')?.click();}
  for(const [file,text] of backups){const existing=app.vault.getAbstractFileByPath(file);if(text===null){if(existing)await app.vault.delete(existing);}else if(existing)await app.vault.modify(existing,text);else await app.vault.create(file,text);}
  if(view){if(style===null)root().removeAttribute('style');else if(style!==undefined)root().setAttribute('style',style);}
  p.settings=settings;await p.save();p.data.invalidate();p.workbench.resetIndex();p.records.resetIndex();p.iterations.resetIndex();p.courses.resetIndex();theme(dark);win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();if(view)await view.render();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

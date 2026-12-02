(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const root=globalThis.qaCaptureRoot?String(globalThis.qaCaptureRoot).replace(/\/+$/,''):require('os').tmpdir()+'/obsidian-home-verify';
 const output=root+'/.scratch/obsidian-home-review-2/verify';const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const dark=document.body.classList.contains('theme-dark');const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const delay=(ms=420)=>new Promise(r=>setTimeout(r,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<140;i++){if(await predicate())return;await delay(50);}throw Error('Timeout: '+name);};
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');const original=structuredClone(p.settings);
 const save=async(path,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(path,buffer);return;}catch(error){if(attempt>=4)throw error;await delay(200);}}};
 const {modal,mbutton,closeModals}=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/qa-modal.js','utf8'));
 const stable=async()=>{for(let i=0;i<60;i++){const canvas=view.contentEl.querySelector('.wb-canvas');const pane=canvas?.querySelector('.wb-pane');const ready=document.visibilityState==='visible'&&!view.renderQueued&&canvas&&canvas.getBoundingClientRect().height>100&&pane&&pane.getBoundingClientRect().height>100;if(ready)return;await delay(60);}};
 const settle=async(ms=460)=>{await stable();await delay(ms);await stable();};
 const theme=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const fmt=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
 const shift=days=>{const date=new Date();date.setDate(date.getDate()+days);return fmt(date);};
 const day='Daily/Workbench/2026-09-21';
 const lines=['## 工作台','### 工作',
  '- [ ] 评审·季度复盘材料 🔺 📅 '+shift(-4)+' <!-- wb:id=rv-parent -->',
  '  - [x] 收集各组数据 ✅ '+shift(-6)+' <!-- wb:id=rv-s1 -->',
  '  - [ ] 汇总成两页摘要 📅 '+shift(0)+' <!-- wb:id=rv-s2 -->',
  '  - [ ] 预约复盘时间 📅 '+shift(0)+' <!-- wb:id=rv-s3 -->',
  '  - [ ] 补一页风险清单 📅 '+shift(-3)+' <!-- wb:id=rv-s4 -->',
  '- [ ] 评审·带截止日期的任务 ⏫ 📅 '+shift(3)+' <!-- wb:id=rv-due -->',
  '- [ ] 评审·没有截止日期的任务 <!-- wb:id=rv-plain -->',
  '- [ ] 评审·只有备注的任务 <!-- wb:id=rv-note -->',
  '  > 备注：评审用的一条备注，观察元信息行与备注预览同排。',
  ''].join('\n');
 const demoFiles=[day+'.md'];
 let view;
 const paneOf=mod=>[...view.contentEl.querySelectorAll('.wb-pane')].find(el=>el.dataset.wbMod===mod);
 const tasks=()=>paneOf('tasks');
 const body=()=>tasks()?.querySelector('.wb-pane-body');
 const row=id=>view.contentEl.querySelector('.wb-item[data-wb-id="'+id+'"]');
 const rectOf=el=>{if(!el)return null;const b=el.getBoundingClientRect();return {w:Math.round(b.width),h:Math.round(b.height),x:Math.round(b.x),y:Math.round(b.y)};};
 const cssOf=(el,prop)=>el?getComputedStyle(el)[prop]:null;
 const search=text=>{const input=tasks()?.querySelector('[data-wb-focus="search"]');input.value=text;input.dispatchEvent(new Event('input',{bubbles:true}));};
 const capture=async()=>{const target=body();if(target){target.scrollTop=target.scrollTop+1;target.scrollTop=target.scrollTop-1;}win.webContents.sendInputEvent({type:'mouseMove',x:6,y:6});win.webContents.invalidate();await delay(420);const image=await win.webContents.capturePage();const b=tasks().getBoundingClientRect();const scale=image.getSize().width/(window.innerWidth||1);return image.crop({x:Math.round(b.x*scale),y:Math.round(b.y*scale),width:Math.round(b.width*scale),height:Math.round(b.height*scale)});};
 const captureWindow=async()=>{win.webContents.invalidate();await delay(420);return win.webContents.capturePage();};
 const shot=async name=>{await settle(420);await capture();const image=await capture();await save(output+'/'+name+'.png',image.toPNG());win.webContents.sendInputEvent({type:'mouseMove',x:8,y:8});await delay(160);return name;};
 const shotWindow=async(name,cropSelector)=>{await settle(420);await captureWindow();const image=await captureWindow();const scale=image.getSize().width/(window.innerWidth||1);let target=image;const el=cropSelector?document.querySelector(cropSelector):null;if(el){const b=el.getBoundingClientRect();target=image.crop({x:Math.round(b.x*scale),y:Math.round(b.y*scale),width:Math.round(b.width*scale),height:Math.round(b.height*scale)});}await save(output+'/'+name+'.png',target.toPNG());win.webContents.sendInputEvent({type:'mouseMove',x:8,y:8});await delay(160);return name;};
 const hoverAt=async rect=>{win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(rect.x+rect.w/2),y:Math.round(rect.y+rect.h/2)});await delay(340);};
 const report={outputDir:output,shots:[],checks:[],today:fmt(new Date())};
 const ok=(label,pass,detail)=>{report.checks.push({label,pass:!!pass,detail});return !!pass;};
 const rec=async id=>{const snapshot=await p.workbench.snapshot();return snapshot.byId.get(id);};
 try{
  await closeModals();
  await p.save();
  for(const path of demoFiles)await write(path,lines);
  p.workbench.resetIndex();p.data.invalidate();
  const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  if(maximized)win.unmaximize();win.setSize(1440,1180);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  view.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await delay(500);
  view.module='tasks';view.taskScope={scope:'list',list:'工作'};view.taskViews.clear();view.filtersOpen={};view.searchOpen={};view.collapsedSteps=new Set();view.stepAdd=undefined;view.selecting=undefined;
  await view.render();await settle(600);
  search('评审');await settle(600);
  await wait(()=>row('rv-parent')&&row('rv-plain'),'fixture rows');

  const tabs=[...view.contentEl.querySelectorAll('.wb-smart-tab')].map(el=>({text:el.textContent.trim().replace(/\s+/g,' '),aria:el.getAttribute('aria-label')||'',title:el.getAttribute('title')||''}));
  report.smart=tabs;
  ok('智能行第一个页签是「当前关注」',tabs[0]?.text.includes('当前关注'),tabs[0]?.text);
  ok('三个页签的读屏名称写明计数口径是未完成',tabs.length===3&&tabs.every(tab=>/未完成 \d+ 条/.test(tab.aria)),JSON.stringify(tabs.map(t=>t.aria)));
  const scopeNodes=(await p.workbench.snapshot()).items.filter(item=>item.list==='工作').flatMap(item=>{const out=[];const push=node=>{out.push(node);for(const child of node.children)push(child);};push(item);return out;});
  const listActiveNodes=scopeNodes.filter(node=>node.state!=='done'&&node.state!=='abandoned').length;
  const smartTabCount=Number((tabs[1]?.text.match(/(\d+)$/)||[])[1]);
  report.smartCount={tab:smartTabCount,listActiveNodes};
  ok('「全部任务」的数字＝当前清单的未完成节点数（含子任务，不是根任务数）',smartTabCount===listActiveNodes,JSON.stringify(report.smartCount));
  ok('「截止日期」页签只表范围不带计数（0.35 起计数只在关注与全部任务上）',tabs[2]?.text==='截止日期',tabs[2]?.text);

  const parentRow=row('rv-parent');
  const stepChips=[...parentRow.querySelectorAll('.wb-subtask button.wb-due')].map(el=>el.textContent.trim());
  report.subtaskChips=stepChips;
  ok('列表行里子任务的截止日期可见（三枚日期章）',stepChips.length===3,JSON.stringify(stepChips));
  ok('子任务日期章带 aria 与改期提示',[...parentRow.querySelectorAll('.wb-subtask button.wb-due')].every(el=>(el.getAttribute('aria-label')||'').startsWith('子任务截止日期：')&&el.tagName==='BUTTON'),String(parentRow.querySelector('.wb-subtask button.wb-due')?.getAttribute('aria-label')));
  const noDueRow=row('rv-plain');
  ok('清单视图里子任务仍住在父行下面（只有智能清单把它们摊平成节点行）',!view.contentEl.querySelector('.wb-item[data-wb-id="rv-s2"]'),null);
  const parentMeta=parentRow.querySelector('.wb-row-metadata');
  const hintToday=[...parentMeta.querySelectorAll('.wb-subtask-due-note')].find(el=>el.textContent.includes('今天到期'));
  const hintOverdue=[...parentMeta.querySelectorAll('.wb-subtask-due-note')].find(el=>el.textContent.includes('已逾期'));
  report.subtreeDue={meta:parentMeta.textContent.trim(),today:hintToday?.textContent.trim(),todayTitle:hintToday?.getAttribute('title'),overdue:hintOverdue?.textContent.trim(),overdueTitle:hintOverdue?.getAttribute('title')};
  ok('清单视图父行提示「N 项子任务今天到期」',report.subtreeDue.today==='2 项子任务今天到期',report.subtreeDue.today);
  ok('清单视图父行提示「N 项子任务已逾期」',report.subtreeDue.overdue==='1 项子任务已逾期',report.subtreeDue.overdue);
  ok('提示的 title 指向具体后代（不是父任务自己的日期）',(report.subtreeDue.todayTitle||'').includes('汇总成两页摘要')&&(report.subtreeDue.todayTitle||'').includes('预约复盘时间')&&(report.subtreeDue.overdueTitle||'').includes('补一页风险清单'),JSON.stringify(report.subtreeDue));
  report.shots.push(await shot('review2-subtree-due'));

  const dueChip=row('rv-due').querySelector('.wb-row .wb-date-due');
  const ghost=noDueRow.querySelector('.wb-row .wb-date.wb-due-add');
  const metaOf=el=>el.querySelector('.wb-row-metadata');
  report.rightColumn={dueText:dueChip?.textContent.trim(),dueAria:dueChip?.getAttribute('aria-label'),ghostAria:ghost?.getAttribute('aria-label'),ghostFocus:ghost?.dataset.wbFocus,ghostOpacity:cssOf(ghost,'opacity'),listSource:view.contentEl.querySelectorAll('.wb-source').length,plainMeta:metaOf(noDueRow)?{children:metaOf(noDueRow).children.length,display:cssOf(metaOf(noDueRow),'display')}:null,rowHasGhost:!!noDueRow.querySelector('.wb-row .wb-date-due')};
  ok('有截止日期：行尾是到期文案（可点改期）',!!dueChip&&(dueChip.getAttribute('aria-label')||'').startsWith('截止日期：'),report.rightColumn.dueText);
  ok('列表里没有任何来源日记入口（0.23.1 起 .wb-source 退休，出处只在详情）',report.rightColumn.listSource===0,String(report.rightColumn.listSource));
  ok('无截止日期：行尾是「截止」占位入口并带 date-<id> 焦点键',!!ghost&&(report.rightColumn.ghostAria||'').startsWith('设置截止日期：')&&report.rightColumn.ghostFocus==='date-rv-plain',JSON.stringify({aria:report.rightColumn.ghostAria,focus:report.rightColumn.ghostFocus}));
  ok('占位入口默认隐藏（opacity 0）',report.rightColumn.ghostOpacity==='0',report.rightColumn.ghostOpacity);
  ok('没有别的元信息时整行折叠，不再留空元信息行',report.rightColumn.plainMeta?.display==='none',JSON.stringify(report.rightColumn.plainMeta));
  const titleEl=noDueRow.querySelector('.wb-item-title');const titleLineH=Math.round(parseFloat(cssOf(titleEl,'line-height')));const titleLines=Math.max(1,Math.round(rectOf(titleEl).h/titleLineH));
  ok('根任务行高＝内边距 9px×2＋控件行，单行 ≤54px、标题每多一行加一个行高',rectOf(noDueRow).h<=54+(titleLines-1)*titleLineH,JSON.stringify({row:rectOf(noDueRow),lines:titleLines,budget:54+(titleLines-1)*titleLineH}));
  report.shots.push(await shot('review2-row-right'));
  const ghostRect=rectOf(ghost);await hoverAt(ghostRect);
  report.hoverReveal={opacity:cssOf(noDueRow.querySelector('.wb-row .wb-date.wb-due-add'),'opacity')};
  ok('悬停该行时「截止」入口显形',report.hoverReveal.opacity==='1',report.hoverReveal.opacity);
  report.shots.push(await shot('review2-due-add-hover'));
  await hoverAt({x:8,y:8,w:1,h:1});
  ok('移开鼠标后回到隐藏',cssOf(noDueRow.querySelector('.wb-row .wb-date.wb-due-add'),'opacity')==='0',cssOf(noDueRow.querySelector('.wb-row .wb-date.wb-due-add'),'opacity'));

  view.taskScope={scope:'smart',smart:'today'};await view.render();await settle(600);
  report.smartRows=[...view.contentEl.querySelectorAll('.wb-item')].map(el=>el.dataset.wbId);
  ok('今天到期里子任务各自成行（父任务不因后代日期入榜）',!!row('rv-s2')&&!!row('rv-s3')&&!row('rv-parent'),JSON.stringify(report.smartRows));
  const crumb=row('rv-s2')?.querySelector('.wb-ancestor-chip');
  const box=row('rv-s2')?.querySelector('.wb-row .wb-checkbox');
  report.smartNode={breadcrumb:crumb?.textContent.trim(),breadcrumbTitle:crumb?.getAttribute('title'),checkbox:!!box&&!box.disabled,list:row('rv-s2')?.querySelector('.wb-list-chip')?.textContent};
  ok('节点行给出面包屑（祖先任务名）',report.smartNode.breadcrumb==='评审·季度复盘材料',report.smartNode.breadcrumb);
  ok('面包屑 title 是含来源清单的完整路径',report.smartNode.breadcrumbTitle==='工作 › 评审·季度复盘材料',report.smartNode.breadcrumbTitle);
  ok('节点行自带来源清单 chip 与可勾选的复选框',report.smartNode.list==='工作'&&report.smartNode.checkbox,JSON.stringify(report.smartNode));
  report.shots.push(await shot('review2-smart-nodes'));

  view.taskScope={scope:'list',list:'工作'};await view.render();await settle(500);search('评审');await settle(500);
  row('rv-parent').querySelector('.wb-item-title').click();
  await wait(()=>modal(),'detail modal');await settle(420);
  const detailLines=[...modal().querySelectorAll('.wb-subtask-line')];
  const controls=detailLines.flatMap(line=>[...line.querySelectorAll('button, input')].map(el=>({cls:String(el.className).split(' ')[0],tag:el.tagName.toLowerCase(),aria:el.getAttribute('aria-label')||'',rect:rectOf(el),disabled:!!el.disabled})));
  report.detail={controls,overflow:modal().scrollWidth<=modal().clientWidth+1,scrollWidth:modal().scrollWidth,clientWidth:modal().clientWidth,checkboxes:[...modal().querySelectorAll('.wb-subtask-line .wb-checkbox')].map(el=>rectOf(el)),titles:[...modal().querySelectorAll('.wb-subtask-line .wb-subtask-title')].map(el=>({rect:rectOf(el),clipped:el.scrollWidth>el.clientWidth+2})),dueChips:[...modal().querySelectorAll('.wb-subtask-line .wb-subtask-due')].map(el=>el.textContent.trim()),hint:[...modal().querySelectorAll('.wb-subtask-note')].map(el=>el.textContent.trim())};
  ok('子任务复选框回到 17px（不被通用输入样式撑开）',report.detail.checkboxes.length===4&&report.detail.checkboxes.every(box=>box.w===17&&box.h===17),JSON.stringify(report.detail.checkboxes));
  const titleButtons=[...modal().querySelectorAll('.wb-subtask-line .wb-subtask-title')];
  ok('子任务名称可读（四行都不被截断）',titleButtons.length===4&&report.detail.titles.every(item=>item.rect.w>0&&!item.clipped),JSON.stringify(report.detail.titles));
  const moveButtons=controls.filter(control=>/^(上移|下移|删除)子任务：/.test(control.aria));
  const enabledMoves=moveButtons.filter(control=>!control.disabled);
  ok('每行都渲染上移 / 下移 / 删除（12 个控件，尺寸非零）',moveButtons.length===12&&moveButtons.every(control=>control.rect.w>0&&control.rect.h>0),JSON.stringify(moveButtons.map(control=>({aria:control.aria.slice(0,6),w:control.rect.w,h:control.rect.h,disabled:control.disabled}))));
  ok('边界行的上移 / 下移按预期禁用（首行上移、末行下移）',controls.find(control=>control.aria.startsWith('上移子任务')&&control.disabled)&&controls.find(control=>control.aria.startsWith('下移子任务')&&control.disabled)&&enabledMoves.length===10,String(enabledMoves.length));
  ok('详情模态没有横向溢出',report.detail.overflow===true,JSON.stringify({scrollWidth:report.detail.scrollWidth,clientWidth:report.detail.clientWidth}));
  ok('详情里的子任务也显示截止日期',report.detail.dueChips.length===3,JSON.stringify(report.detail.dueChips));
  ok('子任务区头说明勾选随字段一起保存',report.detail.hint.some(text=>text.includes('一起保存')),JSON.stringify(report.detail.hint));
  report.shots.push(await shotWindow('review2-detail',null));
  const modalEl=modal();modalEl.style.maxWidth='380px';
  await settle(360);
  report.detail.narrow={width:Math.round(modalEl.getBoundingClientRect().width),scrollWidth:modalEl.scrollWidth,clientWidth:modalEl.clientWidth,checkboxes:[...modalEl.querySelectorAll('.wb-subtask-line .wb-checkbox')].map(el=>rectOf(el)),titles:[...modalEl.querySelectorAll('.wb-subtask-line .wb-subtask-title')].map(el=>({w:rectOf(el).w,clipped:el.scrollWidth>el.clientWidth+2}))};
  ok('窄模态下子任务控件不横向溢出且名称不被截断',report.detail.narrow.scrollWidth<=report.detail.narrow.clientWidth+1&&report.detail.narrow.titles.every(item=>item.w>0&&!item.clipped),JSON.stringify(report.detail.narrow));
  report.shots.push(await shotWindow('review2-detail-narrow',null));
  modalEl.style.maxWidth='';
  theme(true);await settle(420);report.shots.push(await shotWindow('review2-detail-dark',null));theme(false);await settle(320);
  const pick=label=>[...modal().querySelectorAll('input, textarea')].find(el=>(el.getAttribute('aria-label')||'')===label);
  const titleInput=pick('名称');const noteInput=pick('备注');const dueInput=pick('截止日期');
  titleInput.value=titleInput.value+'（草稿）';titleInput.dispatchEvent(new Event('input',{bubbles:true}));
  noteInput.value='评审草稿备注';noteInput.dispatchEvent(new Event('input',{bubbles:true}));
  dueInput.value=shift(6);dueInput.dispatchEvent(new Event('input',{bubbles:true}));
  await settle(320);
  report.draft={before:modal().querySelector('.wb-dirty')?.textContent||'',title:titleInput.value,note:noteInput.value,due:dueInput.value};
  const secondLine=[...modal().querySelectorAll('.wb-subtask-line')][1];
  secondLine.querySelector('.wb-checkbox').click();
  await settle(700);
  const reopened=modal();
  const now=label=>[...reopened.querySelectorAll('input, textarea')].find(el=>(el.getAttribute('aria-label')||'')===label)?.value;
  report.draft.after={title:now('名称'),note:now('备注'),due:now('截止日期'),dirty:reopened.querySelector('.wb-dirty')?.textContent||'',status:reopened.querySelector('.wb-form-status')?.textContent||'',child:(await rec('rv-s2'))?.state};
  ok('子任务勾选只改草稿不写回（勾选随字段一起保存）',report.draft.after.child==='pending','rv-s2 state='+(await rec('rv-s2'))?.state);
  ok('勾选重建后名称草稿仍在',report.draft.after.title===report.draft.title,String(report.draft.after.title));
  ok('勾选重建后备注草稿仍在',report.draft.after.note===report.draft.note,String(report.draft.after.note));
  ok('勾选重建后截止日期草稿仍在',report.draft.after.due===report.draft.due,String(report.draft.after.due));
  ok('「有未保存的修改」提示仍成立',(report.draft.after.dirty||'').includes('未保存'),report.draft.after.dirty);
  report.shots.push(await shotWindow('review2-draft-kept',null));
  [...modal().querySelectorAll('.wb-subtask-line')][1].querySelector('.wb-checkbox').click();
  await settle(600);
  mbutton('取消')?.click();await delay(320);
  const gate=mbutton('放弃修改');if(gate){gate.click();await delay(420);}
  await wait(()=>!modal(),'detail closed');
  ok('放弃修改不落库（子任务保持原状）',(await rec('rv-s2'))?.state==='pending','rv-s2 state='+(await rec('rv-s2'))?.state);

  const walk=[];const focusWalk={};
  row('rv-parent').querySelector('.wb-item-title').focus();
  for(let i=0;i<9;i++){const el=document.activeElement;walk.push(el?.dataset?.wbFocus||String(el?.className||'').split(' ')[0]);el.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));await delay(90);}
  focusWalk.forward=walk;
  focusWalk.rowControls=[...row('rv-parent').querySelectorAll('.wb-row :is(.wb-step-toggle,input.wb-checkbox,.wb-item-title,.wb-step-entry,button.wb-date,.wb-source-button)')].map(el=>el.dataset.wbFocus||String(el.className).split(' ')[0]);
  const boxStop=row('rv-parent').querySelector('.wb-checkbox');boxStop.focus();
  boxStop.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));await delay(120);
  focusWalk.fromCheckbox=document.activeElement?.dataset?.wbFocus||String(document.activeElement?.className||'').split(' ')[0];
  boxStop.focus();boxStop.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));await delay(120);
  focusWalk.fromCheckboxBack=document.activeElement?.dataset?.wbFocus||String(document.activeElement?.className||'').split(' ')[0];
  report.arrow=focusWalk;
  ok('行复选框在行内控件序列里（0.26.0：折叠槽排在它前面）',focusWalk.rowControls[0]==='steps-toggle-rv-parent'&&focusWalk.rowControls[1]==='check-rv-parent',JSON.stringify(focusWalk.rowControls));
  ok('焦点停在复选框上时 ← / → 仍能在行内环形移动',focusWalk.fromCheckbox==='title-rv-parent'&&focusWalk.fromCheckboxBack==='steps-toggle-rv-parent',JSON.stringify({right:focusWalk.fromCheckbox,left:focusWalk.fromCheckboxBack}));
  row('rv-plain').querySelector('.wb-step-entry').click();await wait(()=>row('rv-plain').querySelector('.wb-step-input'),'step input');await settle(320);
  const stepInput=row('rv-plain').querySelector('.wb-step-input');stepInput.focus();
  stepInput.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));await delay(140);
  report.arrow.textInput=document.activeElement===stepInput;
  ok('文本输入框里的 → 交给原生光标（行内导航不接管）',report.arrow.textInput===true,String(document.activeElement===stepInput));
  stepInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await settle(420);

  app.commands.executeCommandById('obsidian-home:add-task');
  await wait(()=>modal(),'add modal');await settle(360);
  const picker=modal().querySelector('select[aria-label="写入清单"]');
  const options=picker?[...picker.options].map(option=>option.value):[];
  const destinationBefore=modal().querySelector('.wb-destination .wb-hint')?.textContent||'';
  report.add={options,destinationBefore,defaultValue:picker?.value};
  ok('添加表单提供「写入清单」下拉',!!picker&&options.includes('工作')&&options.includes('阅读'),JSON.stringify(options));
  ok('下拉默认是进入表单时的清单',picker?.value==='工作',picker?.value);
  picker.value='阅读';picker.dispatchEvent(new Event('change',{bubbles:true}));await delay(260);
  report.add.destinationAfter=modal().querySelector('.wb-destination .wb-hint')?.textContent||'';
  ok('改清单后「写入：…」那行即时更新',report.add.destinationAfter.includes('清单「阅读」')&&report.add.destinationBefore.includes('清单「工作」'),JSON.stringify({before:report.add.destinationBefore,after:report.add.destinationAfter}));
  report.shots.push(await shotWindow('review2-add-destination',null));
  const nameField=[...modal().querySelectorAll('input')].find(el=>(el.getAttribute('aria-label')||'')==='名称');nameField.value='评审·写入清单验证';nameField.dispatchEvent(new Event('input',{bubbles:true}));
  await settle(260);
  mbutton('添加任务').click();
  await wait(async()=>{const item=(await p.workbench.snapshot()).items.find(entry=>entry.title==='评审·写入清单验证');return !!item;},'task created in picked list');
  await settle(700);
  const created=(await p.workbench.snapshot()).items.find(entry=>entry.title==='评审·写入清单验证');
  report.add.created={list:created?.list,path:created?.path,scope:JSON.stringify(view.taskScope),message:view.message};
  ok('任务写进所选的清单',created?.list==='阅读',JSON.stringify({list:created?.list,path:created?.path}));
  ok('提交后任务屏切到该清单并在状态行说明',view.taskScope?.list==='阅读'&&(view.message||'').includes('已创建到「阅读」'),JSON.stringify({scope:view.taskScope,message:view.message}));
  await wait(async()=>{const item=(await p.workbench.snapshot()).items.find(entry=>entry.title==='评审·写入清单验证');if(!item)return true;await p.workbench.remove(item);return true;},'cleanup created task');
  p.workbench.resetIndex();p.data.invalidate();

  paneOf('records').querySelector('[data-wb-pane-mod="records"]');
  view.recordText='zzz-评审没有这条记录';view.recordRange='all';await view.render();await settle(600);
  const emptyActions=[...view.contentEl.querySelectorAll('.wb-pane[data-wb-mod="records"] .wb-empty-actions button')].map(el=>el.textContent.trim());
  report.empty={records:emptyActions};
  ok('记录搜索无结果时给「清除搜索」',emptyActions.includes('清除搜索'),JSON.stringify(emptyActions));
  report.shots.push(await shotWindow('review2-empty-record',null));
  [...view.contentEl.querySelectorAll('.wb-pane[data-wb-mod="records"] .wb-empty-actions button')].find(el=>el.textContent.trim()==='清除搜索')?.click();
  await settle(600);
  ok('点「清除搜索」后记录列表恢复',!view.contentEl.querySelector('.wb-pane[data-wb-mod="records"] .wb-empty'),null);
  view.recordText='';await view.render();await settle(400);

  const iterationFile='Work/需求迭代/评审·归档验证迭代.md';
  await write(iterationFile,'---\ncategories:\n  - "[[需求迭代]]"\n转测日期: '+shift(-40)+'\n上线日期: '+shift(-30)+'\n状态:\n  - 已完成\n---\n## 需求文档\n\n## 变更记录\n\n## 记录\n');
  p.data.invalidate();
  await wait(async()=>{const snapshot=await p.iterations.snapshot();return snapshot.items.some(item=>item.title.includes('评审·归档验证迭代'));},'iteration fixture visible');
  await qaShell.module(paneOf('records'),'requirements');
  await wait(()=>paneOf('requirements'),'requirements pane');await settle(500);
  view.iterationView='archive';view.iterationText='';view.iterationFilter='all';await view.render();await settle(600);
  const reqPane=paneOf('requirements');
  const hint=[...reqPane.querySelectorAll('.wb-hint')].map(el=>el.textContent.trim()).find(text=>text.includes('上线日期已到'));
  const headers=[...reqPane.querySelectorAll('.wb-table thead th, .wb-table tr:first-child th')].map(el=>el.textContent.trim());
  const archiveRow=[...reqPane.querySelectorAll('.wb-table tbody tr')].find(el=>el.textContent.includes('评审·归档验证迭代'));
  report.archive={hint,headers,rows:reqPane.querySelectorAll('.wb-table tbody tr').length,status:archiveRow?.querySelector('.wb-table-status')?.textContent.trim()};
  ok('归档视图写明日期口径',!!hint&&hint.includes('没有上线日期的迭代不列出'),hint);
  ok('归档表与排期表同列（含状态列）',headers.join('/')==='迭代/状态/转测日期/上线日期',JSON.stringify(headers));
  ok('归档行显示状态（不再是只有三列）',report.archive.status==='已完成',JSON.stringify({status:report.archive.status,rows:report.archive.rows}));
  report.shots.push(await shotWindow('review2-archive',null));
  view.iterationText='zzz-没有这个迭代';await view.render();await settle(500);
  const archiveFiltered=[...paneOf('requirements').querySelectorAll('.wb-empty-actions button')].map(el=>el.textContent.trim());
  report.archive.filtered=archiveFiltered;
  ok('归档筛选无结果时给「清除筛选」',archiveFiltered.includes('清除筛选'),JSON.stringify(archiveFiltered));
  [...paneOf('requirements').querySelectorAll('.wb-empty-actions button')].find(el=>el.textContent.trim()==='清除筛选')?.click();await settle(500);
  await qaShell.module(paneOf('requirements'),'records');await wait(()=>paneOf('records'),'records back');await settle(400);

  p.settings.layout=undefined;await p.save();p.ensureLayout?.();await view.render();await settle(600);
  view.contentEl.style.width='900px';view.contentEl.style.flex='none';
  win.setSize(900,760);await delay(500);
  await wait(()=>view.contentEl.querySelector('.wb-jump'),'jump bar');await settle(500);
  const jump=[...view.contentEl.querySelectorAll('.wb-jump-item')].map(el=>({text:el.textContent.trim(),mod:el.dataset.wbJump,aria:el.getAttribute('aria-label')}));
  const canvas=view.contentEl.querySelector('.wb-canvas');
  report.narrow={jump,canvasDisplay:cssOf(canvas,'display'),overflow:view.contentEl.scrollWidth<=view.contentEl.clientWidth+1};
  ok('窄窗出现模块跳转条（每屏一项）',jump.length===2&&jump.every(item=>item.text&&item.aria),JSON.stringify(jump));
  ok('窄窗仍然是堆叠布局且没有横向溢出',report.narrow.canvasDisplay==='block'&&report.narrow.overflow===true,JSON.stringify({display:report.narrow.canvasDisplay,overflow:report.narrow.overflow}));
  report.shots.push(await shotWindow('review2-narrow-jump',null));
  const secondMod=jump[1].mod;
  const spacer=document.createElement('div');spacer.style.height='600px';spacer.dataset.wbReviewSpacer='1';canvas.insertBefore(spacer,canvas.firstChild);
  canvas.scrollTop=0;await delay(200);
  const topOf=mod=>Math.round(paneOf(mod).getBoundingClientRect().top-canvas.getBoundingClientRect().top);
  const startTop=topOf(secondMod);
  const maxScroll=canvas.scrollHeight-canvas.clientHeight;
  view.contentEl.querySelector('[data-wb-jump="'+secondMod+'"]').click();await settle(600);
  report.narrow.afterJump={startTop,tasksTop:topOf(secondMod),scrollTop:Math.round(canvas.scrollTop),maxScroll,focus:document.activeElement?.dataset?.wbFocus||String(document.activeElement?.className||'').split(' ')[0]};
  ok('点跳转条把后一屏滚到画布顶部（可滚范围不足时贴到底）',report.narrow.afterJump.tasksTop<=24||Math.abs(canvas.scrollTop-maxScroll)<=2,JSON.stringify(report.narrow.afterJump));
  ok('跳转确实滚动了画布',report.narrow.afterJump.scrollTop>0&&report.narrow.afterJump.tasksTop<startTop,JSON.stringify({startTop,tasksTop:report.narrow.afterJump.tasksTop,scrollTop:report.narrow.afterJump.scrollTop}));
  ok('跳转后焦点落在目标屏上（键盘可继续）',(report.narrow.afterJump.focus||'').startsWith('pane-mod-')&&(report.narrow.afterJump.focus||'').endsWith('-'+secondMod),report.narrow.afterJump.focus);
  canvas.scrollTop=120;await delay(200);const before=canvas.scrollTop;await view.render();await settle(420);
  report.narrow.scroll={before,after:view.contentEl.querySelector('.wb-canvas').scrollTop};
  ok('重渲染不再把画布滚动位置弹回顶部',report.narrow.scroll.before>0&&report.narrow.scroll.after>=report.narrow.scroll.before-4,JSON.stringify(report.narrow.scroll));
  canvas.querySelector('[data-wb-review-spacer]')?.remove();canvas.scrollTop=0;await delay(150);
  view.contentEl.style.removeProperty('width');view.contentEl.style.removeProperty('flex');win.setSize(1440,1180);await settle(500);
  ok('恢复宽度后跳转条消失',!view.contentEl.querySelector('.wb-jump'),null);

  view.module='tasks';view.taskScope={scope:'list',list:'工作'};await view.render();await settle(500);search('评审');await settle(500);
  row('rv-plain').querySelector('.wb-item-title').click();
  await wait(()=>modal(),'detail for origin');await settle(420);
  const origin=modal().querySelector('.wb-modal-source');
  report.origin={text:origin?.textContent.trim(),title:origin?.title,tag:origin?.tagName,decoration:cssOf(origin,'textDecorationLine'),listHasSource:!!view.contentEl.querySelector('.wb-source')};
  ok('详情里有可点的来源行（不再只是说明文字）',report.origin.tag==='BUTTON'&&(report.origin.text||'').startsWith('来源：')&&(report.origin.decoration||'').includes('underline'),JSON.stringify(report.origin));
  report.shots.push(await shotWindow('review2-detail-source',null));
  origin.click();
  await wait(()=>!modal(),'detail closed by origin jump');
  await wait(()=>app.workspace.getActiveFile()?.path==='Daily/Workbench/2026-09-21.md','jumped to diary');
  report.origin.active=app.workspace.getActiveFile()?.path;
  ok('点来源跳到原日记',report.origin.active==='Daily/Workbench/2026-09-21.md',report.origin.active);
  await app.workspace.getLeaf(false).setViewState({type:'obsidian-home',active:false});await delay(600);

  const access=window.qaHomeAccess?.summary();if(access){report.access=access;ok('没有禁止访问',access.blocked===0,JSON.stringify(access));ok('没有全库枚举',access.broadEnumeration===0,String(access.broadEnumeration));}
  report.passed=report.checks.filter(check=>check.pass).length;report.failed=report.checks.filter(check=>!check.pass);
  await save(output+'/review2.json',Buffer.from(JSON.stringify(report,null,2),'utf8'));
  return {passed:report.passed,failed:report.failed.map(check=>check.label),shots:report.shots,smart:report.smart,smartCount:report.smartCount,smartRows:report.smartRows,smartNode:report.smartNode,subtreeDue:report.subtreeDue,right:report.rightColumn,origin:report.origin,detail:{checkboxes:report.detail.checkboxes,titles:report.detail.titles,narrow:report.detail.narrow},draft:{before:report.draft.title,after:report.draft.after},add:report.add,empty:report.empty,archive:report.archive,narrow:report.narrow,arrow:report.arrow};
 }finally{
  theme(dark);
  await closeModals();
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;
  if(current){current.contentEl.style.removeProperty('width');current.contentEl.style.removeProperty('flex');current.recordText='';current.recordRange='all';current.recordLimit=20;current.iterationView='board';current.iterationText='';current.iterationFilter='all';current.module='tasks';current.taskScope={scope:'list',list:'工作'};current.taskViews.clear();current.filtersOpen={};current.searchOpen={};current.collapsedSteps=new Set();current.stepAdd=undefined;current.selecting=undefined;current.message='';await current.render();current.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await delay(400);}
  p.settings=original;await p.save();
  p.settings.layout=undefined;await p.save();
  try{const snapshot=await p.workbench.snapshot();for(const item of snapshot.items.filter(entry=>/评审/.test(entry.title||'')))await p.workbench.remove(item);}catch(error){}
  for(const path of demoFiles){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  const iterationFixture=app.vault.getAbstractFileByPath('Work/需求迭代/评审·归档验证迭代.md');if(iterationFixture)await app.vault.delete(iterationFixture);
  p.workbench.resetIndex();p.data.invalidate();
  win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttled);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

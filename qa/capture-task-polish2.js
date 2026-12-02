(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const root=globalThis.qaCaptureRoot?String(globalThis.qaCaptureRoot).replace(/\/+$/,''):require('os').tmpdir()+'/obsidian-home-verify';
 const output=root+'/.scratch/obsidian-home-task-polish-2/verify/batch1';const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const dark=document.body.classList.contains('theme-dark');const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const delay=(ms=420)=>new Promise(r=>setTimeout(r,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<120;i++){if(await predicate())return;await delay(50);}throw Error('Timeout: '+name);};
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');const original=structuredClone(p.settings);
 const save=async(path,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(path,buffer);return;}catch(error){if(attempt>=4)throw error;await delay(200);}}};
 const {modal,mbutton,panelClose,closeModals}=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/qa-modal.js','utf8'));
 const stable=async()=>{for(let i=0;i<60;i++){const canvas=view.contentEl.querySelector('.wb-canvas');const pane=canvas?.querySelector('.wb-pane');const ok=document.visibilityState==='visible'&&!view.renderQueued&&canvas&&canvas.getBoundingClientRect().height>100&&pane&&pane.getBoundingClientRect().height>100;if(ok)return;await delay(60);}};
 const settle=async(ms=460)=>{await stable();await delay(ms);await stable();};
 const theme=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const fmt=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
 const shift=days=>{const date=new Date();date.setDate(date.getDate()+days);return fmt(date);};
 const day='Daily/Workbench/2026-09-18';
 const lines=['## 工作台','### 工作',
  '- [ ] p2·两行备注的任务 📅 '+shift(-3)+' <!-- wb:id=p2-note -->',
  '  > 需要确认接口',
  '  > 先联系同事',
  '- [ ] p2·单行备注的任务 <!-- wb:id=p2-one -->',
  '  > 只有一行备注。',
  '- [ ] p2·没有元信息的一条任务 <!-- wb:id=p2-plain -->',
  '- [ ] p2·带子任务的任务 <!-- wb:id=p2-steps -->',
  '  - [ ] 第一步 <!-- wb:id=p2-s1 -->',
  '  - [ ] 第二步 <!-- wb:id=p2-s2 -->',
  ''].join('\n');
  const files={};files[day+'.md']=lines;const demoFiles=Object.keys(files);
 let view;
 const fresh=()=>{const paneEl=view.contentEl.querySelector('.wb-pane[data-wb-mod="tasks"]');return {paneEl,body:paneEl?.querySelector('.wb-pane-body')};};
 const rectOf=el=>{if(!el)return null;const b=el.getBoundingClientRect();return {w:Math.round(b.width),h:Math.round(b.height),x:Math.round(b.x),y:Math.round(b.y)};};
 const cssOf=(el,prop)=>el?getComputedStyle(el)[prop]:null;
 const pseudoOf=(el,pseudo,prop)=>el?getComputedStyle(el,pseudo)[prop]:null;
 const row=id=>view.contentEl.querySelector('.wb-item[data-wb-id="'+id+'"]');
 const capture=async()=>{const body=fresh().body;if(body){body.scrollTop=body.scrollTop+1;body.scrollTop=body.scrollTop-1;}
  win.webContents.sendInputEvent({type:'mouseMove',x:6,y:6});win.webContents.invalidate();await delay(420);
  const image=await win.webContents.capturePage();const b=fresh().paneEl.getBoundingClientRect();const cssWidth=window.innerWidth||1;const scale=image.getSize().width/cssWidth;return image.crop({x:Math.round(b.x*scale),y:Math.round(b.y*scale),width:Math.round(b.width*scale),height:Math.round(b.height*scale)});};
 const shot=async name=>{await settle(420);await capture();const image=await capture();await save(output+'/'+name+'.png',image.toPNG());win.webContents.sendInputEvent({type:'mouseMove',x:8,y:8});await delay(160);return name;};
 const report={outputDir:output,shots:[],checks:[],today:fmt(new Date())};
 const ok=(label,pass,detail)=>{report.checks.push({label,pass:!!pass,detail});return !!pass;};
 const firstRowTop=()=>{const {body}=fresh();const item=body.querySelector('.wb-item');return item?Math.round(item.getBoundingClientRect().top-body.getBoundingClientRect().top):null;};
 const setQuery=async(text)=>{view.taskView('list:工作').query={text,priority:'all',date:'all',sort:'source'};await view.render();await settle(420);};
 try{
  await closeModals();
  await p.save();
  for(const path of demoFiles)await write(path,files[path]);
  p.workbench.resetIndex();p.data.invalidate();
  const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  if(maximized)win.unmaximize();win.setSize(1440,1180);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  view.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await delay(500);
  view.taskScope={scope:'list',list:'工作'};view.taskViews.clear();view.filtersOpen={};view.searchOpen={};view.collapsedSteps=new Set();view.stepAdd=undefined;view.selecting=undefined;view.echo=undefined;view.gate=undefined;view.undoAction=undefined;view.message='';view.rowError=undefined;p.settings.taskViews={};
  await view.render();
  const setTaskWidth=async target=>{const layout=p.settings.layout||p.ensureLayout?.();const canvas=view.contentEl.querySelector('.wb-canvas');const total=canvas.clientWidth||canvas.getBoundingClientRect().width;layout.tree.size=Math.round((total-target-6)/total*100)+'%';layout.preset=undefined;await view.render();await settle(520);};
  await setTaskWidth(587);await setQuery('p2');
  await wait(()=>!!row('p2-note'),'demo rows');

  const noteRow=row('p2-note');const oneRow=row('p2-one');const preview=noteRow.querySelector('.wb-note-preview');
  report.note={rowH:rectOf(noteRow)?.h,oneH:rectOf(oneRow)?.h,previewH:rectOf(preview)?.h,preview:preview?.textContent?.trim().slice(0,60),hasSeparator:!!preview?.textContent?.includes('·'),brs:preview?preview.querySelectorAll('br').length:null,metaH:rectOf(noteRow.querySelector('.wb-row-metadata'))?.h};
  ok('两行备注与单行备注的行高一致（容差1px）', report.note.oneH>0&&report.note.rowH<=report.note.oneH+1&&report.note.metaH<=22, JSON.stringify({rowH:report.note.rowH,metaH:report.note.metaH,oneH:report.note.oneH}));
  ok('备注预览恒为一行（≤20px）', (report.note.previewH??99)<=20, report.note.previewH+'px');
  ok('换行收敛成单个「 · 」间隔且没有 <br> 漏网', report.note.hasSeparator===true&&report.note.brs===0&&!/·\s{2,}/.test(report.note.preview), JSON.stringify({sep:report.note.hasSeparator,brs:report.note.brs,text:report.note.preview}));
  report.shots.push(await shot('batch1-note-single-line'));

  const tokenRgb=name=>{const probe=document.createElement('span');probe.style.color='var('+name+')';document.body.append(probe);const value=getComputedStyle(probe).color;probe.remove();return value;};
  view.message='';await view.render();await settle(420);const topEmpty=firstRowTop();
  view.message='已撤销：p2·没有元信息的一条任务';view.undoAction={label:'撤销',run:async()=>{}};await view.render();await settle(420);const topFilled=firstRowTop();
  report.statusSlot={topEmpty,topFilled,statusH:rectOf(fresh().body.querySelector('.wb-status'))?.h,controlBand:topEmpty};
  ok('状态行有消息 / 无消息时首行 y 相同', topEmpty!==null&&topEmpty===topFilled, JSON.stringify(report.statusSlot));
  ok('无消息时状态行仍占槽位（≥24px）', (report.statusSlot.statusH??0)>=24, report.statusSlot.statusH+'px');
  view.message='';view.undoAction=undefined;await view.render();await settle(360);

  const viewPicker=()=>fresh().body.querySelector('.wb-smart-row > details.wb-task-view-picker');
  const summary=()=>viewPicker()?.querySelector('summary[data-wb-focus="task-view-summary"]');
  const isVisible=el=>!!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden';
  const closedCounts=[...viewPicker().querySelectorAll('.wb-smart-seg .wb-count')];
  report.counts={summary:{text:summary()?.textContent.trim(),label:summary()?.getAttribute('aria-label'),visible:isVisible(summary()),open:viewPicker().open},closedOptionVisible:closedCounts.map(isVisible)};
  ok('关闭视图菜单时摘要可见、范围选项计数隐藏', report.counts.summary.visible&&!report.counts.summary.open&&closedCounts.length>=2&&closedCounts.every(el=>!isVisible(el)), JSON.stringify(report.counts));
  summary().click();await wait(()=>viewPicker()?.open,'view picker open');
  const segCounts=[...viewPicker().querySelectorAll('.wb-smart-seg .wb-count')];
  report.counts.options={fontVariantNumeric:cssOf(segCounts[0],'fontVariantNumeric'),fontSize:cssOf(segCounts[0],'fontSize'),widths:segCounts.map(el=>Math.round(el.getBoundingClientRect().width))};
  ok('展开后范围计数可见且用等宽数字', segCounts.length>=2&&segCounts.every(el=>isVisible(el)&&getComputedStyle(el).fontVariantNumeric==='tabular-nums'), JSON.stringify(report.counts));
  ok('范围选项计数是 11px Micro 层级', segCounts.length>=2&&segCounts.every(el=>getComputedStyle(el).fontSize==='11px'), JSON.stringify(report.counts.options.widths));
  summary().click();await wait(()=>!viewPicker()?.open,'view picker closed');

  const selectToggle=fresh().body.querySelector('.wb-select-toggle');selectToggle.click();await settle(420);
  const target=row('p2-plain');const other=row('p2-one');
  const box=target.querySelector('.wb-select-box');box.click();await settle(420);
  const selected=row('p2-plain');
  report.selection={bar:{content:pseudoOf(selected,'::before','content'),width:pseudoOf(selected,'::before','width'),bg:pseudoOf(selected,'::before','backgroundColor')},selectedBg:cssOf(selected,'backgroundColor'),otherBg:cssOf(other,'backgroundColor'),hoverBg:'',barHit:null};
  const hover=await (async()=>{view.selecting=undefined;await view.render();await settle(360);
   const r=rectOf(row('p2-one'));win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(r.x+r.w/2),y:Math.round(r.y+r.h/2)});await delay(320);
   return cssOf(row('p2-one'),'backgroundColor');})();
  report.selection.hoverBg=hover;
  ok('选中行有 2px 行首竖条', report.selection.bar.content!=='none'&&report.selection.bar.width==='2px', JSON.stringify(report.selection.bar));
  ok('选中底色与悬停底色不同（取 token，不依赖悬停是否生效）', report.selection.selectedBg!==tokenRgb('--wb-hover'), JSON.stringify({sel:report.selection.selectedBg,hoverToken:tokenRgb('--wb-hover'),liveHover:report.selection.hoverBg}));
  view.selecting=new Set(['p2-plain']);await view.render();await settle(420);
  const selBox=row('p2-plain').querySelector('.wb-checkbox');const r=rectOf(selBox);
  const hit=document.elementFromPoint(r.x+r.w/2,r.y+r.h/2);
  report.selection.barHit=selBox===hit||selBox.contains(hit);
  ok('竖条不吃复选框命中区', report.selection.barHit===true, JSON.stringify({hit:hit?.className}));
  report.shots.push(await shot('batch1-selected-bar'));

  const batchBar=()=>fresh().body.querySelector('.wb-batch');
  const batchCount=()=>fresh().body.querySelector('.wb-batch-count')?.textContent||'';
  const batchHasDelete=()=>!!fresh().body.querySelector('.wb-batch-danger');
  view.selecting=new Set(['p2-plain','p2-one']);await view.render();await settle(420);
  const before={bar:!!batchBar(),count:batchCount(),del:batchHasDelete()};
  fresh().body.querySelector('.wb-adv-toggle')?.click();await settle(360);
  const filter=fresh().body.querySelector('.wb-filters select[aria-label="优先级筛选"]');
  filter.value='high';filter.dispatchEvent(new Event('change',{bubbles:true}));await settle(420);
  const afterFilter={bar:!!batchBar(),count:batchCount(),del:batchHasDelete(),selecting:!!view.selecting,filterValue:view.taskView('list:工作').query.priority};
  view.taskView('list:工作').query.priority='all';view.selecting=new Set(['p2-plain']);await view.render();await settle(420);
  const search=fresh().body.querySelector('.wb-search');search.value='p2·没有';search.dispatchEvent(new Event('input',{bubbles:true}));await settle(560);
  const afterSearch={bar:!!batchBar(),count:batchCount(),del:batchHasDelete(),selecting:!!view.selecting,query:view.taskView('list:工作').query.text};
  report.clearSelection={before,afterFilter,afterSearch};
  ok('筛选变化后退出选择模式（动作条消失、无删除入口）', before.bar===true&&before.del===true&&afterFilter.bar===false&&afterFilter.del===false&&afterFilter.selecting===false, JSON.stringify(afterFilter));
  ok('搜索变化后退出选择模式（动作条消失、无删除入口）', afterSearch.bar===false&&afterSearch.del===false&&afterSearch.selecting===false, JSON.stringify(afterSearch));
  view.taskView('list:工作').query={text:'p2',priority:'all',date:'all',sort:'source'};view.selecting=undefined;await view.render();await settle(420);

  view.rowError={id:'p2-plain',text:'测试：写回失败（D1 关联断言）'};await view.render();await settle(420);
  const errRow=row('p2-plain');const errEl=errRow.querySelector('.wb-row-warning[id]');
  const described=[...errRow.querySelectorAll('[aria-describedby]')].map(el=>el.getAttribute('aria-describedby'));
  const cleanRow=row('p2-one');
  report.rowError={role:errEl?.getAttribute('role'),id:errEl?.id,describedBy:[...new Set(described)],cleanRowDescribed:cleanRow.querySelectorAll('[aria-describedby]').length};
  ok('行内错误是 role=alert', report.rowError.role==='alert', String(report.rowError.role));
  ok('出错控件用 aria-describedby 指向错误', report.rowError.describedBy.length===1&&report.rowError.describedBy[0]===report.rowError.id, JSON.stringify(report.rowError));
  ok('无错误的行没有多余的 describedby', report.rowError.cleanRowDescribed===0, String(report.rowError.cleanRowDescribed));
  report.shots.push(await shot('batch1-row-error'));
  view.rowError=undefined;await view.render();await settle(360);

  const modalInput=()=>modal()?.querySelector(':is(input,textarea)[aria-label="名称"]')||null;
  const modalGate=()=>modal()?.querySelector('.wb-gate')||null;
  const dirtyText=()=>modal()?.querySelector('.wb-dirty')?.textContent||'';
  const closeBtn=()=>panelClose();
  const modalOpen=()=>!!modal();
  await closeModals();
  row('p2-one').querySelector('.wb-item-title').click();
  await wait(()=>modalOpen(),'detail modal');
  await settle(520);
  modalInput().value='p2·改过的名字';modalInput().dispatchEvent(new Event('input',{bubbles:true}));await delay(260);
  const dirtyShown=dirtyText();
  closeBtn().click();await delay(420);
  const gated=!!modalGate()&&modalOpen();
  report.closeGate={dirtyShown,gateText:modalGate()?.textContent||'',stillOpenAfterClose:modalOpen()};
  if(modalGate()){report.shots.push(await shot('batch1-unsaved-gate'));}
  mbutton('继续编辑')?.click();await delay(420);
  const afterKeep={gate:!!modalGate(),open:modalOpen()};
  closeBtn().click();await delay(360);
  const gateAgain=!!modalGate();
  mbutton('放弃修改')?.click();await wait(()=>!modalOpen(),'detail closed');
  const afterDiscard={open:modalOpen(),gate:!!modalGate()};
  report.closeGate={...report.closeGate,afterKeep,gateAgain,afterDiscard};
  ok('有未保存修改时关闭会先出闸门且不关模态', dirtyShown.includes('未保存')&&gated===true, JSON.stringify({dirtyShown,gated}));
  ok('「继续编辑」收掉闸门并保留模态', afterKeep.gate===false&&afterKeep.open===true, JSON.stringify(afterKeep));
  ok('「放弃修改」才真正关闭', gateAgain===true&&afterDiscard.open===false, JSON.stringify({gateAgain,...afterDiscard}));
  row('p2-one').querySelector('.wb-item-title').click();await wait(()=>modalOpen(),'detail modal 2');await settle(420);
  closeBtn().click();await wait(()=>!modalOpen(),'detail closed clean');
  ok('没有修改时关闭不弹闸门', modalOpen()===false, JSON.stringify({open:modalOpen()}));

  report.firstRowTop=firstRowTop();
  fs.writeFileSync(output+'/batch1.json',JSON.stringify(report,null,2));
  return report;
 }finally{
  await closeModals();
  const cur=app.plugins.plugins['obsidian-home'];
  if(cur){cur.settings=original;await cur.save();}
  for(const path of demoFiles){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  p.workbench.resetIndex();p.data.invalidate();
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;
  if(current){current.taskScope={scope:'list',list:'工作'};current.taskViews.clear();current.filtersOpen={};current.searchOpen={};current.collapsedSteps=new Set();current.stepAdd=undefined;current.selecting=undefined;current.echo=undefined;current.gate=undefined;current.undoAction=undefined;current.message='';current.rowError=undefined;current.searchTimer&&window.clearTimeout(current.searchTimer);await current.render();
   current.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await delay(400);}
  theme(dark);win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttled);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

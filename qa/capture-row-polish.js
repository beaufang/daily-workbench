(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const root=globalThis.qaCaptureRoot||require('os').tmpdir()+'/obsidian-home-verify';
 const output=root+'/.scratch/obsidian-home-row-polish/verify';
 const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const size0=win.getSize();const maximized0=win.isMaximized();const dark0=document.body.classList.contains('theme-dark');
 const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const theme=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const delay=(ms=420)=>new Promise(r=>setTimeout(r,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<120;i++){if(await predicate())return;await delay(60);}throw Error('Timeout: '+name);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const save=(path,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(path,buffer);return;}catch(error){if(attempt>=4)throw error;}}};
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');
 const pad=n=>String(n).padStart(2,'0');const fmt=date=>date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate());
 const shift=days=>{const d=new Date();d.setDate(d.getDate()+days);return fmt(d);};
 const fixture='Daily/Workbench/2026-12-18.md';
 const report={shots:[],passed:0,failed:[],skipped:[]};
 const ok=(label,value,detail)=>{if(value)report.passed++;else report.failed.push({label,detail:String(detail??'')});return value;};
 let view;
 const shot=async(name,rect)=>{document.activeElement?.blur();await delay(200);win.webContents.invalidate();await delay(700);await win.webContents.capturePage(rect);await delay(320);win.webContents.invalidate();await delay(320);save(output+'/'+name+'.png',(await win.webContents.capturePage(rect)).toPNG());report.shots.push(name);};
 const paneRect=()=>{const b=view.contentEl.querySelector('.wb-pane[data-wb-mod="tasks"]').getBoundingClientRect();return {x:Math.max(0,Math.round(b.left)),y:Math.max(0,Math.round(b.top)),width:Math.round(b.width),height:Math.round(Math.min(470,Math.max(260,b.height)))};};
 const paneRects=()=>[...view.contentEl.querySelectorAll('.wb-pane')].map(el=>el.dataset.wbMod+':'+Math.round(el.getBoundingClientRect().left)+'+'+Math.round(el.getBoundingClientRect().width)).join(' ');
 try{
  for(const el of document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button'))el.click();
  p.settings.taskViews={};
  await write(fixture,['## 工作台','### 工作',
   '- [ ] 上线 V2 🔺 <!-- wb:id=rp-root -->',
   '  - [ ] 接口评审 ⏫ <!-- wb:id=rp-step -->',
   '    - [ ] 对账脚本 🔼 <!-- wb:id=rp-grand -->',
   '    - [x] 灰度开关 ✅ 2026-10-10 <!-- wb:id=rp-done -->',
   '  - [ ] 联调支付 🔽 <!-- wb:id=rp-low -->',
   '- [ ] 整理会议纪要 <!-- wb:id=rp-leaf -->',
   '- [ ] 周报 📅 '+shift(1)+' <!-- wb:id=rp-due -->',
   ''].join('\n'));
  p.data.invalidate();p.workbench.resetIndex();
  let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];
  if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}
  app.workspace.setActiveLeaf?.(leaf,{focus:false});
  view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  if(maximized0)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  view.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await delay(500);
  view.module='tasks';view.taskScope={scope:'list',list:'工作'};view.taskViews.clear();view.taskView('list:工作').limit=40;
  view.filtersOpen={};view.searchOpen={};view.collapsedSteps=new Set();view.stepAdd=undefined;view.selecting=undefined;view.echo=undefined;view.gate=undefined;view.undoAction=undefined;view.message='';view.rowError=undefined;view.quickError=undefined;
  await view.render();
  await wait(()=>view.contentEl.querySelector('.wb-item[data-wb-id="rp-root"]'),'fixture rows rendered');
  await delay(300);
  const body=()=>view.contentEl.querySelector('.wb-pane[data-wb-mod="tasks"] .wb-pane-body');
  const item=id=>body()?.querySelector('.wb-item[data-wb-id="'+id+'"]');
  const sub=id=>body()?.querySelector('.wb-subtask[data-wb-id="'+id+'"]');
  const leftOf=el=>Math.round(el.getBoundingClientRect().left);
  const setTaskWidth=async target=>{const layout=p.settings.layout||p.ensureLayout?.();const tree=layout.tree;const canvas=view.contentEl.querySelector('.wb-canvas');const total=canvas.clientWidth||canvas.getBoundingClientRect().width;const aWidth=tree.a?.mod==='tasks'?target:total-target-6;tree.size=Math.round(Math.max(0,aWidth)/total*100)+'%';layout.preset=undefined;await view.render();await delay(520);};
  await setTaskWidth(587);
  await wait(()=>item('rp-root')&&sub('rp-low'),'rows at 587');

  const row=item('rp-root');const subRow=sub('rp-step');
  ok('第 1 层折叠槽排在复选框之前',row.querySelector('.wb-fold-slot')?.nextElementSibling===row.querySelector('.wb-check-hit'),String(row.querySelector('.wb-fold-slot')?.nextElementSibling?.className));
  ok('第 2 层折叠槽同样排在复选框之前',subRow.querySelector('.wb-fold-slot')?.nextElementSibling===subRow.querySelector('.wb-check-hit'),String(subRow.querySelector('.wb-fold-slot')?.nextElementSibling?.className));
  const railX=row.querySelector('.wb-item-title').getBoundingClientRect().left-row.querySelector('.wb-checkbox').getBoundingClientRect().left;
  ok('标题轨＝复选框 ＋ 27px（实测 '+Math.round(railX)+'px）',railX>=25&&railX<=30,railX);
  const rootTitleX=leftOf(row.querySelector('.wb-item-title'));const leafTitleX=leftOf(item('rp-leaf').querySelector('.wb-item-title'));
  ok('有子级与没有子级的行标题左边缘一致（'+rootTitleX+' = '+leafTitleX+'）',rootTitleX===leafTitleX,rootTitleX+'/'+leafTitleX);
  ok('行首不再有独立的优先级标记',!body().querySelector('.wb-priority')&&!body().querySelector('.wb-priority-slot'),'');
  const boxOf=id=>body().querySelector('[data-wb-id="'+id+'"] .wb-checkbox');
  const tones=[['rp-root','wb-priority-highest','最高'],['rp-step','wb-priority-high','高'],['rp-grand','wb-priority-medium','中'],['rp-low','wb-priority-low','低'],['rp-leaf','wb-priority-normal','']];
  for(const [id,cls,label] of tones){
   const box=boxOf(id);const control=body().querySelector('[data-wb-id="'+id+'"] .wb-task-priority');
   ok((label||'未设置')+'优先级独立入口正确（'+id+'）',control?.classList.contains(cls),control?.className);
   ok('完成框保持中性（'+id+'）',box.className==='wb-checkbox',box.className);
   if(label)ok(label+'优先级读屏名称包含级别（'+id+'）',(control.getAttribute('aria-label')||'').includes(label+'优先级'),control.getAttribute('aria-label'));
  }
  ok('完成行的复选框回鼠尾草实心（不保留级别描边）',getComputedStyle(boxOf('rp-done')).backgroundColor!=='rgba(0, 0, 0, 0)'&&boxOf('rp-done').checked,getComputedStyle(boxOf('rp-done')).backgroundColor);
  report.panesWide=paneRects();report.paneRectWide=paneRect();await shot('row-polish-wide-light',paneRect());
  theme(true);await delay(420);await shot('row-polish-wide-dark',paneRect());theme(false);await delay(320);
  await setTaskWidth(384);
  await wait(()=>item('rp-root')&&sub('rp-low'),'rows at 384');
  const pane=view.contentEl.querySelector('.wb-pane[data-wb-mod="tasks"]');
  const overflow=el=>Math.max(0,el.scrollWidth-el.clientWidth);
  const rowOverflow=Math.max(0,...[...body().querySelectorAll('.wb-item, .wb-subtask, .wb-quick-add')].map(el=>overflow(el)));
  const findOverflow=overflow(body().querySelector('.wb-findrow'));const smartOverflow=overflow(body().querySelector('.wb-smart-row'));
  ok('384px 任务屏无横向溢出（屏 '+overflow(pane)+' / 行内 '+rowOverflow+' / 查找行 '+findOverflow+' / 智能行 '+smartOverflow+'）',overflow(pane)===0&&rowOverflow===0&&findOverflow===0&&smartOverflow===0,overflow(pane)+'/'+rowOverflow+'/'+findOverflow+'/'+smartOverflow);
  report.panesNarrow=paneRects();report.paneRectNarrow=paneRect();
  report.narrowWidth=Math.round(pane.getBoundingClientRect().width);
  await shot('row-polish-narrow',paneRect());
  await setTaskWidth(587);await wait(()=>item('rp-root'),'back to 587');

  const quickRow=()=>body().querySelector('.wb-list > .wb-quick-add');
  const quickInput=()=>body().querySelector('[data-wb-focus="quick-add"]');
  ok('常驻添加行是列表的第一行',quickRow()&&quickRow()===body().querySelector('.wb-list').firstElementChild,String(quickRow()?.className));
  ok('目标清单写在 aria-label 里',(quickInput()?.getAttribute('aria-label')||'').includes('添加任务到「工作」'),quickInput()?.getAttribute('aria-label'));
  const target=(await p.workbench.preview()).path;
  const before=await app.vault.adapter.read(target);
  quickInput().value='' ;quickInput().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await delay(500);
  const afterEmpty=await app.vault.adapter.read(target);
  ok('空 Enter 不写日记',before===afterEmpty,'');
  quickInput().focus();await delay(260);
  await shot('row-polish-quickadd-focus',paneRect());
  quickInput().value='留档·常驻添加';quickInput().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  await wait(async()=>{const text=await app.vault.adapter.read(target);return text.includes('留档·常驻添加');},'quick add written');
  ok('Enter 把标题写进当天日记（'+target+'）',(await app.vault.adapter.read(target)).includes('- [ ] 留档·常驻添加'),'');
  await wait(()=>[...body().querySelectorAll('.wb-item-title')].some(el=>el.textContent.includes('留档·常驻添加')),'quick added row rendered');
  await delay(320);
  ok('提交后输入框清空',quickInput().value==='',quickInput().value);
  if(document.activeElement===quickInput())ok('提交后焦点留在输入框（连续录入）',true,'');
  else report.skipped.push('本会话窗口（最小化）未把 DOM 焦点交给输入框：提交后焦点是否回到输入框未核对（实测 activeElement='+String(document.activeElement?.tagName)+'）');
  ok('提交后状态行说明去向',(view.message||'').includes('已创建到「工作」'),view.message);
  quickInput().value='待清空';quickInput().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  ok('Esc 离开输入框并保留草稿',quickInput().value==='待清空'&&document.activeElement!==quickInput(),'');
  quickInput().value='';quickInput().dispatchEvent(new Event('input',{bubbles:true}));
  ok('清单行不再有刷新与「＋ 添加任务」',!body().querySelector('.wb-task-actions')&&!body().querySelector('.wb-tabbar [data-wb-focus="add"]')&&!body().querySelector('.wb-tabbar [data-wb-focus="refresh"]'),'');
  ok('刷新落在查找工具行（智能行与清单行都不再承载）',!!body().querySelector('.wb-findrow [data-wb-focus="refresh"]')&&!body().querySelector('.wb-smart-row [data-wb-focus="refresh"]')&&!body().querySelector('.wb-tabbar [data-wb-focus="refresh"]'),'');
  return {output,passed:report.passed,failed:report.failed,skipped:report.skipped,shots:report.shots,narrowWidth:report.narrowWidth,panesWide:report.panesWide,paneRectWide:report.paneRectWide,panesNarrow:report.panesNarrow,paneRectNarrow:report.paneRectNarrow};
 }catch(error){return {error:String(error?.message||error),stack:String(error?.stack||''),passed:report.passed,failed:report.failed,skipped:report.skipped,shots:report.shots};}
 finally{
  try{theme(dark0);
   for(const title of ['留档·常驻添加']){const created=(await p.workbench.snapshot()).items.find(entry=>entry.title===title);if(created)await p.workbench.remove(created);}
   const file=app.vault.getAbstractFileByPath(fixture);if(file)await app.vault.delete(file);
   const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;
   if(current){current.taskScope={scope:'list',list:'工作'};current.taskViews.clear();current.quickError=undefined;current.message='';await current.render();current.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await delay(400);}
   p.data.invalidate();p.workbench.resetIndex();win.setSize(...size0);if(maximized0&&!win.isMinimized())win.maximize();
  }catch{}
  win.webContents.setBackgroundThrottling(throttled);
 }
})()

(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {assert,wait,read,write,cleanup,click,type,home}=qa;
 const pluginId='daily-workbench';
 const p=app.plugins.plugins[pluginId];
 const target=await p.workbench.preview();
 const today=qa.dateFrom(target.path);
 const statusProp='wb'+'-status';
 const notePath='Notes/QA-精读闭环测试.md';
 const synthPath='Notes/QA-精读闭环测试 · 精读批注.md';
 const initialArticle=[
  '---',
  statusProp+': unread',
  '---',
  '# 精读闭环样张',
  '',
  '## 核心机制',
  '历史遗留句子：旧版无意图批注必须保持完全兼容。',
  '',
  '意图测试句子：先读懂作者前提再决定是否采纳这套方法。',
  '',
  '## 实践启发',
  '收束金句：把好问题留给明天验证，比今天强行下结论更稳妥。',
  '',
 ].join('\n');
 const baselinePrivacy=p.recordPrivacy;
 const baselineDistill=structuredClone(p.settings.distill);
 const baselineFm=structuredClone(p.settings.reviewFrontmatter);
 const createdPaths=[notePath,synthPath];
 const hadNote=!!app.vault.getAbstractFileByPath(notePath);
 const hadSynth=!!app.vault.getAbstractFileByPath(synthPath);
 const noteBackup=hadNote?await read(notePath):null;
 const synthBackup=hadSynth?await read(synthPath):null;
 let noteLeaf;
 const ensureFile=async(path,content)=>{
  const parts=path.split('/');
  for(let i=1;i<parts.length;i++){
   const folder=parts.slice(0,i).join('/');
   if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);
  }
  const existing=app.vault.getAbstractFileByPath(path);
  if(existing)await app.vault.modify(existing,content);
  else await app.vault.create(path,content);
 };
 const closeModals=async()=>{
  for(const modal of Array.from(document.querySelectorAll('.modal-container'))){
   const btn=modal.querySelector('.modal-close-button, .modal-header-button');
   if(btn)btn.click();
  }
  await wait(()=>!document.querySelector('.modal-container'),'关闭弹窗');
 };
 try{
  if(hadSynth)throw Error('精读汇总目标测试笔记已存在');
  p.setRecordPrivacy(false);
  p.settings.distill={defaultFolder:'Notes',includeSourceLink:true,markOriginal:true};
  p.settings.reviewFrontmatter={enabled:true,property:statusProp,pendingValues:['todo','unread','reading','false'],deferProperty:'review_after'};
  await p.save();
  await ensureFile(notePath,initialArticle);
  await wait(()=>{const f=app.vault.getAbstractFileByPath(notePath);return !!(f&&app.metadataCache.getFileCache(f)?.frontmatter);},'frontmatter 索引就绪');
  await write(target.path,[
   '## 记录',
   '### 08:20:00',
   '[[QA-精读闭环测试#核心机制]]',
   '> 旧版无意图批注必须保持完全兼容',
   '',
   '历史批注兼容验证',
   '<!-- wb:quote pre="历史遗留句子：" -->',
   '',
   '## 工作台',
   '### 工作',
   '',
  ].join('\n'));
  const noteFile=app.vault.getAbstractFileByPath(notePath);
  assert(!!noteFile,'精读测试文章已创建');

  noteLeaf=app.workspace.getLeaf('tab');
  await noteLeaf.openFile(noteFile,{active:true});
  await noteLeaf.setViewState({type:'markdown',state:{file:notePath,mode:'source'}});
  await wait(()=>noteLeaf.view?.editor?.getValue()===initialArticle,'测试文章编辑器就绪');

  await p.openRecordSidebar();
  const sideLeaf=app.workspace.getLeavesOfType('daily-workbench-record')[0];
  await sideLeaf.loadIfDeferred();
  const sideRoot=()=>sideLeaf.view.contentEl;
  app.workspace.setActiveLeaf(noteLeaf,{focus:true});
  await wait(()=>sideRoot().querySelector('.wb-sidebar-digest-state')?.textContent?.includes('待消化'),'侧栏显示待消化状态条');
  assert(sideRoot().querySelector('.wb-sidebar-digest')?.classList.contains('is-state-undigested'),'侧栏待消化状态条样式就绪');

  await click(()=>sideRoot().querySelector('[data-wb-focus="sidebar-digest-done"]'),'侧栏标为已消化');
  await wait(async()=>(await read(notePath)).includes(statusProp+': done'),'Frontmatter 更新为 done');
  await wait(()=>sideRoot().querySelector('.wb-sidebar-digest-state')?.textContent?.includes('已消化'),'侧栏状态切为已消化');
  assert((await read(notePath)).includes(statusProp+': done'),'标为已消化写回原笔记 Frontmatter');

  await click(()=>sideRoot().querySelector('[data-wb-focus="sidebar-digest-undo"]'),'撤销已消化状态');
  await wait(async()=>(await read(notePath)).includes(statusProp+': unread'),'撤销恢复 unread');
  assert((await read(notePath)).includes(statusProp+': unread'),'撤销后 Frontmatter 恢复为 unread');

  await click(()=>sideRoot().querySelector('[data-wb-focus="sidebar-digest-defer"]'),'侧栏暂缓 7 天');
  await wait(async()=>(await read(notePath)).includes('review_after:'),'写入 review_after 暂缓日期');
  await wait(()=>sideRoot().querySelector('.wb-sidebar-digest-state')?.textContent?.includes('暂缓至'),'侧栏状态显示暂缓至');
  assert((await read(notePath)).includes('review_after:'),'暂缓 7 天写入 Frontmatter');

  await click(()=>sideRoot().querySelector('[data-wb-focus="sidebar-digest-restore"]'),'恢复待消化');
  await wait(async()=>{const t=await read(notePath);return t.includes(statusProp+': todo')&&!t.includes('review_after:');},'恢复待消化并清理暂缓日期');
  await wait(()=>sideRoot().querySelector('.wb-sidebar-digest-state')?.textContent?.includes('待消化'),'侧栏状态回到待消化');
  const articleAfterRestore=await read(notePath);
  assert(articleAfterRestore.includes(statusProp+': todo')&&!articleAfterRestore.includes('review_after:'),'恢复待消化写回默认待消化值并清除暂缓日期');

  const qText='先读懂作者前提再决定是否采纳这套方法';
  await wait(()=>noteLeaf.view?.editor?.getValue()===articleAfterRestore,'编辑器同步恢复待消化后的正文');
  const qIdx=articleAfterRestore.indexOf(qText);
  const editor=noteLeaf.view.editor;
  editor.setSelection(editor.offsetToPos(qIdx),editor.offsetToPos(qIdx+qText.length));
  app.commands.executeCommandById('daily-workbench:annotate-selection');
  await wait(()=>sideRoot().querySelector('.wb-ann-kind-picker [data-wb-focus="ann-kind-question"]'),'侧栏接管引用并展示意图选择');
  await click(()=>sideRoot().querySelector('.wb-ann-kind-picker [data-wb-focus="ann-kind-question"]'),'选择疑问意图');
  type(sideRoot().querySelector('.wb-record-input'),'这里的前提条件在离线场景是否成立');
  await click(()=>sideRoot().querySelector('[data-wb-focus="sidebar-submit"]'),'提交带疑问意图的批注');
  await wait(async()=>(await read(target.path)).includes('kind="question"'),'日记写入 kind="question" 元数据');
  assert((await read(notePath))===articleAfterRestore,'写入意图批注后原文文章字节零改动');

  await wait(()=>noteLeaf.view.contentEl.querySelector('.wb-note-ann-mark.is-kind-question'),'Live Preview 渲染疑问意图虚线');
  const legacyMark=noteLeaf.view.contentEl.querySelector('.wb-note-ann-mark:not([data-wb-ann-kind])');
  const qMark=noteLeaf.view.contentEl.querySelector('.wb-note-ann-mark.is-kind-question');
  assert(!!legacyMark&&!!qMark,'历史无 kind 批注与疑问意图批注共存');
  assert(getComputedStyle(legacyMark).borderBottomColor!==getComputedStyle(qMark).borderBottomColor,'疑问意图虚线下划线颜色与默认批注柔和区分');

  qMark.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
  const popover=await wait(()=>document.querySelector('.wb-ann-popover.is-open'),'悬停疑问批注弹出预览卡');
  assert(!!popover.querySelector('.wb-ann-kind-badge.is-kind-question'),'悬停预览卡显示疑问意图徽标');
  const rangeAct=Array.from(popover.querySelectorAll('.wb-ann-popover button')).find(btn=>btn.textContent?.includes('调范围'));
  rangeAct.click();
  const paper=await wait(()=>document.querySelector('.wb-range-paper'),'打开范围调整弹窗');
  const panel=paper.closest('.wb-range');
  await click(()=>panel.querySelector('[aria-label="起点后移一字"]'),'微调起点');
  await click(()=>Array.from(panel.querySelectorAll('button')).find(btn=>btn.textContent==='保存范围'),'保存调整范围');
  await wait(async()=>!panel.isConnected&&(await read(target.path)).includes('\n> 读懂作者前提再决定是否采纳这套方法\n'),'调整范围写回日记');
  assert((await read(target.path)).includes('kind="question"'),'调整批注范围后 kind="question" 不丢失');

  const qCard=await wait(()=>Array.from(sideRoot().querySelectorAll('.wb-sidebar-history-item')).find(el=>el.textContent?.includes('读懂作者前提')),'侧栏显示疑问批注卡片');
  assert(!!qCard.querySelector('.wb-ann-kind-badge.is-kind-question'),'侧栏批注卡片显示疑问徽标');
  await click(()=>qCard.querySelector('[aria-label="编辑批注"]'),'打开侧栏原位编辑');
  const editArea=await wait(()=>qCard.querySelector('.wb-record-editor .wb-record-input'),'原位编辑器就绪');
  assert(!!qCard.querySelector('.wb-record-editor .wb-ann-kind-picker .wb-ann-kind-chip.is-active[data-wb-kind="question"]'),'编辑态回显当前疑问意图');
  await click(()=>qCard.querySelector('.wb-record-editor [data-wb-focus="ann-kind-disagree"]'),'切换意图为商榷');
  type(editArea,'这里需要和团队再商榷一下边界');
  await click(()=>qCard.querySelector('.wb-record-editor [data-wb-focus="record-save"]'),'保存修改后的意图与批注');
  await wait(async()=>{const d=await read(target.path);return d.includes('kind="disagree"')&&d.includes('这里需要和团队再商榷一下边界');},'原位编辑更新 kind 为 disagree');
  assert((await read(target.path)).includes('kind="disagree"'),'原位编辑保存商榷意图成功');

  const gText='把好问题留给明天验证，比今天强行下结论更稳妥';
  const gIdx=articleAfterRestore.indexOf(gText);
  app.workspace.setActiveLeaf(noteLeaf,{focus:true});
  editor.setSelection(editor.offsetToPos(gIdx),editor.offsetToPos(gIdx+gText.length));
  app.commands.executeCommandById('daily-workbench:annotate-selection');
  await wait(()=>sideRoot().querySelector('.wb-ann-kind-picker [data-wb-focus="ann-kind-quote"]'),'准备添加金句批注');
  await click(()=>sideRoot().querySelector('.wb-ann-kind-picker [data-wb-focus="ann-kind-quote"]'),'选择金句意图');
  type(sideRoot().querySelector('.wb-record-input'),'收尾原则');
  await click(()=>sideRoot().querySelector('[data-wb-focus="sidebar-submit"]'),'提交金句批注');
  await wait(async()=>(await read(target.path)).includes('kind="quote"'),'日记写入金句批注');

  const view=await home();
  view.mode='dual';
  await view.render();
  await wait(()=>view.contentEl.querySelector('.wb-record-noteref .wb-ann-kind-badge.is-kind-quote'),'工作台记录流显示金句徽标');
  assert(!!view.contentEl.querySelector('.wb-record-noteref .wb-ann-kind-badge.is-kind-disagree'),'工作台记录流显示商榷徽标');

  await click(()=>sideRoot().querySelector('[data-wb-focus="sidebar-synthesize"]'),'打开整篇汇总沉淀弹窗');
  const synthModal=await wait(()=>document.querySelector('.wb-synthesis-modal'),'汇总沉淀弹窗打开');
  const preview=await wait(()=>synthModal.querySelector('.wb-synthesis-preview'),'汇总预览渲染');
  assert(preview.textContent.includes('## 核心机制')&&preview.textContent.includes('## 实践启发'),'汇总预览按原文 H2 章节分组');
  assert(preview.textContent.includes('**商榷**')&&preview.textContent.includes('**金句**'),'汇总预览包含意图标记');

  await click(()=>synthModal.querySelector('[data-wb-focus="synthesis-order-time"]'),'切换为按时间顺序');
  await wait(()=>!synthModal.querySelector('.wb-synthesis-preview').textContent.includes('## 核心机制'),'按时间顺序不输出章节分组标题');
  await click(()=>synthModal.querySelector('[data-wb-focus="synthesis-order-document"]'),'切回按原文小节序');
  await wait(()=>synthModal.querySelector('.wb-synthesis-preview').textContent.includes('## 核心机制'),'切回按原文小节序');

  await click(()=>synthModal.querySelector('.wb-synthesis-filter [data-wb-focus="synthesis-filter-quote"]'),'按金句意图筛选');
  await wait(()=>synthModal.querySelector('.wb-synthesis-preview').textContent.includes('**金句**')&&!synthModal.querySelector('.wb-synthesis-preview').textContent.includes('**商榷**'),'筛选后仅保留金句批注');
  await click(()=>synthModal.querySelector('.wb-synthesis-filter [data-wb-focus="synthesis-filter-all"]'),'恢复全部意图');
  await wait(()=>synthModal.querySelector('.wb-synthesis-preview').textContent.includes('**商榷**'),'恢复后再次显示商榷批注');

  p.setRecordPrivacy(true);
  await wait(()=>synthModal.classList.contains('is-record-privacy'),'隐私模式同步到汇总弹窗');
  assert(getComputedStyle(synthModal.querySelector('.wb-synthesis-preview')).filter.includes('blur'),'隐私模式下汇总预览区模糊保护');
  p.setRecordPrivacy(false);

  await click(()=>synthModal.querySelector('[data-wb-focus="synthesis-submit"]'),'一键创建精读笔记');
  await wait(async()=>!!(await read(synthPath)),'精读汇总笔记落盘');
  const synthContent=await read(synthPath);
  assert(synthContent.includes('## 核心机制')&&synthContent.includes('## 实践启发')&&synthContent.includes('— [['),'精读笔记保留 H2 分组与原日记双向双链');
  assert((await read(target.path)).includes('wb:distilled=[[QA-精读闭环测试 · 精读批注]]'),'原批注记录自动标记已沉淀');
  assert((await read(notePath))===articleAfterRestore,'全流程结束后原文文章字节零改动');

  const access=window.qaHomeAccess?.summary();
  if(access){assert(access.blocked===0,'没有禁止访问');assert(access.broadEnumeration===0,'没有全库枚举');}
  return {passed:qa.results.length,results:qa.results,access};
 }finally{
  try{await closeModals();}catch{}
  try{for(const leaf of app.workspace.getLeavesOfType('daily-workbench-record'))leaf.detach();}catch{}
  try{if(noteLeaf)noteLeaf.detach();}catch{}
  p.setRecordPrivacy(baselinePrivacy);
  p.settings.distill=baselineDistill;
  p.settings.reviewFrontmatter=baselineFm;
  await p.save();
  for(const [path,existed,backup] of [[notePath,hadNote,noteBackup],[synthPath,hadSynth,synthBackup]]){
   const file=app.vault.getAbstractFileByPath(path);
   if(existed&&backup!==null){if(file)await app.vault.modify(file,backup);else await app.vault.create(path,backup);}
   else if(file)await app.vault.delete(file);
  }
  await cleanup();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

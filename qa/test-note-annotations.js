(async()=>{
 const p=app.plugins.plugins['daily-workbench'];
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 const settings=structuredClone(p.settings),layout=structuredClone(app.workspace.getLayout()),reveal=app.workspace.revealLeaf;
 const results=[];
 const assert=(ok,name)=>{if(!ok)throw Error(name);results.push(name);};
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const wait=async(test,label)=>{for(let i=0;i<160;i++){const value=await test();if(value)return value;await pause(50);}throw Error('Timeout: '+label);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const read=async path=>await app.vault.adapter.exists(path)?await app.vault.adapter.read(path):null;
 const typeInto=(el,text)=>{el.focus();el.textContent=text;const node=el.firstChild||el;document.getSelection().setBaseAndExtent(node,text.length,node,text.length);el.dispatchEvent(new Event('input',{bubbles:true}));};

 const notePath='Notes/QA-文章批注测试.md';
 const initialArticle=[
  '# 架构笔记',
  '',
  '## 核心机制',
  '第一句核心原理描述：异步状态机需要保持幂等性与零污染。',
  '',
  '## 扩展思考',
  '第二句扩展结论：高亮摘录与工作台批注各司其职，互相联动。',
  '',
  '## 现有高亮',
  '这是一段 ==已经划过重点的摘录内容== 的完整上下文。',
  '',
 ].join('\n');

 const todayTarget=await p.capture.preview('daily');
 const todayPath=todayTarget.path;
 const todayBackup=await read(todayPath);
 const noteExisted=!!app.vault.getAbstractFileByPath(notePath);
 const noteBackup=noteExisted?await read(notePath):null;
 let noteLeaf,sideLeaf;

 try{
  for(const l of app.workspace.getLeavesOfType('daily-workbench-record'))l.detach();
  await write(notePath,initialArticle);
  const noteFile=app.vault.getAbstractFileByPath(notePath);
  assert(!!noteFile,'合成测试文章已创建');

  noteLeaf=app.workspace.getLeaf('tab');
  await noteLeaf.openFile(noteFile);
  await noteLeaf.loadIfDeferred();
  await noteLeaf.setViewState({type:'markdown',state:{file:notePath,mode:'source'}});
  app.workspace.setActiveLeaf(noteLeaf,{focus:true});
  await wait(()=>noteLeaf.view?.editor?.getValue()===initialArticle,'文章编辑器就绪');

  const q1='异步状态机需要保持幂等性与零污染';
  const idx1=initialArticle.indexOf(q1);
  const editor=noteLeaf.view.editor;
  editor.setSelection(editor.offsetToPos(idx1),editor.offsetToPos(idx1+q1.length));
  app.commands.executeCommandById('daily-workbench:annotate-selection');

  await wait(()=>document.querySelector('.wb-note-annotate-modal [aria-label="批注内容"]'),'批注弹窗打开');
  const saveBtn=()=>document.querySelector('[data-wb-focus="note-annotate-save"]');
  const previewText=document.querySelector('.wb-note-quote-preview')?.textContent||'';
  assert(previewText.includes(q1),'弹窗预览展示选中的文章片段');
  assert(saveBtn()?.disabled===false,'文章批注正文为空时仍可提交');

  typeInto(document.querySelector('.wb-note-annotate-modal [aria-label="批注内容"]'),'QA第一条文章批注：[幂等设计](https://example.com) 很关键');
  await wait(()=>saveBtn()?.disabled===false,'输入批注后保存按钮启用');
  assert(saveBtn()?.disabled===false,'输入批注正文后保存按钮可用');
  saveBtn().click();

  await wait(async()=>{const t=await read(todayPath);return t&&t.includes('QA第一条文章批注：[幂等设计](https://example.com) 很关键');},'文章批注写入今日日记');
  const daily1=await read(todayPath);
  assert(daily1.includes('[[QA-文章批注测试#核心机制]]')&&daily1.includes('> '+q1),'日记写入标准文章引用与引文块');
  assert((await read(notePath))===initialArticle,'批注写入后原文章字节零改动');

  await wait(()=>noteLeaf.view.contentEl.querySelector('.wb-note-ann-mark')&&noteLeaf.view.contentEl.querySelector('.wb-note-ann-badge'),'Live Preview 显示虚拟下划线与角标');
  assert(!!noteLeaf.view.contentEl.querySelector('.wb-note-ann-mark')&&!!noteLeaf.view.contentEl.querySelector('.wb-note-ann-badge'),'Live Preview 渲染虚拟下划线与批注角标');
  assert(noteLeaf.view.editor.getValue()===initialArticle,'虚拟装饰不修改编辑器文档内容');

  const firstMark=noteLeaf.view.contentEl.querySelector('.wb-note-ann-mark');
  firstMark.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
  const popover=await wait(()=>document.querySelector('.wb-ann-popover.is-open'),'悬停下划线弹出批注预览卡');
  await wait(()=>popover.querySelector('.wb-ann-popover-comment a')?.textContent==='幂等设计','悬浮窗按 Markdown 渲染批注链接');
  assert(popover.querySelector('.wb-ann-popover-comment a')?.textContent==='幂等设计','悬浮窗将批注正文渲染为链接而非源码');
  const popActs=Array.from(popover.querySelectorAll('.wb-ann-popover-act'));
  assert(popActs.length===4&&popActs.every(btn=>btn.getBoundingClientRect().height<=28),'悬浮窗操作按钮保持紧凑高度');
  const popRect=popover.getBoundingClientRect();
  assert(popRect.left>=0&&popRect.top>=0&&popRect.right<=window.innerWidth&&popRect.bottom<=window.innerHeight,'悬浮窗完整位于视口内');
  assert(popover.textContent.includes('侧栏查看'),'批注预览卡包含侧栏查看入口');
  popActs.find(btn=>btn.textContent.includes('调范围')).click();
  const paper=await wait(()=>document.querySelector('.wb-range-paper'),'范围编辑器打开');
  const panel=paper.closest('.wb-range');
  const rangeButton=label=>panel.querySelector('[aria-label="'+label+'"]');
  const action=label=>Array.from(panel.querySelectorAll('button')).find(btn=>btn.textContent===label);
  const selected=()=>paper.querySelector('mark').textContent;
  assert(selected()===q1&&action('保存范围').disabled,'原文定位到已有引文，未修改不提交');
  rangeButton('起点后移一字').click();rangeButton('终点后移一字').click();
  assert(selected()===q1.slice(1)+'。','逐字缩小起点并扩大终点');
  action('还原').click();
  assert(selected()===q1,'还原最初选区');
  const markText=paper.querySelector('mark').firstChild;
  document.getSelection().setBaseAndExtent(markText,0,markText,5);
  paper.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
  assert(selected()==='异步状态机','直接重选原文');
  action('选整句').click();
  assert(selected()==='第一句核心原理描述：'+q1+'。','一键扩展为当前整句');
  action('还原').click();
  const firstText=paper.querySelector('mark').firstChild;
  document.getSelection().setBaseAndExtent(firstText,0,firstText,5);
  paper.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
  const win=require('@electron/remote').getCurrentWindow();
  win.webContents.invalidate();await pause(300);
  require('fs').writeFileSync(globalThis.qaCaptureRoot+'/annotation-range.png',(await win.webContents.capturePage()).toPNG());
  action('保存范围').click();
  await wait(async()=>!panel.isConnected&&(await read(todayPath)).includes('> 异步状态机\n'),'原日记写回缩短的引文');
  const updated=await read(todayPath);
  assert(updated.split('QA第一条文章批注').length===2&&updated.includes('[幂等设计](https://example.com) 很关键')&&(await read(notePath))===initialArticle,'批注正文保留且不重复写入，原文不变');
  await wait(()=>noteLeaf.view.contentEl.querySelector('.wb-note-ann-mark')?.textContent==='异步状态机','编辑器下划线跟随选区更新');

  const chooseRange=async target=>{
   const rect=target.getBoundingClientRect();
   target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,view:window,button:2,clientX:rect.left+8,clientY:rect.top+10}));
   const update=await wait(()=>Array.from(document.querySelectorAll('.menu-item')).find(el=>el.textContent.includes('更新批注范围')&&el.getClientRects().length),'选区右键菜单');
   update.click();
   await wait(()=>document.querySelector('.wb-quote-selection'),'打开批注选择菜单');
   return Array.from(document.querySelectorAll('.wb-quote-choice'));
  };
  const shot=async name=>{
   win.webContents.invalidate();await pause(300);
   const image=await win.webContents.capturePage();
   require('fs').writeFileSync(globalThis.qaCaptureRoot+'/'+name+'.png',image.toPNG());
  };
  const undoRange=async expected=>{
   const action=await wait(()=>Array.from(document.querySelectorAll('.notice button')).reverse().find(btn=>btn.textContent==='撤销'&&btn.parentElement.textContent.includes('已调整批注范围')),'原位调整可撤销');
   action.click();
   await wait(async()=>(await read(todayPath))===expected,'撤销后恢复原日记');
  };
  const mark=()=>noteLeaf.view.contentEl.querySelector('.wb-note-ann-mark');
  const hover=async el=>{
   el.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
   return wait(()=>document.querySelector('.wb-ann-popover.is-open'),'批注预览卡');
  };
  const findButton=(el,label)=>Array.from(el.querySelectorAll('button')).find(b=>b.textContent===label);
  const deleting=()=>document.querySelector('.wb-delete-annotation');
  const undoChange=async(label,original)=>{
   const undo=await wait(()=>Array.from(document.querySelectorAll('.notice button')).reverse().find(el=>el.textContent==='撤销'&&el.parentElement.textContent.includes(label)),'显示撤销入口 '+label);
   undo.click();
   await wait(async()=>(await read(todayPath))===original,'撤销后逐字节还原原日记');
  };
  const editPop=await hover(mark());
  assert(editPop.querySelector('.wb-ann-delete').getAttribute('aria-label')==='删除批注','编辑模式的预览卡提供删除入口');
  findButton(editPop,'编辑').click();
  const comment=await wait(()=>document.querySelector('.wb-edit-annotation [aria-label="批注内容"]'),'单独编辑批注想法');
  assert(comment.textContent.includes('QA第一条文章批注')&&!comment.textContent.includes('异步状态机'),'输入框仅显示想法');
  typeInto(comment,'');
  const keep=findButton(document.querySelector('.wb-edit-annotation'),'仅保留引文');
  assert(keep&&!keep.disabled,'清空正文允许仅保留引文');
  await shot('annotation-comment');
  keep.click();
  await wait(async()=>!document.querySelector('.wb-edit-annotation')&&!(await read(todayPath)).includes('QA第一条文章批注'),'清空想法');
  await wait(()=>p.noteAnnotations.forNote(notePath).some(ann=>ann.comment===''),'更新预览索引');
  const emptyPop=await hover(mark());
  assert(emptyPop.querySelector('.wb-ann-popover-quote')?.textContent==='异步状态机'&&findButton(emptyPop,'补充想法'),'没有想法的预览显示引文和补充入口');
  await undoChange('已更新批注',updated);
  await wait(()=>p.noteAnnotations.forNote(notePath).some(ann=>ann.comment.includes('QA第一条')),'撤销恢复想法');
  const trashPop=await hover(mark());
  await shot('annotation-actions');
  trashPop.querySelector('.wb-ann-delete').click();
  const dialog=await wait(deleting,'确认删除对话框');
  assert(dialog.textContent.includes('异步状态机')&&dialog.textContent.includes('QA第一条')&&dialog.textContent.includes('原文章'),'删除前核对引文、想法和删除影响');
  await shot('annotation-delete');
  p.setRecordPrivacy(true);
  try{assert(!dialog.textContent.includes('异步状态机')&&!dialog.textContent.includes('QA第一条')&&dialog.textContent.includes('已隐藏'),'隐私模式下确认框隐藏引文和想法');}
  finally{p.setRecordPrivacy(false);}
  findButton(dialog,'取消').click();
  assert((await read(todayPath))===updated&&!deleting(),'取消删除没有写入');
  (await hover(mark())).querySelector('.wb-ann-delete').click();
  findButton(await wait(deleting,'再次确认删除'),'确认删除').click();
  await wait(async()=>!deleting()&&!mark()&&!(await read(todayPath)).includes('QA第一条文章批注'),'从原文章删除后下划线消失');
  assert(!noteLeaf.view.contentEl.querySelector('.wb-note-ann-badge')&&(await read(notePath))===initialArticle,'删除后角标同步消失，原文不变');
  await undoChange('已删除批注',updated);
  await wait(mark,'撤销恢复原文下划线');
  mark().click();
  assert(!document.querySelector('.wb-range-paper')&&!document.querySelector('.wb-quote-choice'),'点击下划线不进入调整');
  editor.setSelection(editor.offsetToPos(idx1),editor.offsetToPos(idx1+q1.length));
  await pause(180);
  const editorChoices=await chooseRange(mark());
  assert(editorChoices.length===1&&editorChoices[0].textContent.includes('QA第一条文章批注')&&editorChoices[0].textContent.includes('异步状态机'),'菜单显示原引文和批注内容');
  assert(editorChoices[0].textContent.includes('幂等设计')&&!editorChoices[0].textContent.includes('https://example.com'),'摘要显示链接文字');
  assert(document.querySelector('.wb-quote-selection').textContent.includes(q1)&&(await read(todayPath))===updated,'菜单预览新选区，未点选不写入');
  editorChoices[0].closest('.menu-item').click();
  await wait(async()=>(await read(todayPath)).includes('> '+q1+'\n'),'原文扩选写入原日记');
  assert((await read(notePath))===initialArticle,'扩选未改写原文');
  await undoRange(updated);
  await wait(()=>mark()?.textContent==='异步状态机','撤销后恢复原下划线');
  const highlightedArticle=initialArticle.replace('幂等性','==幂等性==');
  await app.vault.modify(noteFile,highlightedArticle);
  await wait(()=>noteLeaf.view.editor.getValue()===highlightedArticle,'模拟先批注后加高亮');
  await pause(350);
  assert(!!noteLeaf.view.contentEl.querySelector('.wb-note-ann-mark'),'原文追加 ==高亮== 后批注下划线仍稳定锚定');

  await noteLeaf.setViewState({type:'markdown',state:{file:notePath,mode:'preview'}});
  await wait(()=>noteLeaf.view.contentEl.querySelector('.markdown-preview-view .wb-note-ann-mark')&&noteLeaf.view.contentEl.querySelector('.markdown-preview-view .wb-note-ann-badge'),'阅读模式显示虚拟下划线与角标');
  assert(!!noteLeaf.view.contentEl.querySelector('.markdown-preview-view .wb-note-ann-mark'),'阅读模式渲染虚拟批注下划线');
  assert((await read(notePath))===highlightedArticle,'阅读模式装饰不修改原文件');

  const preview=noteLeaf.view.contentEl.querySelector('.markdown-preview-view');
  const start=preview.querySelector('.wb-note-ann-mark');
  const endText=Array.from(preview.querySelectorAll('p')).find(el=>el.textContent.includes('第二句扩展结论')).firstChild;
  document.getSelection().setBaseAndExtent(start.firstChild,0,endText,7);
  const readingChoices=await chooseRange(start);
  assert(readingChoices.length===1&&document.querySelector('.wb-quote-selection').textContent.includes('第二句扩展结论'),'阅读模式菜单预览跨段引文');
  await shot('selection-reading');
  readingChoices[0].closest('.menu-item').click();
  await wait(async()=>(await read(todayPath)).includes('> 第二句扩展结论\n'),'跨段日记写入');
  const multi=await read(todayPath);
  assert(multi.includes('> '+q1+'。\n> 扩展思考\n> 第二句扩展结论')&&multi.includes('QA第一条文章批注')&&(await read(notePath))===highlightedArticle,'跨段批注保留评论，跳过高亮语法且原文不变');
  await wait(()=>Array.from(preview.querySelectorAll('.wb-note-ann-mark')).some(el=>el.textContent==='第二句扩展结论'),'短段落终点正确回显');
  await undoRange(updated);
  assert((await read(notePath))===highlightedArticle,'撤销未触碰原文');
  await app.vault.modify(noteFile,initialArticle);
  await noteLeaf.setViewState({type:'markdown',state:{file:notePath,mode:'source'}});
  await wait(()=>noteLeaf.view.editor.getValue()===initialArticle,'恢复初始文章内容');

  app.commands.executeCommandById('daily-workbench:open-record-sidebar');
  await wait(()=>app.workspace.getLeavesOfType('daily-workbench-record').length,'右侧记录侧栏打开');
  sideLeaf=app.workspace.getLeavesOfType('daily-workbench-record')[0];
  await sideLeaf.loadIfDeferred();
  app.workspace.rightSplit.expand();
  app.workspace.setActiveLeaf(noteLeaf,{focus:true});

  const q2='高亮摘录与工作台批注各司其职，互相联动';
  const idx2=initialArticle.indexOf(q2);
  noteLeaf.view.editor.setSelection(noteLeaf.view.editor.offsetToPos(idx2),noteLeaf.view.editor.offsetToPos(idx2+q2.length));
  app.commands.executeCommandById('daily-workbench:annotate-selection');

  await wait(()=>sideLeaf.view.contentEl.querySelector('.wb-sidebar-quote')?.textContent.includes(q2),'侧栏打开时直接接管引文而不弹窗');
  assert(!document.querySelector('.wb-note-annotate-modal'),'侧栏接管时不弹出模态窗');
  typeInto(sideLeaf.view.contentEl.querySelector('.wb-record-input'),'QA第二条侧栏批注');
  await wait(()=>!sideLeaf.view.contentEl.querySelector('[data-wb-focus="sidebar-submit"]')?.disabled,'侧栏批注可提交');
  sideLeaf.view.contentEl.querySelector('[data-wb-focus="sidebar-submit"]').click();

  await wait(()=>!sideLeaf.view.contentEl.querySelector('.wb-sidebar-quote')&&(sideLeaf.view.contentEl.querySelectorAll('[data-wb-ann-card="1"]').length>=2),'侧栏提交后历史列表展示两条批注');
  const cardsBefore=()=>Array.from(sideLeaf.view.contentEl.querySelectorAll('[data-wb-ann-card="1"]'));
  assert(cardsBefore()[0].textContent.includes('QA第二条侧栏批注'),'默认按时间倒序展示批注');

  const beforeUpdate=await read(todayPath);
  noteLeaf.view.editor.setSelection(noteLeaf.view.editor.offsetToPos(idx2+5),noteLeaf.view.editor.offsetToPos(idx2+10));
  const second=await wait(()=>Array.from(noteLeaf.view.contentEl.querySelectorAll('.wb-note-ann-mark')).find(el=>el.textContent.includes('工作台')),'第二条下划线');
  const choices=await chooseRange(second);
  assert(choices.length===2&&choices[0].textContent.includes('QA第二条侧栏批注')&&choices[0].textContent.includes('重叠'),'多个候选时与选区重叠的批注排在前面');
  await shot('selection-editor');
  choices[0].closest('.menu-item').click();
  await wait(async()=>(await read(todayPath)).includes('> '+q2.slice(5,10)+'\n'),'缩短第二条批注');
  assert((await read(todayPath)).includes('> 异步状态机\n')&&(await read(notePath))===initialArticle,'只修改所选批注');
  await undoRange(beforeUpdate);
  await wait(()=>cardsBefore().some(el=>el.textContent.includes(q2)),'撤销后侧栏引文恢复');
  const secondCard=cardsBefore().find(el=>el.textContent.includes('QA第二条侧栏批注'));
  secondCard.querySelector('[aria-label="编辑批注"]').click();
  const sideEdit=await wait(()=>sideLeaf.view.contentEl.querySelector('.wb-record-editor [aria-label="批注内容"]'),'侧栏原位编辑想法');
  assert(sideEdit.textContent==='QA第二条侧栏批注','侧栏编辑不混入引文和来源');
  typeInto(sideEdit,'QA侧栏修改想法');
  sideEdit.closest('.wb-record-editor').querySelector('[data-wb-focus="record-save"]').click();
  await wait(async()=>(await read(todayPath)).includes('QA侧栏修改想法'),'侧栏保存修改');
  assert((await read(todayPath)).includes('> '+q2),'侧栏保存保留完整引文');
  await undoChange('已更新批注',beforeUpdate);
  await wait(()=>cardsBefore().some(card=>card.textContent.includes('QA第二条侧栏批注')),'侧栏撤销恢复正文');
  const sortBtn=sideLeaf.view.contentEl.querySelector('.wb-sidebar-history-sort');
  assert(!!sortBtn&&sortBtn.getBoundingClientRect().height<=26,'存在紧凑尺寸的原文顺序切换按钮');
  const firstCard=cardsBefore()[0];
  assert(firstCard.querySelector('[aria-label="更多批注操作"]')&&!firstCard.querySelector('[aria-label="打开所在日记"]'),'批注卡片的打开日记入口仅保留在更多菜单');
  const cardRect=firstCard.getBoundingClientRect();
  const quoteEl=firstCard.querySelector('.wb-sidebar-quote-ref');
  const quoteRect=quoteEl.getBoundingClientRect();
  const commentRect=firstCard.querySelector('.wb-sidebar-history-text').getBoundingClientRect();
  assert(quoteRect.left>=cardRect.left-1&&quoteRect.right<=cardRect.right+1,'侧栏引文块水平贴合卡片边界不溢出');
  assert(quoteRect.bottom<=commentRect.top+2,'侧栏引文块与批注正文纵向分离不重叠');
  sortBtn.click();
  await wait(()=>cardsBefore()[0]?.textContent.includes('QA第一条文章批注'),'切换为按原文顺序后较前章节批注排在首位');
  assert(cardsBefore()[0]?.textContent.includes('QA第一条文章批注'),'切换为按原文顺序后较前章节批注排在首位');

  const homeView=app.workspace.getLeavesOfType('daily-workbench')[0];
  await homeView.loadIfDeferred();
  homeView.view.recordText='不存在的合成筛选词';
  await homeView.view.render();
  const highlighted=label=>app.workspace.activeLeaf===homeView&&Array.from(homeView.view.contentEl.querySelectorAll('.wb-record-highlight')).some(el=>el.textContent.includes(label));
  const sidebarJump=cardsBefore().find(el=>el.textContent.includes('QA第二条侧栏批注')).querySelector('.wb-ann-home');
  assert(sidebarJump?.getAttribute('aria-label')?.includes('在工作台查看'),'侧栏时间可跳转到工作台');
  sidebarJump.click();
  await wait(()=>highlighted('QA第二条侧栏批注'),'从侧栏跳到工作台第二条批注');
  assert(!homeView.view.recordText&&highlighted('QA第二条侧栏批注'),'调整阻挡目标的筛选并高亮正确记录');
  app.workspace.setActiveLeaf(noteLeaf,{focus:false});
  const sourceMark=await wait(()=>Array.from(noteLeaf.view.contentEl.querySelectorAll('.wb-note-ann-mark')).find(el=>el.textContent==='异步状态机'),'回到文章的第一条批注');
  sourceMark.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
  const jump=await wait(()=>document.querySelector('.wb-ann-popover.is-open .wb-ann-home'),'悬停预览直达工作台');
  await shot('annotation-to-home');
  assert(jump.textContent.includes('在工作台查看'),'预览提供工作台入口');
  jump.click();
  await wait(()=>highlighted('QA第一条文章批注'),'从预览跳到工作台第一条批注');
  assert(highlighted('QA第一条文章批注')&&!document.querySelector('.wb-ann-popover.is-open'),'定位到第一条批注并收起预览');
  app.workspace.setActiveLeaf(noteLeaf,{focus:false});
  await wait(()=>cardsBefore().length>=2,'回到文章后侧栏批注恢复');
  app.workspace.revealLeaf=async()=>{};
  await wait(()=>noteLeaf.view.contentEl.querySelector('.wb-note-ann-badge'),'文章角标就绪');
  noteLeaf.view.contentEl.querySelector('.wb-note-ann-badge').click();
  await wait(()=>sideLeaf.view.contentEl.querySelector('[data-wb-ann-card="1"].is-focused-ann'),'点击角标聚焦侧栏批注卡片');
  assert(!!sideLeaf.view.contentEl.querySelector('[data-wb-ann-card="1"].is-focused-ann'),'点击角标高亮聚焦侧栏对应批注卡片');

  cardsBefore()[0].querySelector('.wb-sidebar-quote-ref').click();
  await wait(()=>app.workspace.getActiveFile()?.path===notePath&&noteLeaf.view.contentEl.querySelector('.wb-note-ann-pulse'),'点击侧栏引文跳回原文并触发脉冲高亮');
  assert(!!noteLeaf.view.contentEl.querySelector('.wb-note-ann-pulse'),'侧栏引文回跳触发脉冲高亮');

  let home=app.workspace.getLeavesOfType('daily-workbench')[0];
  if(!home){home=app.workspace.getLeaf('tab');await home.setViewState({type:'daily-workbench',active:false});}
  await home.loadIfDeferred();
  app.workspace.setActiveLeaf(home,{focus:false});
  home.view.recordRange='today';home.view.recordText='';
  await home.view.render();
  const homeRecord=await wait(()=>Array.from(home.view.contentEl.querySelectorAll('.wb-record')).find(el=>el.textContent.includes('QA第一条文章批注')),'工作台记录流显示文章批注');
  assert(!!homeRecord.querySelector('.wb-record-noteref')&&!homeRecord.textContent.includes('原记录已删除'),'工作台记录显示文章来源徽章且不误报原记录已删除');

  const beforeHomeDelete=await read(todayPath);
  homeRecord.querySelector('.wb-record-menu').click();
  const removeItem=await wait(()=>Array.from(document.querySelectorAll('.menu-item')).find(item=>item.textContent.trim()==='删除批注'),'工作台批注删除入口');
  removeItem.click();
  const homeDialog=await wait(deleting,'工作台核对删除内容');
  assert(homeDialog.textContent.includes('QA第一条文章批注')&&!homeDialog.textContent.includes('QA第二条侧栏批注'),'工作台确认框只展示当前批注');
  findButton(homeDialog,'确认删除').click();
  await wait(async()=>!deleting()&&!(await read(todayPath)).includes('QA第一条文章批注'),'工作台删除批注');
  const restore=await wait(()=>home.view.containerEl.querySelector('.wb-toast-undo'),'工作台删除后可撤销');
  restore.click();
  await wait(async()=>(await read(todayPath))===beforeHomeDelete,'工作台撤销恢复正本');
  assert((await read(notePath))===initialArticle,'工作台删除和撤销不改原文章');
  const restoredRow=await wait(()=>Array.from(home.view.contentEl.querySelectorAll('.wb-record')).find(el=>el.textContent.includes('QA第一条文章批注')&&el.querySelector('.wb-record-noteref')),'工作台恢复批注');
  restoredRow.querySelector('.wb-record-noteref').click();
  await wait(()=>app.workspace.getActiveFile()?.path===notePath,'点击工作台文章来源徽章跳回原文');
  assert(app.workspace.getActiveFile()?.path===notePath,'工作台文章来源徽章成功跳回原文');

  p.settings.reviewVaultFolders=['Notes'];
  await p.save();
  app.workspace.setActiveLeaf(home,{focus:false});
  await home.view.render();
  home.view.contentEl.querySelector('[data-wb-focus="records-review"]').click();
  await wait(()=>document.querySelector('[data-wb-focus="review-mode-highlights"]'),'回顾弹窗打开');
  document.querySelector('[data-wb-focus="review-mode-highlights"]').click();
  await wait(()=>document.querySelector('.wb-highlight-annotate-btn'),'高亮卡片出现批注按钮');
  document.querySelector('.wb-highlight-annotate-btn').click();
  await wait(()=>document.querySelector('.wb-note-annotate-modal .wb-note-quote-preview'),'从高亮卡片打开文章批注弹窗');
  assert(document.querySelector('.wb-note-annotate-modal')?.textContent.includes('高亮摘录'),'高亮卡片打开批注弹窗标注高亮摘录来源');
  const highlightQuote=document.querySelector('.wb-note-quote-preview').textContent;
  const beforeHighlight=await read(todayPath);
  assert(saveBtn()?.disabled===false,'高亮批注可直接保存引文');
  saveBtn().click();
  await wait(async()=>{const t=await read(todayPath);return t!==beforeHighlight&&t.includes('> '+highlightQuote.split('\n')[0]);},'仅含引文的高亮批注写入今日日记');
  await wait(()=>!document.querySelector('.wb-note-annotate-modal'),'高亮批注保存后关闭弹窗');
  assert((await read(notePath))===initialArticle,'高亮联动批注后原文章仍零改动');

  document.querySelector('.wb-record-review').closest('.modal-container').querySelector('.modal-close-button,.modal-header-button').click();
  await wait(()=>!document.querySelector('.wb-record-review'),'回顾弹窗关闭后再检查原文');
  app.workspace.setActiveLeaf(noteLeaf,{focus:true});
  p.settings.noteAnnotationDecorations=false;
  await p.save();
  p.refreshNoteAnnotations();
  await wait(()=>noteLeaf.view.contentEl.querySelectorAll('.wb-note-ann-mark').length===0,'关闭开关后隐藏文章内虚拟下划线');
  assert(noteLeaf.view.contentEl.querySelectorAll('.wb-note-ann-mark').length===0,'关闭开关后文章内虚拟下划线清零');
  p.settings.noteAnnotationDecorations=true;
  await p.save();
  p.refreshNoteAnnotations();
  await wait(()=>noteLeaf.view.contentEl.querySelectorAll('.wb-note-ann-mark').length>0,'重新开启开关后恢复虚拟下划线');
  assert(noteLeaf.view.contentEl.querySelectorAll('.wb-note-ann-mark').length>0,'重新开启开关后恢复虚拟下划线');

  const sideSubmit=()=>sideLeaf.view.contentEl.querySelector('[data-wb-focus="sidebar-submit"]');
  assert(sideSubmit()?.disabled===true,'侧栏无引文和正文时不能提交普通记录');
  const quoteOnly='第一句核心原理描述';
  const idx3=initialArticle.indexOf(quoteOnly);
  noteLeaf.view.editor.setSelection(noteLeaf.view.editor.offsetToPos(idx3),noteLeaf.view.editor.offsetToPos(idx3+quoteOnly.length));
  app.commands.executeCommandById('daily-workbench:annotate-selection');
  await wait(()=>sideLeaf.view.contentEl.querySelector('.wb-sidebar-quote')?.textContent.includes(quoteOnly),'侧栏带入待保存引文');
  await wait(()=>sideSubmit()?.disabled===false,'有引文时侧栏正文可留空');
  sideSubmit().click();
  const quoteOnlyCard=await wait(()=>cardsBefore().find(el=>el.querySelector('.wb-sidebar-quote-ref-text')?.textContent===quoteOnly),'无正文批注在侧栏历史中显示');
  assert(!quoteOnlyCard.querySelector('.wb-sidebar-history-text'),'侧栏只展示该批注的引文');
  const quoteOnlyDaily=await read(todayPath);
  assert(quoteOnlyDaily.split('\n').includes('> '+quoteOnly),'侧栏无正文批注写入今日日记');

  quoteOnlyCard.querySelector('.wb-ann-delete').click();
  const quoteDialog=await wait(deleting,'侧栏删除无正文的批注');
  assert(quoteDialog.textContent.includes(quoteOnly)&&!quoteDialog.textContent.includes('QA第一条'),'侧栏只确认所选引文');
  findButton(quoteDialog,'确认删除').click();
  await wait(()=>!cardsBefore().some(card=>card.querySelector('.wb-sidebar-quote-ref-text')?.textContent===quoteOnly),'侧栏删除后刷新');
  assert((await read(todayPath)).includes('QA第二条侧栏批注')&&(await read(notePath))===initialArticle,'侧栏删除保留其他记录');
  await undoChange('已删除批注',quoteOnlyDaily);
  await wait(()=>cardsBefore().some(card=>card.querySelector('.wb-sidebar-quote-ref-text')?.textContent===quoteOnly),'侧栏恢复已撤销的引文');
  noteLeaf.view.editor.setSelection(noteLeaf.view.editor.offsetToPos(idx3),noteLeaf.view.editor.offsetToPos(idx3+quoteOnly.length));
  app.commands.executeCommandById('daily-workbench:annotate-selection');
  await wait(()=>sideLeaf.view.contentEl.querySelector('.wb-sidebar-quote')?.textContent.includes(quoteOnly),'再次选中同一段');
  typeInto(sideLeaf.view.contentEl.querySelector('.wb-record-input'),'同段第二条想法');
  sideSubmit().click();
  await wait(()=>cardsBefore().some(card=>card.textContent.includes('同段第二条想法')),'同段第二条写入');
  const groupedDaily=await read(todayPath);
  await noteLeaf.setViewState({type:'markdown',state:{file:notePath,mode:'preview'}});
  const groupBadge=()=>Array.from(noteLeaf.view.contentEl.querySelectorAll('.markdown-preview-view .wb-note-ann-badge')).find(b=>b.textContent==='2'&&b.getClientRects().length);
  let grouped;
  const pop=await wait(()=>{
   const current=groupBadge();
   if(!current)return;
   if(current!==grouped){
    grouped=current;
    current.dispatchEvent(new MouseEvent('mouseenter'));
    return;
   }
   const card=document.querySelector('.wb-ann-popover.is-open');
   return card?.querySelectorAll('.wb-ann-popover-item').length===2?card:null;
  },'同一段两条批注的角标和预览卡');
  grouped.click();
  assert(pop.classList.contains('is-open'),'点击已悬停的合并角标仍可选择批注');
  const entries=Array.from(pop.querySelectorAll('.wb-ann-popover-item'));
  assert(entries.length===2&&entries.every(item=>item.querySelector('.wb-ann-delete')),'同段多条可分别删除');
  await shot('annotation-group');
  entries.find(item=>item.textContent.includes('同段第二条想法')).querySelector('.wb-ann-delete').click();
  findButton(await wait(deleting,'选择同段中的第二条'),'确认删除').click();
  await wait(async()=>!deleting()&&!(await read(todayPath)).includes('同段第二条想法')&&!grouped.isConnected,'同段删除后角标刷新');
  const oneLeft=await read(todayPath);
  assert(oneLeft.includes('> '+quoteOnly+'\n')&&oneLeft.includes('QA第一条文章批注')&&(await read(notePath))===initialArticle,'阅读模式保留同段另一条引文和其他批注');
  await undoChange('已删除批注',groupedDaily);
  await wait(()=>Array.from(noteLeaf.view.contentEl.querySelectorAll('.markdown-preview-view .wb-note-ann-badge')).some(b=>b.textContent==='2'),'撤销恢复合并角标');
  assert((await read(todayPath))===groupedDaily&&(await read(notePath))===initialArticle,'撤销精确恢复日记和阅读模式');
  return {passed:results.length,results};
 }finally{
  app.workspace.revealLeaf=reveal;
  document.querySelectorAll('.modal-close-button').forEach(btn=>btn.click());
  noteLeaf?.detach();
  sideLeaf?.detach();
  for(const l of app.workspace.getLeavesOfType('daily-workbench-record'))l.detach();
  if(noteBackup===null){const f=app.vault.getAbstractFileByPath(notePath);if(f)await app.vault.delete(f);}
  else await write(notePath,noteBackup);
  if(todayBackup===null){const f=app.vault.getAbstractFileByPath(todayPath);if(f)await app.vault.delete(f);}
  else await write(todayPath,todayBackup);
  p.settings=settings;
  await p.save();
  p.data.invalidate();
  p.records.resetIndex();
  await app.workspace.changeLayout(layout);
 }
})().catch(error=>({error:error.message,stack:error.stack}))

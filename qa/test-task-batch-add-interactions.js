(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,results,assert,wait,read,write,cleanup,click,type,key,home,definitions}=qa;
 const win=require('@electron/remote').getCurrentWindow();
 const wc=win.webContents;
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const settle=async()=>{for(let i=0;i<6;i++)await Promise.resolve();};
 const target=await p.workbench.preview();
 const today=qa.dateFrom(target.path);
 const tomorrow=qa.dateShift(today,1);
 const modal=()=>document.querySelector('.modal-container .modal-content.wb-batch-add');
 const ctl=name=>modal()?.querySelector('[data-wb-focus="'+name+'"]');
 const input=()=>ctl('batch-add-input');
 const previewText=()=>modal()?.querySelector('.wb-batch-preview')?.textContent||'';
 const statusEl=()=>modal()?.querySelector('.wb-form-status');
 const setSelect=(el,value)=>{el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));};
 const setDate=(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));};
 const gate=()=>modal()?.querySelector('.wb-modal-gate');
 const gateButton=label=>[...document.querySelectorAll('.modal-container .wb-modal .wb-modal-gate button')].find(button=>button.textContent.trim()===label);
 const trustedKey=(keyCode,modifiers=[])=>{wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers});};
 const trustedCtrlEnter=()=>{wc.sendInputEvent({type:'keyDown',keyCode:'Enter',modifiers:['control']});wc.sendInputEvent({type:'char',keyCode:'\r',modifiers:['control']});wc.sendInputEvent({type:'keyUp',keyCode:'Enter',modifiers:['control']});};
 const waitOpen=async()=>{await wait(()=>modal()&&input()&&modal().textContent.includes('写入：'),'批量添加弹窗打开并加载写入位置');};
 const draft='QA 交互甲\nQA 交互乙\nQA 交互丙';
 try{
  const seed=['## 记录','### 08:10:00','批量添加交互夹具','','## 工作台','### 工作','- [ ] QA 交互既有任务 <!-- wb:id=qa-batch-ui-seed -->','','### 学习','- [ ] QA 交互学习既有任务 <!-- wb:id=qa-batch-ui-study -->',''].join('\n');
  await write(target.path,seed);
  const view=await home();
  const {control}=definitions(view);
  const open=async()=>{await click(()=>control('quick-batch-add'),'打开批量添加任务');await waitOpen();};
  view.mode='dual';view.taskScope={scope:'list',list:'工作'};await view.render();
  await wait(()=>control('quick-batch-add'),'批量添加入口就绪');
  const before=await read(target.path);

  await open();
  assert(document.activeElement===input(),'桌面端打开后初始焦点落在大纲输入框');
  assert(ctl('batch-add-submit').disabled&&ctl('batch-add-submit').textContent==='添加任务'&&previewText().includes('实时预览'),'空大纲时提交禁用并显示空态提示');
  assert(!statusEl()?.childNodes.length&&!modal().querySelector('.wb-batch-preview-body')?.childNodes.length,'空态下状态与预览正文没有子节点');
  const options=[...ctl('batch-add-dest').querySelectorAll('option')].map(option=>option.value);
  assert(options.includes('工作')&&options.includes('学习')&&ctl('batch-add-dest').value==='工作','写入位置列出可见清单且默认为当前清单');

  type(input(),draft);
  await settle();
  assert(ctl('batch-add-submit').textContent==='添加 3 条任务'&&!ctl('batch-add-submit').disabled,'三行大纲统计 3 条并可提交');
  input().setSelectionRange(7,7);
  key(input(),'Tab');
  await settle();
  assert(input().value==='QA 交互甲\n  QA 交互乙\nQA 交互丙'&&input().selectionStart===9&&input().selectionEnd===9,'Tab 在行首缩进两格且光标随之后移');
  assert(previewText().includes('2 条根任务')&&previewText().includes('1 条子任务'),'缩进后预览实时更新层级');
  input().setSelectionRange(7,input().value.length);
  key(input(),'Tab');
  await settle();
  assert(input().value==='QA 交互甲\n    QA 交互乙\n  QA 交互丙'&&input().selectionStart===9&&input().selectionEnd===input().value.length,'多行选中时 Tab 每行整体缩进并保持选区');
  key(input(),'Tab',{shiftKey:true});
  await settle();
  assert(input().value==='QA 交互甲\n  QA 交互乙\nQA 交互丙'&&input().selectionStart===7&&input().selectionEnd===input().value.length,'Shift+Tab 每行回退两格并保持选区');
  key(input(),'Tab',{shiftKey:true});
  await settle();
  assert(input().value===draft&&input().selectionStart===7&&input().selectionEnd===input().value.length,'再次 Shift+Tab 回到原文并保持选区');
  key(input(),'Tab',{isComposing:true});
  await settle();
  assert(input().value===draft&&input().selectionStart===7,'输入法合成中 Tab 不改动大纲');
  key(input(),'Enter',{ctrlKey:true,isComposing:true});
  await settle();
  assert(!!modal()&&await read(target.path)===before,'输入法合成中 Ctrl+Enter 不提交');

  setSelect(ctl('batch-add-priority'),'high');
  await settle();
  assert([...modal().querySelectorAll('.wb-batch-preview-row')].every(row=>row.querySelector('.wb-batch-chip')?.textContent==='!高'),'默认优先级立即应用到全部根任务预览');
  setSelect(ctl('batch-add-state'),'doing');
  await settle();
  assert(modal().querySelectorAll('.wb-batch-preview-mark.is-doing').length===3,'默认初始状态切换为进行中');
  setDate(ctl('batch-add-due'),tomorrow);
  await settle();
  assert([...modal().querySelectorAll('.wb-batch-preview-row')].every(row=>row.textContent.includes('截止 ')),'默认截止日期立即显示');
  if(!ctl('batch-add-focus').checked)ctl('batch-add-focus').click();
  await settle();
  assert(modal().querySelectorAll('.wb-batch-chip.is-focus').length===3,'默认聚焦立即显示');
  type(input(),'QA 交互甲 #工作\nQA 交互乙\nQA 交互丙');
  await settle();
  assert(!previewText().includes('#工作'),'默认清单与单行清单一致时不显示清单标签');
  setSelect(ctl('batch-add-dest'),'学习');
  await settle();
  await wait(()=>modal().querySelector('.wb-batch-dest .wb-hint')?.textContent.includes('清单「学习」'),'切换写入清单后提示更新');
  assert(previewText().includes('#工作')&&modal().querySelectorAll('.wb-batch-chip.is-list').length===1,'切换默认清单后仅单行指定的清单显示标签');
  setSelect(ctl('batch-add-dest'),'工作');
  await settle();
  await wait(()=>modal().querySelector('.wb-batch-dest .wb-hint')?.textContent.includes('清单「工作」'),'切回写入清单');
  assert(!previewText().includes('#工作'),'切回后不再显示清单标签');
  const preview=p.workbench.preview;
  let release;
  const delayed=new Promise(resolve=>{release=resolve;});
  let pending=true;
  p.workbench.preview=async function(...args){
   if(!pending)return preview.apply(this,args);
   pending=false;
   await delayed;
   throw Error('QA 已过期的位置');
  };
  try{
   setSelect(ctl('batch-add-dest'),'学习');
   await wait(()=>!pending,'第一次位置请求挂起');
   setSelect(ctl('batch-add-dest'),'工作');
   await settle();
   await wait(()=>!ctl('batch-add-submit').disabled&&modal().querySelector('.wb-batch-dest .wb-hint').textContent.includes('清单「工作」'),'第二次位置请求就绪');
   release();
   await settle();
   assert(!ctl('batch-add-submit').disabled&&modal().querySelector('.wb-batch-dest .wb-hint').textContent.includes('清单「工作」')&&await read(target.path)===before,'旧位置失败晚到时不覆盖新位置或触发写入');
  }finally{release();p.workbench.preview=preview;}
  type(input(),draft);
  await settle();

  [...modal().querySelectorAll('.wb-modal-actions button')].find(button=>button.textContent.trim()==='取消').click();
  await settle();
  await wait(gate,'有内容时点取消弹出放弃确认');
  assert(modal().querySelector('.wb-gate-text')?.textContent==='放弃未保存的批量任务？'&&document.activeElement===gateButton('继续编辑'),'确认条文案正确且焦点在继续编辑');
  gateButton('继续编辑').click();
  await settle();
  await wait(()=>!gate(),'继续编辑关闭确认条');
  assert(document.activeElement===input()&&input().value===draft,'继续编辑后焦点回输入框且大纲保留');
  [...modal().querySelectorAll('.wb-modal-actions button')].find(button=>button.textContent.trim()==='取消').click();
  await settle();
  await wait(gate,'再次点取消弹出确认');
  gateButton('放弃修改').click();
  await settle();
  await wait(()=>!modal(),'放弃修改关闭弹窗');
  assert(await read(target.path)===before,'放弃修改不写入任何内容');

  await open();
  type(input(),draft);
  await settle();
  modal().closest('.modal-container').querySelector('.modal-close-button,.modal-header-button').click();
  await settle();
  await wait(gate,'有内容时点关闭按钮弹出确认');
  gateButton('放弃修改').click();
  await settle();
  await wait(()=>!modal(),'放弃后关闭弹窗');
  assert(await read(target.path)===before,'关闭按钮放弃后未写入');

  await open();
  type(input(),draft);
  await settle();
  trustedKey('Escape');
  await wait(gate,'有内容时按 Esc 弹出放弃确认条');
  assert(modal().querySelector('.wb-gate-text')?.textContent==='放弃未保存的批量任务？'&&document.activeElement===gateButton('继续编辑'),'Esc 确认条文案正确且焦点落在继续编辑');
  trustedKey('Escape');
  await wait(()=>!gate(),'再次按 Esc 关闭确认条');
  assert(!!modal()&&document.activeElement===input()&&input().value===draft,'再次按 Esc 焦点回到大纲输入框且内容保留');
  type(input(),'');
  await settle();
  trustedKey('Escape');
  await wait(()=>!modal(),'无内容时 Esc 关闭弹窗');

  await click(()=>view.contentEl.querySelector('.wb-quick-full'),'打开添加任务弹窗验证 Esc 确认');
  const addModal=()=>document.querySelector('.modal-container .modal-content.wb-modal:not(.wb-batch-add)');
  const addTitle=()=>addModal()?.querySelector('input[aria-label="名称"]');
  await wait(()=>addModal()&&addTitle()&&addModal().textContent.includes('写入：'),'添加任务弹窗打开并就绪');
  assert(document.activeElement===addTitle(),'桌面端打开添加任务后初始焦点落在名称输入框');
  type(addTitle(),'QA 单条 Esc 草稿');
  await settle();
  trustedKey('Escape');
  await wait(()=>addModal()?.querySelector('.wb-modal-gate'),'添加任务有内容按 Esc 弹出放弃确认条');
  assert(document.activeElement===gateButton('继续编辑'),'添加任务 Esc 确认条焦点在继续编辑');
  trustedKey('Escape');
  await wait(()=>!addModal()?.querySelector('.wb-modal-gate'),'添加任务再次按 Esc 关闭确认条');
  assert(!!addModal()&&document.activeElement===addTitle()&&addTitle().value==='QA 单条 Esc 草稿','添加任务再次按 Esc 焦点回名称框且内容保留');
  type(addTitle(),'');
  await settle();
  trustedKey('Escape');
  await wait(()=>!addModal(),'添加任务无内容按 Esc 关闭弹窗');

  await open();
  type(input(),draft);
  await settle();
  type(control('quick-add'),'QA 未提交草稿 @明天');
  await settle();
  input().focus();
  const originalAddTrees=p.workbench.addTrees;
  let failures=0;
  p.workbench.addTrees=async()=>{failures++;throw new Error('QA 模拟写入失败');};
  try{
   await click(()=>ctl('batch-add-submit'),'提交时模拟写入失败');
   await wait(()=>statusEl()?.textContent.includes('QA 模拟写入失败。输入已保留。'),'写入失败显示提示');
   assert(!!modal()&&input().value===draft&&!ctl('batch-add-submit').disabled&&!input().disabled,'写入失败后弹窗保留、输入保留且控件恢复可用');
   await click(()=>modal().querySelector('.wb-batch-dest .wb-text-button'),'失败后刷新写入位置');
   await wait(()=>statusEl()?.textContent==='','刷新写入位置清除错误提示');
   assert(statusEl().childNodes.length===0&&modal().querySelector('.wb-batch-dest .wb-hint').textContent.includes('写入：'),'状态提示清空为无子节点且写入位置恢复显示');
  }finally{
   p.workbench.addTrees=originalAddTrees;
  }
  assert(failures===1,'写入失败只调用一次写入');
  trustedCtrlEnter();
  await wait(()=>!modal(),'恢复后 Ctrl+Enter 提交关闭弹窗');
  const written=await wait(async()=>{const text=await read(target.path);return text.includes('QA 交互甲')&&text.includes('QA 交互乙')?text:null;},'批量任务写入日记');
  assert(written.split('QA 交互甲').length-1===1&&written.split('QA 交互乙').length-1===1&&written.split('QA 交互丙').length-1===1,'每个任务只写入一次');
  assert(written.includes('- [ ] QA 交互甲')&&written.includes('- [ ] QA 交互乙')&&written.includes('- [ ] QA 交互丙')&&written.includes('### 工作'),'三条任务以根任务写入当前清单');
  assert(control('quick-add')?.value==='QA 未提交草稿 @明天'&&!modal(),'弹窗关闭后另一栏未提交的快速添加草稿保持');

  await open();
  type(input(),'QA 连按甲');
  await settle();
  trustedCtrlEnter();trustedCtrlEnter();
  await wait(()=>!modal(),'连按 Ctrl+Enter 后弹窗关闭');
  const rapid=await wait(async()=>{const text=await read(target.path);return text.includes('QA 连按甲')?text:null;},'连按提交写入');
  await sleep(400);
  assert(rapid.split('QA 连按甲').length-1===1&&(await read(target.path)).split('QA 连按甲').length-1===1,'快速连按 Ctrl+Enter 只写入一批');
  const undo=view.containerEl.querySelector('.wb-toast-undo');
  assert(!!undo,'批量添加后出现撤销按钮');
  undo.click();
  await settle();
  await wait(async()=>await read(target.path)===written,'撤销连按批次后日记恢复');

  const access=window.qaHomeAccess?.summary();
  if(access){
   assert(access.blocked===0,'没有禁止访问');
   assert(access.broadEnumeration===0,'没有全库枚举');
  }
  return {passed:results.length,results,access};
 }finally{
  try{for(let i=0;i<4&&modal();i++){const abandon=gateButton('放弃修改');if(abandon)abandon.click();else modal()?.closest('.modal-container')?.querySelector('.modal-close-button,.modal-header-button')?.click();await sleep(220);}}catch{}
  await settle();
  await cleanup();
 }
})().catch(error=>({error:error.message,stack:error.stack}));

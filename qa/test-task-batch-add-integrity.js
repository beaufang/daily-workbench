(async()=>{
  const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
  const {plugin:p,results,assert,wait,read,write,cleanup,click,type,home,definitions}=qa;
  const win=require('@electron/remote').getCurrentWindow();
  const wc=win.webContents;
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const settle=async()=>{for(let i=0;i<6;i++)await Promise.resolve();};
  const target=await p.workbench.preview();
  const modal=()=>document.querySelector('.modal-container .modal-content.wb-batch-add');
  const ctl=name=>modal()?.querySelector('[data-wb-focus="'+name+'"]');
  const input=()=>ctl('batch-add-input');
  const gateButton=label=>[...document.querySelectorAll('.modal-container .wb-modal .wb-modal-gate button')].find(button=>button.textContent.trim()===label);
  const trustedCtrlEnter=()=>{wc.sendInputEvent({type:'keyDown',keyCode:'Enter',modifiers:['control']});wc.sendInputEvent({type:'char',keyCode:'\r',modifiers:['control']});wc.sendInputEvent({type:'keyUp',keyCode:'Enter',modifiers:['control']});};
  const waitOpen=async()=>{await wait(()=>modal()&&input()&&modal().textContent.includes('写入：'),'批量添加弹窗打开并加载写入位置');};
  const file=()=>app.vault.getAbstractFileByPath(target.path);
  const externalEdit=async(text,label)=>{await app.vault.modify(file(),text);await wait(async()=>await read(target.path)===text,label);};
  const diffLines=(before,after)=>{
    const kept=before.split('\n');
    const added=[];
    let index=0;
    for(const line of after.split('\n')){if(index<kept.length&&line===kept[index])index++;else added.push(line);}
    return {keptAll:index===kept.length,added};
  };
  const ids=text=>[...text.matchAll(/wb:id=([A-Za-z0-9_-]+)/g)].map(match=>match[1]);
  const check=(ok,label,detail)=>assert(ok,ok?label:label+'：'+JSON.stringify(detail));
  let view;
  let reloaded=false;
  const pristine=await read(target.path);
  try{
    const seed=['## 记录','### 08:10:00','批量添加完整性夹具','','## 工作台','### 工作','- [ ] QA 完整性既有任务 <!-- wb:id=qa-batch-integrity-seed -->','','### 学习','- [ ] QA 完整性学习既有任务 <!-- wb:id=qa-batch-integrity-study -->',''].join('\n');
    await write(target.path,seed);
    view=await home();
    const {control}=definitions(view);
    const open=async()=>{await click(()=>control('quick-batch-add'),'打开批量添加任务');await waitOpen();};
    const toastText=()=>view.containerEl.querySelector('.wb-toast')?.textContent||'';
    const undoButton=()=>view.containerEl.querySelector('.wb-toast-undo');
    view.mode='dual';view.taskScope={scope:'list',list:'工作'};await view.render();
    for(let i=0;i<160&&!control('quick-batch-add');i++)await sleep(50);
    check(!!control('quick-batch-add'),'批量添加入口就绪',{narrowLayout:!!view.contentEl.querySelector('.wb-narrow-switch'),mode:view.mode,scope:view.taskScope,width:view.contentEl.clientWidth});

    await open();
    type(input(),'QA 外部甲\nQA 外部乙');
    await wait(()=>!ctl('batch-add-submit').disabled,'大纲与写入位置就绪');
    const beforeSubmit=await read(target.path);
    const external=beforeSubmit
      .replace('批量添加完整性夹具','批量添加完整性夹具\n\n> QA 外部编辑器追加的引文')
      .replace('- [ ] QA 完整性既有任务 <!-- wb:id=qa-batch-integrity-seed -->','- [ ] QA 完整性既有任务 [due:: 2027-01-05] <!-- wb:id=qa-batch-integrity-seed -->');
    assert(external!==beforeSubmit&&external.includes('QA 外部编辑器追加的引文')&&external.includes('[due:: 2027-01-05]'),'外部修改夹具命中引文与第三方标记两处');
    await externalEdit(external,'外部修改落盘');
    assert(await read(target.path)===external&&!!modal()&&!ctl('batch-add-submit').disabled,'外部修改落盘后弹窗仍可提交');
    await click(()=>ctl('batch-add-submit'),'外部修改后提交');
    await wait(()=>!modal(),'外部修改后提交关闭弹窗');
    const merged=await wait(async()=>{const text=await read(target.path);return text.includes('QA 外部甲')&&text.includes('QA 外部乙')?text:null;},'外部修改后批量任务写入');
    const first=diffLines(external,merged);
    assert(first.keptAll,'提交前的外部引文与带第三方标记的既有任务行逐行原样保留');
    check(first.added.length===2&&first.added.every(line=>/^- \[ \] QA 外部[甲乙] <!-- wb:created=[^>]+ --> <!-- wb:id=[A-Za-z0-9_-]+ --> ➕ \d{4}-\d{2}-\d{2}$/.test(line)),'相对外部修改后的正文只新增两条批量任务',first.added);
    const mergedIds=ids(merged);
    assert(new Set(mergedIds).size===mergedIds.length&&mergedIds.length===ids(external).length+2,'写入后的任务 ID 唯一且只多出两个');
    const fresh=await p.workbench.snapshot(true);
    const added=fresh.items.filter(item=>/^QA 外部[甲乙]$/.test(item.title));
    assert(added.length===2&&added.every(item=>item.list==='工作'&&item.depth===1&&item.state==='pending'),'索引把两条新任务识别为工作清单的根任务');
    const seeded=fresh.byId.get('qa-batch-integrity-seed');
    assert(!!seeded&&!seeded.problem&&fresh.byId.get('qa-batch-integrity-study'),'带第三方标记的既有任务仍可解析，其他清单不受影响');
    const closed=await read(target.path);
    trustedCtrlEnter();
    await sleep(300);
    assert(!modal()&&await read(target.path)===closed,'弹窗关闭后 Ctrl+Enter 不再打开弹窗或写入');

    await open();
    type(input(),'QA 冲突甲');
    await wait(()=>!ctl('batch-add-submit').disabled,'冲突批次可提交');
    await click(()=>ctl('batch-add-submit'),'提交冲突批次');
    await wait(()=>!modal(),'冲突批次关闭弹窗');
    const written=await wait(async()=>{const text=await read(target.path);return text.includes('QA 冲突甲')?text:null;},'冲突批次写入');
    const pendingUndo=await wait(undoButton,'冲突批次撤销按钮出现');
    const withExternal=written+'\nQA 撤销前外部追加的一行\n';
    await externalEdit(withExternal,'撤销前外部追加落盘');
    pendingUndo.click();
    await settle();
    await wait(()=>toastText().includes('无法自动撤销'),'撤销被拒并给出提示');
    assert(await read(target.path)===withExternal,'撤销被拒时日记原样保留，外部追加与批量任务都未被覆盖');
    assert(!undoButton(),'撤销被拒后错误提示不再附带撤销按钮');

    await open();
    type(input(),'QA 对照甲');
    await wait(()=>!ctl('batch-add-submit').disabled,'对照批次可提交');
    const beforeControl=await read(target.path);
    await click(()=>ctl('batch-add-submit'),'提交对照批次');
    await wait(()=>!modal(),'对照批次关闭弹窗');
    await wait(async()=>(await read(target.path)).includes('QA 对照甲'),'对照批次写入');
    (await wait(undoButton,'对照批次撤销按钮出现')).click();
    await wait(async()=>await read(target.path)===beforeControl,'无冲突时撤销逐字节恢复');
    assert(await read(target.path)===beforeControl,'无冲突时撤销后日记与写入前逐字节一致');

    const beforeReload=await read(target.path);
    const expected=(await p.workbench.snapshot(true)).items.filter(item=>/^QA (外部|冲突)/.test(item.title));
    assert(expected.length===3,'重载前索引识别出外部写入与冲突批次共三条任务');
    await app.plugins.disablePlugin('daily-workbench');
    await app.plugins.enablePlugin('daily-workbench');
    reloaded=true;
    await sleep(300);
    const p2=app.plugins.plugins['daily-workbench'];
    assert(!!p2?.workbench,'插件重新启用后工作台服务可用');
    assert(await read(target.path)===beforeReload,'插件重载不改写日记');
    const reloadedSnap=await p2.workbench.snapshot(true);
    for(const item of expected){
      const found=reloadedSnap.byId.get(item.id);
      assert(!!found&&found.title===item.title&&found.list===item.list&&found.depth===item.depth&&found.parentId===item.parentId&&found.priority===item.priority&&found.state===item.state,'重载后「'+item.title+'」的 ID、层级、清单与属性一致');
    }
    const reloadedIds=reloadedSnap.items.filter(item=>item.list==='工作').map(item=>item.id);
    const workSection=beforeReload.split('### 工作\n')[1]?.split('\n### ')[0]??'';
    const fileIds=ids(workSection);
    check(new Set(reloadedIds).size===reloadedIds.length&&fileIds.every(id=>reloadedIds.includes(id)),'重载后今日正本「工作」小节的任务 ID 全部进入索引且没有重复',{reloadedIds,fileIds});
    assert(expected.every(item=>fileIds.filter(id=>id===item.id).length===1),'每条批量任务在正本「工作」小节只出现一次');
    view=await home();
    view.mode='dual';view.taskScope={scope:'list',list:'工作'};await view.render();
    await wait(()=>view.containerEl.querySelector('.wb-item[data-wb-id="'+expected[0].id+'"]'),'重载后批量任务行可见');
    assert(expected.every(item=>!!view.containerEl.querySelector('.wb-item[data-wb-id="'+item.id+'"]')),'重载后三条批量任务按稳定 ID 渲染为任务行');

    const access=window.qaHomeAccess?.summary();
    if(access){
      assert(access.blocked===0,'没有禁止访问');
      assert(access.broadEnumeration===0,'没有全库枚举');
    }
    return {passed:results.length,results,access};
  }finally{
    try{for(let i=0;i<4&&modal();i++){const abandon=gateButton('放弃修改');if(abandon)abandon.click();else modal()?.closest('.modal-container')?.querySelector('.modal-close-button,.modal-header-button')?.click();await sleep(220);}}catch{}
    await settle();
    if(reloaded){
      const current=app.plugins.plugins['daily-workbench'];
      if(pristine===null){if(file())await app.vault.delete(file()).catch(()=>{});}
      else if(file())await app.vault.modify(file(),pristine).catch(()=>{});
      if(current?.data){current.data.invalidate(target.path);current.workbench.markDirty(target.path);}
      const leaf=app.workspace.getLeavesOfType('daily-workbench')[0];
      if(leaf)await leaf.view.render().catch(()=>{});
    }else await cleanup();
  }
})().catch(error=>({error:error.message,stack:error.stack}));

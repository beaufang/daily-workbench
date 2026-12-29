(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const fs=require('fs'),path=require('path');
 const win=require('@electron/remote').getCurrentWindow();
 const bounds=win.getBounds(),maximized=win.isMaximized();
 win.webContents.sendInputEvent({type:'mouseMove',x:2,y:2});
 const dark=document.body.classList.contains('theme-dark');
 const {plugin:p,assert,wait,write,cleanup,click,type}=qa;
 const target=await p.capture.preview('daily');
 const today=qa.dateFrom(target.path);
 const home=await qa.home();
 const {root,q,control}=qa.definitions(home);
 const pictures=[];
 const capture=async name=>{
  await new Promise(resolve=>setTimeout(resolve,260));
  const rect=root.getBoundingClientRect();
  const image=await win.webContents.capturePage({x:Math.ceil(rect.x),y:Math.ceil(rect.y),width:Math.floor(rect.width)-2,height:Math.floor(rect.height)-2});
  assert(!image.isEmpty(),'截图可读 '+name);
  const file=path.join(globalThis.qaCaptureRoot,name+'.png');
  fs.writeFileSync(file,image.toPNG());
  pictures.push(file);
 };
 const theme=nextDark=>{
  document.body.classList.toggle('theme-dark',nextDark);
  document.body.classList.toggle('theme-light',!nextDark);
 };
 const size=(width,height)=>win.setBounds({...bounds,width,height});
  const noOverflow=()=>{
   const nodes=[root,...root.querySelectorAll('.wb-page,.wb-col-records,.wb-col-tasks')];
   return nodes.every(el=>[...el.querySelectorAll('*')].every(n=>{
    if(!n.getClientRects().length)return true;
    const cs=getComputedStyle(n);
    if(cs.position==='absolute'||cs.position==='fixed'||n.closest('.wb-kanban-wrap'))return true;
    return n.getBoundingClientRect().right<=el.getBoundingClientRect().right+2;
   }));
  };
 try{
  const oldDay=qa.dateShift(today,-45);
  const oldPath=qa.dailyPath(oldDay);
  const tick=String.fromCharCode(96),fence=tick.repeat(3);
  await write(oldPath,['## 记录','### 10:15:00','关于 **Agent 独立判断权** 的思考 #架构','','- 用户拥有最终决策权','- 保留关键上下文','','### 14:20:00',fence+'markdown','skill: 语音-快递员故障申报',fence,'','结合历史案例核对回滚步骤。 #复盘',''].join('\n'));
  await write(target.path,'## 记录\n### 08:03:12\n发布演练前核对恢复脚本，保留验收结论。 #发布\n\n## 工作台\n### 工作\n- [/] 在演练环境执行回滚 📅 '+today+' <!-- wb:id=qa-evolve-visual -->\n  > 来源：[['+today+'#08:03:12|'+today+' 08:03]]\n');
  if(maximized)win.unmaximize();
  size(1400,900);theme(false);
  home.mode='dual';home.recordText='';home.recordRange='all';home.taskScope={scope:'smart',smart:'focus'};
  await home.render();
  await wait(()=>q('.wb-col-records')&&q('.wb-col-tasks')&&control('pulse-completed')?.getClientRects().length,'宽窗双栏');
  await click(()=>control('title-qa-evolve-visual'),'打开任务详情');
  await wait(()=>q('.wb-related-record'),'显示来源引用');
  assert(noOverflow(),'浅色宽窗无横向溢出');
  await capture('evolution-light-related');
  await click(()=>control('detail-close'),'关闭任务详情');
  await click(()=>control('daily-review'),'打开今日收口');
  await wait(()=>document.querySelector('.wb-daily-review .wb-review-section'),'收口三段');
  await capture('evolution-light-review');
  theme(true);
  await capture('evolution-dark-daily-review');
  document.querySelector('.wb-daily-review').closest('.modal').querySelector('.modal-close-button,.modal-header-button').click();
  await wait(()=>!document.querySelector('.wb-daily-review'),'收口关闭');

  await click(()=>control('records-review'),'打开回顾');
  const randomBtn=await wait(()=>Array.from(document.querySelectorAll('.wb-record-review button')).find(el=>el.textContent.trim()==='随机漫步'),'随机漫步按钮');
  randomBtn.click();
  await wait(()=>document.querySelector('.wb-record-review .wb-review-card'),'回顾卡片');
  await capture('evolution-dark-record-review');
  document.querySelector('.wb-record-review').closest('.modal').querySelector('.modal-close-button,.modal-header-button').click();
  await wait(()=>!document.querySelector('.wb-record-review'),'回顾关闭');

  theme(false);
  await click(()=>control('records-topics'),'打开主题浮层');
  await wait(()=>document.querySelector('.wb-topics-popup'),'主题浮层');
  await capture('evolution-light-topics');
  theme(true);
  await capture('evolution-dark-topics');
  await click(()=>control('records-topics'),'关闭主题浮层');
  await wait(()=>!document.querySelector('.wb-topics-popup'),'主题浮层关闭');

  theme(true);size(800,820);
  await wait(()=>q('.wb-narrow-switch'),'窄窗双栏切换');
  assert(!control('pulse-completed').getClientRects().length,'今日脉搏遵循窄窗隐藏阈值');
  await click(()=>control('narrow-tasks'),'窄窗切到任务');
  await wait(()=>control('quick-add'),'窄窗快速添加入口');
  const input=control('quick-add');
  type(input,'发出演练通知 #工作 @明天 *');
  assert(q('.wb-quick-preview')?.textContent.includes('聚焦'),'窄窗显示快捷语法预览');
  assert(noOverflow(),'深色窄窗无横向溢出');
  assert(document.activeElement===input,'窄窗输入保持焦点');
  await capture('evolution-dark-narrow-quick');
  type(input,'');
  size(1400,900);
  home.mode='tasks';await home.render();
  await click(()=>control('smart-board'),'看板');
  await click(()=>control('board-group-due'),'按排期');
  await wait(()=>q('.wb-kanban-wrap[data-wb-board-group="due"]'),'排期看板');
  assert(noOverflow(),'日期看板在自己的区域横向滚动');
  await capture('evolution-dark-schedule');
 }finally{
  theme(dark);win.setBounds(bounds);
  if(maximized)win.maximize();
  await cleanup();
 }
 return {passed:qa.results.length,results:qa.results,pictures};
})().catch(error=>({error:error.message,stack:error.stack}))

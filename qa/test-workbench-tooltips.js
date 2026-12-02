(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,wait,assert,write,cleanup}=qa;
 const win=require('@electron/remote').getCurrentWindow();
 const target=await p.capture.preview('daily');
 const neutralPoint=root=>{
  const rect=root.getBoundingClientRect();
  for(const row of [.9,.7,.5,.3])for(const column of [.2,.4,.6,.8]){
   const x=Math.round(rect.left+rect.width*column),y=Math.round(rect.top+rect.height*row);
   const target=document.elementFromPoint(x,y);
   if(root.contains(target)&&!target.closest('button,a,input,select,textarea,[role="button"],[title],[aria-label],[data-tooltip]'))return {x,y,target};
  }
  throw Error('未找到工作台内的空白悬停位置');
 };
 const moveAway=(neutral,previous)=>{
  const {x,y,target}=neutral;
  win.webContents.sendInputEvent({type:'mouseMove',x,y});
  if(!previous)return;
  const event={bubbles:true,clientX:x,clientY:y,relatedTarget:target,pointerType:'mouse'};
  previous.hit.dispatchEvent(new PointerEvent('pointerout',event));
  previous.hit.dispatchEvent(new MouseEvent('mouseout',event));
  for(let el=previous.hit;el&&!el.contains(target);el=el.parentElement){
   el.dispatchEvent(new PointerEvent('pointerleave',{...event,bubbles:false}));
   el.dispatchEvent(new MouseEvent('mouseleave',{...event,bubbles:false}));
  }
  target.dispatchEvent(new MouseEvent('mousemove',{...event,relatedTarget:previous.hit}));
 };
 let neutral,previous;
 const screenshot=globalThis.qaCaptureRoot+'/after-filters.png';
 const previewScreenshot=globalThis.qaCaptureRoot+'/after-task-preview.png';
 const tips=()=>Array.from(document.querySelectorAll('.tooltip')).filter(el=>el.getClientRects().length);
 const leave=async()=>{
  moveAway(neutral,previous);
  if(previous)await wait(()=>!tips().some(tip=>tip.textContent.trim()===previous.label),previous.label+' 的提示已收起');
 };
 const enter=(trigger,label)=>{
  const r=trigger.getBoundingClientRect();
  const point={x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};
  const hit=document.elementFromPoint(point.x,point.y);
  if(!trigger.contains(hit))throw Error(label+' 的悬停位置被遮挡');
  previous={hit,label};
  const event={bubbles:true,clientX:point.x,clientY:point.y,relatedTarget:neutral.target,pointerType:'mouse'};
  win.webContents.sendInputEvent({type:'mouseMove',...point});
  trigger.dispatchEvent(new PointerEvent('pointerover',event));
  trigger.dispatchEvent(new MouseEvent('mouseover',event));
  trigger.dispatchEvent(new MouseEvent('mouseenter',{...event,bubbles:false}));
  trigger.dispatchEvent(new MouseEvent('mousemove',event));
 };
 const hover=async(el,label)=>{
  await leave();
  const trigger=await wait(el,label);
  assert(!trigger.closest('[title]')&&!trigger.querySelector('[title]'),label+' 没有浏览器 title');
  enter(trigger,label);
  await wait(()=>{const shown=tips();return shown.length===1&&shown[0].textContent.trim()===label;},label+' 的唯一 Obsidian 提示已出现');
  assert(tips().length===1&&tips()[0].textContent.trim()===label,label+' 只显示一个 Obsidian 提示');
 };
 try{
  await write(target.path,'## 记录\n### 08:02:37\n阅读 [链接](https://example.invalid "链接自带说明")。\n\n## 工作台\n### 工作\n- [ ] QA 提示交互 <!-- wb:id=qa-tooltip -->\n  - [ ] QA 子任务提示 <!-- wb:id=qa-tooltip-step -->\n');
  const home=await qa.home();
  home.mode='dual';home.recordRange='all';home.recordText='';home.taskScope={scope:'smart',smart:'all'};
  await home.render();
  const {root,control,record}=qa.definitions(home);
  neutral=neutralPoint(root);
  await hover(()=>control('filters-toggle'),'筛选、状态与排序');
  const image=await win.webContents.capturePage();
  assert(!image.isEmpty(),'筛选提示截图可读');
  require('fs').writeFileSync(screenshot,image.toPNG());
  await hover(()=>control('shortcuts'),'快捷键总览（?）');
  await hover(()=>record('阅读')?.querySelector('span.wb-record-time'),'08:02:37');
  await leave();
  const detail=await wait(()=>control('title-qa-tooltip-step'),'子任务标题');
  const name=document.getElementById(detail.getAttribute('aria-labelledby'));
  assert(name?.textContent==='任务详情：QA 子任务提示'&&!detail.hasAttribute('aria-label'),'子任务标题保留可访问名称');
  const group=detail.closest('[role="group"]');
  const list=group?.parentElement.closest('[role="group"]');
  const groupName=el=>document.getElementById(el?.getAttribute('aria-labelledby'))?.textContent;
  assert(groupName(group)==='子任务'&&groupName(list)==='任务列表','任务列表与子任务分组保持可访问名称');
  enter(detail,'任务详情：QA 子任务提示');
  await wait(()=>root.querySelector('.wb-hover-card.is-open')?.textContent.includes('QA 子任务提示'),'子任务详情预览出现');
  await new Promise(resolve=>setTimeout(resolve,300));
  assert(tips().length===0,'子任务悬停只显示详情预览');
  const preview=await win.webContents.capturePage();
  assert(!preview.isEmpty(),'子任务预览截图可读');
  require('fs').writeFileSync(previewScreenshot,preview.toPNG());
  assert(!root.querySelector('button[title], [role="button"][title], .wb-record-text [title]'),'顶栏、记录栏及任务栏交互控件不再出现 HTML title');
  assert(record('阅读').querySelector('a').textContent==='链接','清理悬浮标题后记录正文保留可用链接');
 }finally{
  try{if(neutral)moveAway(neutral,previous);}finally{await cleanup();}
 }
 return {passed:qa.results.length,results:qa.results,screenshots:[screenshot,previewScreenshot]};
})().catch(error=>({error:error.message,stack:error.stack}))

(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin:p,assert,wait,read,write,cleanup,click,btn,type,key}=qa;
 const target=await p.capture.preview('daily');
 const today=qa.dateFrom(target.path);
 const excluded=qa.dailyPath(qa.dateShift(today,-1));
 const previous=p.settings.policy.excludePaths;
 const view=await qa.home();
 const {root,q,control,record}=qa.definitions(view);
 const marker='QA 允许的业务摘要';
 const privateMarker='QA_HIDE_PATH';
 const secretMarker='QA_HIDE_CREDENTIAL';
 try{
  await write(excluded,'## 记录\n### 06:00:00\nQA_HIDE_EXCLUDED\n');
  const raw='## 记录\n### 07:00:00\n'+marker+' [[Private/'+privateMarker+']] [[Notes/'+privateMarker+'.mdenc]]\n令牌：'+secretMarker+'\n\n## 工作台\n### 工作\n- [ ] QA 原任务 <!-- wb:id=qa-gateway-original -->\n';
  await write(target.path,raw);
  p.settings.policy.excludePaths=[...previous,excluded];await p.save();
  const api=p.agentApi;
  assert(api.version===1&&Object.keys(api).sort().join(',')==='reviewTasks,stageRecord,summary,version','网关仅公开查询和草稿入口');
  const summary=await api.summary({range:'week'});
  const serialized=JSON.stringify(summary);
  assert(serialized.includes(marker),'网关输出允许日记的摘要');
  assert(!serialized.includes(privateMarker)&&!serialized.includes(secretMarker)&&!serialized.includes('QA_HIDE_EXCLUDED'),'网关清洗私密链接、凭据与排除来源');
  assert((await api.summary({range:'day',date:today})).records.some(row=>row.source.includes('#07:00:00')),'指定日期摘要提供合法时间锚点');
  assert((await api.summary({range:'month'})).records.some(row=>row.text.includes(marker)),'近 30 天摘要包含今日记录');

  const source=summary.records.find(row=>row.text.includes(marker)).source;
  await api.reviewTasks([
   {title:'QA Agent 待审任务',list:'阅读',priority:'high',due:today,source,children:[{title:'QA 子任务',children:[{title:'QA 孙任务'}]}]},
   {title:'QA Agent 可接受任务',list:'工作'},
   {title:'QA Agent 排除任务',list:'工作'},
  ]);
  const review=await wait(()=>document.querySelector('.wb-agent-review'),'任务草稿审阅');
  await wait(()=>{
   const confirm=review.querySelector('[data-wb-focus="agent-confirm-tasks"]');
   return confirm&&!confirm.disabled;
  },'写回前已有版本基线');
  assert(await read(target.path)===raw,'打开审阅不改日记');
  assert(!btn(review,'更新写入位置'),'基线正常时不展示冗余的更新写入位置按钮');
  const groups=review.querySelectorAll('.wb-agent-task');
  type(groups[0].querySelector('input[type="text"]'),'QA Agent 编辑后任务');
  groups[2].querySelector('input[type="checkbox"]').click();
  assert(groups[2].classList.contains('is-excluded'),'取消勾选草稿项自动弱化显示');
  const concurrent=raw+'\n### 并发外写\n- QA 外部写入保留\n';
  await write(target.path,concurrent);
  await click(()=>review.querySelector('[data-wb-focus="agent-confirm-tasks"]'),'首次确认时遇到正本变化');
  await wait(()=>review.textContent.includes('草稿已保留'),'正本变化时拒写');
  assert(await read(target.path)===concurrent&&groups[0].querySelector('input[type="text"]').value==='QA Agent 编辑后任务','防止覆盖并发日记，保留审阅输入');
  await click(()=>btn(review,'更新写入位置'),'接受当前正本版本');
  await click(()=>review.querySelector('[data-wb-focus="agent-confirm-tasks"]'),'确认写入两个已勾选草稿');
  const written=await wait(async()=>{
   const text=await read(target.path);
   return text.includes('QA Agent 编辑后任务')&&text;
  },'审阅后统一落盘');
  assert(written.includes('QA Agent 可接受任务')&&!written.includes('QA Agent 排除任务'),'勾选结果决定本次写入范围');
  assert(written.includes('QA 子任务')&&written.includes('    - [ ] QA 孙任务')&&written.includes('#07:00:00'),'三层草稿及来源锚点落盘');
  await wait(()=>!review.isConnected&&!!control('daily')&&view.undoAction,'草稿审阅关闭并登记撤销');
  key(control('daily'),'z',{ctrlKey:true});
  await wait(async()=>await read(target.path)===concurrent,'一次撤销恢复接受前的并发正文');
  assert(await read(target.path)===concurrent,'Agent 批量写入可完整撤销');

  await click(()=>control('mode-dual'),'恢复双栏');
  view.recordText='';view.recordRange='all';
  await view.render();
  const recordChip=()=>q('.wb-col-records .wb-filter-chip');
  while(recordChip()){
   const chip=await click(recordChip,'清除留存的记录筛选');
   await wait(()=>!chip.isConnected,'记录筛选已清除');
  }
  const capture=await wait(()=>control('capture-input'),'记录框已就绪');
  type(capture,'QA 手写草稿保留');
  await api.stageRecord('## QA 会议小结\nQA Agent 内容');
  const choice=await wait(()=>document.querySelector('.wb-agent-record'),'记录草稿冲突选择');
  assert(control('capture-input').textContent==='QA 手写草稿保留'&&await read(target.path)===concurrent,'Agent 草稿提示前不覆盖手写内容也不落盘');
  const preview=choice.querySelector('textarea');
  assert(!preview.hidden&&preview.value.startsWith('#### QA 会议小结')&&!btn(choice,'另开长文预览'),'打开审阅窗即直接展示可编辑长文预览，简报标题维持记录块边界');
  await click(()=>choice.querySelector('[data-wb-focus="agent-record-append"]'),'追加 Agent 草稿');
  await wait(()=>control('capture-input')?.textContent.includes('QA Agent 内容'),'Agent 草稿进入记录框');
  assert(control('capture-input').textContent.startsWith('QA 手写草稿保留')&&await read(target.path)===concurrent,'追加保留草稿，只进入记录框');
  type(control('capture-input'),'');

  const external=[
   '## 记录','### 08:00:07','','QA 外部采集记录','### 08:07','QA 同名分钟甲','### 08:07','QA 同名分钟乙',
   '','## 工作台','### 工作','- [ ] QA 外部一级任务',
   '  - [ ] QA 外部二级任务','    - [ ] QA 外部三级任务','      - [ ] QA 外部四级任务',
   '','## 其他','- [ ] QA 清单外留存','',
  ].join('\n');
  await write(target.path,external);
  await click(()=>control('smart-all'),'打开全部任务显示外写');
  const indexed=await wait(async()=>{
   const text=await read(target.path);
   return text.split('\n').filter(line=>/QA 外部[一二三]级任务/.test(line)&&line.includes('wb:id=')).length===3&&text;
  },'外写任务自动补 ID');
  assert(indexed.includes('QA 外部采集记录')&&indexed.includes('QA 清单外留存\n'),'外部原文保留且只纳管合规任务');
  assert(indexed.split('\n').find(line=>line.includes('QA 外部四级任务'))==='      - [ ] QA 外部四级任务','四级外写任务保留原行且未补 ID');
  await wait(()=>record('QA 外部采集记录'),'外部记录进入时间流');
  await wait(()=>record('QA 同名分钟甲')?.textContent.includes('时间标题重复'),'同名分钟记录附带格式修复提示');
  assert(record('QA 同名分钟甲').textContent.includes('秒数'),'同名分钟提示说明如何修复时间标题');
  await wait(()=>root.textContent.includes('QA 外部一级任务')&&root.textContent.includes('QA 外部二级任务')&&root.textContent.includes('QA 外部三级任务'),'外写三级任务进入任务树');
  assert(!root.textContent.includes('QA 清单外留存')&&!root.textContent.includes('QA 外部四级任务'),'清单外与四级条目不进入任务树');
  let opened;
  const originalOpen=p.openTarget;
  try{
   p.openTarget=async target=>{opened=target;};
   await click(()=>btn(record('QA 同名分钟甲'),'打开原文修复'),'查找冲突标题原文');
   assert(opened?.path===target.path&&indexed.split('\n')[opened.line]==='### 08:07','格式警示点击定位到对应日记行');
  }finally{p.openTarget=originalOpen;}
 }finally{
  p.settings.policy.excludePaths=previous;await p.save();
  await cleanup();
 }
 return {passed:qa.results.length,results:qa.results};
})().catch(error=>({error:error.message,stack:error.stack}))

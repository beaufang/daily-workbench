(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const output=(globalThis.qaCaptureRoot||require('os').tmpdir()+'/obsidian-home-verify')+'/.scratch/obsidian-home-redesign/course-module';const fs=require('fs');fs.mkdirSync(output,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();const size=win.getSize();const maximized=win.isMaximized();const dark=document.body.classList.contains('theme-dark');const throttled=win.webContents.getBackgroundThrottling();win.webContents.setBackgroundThrottling(false);
 const delay=(ms=420)=>new Promise(r=>setTimeout(r,ms));const p=app.plugins.plugins['obsidian-home'];const original=structuredClone(p.settings);
 const save=async(path,buffer)=>{for(let attempt=0;;attempt++){try{fs.writeFileSync(path,buffer);return;}catch(error){if(attempt>=4)throw error;await delay(200);}}};
 const shot=async(name,rect)=>{document.activeElement?.blur();await delay();await save(output+'/'+name+'.png',(await win.webContents.capturePage(rect)).toPNG());};
 const theme=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const fm=lines=>'---\n'+lines.join('\n')+'\n---\n';
 const layout=()=>{const root=view.contentEl;return {width:root.clientWidth,scrollWidth:root.scrollWidth,overflow:root.scrollWidth>root.clientWidth+1,rows:root.querySelectorAll('.wb-course-row').length,lessons:root.querySelectorAll('.wb-course-lesson').length};};
 const report={};const demoFiles=[];let view;
 const nameA='开源 Skills 精读（示例）',nameB='AI Coding（示例）';
 const files={};
 files['Learning/'+nameA+'/'+nameA+'-课程目录.md']=fm(['course: '+nameA,'type: catalog','created: 2026-10-07'])
  +'# 课程目录\n\n1. [[Learning/'+nameA+'/lessons/0001-grilling|01 · grilling · 按决策依赖组织提问]] —— 比较关键措辞，再为自己的任务写出协作指令。\n'
  +'2. [[Learning/'+nameA+'/lessons/0002-retro|02 · retro · 复盘的是环境，不是代码]] —— 七类触发条件与修复落点，机械／判断分流。\n'
  +'   - [[Learning/'+nameA+'/lessons/socratic-0002-retro|02s · retro 苏格拉底对照版]] —— 同一内容先提问、后揭示。\n';
 files['Learning/'+nameA+'/'+nameA+'-学习记录.md']=fm(['course: '+nameA,'type: record','created: 2026-10-07'])
  +'# '+nameA+' 学习记录\n\n## 首批路线\n\n| 课次 | Skill | 可观察的收获 | 资料与状态 |\n| --- | --- | --- | --- |\n| 0001 | `grilling` | 写出协作指令 | 讲义可读，掌握待验证 |\n| 0002 | `retro` | 分进七类并说出落点 | 当前进行中 |\n| 0003 | `writing-for-agents` | 解释一条规则的入口 | 候课 |\n\n'
  +'## 下一次从哪里开始\n\n先读 [[Learning/'+nameA+'/lessons/0002-retro|0002 · retro]]。从工作全貌进入，顺读机械／判断分流与连续案例。\n\n'
  +'当前待验证能力：把一个新会话的失误分进七类并给出落点与触发依据；说出机械／判断分流。\n\n'
  +'0001 的待验证能力保留：写出 6–8 句协作指令，解释其中两处措辞。\n\n'
  +'续学可说：“继续'+nameA+'，从学习记录接着学。”\n';
 files['Learning/'+nameA+'/lessons/0001-grilling.md']=fm(['course: '+nameA,'type: lesson','lesson: 1'])+'# grilling\n';
 files['Learning/'+nameA+'/lessons/0002-retro.md']=fm(['course: '+nameA,'type: lesson','lesson: 2'])+'# retro\n';
 files['Learning/'+nameA+'/lessons/socratic-0002-retro.md']=fm(['course: '+nameA,'type: lesson','lesson: 2'])+'# 对照版\n';
 files['Learning/'+nameA+'/'+nameA+'-Leading Words 素材库.md']=fm(['course: '+nameA,'type: reference'])+'# 素材库\n';
 files['Learning/'+nameB+'/'+nameB+'-学习记录.md']=fm(['course: '+nameB,'type: record','created: 2026-10-04'])
  +'# '+nameB+' 学习记录\n\n## 当前路线\n\n1. **出发点：把工程判断写进流程** — 讲义。\n\n## 下一步与复习\n\n- 2026-10-08 课程收尾：前 6 课完成教学。\n- 复习待抽查：\n  - 进入第 7 课或第一次真实改造前，抽查「提回常驻的条件」口述：入口可靠性＋漏读后果。\n  - 用到 TDD 材料时，抽查材料定位与来源层级。\n';
 for(const path of Object.keys(files))demoFiles.push(path);
 try{
  for(const b of document.querySelectorAll('.wb-modal button'))if(b.textContent.trim()==='取消')b.click();await delay();
  await p.save();p.data.invalidate();
  for(const path of demoFiles)await write(path,files[path]);
  p.data.invalidate();
const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});};
  await qaHome();view=app.workspace.getLeavesOfType('obsidian-home')[0].view;
  if(maximized)win.unmaximize();win.setSize(1440,1024);app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse();theme(false);
  view.courseDetail=undefined;view.courseMessage='';view.module='course';await view.render();await delay(480);
  for(let i=0;i<40&&view.contentEl.querySelectorAll('.wb-course-row').length<2;i++){p.data.invalidate();await view.render();await delay(120);}
  view.contentEl.scrollTop=0;await shot('course-list-light');report.list=layout();
  const rowA=[...view.contentEl.querySelectorAll('.wb-course-row')].find(el=>el.querySelector('.wb-course-name').textContent===nameA);
  rowA.querySelector('.wb-course-name').click();await delay(520);
  view.contentEl.scrollTop=0;await shot('course-detail-light');report.detail=layout();
  theme(true);await shot('course-detail-dark');report.dark=layout();theme(false);
  view.courseDetail=undefined;await view.render();await delay(420);
  view.contentEl.style.width='390px';view.contentEl.style.flex='none';await delay();
  const bounds=view.contentEl.getBoundingClientRect();
  await save(output+'/course-list-narrow.png',(await win.webContents.capturePage({x:Math.floor(bounds.x),y:Math.floor(bounds.y),width:Math.floor(bounds.width),height:Math.floor(bounds.height)})).toPNG());report.narrow=layout();
  rowA.querySelector('.wb-course-name').click();await delay(480);
  const bounds2=view.contentEl.getBoundingClientRect();
  await save(output+'/course-detail-narrow.png',(await win.webContents.capturePage({x:Math.floor(bounds2.x),y:Math.floor(bounds2.y),width:Math.floor(bounds2.width),height:Math.floor(bounds2.height)})).toPNG());report.narrowDetail=layout();
  view.contentEl.style.removeProperty('width');view.contentEl.style.removeProperty('flex');await delay();
  fs.writeFileSync(output+'/layout.json',JSON.stringify(report,null,2));return report;
 }finally{
  for(const el of document.querySelectorAll('.modal-container .modal-header-button, .modal-container .modal-close-button'))el.click();
  const current=app.workspace.getLeavesOfType('obsidian-home')[0]?.view;if(current){current.contentEl.style.removeProperty('width');current.contentEl.style.removeProperty('flex');current.courseDetail=undefined;current.courseMessage='';current.module='records';await current.render();}
  p.settings=original;await p.save();
  for(const path of demoFiles){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  const folderFile=app.vault.getAbstractFileByPath('Learning');if(folderFile)await app.vault.delete(folderFile,true).catch(()=>{});
  p.data.invalidate();
  theme(dark);win.setSize(...size);if(maximized&&!win.isMinimized())win.maximize();win.webContents.setBackgroundThrottling(throttled);
 }
})().catch(error=>({error:error.message,stack:error.stack}));

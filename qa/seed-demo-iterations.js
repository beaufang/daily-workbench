(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['obsidian-home'];if(!p?.iterations)throw Error('Iterations build not loaded');
 const folder='Work/需求迭代';
 const day=offset=>{const d=new Date();d.setDate(d.getDate()+offset);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
 const demo=[
  {title:'示例·门户改版 v2.6 迭代',status:'待开始',check:day(11),release:day(18)},
  {title:'示例·消息中心 v2.5 迭代',status:'进行中',check:day(3),release:day(9)},
  {title:'示例·数据看板 v2.4 迭代',status:'进行中',check:day(-4),release:day(5)},
  {title:'示例·权限体系 v2.3 迭代',status:'已完成',check:day(-18),release:day(-10)},
  {title:'示例·搜索重构 v2.2 迭代',status:'进行中',check:day(-26),release:day(-6)},
  {title:'示例·灰度发布 v2.1 迭代',status:'灰度中',check:day(-2),release:day(13)},
  {title:'示例·性能优化 v2.0 迭代',status:'',check:'',release:''}
 ];
 const text=row=>'---\ncategories:\n  - "[[需求迭代]]"\ncreated: '+day(0)+'\ntags:\n转测日期'+(row.check?': '+row.check:':')+'\n上线日期'+(row.release?': '+row.release:':')+'\n'+(row.status?'状态:\n  - '+row.status:'状态:')+'\n---\n## 需求文档\n\n- 演示用示例迭代：可在看板上新建、拖拽、改状态；只存在于测试库，不影响主库。\n\n## 变更记录\n\n## 记录\n\n## 其他\n';
 const write=async(path,body)=>{const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,body);else await app.vault.create(path,body);};
 if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);
 const seeded=[];
 for(const row of demo){const path=folder+'/'+row.title+'.md';await write(path,text(row));seeded.push(path);}
 await new Promise(r=>setTimeout(r,600));
 const indexed=[];
 for(const row of demo){const file=app.vault.getAbstractFileByPath(folder+'/'+row.title+'.md');const fm=file?app.metadataCache.getFileCache(file)?.frontmatter:null;indexed.push(!!fm&&JSON.stringify(fm).includes('需求迭代'));}
 return {seeded:seeded.length,indexed,note:'演示数据常驻测试库；需求旅程与看板操作旅程结束时会整目录删除 Work/需求迭代，跑完旅程后重跑本脚本即可恢复演示数据。'};
})().catch(error=>({error:error.message,stack:error.stack}));

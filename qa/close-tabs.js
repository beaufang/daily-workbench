(async()=>{
 const expected=(globalThis.qaExpectedVault||'D:/notes/codex-home-qa');if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const describe=leaf=>{const type=leaf.view.getViewType();const file=leaf.view.file;return file?type+':'+file.path:type;};
 const collect=()=>{const leaves=[];const walk=split=>{for(const child of split.children){if(child.children)walk(child);else if(child.view)leaves.push(child);}};walk(app.workspace.rootSplit);return leaves;};
 const before=collect().map(describe);const homeLeaves=collect().filter(leaf=>leaf.view.getViewType()==='obsidian-home');const keep=homeLeaves[0]||null;const closed=[];
 for(const leaf of collect()){if(leaf===keep)continue;closed.push(describe(leaf));leaf.detach();}
 return {kept:keep?describe(keep):null,closed,before,after:collect().map(describe)};
})().catch(error=>({error:error.message,stack:error.stack}));

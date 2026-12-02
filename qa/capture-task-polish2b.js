(async()=>{
 const root=globalThis.qaScriptRoot;if(!root)throw Error('Missing QA script root');
 const run=eval(require('fs').readFileSync(root+'/capture-task-scenario.js','utf8'));
 return run({name:'capture-task-polish2b',scenario:'quick-add'});
})().catch(error=>({error:error.message,stack:error.stack}));

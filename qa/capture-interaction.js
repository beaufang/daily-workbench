(async()=>{
 const root=globalThis.qaScriptRoot;if(!root)throw Error('Missing QA script root');
 const run=eval(require('fs').readFileSync(root+'/capture-task-scenario.js','utf8'));
 return run({name:'capture-interaction',scenario:'interaction'});
})().catch(error=>({error:error.message,stack:error.stack}));

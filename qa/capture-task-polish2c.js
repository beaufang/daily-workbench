(async()=>{
 const root=globalThis.qaScriptRoot;if(!root)throw Error('Missing QA script root');
 const run=eval(require('fs').readFileSync(root+'/capture-task-scenario.js','utf8'));
 return run({name:'capture-task-polish2c',scenario:'density'});
})().catch(error=>({error:error.message,stack:error.stack}));

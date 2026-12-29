eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/batch-add-capture.js','utf8'))(false).catch(error=>({error:error.message,stack:error.stack}));

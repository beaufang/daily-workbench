(async()=>{
 await app.plugins.disablePlugin('daily-workbench');
 await app.plugins.enablePlugin('daily-workbench');
 const p=app.plugins.plugins['daily-workbench'];
 return {enabled:!!p, version:p?.manifest?.version, homeCommand:!!app.commands.commands['daily-workbench:open-home']};
})()

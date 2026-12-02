(async()=>{
 await app.plugins.disablePlugin('obsidian-home');
 await app.plugins.enablePlugin('obsidian-home');
 const p=app.plugins.plugins['obsidian-home'];
 return {enabled:!!p, version:p?.manifest?.version, homeCommand:!!app.commands.commands['obsidian-home:open-home']};
})()

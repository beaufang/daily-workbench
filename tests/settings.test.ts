import { it, expect } from 'vitest';
import { applyViewState, defaultSettings, legacyViewSnapshot, normalizeHistory, normalizeShareAuthor, restoreSettings, sharedSettingsSnapshot, viewStateSnapshot, type HomeSettings } from '../src/settings';
import { normalizeLayout } from '../src/workbench/layout';
it('旧配置归一化：丢弃已废弃的 tabs 与 cards 字段并保持默认启动关闭',()=>{const legacy={...defaultSettings(),tabs:[{id:'overview',name:'总览',hidden:true}],cards:[{id:'focus',kind:'focus',tab:'overview',name:'今日聚焦',path:'',heading:'',limit:99}]};const restored=restoreSettings(legacy as Partial<HomeSettings>);expect(restored).not.toHaveProperty('tabs');expect(restored).not.toHaveProperty('cards');expect(defaultSettings().openOnStartup).toBe(false);});
it('旧设置的待读清单目标在加载时清除，其余阅读配置保留',()=>{const raw=defaultSettings();raw.featureSettings.reading={filter:'article',types:{article:['web-clip']},queue:{kind:'heading',path:'Notes/Queue.md',heading:'队列'}};const restored=restoreSettings(JSON.parse(JSON.stringify(raw)));expect(restored.featureSettings.reading).toEqual({filter:'article',types:{article:['web-clip']}});});
it('工作台主题以共享设置保存，缺失和无效设置默认跟随 Obsidian',()=>{
 expect(defaultSettings().theme).toBe('obsidian');
 expect(restoreSettings({}).theme).toBe('obsidian');
 expect(sharedSettingsSnapshot(restoreSettings({theme:'builtin'})).theme).toBe('builtin');
 expect(restoreSettings({theme:'unknown' as never}).theme).toBe('obsidian');
 const settings=restoreSettings({theme:'obsidian'});
 expect(sharedSettingsSnapshot(settings).theme).toBe('obsidian');
});
it('视图偏好随设置恢复：合法字段保留，损坏条目丢弃',()=>{
 expect(defaultSettings().taskViews).toEqual({});
 const raw:Partial<HomeSettings>={...defaultSettings(),taskViews:{'list:工作':{query:{text:'并发',priority:'high',date:'all',sort:'due'},state:'done',range:'week',limit:24},broken:null as never,junk:7 as never}};
 const restored=restoreSettings(raw);
 expect(restored.taskViews['list:工作']).toEqual({query:{text:'并发',priority:'high',date:'all',sort:'due'},state:'done',range:'week',limit:24});
 expect(Object.keys(restored.taskViews)).toEqual(['list:工作']);
 expect(restoreSettings({...defaultSettings(),taskViews:'nope' as never}).taskViews).toEqual({});
});
it('记录偏好随设置恢复：合法字段保留，缺省与损坏值回到默认',()=>{
 expect(defaultSettings().recordView).toEqual({text:'',range:'all',limit:20});
 const raw:Partial<HomeSettings>={...defaultSettings(),recordView:{text:'并发',range:'week',limit:40}};
 expect(restoreSettings(raw).recordView).toEqual({text:'并发',range:'week',limit:40});
 for(const broken of [undefined,null,7,'nope',[]] as unknown[])expect(restoreSettings({...defaultSettings(),recordView:broken as never}).recordView).toEqual({text:'',range:'all',limit:20});
});
it('记录偏好逐字段校验：范围非法回全部时间，条数非正整数回默认、超上限截到上限',()=>{
 expect(restoreSettings({...defaultSettings(),recordView:{text:7,range:'季度',limit:'99'} as never}).recordView).toEqual({text:'',range:'all',limit:20});
 expect(restoreSettings({...defaultSettings(),recordView:{text:'x',range:'month',limit:0} as never}).recordView).toEqual({text:'x',range:'month',limit:20});
 expect(restoreSettings({...defaultSettings(),recordView:{text:'x',range:'today',limit:10000} as never}).recordView).toEqual({text:'x',range:'today',limit:400});
});
it('打开历史解析：非数组回空，非法条目与重复路径丢弃，按时间倒序且上限五十条',()=>{
 expect(normalizeHistory('nope')).toEqual([]);
 expect(normalizeHistory([{path:'Notes/感悟.md',openedAt:200},{path:'Notes/感悟.md ',openedAt:100},{path:7},null,{openedAt:5},{path:'Notes/x.md',openedAt:'late'}])).toEqual([{path:'Notes/感悟.md',openedAt:200},{path:'Notes/x.md',openedAt:0}]);
 const many=Array.from({length:60},(_,index)=>({path:`Notes/n${index}.md`,openedAt:index}));
 expect(normalizeHistory(many)).toHaveLength(50);
 expect(normalizeHistory(many)[0]).toEqual({path:'Notes/n59.md',openedAt:59});
});
it('打开历史随设置恢复：损坏条目丢弃，旧 data.json 的 history 仍是迁移来源，缺省为空',()=>{
 expect(restoreSettings({...defaultSettings(),history:[{path:'Notes/a.md',openedAt:7},{path:7},{openedAt:5},{path:'Notes/a.md',openedAt:9}] as never}).history).toEqual([{path:'Notes/a.md',openedAt:7}]);
 expect(restoreSettings({...defaultSettings(),history:[{path:'Notes/a.md',openedAt:7}]}).history).toEqual([{path:'Notes/a.md',openedAt:7}]);
 expect(restoreSettings(null).history).toEqual([]);
});
it('易变视图状态快照只含布局、任务与记录视图及记录隐私四件，深拷贝与设置脱钩',()=>{
 const settings=defaultSettings();settings.recordView={text:'并发',range:'week',limit:40};settings.recordPrivacy=true;
 const snapshot=viewStateSnapshot(settings);
 expect(Object.keys(snapshot).sort()).toEqual(['layout','recordPrivacy','recordView','taskViews']);
 expect(snapshot.recordPrivacy).toBe(true);
 snapshot.recordView.text='已改';
 expect(settings.recordView.text).toBe('并发');
});
it('共享设置快照与设备状态互斥，绝不含 recordPrivacy，并保留其他设置',()=>{
 const settings=defaultSettings();settings.history=[{path:'Notes/a.md',openedAt:7}];settings.policy.excludePaths=['Notes/Excluded'];settings.recordPrivacy=true;
 const shared=sharedSettingsSnapshot(settings);
 expect(Object.keys(shared).filter(key=>Object.hasOwn(viewStateSnapshot(settings),key))).toEqual([]);
 expect(shared).not.toHaveProperty('history');
 expect(shared).not.toHaveProperty('recordPrivacy');
 expect(shared.policy?.excludePaths).toEqual(['Notes/Excluded']);
 shared.policy?.excludePaths.push('Notes/Extra');
 expect(settings.policy.excludePaths).toEqual(['Notes/Excluded']);
});
it('易变视图状态回填：字段按键归一化，无四件时不动设置',()=>{
 const settings=defaultSettings();
 expect(applyViewState(settings,null)).toBe(false);
 expect(applyViewState(settings,'nope')).toBe(false);
 expect(applyViewState(settings,{other:1})).toBe(false);
 expect(applyViewState(settings,{layout:'坏值',taskViews:{'list:工作':{query:{text:'并发',priority:'high',date:'all',sort:'due'},state:'done',range:'week',limit:24}},recordView:{text:'并发',range:'month',limit:99},recordPrivacy:1})).toBe(true);
 expect(settings.layout).toEqual(normalizeLayout('坏值'));
 expect(settings.taskViews['list:工作']).toEqual({query:{text:'并发',priority:'high',date:'all',sort:'due'},state:'done',range:'week',limit:24});
 expect(settings.recordView).toEqual({text:'并发',range:'month',limit:99});
 expect(settings.recordPrivacy).toBe(true);
 expect(applyViewState(settings,{recordPrivacy:false})).toBe(true);
 expect(settings.recordPrivacy).toBe(false);
});
it('暂存旧偏好仅复制已存在的原始字段，保留未识别形状',()=>{
 const layout={tree:{t:'pane',mod:'tasks'},unknown:true};
 const snapshot=legacyViewSnapshot({layout,recordView:null,openOnStartup:true});
 expect(snapshot).toEqual({layout,recordView:null});
 layout.unknown=false;
 expect(snapshot?.layout).toMatchObject({unknown:true});
 expect(legacyViewSnapshot({})).toBeNull();
 expect(legacyViewSnapshot(null)).toBeNull();
 expect(legacyViewSnapshot('nope')).toBeNull();
});

it('静置提醒暂缓日期只保存在设备视图偏好中',()=>{
 const settings=restoreSettings({staleDismissedDate:'2026-02-28'});
 expect(sharedSettingsSnapshot(settings)).not.toHaveProperty('staleDismissedDate');
 const local=viewStateSnapshot(settings);
 expect(local.staleDismissedDate).toBe('2026-02-28');
 const clean=defaultSettings();
 expect(applyViewState(clean,local)).toBe(true);
 expect(clean.staleDismissedDate).toBe('2026-02-28');
 applyViewState(clean,{staleDismissedDate:'2026-02-30'});
 expect(viewStateSnapshot(clean)).not.toHaveProperty('staleDismissedDate');
 expect(restoreSettings({staleDismissedDate:'bad'}).staleDismissedDate).toBeUndefined();
});
it('最近打开的长期目标路径只保存在设备视图偏好中',()=>{
 const settings=restoreSettings({lastGoalPath:'Notes/长期目标/插件开发.md'});
 expect(sharedSettingsSnapshot(settings)).not.toHaveProperty('lastGoalPath');
 const local=viewStateSnapshot(settings);
 expect(local.lastGoalPath).toBe('Notes/长期目标/插件开发.md');
 const clean=defaultSettings();
 expect(applyViewState(clean,local)).toBe(true);
 expect(clean.lastGoalPath).toBe('Notes/长期目标/插件开发.md');
 applyViewState(clean,{lastGoalPath:''});
 expect(viewStateSnapshot(clean)).not.toHaveProperty('lastGoalPath');
});
it('自动补全网页标题开关默认为开启并归属共享设置',()=>{
 expect(defaultSettings().autoFetchLinkTitle).toBe(true);
 expect(restoreSettings({}).autoFetchLinkTitle).toBe(true);
 expect(restoreSettings({autoFetchLinkTitle:false}).autoFetchLinkTitle).toBe(false);
 const settings=restoreSettings({autoFetchLinkTitle:false});
 expect(sharedSettingsSnapshot(settings).autoFetchLinkTitle).toBe(false);
 expect(viewStateSnapshot(settings)).not.toHaveProperty('autoFetchLinkTitle');
});
it('损坏的非数组 policy.excludePaths 在 restoreSettings 时安全降级为空数组',()=>{
 const restored=restoreSettings({policy:{excludePaths:'bad' as never}});
 expect(restored.policy.excludePaths).toEqual([]);
});
it('默认分享署名归一化并归属共享设置',()=>{
 expect(defaultSettings().shareAuthor).toBe('');
 expect(normalizeShareAuthor(42)).toBe('');
 expect(normalizeShareAuthor('  林深\n手记\u0000  ')).toBe('林深 手记');
 expect(normalizeShareAuthor('字'.repeat(40))).toHaveLength(30);
 const restored=restoreSettings({shareAuthor:'  默认署名\r\n作者  '});
 expect(restored.shareAuthor).toBe('默认署名 作者');
 expect(sharedSettingsSnapshot(restored).shareAuthor).toBe('默认署名 作者');
 expect(viewStateSnapshot(restored)).not.toHaveProperty('shareAuthor');
});
it('长期目标任务投影开关默认开启并归属共享设置',()=>{
 expect(defaultSettings().projectGoalTasks).toBe(true);
 expect(restoreSettings({}).projectGoalTasks).toBe(true);
 expect(restoreSettings({projectGoalTasks:false}).projectGoalTasks).toBe(false);
 const settings=restoreSettings({projectGoalTasks:false});
 expect(sharedSettingsSnapshot(settings).projectGoalTasks).toBe(false);
 expect(viewStateSnapshot(settings)).not.toHaveProperty('projectGoalTasks');
});
it('专注倒计时提示音开关默认关闭并归属共享设置',()=>{
 expect(defaultSettings().focusChime).toBe(false);
 expect(restoreSettings({}).focusChime).toBe(false);
 expect(restoreSettings({focusChime:true}).focusChime).toBe(true);
 const settings=restoreSettings({focusChime:true});
 expect(sharedSettingsSnapshot(settings).focusChime).toBe(true);
 expect(viewStateSnapshot(settings)).not.toHaveProperty('focusChime');
});
it('URI 协议外部写入总开关默认开启并归属共享设置',()=>{
 expect(defaultSettings().protocolEnabled).toBe(true);
 expect(restoreSettings({}).protocolEnabled).toBe(true);
 expect(restoreSettings({protocolEnabled:false}).protocolEnabled).toBe(false);
 const settings=restoreSettings({protocolEnabled:false});
 expect(sharedSettingsSnapshot(settings).protocolEnabled).toBe(false);
 expect(viewStateSnapshot(settings)).not.toHaveProperty('protocolEnabled');
});
it('周期笔记设置归一化并归属共享设置',()=>{
 expect(defaultSettings().periodNotes.heading).toBe('周期复盘');
 const restored=restoreSettings({periodNotes:{heading:'## 我的复盘',weekly:{folder:'Reviews/Weekly',format:'gggg-[W]ww',template:''},monthly:{folder:'Notes/月报.md',format:'',template:'../bad.md'},yearly:{folder:'../escape',format:'YYYY',template:''}}});
 expect(restored.periodNotes.heading).toBe('我的复盘');
 expect(restored.periodNotes.weekly.folder).toBe('Reviews/Weekly');
 expect(restored.periodNotes.monthly.folder).toBe('Notes/月报.md');
 expect(restored.periodNotes.monthly.template).toBe('');
 expect(restored.periodNotes.yearly.folder).toBe('');
 expect(sharedSettingsSnapshot(restored).periodNotes?.heading).toBe('我的复盘');
 expect(viewStateSnapshot(restored)).not.toHaveProperty('periodNotes');
});
it('首日体验沙盒状态归一化并归属共享设置',()=>{
 const restored=restoreSettings({
  onboardingSandbox:{
   folder:'Daily Workbench 示例',
   files:[
    {path:'Daily Workbench 示例/示范.md',hash:'abc:10',marker:'daily-workbench-onboarding-v1'},
    {path:'Other/越界.md',hash:'bad:1',marker:'daily-workbench-onboarding-v1'},
   ],
   goalPath:'Daily Workbench 示例/目标.md',
   annotationPath:'Daily/2026-12-25.md',
   annotationVersion:'v1',
  },
 });
 expect(restored.onboardingSandbox?.files).toHaveLength(1);
 expect(sharedSettingsSnapshot(restored).onboardingSandbox?.folder).toBe('Daily Workbench 示例');
 expect(viewStateSnapshot(restored)).not.toHaveProperty('onboardingSandbox');
});

import { ExtraButtonComponent, moment, Setting, type ButtonComponent } from 'obsidian';
import type HomePlugin from './main';
import { openSettings } from './feature-api';
import { coreDailyConfig } from './features/capture';
import { cleanListName, readLists, writeLists, type ListSetting } from './workbench/lists';
import { settingsEditor, SettingsEditor, settingsError, settingsKey } from './settings-ui';
import { normalizePath } from './source';
import { MAX_SHARE_AUTHOR, normalizeFolderList, normalizeFrontmatterKey, normalizePendingValues, normalizeSectionHeading, normalizeShareAuthor } from './settings';
import type { MessageKey } from './i18n';
import { renderShortcutList, shortcutGroups } from './shortcut-help';
import { icon, ringStep } from './view/dom';
import { GoalFolderPickerModal } from './view/modals/pickers';
import { renderRecordLinkSettings } from './record-link-settings';

function chip(text:string){const el=createSpan();el.className='wb-chip';el.textContent=text;return el;}
function line(tag:'p'|'div',parent:HTMLElement,className:string,text=''){const el=parent.createEl(tag);el.className=className;el.textContent=text;return el;}

function dailyDescription(p:HomePlugin,editor:SettingsEditor){
 const fragment=createFragment();const addLine=(text:string,warning=false)=>{const el=fragment.createDiv();el.className=warning?'wb-daily-status is-warning':'wb-daily-status';el.textContent=text;return el;};
 addLine(p.t('dailyHeadingInfo').replace('{workbench}',p.settings.sections.workbench).replace('{records}',p.settings.sections.records));
 const daily=coreDailyConfig(p.app,p.settings.dailySource);
 if(!daily){addLine(p.t('dailyUnconfigured'),true);return fragment;}
 const sourceLabel=daily.source==='manual'?p.t('dailySourceManual'):daily.source==='periodic'?'Periodic Notes':p.t('dailySourceCore');
 const chips=fragment.createDiv();chips.className='wb-daily-chips';chips.append(chip(p.t('dailyChipSource').replace('{source}',sourceLabel)),chip(p.t('dailyChipFolder').replace('{folder}',daily.folder.path||p.t('vaultRoot'))),chip(p.t('dailyChipFormat').replace('{format}',daily.format)));if(daily.template)chips.append(chip(p.t('dailyChipTemplate').replace('{template}',daily.template.path)));
 const missing=[...(daily.folder.path?[daily.folder.path]:[]),...(daily.template?[daily.template.path]:[])].filter(path=>!p.data.allowed(path));
 if(missing.length){const sep=p.resolvedLocale()==='zh'?'、':', ';const excluded=missing.filter(path=>p.settings.policy.excludePaths.some(root=>path===root||path.startsWith(root+'/')));const warning=addLine(p.t('dailyInaccessible').replace('{paths}',missing.join(sep)),true);addLine(p.t('dailyExcludedRule'),true);if(excluded.length){const fix=warning.createEl('button');fix.type='button';fix.className='wb-daily-fix';fix.textContent=p.t('dailyRemoveExclude');settingsKey(fix,'daily-allow');fix.addEventListener('click',()=>{void editor.commit(()=>{const before=[...p.settings.policy.excludePaths];p.settings.policy.excludePaths=before.filter(root=>!excluded.some(path=>path===root||path.startsWith(root+'/')));return()=>{p.settings.policy.excludePaths=before;};});});}}
 else if(daily.template&&!p.app.vault.getFileByPath(daily.template.path)){addLine(p.t('dailyTemplateMissing').replace('{path}',daily.template.path),true);}
 else addLine(p.t('dailyAvailable'));
 return fragment;
}

type SettingsTabId='general'|'daily'|'records'|'tasks';
const SETTINGS_TABS:readonly [SettingsTabId,MessageKey][]=[
 ['general','settingsTabGeneral'],
 ['daily','settingsTabDaily'],
 ['records','settingsTabRecords'],
 ['tasks','settingsTabTasks'],
];
let activeTab:SettingsTabId='general';

interface SettingSearchEntry {
 tab:SettingsTabId;
 key:string;
 fold?:string;
 name:string;
 desc:string;
 aliases:string[];
}

export function homeSettingDefinitions(p:HomePlugin):SettingSearchEntry[]{
 const t=(key:MessageKey)=>p.t(key);
 const item=(tab:SettingsTabId,key:string,nameKey:MessageKey,descKey?:MessageKey,aliases:string[]=[],fold?:string):SettingSearchEntry=>({
  tab,key,fold,name:t(nameKey),desc:descKey?t(descKey):'',aliases,
 });
 return [
  item('general','workbench-theme','settingsTheme',undefined,['theme','外观','配色']),
  item('general','startup','settingsOpenOnStartup',undefined,['startup','启动']),
  item('general','share-author','settingsShareAuthor','settingsShareAuthorDesc',['share','署名','分享']),
  item('general','focus-chime','settingsFocusChime','settingsFocusChimeDesc',['focus','chime','番茄','计时']),
  item('general','protocol-enabled','settingsProtocolEnabled','settingsProtocolEnabledDesc',['uri','protocol','shortcut','快捷指令']),
  item('general','settings-help','settingsHelpHeading','settingsHelpSyntaxDesc',['help','shortcuts','快捷键','语法'],'settings-help'),
  item('daily','daily-settings','settingsDailySource',undefined,['daily','日记','模板']),
  item('daily','section-records','settingsRecordSection','settingsRecordSectionDesc',['records','记录章节']),
  item('daily','section-workbench','settingsTaskSection','settingsTaskSectionDesc',['tasks','任务章节']),
  item('daily','daily-folder','settingsManualDaily','settingsManualDailyDesc',['folder','format','日记目录']),
  item('daily','period-notes-heading','settingsPeriodNotesFold','settingsPeriodHeadingDesc',['weekly','monthly','yearly','周记','月记','年记'],'period-notes'),
  item('daily','excludePaths','settingsExcludeName','settingsExcludeDesc',['exclude','privacy','排除目录','访问范围']),
  item('records','note-annotation-decorations','settingsNoteAnnotations','settingsNoteAnnotationsDesc',['annotation','批注','下划线']),
  item('records','auto-fetch-link-title','settingsAutoFetchTitle','settingsAutoFetchTitleDesc',['url','link','链接标题']),
  item('records','record-link-new-name','settingsTabEntries','settingsLinksHint',['@','双链','快捷链接']),
  item('records','distill-folder','settingsDistillFolder','settingsDistillFolderDesc',['distill','沉淀']),
  item('records','review-vault-folders','settingsReviewFolders','settingsReviewFoldersDesc',['highlights','高亮','回顾']),
  item('records','review-fm-enabled','settingsReviewFm','settingsReviewFmDesc',['digest','reading','待消化','属性']),
  item('tasks','list-name','settingsSecLists','settingsListsHint',['list','清单']),
  item('tasks','wip-limit','settingsWipLimit','settingsWipLimitDesc',['wip','进行中']),
  item('tasks','stale-days','settingsStaleDays','settingsStaleDaysDesc',['stale','triage','静置']),
  item('tasks','long-term-goals-folder','settingsGoalFolder',undefined,['goal','长期目标']),
  item('tasks','project-goal-tasks','settingsProjectGoalTasks','settingsProjectGoalTasksDesc',['goal','sync','目标同步']),
  item('tasks','vault-tasks-enabled','settingsVaultTasks','settingsVaultTasksDesc',['vault','跨库任务']),
 ];
}

function pendingDrafts(id:SettingsTabId,editor:SettingsEditor,p:HomePlugin):boolean{
 const filled=(key:string)=>!!editor.drafts.get(key)?.trim();
 const changed=(key:string,current:string)=>{const value=editor.drafts.get(key);return value!==undefined&&value!==current;};
 if(id==='general'){
  return changed('share-author',p.settings.shareAuthor);
 }
 if(id==='daily'){
  if(changed('section-records',p.settings.sections.records))return true;
  if(changed('section-workbench',p.settings.sections.workbench))return true;
  if(changed('daily-folder',p.settings.dailySource.folder))return true;
  if(changed('daily-format',p.settings.dailySource.format))return true;
  if(changed('period-notes-heading',p.settings.periodNotes.heading))return true;
  if(changed('period-weekly-folder',p.settings.periodNotes.weekly.folder))return true;
  if(changed('period-weekly-format',p.settings.periodNotes.weekly.format))return true;
  if(changed('period-monthly-folder',p.settings.periodNotes.monthly.folder))return true;
  if(changed('period-monthly-format',p.settings.periodNotes.monthly.format))return true;
  if(changed('period-yearly-folder',p.settings.periodNotes.yearly.folder))return true;
  if(changed('period-yearly-format',p.settings.periodNotes.yearly.format))return true;
  return (['excludePaths'] as const).some(key=>{const value=editor.drafts.get(key);return value!==undefined&&value!==p.settings.policy[key].join('\n');});
 }
 if(id==='records'){
  if(filled('record-link-new-name')||filled('record-link-new-path'))return true;
  for(const link of p.settings.recordLinks){
   const key='record-link-'+encodeURIComponent(link.name);
   if(changed(key+'-name',link.name)||changed(key+'-path',link.path))return true;
  }
  if(changed('distill-folder',p.settings.distill.defaultFolder))return true;
  if(changed('review-vault-folders',p.settings.reviewVaultFolders.join('\n')))return true;
  if(changed('review-fm-property',p.settings.reviewFrontmatter.property))return true;
  if(changed('review-fm-pending-values',p.settings.reviewFrontmatter.pendingValues.join(', ')))return true;
  if(changed('review-fm-defer-property',p.settings.reviewFrontmatter.deferProperty))return true;
  return false;
 }
 if(id==='tasks'){
  if(filled('list-name'))return true;
  if(changed('wip-limit',String(p.settings.wipLimit)))return true;
  if(changed('stale-days',String(p.settings.staleDays)))return true;
  if(changed('vault-tasks-folders',p.settings.vaultTasks.folders.join('\n')))return true;
  return false;
 }
 return false;
}

function rows(parent:HTMLElement){const el=parent.createDiv();el.className='wb-settings-rows';return el;}

function createFold(parent:HTMLElement,editor:SettingsEditor,foldKey:string,title:string,meta?:string){
 const fold=parent.createEl('details',{cls:'wb-fold wb-settings-subfold'});
 fold.dataset.wbFold=foldKey;
 fold.dataset.section=foldKey;
 fold.open=editor.openFolds.has(foldKey);
 fold.addEventListener('toggle',()=>{
  if(fold.open)editor.openFolds.add(foldKey);
  else editor.openFolds.delete(foldKey);
 });
 const summary=fold.createEl('summary');
 settingsKey(summary,foldKey,title);
 icon(summary.createSpan({cls:'wb-fold-chevron'}),'chevron-right');
 summary.createSpan({text:title});
 if(meta)summary.createSpan({cls:'wb-fold-meta',text:meta});
 const body=fold.createDiv({cls:'wb-fold-body wb-settings-rows'});
 return {fold,body};
}

function manualDailyPreview(p:HomePlugin,folderRaw:string,formatRaw:string):string{
 const folder=folderRaw.trim().replace(/^\/+|\/+$/g,'');
 const fmt=formatRaw.trim()||'YYYY-MM-DD';
 const dateStr=moment(p.capture.environment.now()).format(fmt);
 const file=dateStr.endsWith('.md')?dateStr:dateStr+'.md';
 return folder?folder+'/'+file:file;
}

function listSettings(parent:HTMLElement,p:HomePlugin,editor:SettingsEditor){
 const persist=(mutate:(current:ListSetting[])=>ListSetting[]|null,focus?:string,done?:()=>void)=>{
  void editor.commit(()=>{
   const before=p.settings.featureSettings.lists;
   const next=mutate(readLists(p.settings));
   if(next)writeLists(p.settings,next);
   return()=>{if(before===undefined)delete p.settings.featureSettings.lists;else p.settings.featureSettings.lists=before;};
  },done,focus);
 };
 const lists=readLists(p.settings);
 const locale=p.resolvedLocale();
 const sep=locale==='zh'?'':' ';
 for(const [index,list] of lists.entries()){
  const up=updown(index>0,()=>persist(next=>{const pos=next.findIndex(item=>item.name===list.name);if(pos<=0)return null;[next[pos-1],next[pos]]=[next[pos],next[pos-1]];return next;},'list-toggle-'+list.name),p.t('settingsListUp'),'list-up-'+list.name,locale);
  const down=updown(index<lists.length-1,()=>persist(next=>{const pos=next.findIndex(item=>item.name===list.name);if(pos<0||pos>=next.length-1)return null;[next[pos+1],next[pos]]=[next[pos],next[pos+1]];return next;},'list-toggle-'+list.name),p.t('settingsListDown'),'list-down-'+list.name,locale);
  const del=updown(lists.length>1,()=>persist(next=>{if(next.length<=1)return null;return next.filter(item=>item.name!==list.name);},'list-name'),p.t('settingsListDelete'),'list-del-'+list.name,locale);
  new Setting(parent).setName(list.name)
   .setDesc(list.hidden?p.t('settingsListHiddenDesc'):'')
   .addExtraButton(up).addExtraButton(down).addExtraButton(del)
   .addToggle(toggle=>{settingsKey(toggle.toggleEl,'list-toggle-'+list.name,(list.hidden?p.t('settingsListShow'):p.t('settingsListHide'))+sep+list.name);toggle.setValue(!list.hidden).setTooltip(list.hidden?p.t('settingsListShow'):p.t('settingsListHide')).onChange(value=>persist(next=>{const target=next.find(item=>item.name===list.name);if(target)target.hidden=!value;return next;},'list-toggle-'+list.name));});
 }
 let nameInput:HTMLInputElement|undefined;
 const add=()=>{
   const name=cleanListName(nameInput?.value||'');
   if(!name){error.textContent=p.t('settingsListErrName');nameInput?.setAttribute('aria-invalid','true');return;}
   const existing=readLists(p.settings);if(existing.some(item=>item.name===name)){error.textContent=p.t('settingsListErrDup');nameInput?.setAttribute('aria-invalid','true');return;}
   persist(next=>{if(next.some(item=>item.name===name))return null;next.push({name,hidden:false});return next;},'list-name',()=>editor.drafts.delete('list-name'));
 };
 const row=new Setting(parent).setName(p.t('settingsListNew')).setDesc(p.t('settingsListNewDesc').replace('{section}',p.settings.sections.workbench)).addText(input=>{nameInput=input.inputEl;settingsKey(nameInput,'list-name',p.t('settingsListNew'));input.setPlaceholder(p.t('settingsListPlaceholder')).setValue(editor.draft('list-name','')).onChange(value=>{editor.drafts.set('list-name',value);error.textContent='';nameInput?.removeAttribute('aria-invalid');});nameInput.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();add();}});})
  .addButton(button=>{settingsKey(button.buttonEl,'list-add');button.setButtonText(p.t('settingsListAdd')).onClick(add);});
 const error=settingsError(row.infoEl);error.id='wb-list-name-error';nameInput?.setAttribute('aria-describedby',error.id);
}
function updown(enabled:boolean,action:()=>void,label:string,focus:string,locale:'zh'|'en'='zh'){const sep=locale==='zh'?'':' ';return (component:ExtraButtonComponent)=>{const el=component.extraSettingsEl;el.textContent='';el.classList.add('wb-list-move');const button=el.createEl('button');button.type='button';button.textContent=label;button.disabled=!enabled;button.dataset.wbFocus=focus;settingsKey(button,focus,label+sep+focus.replace(/^list-(up|down|del)-/,''));button.addEventListener('click',action);};}

const settingsCleanups=new WeakMap<HTMLElement,()=>void>();
export function disposeHomeSettings(el:HTMLElement){
 settingsCleanups.get(el)?.();
 settingsCleanups.delete(el);
}

export function renderHomeSettings(el:HTMLElement,p:HomePlugin,redisplay:()=>void){
 disposeHomeSettings(el);
 const editor=settingsEditor(el,p,redisplay);
 if(!editor.redrawing)editor.drafts.clear();
 el.replaceChildren();el.classList.add('wb-settings');
 el.classList.toggle('wb-follow-obsidian',p.settings.theme==='obsidian');
 line('p',el,'wb-settings-lead',p.t('settingsLead'));
 const paths=(parent:HTMLElement,key:'excludePaths',name:string,description:string)=>{
  const saved=p.settings.policy[key].join('\n');let value=editor.draft(key,saved);
  const row=new Setting(parent).setName(name).setDesc(description);row.nameEl.append(chip(p.t('settingsAppliedCount').replace('{n}',String(p.settings.policy[key].length))));
  let area:HTMLTextAreaElement;let apply:ButtonComponent;let discard:ButtonComponent;
  row.addTextArea(input=>{area=input.inputEl;settingsKey(area,key,name);area.rows=4;input.setValue(value).onChange(next=>{value=next;editor.drafts.set(key,next);apply.setDisabled(next===saved);discard.setDisabled(next===saved);error.textContent=next===saved?'':p.t('settingsPendingApply');error.classList.add('is-pending');area.removeAttribute('aria-invalid');});});
  const error=settingsError(row.infoEl);error.id='wb-policy-error-'+key;
  if(value!==saved){error.textContent=p.t('settingsPendingApply');error.classList.add('is-pending');}
  row.addButton(button=>{apply=button;settingsKey(button.buttonEl,'apply-'+key,p.t('settingsApply')+' '+name);button.setButtonText(p.t('settingsApply')).setDisabled(value===saved).onClick(()=>{
   const next=[...new Set(value.split(/\r?\n/).map(path=>path.trim()).filter(Boolean))];
   if(next.some(path=>!normalizePath(path))){error.classList.remove('is-pending');error.textContent=p.t('settingsInvalidRelPath');area.setAttribute('aria-invalid','true');area.focus();return;}
   const normalized=next.map(path=>normalizePath(path)!);
   void editor.commit(()=>{const before={value:p.settings.policy[key],history:p.settings.history,featureSettings:p.settings.featureSettings};p.settings.policy[key]=normalized;return()=>{p.settings.policy[key]=before.value;p.settings.history=before.history;p.settings.featureSettings=before.featureSettings;};},()=>editor.drafts.delete(key),key);
  });});
  row.addButton(button=>{discard=button;settingsKey(button.buttonEl,'discard-'+key,p.t('settingsDiscard'));button.setButtonText(p.t('settingsDiscard')).setDisabled(value===saved).onClick(()=>{editor.drafts.delete(key);editor.redraw(key);});});
  area!.setAttribute('aria-describedby',error.id);
 };

 const searchDefs=homeSettingDefinitions(p);
 const tabLabelMap=new Map<SettingsTabId,string>(SETTINGS_TABS.map(([id,k])=>[id,p.t(k)]));
 const searchWrap=el.createDiv({cls:'wb-settings-search-wrap'});
 searchWrap.dataset.wbSettingCount=String(searchDefs.length);
 const searchBox=searchWrap.createDiv({cls:'wb-settings-search-box'});
 icon(searchBox.createSpan({cls:'wb-settings-search-icon'}),'search');
 const searchInput=searchBox.createEl('input',{cls:'wb-settings-search',attr:{type:'search',placeholder:p.t('settingsSearchPlaceholder'),autocomplete:'off'}});
 settingsKey(searchInput,'settings-search',p.t('settingsSearchPlaceholder'));
 const searchHits=searchWrap.createDiv({cls:'wb-settings-search-hits'});
 searchHits.hidden=true;

 const bar=el.createDiv({cls:'wb-settings-tabs'});
 bar.setAttribute('role','tablist');bar.setAttribute('aria-label',p.t('settingsTabsAria'));
 const panel=el.createDiv({cls:'wb-settings-panel'});
 panel.id='wb-settings-panel';panel.setAttribute('role','tabpanel');

 function section(parent:HTMLElement,text:string){const item=new Setting(parent).setName(text).setHeading();item.settingEl.classList.add('wb-settings-group');return item.settingEl;}
 function panelContent(parent:HTMLElement,id:SettingsTabId){
  if(id==='general'){
   const common=rows(parent);
   new Setting(common).setName(p.t('settingsTheme')).addDropdown(dropdown=>{
    settingsKey(dropdown.selectEl,'workbench-theme',p.t('settingsTheme'));
    dropdown.addOption('builtin',p.t('settingsThemeBuiltin')).addOption('obsidian',p.t('settingsThemeObsidian')).setValue(p.settings.theme);
    dropdown.onChange(value=>{
     if(value!=='builtin'&&value!=='obsidian')return;
     void editor.save(()=>p.setTheme(value),'workbench-theme');
    });
   });
   new Setting(common).setName(p.t('settingsOpenOnStartup')).addToggle(x=>{settingsKey(x.toggleEl,'startup',p.t('settingsOpenOnStartup'));x.setValue(p.settings.openOnStartup).onChange(value=>{void editor.commit(()=>{const before=p.settings.openOnStartup;p.settings.openOnStartup=value;return()=>{p.settings.openOnStartup=before;};},undefined,'startup');});});
   new Setting(common).setName(p.t('settingsShareAuthor')).setDesc(p.t('settingsShareAuthorDesc')).addText(field=>{
    const input=field.inputEl;
    input.maxLength=MAX_SHARE_AUTHOR;
    settingsKey(input,'share-author',p.t('settingsShareAuthor'));
    field.setPlaceholder(p.t('settingsShareAuthorPlaceholder')).setValue(editor.draft('share-author',p.settings.shareAuthor));
    const saveAuthor=()=>{
     const next=normalizeShareAuthor(field.getValue());
     if(next===p.settings.shareAuthor){editor.drafts.delete('share-author');field.setValue(p.settings.shareAuthor);return;}
     void editor.commit(()=>{const before=p.settings.shareAuthor;p.settings.shareAuthor=next;return()=>{p.settings.shareAuthor=before;};},()=>editor.drafts.delete('share-author'),'share-author');
    };
    field.onChange(value=>editor.drafts.set('share-author',value));
    input.addEventListener('change',saveAuthor);
    input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();saveAuthor();}});
   });
   new Setting(common).setName(p.t('settingsFocusChime')).setDesc(p.t('settingsFocusChimeDesc')).addToggle(x=>{
    settingsKey(x.toggleEl,'focus-chime',p.t('settingsFocusChime'));
    x.setValue(p.settings.focusChime).onChange(value=>{
     void editor.commit(()=>{const before=p.settings.focusChime;p.settings.focusChime=value;return()=>{p.settings.focusChime=before;};},undefined,'focus-chime');
    });
   });
   section(parent,p.t('settingsSecExternal'));
   const ext=rows(parent);
   new Setting(ext).setName(p.t('settingsProtocolEnabled')).setDesc(p.t('settingsProtocolEnabledDesc')).addToggle(x=>{
    settingsKey(x.toggleEl,'protocol-enabled',p.t('settingsProtocolEnabled'));
    x.setValue(p.settings.protocolEnabled).onChange(value=>{
     void editor.commit(()=>{const before=p.settings.protocolEnabled;p.settings.protocolEnabled=value;return()=>{p.settings.protocolEnabled=before;};},undefined,'protocol-enabled');
    });
   });
   const locale=p.resolvedLocale();
   const {body:helpBody}=createFold(parent,editor,'settings-help',p.t('settingsHelpHeading'),p.t('settingsHelpFold'));
   line('p',helpBody,'wb-hint',p.t('settingsHelpHierarchy'));
   new Setting(helpBody).setName(p.t('settingsHelpSyntax')).setDesc(p.t('settingsHelpSyntaxDesc'));
   for(const item of shortcutGroups(locale)){
    new Setting(helpBody).setName(item.title).setHeading().settingEl.classList.add('wb-settings-subhead');cleanups.push(renderShortcutList(helpBody,item.rows,'wb-settings-keys',locale));
   }
   line('p',helpBody,'wb-hint',p.t('settingsHelpInputNote'));
   return;
  }
  if(id==='daily'){
   section(parent,p.t('settingsSecDaily'));
   const dailyGroup=rows(parent);
   new Setting(dailyGroup).setName(p.t('settingsDailySource')).setDesc(dailyDescription(p,editor)).addButton(x=>{settingsKey(x.buttonEl,'daily-settings');x.setButtonText(p.t('settingsOpenDaily')).onClick(()=>openSettings(p.app,'daily-notes'));});
   new Setting(dailyGroup).setName(p.t('settingsRecordSection')).setDesc(p.t('settingsRecordSectionDesc')).addText(field=>{
    settingsKey(field.inputEl,'section-records',p.t('settingsRecordSection'));
    field.setPlaceholder(p.resolvedLocale()==='zh'?'记录':'Log').setValue(editor.draft('section-records',p.settings.sections.records));
    field.onChange(value=>editor.drafts.set('section-records',value));
    field.inputEl.addEventListener('change',()=>{
     const next=normalizeSectionHeading(field.getValue(),'记录');
     if(next===p.settings.sections.records){editor.drafts.delete('section-records');field.setValue(p.settings.sections.records);return;}
     void editor.commit(()=>{const before=p.settings.sections.records;p.settings.sections.records=next;return()=>{p.settings.sections.records=before;};},()=>editor.drafts.delete('section-records'),'section-records');
    });
   });
   new Setting(dailyGroup).setName(p.t('settingsTaskSection')).setDesc(p.t('settingsTaskSectionDesc')).addText(field=>{
    settingsKey(field.inputEl,'section-workbench',p.t('settingsTaskSection'));
    field.setPlaceholder(p.resolvedLocale()==='zh'?'工作台':'Workbench').setValue(editor.draft('section-workbench',p.settings.sections.workbench));
    field.onChange(value=>editor.drafts.set('section-workbench',value));
    field.inputEl.addEventListener('change',()=>{
     const next=normalizeSectionHeading(field.getValue(),'工作台');
     if(next===p.settings.sections.workbench){editor.drafts.delete('section-workbench');field.setValue(p.settings.sections.workbench);return;}
     void editor.commit(()=>{const before=p.settings.sections.workbench;p.settings.sections.workbench=next;return()=>{p.settings.sections.workbench=before;};},()=>editor.drafts.delete('section-workbench'),'section-workbench');
    });
   });
   const dailyDir=new Setting(dailyGroup).setName(p.t('settingsManualDaily')).setDesc(p.t('settingsManualDailyDesc'));
   const dailyPreview=dailyDir.infoEl.createDiv({cls:'wb-daily-status wb-daily-preview'});
   const syncDailyPreview=()=>{
    const f=editor.draft('daily-folder',p.settings.dailySource.folder);
    const fmt=editor.draft('daily-format',p.settings.dailySource.format);
    dailyPreview.textContent=f.trim()||fmt.trim()?p.t('settingsDailyPreview').replace('{path}',manualDailyPreview(p,f,fmt)):'';
   };
   syncDailyPreview();
   const dailyError=settingsError(dailyDir.infoEl);dailyError.id='wb-daily-folder-error';
   dailyDir.addText(field=>{
    settingsKey(field.inputEl,'daily-folder',p.t('settingsManualDaily'));
    field.inputEl.setAttribute('aria-describedby',dailyError.id);
    field.setPlaceholder('Daily').setValue(editor.draft('daily-folder',p.settings.dailySource.folder));
    field.onChange(value=>{editor.drafts.set('daily-folder',value);dailyError.textContent='';field.inputEl.removeAttribute('aria-invalid');syncDailyPreview();});
    field.inputEl.addEventListener('change',()=>{
     const raw=field.getValue().trim();
     const next=raw?normalizePath(raw):'';
     if(next===null){dailyError.textContent=p.t('settingsInvalidRelPath');field.inputEl.setAttribute('aria-invalid','true');return;}
     if(next===p.settings.dailySource.folder){editor.drafts.delete('daily-folder');field.setValue(p.settings.dailySource.folder);return;}
     void editor.commit(()=>{const before=p.settings.dailySource.folder;p.settings.dailySource.folder=next;return()=>{p.settings.dailySource.folder=before;};},()=>editor.drafts.delete('daily-folder'),'daily-folder');
    });
   }).addText(field=>{
    settingsKey(field.inputEl,'daily-format','YYYY-MM-DD');
    field.setPlaceholder('YYYY-MM-DD').setValue(editor.draft('daily-format',p.settings.dailySource.format));
    field.onChange(value=>{editor.drafts.set('daily-format',value);syncDailyPreview();});
    field.inputEl.addEventListener('change',()=>{
     const next=field.getValue().trim();
     if(next===p.settings.dailySource.format){editor.drafts.delete('daily-format');field.setValue(p.settings.dailySource.format);return;}
     void editor.commit(()=>{const before=p.settings.dailySource.format;p.settings.dailySource.format=next;return()=>{p.settings.dailySource.format=before;};},()=>editor.drafts.delete('daily-format'),'daily-format');
    });
   });
   const configuredCount=['weekly','monthly','yearly'].filter(k=>p.settings.periodNotes[k as 'weekly'|'monthly'|'yearly'].folder).length;
   const {body:periodBody}=createFold(dailyGroup,editor,'period-notes',p.t('settingsPeriodNotesFold'),configuredCount?p.settings.periodNotes.heading+' · '+configuredCount+'/3':p.t('settingsPeriodNotesAuto'));
   new Setting(periodBody).setName(p.t('settingsPeriodHeading')).setDesc(p.t('settingsPeriodHeadingDesc')).addText(field=>{
    settingsKey(field.inputEl,'period-notes-heading',p.t('settingsPeriodHeading'));
    field.setPlaceholder('周期复盘').setValue(editor.draft('period-notes-heading',p.settings.periodNotes.heading));
    field.onChange(value=>editor.drafts.set('period-notes-heading',value));
    field.inputEl.addEventListener('change',()=>{
     const next=normalizeSectionHeading(field.getValue(),'周期复盘');
     if(next===p.settings.periodNotes.heading){editor.drafts.delete('period-notes-heading');field.setValue(p.settings.periodNotes.heading);return;}
     void editor.commit(()=>{const before=p.settings.periodNotes.heading;p.settings.periodNotes.heading=next;return()=>{p.settings.periodNotes.heading=before;};},()=>editor.drafts.delete('period-notes-heading'),'period-notes-heading');
    });
   });
   const periodRows:readonly ['weekly'|'monthly'|'yearly',MessageKey,string][]=[
    ['weekly','settingsPeriodWeekly','gggg-[W]ww'],
    ['monthly','settingsPeriodMonthly','YYYY-MM'],
    ['yearly','settingsPeriodYearly','YYYY'],
   ];
   for(const [periodKey,labelKey,placeholderFmt] of periodRows){
    const currentTarget=p.settings.periodNotes[periodKey];
    const row=new Setting(periodBody).setName(p.t(labelKey)).setDesc(p.t('settingsPeriodTargetDesc'));
    const errEl=settingsError(row.infoEl);errEl.id='wb-period-'+periodKey+'-error';
    const folderDraftKey='period-'+periodKey+'-folder';
    const fmtDraftKey='period-'+periodKey+'-format';
    row.addText(field=>{
     settingsKey(field.inputEl,folderDraftKey,p.t(labelKey));
     field.inputEl.setAttribute('aria-describedby',errEl.id);
     field.setPlaceholder('Periodic/'+periodKey).setValue(editor.draft(folderDraftKey,currentTarget.folder));
     field.onChange(value=>{editor.drafts.set(folderDraftKey,value);errEl.textContent='';field.inputEl.removeAttribute('aria-invalid');});
     field.inputEl.addEventListener('change',()=>{
      const raw=field.getValue().trim();
      const next=raw?normalizePath(raw):'';
      if(next===null){errEl.textContent=p.t('settingsInvalidRelPath');field.inputEl.setAttribute('aria-invalid','true');return;}
      if(next===p.settings.periodNotes[periodKey].folder){editor.drafts.delete(folderDraftKey);field.setValue(p.settings.periodNotes[periodKey].folder);return;}
      void editor.commit(()=>{const before=structuredClone(p.settings.periodNotes[periodKey]);p.settings.periodNotes[periodKey]={...before,folder:next};return()=>{p.settings.periodNotes[periodKey]=before;};},()=>editor.drafts.delete(folderDraftKey),folderDraftKey);
     });
    }).addText(field=>{
     settingsKey(field.inputEl,fmtDraftKey,placeholderFmt);
     field.setPlaceholder(placeholderFmt).setValue(editor.draft(fmtDraftKey,currentTarget.format));
     field.onChange(value=>editor.drafts.set(fmtDraftKey,value));
     field.inputEl.addEventListener('change',()=>{
      const next=field.getValue().trim().slice(0,60);
      if(next===p.settings.periodNotes[periodKey].format){editor.drafts.delete(fmtDraftKey);field.setValue(p.settings.periodNotes[periodKey].format);return;}
      void editor.commit(()=>{const before=structuredClone(p.settings.periodNotes[periodKey]);p.settings.periodNotes[periodKey]={...before,format:next};return()=>{p.settings.periodNotes[periodKey]=before;};},()=>editor.drafts.delete(fmtDraftKey),fmtDraftKey);
     });
    });
   }
   section(parent,p.t('settingsSecScope'));
   line('p',parent,'wb-hint',p.t('settingsExcludeHint'));
   paths(rows(parent),'excludePaths',p.t('settingsExcludeName'),p.t('settingsExcludeDesc'));
   return;
  }
  if(id==='records'){
   section(parent,p.t('settingsSecReading'));
   const readGroup=rows(parent);
   new Setting(readGroup).setName(p.t('settingsNoteAnnotations')).setDesc(p.t('settingsNoteAnnotationsDesc')).addToggle(x=>{settingsKey(x.toggleEl,'note-annotation-decorations',p.t('settingsNoteAnnotations'));x.setValue(p.settings.noteAnnotationDecorations).onChange(value=>{void editor.commit(()=>{const before=p.settings.noteAnnotationDecorations;p.settings.noteAnnotationDecorations=value;return()=>{p.settings.noteAnnotationDecorations=before;};},()=>p.refreshNoteAnnotations(),'note-annotation-decorations');});});
   new Setting(readGroup).setName(p.t('settingsAutoFetchTitle')).setDesc(p.t('settingsAutoFetchTitleDesc')).addToggle(x=>{settingsKey(x.toggleEl,'auto-fetch-link-title',p.t('settingsAutoFetchTitle'));x.setValue(p.settings.autoFetchLinkTitle).onChange(value=>{void editor.commit(()=>{const before=p.settings.autoFetchLinkTitle;p.settings.autoFetchLinkTitle=value;return()=>{p.settings.autoFetchLinkTitle=before;};},undefined,'auto-fetch-link-title');});});
   section(parent,p.t('settingsTabEntries'));
   cleanups.push(renderRecordLinkSettings(parent,p,editor));
   section(parent,p.t('settingsSecKnowledge'));
   const kmGroup=rows(parent);
   const distillDir=new Setting(kmGroup).setName(p.t('settingsDistillFolder')).setDesc(p.t('settingsDistillFolderDesc'));
   const distillError=settingsError(distillDir.infoEl);distillError.id='wb-distill-folder-error';
   distillDir.addText(field=>{
    settingsKey(field.inputEl,'distill-folder',p.t('settingsDistillFolder'));
    field.inputEl.setAttribute('aria-describedby',distillError.id);
    field.setPlaceholder('Notes').setValue(editor.draft('distill-folder',p.settings.distill.defaultFolder));
    field.onChange(value=>{editor.drafts.set('distill-folder',value);distillError.textContent='';field.inputEl.removeAttribute('aria-invalid');});
    field.inputEl.addEventListener('change',()=>{
     const raw=field.getValue().trim();
     const next=raw?normalizePath(raw):'';
     if(next===null){distillError.textContent=p.t('settingsInvalidRelPath');field.inputEl.setAttribute('aria-invalid','true');return;}
     if(next===p.settings.distill.defaultFolder){editor.drafts.delete('distill-folder');field.setValue(p.settings.distill.defaultFolder);return;}
     void editor.commit(()=>{const before=p.settings.distill.defaultFolder;p.settings.distill.defaultFolder=next;return()=>{p.settings.distill.defaultFolder=before;};},()=>editor.drafts.delete('distill-folder'),'distill-folder');
    });
   });
   new Setting(kmGroup).setName(p.t('settingsDistillSource')).setDesc(p.t('settingsDistillSourceDesc')).addToggle(toggle=>{
    settingsKey(toggle.toggleEl,'distill-source',p.t('settingsDistillSource'));
    toggle.setValue(p.settings.distill.includeSourceLink).onChange(value=>{
     void editor.commit(()=>{const before=p.settings.distill.includeSourceLink;p.settings.distill.includeSourceLink=value;return()=>{p.settings.distill.includeSourceLink=before;};},undefined,'distill-source');
    });
   });
   new Setting(kmGroup).setName(p.t('settingsReviewFolders')).setDesc(p.t('settingsReviewFoldersDesc')).addTextArea(area=>{
    settingsKey(area.inputEl,'review-vault-folders',p.t('settingsReviewFolders'));
    area.inputEl.rows=2;
    area.setPlaceholder('Inbox\nClippings').setValue(editor.draft('review-vault-folders',p.settings.reviewVaultFolders.join('\n')));
    area.onChange(value=>editor.drafts.set('review-vault-folders',value));
    area.inputEl.addEventListener('change',()=>{
     const next=normalizeFolderList(area.getValue().split(/\r?\n/));
     if(JSON.stringify(next)===JSON.stringify(p.settings.reviewVaultFolders)){editor.drafts.delete('review-vault-folders');area.setValue(p.settings.reviewVaultFolders.join('\n'));return;}
     void editor.commit(()=>{const before=[...p.settings.reviewVaultFolders];p.settings.reviewVaultFolders=next;return()=>{p.settings.reviewVaultFolders=before;};},()=>editor.drafts.delete('review-vault-folders'),'review-vault-folders');
    });
   });
   const fmRule=p.settings.reviewFrontmatter;
   new Setting(kmGroup).setName(p.t('settingsReviewFm')).setDesc(p.t('settingsReviewFmDesc')).addToggle(toggle=>{
    settingsKey(toggle.toggleEl,'review-fm-enabled',p.t('settingsReviewFm'));
    toggle.setValue(fmRule.enabled).onChange(value=>{
     void editor.commit(()=>{
      const before=structuredClone(p.settings.reviewFrontmatter);
      p.settings.reviewFrontmatter={...before,enabled:value};
      return()=>{p.settings.reviewFrontmatter=before;};
     },undefined,'review-fm-enabled');
    });
   });
   if(fmRule.enabled){
    new Setting(kmGroup).setName(p.t('settingsReviewProp')).addText(field=>{
     settingsKey(field.inputEl,'review-fm-property',p.t('settingsReviewProp'));
     field.setPlaceholder('wb-status').setValue(editor.draft('review-fm-property',fmRule.property));
     field.onChange(value=>editor.drafts.set('review-fm-property',value));
     field.inputEl.addEventListener('change',()=>{
      const next=normalizeFrontmatterKey(field.getValue(),'wb-status');
      if(next===p.settings.reviewFrontmatter.property){editor.drafts.delete('review-fm-property');field.setValue(p.settings.reviewFrontmatter.property);return;}
      void editor.commit(()=>{
       const before=structuredClone(p.settings.reviewFrontmatter);
       p.settings.reviewFrontmatter={...before,property:next};
       return()=>{p.settings.reviewFrontmatter=before;};
      },()=>editor.drafts.delete('review-fm-property'),'review-fm-property');
     });
    });
    const {body:foldBody}=createFold(kmGroup,editor,'review-fm-more',p.t('settingsReviewMoreRules'),fmRule.pendingValues.join(', '));
    new Setting(foldBody).setName(p.t('settingsReviewPendingVals')).setDesc(p.t('settingsReviewPendingValsDesc')).addText(field=>{
     settingsKey(field.inputEl,'review-fm-pending-values',p.t('settingsReviewPendingVals'));
     field.inputEl.classList.add('wb-wide-input');
     field.setPlaceholder('todo, unread, reading, false').setValue(editor.draft('review-fm-pending-values',fmRule.pendingValues.join(', ')));
     field.onChange(value=>editor.drafts.set('review-fm-pending-values',value));
     field.inputEl.addEventListener('change',()=>{
      const next=normalizePendingValues(field.getValue());
      if(JSON.stringify(next)===JSON.stringify(p.settings.reviewFrontmatter.pendingValues)){editor.drafts.delete('review-fm-pending-values');field.setValue(p.settings.reviewFrontmatter.pendingValues.join(', '));return;}
      void editor.commit(()=>{
       const before=structuredClone(p.settings.reviewFrontmatter);
       p.settings.reviewFrontmatter={...before,pendingValues:next};
       return()=>{p.settings.reviewFrontmatter=before;};
      },()=>editor.drafts.delete('review-fm-pending-values'),'review-fm-pending-values');
     });
    });
    new Setting(foldBody).setName(p.t('settingsReviewDeferProp')).setDesc(p.t('settingsReviewDeferPropDesc')).addText(field=>{
     settingsKey(field.inputEl,'review-fm-defer-property',p.t('settingsReviewDeferProp'));
     field.setPlaceholder('review_after').setValue(editor.draft('review-fm-defer-property',fmRule.deferProperty));
     field.onChange(value=>editor.drafts.set('review-fm-defer-property',value));
     field.inputEl.addEventListener('change',()=>{
      const raw=field.getValue().trim();
      const next=raw?normalizeFrontmatterKey(raw,''):'';
      if(next===p.settings.reviewFrontmatter.deferProperty){editor.drafts.delete('review-fm-defer-property');field.setValue(p.settings.reviewFrontmatter.deferProperty);return;}
      void editor.commit(()=>{
       const before=structuredClone(p.settings.reviewFrontmatter);
       p.settings.reviewFrontmatter={...before,deferProperty:next};
       return()=>{p.settings.reviewFrontmatter=before;};
      },()=>editor.drafts.delete('review-fm-defer-property'),'review-fm-defer-property');
     });
    });
   }
   return;
  }
  section(parent,p.t('settingsSecLists'));
  line('p',parent,'wb-hint',p.t('settingsListsHint'));
  listSettings(rows(parent),p,editor);
  section(parent,p.t('settingsSecGoals'));
  const taskGroup=rows(parent);
  const wip=new Setting(taskGroup).setName(p.t('settingsWipLimit')).setDesc(p.t('settingsWipLimitDesc'));
  wip.addText(field=>{
   const input=field.inputEl;
   input.type='number';input.min='0';input.max='99';input.step='1';
   settingsKey(input,'wip-limit',p.t('settingsWipLimit'));
   field.setValue(editor.draft('wip-limit',String(p.settings.wipLimit)));
   const error=settingsError(wip.infoEl);
   error.id='wb-wip-limit-error';
   input.setAttribute('aria-describedby',error.id);
   field.onChange(value=>{editor.drafts.set('wip-limit',value);error.textContent='';input.removeAttribute('aria-invalid');});
   input.addEventListener('change',()=>{
    const value=input.valueAsNumber;
    if(!Number.isInteger(value)||value<0||value>99){
     error.textContent=p.t('settingsWipLimitErr');input.setAttribute('aria-invalid','true');return;
    }
    input.removeAttribute('aria-invalid');error.textContent='';
    if(value===p.settings.wipLimit){editor.drafts.delete('wip-limit');field.setValue(String(p.settings.wipLimit));return;}
    void editor.commit(()=>{
     const before=p.settings.wipLimit;
     p.settings.wipLimit=value;
     return()=>{p.settings.wipLimit=before;};
    },()=>editor.drafts.delete('wip-limit'),'wip-limit');
   });
  });
  const stale=new Setting(taskGroup).setName(p.t('settingsStaleDays')).setDesc(p.t('settingsStaleDaysDesc'));
  stale.addText(field=>{
   const input=field.inputEl;
   input.type='number';input.min='0';input.max='365';input.step='1';
   settingsKey(input,'stale-days',p.t('settingsStaleDays'));
   field.setValue(editor.draft('stale-days',String(p.settings.staleDays)));
   const error=settingsError(stale.infoEl);
   error.id='wb-stale-days-error';
   input.setAttribute('aria-describedby',error.id);
   field.onChange(value=>{editor.drafts.set('stale-days',value);error.textContent='';input.removeAttribute('aria-invalid');});
   input.addEventListener('change',()=>{
    const value=input.valueAsNumber;
    if(!Number.isInteger(value)||value<0||value>365){error.textContent=p.t('settingsStaleDaysErr');input.setAttribute('aria-invalid','true');return;}
    input.removeAttribute('aria-invalid');error.textContent='';
    if(value===p.settings.staleDays){editor.drafts.delete('stale-days');field.setValue(String(p.settings.staleDays));return;}
    void editor.commit(()=>{const before=p.settings.staleDays;p.settings.staleDays=value;return()=>{p.settings.staleDays=before;};},()=>editor.drafts.delete('stale-days'),'stale-days');
   });
  });
  new Setting(taskGroup).setName(p.t('settingsGoalFolder'))
   .setDesc(p.data.allowed(p.goals.folder)?p.goals.folder+(p.goals.localFolder?p.t('settingsGoalFolderLocal'):''):p.t('settingsGoalFolderBlocked'))
   .addButton(choice=>{
    settingsKey(choice.buttonEl,'long-term-goals-folder',p.t('settingsGoalFolder'));
    choice.buttonEl.setAttribute('aria-haspopup','dialog');
    choice.setButtonText(p.t('settingsChooseFolder')).onClick(()=>void new GoalFolderPickerModal(p,folder=>{
     void editor.save(()=>p.setGoalFolder(folder),'long-term-goals-folder');
    }).load());
   });
  new Setting(taskGroup).setName(p.t('settingsProjectGoalTasks')).setDesc(p.t('settingsProjectGoalTasksDesc')).addToggle(x=>{
   settingsKey(x.toggleEl,'project-goal-tasks',p.t('settingsProjectGoalTasks'));
   x.setValue(p.settings.projectGoalTasks).onChange(value=>{
    void editor.commit(()=>{const before=p.settings.projectGoalTasks;p.settings.projectGoalTasks=value;return()=>{p.settings.projectGoalTasks=before;};},undefined,'project-goal-tasks');
   });
  });
  new Setting(taskGroup).setName(p.t('settingsVaultTasks')).setDesc(p.t('settingsVaultTasksDesc')).addToggle(toggle=>{
   settingsKey(toggle.toggleEl,'vault-tasks-enabled',p.t('settingsVaultTasks'));
   toggle.setValue(p.settings.vaultTasks.enabled).onChange(value=>{
    void editor.commit(()=>{const before=p.settings.vaultTasks.enabled;p.settings.vaultTasks.enabled=value;return()=>{p.settings.vaultTasks.enabled=before;};},undefined,'vault-tasks-enabled');
   });
  });
  if(p.settings.vaultTasks.enabled){
   new Setting(taskGroup).setName(p.t('settingsVaultTasksFolders')).setDesc(p.t('settingsVaultTasksFoldersDesc')).addTextArea(area=>{
    settingsKey(area.inputEl,'vault-tasks-folders',p.t('settingsVaultTasksFolders'));
    area.inputEl.rows=2;
    area.setPlaceholder('Work\nProjects').setValue(editor.draft('vault-tasks-folders',p.settings.vaultTasks.folders.join('\n')));
    area.onChange(value=>editor.drafts.set('vault-tasks-folders',value));
    area.inputEl.addEventListener('change',()=>{
     const next=normalizeFolderList(area.getValue().split(/\r?\n/));
     if(JSON.stringify(next)===JSON.stringify(p.settings.vaultTasks.folders)){editor.drafts.delete('vault-tasks-folders');area.setValue(p.settings.vaultTasks.folders.join('\n'));return;}
     void editor.commit(()=>{const before=[...p.settings.vaultTasks.folders];p.settings.vaultTasks.folders=next;return()=>{p.settings.vaultTasks.folders=before;};},()=>editor.drafts.delete('vault-tasks-folders'),'vault-tasks-folders');
    });
   });
  }
 }

 let cleanups:(()=>void)[]=[];
 const flushCleanups=()=>{for(const fn of cleanups)fn();cleanups=[];};
 settingsCleanups.set(el,flushCleanups);
 const buttons=new Map<SettingsTabId,HTMLButtonElement>();
 const syncDrafts=()=>{for(const [id,button] of buttons)button.classList.toggle('has-draft',pendingDrafts(id,editor,p));};
 const syncSettingClasses=(root:HTMLElement)=>{
  for(const item of Array.from(root.querySelectorAll<HTMLElement>('.setting-item'))){
   const desc=item.querySelector<HTMLElement>('.setting-item-description');
   item.classList.toggle('wb-no-desc',!desc||(!desc.textContent?.trim()&&!desc.childElementCount));
   item.classList.toggle('wb-has-textarea',!!item.querySelector('textarea'));
   item.classList.toggle('wb-has-text-input',!!item.querySelector('input[type=text]'));
   item.classList.toggle('wb-has-daily-chips',!!item.querySelector('.wb-daily-chips'));
  }
 };
 const repaint=(id:SettingsTabId)=>{
  flushCleanups();
  panel.setAttribute('aria-labelledby','wb-tab-'+id);panel.replaceChildren();panelContent(panel,id);syncSettingClasses(panel);
  for(const [key,button] of buttons){const on=key===id;button.setAttribute('aria-selected',String(on));button.tabIndex=on?0:-1;}
  syncDrafts();
 };
 const activate=(id:SettingsTabId,focus=false)=>{
  if(id!==activeTab||!panel.childElementCount){activeTab=id;repaint(id);el.scrollTop=0;}
  if(focus)buttons.get(id)?.focus({preventScroll:true});
 };
 for(const [id,labelKey] of SETTINGS_TABS){
  const label=p.t(labelKey);
  const button=bar.createEl('button',{cls:'wb-settings-tab',attr:{type:'button',role:'tab','aria-controls':'wb-settings-panel',id:'wb-tab-'+id}});
  button.createSpan({cls:'wb-settings-tab-label',text:label});
  button.createSpan({cls:'wb-settings-tab-dot',attr:{'aria-hidden':'true'}});
  settingsKey(button,'tab-'+id,label);
  buttons.set(id,button);
  button.addEventListener('click',()=>activate(id));
  button.addEventListener('keydown',event=>{
   const order=SETTINGS_TABS.map(entry=>entry[0]),index=order.indexOf(id);
   if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();activate(order[ringStep(index,event.key==='ArrowRight',order.length)],true);}
   else if(event.key==='Home'){event.preventDefault();activate(order[0],true);}
   else if(event.key==='End'){event.preventDefault();activate(order[order.length-1],true);}
  });
 }
 repaint(activeTab);
 const paintSearchHits=()=>{
  const raw=searchInput.value.trim().toLowerCase();
  searchHits.replaceChildren();
  if(!raw){searchHits.hidden=true;return;}
  const terms=raw.split(/\s+/).filter(Boolean);
  const matched=searchDefs.filter(entry=>{
   const hay=[entry.name,entry.desc,tabLabelMap.get(entry.tab)||'',...entry.aliases].join(' ').toLowerCase();
   return terms.every(term=>hay.includes(term));
  });
  searchHits.hidden=false;
  if(!matched.length){
   line('p',searchHits,'wb-hint wb-settings-search-empty',p.t('settingsSearchEmpty'));
   return;
  }
  for(const entry of matched.slice(0,8)){
   const hit=searchHits.createEl('button',{cls:'wb-settings-search-hit',attr:{type:'button'}});
   const main=hit.createSpan({cls:'wb-settings-search-main'});
   main.createSpan({cls:'wb-settings-search-name',text:entry.name});
   if(entry.desc)main.createSpan({cls:'wb-settings-search-desc',text:entry.desc});
   hit.createSpan({cls:'wb-chip wb-settings-search-tab',text:tabLabelMap.get(entry.tab)||''});
   hit.addEventListener('click',()=>{
    searchInput.value='';
    searchHits.hidden=true;
    if(entry.fold)editor.openFolds.add(entry.fold);
    activeTab=entry.tab;
    repaint(entry.tab);
    const target=panel.querySelector<HTMLElement>('[data-wb-setting="'+entry.key+'"]');
    target?.scrollIntoView({block:'center'});
    target?.focus();
   });
  }
 };
 searchInput.addEventListener('input',paintSearchHits);
 searchInput.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&searchInput.value){event.preventDefault();event.stopPropagation();searchInput.value='';paintSearchHits();}
  else if(event.key==='Enter'&&!event.isComposing){
   const first=searchHits.querySelector<HTMLButtonElement>('.wb-settings-search-hit');
   if(first){event.preventDefault();first.click();}
  }
 });
 panel.addEventListener('input',syncDrafts);
 panel.addEventListener('change',syncDrafts);

 const status=line('div',el,'wb-settings-feedback');status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');editor.feedback();
}

import { ExtraButtonComponent, Setting, type ButtonComponent } from 'obsidian';
import type HomePlugin from './main';
import { openSettings } from './feature-api';
import { coreDailyConfig } from './features/capture';
import { cleanListName, readLists, writeLists, type ListSetting } from './workbench/lists';
import { settingsEditor, SettingsEditor, settingsError, settingsKey } from './settings-ui';
import { normalizePath } from './source';
import { normalizeFolderList, normalizeFrontmatterKey, normalizePendingValues, normalizeSectionHeading } from './settings';
import { SHORTCUT_GROUPS, renderShortcutList } from './shortcut-help';
import { icon, ringStep } from './view/dom';
import { GoalFolderPickerModal } from './view/modals/pickers';
import { renderRecordLinkSettings } from './record-link-settings';

function chip(text:string){const el=createSpan();el.className='wb-chip';el.textContent=text;return el;}
function line(tag:'p'|'div',parent:HTMLElement,className:string,text=''){const el=parent.createEl(tag);el.className=className;el.textContent=text;return el;}

function dailyDescription(p:HomePlugin,editor:SettingsEditor){
 const fragment=createFragment();const addLine=(text:string,warning=false)=>{const el=fragment.createDiv();el.className=warning?'wb-daily-status is-warning':'wb-daily-status';el.textContent=text;return el;};
 addLine('任务写入日记「## '+p.settings.sections.workbench+'」，记录写入「## '+p.settings.sections.records+'」。');
 const daily=coreDailyConfig(p.app,p.settings.dailySource);
 if(!daily){addLine('尚未启用核心日记或 Periodic Notes，也未手动指定日记目录，工作台暂时无法读写日记。',true);return fragment;}
 const sourceLabel=daily.source==='manual'?'手动配置':daily.source==='periodic'?'Periodic Notes':'核心日记';
 const chips=fragment.createDiv();chips.className='wb-daily-chips';chips.append(chip('来源 '+sourceLabel),chip('目录 '+(daily.folder.path||'库根目录')),chip('格式 '+daily.format));if(daily.template)chips.append(chip('模板 '+daily.template.path));
 const missing=[...(daily.folder.path?[daily.folder.path]:[]),...(daily.template?[daily.template.path]:[])].filter(path=>!p.data.allowed(path));
 if(missing.length){const excluded=missing.filter(path=>p.settings.policy.excludePaths.some(root=>path===root||path.startsWith(root+'/')));const warning=addLine('日记来源不可访问：'+missing.join('、'),true);addLine('被排除的目录不出现在工作台；私密目录与凭据始终排除。',true);if(excluded.length){const fix=warning.createEl('button');fix.type='button';fix.className='wb-daily-fix';fix.textContent='从排除目录中移除';settingsKey(fix,'daily-allow');fix.addEventListener('click',()=>{void editor.commit(()=>{const before=[...p.settings.policy.excludePaths];p.settings.policy.excludePaths=before.filter(root=>!excluded.some(path=>path===root||path.startsWith(root+'/')));return()=>{p.settings.policy.excludePaths=before;};});});}}
 else if(daily.template&&!p.app.vault.getFileByPath(daily.template.path)){addLine('日记模板文件不存在：'+daily.template.path,true);}
 else addLine('日记来源可用');
 return fragment;
}

type SettingsTabId='general'|'lists'|'entries'|'access'|'help';
const SETTINGS_TABS:readonly [SettingsTabId,string][]=[['general','常规'],['lists','清单'],['entries','记录双链'],['access','排除目录'],['help','帮助']];
let activeTab:SettingsTabId='general';

function pendingDrafts(id:SettingsTabId,editor:SettingsEditor,p:HomePlugin):boolean{
 const filled=(key:string)=>!!editor.drafts.get(key)?.trim();
 const changed=(key:string,current:string)=>{const value=editor.drafts.get(key);return value!==undefined&&value!==current;};
 if(id==='general'){
  if(changed('wip-limit',String(p.settings.wipLimit)))return true;
  if(changed('stale-days',String(p.settings.staleDays)))return true;
  if(changed('section-records',p.settings.sections.records))return true;
  if(changed('section-workbench',p.settings.sections.workbench))return true;
  if(changed('daily-folder',p.settings.dailySource.folder))return true;
  if(changed('daily-format',p.settings.dailySource.format))return true;
  if(changed('distill-folder',p.settings.distill.defaultFolder))return true;
  if(changed('review-vault-folders',p.settings.reviewVaultFolders.join('\n')))return true;
  if(changed('review-fm-property',p.settings.reviewFrontmatter.property))return true;
  if(changed('review-fm-pending-values',p.settings.reviewFrontmatter.pendingValues.join(', ')))return true;
  if(changed('review-fm-defer-property',p.settings.reviewFrontmatter.deferProperty))return true;
  if(changed('vault-tasks-folders',p.settings.vaultTasks.folders.join('\n')))return true;
  return false;
 }
 if(id==='lists')return filled('list-name');
 if(id==='entries')return [...editor.drafts.keys()].some(key=>key.startsWith('record-link-')&&filled(key));
 if(id==='access')return (['excludePaths'] as const).some(key=>{const value=editor.drafts.get(key);return value!==undefined&&value!==p.settings.policy[key].join('\n');});
 return false;
}

function rows(parent:HTMLElement){const el=parent.createDiv();el.className='wb-settings-rows';return el;}

function listSettings(parent:HTMLElement,p:HomePlugin,editor:SettingsEditor){
 const persist=(lists:ListSetting[],focus?:string,done?:()=>void)=>{void editor.commit(()=>{const before=p.settings.featureSettings.lists;writeLists(p.settings,lists);return()=>{if(before===undefined)delete p.settings.featureSettings.lists;else p.settings.featureSettings.lists=before;};},done,focus);};
 const lists=readLists(p.settings);
 for(const [index,list] of lists.entries()){
  const up=updown(index>0,()=>{const next=readLists(p.settings);[next[index-1],next[index]]=[next[index],next[index-1]];persist(next,'list-toggle-'+list.name);},'上移','list-up-'+list.name);
  const down=updown(index<lists.length-1,()=>{const next=readLists(p.settings);[next[index+1],next[index]]=[next[index],next[index+1]];persist(next,'list-toggle-'+list.name);},'下移','list-down-'+list.name);
  const del=updown(lists.length>1,()=>{const next=readLists(p.settings).filter(item=>item.name!==list.name);persist(next,'list-name');},'删除','list-del-'+list.name);
  new Setting(parent).setName(list.name)
   .setDesc(list.hidden?'已隐藏：不出现在清单选择器中，任务仍计入全部任务。':'')
   .addExtraButton(up).addExtraButton(down).addExtraButton(del)
   .addToggle(toggle=>{settingsKey(toggle.toggleEl,'list-toggle-'+list.name,(list.hidden?'显示':'隐藏')+'清单'+list.name);toggle.setValue(!list.hidden).setTooltip(list.hidden?'显示清单':'隐藏清单').onChange(value=>{const next=readLists(p.settings);const target=next.find(item=>item.name===list.name);if(target)target.hidden=!value;persist(next,'list-toggle-'+list.name);});});
 }
 let nameInput:HTMLInputElement|undefined;
 const add=()=>{
   const name=cleanListName(nameInput?.value||'');
   if(!name){error.textContent='请输入 1–40 字、不含标记的清单名称。';nameInput?.setAttribute('aria-invalid','true');return;}
   const next=readLists(p.settings);if(next.some(item=>item.name===name)){error.textContent='已有同名清单，请使用其他名称。';nameInput?.setAttribute('aria-invalid','true');return;}
   next.push({name,hidden:false});persist(next,'list-name',()=>editor.drafts.delete('list-name'));
 };
 const row=new Setting(parent).setName('新建清单').setDesc('名称对应日记「## '+p.settings.sections.workbench+'」下的小节标题。手写的新清单也会自动出现。').addText(input=>{nameInput=input.inputEl;settingsKey(nameInput,'list-name','新清单名称');input.setPlaceholder('清单名称').setValue(editor.draft('list-name','')).onChange(value=>{editor.drafts.set('list-name',value);error.textContent='';nameInput?.removeAttribute('aria-invalid');});nameInput.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();add();}});})
  .addButton(button=>{settingsKey(button.buttonEl,'list-add');button.setButtonText('添加').onClick(add);});
 const error=settingsError(row.infoEl);error.id='wb-list-name-error';nameInput?.setAttribute('aria-describedby',error.id);
}
function updown(enabled:boolean,action:()=>void,label:string,focus:string){return (component:ExtraButtonComponent)=>{const el=component.extraSettingsEl;el.textContent='';el.classList.add('wb-list-move');const button=el.createEl('button');button.type='button';button.textContent=label;button.disabled=!enabled;button.dataset.wbFocus=focus;settingsKey(button,focus,label+focus.replace(/^list-(up|down|del)-/,''));button.addEventListener('click',action);};}

export function renderHomeSettings(el:HTMLElement,p:HomePlugin,redisplay:()=>void){
 const editor=settingsEditor(el,p,redisplay);
 if(!editor.redrawing)editor.drafts.clear();
 el.replaceChildren();el.classList.add('wb-settings');
 el.classList.toggle('wb-follow-obsidian',p.settings.theme==='obsidian');
 line('p',el,'wb-settings-lead','任务与记录保存在日记里；这里配置来源、清单与记录双链。多数改动即时生效，排除目录修改后需点击应用。');
 const paths=(parent:HTMLElement,key:'excludePaths',name:string,description:string)=>{
  const saved=p.settings.policy[key].join('\n');let value=editor.draft(key,saved);
  const row=new Setting(parent).setName(name).setDesc(description);row.nameEl.append(chip(p.settings.policy[key].length+' 项已生效'));
  let area:HTMLTextAreaElement;let apply:ButtonComponent;let discard:ButtonComponent;
  row.addTextArea(input=>{area=input.inputEl;settingsKey(area,key,name);area.rows=4;input.setValue(value).onChange(next=>{value=next;editor.drafts.set(key,next);apply.setDisabled(next===saved);discard.setDisabled(next===saved);error.textContent=next===saved?'':'尚未应用';error.classList.add('is-pending');area.removeAttribute('aria-invalid');});});
  const error=settingsError(row.infoEl);error.id='wb-policy-error-'+key;
  if(value!==saved){error.textContent='尚未应用';error.classList.add('is-pending');}
  row.addButton(button=>{apply=button;settingsKey(button.buttonEl,'apply-'+key,'应用'+name);button.setButtonText('应用').setDisabled(value===saved).onClick(()=>{
   const next=[...new Set(value.split(/\r?\n/).map(path=>path.trim()).filter(Boolean))];
   if(next.some(path=>!normalizePath(path))){error.classList.remove('is-pending');error.textContent='请填写库内相对路径，不使用盘符或 ..。';area.setAttribute('aria-invalid','true');area.focus();return;}
   const normalized=next.map(path=>normalizePath(path)!);
   void editor.commit(()=>{const before={value:p.settings.policy[key],cards:p.settings.cards,history:p.settings.history,featureSettings:p.settings.featureSettings};p.settings.policy[key]=normalized;return()=>{p.settings.policy[key]=before.value;p.settings.cards=before.cards;p.settings.history=before.history;p.settings.featureSettings=before.featureSettings;};},()=>editor.drafts.delete(key),key);
  });});
  row.addButton(button=>{discard=button;settingsKey(button.buttonEl,'discard-'+key,'还原'+name+'输入');button.setButtonText('还原输入').setDisabled(value===saved).onClick(()=>{editor.drafts.delete(key);editor.redraw(key);});});
  area!.setAttribute('aria-describedby',error.id);
 };

 const bar=el.createDiv({cls:'wb-settings-tabs'});
 bar.setAttribute('role','tablist');bar.setAttribute('aria-label','设置分区');
 const panel=el.createDiv({cls:'wb-settings-panel'});
 panel.id='wb-settings-panel';panel.setAttribute('role','tabpanel');

 function section(parent:HTMLElement,text:string){const item=new Setting(parent).setName(text).setHeading();item.settingEl.classList.add('wb-settings-group');return item.settingEl;}
 function panelContent(parent:HTMLElement,id:SettingsTabId){
  if(id==='general'){
   const common=rows(parent);
   new Setting(common).setName('工作台主题').addDropdown(dropdown=>{
    settingsKey(dropdown.selectEl,'workbench-theme','工作台主题');
    dropdown.addOption('builtin','工作台内置').addOption('obsidian','跟随 Obsidian').setValue(p.settings.theme);
    dropdown.onChange(value=>{
     if(value!=='builtin'&&value!=='obsidian')return;
     void editor.save(()=>p.setTheme(value),'workbench-theme');
    });
   });
   new Setting(common).setName('启动时打开工作台').addToggle(x=>{settingsKey(x.toggleEl,'startup','启动时打开工作台');x.setValue(p.settings.openOnStartup).onChange(value=>{void editor.commit(()=>{const before=p.settings.openOnStartup;p.settings.openOnStartup=value;return()=>{p.settings.openOnStartup=before;};},undefined,'startup');});});
   new Setting(common).setName('文章内显示批注下划线').setDesc('在阅读文章时用虚线下划线与角标回显工作台批注，不改动原笔记文件。').addToggle(x=>{settingsKey(x.toggleEl,'note-annotation-decorations','文章内显示批注下划线');x.setValue(p.settings.noteAnnotationDecorations).onChange(value=>{void editor.commit(()=>{const before=p.settings.noteAnnotationDecorations;p.settings.noteAnnotationDecorations=value;return()=>{p.settings.noteAnnotationDecorations=before;};},()=>p.refreshNoteAnnotations(),'note-annotation-decorations');});});
   new Setting(common).setName('粘贴链接时自动获取网页标题').setDesc('粘贴公开网页链接后在后台补全 Markdown 标题，跳过本地与含敏感参数的链接，不阻塞提交。').addToggle(x=>{settingsKey(x.toggleEl,'auto-fetch-link-title','粘贴链接时自动获取网页标题');x.setValue(p.settings.autoFetchLinkTitle).onChange(value=>{void editor.commit(()=>{const before=p.settings.autoFetchLinkTitle;p.settings.autoFetchLinkTitle=value;return()=>{p.settings.autoFetchLinkTitle=before;};},undefined,'auto-fetch-link-title');});});
   const wip=new Setting(common).setName('同时进行中任务上限提示').setDesc('默认 3 项。设为 0 关闭提示。');
   wip.addText(field=>{
    const input=field.inputEl;
    input.type='number';input.min='0';input.max='99';input.step='1';
    settingsKey(input,'wip-limit','同时进行中任务上限提示');
    field.setValue(editor.draft('wip-limit',String(p.settings.wipLimit)));
    field.onChange(value=>editor.drafts.set('wip-limit',value));
    const error=settingsError(wip.infoEl);
    error.id='wb-wip-limit-error';
    input.setAttribute('aria-describedby',error.id);
    input.addEventListener('change',()=>{
     const value=input.valueAsNumber;
     if(!Number.isInteger(value)||value<0||value>99){
      error.textContent='请输入 0 到 99 的整数。';input.setAttribute('aria-invalid','true');return;
     }
     input.removeAttribute('aria-invalid');error.textContent='';
     if(value===p.settings.wipLimit){editor.drafts.delete('wip-limit');return;}
     void editor.commit(()=>{
      const before=p.settings.wipLimit;
      p.settings.wipLimit=value;
      return()=>{p.settings.wipLimit=before;};
     },()=>editor.drafts.delete('wip-limit'),'wip-limit');
    });
   });
   const stale=new Setting(common).setName('静置任务分拣提醒（天）').setDesc('无日期且未聚焦的待办超过该天数时提示分拣；设为 0 关闭。');
   stale.addText(field=>{
    const input=field.inputEl;
    input.type='number';input.min='0';input.max='365';input.step='1';
    settingsKey(input,'stale-days','静置任务分拣提醒天数');
    field.setValue(editor.draft('stale-days',String(p.settings.staleDays)));
    field.onChange(value=>editor.drafts.set('stale-days',value));
    const error=settingsError(stale.infoEl);
    error.id='wb-stale-days-error';
    input.setAttribute('aria-describedby',error.id);
    input.addEventListener('change',()=>{
     const value=input.valueAsNumber;
     if(!Number.isInteger(value)||value<0||value>365){error.textContent='请输入 0 到 365 的整数。';input.setAttribute('aria-invalid','true');return;}
     input.removeAttribute('aria-invalid');error.textContent='';
     if(value===p.settings.staleDays){editor.drafts.delete('stale-days');return;}
     void editor.commit(()=>{const before=p.settings.staleDays;p.settings.staleDays=value;return()=>{p.settings.staleDays=before;};},()=>editor.drafts.delete('stale-days'),'stale-days');
    });
   });

   new Setting(common).setName('长期目标目录')
    .setDesc(p.data.allowed(p.goals.folder)?p.goals.folder:'当前目录不可用')
    .addButton(choice=>{
     settingsKey(choice.buttonEl,'long-term-goals-folder','选择长期目标目录');
     choice.buttonEl.setAttribute('aria-haspopup','dialog');
     choice.setButtonText('选择目录').onClick(()=>void new GoalFolderPickerModal(p,folder=>{
      void editor.save(()=>p.setGoalFolder(folder),'long-term-goals-folder');
     }).load());
    });

   section(parent,'日记来源与章节');
   const dailyGroup=rows(parent);
   new Setting(dailyGroup).setName('日记来源与模板').setDesc(dailyDescription(p,editor)).addButton(x=>{settingsKey(x.buttonEl,'daily-settings');x.setButtonText('打开日记设置').onClick(()=>openSettings(p.app,'daily-notes'));});
   new Setting(dailyGroup).setName('记录章节名').setDesc('二级标题名称，默认「记录」，可改为 Log / Journal 等。').addText(field=>{
    settingsKey(field.inputEl,'section-records','记录章节名');
    field.setPlaceholder('记录').setValue(editor.draft('section-records',p.settings.sections.records));
    field.onChange(value=>editor.drafts.set('section-records',value));
    field.inputEl.addEventListener('change',()=>{
     const next=normalizeSectionHeading(field.getValue(),'记录');
     if(next===p.settings.sections.records){editor.drafts.delete('section-records');return;}
     void editor.commit(()=>{const before=p.settings.sections.records;p.settings.sections.records=next;return()=>{p.settings.sections.records=before;};},()=>editor.drafts.delete('section-records'),'section-records');
    });
   });
   new Setting(dailyGroup).setName('任务章节名').setDesc('二级标题名称，默认「工作台」，可改为 Tasks / Workbench 等。').addText(field=>{
    settingsKey(field.inputEl,'section-workbench','任务章节名');
    field.setPlaceholder('工作台').setValue(editor.draft('section-workbench',p.settings.sections.workbench));
    field.onChange(value=>editor.drafts.set('section-workbench',value));
    field.inputEl.addEventListener('change',()=>{
     const next=normalizeSectionHeading(field.getValue(),'工作台');
     if(next===p.settings.sections.workbench){editor.drafts.delete('section-workbench');return;}
     void editor.commit(()=>{const before=p.settings.sections.workbench;p.settings.sections.workbench=next;return()=>{p.settings.sections.workbench=before;};},()=>editor.drafts.delete('section-workbench'),'section-workbench');
    });
   });
   const dailyDir=new Setting(dailyGroup).setName('手动指定日记目录（可选）').setDesc('留空时自动探测核心日记或 Periodic Notes。填入后优先使用该目录与格式。');
   const dailyError=settingsError(dailyDir.infoEl);dailyError.id='wb-daily-folder-error';
   dailyDir.addText(field=>{
    settingsKey(field.inputEl,'daily-folder','手动日记目录');
    field.inputEl.setAttribute('aria-describedby',dailyError.id);
    field.setPlaceholder('例如 Daily').setValue(editor.draft('daily-folder',p.settings.dailySource.folder));
    field.onChange(value=>{editor.drafts.set('daily-folder',value);dailyError.textContent='';field.inputEl.removeAttribute('aria-invalid');});
    field.inputEl.addEventListener('change',()=>{
     const raw=field.getValue().trim();
     const next=raw?normalizePath(raw):'';
     if(next===null){dailyError.textContent='请填写库内相对路径，不使用盘符或 ..。';field.inputEl.setAttribute('aria-invalid','true');return;}
     if(next===p.settings.dailySource.folder){editor.drafts.delete('daily-folder');return;}
     void editor.commit(()=>{const before=p.settings.dailySource.folder;p.settings.dailySource.folder=next;return()=>{p.settings.dailySource.folder=before;};},()=>editor.drafts.delete('daily-folder'),'daily-folder');
    });
   }).addText(field=>{
    settingsKey(field.inputEl,'daily-format','手动日记格式');
    field.setPlaceholder('YYYY-MM-DD').setValue(editor.draft('daily-format',p.settings.dailySource.format));
    field.onChange(value=>editor.drafts.set('daily-format',value));
    field.inputEl.addEventListener('change',()=>{
     const next=field.getValue().trim();
     if(next===p.settings.dailySource.format){editor.drafts.delete('daily-format');return;}
     void editor.commit(()=>{const before=p.settings.dailySource.format;p.settings.dailySource.format=next;return()=>{p.settings.dailySource.format=before;};},()=>editor.drafts.delete('daily-format'),'daily-format');
    });
   });

   section(parent,'知识沉淀、回顾与跨库任务');
   const kmGroup=rows(parent);
   const distillDir=new Setting(kmGroup).setName('沉淀默认新笔记目录（可选）').setDesc('「沉淀到笔记」新建笔记时的默认目录，留空则默认根目录或每次手选。');
   const distillError=settingsError(distillDir.infoEl);distillError.id='wb-distill-folder-error';
   distillDir.addText(field=>{
    settingsKey(field.inputEl,'distill-folder','沉淀默认目录');
    field.inputEl.setAttribute('aria-describedby',distillError.id);
    field.setPlaceholder('例如 Notes').setValue(editor.draft('distill-folder',p.settings.distill.defaultFolder));
    field.onChange(value=>{editor.drafts.set('distill-folder',value);distillError.textContent='';field.inputEl.removeAttribute('aria-invalid');});
    field.inputEl.addEventListener('change',()=>{
     const raw=field.getValue().trim();
     const next=raw?normalizePath(raw):'';
     if(next===null){distillError.textContent='请填写库内相对路径，不使用盘符或 ..。';field.inputEl.setAttribute('aria-invalid','true');return;}
     if(next===p.settings.distill.defaultFolder){editor.drafts.delete('distill-folder');return;}
     void editor.commit(()=>{const before=p.settings.distill.defaultFolder;p.settings.distill.defaultFolder=next;return()=>{p.settings.distill.defaultFolder=before;};},()=>editor.drafts.delete('distill-folder'),'distill-folder');
    });
   });
   new Setting(kmGroup).setName('沉淀时附加来源链接').setDesc('写入目标笔记时在末尾附带原日记记录双链。').addToggle(toggle=>{
    settingsKey(toggle.toggleEl,'distill-source','沉淀时附加来源链接');
    toggle.setValue(p.settings.distill.includeSourceLink).onChange(value=>{
     void editor.commit(()=>{const before=p.settings.distill.includeSourceLink;p.settings.distill.includeSourceLink=value;return()=>{p.settings.distill.includeSourceLink=before;};},undefined,'distill-source');
    });
   });
   new Setting(kmGroup).setName('回顾笔记目录').setDesc('用于「高亮摘录」抽样；关闭下方属性管理时也用于「待消化笔记」。每行一个目录，含子目录。').addTextArea(area=>{
    settingsKey(area.inputEl,'review-vault-folders','回顾笔记目录');
    area.inputEl.rows=2;
    area.setPlaceholder('Inbox\nClippings').setValue(editor.draft('review-vault-folders',p.settings.reviewVaultFolders.join('\n')));
    area.onChange(value=>editor.drafts.set('review-vault-folders',value));
    area.inputEl.addEventListener('change',()=>{
     const next=normalizeFolderList(area.getValue().split(/\r?\n/));
     if(JSON.stringify(next)===JSON.stringify(p.settings.reviewVaultFolders)){editor.drafts.delete('review-vault-folders');return;}
     void editor.commit(()=>{const before=[...p.settings.reviewVaultFolders];p.settings.reviewVaultFolders=next;return()=>{p.settings.reviewVaultFolders=before;};},()=>editor.drafts.delete('review-vault-folders'),'review-vault-folders');
    });
   });
   const fmRule=p.settings.reviewFrontmatter;
   new Setting(kmGroup).setName('按 Frontmatter 属性管理待消化笔记').setDesc('开启后在工作台允许访问的全部目录中，按下方属性正向筛选「待消化笔记」（未设置该属性的笔记不纳入）。').addToggle(toggle=>{
    settingsKey(toggle.toggleEl,'review-fm-enabled','启用 Frontmatter 属性管理');
    toggle.setValue(fmRule.enabled).onChange(value=>{
     void editor.commit(()=>{
      const before=structuredClone(p.settings.reviewFrontmatter);
      p.settings.reviewFrontmatter={...before,enabled:value};
      return()=>{p.settings.reviewFrontmatter=before;};
     },undefined,'review-fm-enabled');
    });
   });
   if(fmRule.enabled){
    new Setting(kmGroup).setName('状态属性名').addText(field=>{
     settingsKey(field.inputEl,'review-fm-property','状态属性名');
     field.setPlaceholder('wb-status').setValue(editor.draft('review-fm-property',fmRule.property));
     field.onChange(value=>editor.drafts.set('review-fm-property',value));
     field.inputEl.addEventListener('change',()=>{
      const next=normalizeFrontmatterKey(field.getValue(),'wb-status');
      if(next===p.settings.reviewFrontmatter.property){editor.drafts.delete('review-fm-property');return;}
      void editor.commit(()=>{
       const before=structuredClone(p.settings.reviewFrontmatter);
       p.settings.reviewFrontmatter={...before,property:next};
       return()=>{p.settings.reviewFrontmatter=before;};
      },()=>editor.drafts.delete('review-fm-property'),'review-fm-property');
     });
    });
    const fold=kmGroup.createEl('details',{cls:'wb-fold wb-settings-subfold'});
    const summary=fold.createEl('summary');
    const chevron=summary.createSpan({cls:'wb-fold-chevron'});
    icon(chevron,'chevron-right');
    summary.createSpan({text:'更多属性规则'});
    summary.createSpan({cls:'wb-fold-meta',text:fmRule.pendingValues.join(', ')});
    const foldBody=fold.createDiv({cls:'wb-fold-body wb-settings-rows'});
    new Setting(foldBody).setName('待消化值').setDesc('逗号分隔，不区分大小写；命中则纳入待消化，存在该属性但为其他值时视为已消化。').addText(field=>{
     settingsKey(field.inputEl,'review-fm-pending-values','待消化值');
     field.inputEl.classList.add('wb-wide-input');
     field.setPlaceholder('todo, unread, reading, false').setValue(editor.draft('review-fm-pending-values',fmRule.pendingValues.join(', ')));
     field.onChange(value=>editor.drafts.set('review-fm-pending-values',value));
     field.inputEl.addEventListener('change',()=>{
      const next=normalizePendingValues(field.getValue());
      if(JSON.stringify(next)===JSON.stringify(p.settings.reviewFrontmatter.pendingValues)){editor.drafts.delete('review-fm-pending-values');return;}
      void editor.commit(()=>{
       const before=structuredClone(p.settings.reviewFrontmatter);
       p.settings.reviewFrontmatter={...before,pendingValues:next};
       return()=>{p.settings.reviewFrontmatter=before;};
      },()=>editor.drafts.delete('review-fm-pending-values'),'review-fm-pending-values');
     });
    });
    new Setting(foldBody).setName('暂缓日期属性').setDesc('暂缓消化时写入 YYYY-MM-DD；留空则关闭暂缓功能。').addText(field=>{
     settingsKey(field.inputEl,'review-fm-defer-property','暂缓日期属性');
     field.setPlaceholder('review_after').setValue(editor.draft('review-fm-defer-property',fmRule.deferProperty));
     field.onChange(value=>editor.drafts.set('review-fm-defer-property',value));
     field.inputEl.addEventListener('change',()=>{
      const raw=field.getValue().trim();
      const next=raw?normalizeFrontmatterKey(raw,''):'';
      if(next===p.settings.reviewFrontmatter.deferProperty){editor.drafts.delete('review-fm-defer-property');return;}
      void editor.commit(()=>{
       const before=structuredClone(p.settings.reviewFrontmatter);
       p.settings.reviewFrontmatter={...before,deferProperty:next};
       return()=>{p.settings.reviewFrontmatter=before;};
      },()=>editor.drafts.delete('review-fm-defer-property'),'review-fm-defer-property');
     });
    });
   }
   new Setting(kmGroup).setName('聚合库内其他笔记任务').setDesc('开启后在「全部任务」底部折叠展示日记以外允许目录中的未完成复选框（不向原笔记插入任何 ID）。').addToggle(toggle=>{
    settingsKey(toggle.toggleEl,'vault-tasks-enabled','聚合库内其他笔记任务');
    toggle.setValue(p.settings.vaultTasks.enabled).onChange(value=>{
     void editor.commit(()=>{const before=p.settings.vaultTasks.enabled;p.settings.vaultTasks.enabled=value;return()=>{p.settings.vaultTasks.enabled=before;};},undefined,'vault-tasks-enabled');
    });
   });
   if(p.settings.vaultTasks.enabled){
    new Setting(kmGroup).setName('库内任务限定目录（可选）').setDesc('每行一个目录；留空则扫描日记之外全部允许目录。').addTextArea(area=>{
     settingsKey(area.inputEl,'vault-tasks-folders','库内任务限定目录');
     area.inputEl.rows=2;
     area.setPlaceholder('Work\nProjects').setValue(editor.draft('vault-tasks-folders',p.settings.vaultTasks.folders.join('\n')));
     area.onChange(value=>editor.drafts.set('vault-tasks-folders',value));
     area.inputEl.addEventListener('change',()=>{
      const next=normalizeFolderList(area.getValue().split(/\r?\n/));
      if(JSON.stringify(next)===JSON.stringify(p.settings.vaultTasks.folders)){editor.drafts.delete('vault-tasks-folders');return;}
      void editor.commit(()=>{const before=[...p.settings.vaultTasks.folders];p.settings.vaultTasks.folders=next;return()=>{p.settings.vaultTasks.folders=before;};},()=>editor.drafts.delete('vault-tasks-folders'),'vault-tasks-folders');
     });
    });
   }
   return;
  }
  if(id==='lists'){
   line('p',parent,'wb-hint','控制清单选择器中的顺序与显示。隐藏清单不会删除日记或任务。');
   listSettings(rows(parent),p,editor);
   return;
  }
  if(id==='entries'){
   section(parent,'记录双链');
   renderRecordLinkSettings(parent,p,editor);
   return;
  }
  if(id==='access'){
   line('p',parent,'wb-hint','工作台覆盖整个库，排除的目录及其内容不进入工作台；私密目录与凭据始终排除。每行一个目录或文件，输入后点击应用。');
   paths(rows(parent),'excludePaths','排除的目录','每行一个目录或文件。排除后其中的笔记不再出现在任务、记录与链接候选里。');
   return;
  }
  section(parent,'使用帮助');
  line('p',parent,'wb-hint','任务最多三层：根任务 ＞ 子任务 ＞ 孙任务。层级由日记中的缩进决定。');
  new Setting(rows(parent)).setName('任务标记与快输语法').setDesc('复选框表示完成与阶段状态；级别标签表示优先级；星标表示今日聚焦；行尾日期表示截止日期。快输支持：#清单  !最高/高/中/低  @今天/明天/周一  *聚焦。');
  for(const item of SHORTCUT_GROUPS){
   new Setting(parent).setName(item.title).setHeading().settingEl.classList.add('wb-settings-subhead');renderShortcutList(parent,item.rows,'wb-settings-keys');
  }
  line('p',parent,'wb-hint','在输入框中打字时，不接管方向键或 /。');
 }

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
  panel.setAttribute('aria-labelledby','wb-tab-'+id);panel.replaceChildren();panelContent(panel,id);syncSettingClasses(panel);
  for(const [key,button] of buttons){const on=key===id;button.setAttribute('aria-selected',String(on));button.tabIndex=on?0:-1;}
  syncDrafts();
 };
 const activate=(id:SettingsTabId,focus=false)=>{
  if(id!==activeTab||!panel.childElementCount){activeTab=id;repaint(id);el.scrollTop=0;}
  if(focus)buttons.get(id)?.focus({preventScroll:true});
 };
 for(const [id,label] of SETTINGS_TABS){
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
 panel.addEventListener('input',syncDrafts);

 const status=line('div',el,'wb-settings-feedback');status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');editor.feedback();
}

(async () => {
 const expected=globalThis.qaExpectedVault;
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const out = { steps: [], skipped: [], errors: [] };
 const plugin = app.plugins.plugins['daily-workbench'];
 const leaf = app.workspace.getLeavesOfType('daily-workbench')[0];
 if(leaf)await leaf.loadIfDeferred();
 const view = leaf && leaf.view;

 try {
  const digest = (object) => Object.getOwnPropertyNames(object).sort().map(name => { const value = object[name]; return typeof value === 'function' ? name + '(' + value.toString().replace(/\s+/g, '').length + ')' : name; }).join('|');
  const fingerprint = () => JSON.stringify({
   hotkeys: digest(app.hotkeyManager),
   keymap: digest(app.keymap),
   addEventListener: String(EventTarget.prototype.addEventListener).includes('[native code]'),
   removeEventListener: String(EventTarget.prototype.removeEventListener).includes('[native code]')
  });
  if (globalThis.qaRealmFingerprint) {
   const current = fingerprint();
   if (current !== globalThis.qaRealmFingerprint) out.errors.push('realm-hygiene: 运行环境指纹与首轮基线不一致，疑似探针补丁泄漏（重启测试库 Obsidian 可清除）');
   else out.steps.push('realm-hygiene');
  } else {
   globalThis.qaRealmFingerprint = fingerprint();
   out.steps.push('realm-fingerprint');
  }
 } catch (error) { out.errors.push('realm-hygiene: ' + error.message); }

 try {
  if (window.qaHomeAccess && typeof window.qaHomeAccess.reset === 'function') {
   window.qaHomeAccess.reset();
   out.steps.push('instrumentation-counters');
  } else {
   out.skipped.push('instrumentation-counters');
  }
 } catch (error) { out.errors.push('instrumentation-counters: ' + error.message); }

 try {
  if (plugin && plugin.settings) {
   plugin.settings.policy = { excludePaths: ['Notes/qa-excluded.md'] };
   out.steps.push('settings.policy');
  } else out.skipped.push('settings.policy');
 } catch (error) { out.errors.push('settings-policy: ' + error.message); }

 try {
  const editor=document.querySelector('.wb-detail-editor');
  if(editor){const discard=()=>[...editor.querySelectorAll('.wb-modal-gate button')].find(button=>button.textContent==='放弃修改');if(discard())discard().click();else{editor.querySelector('[aria-label="关闭任务详情"]')?.click();discard()?.click();}out.steps.push('closed-task-detail');}
  const leftovers = Array.from(document.querySelectorAll('.modal-container'));
  for (const modal of leftovers) {
   const discard=()=>[...modal.querySelectorAll('.wb-gate button')].find(button=>button.textContent.trim()==='放弃修改');
   if(discard())discard().click();else{modal.querySelector('.modal-close-button, .modal-header-button')?.click();discard()?.click();}
  }
  if (leftovers.length) {
   for(let attempt=0;attempt<40&&leftovers.some(modal=>modal.isConnected);attempt++)await new Promise(resolve=>setTimeout(resolve,25));
   if(leftovers.some(modal=>modal.isConnected))throw Error('无法通过关闭操作清理弹窗');
   out.steps.push('closed-overlays:' + leftovers.length);
  }
 } catch (error) { out.errors.push('overlays: ' + error.message); }

 try {
  if (plugin && plugin.settings && plugin.settings.taskViews) {
   plugin.settings.taskViews = {};
   out.steps.push('settings.taskViews');
  } else {
   out.skipped.push('settings.taskViews');
  }
  if (view && view.taskViews && typeof view.taskViews.clear === 'function') {
   view.taskViews.clear();
   out.steps.push('view.taskViews');
  }
  if (plugin && plugin.settings) {
   plugin.settings.recordView = { text: '', range: 'all', limit: 20 };
   if (typeof plugin.setRecordPrivacy === 'function') plugin.setRecordPrivacy(false);
   else plugin.settings.recordPrivacy = false;
   out.steps.push('settings.recordView');
  } else {
   out.skipped.push('settings.recordView');
  }
 } catch (error) { out.errors.push('taskViews: ' + error.message); }

 try {
  if (view) {
   view.pendingFocus=undefined;view.searchOpen={};
   view.selecting=undefined;view.selectAnchor=undefined;view.clipboard=undefined;view.gate=undefined;view.echo=undefined;
   view.undoAction=undefined;view.recordUndo=undefined;view.stepAdd=undefined;view.quickError=undefined;
   view.collapsedSteps?.clear();view.expandedRecords?.clear();
   view.records?.restoreRecordView?.();
   if (view.records) view.records.captureDate = undefined;
   if ('recordText' in view) view.recordText = '';
   if ('recordRange' in view) view.recordRange = 'all';
   if ('recordLimit' in view) view.recordLimit = 20;
   if ('recordMessage' in view) view.recordMessage = '';
   if ('message' in view) view.message = '';
   if ('rowError' in view) view.rowError = undefined;
   out.steps.push('view-search-filter');
  } else {
   out.skipped.push('view-search-filter');
  }
 } catch (error) { out.errors.push('view-search-filter: ' + error.message); }

 try {
  if (view) {
   view.mode = 'dual';
   view.boardGroup = 'stage';
   view.taskScope = { scope: 'smart', smart: 'focus' };
   if (plugin && plugin.settings && plugin.settings.layout) {
    delete plugin.settings.layout.recordsRailCollapsed;
    delete plugin.settings.layout.includeGoalTasks;
   }
   if (plugin && plugin.settings) {
    plugin.settings.projectGoalTasks = true;
    plugin.settings.focusChime = false;
    plugin.settings.protocolEnabled = true;
    plugin.settings.periodNotes = { heading: '周期复盘', weekly: { folder: '', format: '', template: '' }, monthly: { folder: '', format: '', template: '' }, yearly: { folder: '', format: '', template: '' } };
    delete plugin.settings.onboardingSandbox;
    plugin.settings.onboardingDismissed = false;
    plugin.onboardingSharedPreviewed = false;
   }
   if (plugin && plugin.focus && typeof plugin.focus.clear === 'function') plugin.focus.clear();
   if (plugin && plugin.focus && typeof plugin.focus.resetPreference === 'function') plugin.focus.resetPreference();
   try { app.saveLocalStorage('daily-workbench:focus-session', null); } catch {}
   try { app.saveLocalStorage('daily-workbench:focus-pref', null); } catch {}
   out.steps.push('layout-mode:dual');
  } else {
   out.skipped.push('layout-mode');
  }
 } catch (error) { out.errors.push('layout-mode: ' + error.message); }

 try {
  if (plugin && typeof plugin.savePrefs === 'function') await plugin.savePrefs();
 } catch (error) { out.errors.push('baseline-savePrefs: ' + error.message); }
 try {
  if (view) {
   await view.render();
   out.steps.push('baseline-render');
  }
 } catch (error) { out.errors.push('baseline-render: ' + error.message); }
 try {
  if (view) {
   const root=view.contentEl;
   const draft=root.querySelector('[data-wb-focus="quick-add"]');if(draft){draft.value='';draft.dispatchEvent(new Event('input',{bubbles:true}));}
   out.steps.push('quick-add-draft');
  }
 } catch (error) { out.errors.push('baseline-quick-add: ' + error.message); }
 try {
  const composer=view&&view.contentEl?view.contentEl.querySelector('[data-wb-focus="capture-input"]'):null;
  if(composer){composer.dispatchEvent(new FocusEvent('focus'));composer.dispatchEvent(new FocusEvent('blur'));out.steps.push('record-composer');}
  else out.skipped.push('record-composer');
 } catch(error) { out.errors.push('record-composer: '+error.message); }
 return JSON.stringify(out);
})()

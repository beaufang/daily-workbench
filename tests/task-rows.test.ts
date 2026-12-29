// @vitest-environment jsdom
import type { FocusState } from '../src/workbench/focus-timer';
import { emptyTaskView } from '../src/task-view-settings';
import { splitStates } from '../src/workbench/query';
import type { LongTermGoal } from '../src/workbench/long-term-goals';
import { Component } from 'obsidian';
import { render } from 'preact';
import { afterEach, expect, it, vi } from 'vitest';
import type HomePlugin from '../src/main';
import { defaultSettings } from '../src/settings';
import { scanWorkbench, type WorkbenchRecord } from '../src/workbench/parse';
import { TasksPane } from '../src/view/tasks-pane';
import { ViewSession } from '../src/view/session';

vi.mock('../src/features/capture',()=>({}));
vi.mock('../src/view/goal-panel',()=>({GoalPanel:class{}}));
vi.mock('../src/view/task-parts',()=>({
 structureReason:()=>'',canHostChildren:(row:WorkbenchRecord)=>row.depth<3,
 attachTaskFormatKeys:()=>vi.fn(),attachLinkTitlePaste:vi.fn(),
 attachQuickTaskSuggest:()=>({dispose:vi.fn(),justSelected:()=>false,dismiss:vi.fn()})
}));

const today='2026-12-10';
const first='- [ ] 计划 📅 '+today+' <!-- wb:id=first -->';
const children=['  - [/] 子任务 <!-- wb:id=child -->','    - [ ] 孙任务 <!-- wb:id=leaf -->'];
function setup(){
 const root=document.createElement('div');document.body.append(root);
 const row=scanWorkbench(['## 工作台','### 工作',first,...children].join('\n'),'Daily/'+today+'.md').items[0];
 const session=new ViewSession();
 const shell={contentEl:root,render:vi.fn(),viewId:1};
 const plugin={
  settings:defaultSettings(),t:(key:string)=>key,focus:{state:null},workbench:{display:(row:WorkbenchRecord)=>row.title,capture:{environment:{now:()=>new Date(2026,11,10)}}}
 } as unknown as HomePlugin;
 const pane=new TasksPane(plugin,session,shell as unknown as ConstructorParameters<typeof TasksPane>[2]);
 const component=new Component();
 pane['taskRender']=component;
 pane['renderAbort']=new AbortController();
 pane.renderInline=vi.fn(async(_key:string,text:string)=>{const el=document.createElement('span');el.textContent=text;return el;});
 const draw=async(flat=false)=>{
  const paints:Array<()=>Promise<void>>=[];
  render(pane['taskRow'](row,component,today,{query:'',smart:false,flat},paints),root);
  for(const paint of paints)await paint();
 };
 return {root,pane,row,session,shell,draw};
}

afterEach(()=>{document.body.replaceChildren();vi.clearAllMocks();});
const q=(name:string)=>document.querySelector<HTMLButtonElement>('[data-wb-focus="'+name+'"]')!;

it('preserves nesting, accessible names, metadata order and a single fold action',async()=>{
 const {root,pane,session,shell,draw}=setup();
 await draw();
 expect(Array.from(root.querySelectorAll('[data-wb-depth]')).map(el=>el.getAttribute('data-wb-depth'))).toEqual(['1','2','3']);
 const title=q('title-first');
 expect(title.textContent).toBe('计划');
 expect(document.getElementById(title.getAttribute('aria-labelledby')!)?.textContent).toBe('任务详情：计划');
 expect(q('date-first').closest('.wb-task-badges')).not.toBeNull();
 expect(q('steps-count-first').closest('.wb-row-metadata')).not.toBeNull();
 expect(q('steps-toggle-first').getAttribute('aria-expanded')).toBe('true');
 q('steps-toggle-first').click();
 expect(session.collapsedSteps.has('first')).toBe(true);
 expect(shell.render).toHaveBeenCalledOnce();
 render(null,root);await draw();
 expect(q('title-child')).toBeNull();
 expect(q('steps-toggle-first').getAttribute('aria-expanded')).toBe('false');
 render(null,root);
 pane['renderAbort']?.abort();
});

it('keeps shift selection distinct from a completion and flat rows omit the fold affordance',async()=>{
 const {root,pane,session,draw}=setup();
 await draw(true);
 expect(root.querySelector('.wb-fold-slot')).toBeNull();
 expect(root.querySelector('.wb-step-readout')).not.toBeNull();
 const toggle=vi.spyOn(pane,'toggleCheckbox').mockResolvedValue(undefined);
 q('check-first').dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true}));
 expect([...session.selecting!]).toEqual(['first']);
 expect(toggle).not.toHaveBeenCalled();
 render(null,root);
 pane['renderAbort']?.abort();
});

it('shares the due indicator with the board while retaining its own keyboard and activation behavior',()=>{
 const {root,pane,row}=setup();
 const details=vi.spyOn(pane,'details').mockImplementation(()=>{});
 render(pane['kanbanCard'](row,'stage',today,[]),root);
 const card=root.querySelector<HTMLElement>('.wb-kcard')!;
 expect(card.draggable).toBe(true);
 expect(card.querySelector('.wb-kcard-meta .wb-due-today')).not.toBeNull();
 q('title-first').click();
 expect(details).toHaveBeenCalledExactlyOnceWith(row);
 render(null,root);
});

it('binds subtask entry after mount and updates the preview and save controls without replacing the input',async()=>{
 const {root,pane,session,draw}=setup();
 Object.defineProperty(HTMLElement.prototype,'createEl',{configurable:true,value(this:HTMLElement,tag:string){const child=document.createElement(tag);this.append(child);return child;}});
 try{
  session.stepAdd='first';
  await draw();
  const input=root.querySelector<HTMLInputElement>('.wb-step-input')!;
  expect(q('step-save-first').disabled).toBe(true);
  input.value='准备 !高';
  input.dispatchEvent(new Event('input',{bubbles:true}));
  expect(q('step-save-first').disabled).toBe(false);
  expect(root.querySelector('.wb-quick-preview')?.textContent).toContain('高优先级');
  input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  expect(session.stepAdd).toBeUndefined();
 }finally{
  pane['renderAbort']?.abort();render(null,root);
  Reflect.deleteProperty(HTMLElement.prototype,'createEl');
 }
});

it('keeps quick-add input and caret stable while the parsed list, priority and preview change',()=>{
 const {root,pane}=setup();
 Object.defineProperty(HTMLElement.prototype,'createEl',{configurable:true,value(this:HTMLElement,tag:string){const child=document.createElement(tag);this.append(child);return child;}});
 try{
  pane.quickAddRow(root,'工作',today,new Date(2026,11,10,12));
  const input=root.querySelector<HTMLInputElement>('.wb-quick-input')!;
  input.focus();input.value='准备 !高 #阅读';input.setSelectionRange(1,2);
  input.dispatchEvent(new Event('input',{bubbles:true}));
  expect(q('quick-prio').textContent).toBe('高');
  expect(q('quick-list').textContent).toBe('阅读');
  expect(root.querySelector('.wb-quick-preview')?.textContent).toContain('高优先级');
  expect(document.activeElement).toBe(input);
  expect([input.selectionStart,input.selectionEnd]).toEqual([1,2]);
  input.value='准备';input.dispatchEvent(new Event('input',{bubbles:true}));
  expect(q('quick-prio').textContent).toBe('优先级');
  expect(q('quick-list').textContent).toBe('工作');
 }finally{
  pane['renderAbort']?.abort();
  Reflect.deleteProperty(HTMLElement.prototype,'createEl');
 }
});

function popupHost(root:HTMLElement){
 const anchor=root.appendChild(document.createElement('button'));
 Object.assign(document.body,{createEl:(tag:string)=>{
  const el=document.body.appendChild(document.createElement(tag));
  Object.assign(el,{showPopover:vi.fn(),hidePopover:vi.fn()});
  return el;
 }});
 return anchor;
}

it('expands tags and only drops the current selection for filters that change membership',async()=>{
 const {root,pane,session,row}=setup();
 const anchor=popupHost(root);
 const view=emptyTaskView();
 const tags=Array.from({length:12},(_,i)=>({tag:'#任务'+i,count:1}));
 const open=()=>pane['toggleFilterPopover'](anchor,'all',view,splitStates([row]),false,false,[row],0,tags);
 vi.spyOn(pane,'rememberView').mockImplementation(()=>{});
 session.selecting=new Set([row.id]);
 try{
  open();
  Array.from(document.querySelectorAll<HTMLButtonElement>('.wb-tfp-pill')).find(el=>el.textContent==='按名称')!.click();
  expect(view.query.sort).toBe('title');
  expect(session.selecting?.has(row.id)).toBe(true);
  open();
  expect(document.querySelectorAll('.wb-tfp-tag-pill')).toHaveLength(10);
  document.querySelector<HTMLButtonElement>('.wb-tfp-more')!.click();
  await Promise.resolve();
  expect(document.querySelectorAll('.wb-tfp-tag-pill')).toHaveLength(12);
  document.querySelectorAll<HTMLButtonElement>('.wb-tfp-tag-pill')[11].click();
  expect(view.query.tag).toBe('#任务11');
  expect(session.selecting).toBeUndefined();
  expect(anchor.getAttribute('aria-expanded')).toBe('false');
  open();
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  expect(document.activeElement).toBe(anchor);
  expect(document.querySelector('.wb-task-filter-popup')).toBeNull();
 }finally{pane['closeFilterPopup']();Reflect.deleteProperty(document.body,'createEl');}
});

it('wraps from the current goal to archived goals and ignores Enter during IME composition',async()=>{
 const {root,pane}=setup();
 const anchor=popupHost(root);
 const current={path:'A',title:'写作',status:'active'} as LongTermGoal;
 const archived={path:'B',title:'读书',status:'completed'} as LongTermGoal;
 const select=vi.spyOn(pane,'selectGoal').mockImplementation(()=>{});
 Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
 try{
  pane['openGoalSwitchPopover'](anchor,current,[current,archived]);
  const input=document.querySelector<HTMLInputElement>('.wb-goal-switch-search')!;
  const key=(key:string,isComposing=false)=>input.dispatchEvent(new KeyboardEvent('keydown',{key,isComposing,bubbles:true}));
  key('Enter',true);
  expect(input.isConnected).toBe(true);
  key('ArrowUp');await Promise.resolve();
  expect(document.querySelector<HTMLElement>('.is-highlighted')?.dataset.wbGoalPath).toBe('B');
  key('Enter');
  expect(select).toHaveBeenCalledExactlyOnceWith('B',true,'goal-switch');
  expect(input.isConnected).toBe(false);
 }finally{
  pane['closeFilterPopup']();Reflect.deleteProperty(HTMLElement.prototype,'scrollIntoView');
  Reflect.deleteProperty(document.body,'createEl');
 }
});

it('keeps the batch toolbar in sync through selection, busy progress and teardown',async()=>{
 const {root,pane,row,session,draw}=setup();
 const bar=document.body.appendChild(document.createElement('div'));
 Object.assign(bar,{createEl:(tag:string)=>bar.appendChild(document.createElement(tag))});
 session.selecting=new Set();
 pane['rowIndex'].set(row.id,row);
 await draw(true);
 pane.renderBatchBar(bar,root,'active');
 q('select-all').click();
 expect(bar.querySelector('.wb-batch-count')?.textContent).toBe('已选 1 项');
 expect(q('batch-copy').disabled).toBe(false);
 session.batchBusy=true;session.batchProgress={done:0,total:1};pane.syncBatchProgress();
 expect(q('batch-copy').disabled).toBe(true);
 expect(q('batch-progress').textContent).toBe('正在处理 0/1');
 pane['renderAbort']?.abort();render(null,root);
 expect(bar.querySelector('button')).toBeNull();
});

const focusState:FocusState={
 taskId:'first',taskPath:'Daily/'+today+'.md',title:'计划',mode:'countdown',phase:'paused',
 durationMs:1500000,elapsedMs:120000,startedAt:1
};

it('submits an immersive log once per save and never clears a newer draft',async()=>{
 const {root,pane,row,shell}=setup();
 let finish:(ok:boolean)=>void=()=>{};
 const logProgress=vi.fn(()=>new Promise<boolean>(resolve=>{finish=resolve;}));
 Object.assign(shell,{logProgress,notify:vi.fn()});
 pane['renderImmersiveFocus'](root,focusState,row,today);
 const input=root.querySelector<HTMLInputElement>('.wb-focus-canvas-input')!;
 const button=q('focus-canvas-log');
 input.value=' 写进展 ';
 button.click();button.click();
 expect(logProgress).toHaveBeenCalledExactlyOnceWith(row,'progress',2,'写进展');
 expect(button.disabled).toBe(true);
 input.value='下一条';finish(true);
 await vi.waitFor(()=>expect(button.disabled).toBe(false));
 expect(input.value).toBe('下一条');
 input.form!.requestSubmit();
 expect(logProgress).toHaveBeenCalledTimes(2);
 finish(true);
 await vi.waitFor(()=>expect(input.value).toBe(''));
 pane['renderAbort']?.abort();
});

it('normalizes the confirmation minutes and submits once on Enter outside IME',()=>{
 const {root,pane,row}=setup();
 const commitFocusSpent=vi.fn(async()=>{});
 const active:FocusState={...focusState,phase:'settling',spentNeedsConfirm:true};
 Object.assign(pane['plugin'],{resolvedLocale:()=>'zh',commitFocusSpent});
 const {actions}=pane['focusSettlement'](active,row,Date.now());
 render(actions,root);
 const input=root.querySelector<HTMLInputElement>('.wb-now-spent-input')!;
 expect(input.value).toBe('2');
 input.value='99999';
 const enter=(isComposing:boolean)=>input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing}));
 enter(true);
 expect(commitFocusSpent).not.toHaveBeenCalled();
 enter(false);enter(false);
 expect(commitFocusSpent).toHaveBeenCalledExactlyOnceWith(active,{ignoreConfirm:true,overrideMinutes:1440});
 render(null,root);
});

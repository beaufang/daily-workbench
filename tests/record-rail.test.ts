// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setTooltip, type WorkspaceLeaf } from 'obsidian';
import type HomePlugin from '../src/main';
import { msg, type MessageKey } from '../src/i18n';
import type { RecordEntry } from '../src/record-service';
import { RecordSidebarView } from '../src/view/record-sidebar';
import { renderRecordCalendarBody, mountSoloRecordsRail, type SoloRailOptions, type SoloRailState } from '../src/view/record-solo-rail';

const q=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>scope.querySelector<T>(selector)!;
const qa=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>Array.from(scope.querySelectorAll<T>(selector));
const key=(target:Element,value:string,init:KeyboardEventInit={})=>{const event=new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true,...init});target.dispatchEvent(event);return event;};
const type=(input:HTMLInputElement,value:string)=>{input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));};
const active=()=>document.activeElement as HTMLElement;
const entry=(path:string,date:string,text:string):RecordEntry=>({path,date,time:'09:00',heading:'',text,line:1,lastLine:1,version:'v1'});
const drag=(target:Element,name:string,data?:{types?:string[];get?:string})=>{
  const event=Object.assign(new Event(name,{bubbles:true,cancelable:true}),{dataTransfer:data?{types:data.types??[],getData:()=>data.get??''}:null});
  target.dispatchEvent(event);return event;
};

beforeAll(()=>{
  Object.defineProperty(HTMLElement.prototype,'createEl',{configurable:true,writable:true,value(this:HTMLElement,tag:string){const child=this.ownerDocument.createElement(tag);this.append(child);return child;}});
});
afterEach(()=>{document.body.replaceChildren();vi.clearAllMocks();});

function fixture(extra:Partial<SoloRailOptions>={},records?:RecordEntry[]){
  const today='2026-12-15';
  const rows=records??[entry('D/2026-12-15.md','2026-12-15','读 [[笔记A]] #阅读'),entry('D/2026-12-14.md','2026-12-14','完成 #阅读 https://example.com'),entry('D/2026-12-13.md','2026-12-13','[[笔记B]] 想法')];
  if(!records)rows[1].starred=true;
  const plugin={
    t:(key:MessageKey)=>msg('zh',key),resolvedLocale:()=>'zh',
    settings:{savedRecordFilters:[{name:'丢失',text:'',tags:[],range:'all',note:'Gone.md'},{name:'读书',text:'',tags:['#阅读'],range:'week'}]},
    data:{allowed:(path:string)=>path!=='Gone.md',treeVersion:1,policyVersion:1,hasLinkCandidates:()=>false,resolveLink:(target:string)=>({path:target+'.md'})},
  } as unknown as HomePlugin;
  const state:SoloRailState={calendarMode:'days',allTags:false,allNotes:false,savingFilter:false,confirmDelete:''};
  const host=document.createElement('div');document.body.append(host);
  const on=()=>vi.fn();
  const facets={annotation:0,annKinds:{quote:0,question:0,disagree:0,action:0,none:0},reply:0,quote:0,attachment:0,task:0,taskOpen:0,distilled:0,undistilled:rows.length};
  const handlers={onToggleCollapse:on(),onResetFilters:on(),onSelectRange:on(),onToggleStarred:on(),onSelectLink:on(),onSelectKind:on(),onSelectAnnKind:on(),onSelectDistill:on(),onSelectTag:on(),onSelectNote:on(),onPickDate:on(),onApplySaved:on(),onSaveFilter:vi.fn().mockResolvedValue(undefined),onRemoveFilter:vi.fn().mockResolvedValue(undefined),onOpenReview:on(),...extra};
  const rail=host.appendChild(document.createElement('aside'));rail.className='wb-records-rail';rail.setAttribute('aria-label',plugin.t('railAria'));
  const unmount=mountSoloRecordsRail(rail,{plugin,allRecords:rows,facets,counts:new Map([['2026-12-15',2],['2026-12-14',1]]),today,range:'all',text:'',tags:[],starred:false,state,...handlers});
  const sibling=host.appendChild(document.createElement('section'));sibling.className='wb-records-col';
  return {host,state,handlers,unmount};
}

describe('solo records rail',()=>{
  it('owns only its aside, renders counts and reports chip, range and topic selections',()=>{
    const {host,state,handlers,unmount}=fixture();
    const rail=q('.wb-records-rail',host);
    expect(Array.from(host.children,child=>child.className)).toEqual(['wb-records-rail','wb-records-col']);
    expect(rail.getAttribute('aria-label')).toBe('记录侧边栏');
    expect(qa('.wb-rail-card',rail).map(card=>card.className)).toEqual(['wb-rail-card wb-rail-overview','wb-rail-card wb-rail-calendar','wb-rail-card wb-rail-filters','wb-rail-card wb-rail-topics']);
    expect(qa('.wb-rail-stat-num',rail).map(node=>node.textContent)).toEqual(['3','2','1']);
    expect(qa('.wb-rail-range-btn',rail).map(btn=>[btn.textContent,btn.getAttribute('aria-pressed')])).toEqual([['全部','true'],['今天','false'],['7天','false'],['30天','false']]);
    const chips=qa<HTMLButtonElement>('.wb-rail-filters .wb-rail-chip',rail);
    expect(chips.map(chip=>[chip.textContent,chip.getAttribute('aria-pressed')])).toEqual([['仅星标1','false'],['仅网页链接1','false'],['仅笔记双链2','false']]);
    expect(Array.from(chips[2].children).map(el=>[el.tagName,el.className,el.textContent])).toEqual([['SPAN','wb-icon',''],['SPAN','','仅笔记双链'],['SPAN','wb-rail-chip-count','2']]);
    expect(qa('.wb-rail-topic-sec .wb-rail-chip',rail).map(chip=>[chip.textContent,chip.getAttribute('aria-label')])).toEqual([['#阅读2','#阅读（2 条）'],['笔记A1','笔记A'],['笔记B1','笔记B']]);
    chips[0].click();chips[1].click();qa('.wb-rail-range-btn',rail)[2].click();
    expect(handlers.onToggleStarred).toHaveBeenCalledTimes(1);
    expect(handlers.onSelectLink).toHaveBeenCalledExactlyOnceWith('web');
    expect(handlers.onSelectRange).toHaveBeenCalledExactlyOnceWith('week');
    qa('.wb-rail-topic-sec .wb-rail-chip',rail)[0].click();
    qa('.wb-rail-topic-sec .wb-rail-chip',rail)[2].click();
    expect(handlers.onSelectTag).toHaveBeenCalledExactlyOnceWith('#阅读');
    expect(handlers.onSelectNote).toHaveBeenCalledExactlyOnceWith('笔记B.md');
    expect(q('.wb-rail-save-trigger, .wb-rail-reset, .wb-rail-empty')).toBeNull();
    expect(state).toMatchObject({allTags:false,allNotes:false,calendarMode:'days'});
    unmount();
    expect(rail.childElementCount).toBe(0);
    expect(host.querySelector('.wb-records-col')).not.toBeNull();
  });

  it('moves the roving focus inside the grid, crosses months through the owner and restores focus',()=>{
    const {host,state}=fixture();
    const grid=q('.wb-calendar-grid',host);
    const focused=()=>q('.wb-calendar-day[tabindex="0"]',grid);
    expect(qa('.wb-calendar-day',grid)).toHaveLength(42);
    expect([focused().dataset.date,focused().dataset.wbFocus]).toEqual(['2026-12-15','rail-calendar-day']);
    expect(q('.wb-calendar-day.is-today',grid).className).toBe('wb-calendar-day is-heat-2 is-today');
    expect(q('.wb-calendar-day.is-today',grid).getAttribute('aria-label')).toBe('12月15日，2 条记录');
    expect(qa('.wb-calendar-swatch',host).map(node=>node.className)).toEqual(['wb-calendar-swatch','wb-calendar-swatch is-heat-1','wb-calendar-swatch is-heat-2','wb-calendar-swatch is-heat-3','wb-calendar-swatch is-heat-4']);
    q('[data-date="2026-12-15"]').focus();
    key(active(),'ArrowUp');
    expect([focused().dataset.date,active()]).toEqual(['2026-12-08',focused()]);
    key(active(),'ArrowUp');
    key(active(),'Home');
    expect(active().className).toBe('wb-calendar-day is-outside');
    expect(key(active(),'ArrowLeft').defaultPrevented).toBe(true);
    expect([focused().dataset.date,q('.wb-calendar-title',host).textContent,state.calendarMonth]).toEqual(['2026-11-29','2026年11月','2026-11']);
    key(active(),'PageDown');
    key(active(),'PageDown');
    expect([focused().dataset.date,q('.wb-calendar-title',host).textContent]).toEqual(['2027-01-29','2027年1月']);
    q('[aria-label="回到本月"]').click();
    expect([active(),q('.wb-calendar-title',host).textContent]).toEqual([q('[aria-label="回到本月"]'),'2026年12月']);
    key(active(),'ArrowRight',{isComposing:true});
    expect(focused().dataset.date).toBe('2026-12-15');
    q('.wb-calendar-ym').click();
    expect([qa('.wb-calendar-month',host).length,active()]).toEqual([12,q('.wb-calendar-ym')]);
    q('[data-month="2026-11"]').click();
    expect([q('.wb-calendar-title',host).textContent,active()]).toEqual(['2026年11月',q('[data-date="2026-11-01"]')]);
  });
  it('expands long topic sections from the shared state and saves the current filter once',async()=>{
    const rows=Array.from({length:13},(_,index)=>entry('D/'+index+'.md','2026-12-01','[[笔记'+index+']] #t'+index));
    let reject!:(error:Error)=>void;
    const {host,state,handlers}=fixture({range:'week',onSaveFilter:vi.fn(()=>new Promise<void>((_,fail)=>{reject=fail;}))},rows);
    const sections=qa('.wb-rail-topic-sec',host);
    expect(sections.map(section=>section.querySelectorAll('.wb-rail-chip').length)).toEqual([12,8]);
    expect(qa('.wb-rail-more',host).map(node=>node.textContent)).toEqual(['展开全部标签（13）','展开全部笔记（13）']);
    qa('.wb-rail-more',host)[0].click();
    expect(sections[0].querySelectorAll('.wb-rail-chip').length).toBe(13);
    expect(qa('.wb-rail-more',host)[0].textContent).toBe('收起标签');
    expect(state.allTags).toBe(true);
    expect(q('.wb-rail-reset').dataset.wbFocus).toBe('rail-reset-filters');
    q('.wb-rail-save-trigger').click();
    const input=q<HTMLInputElement>('.wb-rail-save-input',host);
    expect([active(),input.getAttribute('aria-label')]).toEqual([input,'保存当前筛选']);
    key(input,'Enter');
    expect([q('.wb-rail-save-error').textContent,q('.wb-rail-save-error').hidden,active()]).toEqual(['请填写筛选器名称',false,input]);
    expect(handlers.onSaveFilter).not.toHaveBeenCalled();
    type(input,'  本周  ');
    key(input,'Enter');
    key(input,'Enter');
    expect(handlers.onSaveFilter).toHaveBeenCalledExactlyOnceWith('本周');
    expect(q<HTMLButtonElement>('.wb-rail-save-ok').disabled).toBe(true);
    reject(Error('已有同名筛选器，请换个名称。'));
    await Promise.resolve();
    expect([q('.wb-rail-save-error').textContent,input.disabled,active()]).toEqual(['已有同名筛选器，请换个名称。',false,input]);
    key(input,'Escape',{isComposing:true});
    expect(q('.wb-rail-save-form')).not.toBeNull();
    key(input,'Escape');
    expect([q('.wb-rail-save-form'),state.savingFilter]).toEqual([null,false]);
  });

  it('guards saved filters by note access and confirms deletion with focus on the destructive action',()=>{
    const {host,state,handlers}=fixture({range:'today'});
    const apply=qa<HTMLButtonElement>('.wb-rail-filter-apply',host);
    expect(apply.map(btn=>[btn.textContent,btn.disabled])).toEqual([['丢失',true],['读书',false]]);
    expect(vi.mocked(setTooltip)).toHaveBeenCalledWith(apply[0],'原笔记已不在允许访问范围内');
    qa('.wb-rail-filter-del',host)[1].click();
    expect([q('.wb-rail-confirm-text').textContent,active(),state.confirmDelete]).toEqual(['删除「读书」？',q('.wb-rail-confirm-del'),'读书']);
    qa('.wb-rail-filter-row button',host).at(-1)!.click();
    expect([q('.wb-rail-confirm-text'),state.confirmDelete]).toEqual([null,'']);
    apply[1].click();
    expect(handlers.onApplySaved).toHaveBeenCalledExactlyOnceWith({name:'读书',text:'',tags:['#阅读'],range:'week'});
    qa('.wb-rail-filter-del',host)[0].click();
    q('.wb-rail-confirm-del').click();
    expect(handlers.onRemoveFilter).toHaveBeenCalledExactlyOnceWith('丢失');
  });

  it('accepts task drops on a day and serves the popup calendar through the same owner contract',()=>{
    const onDropTask=vi.fn();
    const {host,handlers}=fixture({onDropTask,activeCrossDragTaskId:()=>'cross'});
    const day=q('[data-date="2026-12-14"]',host);
    expect([drag(day,'dragover').defaultPrevented,day.className]).toEqual([true,'wb-calendar-day is-heat-1 is-drop-target']);
    drag(day,'dragleave');
    expect(day.classList.contains('is-drop-target')).toBe(false);
    drag(day,'drop',{types:['application/x-wb-task'],get:'task-1'});
    drag(day,'drop');
    expect(onDropTask.mock.calls).toEqual([['task-1','2026-12-14'],['cross','2026-12-14']]);
    q('[data-date="2026-12-20"]').click();
    expect(handlers.onPickDate).toHaveBeenCalledExactlyOnceWith('2026-12-20');
    const popup=document.body.appendChild(document.createElement('div'));
    const onStateChange=vi.fn();
    renderRecordCalendarBody({host:popup,counts:new Map(),today:'2026-12-15',focusKey:'records-calendar-day',state:{month:'2026-12',mode:'days',year:2026},onStateChange,onPickDate:vi.fn()});
    expect(Array.from(popup.children,node=>node.className)).toEqual(['wb-calendar-head','wb-calendar-grid','wb-calendar-legend']);
    key(q('[data-date="2026-11-30"]',popup),'ArrowLeft');
    expect(onStateChange).toHaveBeenCalledExactlyOnceWith({month:'2026-11',mode:'days',year:2026},'2026-11-29','.wb-calendar-day[tabindex="0"]');
  });
});

vi.mock('obsidian',async()=>({ ...await vi.importActual<typeof import('./obsidian-dom')>('./obsidian-dom'), AbstractInputSuggest:class{}, Notice:class{}, TFile:class{},
  ItemView:class{app:any;contentEl=document.createElement('div');constructor(leaf:any){this.app=leaf.app;}registerEvent(){}async setState(){}},
}));
vi.mock('../src/view/record-input',()=>({RecordInput:class{
  inputEl=document.createElement('div');attachmentBar=Object.assign(document.createElement('div'),{className:'wb-attachment-bar'});value='';isComposing=false;
  mount=vi.fn();destroy=vi.fn();restoreAttachments=vi.fn();setDisabled=vi.fn();readyToRender=async()=>{};
  constructor(_app:unknown,_data:unknown,container:HTMLElement){container.append(this.inputEl,this.attachmentBar);}
}}));
vi.mock('../src/view/record-editor',()=>({RecordEditor:class{
  el=document.createElement('section');dirty=false;mount=vi.fn();destroy=vi.fn();focus=vi.fn();input={readyToRender:async()=>{},beforeRender:vi.fn(),restoreFocus:vi.fn()};
  requestClose=(after:()=>void)=>after();
  constructor(_plugin:unknown,_row:unknown,parent:HTMLElement){parent.append(this.el);}
}}));

describe('record sidebar',()=>{
  it('renders the composer and history declaratively while the input and inline editor stay imperative',async()=>{
    const rows=[entry('D/2026-12-15.md','2026-12-15','[[A]] 想法一'),entry('D/2026-12-14.md','2026-12-14','[[A]] 想法二'),entry('D/2026-12-13.md','2026-12-13','[[B]] 其他')];
    const data={allowed:()=>true,ensureLinkCandidates:async()=>{},metadata:async()=>({}),read:async()=>'',sanitize:(text:string)=>({text}),resolveLink:(target:string)=>({path:target+'.md'}),treeVersion:1,policyVersion:1,hasLinkCandidates:()=>false};
    const plugin={t:(key:MessageKey)=>msg('zh',key),resolvedLocale:()=>'zh',settings:{reviewFrontmatter:{enabled:false},sidebarLinkActive:false},data,
      workbench:{isDaily:()=>false},records:{snapshot:async()=>({items:rows,failures:0}),isDaily:()=>false},
      capture:{preview:async()=>({path:'D/2026-12-15.md'}),environment:{now:()=>new Date(2026,11,15)}},
      recordPrivacy:false,onRecordPrivacy:()=>()=>{},save:vi.fn().mockResolvedValue(undefined),openTarget:vi.fn(),revealAnnotationInHome:vi.fn(),adjustAnnotation:vi.fn(),jumpToNoteAnnotation:vi.fn(),
    } as unknown as HomePlugin;
    const workspace={getActiveFile:()=>({path:'A.md'}),on:vi.fn(()=>({})),requestSaveLayout:vi.fn()};
    const view=new RecordSidebarView({app:{workspace,metadataCache:{on:vi.fn(()=>({}))}}} as unknown as WorkspaceLeaf,plugin);
    const el=document.body.appendChild(view.contentEl);
    await view.onOpen();
    await vi.waitFor(()=>expect(qa('.wb-sidebar-history-item',el)).toHaveLength(2));
    expect(Array.from(el.children,node=>node.className)).toEqual(['wb-sidebar-composer','wb-sidebar-history']);
    expect(Array.from(q('.wb-sidebar-field',el).children,node=>node.className)).toEqual(['','wb-attachment-bar','wb-sidebar-resizer']);
    expect(q('.wb-sidebar-context-pill',el).textContent).toBe('未关联 A');
    expect(q('.wb-sidebar-history-head',el).textContent).toBe('此笔记的历史记录（2）');
    expect(qa('.wb-sidebar-history-text',el).map(node=>node.textContent)).toEqual(['[[A]] 想法一','[[A]] 想法二']);
    q('.wb-sidebar-context-pill',el).click();
    expect([plugin.settings.sidebarLinkActive,plugin.save,q('.wb-sidebar-context-pill',el).textContent,q('.wb-sidebar-context-pill',el).getAttribute('aria-pressed')]).toEqual([true,expect.anything(),'关联 [[A]]','true']);
    const first=qa('.wb-sidebar-history-item',el)[0];
    q('.wb-sidebar-history-text',first).dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}));
    const editor=view.inlineEditor!;
    expect([first.className,first.lastElementChild,editor.focus]).toEqual(['wb-sidebar-history-item is-editing',editor.el,expect.anything()]);
    expect(qa('.wb-sidebar-history-act',first).map(node=>node.getAttribute('aria-label'))).toEqual(['打开所在日记']);
    q('.wb-sidebar-history-head',el).click();
    await vi.waitFor(()=>expect(q('.wb-sidebar-history-list',el)).toBeNull());
    q('.wb-sidebar-history-head',el).click();
    await vi.waitFor(()=>expect(q('.wb-sidebar-history-list',el)).not.toBeNull());
    expect([qa('.wb-sidebar-history-item.is-editing',el).length,editor.mount]).toEqual([1,expect.anything()]);
    view.editHistoryItem(rows[2]);
    expect([editor.destroy,view.inlineEdit?.row,qa('.wb-sidebar-history-item.is-editing',el).length]).toEqual([expect.anything(),expect.objectContaining({text:'[[B]] 其他'}),1]);
    const dismiss=view.stageQuote({notePath:'B.md',noteName:'B',quote:'原文片段'});
    await vi.waitFor(()=>expect(q('.wb-sidebar-quote',el)).not.toBeNull());
    expect([q('.wb-sidebar-quote-body',el).textContent,q('[data-wb-focus="sidebar-submit"]',el).textContent,view['input']!.inputEl.getAttribute("placeholder")]).toEqual(['原文片段','批注','写下你对这段文字的想法或批注（可选）…']);
    qa<HTMLButtonElement>('.wb-ann-kind-chip',el)[1].click();
    expect([view.getState().pendingQuote,q('.wb-ann-kind-chip.is-active',el).dataset.wbKind]).toEqual([{notePath:'B.md',noteName:'B',quote:'原文片段',kind:'question'},'question']);
    q('.wb-sidebar-quote-dismiss',el).click();
    expect([q('.wb-sidebar-quote',el),q('[data-wb-focus="sidebar-submit"]',el).textContent,view['input']!.inputEl.getAttribute("placeholder")]).toEqual([null,'记录','边读边记，支持双链与标签…']);
    await dismiss;
    await view.onClose();
    expect([el.childElementCount,view['input'],view.inlineEdit]).toEqual([0,undefined,undefined]);
  });
});

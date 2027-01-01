// @vitest-environment jsdom
import { Fragment, h, render } from 'preact';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Platform, setIcon, setTooltip } from 'obsidian';
import type HomePlugin from '../src/main';
import { DailyPicker } from '../src/view/daily-picker';
import { NavigationMenu } from '../src/view/navigation-menu';

const q=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>scope.querySelector<T>(selector)!;
const qa=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>Array.from(scope.querySelectorAll<T>(selector));
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,className='')=>{const node=document.createElement(tag);node.className=className;return node;};
const key=(target:Element,value:string,init:KeyboardEventInit={})=>{const event=new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true,...init});target.dispatchEvent(event);return event;};
const type=(input:HTMLElement,value:string)=>{(input as HTMLInputElement).value=value;input.dispatchEvent(new Event('input',{bubbles:true}));};
const pointer=(target:Element,type:string,init:MouseEventInit&{pointerId?:number}={})=>{
  const {pointerId,...rest}=init;
  const event=Object.assign(new MouseEvent(type,{bubbles:true,cancelable:true,...rest}),{pointerId});
  target.dispatchEvent(event);
};
const active=()=>document.activeElement as HTMLElement;
const classes=(scope:Element)=>Array.from(scope.children).map(child=>child.className);

beforeAll(()=>{
  Object.defineProperty(HTMLElement.prototype,'createEl',{configurable:true,writable:true,value(this:HTMLElement,tag:string){const child=this.ownerDocument.createElement(tag);this.append(child);return child;}});
  Object.defineProperty(Node.prototype,'instanceOf',{configurable:true,writable:true,value(this:Node,ctor:Function){return this instanceof ctor;}});
  for(const name of ['showPopover','hidePopover','scrollIntoView','setPointerCapture'])
    Object.defineProperty(HTMLElement.prototype,name,{configurable:true,writable:true,value:vi.fn()});
});

let resize:{observe:ReturnType<typeof vi.fn>;disconnect:ReturnType<typeof vi.fn>};
beforeEach(()=>{
  resize={observe:vi.fn(),disconnect:vi.fn()};
  vi.stubGlobal('ResizeObserver',class{observe=resize.observe;disconnect=resize.disconnect;});
});
afterEach(()=>{
  document.body.replaceChildren();
  Object.assign(Platform,{isPhone:false,isMobile:false});
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function tracked(target:Document|Window){
  const add=vi.spyOn(target,'addEventListener');
  const remove=vi.spyOn(target,'removeEventListener');
  return ()=>{
    const counts=new Map<unknown,{type:unknown;count:number}>();
    for(const [type,listener] of add.mock.calls)counts.set(listener,{type,count:(counts.get(listener)?.count??0)+1});
    for(const [,listener] of remove.mock.calls)if(counts.has(listener))counts.get(listener)!.count--;
    return [...counts.values()].filter(entry=>entry.count!==0);
  };
}

function pickerFixture(today='2026-12-15'){
  const host=el('div');const group=el('div','wb-date-group');const anchor=el('button');
  anchor.setAttribute('aria-expanded','false');group.append(anchor);host.append(group);document.body.append(host);
  const onPick=vi.fn();const picker=new DailyPicker();
  const noteDates=new Set(['2026-12-14','2026-12-15','2026-11-30']);
  const open=()=>picker.toggle({host,anchor,today,noteDates,onPick});
  return {picker,open,onPick,host,group,anchor,today};
}

describe('DailyPicker',()=>{
  it('opens a single dialog for the current month with today focused and the host marked',()=>{
    const {open,anchor,group,host}=pickerFixture();
    open();
    const popup=q('.wb-daily-popup');
    expect(qa('.wb-daily-popup')).toHaveLength(1);
    expect(popup.parentElement).toBe(host);
    expect(popup.className).toBe('wb-calendar-popup wb-daily-popup');
    expect(Object.fromEntries(['role','aria-modal','aria-label','popover','tabindex'].map(name=>[name,popup.getAttribute(name)])))
      .toEqual({role:'dialog','aria-modal':'true','aria-label':'选择日期打开日记',popover:'manual',tabindex:'-1'});
    expect(popup.showPopover).toHaveBeenCalledTimes(1);
    expect(anchor.getAttribute('aria-expanded')).toBe('true');
    expect(group.classList.contains('is-open')).toBe(true);
    expect(classes(popup)).toEqual(['wb-daily-shortcuts','wb-calendar-head','wb-calendar-grid','wb-daily-jump','wb-daily-foot']);
    const head=q('.wb-calendar-head',popup);
    expect(Array.from(head.children,child=>child.getAttribute('data-wb-picker'))).toEqual(['prev','ym','next','today']);
    expect(Array.from(head.children,child=>child.getAttribute('aria-label'))).toEqual(['上个月','切换年份和月份','下个月','回到本月']);
    expect(Array.from(head.children,child=>child.className)).toEqual(['wb-icon-button wb-calendar-nav','wb-calendar-ym','wb-icon-button wb-calendar-nav','wb-text-button wb-calendar-today']);
    expect(Array.from(head.children,child=>child.getAttribute('type'))).toEqual(['button','button','button','button']);
    expect(q('.wb-calendar-title',head).textContent).toBe('2026年12月');
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='chevron-left'&&node===q('.wb-icon',q('[data-wb-picker="prev"]',head)))).toBe(true);
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='chevron-down'&&node===q('.wb-calendar-title',head).nextElementSibling)).toBe(true);
    expect(qa('.wb-daily-shortcuts[role="group"][aria-label="快捷跳转"] .wb-daily-chip',popup).map(chip=>[chip.textContent,chip.dataset.date,chip.className,chip.getAttribute('aria-label')]))
      .toEqual([['前天','2026-12-13','wb-daily-chip','打开前天日记，12月13日 周日'],['昨天','2026-12-14','wb-daily-chip','打开昨天日记，12月14日 周一'],
        ['今天','2026-12-15','wb-daily-chip is-today','打开今天日记，12月15日 周二'],['明天','2026-12-16','wb-daily-chip','打开明天日记，12月16日 周三']]);
    const grid=q('.wb-calendar-grid',popup);
    expect(Array.from(grid.children).slice(0,7).map(day=>[day.tagName,day.className,day.textContent])).toEqual([...'一二三四五六日'].map(name=>['SPAN','wb-calendar-weekday',name]));
    const days=qa('.wb-calendar-day',grid);
    expect(days).toHaveLength(42);
    expect(days[0].dataset.date).toBe('2026-11-30');
    expect(days[0].className).toBe('wb-calendar-day has-note is-outside');
    expect(days[0].getAttribute('aria-label')).toBe('11月30日 周一 · 已有日记');
    expect(days[1].getAttribute('aria-label')).toBe('12月1日 周二 · 新建日记');
    expect(qa('.wb-calendar-day[tabindex="0"]',grid).map(day=>day.dataset.date)).toEqual(['2026-12-15']);
    expect(active()).toBe(q('.wb-calendar-day.is-today',grid));
    expect(q('.wb-calendar-day.is-today',grid).getAttribute('aria-current')).toBe('date');
    expect(q('.wb-calendar-day.is-today',grid).textContent).toBe('15');
    expect(Array.from(q('.wb-calendar-day.is-today',grid).children,child=>child.tagName)).toEqual(['SPAN','I']);
    expect(q('.wb-calendar-day.is-today .wb-daily-num',grid).className).toBe('wb-daily-num');
    expect(qa('.wb-calendar-day.has-note',grid).map(day=>day.dataset.date)).toEqual(['2026-11-30','2026-12-14','2026-12-15']);
    expect(qa('.wb-calendar-day.has-note .wb-daily-dot[aria-hidden="true"]',grid)).toHaveLength(3);
    expect(qa('.wb-calendar-day.is-outside',grid)).toHaveLength(days.filter(day=>!day.dataset.date!.startsWith('2026-12')).length);
    const jump=q('.wb-daily-jump',popup);
    expect(classes(jump)).toEqual(['wb-daily-jump-row','wb-daily-jump-error']);
    const input=q('input.wb-daily-jump-input',jump);
    expect(Object.fromEntries(['type','placeholder','aria-label','autocomplete'].map(name=>[name,input.getAttribute(name)])))
      .toEqual({type:'text',placeholder:'如 2026-05-01 / 10-12 / 昨天','aria-label':'输入日期跳转日记',autocomplete:'off'});
    expect(q('.wb-daily-jump-go',jump).textContent).toBe('跳转');
    expect(q('.wb-daily-jump-error[role="status"][aria-live="polite"]',jump).textContent).toBe('');
    expect(q('.wb-daily-foot',popup).innerHTML).toBe('<span class="wb-daily-legend"><i class="wb-daily-dot" aria-hidden="true"></i>已有日记</span><span class="wb-daily-foot-hint">点击日期打开</span>');
  });

  it('picking a day or chip closes without touching anchor focus and reports the date once',()=>{
    const {open,onPick,anchor,group,picker}=pickerFixture();
    open();
    q('[data-date="2026-12-20"]').click();
    expect(onPick).toHaveBeenCalledExactlyOnceWith('2026-12-20');
    expect(q('.wb-daily-popup')).toBeNull();
    expect(picker.isOpen).toBe(false);
    expect(anchor.getAttribute('aria-expanded')).toBe('false');
    expect(group.classList.contains('is-open')).toBe(false);
    expect(active()).toBe(document.body);
    open();
    qa('.wb-daily-chip')[1].click();
    expect(onPick).toHaveBeenLastCalledWith('2026-12-14');
    expect(onPick).toHaveBeenCalledTimes(2);
    open();
    picker.toggle({host:document.body,anchor,today:'2026-12-15',noteDates:new Set(),onPick});
    expect(picker.isOpen).toBe(false);
    expect(onPick).toHaveBeenCalledTimes(2);
  });

  it('navigates months and years inside the same popup, moving focus to the control that asked for it',()=>{
    const {open}=pickerFixture();
    open();
    const popup=q('.wb-daily-popup');
    type(q('.wb-daily-jump-input'),'未提交');
    q('[data-wb-picker="prev"]').click();
    expect(q<HTMLInputElement>('.wb-daily-jump-input').value).toBe('');
    expect(q('.wb-daily-popup')).toBe(popup);
    expect(qa('.wb-daily-popup')).toHaveLength(1);
    expect(popup.showPopover).toHaveBeenCalledTimes(1);
    expect(q('.wb-calendar-title').textContent).toBe('2026年11月');
    expect(active()).toBe(q('[data-wb-picker="prev"]'));
    expect(qa('.wb-calendar-day[tabindex="0"]').map(day=>day.dataset.date)).toEqual(['2026-11-01']);
    expect(q('.wb-calendar-day.is-today')).toBeNull();
    q('[data-wb-picker="next"]').click();
    expect(q('.wb-calendar-title').textContent).toBe('2026年12月');
    expect(active()).toBe(q('[data-wb-picker="next"]'));
    q('[data-wb-picker="today"]').click();
    expect(q('.wb-calendar-title').textContent).toBe('2026年12月');
    expect(active()).toBe(q('.wb-calendar-day.is-today'));
    q('[data-wb-picker="ym"]').click();
    expect(q('.wb-daily-popup')).toBe(popup);
    expect(q('.wb-calendar-grid')).toBeNull();
    expect(classes(popup)).toEqual(['wb-daily-shortcuts','wb-calendar-head','wb-calendar-months','wb-daily-jump','wb-daily-foot']);
    expect(Array.from(q('.wb-calendar-head').children,child=>[child.getAttribute('data-wb-picker'),child.getAttribute('aria-label'),child.className]))
      .toEqual([['prev-year','上一年','wb-icon-button wb-calendar-nav'],['ym','返回日期网格','wb-calendar-ym is-open'],['next-year','下一年','wb-icon-button wb-calendar-nav'],[null,'回到今年','wb-text-button wb-calendar-today']]);
    expect(q('.wb-calendar-title').textContent).toBe('2026年');
    expect(active()).toBe(q('[data-wb-picker="ym"]'));
    const months=q('.wb-calendar-months');
    expect(months.getAttribute('role')).toBe('group');
    expect(months.getAttribute('aria-label')).toBe('2026年月份');
    expect(qa('.wb-calendar-month',months).map(month=>[month.dataset.month,month.className,month.getAttribute('aria-label'),month.textContent]))
      .toEqual(Array.from({length:12},(_,index)=>index+1).map(number=>{
        const key='2026-'+String(number).padStart(2,'0');const hasNote=['2026-11','2026-12'].includes(key);
        return [key,'wb-calendar-month'+(key==='2026-12'?' is-active':'')+(key==='2026-12'?' is-today':'')+(hasNote?' has-note':''),`2026年${number}月${hasNote?'，有日记':''}`,`${number}月`];
      }));
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='chevron-up'&&node===q('.wb-calendar-title').nextElementSibling)).toBe(true);
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='chevron-right'&&node===q('.wb-icon',q('[data-wb-picker="next-year"]')))).toBe(true);
    q('[data-wb-picker="next-year"]').click();
    expect(q('.wb-calendar-title').textContent).toBe('2027年');
    expect(active()).toBe(q('[data-wb-picker="next-year"]'));
    expect(qa('.wb-calendar-month.has-note')).toHaveLength(0);
    qa('.wb-calendar-head button').at(-1)!.click();
    expect(q('.wb-calendar-title').textContent).toBe('2026年');
    expect(active()).toBe(q('[data-wb-picker="ym"]'));
    q('[data-month="2026-12"]').click();
    expect(q('.wb-calendar-grid')).not.toBeNull();
    expect(q('.wb-calendar-months')).toBeNull();
    expect(q('.wb-calendar-title').textContent).toBe('2026年12月');
    expect(active()).toBe(q('.wb-calendar-day.is-today'));
    q('[data-wb-picker="ym"]').click();
    q('[data-wb-picker="next-year"]').click();
    q('[data-month="2027-03"]').click();
    expect(q('.wb-calendar-title').textContent).toBe('2027年3月');
    expect(q('.wb-calendar-day.is-today')).toBeNull();
    expect(active()).toBe(q('[data-date="2027-03-01"]'));
    expect(qa('.wb-calendar-day[tabindex="0"]').map(day=>day.dataset.date)).toEqual(['2027-03-01']);
  });

  it('moves the roving focus with the grid keys, crosses months and ignores composition and modifiers',()=>{
    const {open}=pickerFixture();
    open();
    const focused=()=>q('.wb-calendar-day[tabindex="0"]');
    expect(focused().dataset.date).toBe('2026-12-15');
    key(active(),'ArrowUp');
    expect(focused().dataset.date).toBe('2026-12-08');
    expect(active()).toBe(focused());
    expect(q('.wb-calendar-day.is-today').tabIndex).toBe(-1);
    key(active(),'Home');
    expect(focused().dataset.date).toBe('2026-12-07');
    key(active(),'End');
    expect(focused().dataset.date).toBe('2026-12-13');
    key(active(),'ArrowDown');
    expect(focused().dataset.date).toBe('2026-12-20');
    key(active(),'ArrowUp');
    key(active(),'ArrowUp');
    expect(focused().dataset.date).toBe('2026-12-06');
    key(active(),'Home');
    expect(focused().dataset.date).toBe('2026-11-30');
    expect(q('.wb-calendar-title').textContent).toBe('2026年12月');
    expect(active().classList.contains('is-outside')).toBe(true);
    const handled=key(active(),'ArrowLeft');
    expect(handled.defaultPrevented).toBe(true);
    expect(focused().dataset.date).toBe('2026-11-29');
    expect(q('.wb-calendar-title').textContent).toBe('2026年11月');
    expect(active()).toBe(focused());
    key(active(),'PageDown');
    expect(q('.wb-calendar-title').textContent).toBe('2026年12月');
    expect(focused().dataset.date).toBe('2026-12-29');
    key(active(),'PageUp',{shiftKey:true});
    expect(q('.wb-calendar-title').textContent).toBe('2025年12月');
    expect(focused().dataset.date).toBe('2025-12-29');
    key(active(),'ArrowRight',{isComposing:true});
    key(active(),'ArrowRight',{altKey:true});
    key(active(),'ArrowRight',{shiftKey:true});
    key(active(),'Enter');
    expect(focused().dataset.date).toBe('2025-12-29');
    key(active(),'ArrowRight');
    expect(focused().dataset.date).toBe('2025-12-30');
  });

  it('validates the jump input, clears the error while typing and submits only on a plain Enter',()=>{
    const {open,onPick}=pickerFixture();
    open();
    const input=q('.wb-daily-jump-input');
    type(input,'abc');
    expect(q('.wb-daily-jump-error').textContent).toBe('');
    key(input,'Enter');
    expect(q('.wb-daily-jump-error').textContent).toBe('日期无效，试试 2026-11-28、11-28 或昨天');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(active()).toBe(input);
    expect(onPick).not.toHaveBeenCalled();
    type(input,'昨天');
    expect(q('.wb-daily-jump-error').textContent).toBe('');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(q('.wb-daily-jump-input')).toBe(input);
    key(input,'Enter',{isComposing:true});
    expect(onPick).not.toHaveBeenCalled();
    key(input,'Enter');
    expect(onPick).toHaveBeenCalledExactlyOnceWith('2026-12-14');
    expect(q('.wb-daily-popup')).toBeNull();
    open();
    type(q('.wb-daily-jump-input'),'2026-12-20');
    q('.wb-daily-jump-go').click();
    expect(onPick).toHaveBeenLastCalledWith('2026-12-20');
    expect(q('.wb-daily-popup')).toBeNull();
  });

  it('keeps Tab inside, closes on Escape with anchor focus, and dismisses on outside pointer, scroll and resize',()=>{
    vi.spyOn(HTMLElement.prototype,'getClientRects').mockReturnValue({length:1} as unknown as DOMRectList);
    const {open,anchor,picker}=pickerFixture();
    open();
    key(active(),'Tab');
    expect(active()).toBe(q('.wb-daily-jump-input'));
    key(active(),'Tab');
    expect(active()).toBe(q('.wb-daily-jump-go'));
    key(active(),'Tab');
    expect(active()).toBe(qa('.wb-daily-chip')[0]);
    key(active(),'Tab',{shiftKey:true});
    expect(active()).toBe(q('.wb-daily-jump-go'));
    key(active(),'Escape',{isComposing:true});
    expect(picker.isOpen).toBe(true);
    key(active(),'Escape');
    expect(picker.isOpen).toBe(false);
    expect(q('.wb-daily-popup')).toBeNull();
    expect(active()).toBe(anchor);
    expect(anchor.getAttribute('aria-expanded')).toBe('false');
    open();
    pointer(q('.wb-calendar-grid'),'pointerdown');
    pointer(anchor,'pointerdown');
    expect(picker.isOpen).toBe(true);
    pointer(document.body,'pointerdown');
    expect(picker.isOpen).toBe(false);
    expect(active()).toBe(document.body);
    open();
    q('.wb-daily-popup').dispatchEvent(new Event('scroll'));
    expect(picker.isOpen).toBe(true);
    document.body.dispatchEvent(new Event('scroll'));
    expect(picker.isOpen).toBe(false);
    open();
    window.dispatchEvent(new Event('resize'));
    expect(picker.isOpen).toBe(false);
    open();
    picker.dispose();
    expect(picker.isOpen).toBe(false);
    expect(q('.wb-daily-popup')).toBeNull();
  });

  it('releases every host listener and the observer on close',()=>{
    const documentBalance=tracked(document);
    const windowBalance=tracked(window);
    const {open,picker}=pickerFixture();
    open();
    q('[data-wb-picker="prev"]').click();
    q('[data-wb-picker="ym"]').click();
    expect(resize.observe).toHaveBeenCalledTimes(1);
    key(active(),'Escape');
    expect(documentBalance()).toEqual([]);
    expect(windowBalance()).toEqual([]);
    expect(resize.disconnect).toHaveBeenCalledTimes(1);
    picker.close(true);
    expect(resize.disconnect).toHaveBeenCalledTimes(1);
    document.body.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
    expect(picker.isOpen).toBe(false);
  });

  it('repositions the popup when the content height changes',()=>{
    vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
      if(this.classList.contains('wb-date-group'))return {left:100,top:50,bottom:80,width:120,height:30} as DOMRect;
      const tall=!!this.querySelector('.wb-calendar-months');
      return {left:0,top:0,bottom:0,width:300,height:this.classList.contains('wb-daily-popup')?(tall?700:400):0} as DOMRect;
    });
    const {open}=pickerFixture();
    open();
    const popup=q('.wb-daily-popup');
    expect(popup.style.left).toBe('100px');
    expect(popup.style.top).toBe('86px');
    q('[data-wb-picker="ym"]').click();
    expect(q('.wb-calendar-months')).not.toBeNull();
    expect(popup.style.left).toBe('100px');
    expect(popup.style.top).toBe('8px');
    q('[data-wb-picker="ym"]').click();
    expect(popup.style.top).toBe('86px');
  });
});

function menuFixture(options:{navigation?:unknown;locale?:string}={}){
  const plugin={resolvedLocale:()=>options.locale??'zh',settings:{navigation:options.navigation??{pins:['goals'],recent:['weekly','daily']}},savePrefs:vi.fn().mockResolvedValue(undefined)} as unknown as HomePlugin;
  const root=el('div');const page=el('div','wb-page');const top=el('header');
  root.append(page,top);document.body.append(root);
  const run=vi.fn();const update=vi.fn();
  const menu=new NavigationMenu(plugin,root,run,update);
  render(h(Fragment,null,h('span',{class:'wb-keep'}),menu.triggerButton()),top);
  return {menu,plugin,root,page,top,trigger:q<HTMLButtonElement>('.wb-nav-trigger',top),run,update};
}

const item=(id:string)=>q(`[data-nav="${id}"]`);
const items=()=>qa('.wb-nav-body [data-nav]');

describe('NavigationMenu',()=>{
  it('renders the trigger and pins into the shell host without touching its siblings',()=>{
    const top=el('header');document.body.append(top);
    const {menu,trigger}=menuFixture();
    render(h(Fragment,null,h('span',{class:'wb-keep'}),menu.pins(),menu.triggerButton()),top);
    expect(Array.from(top.children,child=>child.className)).toEqual(['wb-keep','wb-nav-pin','wb-nav-trigger']);
    expect(trigger.type).toBe('button');
    expect(trigger.dataset.wbFocus).toBe('navigation');
    expect(Object.fromEntries(['aria-haspopup','aria-expanded','aria-label'].map(name=>[name,trigger.getAttribute(name)])))
      .toEqual({'aria-haspopup':'dialog','aria-expanded':'false','aria-label':'全部功能'});
    expect(trigger.innerHTML).toBe('<span class="wb-icon" aria-hidden="true"></span><span>功能</span>');
    expect(vi.mocked(setTooltip)).toHaveBeenCalledWith(trigger,'全部功能 · Ctrl + K');
    const pin=q<HTMLButtonElement>('.wb-nav-pin',top);
    expect(pin.type).toBe('button');
    expect(pin.dataset.wbFocus).toBe('nav-goals');
    expect(pin.getAttribute('aria-label')).toBe('长期目标');
    expect(vi.mocked(setTooltip)).toHaveBeenCalledWith(pin,'长期目标');
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='target'&&node===q('.wb-icon',pin))).toBe(true);
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='layout-grid'&&node===q('.wb-icon',trigger))).toBe(true);
    menu.toggle();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('adapts pins and trigger text for phone and English',()=>{
    Object.assign(Platform,{isPhone:true,isMobile:true});
    const top=el('header');document.body.append(top);
    const {menu,trigger}=menuFixture({locale:'en',navigation:{pins:['goals','daily'],recent:[]}});
    render(h(Fragment,null,menu.pins(),menu.triggerButton()),top);
    expect(qa('.wb-nav-pin',top).map(pin=>pin.innerHTML)).toEqual(['<span>Goals</span>']);
    expect(qa('.wb-nav-pin',top).map(pin=>pin.getAttribute('aria-label'))).toEqual(['Goals']);
    render(h(Fragment,null,menu.pins('goals'),menu.triggerButton()),top);
    expect(q('.wb-nav-pin',top).classList.contains('is-active')).toBe(true);
    expect(q('.wb-nav-pin',top).getAttribute('aria-pressed')).toBe('true');
    render(h(Fragment,null,menu.pins(null),menu.triggerButton()),top);
    expect(q('.wb-nav-pin',top).classList.contains('is-active')).toBe(false);
    expect(q('.wb-nav-pin',top).getAttribute('aria-pressed')).toBe('false');
    expect(trigger.getAttribute('aria-label')).toBe('All features');
    expect(trigger.innerHTML).toBe('<span class="wb-icon" aria-hidden="true"></span><span>Tools</span>');
    expect(vi.mocked(setTooltip)).not.toHaveBeenCalled();
    const zhTop=el('header');document.body.append(zhTop);
    const weekly=new NavigationMenu({resolvedLocale:()=>'zh',settings:{navigation:{pins:['weekly'],recent:[]}}} as unknown as HomePlugin,el('div'),vi.fn(),vi.fn());
    render(h(Fragment,null,weekly.pins()),zhTop);
    expect(q('.wb-nav-pin',zhTop).innerHTML).toBe('<span>本周复盘</span>');
    Object.assign(Platform,{isPhone:false,isMobile:false});
    const desktop=menuFixture({navigation:{pins:['daily'],recent:[]}});
    const desktopTop=el('header');document.body.append(desktopTop);
    render(h(Fragment,null,desktop.menu.pins()),desktopTop);
    expect(desktopTop.children).toHaveLength(0);
  });

  it('opens one dialog layer, focuses search on desktop and lists recents before the groups',()=>{
    const {menu,trigger,root}=menuFixture();
    menu.toggle();
    const layer=q('.wb-nav-layer');
    expect(layer.parentElement).toBe(root);
    expect(root.lastElementChild).toBe(layer);
    expect(layer.className).toBe('wb-nav-layer');
    const box=q('section.wb-nav-menu',layer);
    expect(Object.fromEntries(['role','aria-label','aria-modal','tabindex'].map(name=>[name,box.getAttribute(name)])))
      .toEqual({role:'dialog','aria-label':'全部功能','aria-modal':'false',tabindex:'-1'});
    expect(box.className).toBe('wb-nav-menu');
    expect(layer.children).toHaveLength(1);
    expect(active()).toBe(q('.wb-nav-search',box));
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(menu.isOpen).toBe(true);
    expect(classes(box)).toEqual(['wb-nav-head','wb-nav-field','wb-nav-body','wb-nav-foot']);
    const head=q('.wb-nav-head',box);
    expect(Array.from(head.children,child=>child.className)).toEqual(['wb-nav-title','wb-nav-edit','wb-nav-close']);
    expect(q('.wb-nav-title',head).textContent).toBe('全部功能');
    expect(q('.wb-nav-edit',head).innerHTML).toBe('<span class="wb-icon" aria-hidden="true"></span><span>编辑常用</span>');
    expect(q('.wb-nav-close[aria-label="关闭"]',head).innerHTML).toBe('<span class="wb-icon" aria-hidden="true"></span>');
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='pin'&&node===q('.wb-icon',q('.wb-nav-edit',head)))).toBe(true);
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='x'&&node===q('.wb-icon',q('.wb-nav-close',head)))).toBe(true);
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='search'&&node===q('.wb-nav-field > .wb-icon',box))).toBe(true);
    const input=q<HTMLInputElement>('.wb-nav-search',box);
    expect(Object.fromEntries(['type','placeholder','aria-label','autocomplete','enterkeyhint'].map(name=>[name,input.getAttribute(name)])))
      .toEqual({type:null,placeholder:'搜索功能，试试「打卡」','aria-label':'搜索功能',autocomplete:'off',enterkeyhint:'search'});
    expect(input.value).toBe('');
    const clear=q('.wb-nav-clear[aria-label="清空搜索"]',box);
    expect(clear.hidden).toBe(true);
    expect(clear.innerHTML).toBe('<span class="wb-icon" aria-hidden="true"></span>');
    const body=q('.wb-nav-body',box);
    expect(Array.from(body.children,child=>child.className)).toEqual(['wb-nav-recent','wb-nav-group','wb-nav-grid','wb-nav-group','wb-nav-grid','wb-nav-group','wb-nav-grid']);
    expect(q('.wb-nav-recent > span',body).textContent).toBe('最近');
    expect(qa('.wb-nav-recent [data-nav]',body).map(node=>node.dataset.nav)).toEqual(['weekly','daily']);
    expect(qa('.wb-nav-group',body).map(group=>group.textContent)).toEqual(['任务与目标','写作与阅读','回顾与工具']);
    expect(items().map(node=>[node.dataset.nav,node.dataset.group,node.className,node.getAttribute('aria-pressed')]))
      .toEqual([...['weekly','daily'].map(id=>[id,'2','wb-nav-item',null]),...[['goals','0'],['checkin','0'],['board','0'],['triage','0'],['studio','1'],['sidebar','1'],['vault','1'],['highlights','1'],['daily','2'],['weekly','2'],['monthly','2'],['yearly','2'],['random','2'],['history','2'],['shortcuts','2'],['settings','2']].map(([id,group])=>[id,group,'wb-nav-item',null])]);
    expect(qa('.wb-nav-hits, .wb-nav-hint, .wb-nav-grip',box)).toHaveLength(0);
    expect(items().every(node=>node.tagName==='BUTTON'&&node.innerHTML.startsWith('<span class="wb-icon" aria-hidden="true"></span><span class="wb-nav-name">'))).toBe(true);
    expect(qa('.wb-nav-name',body).map(name=>name.textContent)).toEqual(['本周复盘','今日收口','长期目标','快速打卡','任务看板','整理任务','独立写作','跟读侧栏','待消化笔记','高亮摘录','今日收口','本周复盘','月度回望','年度回望','随机漫步','历史上的今天','快捷键总览','工作台设置']);
    expect(qa('.wb-nav-mark',body).map(mark=>mark.className+'@'+mark.parentElement!.dataset.nav)).toEqual(['wb-icon wb-nav-mark@goals']);
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='pin'&&node.classList.contains('wb-nav-mark'))).toBe(true);
    expect(q('.wb-nav-recent [data-nav="weekly"] .wb-nav-mark',body)).toBeNull();
    expect(q('.wb-nav-foot',box).textContent).toBe('↑ ↓ 选择　 Enter 打开　 Esc 关闭');
    menu.toggle();
    expect(q('.wb-nav-layer')).toBeNull();
    expect(active()).toBe(trigger);
    menu.toggle();
    expect(qa('.wb-nav-layer')).toHaveLength(1);
    expect(q<HTMLInputElement>('.wb-nav-search').value).toBe('');
  });

  it('searches, selects with the arrow keys and launches with Enter while recording recents',()=>{
    const {menu,run,plugin,trigger,update}=menuFixture();
    menu.toggle();
    const input=q('.wb-nav-search');
    type(input,'打卡');
    expect(q('.wb-nav-layer')).not.toBeNull();
    expect(active()).toBe(input);
    expect(q('.wb-nav-clear').hidden).toBe(false);
    expect(qa('.wb-nav-hits .wb-nav-item.is-selected[data-nav="checkin"]')).toHaveLength(1);
    expect(qa('.wb-nav-group, .wb-nav-recent')).toHaveLength(0);
    key(input,'ArrowUp');
    expect(items()).toHaveLength(1);
    expect(item('checkin').classList.contains('is-selected')).toBe(true);
    expect(item('checkin').scrollIntoView).toHaveBeenCalledWith({block:'nearest'});
    key(input,'Enter',{isComposing:true});
    expect(run).not.toHaveBeenCalled();
    key(input,'Enter');
    expect(run).toHaveBeenCalledExactlyOnceWith('checkin');
    expect((plugin.settings.navigation as {recent:string[]}).recent).toEqual(['checkin','weekly','daily']);
    expect(plugin.savePrefs).toHaveBeenCalledTimes(1);
    expect(q('.wb-nav-layer')).toBeNull();
    expect(menu.isOpen).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(active()).toBe(document.body);
    menu.toggle();
    type(q('.wb-nav-search'),'zzz');
    expect(q('.wb-nav-hits').innerHTML).toBe('<p class="wb-nav-empty">没有找到功能，换个关键词试试。</p>');
    key(q('.wb-nav-search'),'Enter');
    expect(run).toHaveBeenCalledTimes(1);
    type(q('.wb-nav-search'),'');
    expect(q('.wb-nav-hits')).toBeNull();
    expect(q('.wb-nav-clear').hidden).toBe(true);
    key(q('.wb-nav-search'),'ArrowDown');
    expect(qa('.is-selected').map(node=>node.dataset.nav)).toEqual(['goals']);
    key(q('.wb-nav-search'),'ArrowUp');
    expect(qa('.is-selected').map(node=>node.dataset.nav)).toEqual(['settings']);
    expect(items().at(-1)!.scrollIntoView).toHaveBeenCalledWith({block:'nearest'});
    key(q('.wb-nav-search'),'ArrowUp');
    expect(qa('.is-selected').map(node=>node.dataset.nav)).toEqual(['shortcuts']);
    key(q('.wb-nav-search'),'ArrowDown');
    key(q('.wb-nav-search'),'Enter');
    expect(run).toHaveBeenLastCalledWith('settings');
    expect((plugin.settings.navigation as {recent:string[]}).recent).toEqual(['settings','checkin','weekly']);
    expect(update).not.toHaveBeenCalled();
  });

  it('edits favorites up to the limit without losing focus and saves only on done',()=>{
    const {menu,plugin,update,trigger}=menuFixture();
    menu.toggle();
    const before=JSON.stringify(plugin.settings.navigation);
    q('.wb-nav-edit').click();
    expect(q('.wb-nav-title').textContent).toBe('编辑常用');
    expect(q('section.wb-nav-menu').getAttribute('aria-label')).toBe('编辑常用');
    expect(Array.from(q('.wb-nav-head').children,child=>[child.className,child.textContent])).toEqual([['wb-nav-title','编辑常用'],['','取消'],['wb-nav-done','完成']]);
    expect(q('.wb-nav-search, .wb-nav-field, .wb-nav-foot, .wb-nav-recent')).toBeNull();
    expect(active()).toBe(q('section.wb-nav-menu'));
    expect(q('.wb-nav-hint[role="status"]').textContent).toBe('固定到顶栏 1/2　长期目标');
    expect(qa('.wb-nav-body [data-nav]').map(node=>[node.dataset.nav,node.getAttribute('aria-pressed'),(node as HTMLButtonElement).disabled,q('.wb-nav-mark',node)?q('.wb-nav-mark',node).className:null]))
      .toEqual([['goals','true',false,'wb-icon wb-nav-mark'],['checkin','false',false,'wb-icon wb-nav-mark'],['board','false',false,'wb-icon wb-nav-mark'],['triage','false',false,'wb-icon wb-nav-mark'],['studio','false',false,'wb-icon wb-nav-mark'],['sidebar','false',false,'wb-icon wb-nav-mark'],['vault','false',false,'wb-icon wb-nav-mark'],['highlights','false',false,'wb-icon wb-nav-mark'],['daily',null,true,null],['weekly','false',false,'wb-icon wb-nav-mark'],['monthly','false',false,'wb-icon wb-nav-mark'],['yearly','false',false,'wb-icon wb-nav-mark'],['random','false',false,'wb-icon wb-nav-mark'],['history','false',false,'wb-icon wb-nav-mark'],['shortcuts','false',false,'wb-icon wb-nav-mark'],['settings','false',false,'wb-icon wb-nav-mark']]);
    expect(q('.wb-nav-locked',item('daily')).textContent).toBe('已常驻');
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='check'&&node===q('.wb-nav-mark',item('goals')))).toBe(true);
    expect(vi.mocked(setIcon).mock.calls.some(([node,name])=>name==='plus'&&node===q('.wb-nav-mark',item('weekly')))).toBe(true);
    const weekly=item('weekly');
    weekly.focus();
    weekly.click();
    expect(item('weekly')).toBe(weekly);
    expect(active()).toBe(weekly);
    expect(item('weekly').getAttribute('aria-pressed')).toBe('true');
    expect(q('.wb-nav-hint').textContent).toBe('固定到顶栏 2/2　长期目标 · 本周复盘');
    item('monthly').focus();
    item('monthly').click();
    expect(q('.wb-nav-hint').textContent).toBe('最多固定两项，请先取消一项。');
    expect(item('monthly').getAttribute('aria-pressed')).toBe('false');
    expect(active()).toBe(item('monthly'));
    item('goals').focus();
    item('goals').click();
    expect(q('.wb-nav-hint').textContent).toBe('固定到顶栏 1/2　本周复盘');
    expect(item('goals').getAttribute('aria-pressed')).toBe('false');
    expect(active()).toBe(item('goals'));
    expect(JSON.stringify(plugin.settings.navigation)).toBe(before);
    expect(plugin.savePrefs).not.toHaveBeenCalled();
    qa('.wb-nav-head button')[0].click();
    expect(q('.wb-nav-title').textContent).toBe('全部功能');
    expect(q('.wb-nav-hint')).toBeNull();
    expect(active()).toBe(q('.wb-nav-search'));
    expect(JSON.stringify(plugin.settings.navigation)).toBe(before);
    q('.wb-nav-edit').click();
    item('weekly').focus();
    item('weekly').click();
    q('.wb-nav-done').click();
    expect(plugin.settings.navigation).toEqual({pins:['goals','weekly'],recent:['weekly','daily']});
    expect(plugin.savePrefs).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(q('.wb-nav-layer')).toBeNull();
    expect(active()).toBe(document.body);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('steps back through the draft and the query on Escape before closing',()=>{
    const {menu,trigger}=menuFixture();
    menu.toggle();
    const input=q('.wb-nav-search');
    type(input,'打卡');
    key(input,'Escape',{isComposing:true});
    expect(q('.wb-nav-hits')).not.toBeNull();
    key(input,'Escape');
    expect(q('.wb-nav-hits')).toBeNull();
    expect(q<HTMLInputElement>('.wb-nav-search').value).toBe('');
    expect(active()).toBe(q('.wb-nav-search'));
    expect(menu.isOpen).toBe(true);
    type(q('.wb-nav-search'),'打卡');
    q('.wb-nav-edit').click();
    expect(q('.wb-nav-hits')).toBeNull();
    expect(q('.wb-nav-title').textContent).toBe('编辑常用');
    key(document.body,'Escape',{bubbles:false});
    expect(menu.isOpen).toBe(true);
    expect(q('.wb-nav-title').textContent).toBe('编辑常用');
    key(active(),'Escape',{isComposing:true});
    expect(q('.wb-nav-title').textContent).toBe('编辑常用');
    key(active(),'Escape');
    expect(q('.wb-nav-title').textContent).toBe('全部功能');
    expect(menu.isOpen).toBe(true);
    expect(active()).toBe(q('.wb-nav-search'));
    key(active(),'Escape');
    expect(menu.isOpen).toBe(false);
    expect(q('.wb-nav-layer')).toBeNull();
    expect(active()).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on outside pointer, outside focus and backdrop click while ignoring inside targets',()=>{
    const {menu,trigger,page}=menuFixture();
    menu.toggle();
    const layer=q('.wb-nav-layer');
    pointer(q('.wb-nav-grid'),'pointerdown');
    pointer(trigger,'pointerdown');
    q('.wb-nav-title').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
    expect(menu.isOpen).toBe(true);
    page.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));
    expect(menu.isOpen).toBe(false);
    expect(active()).toBe(document.body);
    menu.toggle();
    pointer(page,'pointerdown');
    expect(menu.isOpen).toBe(false);
    menu.toggle();
    q('.wb-nav-layer').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
    expect(menu.isOpen).toBe(false);
    expect(active()).toBe(trigger);
    menu.toggle();
    q('.wb-nav-close').click();
    expect(menu.isOpen).toBe(false);
    expect(active()).toBe(trigger);
    menu.toggle();
    menu.close(false);
    expect(menu.isOpen).toBe(false);
    expect(active()).toBe(document.body);
    menu.close();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('blocks the page behind the phone sheet, adds a grip and closes on a downward swipe',()=>{
    Object.assign(Platform,{isPhone:true,isMobile:true});
    const {menu,page,root,trigger}=menuFixture({navigation:{pins:['goals','daily'],recent:['weekly']}});
    menu.toggle();
    const layer=q('.wb-nav-layer');
    expect(layer.className).toBe('wb-nav-layer is-sheet');
    expect(page.inert).toBe(true);
    const box=q('section.wb-nav-menu',layer);
    expect(box.getAttribute('aria-modal')).toBe('true');
    expect(box.classList.contains('is-searching')).toBe(false);
    expect(box.firstElementChild!.className).toBe('wb-nav-grip');
    expect(classes(box)).toEqual(['wb-nav-grip','wb-nav-head','wb-nav-field','wb-nav-body']);
    expect(active()).toBe(box);
    expect(qa('.wb-nav-recent',box).map(section=>[section.firstElementChild!.textContent,Array.from(section.querySelectorAll('[data-nav]'),node=>node.getAttribute('data-nav'))]))
      .toEqual([['常用',['goals','daily']],['最近',['weekly']]]);
    expect(qa('.wb-nav-mark',box).map(mark=>mark.parentElement!.dataset.nav)).toEqual(['goals','daily']);
    expect(qa('.wb-nav-recent .wb-nav-mark',box)).toHaveLength(0);
    const input=q('.wb-nav-search',box);
    input.focus();
    expect(box.classList.contains('is-searching')).toBe(true);
    type(input,'打卡');
    expect(q('section.wb-nav-menu')).toBe(box);
    expect(box.classList.contains('is-searching')).toBe(true);
    expect(q('.wb-nav-hint')).toBeNull();
    key(input,'Escape');
    key(input,'Escape');
    expect(menu.isOpen).toBe(false);
    expect(page.inert).toBe(false);
    expect(active()).toBe(trigger);
    menu.toggle();
    expect(q('section.wb-nav-menu').classList.contains('is-searching')).toBe(false);
    const grip=q('.wb-nav-grip');
    pointer(grip,'pointerdown',{clientY:100,pointerId:7});
    expect(grip.setPointerCapture).toHaveBeenCalledWith(7);
    pointer(grip,'pointerup',{clientY:150});
    expect(menu.isOpen).toBe(true);
    pointer(grip,'pointerdown',{clientY:100});
    pointer(grip,'pointercancel');
    pointer(grip,'pointerup',{clientY:200});
    expect(menu.isOpen).toBe(true);
    pointer(grip,'pointerdown',{clientY:100});
    pointer(grip,'pointerup',{clientY:170});
    expect(menu.isOpen).toBe(false);
    expect(page.inert).toBe(false);
    expect(active()).toBe(trigger);
    Object.assign(Platform,{isPhone:false,isMobile:false});
    const phone=el('div','is-phone');document.body.append(phone);
    const nested=new NavigationMenu({resolvedLocale:()=>'zh',settings:{navigation:{pins:[],recent:[]}}} as unknown as HomePlugin,root,vi.fn(),vi.fn());
    expect(nested.phone).toBe(false);
    phone.append(root);
    expect(nested.phone).toBe(true);
    Object.assign(Platform,{isPhone:false,isMobile:true});
    expect(nested.phone).toBe(true);
  });

  it('focuses the box instead of search on tablets and releases document listeners on close',()=>{
    Object.assign(Platform,{isMobile:true});
    const balance=tracked(document);
    const {menu,trigger}=menuFixture();
    menu.toggle();
    expect(active()).toBe(q('section.wb-nav-menu'));
    type(q('.wb-nav-search'),'打卡');
    q('.wb-nav-edit').click();
    key(active(),'Escape');
    key(active(),'Escape');
    expect(menu.isOpen).toBe(false);
    expect(balance()).toEqual([]);
    expect(active()).toBe(trigger);
    Object.assign(Platform,{isMobile:false});
    menu.toggle();
    expect(active()).toBe(q('.wb-nav-search'));
    expect(q('.wb-nav-hits, .is-selected, .wb-nav-hint')).toBeNull();
    expect(q('.wb-nav-title').textContent).toBe('全部功能');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });
});

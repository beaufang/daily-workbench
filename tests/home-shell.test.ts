// @vitest-environment jsdom
import { h, render } from 'preact';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type HomePlugin from '../src/main';
import { msg, type MessageKey } from '../src/i18n';
import { defaultSettings } from '../src/settings';
import { HomeOnboarding, HomeToast, HomeTopBar, NarrowSwitch } from '../src/view/home-shell';
import type { WorkbenchLayout } from '../src/workbench/layout';

vi.mock('obsidian',async()=>{
 const base=await vi.importActual<typeof import('./obsidian-dom')>('./obsidian-dom');
 return {
  ...base,
  Platform:{isMobile:false,isPhone:false,isMacOS:false},
  Notice:class{},
 };
});

const q=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>scope.querySelector<T>(selector)!;
const qa=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>Array.from(scope.querySelectorAll<T>(selector));

const makePlugin=()=>({
 t:(key:MessageKey)=>msg('zh',key),
 resolvedLocale:()=>'zh' as const,
 onboardingSharedPreviewed:false,
 settings:defaultSettings(),
 data:{allowed:()=>true},
}) as unknown as HomePlugin;

beforeAll(()=>{
 Object.defineProperty(Node.prototype,'instanceOf',{configurable:true,value(this:unknown,ctor:new(...args:never[])=>unknown){return this instanceof ctor;}});
});
afterEach(()=>{document.body.replaceChildren();vi.clearAllMocks();});

describe('home shell components',()=>{
 it('renders desktop top bar, mode switches, pulse counts, privacy toggle and recall capture',()=>{
  const host=document.body.appendChild(document.createElement('div'));
  const plugin=makePlugin();
  const onSetMode=vi.fn();
  const onTogglePulse=vi.fn();
  const onOpenReview=vi.fn();
  const onRecallCapture=vi.fn();
  const onTogglePrivacy=vi.fn();
  const onOpenShortcuts=vi.fn();
  const layout:WorkbenchLayout={mode:'tasks',splitRatio:42,boardGroup:'stage'};
  render(h(HomeTopBar,{
   plugin,now:new Date(2026,11,15,10,0,0),today:'2026-12-15',
   records:{items:[{path:'Daily/2026-12-15.md',date:'2026-12-15',time:'09:00',heading:'09:00',text:'hello',line:2,lastLine:2,version:'1'}],dates:['2026-12-15'],failures:0},
   pulseItems:[],layout,narrow:false,phone:false,narrowTab:'tasks',recordPrivacy:false,
   todayRecordsActive:false,doingActive:false,completedActive:false,showRecallCapture:true,
   navPins:null,navTrigger:null,onSelectNarrowTab:vi.fn(),onPhoneAction:vi.fn(),
   onOpenDaily:vi.fn(),onTogglePicker:vi.fn(),onTogglePulse,onSetMode,
   onOpenReview,onRecallCapture,onTogglePrivacy,onOpenShortcuts,
  }),host);

  expect(q('[data-wb-focus="pulse-records"] .wb-pulse-num',host).textContent).toBe('1');
  expect(q('[data-wb-focus="mode-tasks"]',host).getAttribute('aria-pressed')).toBe('true');
  expect(q('[data-wb-focus="capture"]',host)).not.toBeNull();
  q<HTMLButtonElement>('[data-wb-focus="mode-dual"]',host).click();
  expect(onSetMode).toHaveBeenCalledWith('dual');
  q<HTMLButtonElement>('[data-wb-focus="pulse-doing"]',host).click();
  expect(onTogglePulse).toHaveBeenCalledWith('doing');
  q<HTMLButtonElement>('[data-wb-focus="daily-review"]',host).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  expect(onOpenReview).toHaveBeenCalledWith('weekly');
  q<HTMLButtonElement>('[data-wb-focus="capture"]',host).click();
  expect(onRecallCapture).toHaveBeenCalledTimes(1);
  q<HTMLButtonElement>('[data-wb-focus="record-privacy"]',host).click();
  expect(onTogglePrivacy).toHaveBeenCalledTimes(1);
  q<HTMLButtonElement>('[data-wb-focus="shortcuts"]',host).click();
  expect(onOpenShortcuts).toHaveBeenCalledTimes(1);
  render(null,host);
  expect(host.childElementCount).toBe(0);
 });

 it('renders narrow phone top bar and non-phone narrow switch',()=>{
  const host=document.body.appendChild(document.createElement('div'));
  const plugin=makePlugin();
  const onPhoneAction=vi.fn();
  const onSelectTab=vi.fn();
  const layout:WorkbenchLayout={mode:'dual',splitRatio:42,boardGroup:'stage'};
  render(h(HomeTopBar,{
   plugin,now:new Date(2026,11,15,10,0,0),today:'2026-12-15',
   pulseItems:[],layout,narrow:true,phone:true,narrowTab:'records',recordPrivacy:true,
   todayRecordsActive:false,doingActive:false,completedActive:false,showRecallCapture:false,
   navPins:null,navTrigger:null,onSelectNarrowTab:onSelectTab,onPhoneAction,
   onOpenDaily:vi.fn(),onTogglePicker:vi.fn(),onTogglePulse:vi.fn(),onSetMode:vi.fn(),
   onOpenReview:vi.fn(),onRecallCapture:vi.fn(),onTogglePrivacy:vi.fn(),onOpenShortcuts:vi.fn(),
  }),host);

  expect(q('.wb-narrow-switch',host)).not.toBeNull();
  expect(q('[data-wb-focus="records-search-toggle"]',host)).not.toBeNull();
  expect(q('[data-wb-focus="record-privacy"]',host).getAttribute('aria-pressed')).toBe('true');
  q<HTMLButtonElement>('[data-wb-focus="records-search-toggle"]',host).click();
  expect(onPhoneAction).toHaveBeenCalledTimes(1);
  q<HTMLButtonElement>('[data-wb-focus="narrow-tasks"]',host).click();
  expect(onSelectTab).toHaveBeenCalledWith('tasks');

  render(h(NarrowSwitch,{plugin,narrowTab:'tasks',onSelectTab}),host);
  expect(q('[data-wb-focus="narrow-tasks"]',host).getAttribute('aria-pressed')).toBe('true');
  render(h(NarrowSwitch,{plugin,narrowTab:'tasks',pinActive:true,onSelectTab}),host);
  expect(q('[data-wb-focus="narrow-tasks"]',host).getAttribute('aria-pressed')).toBe('false');
  expect(q('[data-wb-focus="narrow-tasks"]',host).classList.contains('is-active')).toBe(false);
  expect(q('[data-wb-focus="narrow-records"]',host).getAttribute('aria-pressed')).toBe('false');
  render(null,host);
 });

 it('renders toast with pause/resume, undo and close actions',()=>{
  const host=document.body.appendChild(document.createElement('div'));
  const onPause=vi.fn();const onResume=vi.fn();const onUndo=vi.fn();const onClose=vi.fn();
  render(h(HomeToast,{
   text:'已写入今日日记',tone:'ok',hasUndo:true,undoLabel:'撤销',closeLabel:'关闭提示',
   onPause,onResume,onUndo,onClose,
  }),host);

  const pill=q('.wb-toast',host);
  pill.dispatchEvent(new MouseEvent('mouseenter'));
  pill.dispatchEvent(new MouseEvent('mouseleave'));
  expect(onPause).toHaveBeenCalledTimes(1);
  expect(onResume).toHaveBeenCalledTimes(1);
  q<HTMLButtonElement>('.wb-toast-undo',host).click();
  q<HTMLButtonElement>('.wb-toast-close',host).click();
  expect(onUndo).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  render(null,host);
 });

 it('toggles compact onboarding expansion and reflects sandbox busy state',()=>{
  const host=document.body.appendChild(document.createElement('div'));
  const plugin=makePlugin();
  let expanded=false;
  const baseProps={
   plugin,error:'',hasDaily:true,dailyFolderLabel:'Daily',dailyUsable:true,compact:true,
   compactExpanded:false,sandboxBusy:false,hasGoal:false,
   onToggleCompact:()=>{expanded=!expanded;render(h(HomeOnboarding,{...baseProps,compactExpanded:expanded}),host);},
   onDismiss:vi.fn(),onOpenDailySettings:vi.fn(),onOpenSettings:vi.fn(),
   onGoCapture:vi.fn(),onGoSidebar:vi.fn(),onGoShare:vi.fn(),onGoGoals:vi.fn(),
   onCreateSandbox:vi.fn(),onOpenSandboxNote:vi.fn(),onCleanSandbox:vi.fn(),
  };
  render(h(HomeOnboarding,baseProps),host);
  expect(q('.wb-onboarding',host).classList.contains('is-compact')).toBe(true);
  const toggle=q<HTMLButtonElement>('.wb-onboarding-title-wrap button',host);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  toggle.click();
  expect(q('.wb-onboarding',host).classList.contains('is-compact')).toBe(false);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(qa('.wb-onboarding-checklist .wb-onboarding-step',host)).toHaveLength(3);
  expect(q('.wb-onboarding-title-wrap .wb-review-stat',host).textContent).toBe('0/3');
  const createBtn=q<HTMLButtonElement>('[data-wb-focus="onboarding-sandbox-create"]',host);
  expect(createBtn.disabled).toBe(false);
  expect(createBtn.className).toBe('wb-review-pill');

  render(h(HomeOnboarding,{...baseProps,compactExpanded:expanded,sandboxBusy:true}),host);
  expect(q<HTMLButtonElement>('[data-wb-focus="onboarding-sandbox-create"]',host).disabled).toBe(true);
  render(null,host);
 });
});

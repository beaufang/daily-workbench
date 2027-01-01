import { Platform, setTooltip } from 'obsidian';
import type { ComponentChildren } from 'preact';
import type HomePlugin from '../main';
import type { RecordSnapshot } from '../record-service';
import type { OnboardingSandboxState } from '../settings';
import { MODES, MODE_LABELS, type WorkbenchLayout, type WorkspaceMode } from '../workbench/layout';
import type { WorkbenchRecord, WorkbenchSnapshot } from '../workbench/parse';
import { dailyTaskSummary } from '../workbench/query';
import { SANDBOX_DEFAULT_FOLDER } from '../workbench/onboarding-sandbox';
import { runAction } from './dom';
import type { FlashTone } from './flash';
import { Icon } from './modal';

export function formatTopDate(now:Date,locale:'zh'|'en'='zh'){
 if(locale==='en')return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',weekday:'short'}).format(now);
 const weekday='周'+'日一二三四五六'[now.getDay()];
 return (now.getMonth()+1)+'月'+now.getDate()+'日 '+weekday;
}

const tip=(label:string|undefined)=>(el:HTMLElement|null)=>{if(el&&label!==undefined)setTooltip(el,label);};

export function HomeLoading({text}:{text:string}){
 return <div class="wb-loading">
  <Icon name="loader"/>
  <p class="wb-hint">{text}</p>
 </div>;
}

export interface HomeToastProps {
 text:string;
 tone:FlashTone;
 hasUndo:boolean;
 undoLabel:string;
 closeLabel:string;
 onPause:()=>void;
 onResume:()=>void;
 onUndo:()=>void;
 onClose:()=>void;
}

export function HomeToast({text,tone,hasUndo,undoLabel,closeLabel,onPause,onResume,onUndo,onClose}:HomeToastProps){
 return <div class={'wb-toast is-visible'+(tone==='error'?' is-error':'')} role="status"
  onMouseEnter={onPause} onMouseLeave={onResume} onFocusIn={onPause} onFocusOut={onResume}>
  <Icon name={tone==='error'?'alert-circle':'check-circle-2'}/>
  <span class="wb-toast-text" ref={tip(text)}>{text}</span>
  {hasUndo&&<button type="button" class="wb-toast-undo" aria-label={undoLabel} onClick={()=>runAction(onUndo)}>{undoLabel}</button>}
  <button type="button" class="wb-toast-close" aria-label={closeLabel} onClick={()=>runAction(onClose)}><Icon name="x"/></button>
 </div>;
}

export interface DateGroupProps {
 plugin:HomePlugin;
 now:Date;
 phone:boolean;
 onOpenDaily:()=>void;
 onTogglePicker:(anchor:HTMLButtonElement)=>void;
}

export function DateGroupInner({plugin,now,phone,onOpenDaily,onTogglePicker}:DateGroupProps){
 const locale=plugin.resolvedLocale();
 const dateText=formatTopDate(now,locale);
 const dailyTip=plugin.t('topDailyTooltip').replace('{date}',dateText);
 return <>
  <button type="button" class="wb-today-btn" data-wb-focus="daily" ref={tip(dailyTip)} onClick={()=>runAction(onOpenDaily)}>
   <Icon name="calendar-days"/>
   <span class="wb-today-label">{phone?(locale==='zh'?'今日日记':'Today'):dateText}</span>
  </button>
  <button type="button" class="wb-icon-button wb-daily-more" data-wb-focus="daily-more" aria-haspopup="dialog" aria-expanded={false}
   aria-label={plugin.t('topDailyPickerLabel')} ref={tip(plugin.t('topDailyPickerLabel'))} onClick={event=>onTogglePicker(event.currentTarget)}>
   <Icon name="chevron-down"/>
  </button>
 </>;
}

export function DateGroup(props:DateGroupProps){
 return <div class="wb-date-group"><DateGroupInner {...props}/></div>;
}

export interface NarrowSwitchProps {
 plugin:HomePlugin;
 narrowTab:'records'|'tasks';
 pinActive?:boolean;
 onSelectTab:(tab:'records'|'tasks')=>void;
 children?:ComponentChildren;
}

export function NarrowSwitch({plugin,narrowTab,pinActive=false,onSelectTab,children}:NarrowSwitchProps){
 const tabs:[('records'|'tasks'),string][]=[['records',plugin.t('modeRecords')],['tasks',plugin.t('modeTasks')]];
 return <nav class="wb-narrow-switch" aria-label={plugin.t('narrowSwitchAria')}>
  {tabs.map(([id,label])=>{
   const active=!pinActive&&narrowTab===id;
   return <button type="button" key={id} class={'wb-narrow-tab'+(active?' is-active':'')}
    aria-pressed={active} data-wb-focus={'narrow-'+id} onClick={()=>runAction(()=>onSelectTab(id))}>{label}</button>;
  })}
  {children}
 </nav>;
}

function PrivacyToggle({plugin,enabled,onToggle}:{plugin:HomePlugin;enabled:boolean;onToggle:()=>void}){
 const label=enabled?plugin.t('recordPrivacyOff'):plugin.t('recordPrivacyOn');
 return <button type="button" class={'wb-icon-button wb-top-privacy wb-privacy-toggle'+(enabled?' is-active':'')}
  data-wb-focus="record-privacy" aria-pressed={enabled} aria-label={label} ref={tip(label)}
  onMouseDown={event=>event.preventDefault()} onClick={()=>runAction(onToggle)}>
  <Icon name={enabled?'eye-off':'eye'}/>
 </button>;
}

export interface HomeTopBarProps {
 plugin:HomePlugin;
 now:Date;
 today:string;
 records?:RecordSnapshot;
 pulseItems:readonly WorkbenchRecord[];
 layout:WorkbenchLayout;
 narrow:boolean;
 phone:boolean;
 narrowTab:'records'|'tasks';
 phoneGoalsActive?:boolean;
 recordPrivacy:boolean;
 todayRecordsActive:boolean;
 doingActive:boolean;
 completedActive:boolean;
 showRecallCapture:boolean;
 navPins:ComponentChildren;
 navTrigger:ComponentChildren;
 onSelectNarrowTab:(tab:'records'|'tasks')=>void;
 onPhoneAction:()=>void;
 onOpenDaily:()=>void;
 onTogglePicker:(anchor:HTMLButtonElement)=>void;
 onTogglePulse:(kind:'records'|'doing'|'completed')=>void;
 onSetMode:(mode:WorkspaceMode)=>void;
 onOpenReview:(mode:'daily'|'weekly')=>void;
 onRecallCapture:()=>void;
 onTogglePrivacy:()=>void;
 onOpenShortcuts:()=>void;
}

export function HomeTopBar(props:HomeTopBarProps){
 const {plugin,now,today,records,pulseItems,layout,narrow,phone,narrowTab,recordPrivacy}=props;
 const locale=plugin.resolvedLocale();
 const t=(key:Parameters<HomePlugin['t']>[0])=>plugin.t(key);
 const reviewTip=Platform.isMobile?undefined:(t('dailyReview')+' · '+t('topReviewDesc').replace('{label}',t('weeklyReview')));

 if(narrow&&phone){
  const recordsActive=narrowTab==='records';
  return <NarrowSwitch plugin={plugin} narrowTab={narrowTab} pinActive={!!props.phoneGoalsActive} onSelectTab={props.onSelectNarrowTab}>
   {props.navPins}
   <button type="button" class="wb-icon-button wb-phone-action" data-wb-focus={recordsActive?'records-search-toggle':'capture'}
    aria-label={recordsActive?(locale==='zh'?'搜索记录':'Search records'):t('quickCapture')} onClick={()=>runAction(props.onPhoneAction)}>
    <Icon name={recordsActive?'search':'pencil'}/>
   </button>
   <PrivacyToggle plugin={plugin} enabled={recordPrivacy} onToggle={props.onTogglePrivacy}/>
   {props.navTrigger}
  </NarrowSwitch>;
 }

 const todayRecs=(records?.items??[]).filter(item=>item.date===today&&plugin.data.allowed(item.path)).length;
 const summary=dailyTaskSummary([...pulseItems],today);
 const done=summary.completed.length;
 const total=done+summary.focus.length;
 const pulseItemsList:[('records'|'doing'|'completed'),string,string,string,string,boolean,boolean][]=[
  ['records','pen-line',t('topPulseLogged'),String(todayRecs),t('topPulseLoggedLabel').replace('{n}',String(todayRecs)).replace('{action}',t(props.todayRecordsActive?'topPulseLoggedShowAll':'topPulseLoggedTodayOnly')),props.todayRecordsActive,false],
  ['doing','play',t('topPulseDoing'),String(summary.doing),t('topPulseDoingLabel').replace('{n}',String(summary.doing)).replace('{action}',t(props.doingActive?'topPulseDoingShowPending':'topPulseDoingShowOnly')),props.doingActive,summary.doing>0],
  ['completed','check-circle-2',t('topPulseDone'),done+'/'+total,t('topPulseDoneLabel').replace('{d}',String(done)).replace('{t}',String(total)).replace('{action}',t(props.completedActive?'topPulseDoneReturnFocus':'topPulseDoneViewCompleted')),props.completedActive,false],
 ];
 const modeText:Record<WorkspaceMode,string>={dual:t('modeDual'),records:t('modeRecords'),tasks:t('modeTasks')};

 return <>
  <div class="wb-top-left">
   <DateGroup plugin={plugin} now={now} phone={phone} onOpenDaily={props.onOpenDaily} onTogglePicker={props.onTogglePicker}/>
   <div class="wb-pulse" role="group" aria-label={t('topPulseAria')}>
    {pulseItemsList.map(([kind,iconName,prefix,value,label,pressed,emphasis])=><button type="button" key={kind}
     class={'wb-pulse-item'+(emphasis?' is-doing':'')} data-wb-focus={'pulse-'+kind} aria-pressed={pressed} aria-label={label}
     ref={tip(label)} onClick={()=>runAction(()=>props.onTogglePulse(kind))}>
     <Icon name={iconName}/><span class="wb-pulse-label">{prefix}</span><span class="wb-pulse-num">{value}</span>
    </button>)}
   </div>
  </div>
  <div class="wb-mode-switch" role="group" aria-label={t('topModeSwitchAria')}>
   {MODES.map(mode=>{
    const active=layout.mode===mode;
    return <button type="button" key={mode} class={'wb-mode-btn'+(active?' is-active':'')} data-wb-focus={'mode-'+mode}
     aria-pressed={active} onClick={()=>runAction(()=>props.onSetMode(mode))}>{modeText[mode]||MODE_LABELS[mode]}</button>;
   })}
  </div>
  <div class="wb-top-right">
   {props.navPins}
   <button type="button" class="wb-quiet wb-labeled wb-top-review" aria-label={t('dailyReview')} data-wb-focus="daily-review"
    ref={tip(reviewTip)} onClick={()=>runAction(()=>props.onOpenReview('daily'))}
    onContextMenu={event=>{event.preventDefault();props.onOpenReview('weekly');}}>
    <Icon name="calendar-check-2"/><span class="wb-label-text">{locale==='zh'?'收口':'Wrap up'}</span>
   </button>
   {props.showRecallCapture&&<button type="button" class="wb-quiet wb-labeled" aria-label={t('quickCapture')} data-wb-focus="capture"
    ref={tip(t('quickCapture'))} onClick={()=>runAction(props.onRecallCapture)}>
    <Icon name="pencil"/><span class="wb-label-text">{t('quickCapture')}</span>
   </button>}
   <span class="wb-top-sep" aria-hidden="true"/>
   <PrivacyToggle plugin={plugin} enabled={recordPrivacy} onToggle={props.onTogglePrivacy}/>
   {props.navTrigger}
   <button type="button" class="wb-icon-button wb-top-shortcuts" aria-label={t('topShortcutsLabel')} data-wb-focus="shortcuts"
    ref={tip(t('topShortcutsLabel'))} onClick={()=>runAction(props.onOpenShortcuts)}><Icon name="keyboard"/></button>
  </div>
 </>;
}

export interface HomeOnboardingProps {
 plugin:HomePlugin;
 records?:RecordSnapshot;
 snapshot?:WorkbenchSnapshot;
 error:string;
 hasDaily:boolean;
 dailyFolderLabel:string;
 dailyUsable:boolean;
 compact:boolean;
 compactExpanded:boolean;
 sandbox?:OnboardingSandboxState;
 sandboxBusy:boolean;
 hasGoal:boolean;
 onToggleCompact:()=>void;
 onDismiss:()=>void;
 onOpenDailySettings:()=>void;
 onOpenSettings:()=>void;
 onGoCapture:()=>void;
 onGoSidebar:()=>void;
 onGoShare:()=>void;
 onGoGoals:()=>void;
 onCreateSandbox:()=>void;
 onOpenSandboxNote:(path:string)=>void;
 onCleanSandbox:()=>unknown;
}

export function HomeOnboarding(props:HomeOnboardingProps){
 const {plugin,records,snapshot,error,hasDaily,dailyFolderLabel,dailyUsable,compact,compactExpanded,sandbox,sandboxBusy,hasGoal}=props;
 const locale=plugin.resolvedLocale();
 const openParen=locale==='zh'?'（':' (';
 const closeParen=locale==='zh'?'）':')';
 const hasRecord=(records?.items.length??0)>0;
 const hasAnnotation=!!records?.items.some(row=>row.text.includes('<!-- wb:quote')||(/^>\s+/m.test(row.text)&&/^\[\[[^\]\r\n]+#/.test(row.text.trim())));
 const hasTask=(snapshot?.items.length??0)>0;
 const step3Done=plugin.onboardingSharedPreviewed||hasGoal;
 const doneCount=Number(hasRecord)+Number(hasTask||hasAnnotation)+Number(step3Done);
 const article=sandbox?.files[0]?.path;

 return <section class={'wb-onboarding'+(compact&&!compactExpanded?' is-compact':'')} aria-label={plugin.t('onboardingTitle')}>
  <div class="wb-onboarding-head">
   <div class="wb-onboarding-title-wrap">
    <Icon name="sparkles"/>
    {compact?<button type="button" class="wb-text-button" aria-expanded={compactExpanded} onClick={()=>runAction(props.onToggleCompact)}>
     {plugin.t('onboardingTitle')}<Icon name="chevron-down"/>
    </button>:<span class="wb-label">{plugin.t('onboardingTitle')}</span>}
    <span class="wb-review-stat">{doneCount+'/3'}</span>
    <span class="wb-hint">{plugin.t('onboardingLead')}</span>
   </div>
   <button type="button" class="wb-text-button" data-wb-focus="onboarding-dismiss" onClick={()=>runAction(props.onDismiss)}>
    {plugin.t('onboardingDismiss')}
   </button>
  </div>
  {(!dailyUsable||!!error)&&<div class="wb-onboarding-steps">
   <div class={'wb-onboarding-step'+(dailyUsable?' is-done':'')}>
    <Icon name={dailyUsable?'check-circle-2':'circle'}/>
    <span>{hasDaily?(dailyUsable?plugin.t('onboardingStepDaily')+openParen+dailyFolderLabel+closeParen:plugin.t('onboardingExcluded').replace('{folder}',dailyFolderLabel)):plugin.t('onboardingStepDaily')}</span>
    {!hasDaily&&<button type="button" class="wb-text-button" onClick={()=>runAction(props.onOpenDailySettings)}>{plugin.t('onboardingOpenDaily')}</button>}
    {hasDaily&&!dailyUsable&&<button type="button" class="wb-text-button" onClick={()=>runAction(props.onOpenSettings)}>{plugin.t('onboardingCheckExclude')}</button>}
   </div>
   <div class="wb-onboarding-step is-done">
    <Icon name="check-circle-2"/>
    <span>{plugin.t('onboardingStepSections')+openParen+'## '+plugin.settings.sections.records+' / ## '+plugin.settings.sections.workbench+closeParen}</span>
    <button type="button" class="wb-text-button" onClick={()=>runAction(props.onOpenSettings)}>{plugin.t('onboardingOpenSettings')}</button>
   </div>
  </div>}
  <div class="wb-onboarding-checklist">
   <div class={'wb-onboarding-step'+(hasRecord?' is-done':'')}>
    <Icon name={hasRecord?'check-circle-2':'circle'}/>
    <span>{plugin.t('onboardingCheck1')}</span>
    {!hasRecord&&<button type="button" class="wb-text-button" data-wb-focus="onboarding-go-capture" onClick={()=>runAction(props.onGoCapture)}>
     {plugin.t('onboardingGoCapture')}
    </button>}
   </div>
   <div class={'wb-onboarding-step'+(hasTask||hasAnnotation?' is-done':'')}>
    <Icon name={hasTask||hasAnnotation?'check-circle-2':'circle'}/>
    <span>{plugin.t('onboardingCheck2')}</span>
    <button type="button" class="wb-text-button" data-wb-focus="onboarding-go-sidebar" onClick={()=>runAction(props.onGoSidebar)}>
     {plugin.t('onboardingGoSidebar')}
    </button>
   </div>
   <div class={'wb-onboarding-step'+(step3Done?' is-done':'')}>
    <Icon name={step3Done?'check-circle-2':'circle'}/>
    <span>{plugin.t('onboardingCheck3')}</span>
    <button type="button" class="wb-text-button" data-wb-focus="onboarding-go-share" onClick={()=>runAction(props.onGoShare)}>
     {plugin.t('onboardingGoShare')}
    </button>
    <button type="button" class="wb-text-button" data-wb-focus="onboarding-go-goals" onClick={()=>runAction(props.onGoGoals)}>
     {plugin.t('onboardingGoGoals')}
    </button>
   </div>
  </div>
  <div class="wb-onboarding-sandbox">
   {!sandbox?<>
    <span class="wb-hint">{plugin.t('onboardingSandboxLabel').replace('{folder}',SANDBOX_DEFAULT_FOLDER)}</span>
    <button type="button" class="wb-review-pill" disabled={!dailyUsable||!!error||sandboxBusy} data-wb-focus="onboarding-sandbox-create"
     onClick={()=>runAction(props.onCreateSandbox)}>{plugin.t('onboardingSandboxCreate')}</button>
   </>:<>
    <span class="wb-hint">{plugin.t('onboardingSandboxLabel').replace('{folder}',sandbox.folder)}</span>
    <div class="wb-onboarding-sandbox-actions">
     {article&&<button type="button" class="wb-text-button" data-wb-focus="onboarding-sandbox-article"
      onClick={()=>runAction(()=>props.onOpenSandboxNote(article))}>{plugin.t('onboardingSandboxOpenArticle')}</button>}
     {sandbox.goalPath&&<button type="button" class="wb-text-button" data-wb-focus="onboarding-sandbox-goal"
      onClick={()=>runAction(()=>props.onOpenSandboxNote(sandbox.goalPath!))}>{plugin.t('onboardingSandboxOpenGoal')}</button>}
     <button type="button" class="wb-danger" disabled={sandboxBusy} data-wb-focus="onboarding-sandbox-clean"
      onClick={()=>runAction(props.onCleanSandbox)}>{plugin.t('onboardingSandboxClean')}</button>
    </div>
   </>}
  </div>
 </section>;
}

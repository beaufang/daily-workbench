import { Menu, setTooltip } from 'obsidian';
import { createRef, type TargetedMouseEvent } from 'preact';
import type HomePlugin from '../main';
import type { RecordLinkFilter } from '../markdown-tokens';
import { ANNOTATION_KINDS } from '../note-annotations';
import type { RecordEntry, RecordSnapshot } from '../record-service';
import { RECORD_RANGES, RECORD_RANGE_LABELS, type RecordAnnotationKindFilter, type RecordDistillFilter, type RecordKindFilter, type RecordRange, type Target } from '../settings';
import { annotationKindLabel } from './annotation-kind';
import { modKey, runAction, showMenuAt } from './dom';
import { Icon } from './modal';
import type { RecordReviewMode } from './modals/record-review';

const tip=(label:string)=>(el:HTMLElement|null)=>{if(el)setTooltip(el,label);};

export function recordKindLabel(plugin:HomePlugin,kind:RecordKindFilter,annKind?:RecordAnnotationKindFilter):string {
 if(kind==='annotation'){
  const base=plugin.t('recordKindAnnotation');
  if(!annKind)return base;
  return base+' · '+(annKind==='none'?plugin.t('recordAnnKindNone'):annotationKindLabel(plugin,annKind));
 }
 if(kind==='reply')return plugin.t('recordKindReply');
 if(kind==='quote')return plugin.t('recordKindQuote');
 if(kind==='attachment')return plugin.t('recordKindAttachment');
 if(kind==='task-open')return plugin.t('recordKindTaskOpen');
 return plugin.t('recordKindTask');
}

export interface CaptureViewProps {
 plugin:HomePlugin;
 phone:boolean;
 expanded:boolean;
 captureError:string;
 captureMessage:string;
 target?:Target;
 targetLabel:string;
 captureDate?:string;
 suggestedBackfillDate?:string;
 submitDisabled:boolean;
 mountField:(field:HTMLDivElement|null)=>void;
 onSnippet:(snippet:string)=>void;
 onFiles:(files:File[])=>void;
 onOpenBackfill:(anchor:HTMLElement)=>void;
 onClearBackfill:()=>void;
 onUseSuggestedBackfill?:()=>void;
 onExpand:()=>void;
 onStudio:()=>void;
 onSubmit:(button:HTMLButtonElement)=>void;
}

export function RecordCaptureInner(props:CaptureViewProps){
 const {plugin,phone,expanded,captureError,captureMessage,target,targetLabel,captureDate,suggestedBackfillDate,submitDisabled}=props;
 const fileRef=createRef<HTMLInputElement>();
 const submitRef=createRef<HTMLButtonElement>();
 const expandLabel=expanded?'收起编辑':'展开编辑';
 const tool=(iconName:string,label:string,run:()=>void)=>(
  <button type="button" class="wb-icon-button wb-capture-tool" aria-label={label} onMouseDown={e=>e.preventDefault()} onClick={()=>runAction(run)}>
   <Icon name={iconName}/>
  </button>
 );
 const backfillLabel=captureDate?plugin.t('recordBackfillChip').replace('{d}',captureDate.slice(5)):plugin.t('recordBackfillBtn');
 const submitText=captureDate?plugin.t('recordBackfillSubmit'):'记录';
 return <>
  <div class="wb-capture-body">
   <div class="wb-capture-field" ref={props.mountField}/>
   <div class="wb-capture-bar">
    <div class="wb-capture-tools">
     {tool('hash','插入 #标签',()=>props.onSnippet('#'))}
     {tool('link','插入 [[双链]]',()=>props.onSnippet('[['))}
     {tool('at-sign','插入 @快捷双链',()=>props.onSnippet('@'))}
     {phone&&<>
      <input ref={fileRef} type="file" multiple hidden onChange={event=>{
       const files=Array.from(event.currentTarget.files??[]);
       event.currentTarget.value='';
       if(files.length)props.onFiles(files);
      }}/>
      {tool('paperclip','添加附件',()=>fileRef.current?.click())}
     </>}
     {captureDate?(
      <span class="wb-capture-backfill-chip">
       <button type="button" class="wb-capture-backfill-main" data-wb-focus="capture-backfill"
        aria-haspopup="menu" aria-label={backfillLabel} ref={tip(targetLabel||backfillLabel)}
        onMouseDown={e=>e.preventDefault()} onClick={e=>runAction(()=>props.onOpenBackfill(e.currentTarget))}>
        <Icon name="calendar-clock"/><span>{backfillLabel}</span>
       </button>
       <button type="button" class="wb-capture-backfill-clear" aria-label={plugin.t('recordBackfillClear')}
        ref={tip(plugin.t('recordBackfillClear'))} onMouseDown={e=>e.preventDefault()} onClick={()=>runAction(props.onClearBackfill)}>
        <Icon name="x"/>
       </button>
      </span>
     ):(
      <button type="button" class="wb-icon-button wb-capture-tool wb-capture-backfill" data-wb-focus="capture-backfill"
       aria-haspopup="menu" aria-label={plugin.t('recordBackfillBtn')} ref={tip(plugin.t('recordBackfillBtn'))}
       onMouseDown={e=>e.preventDefault()} onClick={e=>runAction(()=>props.onOpenBackfill(e.currentTarget))}>
       <Icon name="calendar-clock"/>
      </button>
     )}
     {!captureDate&&suggestedBackfillDate&&props.onUseSuggestedBackfill&&(
      <button type="button" class="wb-text-button wb-capture-suggest-date" data-wb-focus="capture-backfill-suggest"
       onMouseDown={e=>e.preventDefault()} onClick={()=>runAction(props.onUseSuggestedBackfill!)}>
       {'补记到 '+suggestedBackfillDate.slice(5)}
      </button>
     )}
     <button type="button" class="wb-icon-button wb-capture-tool wb-capture-expand" data-wb-focus="capture-expand"
      aria-haspopup="dialog" aria-expanded={expanded} aria-label={expandLabel} onMouseDown={e=>e.preventDefault()}
      onClick={()=>runAction(props.onExpand)}><Icon name={expanded?'minimize-2':'maximize-2'}/></button>
     <button type="button" class="wb-icon-button wb-capture-tool wb-capture-studio" data-wb-focus="capture-studio"
      aria-label={plugin.t('recordStudioOpen')} ref={tip(plugin.t('recordStudioOpen'))} onMouseDown={e=>e.preventDefault()}
      onClick={()=>runAction(props.onStudio)}><Icon name="external-link"/></button>
    </div>
    <div class="wb-capture-right">
     {!captureError&&<span class={'wb-capture-status'+(captureMessage?' is-ok':'')}
      ref={el=>{if(el)setTooltip(el,captureMessage);}}>{captureMessage||modKey()+' + Enter'}</span>}
     <button type="button" ref={el=>{
      submitRef.current=el;
      if(el)setTooltip(el,targetLabel?submitText+' · '+targetLabel:'');
     }} class="wb-primary" data-wb-focus="capture-submit" disabled={submitDisabled}
      aria-description={targetLabel||undefined} onClick={()=>runAction(()=>{if(submitRef.current)props.onSubmit(submitRef.current);})}>{submitText}</button>
    </div>
   </div>
   {captureError&&<div class="wb-capture-status is-error" role="alert"><Icon name="alert-triangle"/><span>{captureError}</span></div>}
  </div>
  {!target&&<p class="wb-capture-dest">目标未配置或不可用：请在设置中允许日记目录。</p>}
 </>;
}

export interface ToolbarProps {
 plugin:HomePlugin;
 phone:boolean;
 solo:boolean;
 railCollapsed:boolean;
 recordText:string;
 pendingSearchFocus:boolean;
 recordRange:RecordRange;
 recordDate?:string;
 calendarOpen:boolean;
 recordLink?:RecordLinkFilter;
 linkLabel:(kind:RecordLinkFilter)=>string;
 topicsActive:boolean;
 topicsOpen:boolean;
 selectActive:boolean;
 toolsRef:(el:HTMLDivElement|null)=>void;
 onToggleRail:()=>void;
 onSearchInput:(value:string)=>void;
 onSearchClear:()=>void;
 onSelectRange:(value:typeof RECORD_RANGES[number])=>void;
 onToggleCalendar:()=>void;
 onOpenReview:(mode?:RecordReviewMode)=>void;
 onToggleLink:()=>void;
 onOpenTopics:(anchor:HTMLElement)=>void;
 onToggleSelect:()=>void;
}

export function RecordToolbar(props:ToolbarProps){
 const {plugin,phone,solo,railCollapsed,recordText,pendingSearchFocus,recordRange,recordDate,calendarOpen,recordLink,topicsActive,topicsOpen,selectActive}=props;
 const searchBoxRef=createRef<HTMLDivElement>();
 const searchInputRef=createRef<HTMLInputElement>();
 const clearRef=createRef<HTMLButtonElement>();
 const rangeLabel=recordRange==='day'&&recordDate?recordDate.slice(5):RECORD_RANGE_LABELS[recordRange];
 const railOpen=solo&&!railCollapsed;
 const linkActive=!!recordLink;
 const linkTip=recordLink?props.linkLabel(recordLink)+'（点击取消）':plugin.t('recordLinkToggle');
 const selectTip=selectActive?'退出多选':'多选整理与合成';
 const openRangeMenu=(event:TargetedMouseEvent<HTMLButtonElement>)=>{
  const menu=new Menu();
  for(const value of RECORD_RANGES){
   menu.addItem(item=>item.setTitle(RECORD_RANGE_LABELS[value]).setChecked(recordRange===value).onClick(()=>props.onSelectRange(value)));
  }
  showMenuAt(event.currentTarget,menu);
 };
 return <div class="wb-record-tools" ref={props.toolsRef}>
  {solo&&railCollapsed&&<button type="button" class="wb-pill-trigger wb-icon-button wb-rail-toggle" data-wb-focus="records-rail-toggle"
   aria-label={plugin.t('railExpand')} ref={tip(plugin.t('railExpand'))} onClick={()=>runAction(props.onToggleRail)}>
   <Icon name="panel-left-open"/>
  </button>}
  <div ref={searchBoxRef} class={'wb-search-box'+(phone&&(!!recordText||pendingSearchFocus)?' is-open':'')}>
   <Icon name="search"/>
   <input ref={el=>{
    searchInputRef.current=el;
    if(el&&el.value!==recordText)el.value=recordText;
   }} type="search" class="wb-search wb-record-search" placeholder="搜索记录…" aria-label="搜索记录"
    aria-description="支持空格多词、引号短语、-排除词与 #标签"
    data-wb-focus="records-search" enterKeyHint={phone?'search':undefined} defaultValue={recordText}
    onBlur={phone?()=>{if(!searchInputRef.current?.value)searchBoxRef.current?.classList.remove('is-open');}:undefined}
    onInput={event=>{
     const value=event.currentTarget.value;
     if(clearRef.current)clearRef.current.hidden=!value;
     props.onSearchInput(value);
    }}
    onKeyDown={event=>{
     if(event.key!=='Escape'||event.isComposing)return;
     event.preventDefault();
     if(event.currentTarget.value){
      event.currentTarget.value='';
      if(clearRef.current)clearRef.current.hidden=true;
      props.onSearchClear();
     }else event.currentTarget.blur();
    }}/>
   <button ref={clearRef} type="button" class="wb-search-clear" hidden={!recordText} aria-label="清除搜索"
    onClick={()=>runAction(()=>{
     if(searchInputRef.current)searchInputRef.current.value='';
     if(clearRef.current)clearRef.current.hidden=true;
     props.onSearchClear();
    })}><Icon name="x"/></button>
  </div>
  {!railOpen&&<>
   <button type="button" class={'wb-pill-trigger wb-record-range'+(recordRange!=='all'?' is-filtered':'')} data-wb-focus="records-range"
    aria-label={'时间范围：'+rangeLabel} aria-haspopup="menu" onClick={openRangeMenu}>
    <span>{rangeLabel}</span><Icon name="chevron-down"/>
   </button>
   <button type="button" class={'wb-pill-trigger wb-icon-button wb-record-calendar'+(recordRange==='day'?' is-filtered':'')} data-wb-focus="records-calendar"
    aria-haspopup="dialog" aria-expanded={calendarOpen} aria-label={calendarOpen?'关闭记录日历':'打开记录日历'}
    onClick={()=>runAction(props.onToggleCalendar)}><Icon name="calendar"/></button>
   <button type="button" class="wb-pill-trigger wb-record-review-button" data-wb-focus="records-review" aria-haspopup="dialog" aria-label="回顾"
    onClick={()=>runAction(()=>props.onOpenReview())}><Icon name="history"/><span class="wb-review-btn-label">回顾</span></button>
   {!phone&&<button type="button" class={'wb-pill-trigger wb-icon-button wb-record-link-filter'+(linkActive?' is-filtered':'')} data-wb-focus="records-link"
    aria-label={linkTip} aria-pressed={linkActive} ref={tip(linkTip)} onClick={()=>runAction(props.onToggleLink)}><Icon name="link"/></button>}
   <button type="button" class={'wb-pill-trigger wb-icon-button wb-record-topics'+(topicsActive?' is-filtered':'')} data-wb-focus="records-topics"
    aria-label={phone?'筛选形态、标签、笔记、星标或链接':'形态筛选、主题标签与常用筛选器'} aria-haspopup="dialog" aria-expanded={topicsOpen}
    onClick={event=>runAction(()=>props.onOpenTopics(event.currentTarget))}><Icon name={phone?'sliders-horizontal':'hash'}/></button>
  </>}
  <button type="button" class={'wb-pill-trigger wb-icon-button wb-record-select-toggle'+(selectActive?' is-filtered':'')} data-wb-focus="records-select"
   aria-pressed={selectActive} ref={tip(selectTip)} onClick={()=>runAction(props.onToggleSelect)}><Icon name="check-square"/></button>
 </div>;
}

export interface FilterChipsProps {
 plugin:HomePlugin;
 recordLink?:RecordLinkFilter;
 linkLabel:(kind:RecordLinkFilter)=>string;
 recordKind?:RecordKindFilter;
 recordAnnKind?:RecordAnnotationKindFilter;
 recordDistill?:RecordDistillFilter;
 recordStarred:boolean;
 recordTags:readonly string[];
 recordNote?:string;
 recordRange:RecordRange;
 recordDate?:string;
 onSelectLink:(kind:RecordLinkFilter|undefined)=>void;
 onSelectKind:(kind:RecordKindFilter|undefined)=>void;
 onSelectAnnKind:(kind:RecordAnnotationKindFilter|undefined)=>void;
 onSelectDistill:(distill:RecordDistillFilter|undefined)=>void;
 onClearStarred:()=>void;
 onRemoveTag:(tag:string)=>void;
 onClearNote:()=>void;
 onClearDate:()=>void;
}

export function RecordFilterChips(props:FilterChipsProps){
 const {plugin,recordLink,recordKind,recordAnnKind,recordDistill,recordStarred,recordTags,recordNote,recordRange,recordDate}=props;
 const openLinkMenu=(event:TargetedMouseEvent<HTMLButtonElement>)=>{
  const menu=new Menu();
  for(const mode of ['web','wiki','any'] as const){
   menu.addItem(item=>item.setTitle(props.linkLabel(mode)).setChecked(recordLink===mode).onClick(()=>{
    if(recordLink!==mode)props.onSelectLink(mode);
   }));
  }
  menu.addSeparator();
  menu.addItem(item=>item.setTitle(plugin.t('recordLinkClear')).setIcon('x').onClick(()=>props.onSelectLink(undefined)));
  showMenuAt(event.currentTarget,menu);
 };
 const openKindSubMenu=(event:TargetedMouseEvent<HTMLButtonElement>)=>{
  if(!recordKind)return;
  const menu=new Menu();
  if(recordKind==='annotation'){
   menu.addItem(item=>item.setTitle(plugin.t('recordAnnKindAll')).setChecked(!recordAnnKind).onClick(()=>props.onSelectAnnKind(undefined)));
   for(const k of ANNOTATION_KINDS){
    menu.addItem(item=>item.setTitle(annotationKindLabel(plugin,k)).setChecked(recordAnnKind===k).onClick(()=>props.onSelectAnnKind(k)));
   }
   menu.addItem(item=>item.setTitle(plugin.t('recordAnnKindNone')).setChecked(recordAnnKind==='none').onClick(()=>props.onSelectAnnKind('none')));
   menu.addSeparator();
   menu.addItem(item=>item.setTitle(plugin.t('recordKindClear')).setIcon('x').onClick(()=>props.onSelectKind(undefined)));
   showMenuAt(event.currentTarget,menu);
   return;
  }
  if(recordKind==='task'||recordKind==='task-open'){
   menu.addItem(item=>item.setTitle(plugin.t('recordKindTask')).setChecked(recordKind==='task').onClick(()=>props.onSelectKind('task')));
   menu.addItem(item=>item.setTitle(plugin.t('recordKindTaskOpen')).setChecked(recordKind==='task-open').onClick(()=>props.onSelectKind('task-open')));
   menu.addSeparator();
   menu.addItem(item=>item.setTitle(plugin.t('recordKindClear')).setIcon('x').onClick(()=>props.onSelectKind(undefined)));
   showMenuAt(event.currentTarget,menu);
  }
 };
 const kindHasMenu=recordKind==='annotation'||recordKind==='task'||recordKind==='task-open';
 const noteLabel=recordNote?recordNote.split('/').pop()!.replace(/\.md$/i,''):'';
 return <div class="wb-filter-chips">
  {recordKind&&(kindHasMenu?(
   <span class="wb-filter-chip-group">
    <button type="button" class="wb-filter-chip wb-filter-chip-main" data-wb-focus="records-kind-chip" aria-haspopup="menu"
     aria-label={'切换形态筛选：'+recordKindLabel(plugin,recordKind,recordAnnKind)} onClick={openKindSubMenu}>
     <Icon name={recordKind==='annotation'?'quote':'list-checks'}/><span>{recordKindLabel(plugin,recordKind,recordAnnKind)}</span><Icon name="chevron-down"/>
    </button>
    <button type="button" class="wb-filter-chip wb-filter-chip-clear" aria-label={plugin.t('recordKindClear')}
     onClick={()=>runAction(()=>props.onSelectKind(undefined))}><Icon name="x"/></button>
   </span>
  ):(
   <button type="button" class="wb-filter-chip" data-wb-focus="records-kind-chip" aria-label={plugin.t('recordKindClear')}
    onClick={()=>runAction(()=>props.onSelectKind(undefined))}>
    <Icon name={recordKind==='reply'?'message-square':recordKind==='attachment'?'paperclip':'quote'}/>
    <span>{recordKindLabel(plugin,recordKind)}</span><Icon name="x"/>
   </button>
  ))}
  {recordDistill&&<button type="button" class="wb-filter-chip" data-wb-focus="records-distill-chip" aria-label={plugin.t('recordDistillClear')}
   onClick={()=>runAction(()=>props.onSelectDistill(undefined))}>
   <Icon name="sparkles"/><span>{plugin.t(recordDistill==='distilled'?'recordDistillDistilled':'recordDistillUndistilled')}</span><Icon name="x"/>
  </button>}
  {recordLink&&<span class="wb-filter-chip-group">
   <button type="button" class="wb-filter-chip wb-filter-chip-main" data-wb-focus="records-link-chip" aria-haspopup="menu"
    aria-label={'切换链接筛选类型：'+props.linkLabel(recordLink)} onClick={openLinkMenu}>
    <Icon name="link"/><span>{props.linkLabel(recordLink)}</span><Icon name="chevron-down"/>
   </button>
   <button type="button" class="wb-filter-chip wb-filter-chip-clear" aria-label={plugin.t('recordLinkClear')}
    onClick={()=>runAction(()=>props.onSelectLink(undefined))}><Icon name="x"/></button>
  </span>}
  {recordStarred&&<button type="button" class="wb-filter-chip" aria-label="清除仅星标筛选" onClick={()=>runAction(props.onClearStarred)}>
   <Icon name="star"/><span>{plugin.t('starredOnly')}</span><Icon name="x"/>
  </button>}
  {recordTags.map(tag=><button type="button" key={tag} class="wb-filter-chip" aria-label={'清除标签筛选 '+tag}
   onClick={()=>runAction(()=>props.onRemoveTag(tag))}><span>{tag}</span><Icon name="x"/></button>)}
  {recordNote&&<button type="button" class="wb-filter-chip" aria-label={'清除提及筛选 '+noteLabel}
   onClick={()=>runAction(props.onClearNote)}><span>{'提及 '+noteLabel}</span><Icon name="x"/></button>}
  {recordRange==='day'&&recordDate&&<button type="button" class="wb-filter-chip" aria-label="退出指定日期视图"
   onClick={()=>runAction(props.onClearDate)}><span>{'日期：'+recordDate.slice(5)}</span><Icon name="x"/></button>}
 </div>;
}

export function RecordErrorBanner({recordError,records,onRetry,onSettings}:{
 recordError?:{text:string;source:boolean};
 records?:RecordSnapshot;
 onRetry:()=>void;
 onSettings:()=>void;
}){
 if(recordError){
  return <div class="wb-record-error">
   <p class="wb-warning">{recordError.text||'记录读取失败，请重试。'}</p>
   {records&&<p class="wb-hint">以下是上次成功读取的记录，可能不完整。</p>}
   <button type="button" class="wb-text-button" onClick={()=>runAction(onRetry)}>重试读取</button>
   {recordError.source&&<button type="button" class="wb-text-button" onClick={()=>runAction(onSettings)}>设置来源</button>}
  </div>;
 }
 if(records?.failures){
  return <div class="wb-record-error">
   <p class="wb-warning">{`${records.failures} 份日记暂时读取失败，当前记录可能不完整。`}</p>
   <button type="button" class="wb-text-button" onClick={()=>runAction(onRetry)}>重试读取</button>
  </div>;
 }
 return null;
}

export function RecordThreadBar({plugin,notePath,items,sortOrder,onToggleOrder,onOpenNote,onShare,onDistill,onClose}:{
 plugin:HomePlugin;
 notePath:string;
 items:readonly RecordEntry[];
 sortOrder:'desc'|'asc';
 onToggleOrder:()=>void;
 onOpenNote:()=>void;
 onShare:()=>void;
 onDistill:()=>void;
 onClose?:()=>void;
}){
 const noteName=notePath.replace(/\.md$/i,'').split('/').pop()||notePath;
 return <div class="wb-thread-bar">
  <div class="wb-thread-info">
   <Icon name="book-open"/>
   <span class="wb-thread-title">{noteName}</span>
   <span class="wb-hint">{items.length+' 条跨天记录'}</span>
  </div>
  <div class="wb-thread-actions">
   <button type="button" class="wb-text-button" data-wb-focus="records-thread-order" onClick={()=>runAction(onToggleOrder)}>
    {plugin.t(sortOrder==='asc'?'threadOrderAsc':'threadOrderDesc')}
   </button>
   <button type="button" class="wb-text-button" onClick={()=>runAction(onOpenNote)}>打开笔记</button>
   {items.length>0&&<>
    <button type="button" class="wb-review-pill is-quiet" data-wb-focus="records-thread-share" onClick={()=>runAction(onShare)}>
     <Icon name="image"/><span>{plugin.t('shareCollectionBtn')}</span>
    </button>
    <button type="button" class="wb-review-pill" data-wb-focus="records-thread-distill" onClick={()=>runAction(onDistill)}>合成/沉淀</button>
   </>}
   {onClose&&<button type="button" class="wb-icon-button wb-thread-close" aria-label={'清除提及筛选 '+noteName} ref={tip('清除提及筛选 '+noteName)}
    onClick={()=>runAction(onClose)}><Icon name="x"/></button>}
  </div>
 </div>;
}

export function RecordBatchBar({plugin,selectedCount,allStarred,canMerge,onSelectAll,onBatchStar,onBatchTag,onBatchMerge,onShare,onDistill,onExit}:{
 plugin:HomePlugin;
 selectedCount:number;
 allStarred:boolean;
 canMerge:boolean;
 onSelectAll:()=>void;
 onBatchStar:()=>void;
 onBatchTag:()=>void;
 onBatchMerge:()=>void;
 onShare:()=>void;
 onDistill:()=>void;
 onExit:()=>void;
}){
 return <div class="wb-record-batch-bar">
  <span class="wb-hint">{'已选 '+selectedCount+' 条记录'}</span>
  <div class="wb-thread-actions">
   <button type="button" class="wb-text-button" onClick={()=>runAction(onSelectAll)}>全选当前</button>
   <button type="button" class="wb-review-pill is-quiet" data-wb-focus="records-batch-star" disabled={!selectedCount} onClick={()=>runAction(onBatchStar)}>
    <Icon name="star"/><span>{plugin.t(allStarred?'recordBatchUnstar':'recordBatchStar')}</span>
   </button>
   <button type="button" class="wb-review-pill is-quiet" data-wb-focus="records-batch-tag" disabled={!selectedCount} onClick={()=>runAction(onBatchTag)}>
    <Icon name="hash"/><span>{plugin.t('recordBatchTag')}</span>
   </button>
   {selectedCount>=2&&<button type="button" class="wb-review-pill is-quiet" data-wb-focus="records-batch-merge" disabled={!canMerge}
    ref={tip(canMerge?'将所选碎片按时间顺序合并到最早的一条（可撤销）':'包含文章批注或重复时间标题，暂不可合并')}
    onClick={()=>runAction(onBatchMerge)}>
    <Icon name="git-merge"/><span>{plugin.t('recordBatchMerge')}</span>
   </button>}
   <button type="button" class="wb-review-pill is-quiet" data-wb-focus="records-batch-share" disabled={!selectedCount} onClick={()=>runAction(onShare)}>
    <Icon name="image"/><span>{plugin.t('shareCollectionBtn')}</span>
   </button>
   <button type="button" class="wb-primary" data-wb-focus="records-batch-distill" disabled={!selectedCount} onClick={()=>runAction(onDistill)}>
    {'合成笔记（'+selectedCount+'）'}
   </button>
   <button type="button" class="wb-text-button" onClick={()=>runAction(onExit)}>退出多选</button>
  </div>
 </div>;
}

export function RecordReceipt({onShow,onClose}:{onShow:()=>void;onClose:()=>void}){
 return <div class="wb-create-receipt wb-record-receipt" role="status">
  <span>已记录，当前条件下不可见。</span>
  <button type="button" class="wb-text-button" data-wb-focus="records-show-created" onClick={()=>runAction(onShow)}>查看记录</button>
  <button type="button" class="wb-text-button" onClick={()=>runAction(onClose)}>关闭</button>
 </div>;
}

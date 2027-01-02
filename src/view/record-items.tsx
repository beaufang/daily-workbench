import { MarkdownHost } from './markdown-host';
import { recordId, recordKey, recordPartKey, type AnnotationMeta, type DayGroupModel } from '../record-timeline';
import { Platform, setTooltip } from 'obsidian';
import type { TargetedDragEvent, TargetedKeyboardEvent, TargetedMouseEvent } from 'preact';
import { useCallback } from 'preact/hooks';
import type HomePlugin from '../main';
import type { NoteAnnotation } from '../note-annotations';
import { parseAnnotationLink, recordExcerpt, type RecordEntry } from '../record-service';
import type { RecordLinkedTasks, RelatedRecords } from '../related-records';
import type { Priority } from '../task-view-settings';
import { dueDisplay, scheduledDisplay, shortDate } from '../workbench/metadata';
import type { WorkbenchRecord } from '../workbench/parse';
import { AnnotationKindBadge } from './annotation-kind';
import { runAction } from './dom';
import type { RecordRefCard, TaskHoverCard } from './hover-card';
import { Icon } from './modal';
import type { RecordEditor } from './record-editor';
import { flattenTimelineGroups, RECORD_VIRTUAL_THRESHOLD, RecordVirtualList, TimelineMonthJump, type MonthBucket } from './record-window';

const LINKED_PRIORITY_SHORT:Record<Priority,string>={highest:'最高',high:'高',medium:'中',normal:'',low:'低',lowest:'最低'};
const tip=(label:string)=>(el:HTMLElement|null)=>{if(el)setTooltip(el,label);};

interface LinkedTasksProps {
 plugin:HomePlugin;
 row:RecordEntry;
 linked:RecordLinkedTasks;
 today:string;
 busyIds:ReadonlySet<string>;
 expanded:boolean;
 expandedDone:boolean;
 taskHoverCard:TaskHoverCard;
 hoverSignal?:AbortSignal;
 canToggle:boolean;
 onToggleTask?:(task:WorkbenchRecord)=>void;
 onOpenTask?:(task:WorkbenchRecord)=>void;
 linkedTaskParent?:(task:WorkbenchRecord)=>string|undefined;
 onToggleExpanded:()=>void;
 onToggleDoneExpanded:(open:boolean)=>void;
}

function LinkedTaskRow({plugin,entry,today,busyIds,taskHoverCard,hoverSignal,canToggle,onToggleTask,onOpenTask,linkedTaskParent}:{
 plugin:HomePlugin;
 entry:RecordLinkedTasks['items'][number];
 today:string;
 busyIds:ReadonlySet<string>;
 taskHoverCard:TaskHoverCard;
 hoverSignal?:AbortSignal;
 canToggle:boolean;
 onToggleTask?:(task:WorkbenchRecord)=>void;
 onOpenTask?:(task:WorkbenchRecord)=>void;
 linkedTaskParent?:(task:WorkbenchRecord)=>string|undefined;
}){
 const {task,relation}=entry;
 const done=task.state==='done';
 const abandoned=task.state==='abandoned';
 const paused=task.state==='paused';
 const doing=task.state==='doing';
 const stateCls=done?' is-done':doing?' is-doing':paused?' is-paused':abandoned?' is-abandoned':'';
 const displayName=plugin.workbench.display(task)||'未命名任务';
 const disabled=!!task.problem||abandoned||task.state==='unknown'||busyIds.has(task.id)||!canToggle;
 const parentName=linkedTaskParent?.(task);
 const hasMeta=(relation==='mentioned')||(!!(task.due||task.scheduled)&&!done&&!abandoned)||(task.priority!=='normal'&&!done&&!abandoned);
 const sched=!task.due&&task.scheduled&&!done&&!abandoned?scheduledDisplay(task.scheduled,today,false):undefined;
 const compactSched=sched?(task.scheduled<=today?'计划今天':sched.level==='tomorrow'?'计划明天':shortDate(task.scheduled,today)):'';
 const due=task.due&&!done&&!abandoned?dueDisplay(task.due,today,false):undefined;
 const compactDue=due?(due.level==='today'?'今天':due.level==='tomorrow'?'明天':due.level==='overdue'?due.phrase.replace(/^已/,''):shortDate(task.due,today)):'';
 const bindHover=useCallback((el:HTMLButtonElement|null)=>{
  if(el&&hoverSignal)taskHoverCard.bind(el,hoverSignal,task,displayName);
 },[taskHoverCard,hoverSignal,task,displayName]);
 return <div class={'wb-rec-task-row'+stateCls}>
  <button type="button" class={'wb-rec-task-check wb-checkbox-btn is-sm'+stateCls} tabIndex={-1} role="checkbox"
   aria-checked={task.state==='unknown'?'mixed':done} aria-label={(done?'重新打开：':paused?'恢复：':'完成：')+displayName}
   disabled={disabled} onClick={event=>{
    if(!onToggleTask||event.currentTarget.disabled)return;
    onToggleTask(task);
   }}>
   {done?<Icon name="check"/>:paused?<Icon name="pause"/>:abandoned?<Icon name="x"/>:null}
  </button>
  <button type="button" class="wb-rec-task-open" tabIndex={-1} aria-label={'查看任务详情：'+displayName}
   aria-description={relation==='derived'?plugin.t('recordTaskDerived'):plugin.t('recordTaskMentioned')}
   ref={bindHover} onClick={()=>runAction(()=>onOpenTask?.(task))}>
   <span class="wb-rec-task-main">
    {parentName&&<span class="wb-rec-task-parent">{parentName+' ›'}</span>}
    <span class="wb-rec-task-title">{displayName}</span>
   </span>
   {hasMeta&&<span class="wb-rec-task-meta">
    {relation==='mentioned'&&<span class="wb-rec-task-rel">{plugin.t('recordTaskMentioned')}</span>}
    {compactSched&&<span class="wb-rec-task-sched">{compactSched}</span>}
    {due&&<span class={'wb-rec-task-due wb-due-'+due.level+(due.level==='overdue'?' is-overdue':'')}>{compactDue}</span>}
    {task.priority!=='normal'&&!done&&!abandoned&&<span class={'wb-rec-task-prio wb-priority-'+task.priority}>{LINKED_PRIORITY_SHORT[task.priority]}</span>}
   </span>}
  </button>
 </div>;
}

function RecordLinkedTasksView(props:LinkedTasksProps){
 const {plugin,row,linked,expanded,expandedDone}=props;
 const multi=linked.total>1;
 if(!multi){
  return <div class="wb-record-tasks is-single">
   <LinkedTaskRow plugin={plugin} entry={linked.items[0]} today={props.today} busyIds={props.busyIds}
    taskHoverCard={props.taskHoverCard} hoverSignal={props.hoverSignal} canToggle={props.canToggle}
    onToggleTask={props.onToggleTask} onOpenTask={props.onOpenTask} linkedTaskParent={props.linkedTaskParent}/>
  </div>;
 }
 const activeItems=linked.items.filter(entry=>entry.task.state!=='done'&&entry.task.state!=='abandoned');
 const closedItems=linked.items.filter(entry=>entry.task.state==='done'||entry.task.state==='abandoned');
 const collapseClosed=linked.items.length>5&&closedItems.length>0&&!expandedDone;
 const visible=collapseClosed?(activeItems.length?activeItems:linked.items.slice(0,4)):linked.items;
 const hiddenCount=linked.items.length-visible.length;
 return <div class="wb-record-tasks is-multi">
  <button type="button" class={'wb-rec-tasks-toggle'+(expanded?' is-open':'')+(linked.done===linked.total?' is-all-done':'')}
   tabIndex={-1} aria-expanded={expanded} data-wb-focus={recordPartKey(row,'tasks')} onClick={()=>runAction(props.onToggleExpanded)}>
   <Icon name="list-checks"/>
   <span class="wb-rec-tasks-count">{plugin.t('recordLinkedCount').replace('{n}',String(linked.total))}</span>
   {linked.doing>0&&<span class="wb-rec-tasks-pill is-doing">{plugin.t('recordTasksDoing').replace('{n}',String(linked.doing))}</span>}
   {linked.overdue>0&&<span class="wb-rec-tasks-pill is-overdue">{plugin.t('recordTasksOverdue').replace('{n}',String(linked.overdue))}</span>}
   <span class="wb-rec-tasks-progress">{linked.done===linked.total?plugin.t('recordTasksDoneAll'):linked.done+'/'+linked.total}</span>
   <Icon name={expanded?'chevron-down':'chevron-right'}/>
  </button>
  {expanded&&<div class="wb-rec-tasks-list">
   {visible.map(entry=><LinkedTaskRow key={entry.task.id} plugin={plugin} entry={entry} today={props.today} busyIds={props.busyIds}
    taskHoverCard={props.taskHoverCard} hoverSignal={props.hoverSignal} canToggle={props.canToggle}
    onToggleTask={props.onToggleTask} onOpenTask={props.onOpenTask} linkedTaskParent={props.linkedTaskParent}/>)}
   {hiddenCount>0?(
    <button type="button" class="wb-text-button wb-rec-tasks-more" tabIndex={-1} onClick={()=>runAction(()=>props.onToggleDoneExpanded(true))}>
     {plugin.t('recordTasksShowMore').replace('{n}',String(hiddenCount))}
    </button>
   ):linked.items.length>5&&closedItems.length>0&&expandedDone?(
    <button type="button" class="wb-text-button wb-rec-tasks-more" tabIndex={-1} onClick={()=>runAction(()=>props.onToggleDoneExpanded(false))}>
     {plugin.t('recordTasksHideMore')}
    </button>
   ):null}
  </div>}
 </div>;
}

const refSourceExcerpt=(text:string)=>{
 if(!parseAnnotationLink(text))return recordExcerpt(text);
 const cut=text.indexOf('\n');
 return recordExcerpt(cut>=0?text.slice(cut+1):'');
};

export interface TimelineProps {
 plugin:HomePlugin;
 phone:boolean;
 hasRecords:boolean;
 hasAnyItems:boolean;
 hasActiveFilters:boolean;
 totalFiltered:number;
 shownCount:number;
 groups:readonly DayGroupModel[];
 monthBuckets:readonly MonthBucket[];
 activeJumpMonth?:string;
 virtualized:boolean;
 pinnedVirtualIndices:readonly number[];
 scrollToVirtualIndex?:number;
 scrollToken:number;
 meta:AnnotationMeta;
 markdownNodes:ReadonlyMap<string,HTMLElement>;
 selecting?:Set<string>;
 busyIds:ReadonlySet<string>;
 expandedAnnotations:ReadonlySet<string>;
 expandedRecordTasks:ReadonlySet<string>;
 expandedDoneRecordTasks:ReadonlySet<string>;
 inlineEditor?:RecordEditor;
 isInlineRow:(row:RecordEntry)=>boolean;
 detachedEditor:boolean;
 refCard:RecordRefCard;
 taskHoverCard:TaskHoverCard;
 hoverSignal?:AbortSignal;
 linkedTasks?:(row:RecordEntry)=>RecordLinkedTasks|undefined;
 canToggleTask:boolean;
 onToggleTask?:(task:WorkbenchRecord)=>void;
 onOpenTask?:(task:WorkbenchRecord)=>void;
 linkedTaskParent?:(task:WorkbenchRecord)=>string|undefined;
 onToggleSelect:(id:string,checked:boolean)=>void;
 onDragStart:(event:TargetedDragEvent<HTMLElement>,row:RecordEntry,id:string)=>void;
 onDragEnd:()=>void;
 onToggleStar:(row:RecordEntry)=>void;
 onPromote:(row:RecordEntry)=>void;
 onMenu:(anchor:HTMLElement,row:RecordEntry,article:HTMLElement,link?:{file:string;anchor:string},noteAnn?:NoteAnnotation)=>void;
 onOpenAnnKindMenu:(anchor:HTMLElement,row:RecordEntry,noteAnn:NoteAnnotation)=>void;
 onOpenRefSource:(link:{file:string;anchor:string})=>void;
 onOpenDistilled:(target:string,sourcePath:string)=>void;
 onOpenAmbiguous:(row:RecordEntry)=>void;
 onToggleAnnotations:(foldKey:string)=>void;
 onJumpAnnotation:(entry:RecordEntry)=>void;
 onOpenThread:(root:RecordEntry)=>void;
 onDistillThread:(root:RecordEntry)=>void;
 onShareThread:(root:RecordEntry)=>void;
 onToggleTasksFold:(foldKey:string)=>void;
 onToggleDoneTasksFold:(foldKey:string,open:boolean)=>void;
 onToggleClamp:(article:HTMLElement,row:RecordEntry)=>void;
 onRowKey:(event:TargetedKeyboardEvent<HTMLElement>,article:HTMLElement,row:RecordEntry)=>void;
 onEditInline:(article:HTMLElement,row:RecordEntry)=>void;
 onClearFilters:()=>void;
 onLoadMore:()=>void;
 onShowAll:()=>void;
 onJumpMonth:(bucket:MonthBucket)=>void;
 onVisibleRows:(rows:RecordEntry[])=>void;
}

function RecordCard({row,props}:{row:RecordEntry;props:TimelineProps}){
 const {plugin,phone,meta,selecting,inlineEditor,refCard}=props;
 const id=recordId(row);
 const rKey=recordKey(row);
 const firstLine=recordExcerpt(row.text);
 const editing=!!inlineEditor&&props.isInlineRow(row);
 const refLink=meta.annotationLinks.get(rKey);
 const refSource=refLink?meta.annotationSource.get(rKey):undefined;
 const noteAnn=meta.noteAnnotations.get(rKey);
 const foldKey=row.path+'#'+row.heading;
 const annotations=meta.annotationIndex.get(foldKey);
 const annOpen=props.expandedAnnotations.has(foldKey);
 const linkedTasks=props.linkedTasks?.(row);
 const mdNode=props.markdownNodes.get(id);

 const mountInline=useCallback((body:HTMLDivElement|null)=>{
  if(body&&editing&&inlineEditor)inlineEditor.mount(body);
 },[editing,inlineEditor]);

 const reference=refSource&&refCard.events(refSource,refSource.date===meta.today?refSource.time.slice(0,5):refSource.date.slice(5)+' '+refSource.time.slice(0,5));

 const noteName=noteAnn?(noteAnn.notePath.replace(/\.md$/i,'').split('/').pop()||noteAnn.notePath):'';
 const noteTip=noteAnn?'打开文章并定位到批注片段：'+noteAnn.notePath+(noteAnn.heading?' #'+noteAnn.heading:''):'';

 return <article class={'wb-record'+(row.starred?' is-starred':'')+(selecting?' has-check':'')+(editing?' is-editing':'')}
  data-wb-record={id} tabIndex={editing?-1:0} data-wb-focus={rKey} aria-label={row.time+' '+firstLine}
  draggable={!Platform.isMobile&&!editing?true:undefined}
  onPointerDown={!Platform.isMobile&&!editing?event=>{
   const t=event.target as HTMLElement|null;
   if(t?.closest('.wb-record-text'))event.currentTarget.draggable=false;
  }:undefined}
  onPointerUp={!Platform.isMobile&&!editing?event=>{event.currentTarget.draggable=true;}:undefined}
  onMouseLeave={!Platform.isMobile&&!editing?event=>{event.currentTarget.draggable=true;}:undefined}
  onDragStart={!Platform.isMobile&&!editing?event=>props.onDragStart(event,row,id):undefined}
  onDragEnd={!Platform.isMobile&&!editing?()=>props.onDragEnd():undefined}
  onKeyDown={!editing?event=>props.onRowKey(event,event.currentTarget,row):undefined}
  onDblClick={!Platform.isMobile&&!editing?(event:TargetedMouseEvent<HTMLElement>)=>{
   const target=event.target as HTMLElement|null;
   if(target?.closest('a,button,img,[contenteditable],.wb-record-editor'))return;
   event.preventDefault();
   props.onEditInline(event.currentTarget,row);
  }:undefined}>
  {selecting&&<input type="checkbox" class="wb-record-check" checked={selecting.has(id)} aria-label={'选择记录：'+firstLine}
   onChange={event=>props.onToggleSelect(id,event.currentTarget.checked)}/>}
  <span class="wb-record-time" ref={tip(row.time)}>{row.time.slice(0,5)}</span>
  <span class="wb-record-mark" aria-hidden="true"/>
  <div class="wb-record-body" ref={editing?mountInline:undefined}>
   {editing?null:<>
    <div class="wb-rec-actions">
     <button type="button" class={'wb-rec-act-btn'+(row.starred?' is-starred':'')} tabIndex={-1}
      aria-label={row.starred?plugin.t('unstar'):plugin.t('starAdd')} onClick={()=>runAction(()=>props.onToggleStar(row))}>
      <Icon name="star"/>
     </button>
     {!phone&&<button type="button" class="wb-rec-act-btn" tabIndex={-1} aria-label={plugin.t('recordQuickPromote')}
      aria-description={plugin.t('recordQuickPromoteTip')} onClick={()=>runAction(()=>props.onPromote(row))}>
      <Icon name="list-todo"/>
     </button>}
     <button type="button" class="wb-rec-act-btn wb-record-menu" tabIndex={-1} data-wb-focus={recordPartKey(row,'menu')}
      aria-label={'记录操作：'+firstLine} onClick={event=>{
       const article=event.currentTarget.closest<HTMLElement>('.wb-record');
       if(article)props.onMenu(event.currentTarget,row,article,refLink,noteAnn);
      }}><Icon name="ellipsis"/></button>
    </div>
    {refSource&&refLink?(
     <button type="button" class="wb-record-annref" tabIndex={-1} aria-description="跳转到原记录" {...reference}
      onClick={()=>runAction(()=>props.onOpenRefSource(refLink))}>
      <Icon name="corner-up-left"/>
      <span class="wb-record-annref-time">{refSource.date===meta.today?refSource.time.slice(0,5):refSource.date.slice(5)+' '+refSource.time.slice(0,5)}</span>
      <span class="wb-record-annref-src">{refSourceExcerpt(refSource.text)}</span>
     </button>
    ):noteAnn?(
     <div class="wb-record-noteref-bar">
      <button type="button" class="wb-record-annref wb-record-noteref" tabIndex={-1} aria-description="跳转到原文章片段"
       ref={tip(noteTip)} onClick={()=>runAction(()=>plugin.jumpToNoteAnnotation(noteAnn))}>
       <Icon name="quote"/>
       {noteAnn.kind&&<AnnotationKindBadge plugin={plugin} kind={noteAnn.kind}/>}
       <span class="wb-record-noteref-title">{noteName}</span>
       {noteAnn.heading&&<span class="wb-record-annref-src">{noteAnn.heading}</span>}
       <Icon name="arrow-up-right"/>
      </button>
      <button type="button" class={'wb-ann-kind-trigger'+(noteAnn.kind?' has-kind':'')} tabIndex={-1} aria-haspopup="menu"
       data-wb-focus={recordPartKey(row,'kind')} aria-label={plugin.t('recordAnnKindSet')} ref={tip(plugin.t('recordAnnKindSet'))}
       onClick={event=>runAction(()=>props.onOpenAnnKindMenu(event.currentTarget,row,noteAnn))}>
       {noteAnn.kind?<Icon name="tag"/>:<span>+ 意图</span>}
      </button>
     </div>
    ):null}
    {mdNode&&<MarkdownHost source={mdNode} className="wb-record-text"/>}
    {row.distilled&&row.distilled.length>0&&<div class="wb-record-distilled">
     {row.distilled.map(target=>{
      const label=target.split('/').pop()||target;
      return <button type="button" key={target} class="wb-distilled-badge" onClick={()=>runAction(()=>props.onOpenDistilled(target,row.path))}>
       <Icon name="sparkles"/><span>{'已沉淀 → '+label}</span>
      </button>;
     })}
    </div>}
    {linkedTasks&&linkedTasks.total>0&&<RecordLinkedTasksView plugin={plugin} row={row} linked={linkedTasks} today={meta.today}
     busyIds={props.busyIds} expanded={props.expandedRecordTasks.has(id)} expandedDone={props.expandedDoneRecordTasks.has(id)}
     taskHoverCard={props.taskHoverCard} hoverSignal={props.hoverSignal} canToggle={props.canToggleTask}
     onToggleTask={props.onToggleTask} onOpenTask={props.onOpenTask} linkedTaskParent={props.linkedTaskParent}
     onToggleExpanded={()=>props.onToggleTasksFold(id)} onToggleDoneExpanded={open=>props.onToggleDoneTasksFold(id,open)}/>}
    {row.ambiguous&&<div class="wb-record-format-warning">
     <span class="wb-hint">时间标题重复。请在日记中为各条记录补充不同的秒数。</span>
     <button type="button" class="wb-text-button" onClick={()=>runAction(()=>props.onOpenAmbiguous(row))}>打开原文修复</button>
    </div>}
    {meta.annotationMissing.has(rKey)&&<div class="wb-hint">原记录已删除</div>}
    {annotations&&annotations.length>0&&<div class="wb-record-annotations">
     <button type="button" class="wb-ann-toggle" aria-expanded={annOpen} onClick={()=>runAction(()=>props.onToggleAnnotations(foldKey))}>
      <Icon name="message-square"/><span>{annotations.length+' 条批注'}</span>
     </button>
     {annOpen&&<div class="wb-ann-items">
      {annotations.map(entry=>{
       const stamp=(entry.date===meta.today?'今天':entry.date.slice(5))+' '+entry.time.slice(0,5);
       const comment=entry.text.split('\n').slice(1).join('\n').trim();
       return <button type="button" key={entry.path+'#'+entry.line+'@'+entry.version} class="wb-ann-item" aria-description="跳转到这条批注"
        {...(comment?refCard.events(entry,stamp,comment):{})} onClick={()=>runAction(()=>props.onJumpAnnotation(entry))}>
        <span class="wb-ann-item-time">{stamp}</span>
        <span class="wb-ann-item-text">{comment?recordExcerpt(comment):'仅引用'}</span>
       </button>;
      })}
     </div>}
    </div>}
    {annotations&&annotations.length>0&&annOpen&&<div class="wb-ann-thread-actions">
     <button type="button" class="wb-text-button wb-ann-thread-act" data-wb-focus={recordPartKey(row,'thread-view')}
      onClick={()=>runAction(()=>props.onOpenThread(row))}>
      <Icon name="git-branch"/><span>{plugin.t('recordThreadView')}</span>
     </button>
     <button type="button" class="wb-text-button wb-ann-thread-act" data-wb-focus={recordPartKey(row,'thread-distill')}
      onClick={()=>runAction(()=>props.onDistillThread(row))}>
      <Icon name="sparkles"/><span>{plugin.t('recordThreadDistill')}</span>
     </button>
     <button type="button" class="wb-text-button wb-ann-thread-act" data-wb-focus={recordPartKey(row,'thread-share')}
      onClick={()=>runAction(()=>props.onShareThread(row))}>
      <Icon name="image"/><span>{plugin.t('recordThreadShare')}</span>
     </button>
    </div>}
    <button type="button" class="wb-text-button wb-record-more" hidden tabIndex={-1} data-wb-focus={recordPartKey(row,'more')}
     onClick={event=>{
      const article=event.currentTarget.closest<HTMLElement>('.wb-record');
      if(article)props.onToggleClamp(article,row);
     }}>展开全文</button>
   </>}
  </div>
 </article>;
}

export function RecordTimeline(props:TimelineProps){
 const mountBox=useCallback((box:HTMLElement|null)=>{
  if(box&&props.detachedEditor&&props.inlineEditor)props.inlineEditor.mount(box);
 },[props.detachedEditor,props.inlineEditor]);
 const flatItems=props.virtualized?flattenTimelineGroups(props.groups,recordId):[];
 return <section class="wb-records" ref={mountBox}>
  <TimelineMonthJump buckets={props.monthBuckets} activeMonth={props.activeJumpMonth}
   label={props.plugin.t('timelineJumpLabel')} onJump={props.onJumpMonth}/>
  {props.virtualized?(
   <RecordVirtualList items={flatItems} pinnedIndices={props.pinnedVirtualIndices}
    scrollToIndex={props.scrollToVirtualIndex} scrollToken={props.scrollToken}
    onVisibleRows={props.onVisibleRows}
    renderItem={item=>item.kind==='day'?(
     <header class="wb-day-head">
      <h3>{item.group.rel?<>{item.group.rel}<span class="wb-day-sub">{item.group.sub}</span></>:item.group.sub}</h3>
      <span class="wb-day-count">{`${item.group.count} 条`}</span>
     </header>
    ):<RecordCard row={item.row} props={props}/>}/>
  ):props.groups.map(group=><section class="wb-day" key={group.date}>
   <header class="wb-day-head">
    <h3>{group.rel?<>{group.rel}<span class="wb-day-sub">{group.sub}</span></>:group.sub}</h3>
    <span class="wb-day-count">{`${group.count} 条`}</span>
   </header>
   <div class="wb-day-list">
    {group.rows.map(row=><RecordCard key={recordId(row)} row={row} props={props}/>)}
   </div>
  </section>)}
  {props.hasRecords&&!props.totalFiltered&&<div class="wb-empty">
   <Icon name={props.hasAnyItems?'search':'leaf'}/>
   <p>{!props.hasAnyItems?'还没有记录。此刻想到什么，就先记下来。':'没有符合筛选条件的记录。'}</p>
   <div class="wb-empty-actions">
    {props.hasActiveFilters&&<button type="button" class="wb-text-button" onClick={()=>runAction(props.onClearFilters)}>清除全部条件</button>}
   </div>
  </div>}
  {props.totalFiltered>props.shownCount&&<div class="wb-load-more-row">
   <button type="button" class="wb-load-more" data-wb-focus="records-more" onClick={()=>runAction(props.onLoadMore)}>
    <span>{`继续加载 · 已显示 ${props.shownCount} / ${props.totalFiltered}`}</span>
    <Icon name="chevron-down"/>
   </button>
   {props.totalFiltered>=RECORD_VIRTUAL_THRESHOLD&&<button type="button" class="wb-load-more wb-load-all" data-wb-focus="records-show-all" onClick={()=>runAction(props.onShowAll)}>
    <span>{props.plugin.t('timelineShowAll').replace('{n}',String(props.totalFiltered))}</span>
   </button>}
  </div>}
 </section>;
}

export function TaskRelatedRecords({plugin,related,refCard,open}:{
 plugin:HomePlugin;
 related:RelatedRecords;
 refCard:RecordRefCard;
 open:(record:RecordEntry)=>void;
}){
 const card=(record:RecordEntry)=>{
  const stamp=record.date+' '+record.time.slice(0,5);
  const text=plugin.data.sanitize(record.text,record.path).text;
  const snippet=recordExcerpt(text.replace(/\r?\n/g,' '))||'记录';
  return <button type="button" key={recordId(record)} class="wb-related-record" data-wb-focus={'related-'+recordId(record)}
   {...refCard.events(record,stamp,text)} onClick={()=>runAction(()=>open(record))}>
   <span class="wb-related-top">
    <span class="wb-related-time">{stamp}</span>
    <Icon name="arrow-up-right"/>
   </span>
   <span class="wb-related-summary">{snippet}</span>
  </button>;
 };
 const rest=related.progress.slice(5);
 return <section class="wb-insp-section wb-related-records">
  <div class="wb-insp-section-title">关联记录</div>
  {(related.sources.length>0||related.missing||related.ambiguous)&&<>
   <div class="wb-related-label">来源记录</div>
   {related.sources.map(card)}
   {related.missing&&<p class="wb-hint">来源记录已不存在</p>}
   {related.ambiguous&&<p class="wb-hint">原日记内有同名时间标题，请打开日记核对。</p>}
  </>}
  {related.progress.length>0&&<>
   <div class="wb-related-label">进展记录</div>
   {related.progress.slice(0,5).map(card)}
   {rest.length>0&&<details>
    <summary class="wb-related-more">{'展开全部（'+related.progress.length+' 条）'}</summary>
    {rest.map(card)}
   </details>}
  </>}
 </section>;
}

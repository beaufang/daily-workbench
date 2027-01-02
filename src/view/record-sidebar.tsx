import { ItemView, Menu, Platform, setTooltip, TFile, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { Component, render, type TargetedKeyboardEvent, type TargetedMouseEvent, type TargetedPointerEvent } from 'preact';
import type HomePlugin from '../main';
import { CaptureDraft, RecordTimeError, calendarDate, calendarShiftParts, localCalendar } from '../capture-service';
import {
  ANNOTATION_KIND_META,
  isAnnotationKind,
  locateAnnotationInPrepared,
  parseNoteAnnotation,
  prepareNoteSource,
  sortLocatedAnnotations,
  type LocatedAnnotation,
  type NoteAnnotation,
  type PendingNoteQuote,
} from '../note-annotations';
import { RECORD_INPUT_HEIGHT_MAX, RECORD_INPUT_HEIGHT_MIN, recordDraftState, type RecordDraftState } from '../record-draft';
import { recordExcerpt, type RecordEntry } from '../record-service';
import { demoteRecordBlockHeadings } from '../record-search';
import { recordMentionPaths } from '../record-topics';
import { evaluateNoteFrontmatter, updateVaultNoteDigest } from '../review-frontmatter';
import { deleteAnnotation, annotationNotice } from './annotation-actions';
import { AnnotationKindPicker, annotationKindLabel } from './annotation-kind';
import { errorText, modKey, runAction, showMenuAt } from './dom';
import { RecordEditor } from './record-editor';
import { distillMessage } from './record-privacy';
import { NoteAnnotationSynthesisModal } from './modals/record-distill';
import { openCustomShare } from './modals/share-note';
import { buildAnnotationDeckShareCard } from '../share/cards';
import { RecordEditModal } from './modals/record-edit';
import { RecordInput } from './record-input';
import { saveRecordFiles } from './record-files';
import { FlashText } from './flash';
import { Icon } from './modal';

export const RECORD_SIDEBAR_VIEW='daily-workbench-record';

type DigestAction={kind:'digest'}|{kind:'undigest'}|{kind:'defer';days:number};
interface InlineEdit {row:RecordEntry;ann?:NoteAnnotation;editor?:RecordEditor}
interface HistoryRow {row:RecordEntry;id:string;ann?:NoteAnnotation;orphaned:boolean;quote:string;text:string}
interface HistoryModel {path:string;total:number;anns:NoteAnnotation[];rows:HistoryRow[]}

const tip=(label:string)=>({ref:(el:HTMLElement|null)=>{if(el)setTooltip(el,label);}});

function HistoryMeta({view,row,ann,editing}:{view:RecordSidebarView;row:RecordEntry;ann?:NoteAnnotation;editing:boolean}){
  const plugin=view.plugin;
  const stamp=row.date+' '+row.time.slice(0,5);
  const act=(icon:string,label:string,run:()=>unknown,className='')=>(
    <button type="button" class={'wb-icon-button wb-sidebar-history-act'+(className?' '+className:'')} aria-label={label} {...tip(label)} onClick={()=>runAction(run)}><Icon name={icon}/></button>
  );
  const more=(event:TargetedMouseEvent<HTMLButtonElement>,annotation:NoteAnnotation)=>{
    const menu=new Menu();
    menu.addItem(item=>item.setTitle('定位原文片段').setIcon('locate-fixed').onClick(()=>plugin.jumpToNoteAnnotation(annotation)));
    menu.addItem(item=>item.setTitle('编辑完整记录').setIcon('maximize-2').onClick(()=>view.editHistoryModal(row)));
    menu.addItem(item=>item.setTitle('打开所在日记').setIcon('book-open').onClick(()=>plugin.openTarget({kind:'note',path:row.path,line:row.line})));
    showMenuAt(event.currentTarget,menu);
  };
  return <div class="wb-sidebar-history-meta">
    {!editing&&ann?(
      <button type="button" class="wb-sidebar-history-date wb-ann-home" aria-label={'在工作台查看 · '+stamp} {...tip('在工作台查看 · '+row.time)} onClick={()=>runAction(()=>plugin.revealAnnotationInHome(row))}>
        <span>{stamp}</span><Icon name="arrow-up-right"/>
      </button>
    ):<span class="wb-sidebar-history-date" {...tip(row.time)}>{stamp}</span>}
    <div class="wb-sidebar-history-actions">
      {!editing&&ann?<>
        {act('pencil',ann.comment?'编辑批注':'补充想法',()=>view.editHistoryItem(row,ann))}
        {act('text-select','调整批注范围',()=>plugin.adjustAnnotation(ann))}
        <button type="button" class="wb-icon-button wb-sidebar-history-act" aria-haspopup="menu" aria-label="更多批注操作" {...tip('更多批注操作')} onClick={event=>more(event,ann)}><Icon name="ellipsis"/></button>
        {act('trash-2','删除批注',()=>deleteAnnotation(plugin,ann,view.contentEl.ownerDocument),'wb-ann-delete')}
      </>:!editing?<>
        {act('pencil','原位编辑（或双击）',()=>view.editHistoryItem(row))}
        {act('maximize-2','弹窗长文编辑',()=>view.editHistoryModal(row))}
      </>:null}
      {(!ann||editing)&&act('book-open','打开所在日记',()=>plugin.openTarget({kind:'note',path:row.path,line:row.line}))}
    </div>
  </div>;
}

function HistoryCard({view,item,editing,focused=false}:{view:RecordSidebarView;item:HistoryRow;editing?:InlineEdit;focused?:boolean}){
  const plugin=view.plugin;
  const {row,ann}=item;
  return <article class={'wb-sidebar-history-item'+(editing?' is-editing':'')+(focused?' is-focused-ann':'')} data-wb-history-record={item.id} data-wb-ann-card={ann?'1':undefined}
    ref={editing?view.mountEditor:undefined}
    onDblClick={Platform.isMobile||editing?undefined:event=>{
      const target=event.target as HTMLElement|null;
      if(target?.closest('a,button,input,[contenteditable],.wb-record-editor'))return;
      event.preventDefault();
      view.editHistoryItem(row,ann);
    }}>
    <HistoryMeta view={view} row={row} ann={ann} editing={!!editing}/>
    {editing?null:ann?<>
      <button type="button" class={'wb-sidebar-quote-ref'+(ann.kind?' is-kind-'+ann.kind:'')} aria-description="跳转到原文片段" onClick={()=>void plugin.jumpToNoteAnnotation(ann)}>
        <span class="wb-sidebar-quote-ref-text">{item.quote}</span>
        {(ann.kind||ann.heading||item.orphaned)&&<span class="wb-sidebar-quote-ref-meta">
          {ann.kind&&<span class={'wb-ann-kind-badge is-kind-'+ann.kind}><Icon name={ANNOTATION_KIND_META[ann.kind].icon}/><span>{annotationKindLabel(plugin,ann.kind)}</span></span>}
          {ann.heading&&<span class="wb-sidebar-quote-ref-sec">{ann.heading}</span>}
          {item.orphaned&&<span class="wb-sidebar-quote-ref-warn">原文已变更</span>}
        </span>}
      </button>
      {ann.comment&&<div class="wb-sidebar-history-text">{item.text}</div>}
    </>:<div class="wb-sidebar-history-text">{item.text}</div>}
  </article>;
}

function HistoryActions({view,path,anns}:{view:RecordSidebarView;path:string;anns:NoteAnnotation[]}){
  const plugin=view.plugin;
  const byDocument=view.historySort==='document';
  const share=async()=>{
    if(plugin.recordPrivacy){view.feedback.set('请先关闭记录隐私模式');view.sync();return;}
    try{
      const {digest}=await plugin.distill.buildAnnotationDigest({notePath:path,annotations:anns,order:byDocument?'document':'time'});
      openCustomShare(plugin,buildAnnotationDeckShareCard(digest,{locale:plugin.resolvedLocale()}));
    }catch(error){view.sync(errorText(error));}
  };
  return <div class="wb-sidebar-history-head-actions">
    <button type="button" class="wb-sidebar-share-ann" data-wb-focus="sidebar-share-annotations" {...tip(plugin.t('shareAnnotationDeck'))} onClick={()=>runAction(share)}>
      <Icon name="image"/><span>{plugin.t('shareAnnotationDeck')}</span>
    </button>
    <button type="button" class="wb-sidebar-synthesize" data-wb-focus="sidebar-synthesize" {...tip(plugin.t('annSynthesizeTitle'))} onClick={()=>runAction(()=>{
      new NoteAnnotationSynthesisModal(plugin,path,anns,{
        onDistilled:result=>{
          view.feedback.set(distillMessage(result.path,plugin.recordPrivacy,true));
          void view.paintHistory();
        },
      }).open();
    })}>
      <Icon name="layers"/><span>{plugin.t('annSynthesizeBtn')}</span>
    </button>
    <button type="button" class={'wb-sidebar-history-sort'+(byDocument?' is-active':'')} aria-pressed={byDocument}
      {...tip(byDocument?'当前按原文顺序排列，点击切换为时间倒序':'当前按时间倒序排列，点击切换为原文顺序')}
      onClick={()=>{view.historySort=byDocument?'recent':'document';void view.paintHistory();}}>
      <Icon name="arrow-up-down"/><span>{plugin.t(byDocument?'noteAnnotateSortDocument':'noteAnnotateSortRecent')}</span>
    </button>
  </div>;
}

interface HistoryProps {view:RecordSidebarView;model?:HistoryModel;expanded:boolean;limit:number;editing?:InlineEdit;focusedId?:string;failed:boolean}

class SidebarHistory extends Component<HistoryProps> {
  shouldComponentUpdate(next:HistoryProps){
    return next.model!==this.props.model||next.expanded!==this.props.expanded||next.limit!==this.props.limit
      ||next.editing!==this.props.editing||next.focusedId!==this.props.focusedId||next.failed!==this.props.failed;
  }
  render(){
    const {view,model,expanded,limit,editing,focusedId,failed}=this.props;
    const plugin=view.plugin;
    const shown=model?model.rows.slice(0,limit):[];
    const inline=!!editing&&expanded&&shown.some(item=>view.isInlineRow(item.row));
    const detached=editing&&!inline?(
      <HistoryCard key="detached" view={view} editing={editing} item={{row:editing.row,id:editing.row.path+'#'+editing.row.line,ann:undefined,orphaned:false,quote:'',text:''}}/>
    ):null;
    return <section class="wb-sidebar-history" aria-label={plugin.t('sidebarHistoryTitle')}>
      {model?<>
        <div class="wb-sidebar-history-head-row">
          <button type="button" class="wb-sidebar-history-head" onClick={()=>{view.historyExpanded=!view.historyExpanded;void view.paintHistory();}}>
            <Icon name={expanded?'chevron-down':'chevron-right'}/><span>{'此笔记的历史记录（'+model.total+'）'}</span>
          </button>
          {model.anns.length>0&&<HistoryActions view={view} path={model.path} anns={model.anns}/>}
        </div>
        {detached}
        {expanded&&(model.total===0
          ?<p class="wb-hint">{plugin.t('sidebarHistoryEmpty')+(plugin.resolvedLocale()==='zh'?'。':'.')}</p>
          :<>
            <div class="wb-sidebar-history-list">
              {shown.map(item=>(
                <HistoryCard key={item.id} view={view} item={item} focused={focusedId===item.id}
                  editing={editing&&view.isInlineRow(item.row)?editing:undefined}/>
              ))}
            </div>
            {model.rows.length>shown.length&&<button type="button" class="wb-load-more wb-text-button" data-wb-focus="sidebar-history-more" onClick={()=>{view.historyLimit+=24;void view.paintHistory();}}>
              {'显示更多（还有 '+(model.rows.length-shown.length)+' 条）'}
            </button>}
          </>)}
      </>:detached}
      {failed&&!model&&<p class="wb-hint">历史记录暂时读取失败。</p>}
    </section>;
  }
}

export class RecordSidebarView extends ItemView {
  private state:RecordDraftState={text:'',attachments:[]};
  private input?:RecordInput;
  private activeNotePath?:string;
  private pendingQuote?:PendingNoteQuote;
  private digestSeq=0;
  digestBusy=false;
  digest?:{path:string;info:ReturnType<typeof evaluateNoteFrontmatter>};
  lastDigestUndo?:{path:string;undo:()=>Promise<void>};
  private lastAnnotationUndo?:()=>Promise<void>;
  historyExpanded=true;
  historyLimit=24;
  historySort:'recent'|'document'='recent';
  private historyRenderSeq=0;
  history?:HistoryModel;
  historyFailed=false;
  focusedRecordId?:string;
  private focusClearTimer?:number;
  private saveLayoutTimer?:number;
  inlineEdit?:InlineEdit;
  private dragCleanup?:()=>void;
  private readonly draft:CaptureDraft;
  private receiving=0;
  private closed=true;
  private unbindPrivacy?:()=>void;
  private lastWrittenPath?:string;
  private submitting=false;
  private annotationBusy=false;
  private statusMessage='';
  private resizerNow=RECORD_INPUT_HEIGHT_MIN;
  private readonly onKeyDown=(event:KeyboardEvent)=>{
    if(!event.isComposing&&event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'){
      event.preventDefault();event.stopPropagation();
      this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);
    }
  };
  readonly feedback=new FlashText();
  constructor(leaf:WorkspaceLeaf,readonly plugin:HomePlugin){super(leaf);this.draft=new CaptureDraft(plugin.capture);}
  getViewType(){return RECORD_SIDEBAR_VIEW;}
  getDisplayText(){return this.plugin.t('recordSidebarTitle');}
  getIcon(){return 'square-pen';}
  get inlineEditor(){return this.inlineEdit?.editor;}
  override getState(){
    return {
      text:this.input?.value??this.state.text,
      attachments:this.input?.attachmentPaths??[...this.state.attachments],
      height:this.state.height,
      ...(this.pendingQuote?{pendingQuote:this.pendingQuote}:{}),
    };
  }
  override async setState(value:unknown,result:ViewStateResult){
    if(value&&typeof value==='object'&&('text' in value||'attachments' in value||'pendingQuote' in value)){
      this.state=recordDraftState(value);
      const rawQuote=(value as {pendingQuote?:unknown}).pendingQuote;
      this.pendingQuote=this.validPendingQuote(rawQuote);
      await this.input?.readyToRender();
      if(this.input){this.input.value=this.state.text;this.input.restoreAttachments(this.state.attachments);this.applyHeight(this.state.height);}
      this.paintQuote();
    }
    this.sync();await super.setState(this.getState(),result);
  }
  private validPendingQuote(raw:unknown):PendingNoteQuote|undefined {
    if(!raw||typeof raw!=='object')return undefined;
    const q=raw as Partial<PendingNoteQuote>;
    if(typeof q.notePath!=='string'||typeof q.noteName!=='string'||typeof q.quote!=='string'||!q.quote.trim())return undefined;
    if(!this.plugin.data.allowed(q.notePath)||this.plugin.workbench.isDaily(q.notePath))return undefined;
    return {
      notePath:q.notePath,
      noteName:q.noteName,
      ...(typeof q.heading==='string'&&q.heading?{heading:q.heading}:{}),
      quote:q.quote,
      ...(isAnnotationKind(q.kind)?{kind:q.kind}:{}),
      ...(q.quoteMeta?{quoteMeta:q.quoteMeta}:{}),
    };
  }
  async onOpen(){
    this.closed=false;const el=this.contentEl;el.replaceChildren();el.classList.add('daily-workbench','home-workbench','wb-record-sidebar');
    el.addEventListener('keydown',this.onKeyDown,true);
    this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.syncPrivacy(enabled));
    this.syncPrivacy(this.plugin.recordPrivacy);
    this.draw();
    this.applyHeight(this.state.height);
    this.feedback.attach(()=>this.sync());
    this.registerEvent(this.app.workspace.on('file-open',file=>this.updateActiveNote(file)));
    this.registerEvent(this.app.workspace.on('active-leaf-change',()=>this.updateActiveNote(this.app.workspace.getActiveFile())));
    this.registerEvent(this.app.metadataCache.on('changed',file=>{if(!this.closed&&file.path===this.activeNotePath)void this.paintDigestBar();}));
    this.updateActiveNote(this.app.workspace.getActiveFile());
    this.paintQuote();
    void this.selectTarget();
  }
  async stageQuote(quote:PendingNoteQuote){
    this.pendingQuote=quote;
    this.paintQuote();
    this.sync();
    this.changed();
    await this.input?.readyToRender();
    if(!this.closed&&!this.plugin.recordPrivacy)this.input?.inputEl.focus();
  }
  async focusAnnotationCard(recordId:string,notePath?:string){
    if(notePath&&/\.md$/i.test(notePath)&&this.plugin.data.allowed(notePath)&&!this.plugin.workbench.isDaily(notePath)&&notePath!==this.activeNotePath){
      if(this.inlineEditor&&!this.inlineEditor.dirty)this.closeInlineEditor();
      this.activeNotePath=notePath;
      this.lastDigestUndo=undefined;
      this.historyLimit=24;
      this.draw();
      void this.paintDigestBar();
    }
    this.historyExpanded=true;
    this.focusedRecordId=recordId;
    window.clearTimeout(this.focusClearTimer);
    await this.paintHistory();
    if(this.closed)return;
    const card=this.contentEl.querySelector<HTMLElement>('[data-wb-history-record="'+CSS.escape(recordId)+'"]');
    if(card){
      card.scrollIntoView({block:'center'});
      this.focusClearTimer=window.setTimeout(()=>{
        if(this.focusedRecordId===recordId){this.focusedRecordId=undefined;this.draw();}
      },1800);
    }
  }
  private paintQuote(){
    const quote=this.pendingQuote;
    if(this.input){
      this.input.inputEl.dataset.placeholder=quote?this.plugin.t('noteAnnotatePlaceholder'):'边读边记，支持双链与标签…';
      this.input.inputEl.setAttribute('placeholder',this.input.inputEl.dataset.placeholder);
    }
    this.draw();
  }
  refreshHistory(path?:string){
    if(this.closed)return;
    if(path===undefined||path===this.activeNotePath)void this.paintDigestBar();
    if(path!==undefined&&!this.plugin.workbench.isDaily(path)&&!this.plugin.records.isDaily(path)&&path!==this.activeNotePath)return;
    void this.paintHistory();
  }
  isInlineRow(row:RecordEntry){
    const source=this.inlineEdit?.row;
    return !!source&&source.path===row.path&&source.version===row.version&&source.line===row.line;
  }
  private closeInlineEditor(){
    const edit=this.inlineEdit;
    this.inlineEdit=undefined;
    edit?.editor?.destroy();
    this.draw();
  }
  private updateActiveNote(file:TFile|null){
    if(this.closed)return;
    const path=file&&/\.md$/i.test(file.path)&&this.plugin.data.allowed(file.path)&&!this.plugin.workbench.isDaily(file.path)?file.path:undefined;
    if(path===this.activeNotePath&&path)return;
    if(path!==this.activeNotePath){
      if(this.inlineEditor&&!this.inlineEditor.dirty)this.closeInlineEditor();
      this.historyLimit=24;
      this.lastDigestUndo=undefined;
    }
    this.activeNotePath=path;
    this.draw();
    void this.paintDigestBar();
    void this.paintHistory();
  }
  private async paintDigestBar(){
    const seq=++this.digestSeq;
    const path=this.activeNotePath;
    const rule=this.plugin.settings.reviewFrontmatter;
    if(!path||!rule.enabled||!this.plugin.data.allowed(path)){
      this.digest=undefined;this.draw();
      return;
    }
    try{
      const fm=await this.plugin.data.metadata(path).catch(()=>({}));
      if(this.closed||this.activeNotePath!==path||this.digestSeq!==seq)return;
      const today=calendarDate(localCalendar(this.plugin.capture.environment.now()));
      this.digest={path,info:evaluateNoteFrontmatter(fm,rule,today)};
      this.draw();
    }catch{
      if(!this.closed&&this.activeNotePath===path&&this.digestSeq===seq){this.digest=undefined;this.draw();}
    }
  }
  private async mutateDigest(path:string,action:DigestAction){
    if(this.digestBusy||this.activeNotePath!==path)return;
    this.digestBusy=true;
    const rule=this.plugin.settings.reviewFrontmatter;
    this.draw();
    try{
      const until=action.kind==='defer'?calendarDate(calendarShiftParts(this.plugin.capture.environment.now(),action.days)):'';
      const req=action.kind==='defer'?{kind:'defer' as const,until}:action;
      const res=await updateVaultNoteDigest(this.plugin.data,path,rule,req);
      if(this.closed)return;
      this.lastDigestUndo={path,undo:res.undo};
      const msg=action.kind==='digest'
      ?this.plugin.t('vaultReviewMarkedDone').replace('{prop}',rule.property).replace('{val}',String(res.writtenValue??'done'))
      :action.kind==='defer'
        ?this.plugin.t('vaultReviewDeferredMsg').replace('{d}',until)
        :this.plugin.t('vaultReviewRestored');
      this.feedback.set(msg);
      annotationNotice(this.plugin,path,this.contentEl.ownerDocument,msg,async()=>{
        await res.undo();
        if(this.lastDigestUndo?.undo===res.undo)this.lastDigestUndo=undefined;
        void this.paintDigestBar();
      });
    }catch(error){
      if(!this.closed)this.sync(errorText(error));
    }finally{
      this.digestBusy=false;
      if(!this.closed)void this.paintDigestBar();
    }
  }
  private async undoDigest(){
    const entry=this.lastDigestUndo;
    if(!entry||this.digestBusy)return;
    this.digestBusy=true;
    try{
      await entry.undo();
      if(this.lastDigestUndo===entry)this.lastDigestUndo=undefined;
      if(!this.closed){
        this.feedback.set(this.plugin.t('toastUndo'));
        this.plugin.refresh(entry.path);
      }
    }catch(error){
      if(!this.closed)this.sync(errorText(error));
    }finally{
      this.digestBusy=false;
      if(!this.closed)void this.paintDigestBar();
    }
  }
  editHistoryItem(row:RecordEntry,annotation?:NoteAnnotation){
    if(this.inlineEditor&&this.isInlineRow(row)){this.inlineEditor.focus();return;}
    const open=()=>{
      this.closeInlineEditor();
      this.inlineEdit={row:{...row},ann:annotation};
      this.draw();
      this.inlineEditor?.focus();
    };
    if(this.inlineEditor)this.inlineEditor.requestClose(open);
    else open();
  }
  editHistoryModal(row:RecordEntry){
    const open=()=>{
      new RecordEditModal(this.plugin,row,()=>{
        this.feedback.set('已保存记录修改');
        void this.paintHistory();
      }).open();
    };
    if(this.inlineEditor&&this.isInlineRow(row)){
      this.inlineEditor.requestClose(()=>{
        this.closeInlineEditor();
        void this.paintHistory();
        open();
      });
    }else open();
  }
  readonly mountEditor=(card:HTMLElement|null)=>{
    const edit=this.inlineEdit;
    if(!card||!edit)return;
    if(edit.editor){edit.editor.mount(card);return;}
    const {row,ann}=edit;
    const finish=(saved:boolean)=>{
      const current=this.inlineEdit?.row;
      if(!current||current.path!==row.path||current.line!==row.line||current.version!==row.version)return;
      this.closeInlineEditor();
      if(saved){this.feedback.set('已保存记录修改');void this.paintHistory();}
    };
    edit.editor=new RecordEditor(this.plugin,row,card,{
      close:()=>finish(false),
      annotation:ann,
      saved:(_,undo)=>{
        if(ann)annotationNotice(this.plugin,row.path,this.contentEl.ownerDocument,'已更新批注',undo);
        finish(true);
      },
      seamless:true,
    });
  };
  private restoreEditorFocus(){
    if(this.inlineEditor&&this.contentEl.contains(this.inlineEditor.el))this.inlineEditor.input.restoreFocus();
  }
  async paintHistory(){
    const path=this.activeNotePath;
    const seq=++this.historyRenderSeq;
    if(!path){
      if(this.inlineEditor?.dirty){
        await this.inlineEditor.input.readyToRender();
        if(this.closed||this.activeNotePath!==path||this.historyRenderSeq!==seq)return;
        this.inlineEditor.input.beforeRender();
      }else this.closeInlineEditor();
      this.history=undefined;this.historyFailed=false;this.draw();
      this.restoreEditorFocus();
      return;
    }
    try{
      await this.plugin.data.ensureLinkCandidates();
      const snapshot=await this.plugin.records.snapshot();
      await this.inlineEditor?.input.readyToRender();
      if(this.closed||this.activeNotePath!==path||this.historyRenderSeq!==seq)return;
      const related=snapshot.items.filter(row=>recordMentionPaths(row,this.plugin.data).includes(path));
      const isDaily=(p:string)=>this.plugin.workbench.isDaily(p);
      const annByRecord=new Map<RecordEntry,NoteAnnotation>();
      const locatedByRecord=new Map<RecordEntry,LocatedAnnotation>();
      const noteAnns:NoteAnnotation[]=[];
      const plainRows:RecordEntry[]=[];
      for(const row of related){
        const ann=parseNoteAnnotation(row,this.plugin.data,isDaily);
        if(ann&&ann.notePath===path){annByRecord.set(row,ann);noteAnns.push(ann);}
        else plainRows.push(row);
      }
      let orderedRows=related;
      if(noteAnns.length){
        try{
          const sourceText=await this.plugin.data.read(path);
          if(this.closed||this.activeNotePath!==path||this.historyRenderSeq!==seq)return;
          const prepared=prepareNoteSource(sourceText);
          const located=noteAnns.map(ann=>{
            const loc=locateAnnotationInPrepared(prepared,ann);
            locatedByRecord.set(ann.row,loc);
            return loc;
          });
          if(this.historySort==='document'){
            orderedRows=[...sortLocatedAnnotations(located,'document').map(item=>item.annotation.row),...plainRows];
          }
        }catch{void 0;}
      }
      if(this.focusedRecordId){
        const focusIdx=orderedRows.findIndex(r=>r.path+'#'+r.line===this.focusedRecordId);
        if(focusIdx>=this.historyLimit)this.historyLimit=Math.ceil((focusIdx+1)/24)*24;
      }
      const data=this.plugin.data;
      this.history={path,total:related.length,anns:noteAnns,rows:orderedRows.map(row=>{
        const ann=annByRecord.get(row);
        const clean=(text:string)=>recordExcerpt(data.sanitize(text,row.path).text);
        return {row,id:row.path+'#'+row.line,ann,orphaned:locatedByRecord.get(row)?.confidence==='orphaned',
          quote:ann?(recordExcerpt(ann.quote)||ann.quote):'',
          text:ann?(ann.comment?clean(ann.comment)||ann.comment:''):clean(row.text)};
      })};
      this.historyFailed=false;
      this.inlineEditor?.input.beforeRender();
      this.draw();
      this.restoreEditorFocus();
    }catch{
      if(!this.closed&&this.activeNotePath===path&&this.historyRenderSeq===seq&&!this.history){this.historyFailed=true;this.draw();}
    }
  }
  private readonly mountField=(field:HTMLElement|null)=>{
    if(!field)return;
    if(!this.input){
      this.input=new RecordInput(this.app,this.plugin.data,field,{
        label:'侧边栏记录内容',placeholder:'边读边记，支持双链与标签…',value:this.state.text,
        onChange:()=>{this.feedback.clear();this.changed();this.sync();},onSubmit:()=>runAction(()=>this.submit()),
        onUndoWrite:()=>void this.undoRecord(),
        onPasteFiles:async files=>{this.receiving++;this.sync();try{return await saveRecordFiles(this.plugin,files);}finally{this.receiving--;this.sync();}}
      });
      this.input.restoreAttachments(this.state.attachments);
    }else this.input.mount(field);
    field.prepend(this.input.inputEl,this.input.attachmentBar);
  };
  private digestBar(){
    const plugin=this.plugin;
    const digest=this.digest;
    if(!digest||digest.info.state==='untracked')return null;
    const {path,info}=digest;
    const rule=plugin.settings.reviewFrontmatter;
    const stateLabel=info.state==='digested'
      ?plugin.t('vaultReviewDigested')
      :info.state==='deferred'&&info.deferredUntil
        ?plugin.t('vaultReviewDeferred').replace('{d}',info.deferredUntil)
        :plugin.t('vaultReviewFilterUndigested');
    const act=(label:string,focus:string,action:DigestAction,primary=false)=>(
      <button type="button" class={'wb-text-button'+(primary?' is-primary':'')} data-wb-focus={focus} disabled={this.digestBusy} onClick={()=>void this.mutateDigest(path,action)}>{label}</button>
    );
    const restore=act(plugin.t('vaultReviewUndigest'),'sidebar-digest-restore',{kind:'undigest'});
    return <div class={'wb-sidebar-digest is-state-'+info.state}>
      <span class="wb-sidebar-digest-state">{stateLabel}</span>
      <div class="wb-sidebar-digest-actions">
        {info.state==='undigested'?<>
          {act(plugin.t('vaultReviewDigest'),'sidebar-digest-done',{kind:'digest'},true)}
          {rule.deferProperty&&act(plugin.t('vaultReviewDefer7'),'sidebar-digest-defer',{kind:'defer',days:7})}
        </>:info.state==='deferred'?<>
          {act(plugin.t('vaultReviewDigest'),'sidebar-digest-done',{kind:'digest'},true)}
          {restore}
        </>:restore}
        {this.lastDigestUndo?.path===path&&<button type="button" class="wb-text-button" data-wb-focus="sidebar-digest-undo" disabled={this.digestBusy} onClick={()=>void this.undoDigest()}>{plugin.t('toastUndo')}</button>}
      </div>
    </div>;
  }
  private draw(){
    if(this.closed)return;
    render(this.content(),this.contentEl);
  }
  private content(){
    const plugin=this.plugin;
    const quote=this.pendingQuote;
    const busy=this.submitting||this.draft.busy||this.annotationBusy;
    const err=this.draft.error;
    const errText=err instanceof RecordTimeError?err.message+'，草稿已保留。':err?'写入不可用，草稿已保留。':'';
    const receiving=this.receiving>0;
    const path=this.activeNotePath;
    const linked=!!path&&this.plugin.settings.sidebarLinkActive;
    const name=path?(path.replace(/\.md$/i,'').split('/').pop()||path):'';
    const tool=(iconName:string,label:string,run:()=>void)=>(
      <button type="button" class="wb-icon-button wb-capture-tool" aria-label={label} onMouseDown={event=>event.preventDefault()} onClick={()=>runAction(run)}><Icon name={iconName}/></button>
    );
    return <>
      <section class="wb-sidebar-composer">
        <h2 class="wb-sidebar-title">随手记录</h2>
        <div class="wb-sidebar-context">
          {path&&<>
            <button type="button" class={'wb-sidebar-context-pill'+(linked?' is-active':'')} aria-pressed={linked}
              aria-label={linked?'关闭自动带入当前笔记双链':'开启自动带入当前笔记双链'} aria-description={plugin.t('sidebarLinkActive')}
              onClick={()=>{plugin.settings.sidebarLinkActive=!plugin.settings.sidebarLinkActive;void plugin.save();this.draw();}}>
              <Icon name={linked?'link-2':'link-2-off'}/><span>{linked?'关联 [['+name+']]':'未关联 '+name}</span>
            </button>
            <button type="button" class="wb-sidebar-quote-pick" aria-label="引用当前选中的文章片段" {...tip('将当前文章选中文本放入批注框')} onMouseDown={event=>event.preventDefault()} onClick={()=>runAction(()=>plugin.pickActiveNoteSelection())}>
              <Icon name="quote"/><span>引用选区</span>
            </button>
          </>}
        </div>
        <div class="wb-sidebar-digest-host">{this.digestBar()}</div>
        <div class="wb-sidebar-quote-host">{quote&&(
          <div class="wb-sidebar-quote">
            <div class="wb-sidebar-quote-head">
              <span class="wb-sidebar-quote-source"><Icon name="quote"/><span>{'批注 [['+quote.noteName+(quote.heading?'#'+quote.heading:'')+']]'}</span></span>
              <button type="button" class="wb-icon-button wb-sidebar-quote-dismiss" aria-label="移除引文" {...tip('移除引文')}
                onClick={()=>{this.pendingQuote=undefined;this.paintQuote();this.sync();this.changed();this.input?.inputEl.focus();}}><Icon name="x"/></button>
            </div>
            <blockquote class="wb-sidebar-quote-body">{recordExcerpt(quote.quote)||quote.quote}</blockquote>
            <AnnotationKindPicker plugin={plugin} selected={quote.kind} compact change={next=>{
              if(!this.pendingQuote)return;
              if(next)this.pendingQuote.kind=next;
              else delete this.pendingQuote.kind;
              this.changed();this.draw();
            }}/>
          </div>
        )}</div>
        <div class="wb-sidebar-field" ref={this.mountField}>
          <div class="wb-sidebar-resizer" tabIndex={0} role="separator" aria-orientation="horizontal" aria-label="调整记录框高度：拖动、双击或按上下方向键移动，Shift 加速，Home 恢复默认"
            aria-valuemin={RECORD_INPUT_HEIGHT_MIN} aria-valuemax={RECORD_INPUT_HEIGHT_MAX} aria-valuenow={this.resizerNow} aria-valuetext={'记录框高度 '+this.resizerNow+' 像素'}
            onPointerDown={this.resizeDrag} onKeyDown={this.resizeKey} onDblClick={event=>{event.preventDefault();this.resetHeight();}}/>
        </div>
        <div class="wb-sidebar-actions">
          <div class="wb-capture-tools">
            {tool('hash','插入 #标签',()=>this.input?.insertSnippet('#'))}
            {tool('link','插入 [[双链]]',()=>this.input?.insertSnippet('[['))}
            {tool('at-sign','插入 @快捷双链',()=>this.input?.insertSnippet('@'))}
          </div>
          <span class={'wb-sidebar-status'+(err?' is-error':'')} role="status" aria-live="polite">
            {this.statusMessage||(errText||(receiving?'正在保存附件…':busy?'正在记录…':this.feedback.text||modKey()+' + Enter'))}
          </span>
          <button type="button" class="wb-primary" data-wb-focus="sidebar-submit" disabled={busy||receiving||!this.draft.target||(!quote&&!this.input?.value.trim())} onClick={()=>runAction(()=>this.submit())}>{quote?'批注':'记录'}</button>
        </div>
        <button type="button" class="wb-text-button" hidden={!!this.draft.target&&!err} onClick={()=>runAction(()=>this.selectTarget())}>重试写入位置</button>
      </section>
      <SidebarHistory view={this} model={this.history} expanded={this.historyExpanded} limit={this.historyLimit} editing={this.inlineEdit} focusedId={this.focusedRecordId} failed={this.historyFailed}/>
    </>;
  }
  private clearSaveLayout(){window.clearTimeout(this.saveLayoutTimer);this.saveLayoutTimer=undefined;}
  private flushChanged(){
    if(this.saveLayoutTimer===undefined)return;
    this.clearSaveLayout();
    this.app.workspace.requestSaveLayout();
  }
  private changed(){
    if(this.closed)return;
    this.clearSaveLayout();
    this.saveLayoutTimer=window.setTimeout(()=>{this.saveLayoutTimer=undefined;if(!this.closed)this.app.workspace.requestSaveLayout();},250);
  }
  sync(message=''){
    if(this.closed)return;
    this.statusMessage=message;
    this.draw();
  }
  private async selectTarget(){await this.draft.select('daily');this.sync();}
  private heightCeiling(){const win=this.input?.inputEl.ownerDocument.defaultView??this.contentEl.ownerDocument.defaultView??window;return Math.max(RECORD_INPUT_HEIGHT_MIN+120,Math.round(win.innerHeight*0.9));}
  private clampHeight(value:number){return Math.min(this.heightCeiling(),Math.max(RECORD_INPUT_HEIGHT_MIN,Math.round(value)));}
  private applyHeight(height?:number){
    if(!this.input)return;
    const el=this.input.inputEl;
    if(height===undefined){el.classList.remove('is-sized');el.style.removeProperty('height');}
    else{el.classList.add('is-sized');el.style.height=height+'px';}
    this.resizerNow=height??Math.max(RECORD_INPUT_HEIGHT_MIN,Math.round(el.getBoundingClientRect().height||0));
    this.draw();
  }
  private readonly resizeDrag=(event:TargetedPointerEvent<HTMLElement>)=>{
    if(event.button!==0||this.closed||!this.input)return;
    event.preventDefault();
    const doc=this.input.inputEl.ownerDocument;const win=doc.defaultView??window;
    const base=this.input.inputEl.getBoundingClientRect().height;const start=event.clientY;let last=base;
    const move=(moveEvent:PointerEvent)=>{if(this.closed)return;last=this.clampHeight(base+(moveEvent.clientY-start));this.applyHeight(last);};
    const up=()=>{win.removeEventListener('pointermove',move);win.removeEventListener('pointerup',up);win.removeEventListener('pointercancel',up);doc.body.classList.remove('wb-resizing','wb-resizing-row');this.dragCleanup=undefined;
      if(this.closed)return;
      const height=Math.round(last);this.applyHeight(height);
      if(height!==Math.round(base)){this.state={...this.state,height};this.changed();}};
    doc.body.classList.add('wb-resizing','wb-resizing-row');
    win.addEventListener('pointermove',move);win.addEventListener('pointerup',up);win.addEventListener('pointercancel',up);
    this.dragCleanup=up;
  };
  private readonly resizeKey=(event:TargetedKeyboardEvent<HTMLElement>)=>{
    if(this.closed||!this.input)return;
    if((event.key==='Home'||event.key==='Enter')&&!event.altKey&&!event.ctrlKey&&!event.metaKey){event.preventDefault();this.resetHeight();return;}
    const forward=event.key==='ArrowDown'?1:event.key==='ArrowUp'?-1:0;if(!forward)return;
    event.preventDefault();
    const height=this.clampHeight(this.input.inputEl.getBoundingClientRect().height+forward*(event.shiftKey?48:12));
    this.applyHeight(height);this.state={...this.state,height};this.changed();
  };
  private resetHeight(){
    if(this.closed)return;
    this.applyHeight(undefined);
    if(this.state.height!==undefined){const {height:_dropped,...rest}=this.state;this.state=rest;this.changed();}
  }
  private async submit(){
    const input=this.input;if(!input||this.closed||this.submitting||this.draft.busy||this.annotationBusy||this.receiving||input.isComposing||(!this.pendingQuote&&!input.value.trim()))return;
    const keepHeight=this.state.height!==undefined?{height:this.state.height}:{};
    this.submitting=true;input.setDisabled(true);this.sync();
    if(this.pendingQuote){
      const quote=this.pendingQuote;
      this.annotationBusy=true;
      this.sync();
      try{
        const normalizedComment=demoteRecordBlockHeadings(input.value);
        if(normalizedComment.demoted>0)this.feedback.set(this.plugin.t('recordHeadingDemoted'));
        const written=await this.plugin.records.annotateNote({
          notePath:quote.notePath,
          heading:quote.heading,
          quote:quote.quote,
          comment:normalizedComment.text,
          ...(quote.kind?{kind:quote.kind}:{}),
          quoteMeta:quote.quoteMeta,
        });
        if(this.closed)return;
        this.lastAnnotationUndo=written.undo;
        this.pendingQuote=undefined;
        input.value='';input.restoreAttachments([]);this.state={text:'',attachments:[],...keepHeight};
        this.paintQuote();this.clearSaveLayout();this.app.workspace.requestSaveLayout();this.plugin.refresh();void this.paintHistory();
        this.feedback.set(this.plugin.t('noteAnnotateSaved'));
      }catch(error){
        if(!this.closed)this.sync(errorText(error)+'。草稿已保留。');
      }finally{
        this.submitting=false;this.annotationBusy=false;
        if(!this.closed){input.setDisabled(false);this.sync();input.inputEl.focus({preventScroll:true});}
      }
      return;
    }
    try{
      await this.draft.select('daily');
      if(this.closed)return;
      let body=demoteRecordBlockHeadings(input.value).text;
      const headingsDemoted=body!==input.value.replace(/\r\n|\r/g,'\n');
      if(this.activeNotePath&&this.plugin.settings.sidebarLinkActive){
        const link=await this.plugin.data.shortestLinkPath(this.activeNotePath).catch(()=>'');
        const shortName=this.activeNotePath.replace(/\.md$/i,'').split('/').pop()||'';
        if(link&&!body.includes('[['+link) && (!shortName||!body.includes('[['+shortName))){
          body='[['+link+']]：'+body;
        }
      }
      this.lastAnnotationUndo=undefined;
      this.draft.input=body;const pending=this.draft.submit();this.sync();const ok=await pending;
      if(this.closed)return;
      input.setDisabled(false);
      if(ok){
        this.lastWrittenPath=this.draft.target?.path;
        if(this.lastWrittenPath)this.plugin.records.markDirty(this.lastWrittenPath);
        input.value='';input.restoreAttachments([]);this.state={text:'',attachments:[],...keepHeight};this.clearSaveLayout();this.app.workspace.requestSaveLayout();this.plugin.refresh();void this.paintHistory();
        this.feedback.set(headingsDemoted?'已记录（标题已自动降级）':'已记录');
      }else{
        const errMsg=this.draft.error instanceof RecordTimeError?this.draft.error.message+'，草稿已保留。':'写入不可用，草稿已保留。';
        this.sync(errMsg);
      }
      input.inputEl.focus({preventScroll:true});
    }finally{
      this.submitting=false;
      if(!this.closed){input.setDisabled(false);this.sync();}
    }
  }
  private async undoRecord(){
    try{
      if(this.lastAnnotationUndo){
        const undo=this.lastAnnotationUndo;
        this.lastAnnotationUndo=undefined;
        await undo();
        this.feedback.set('已撤销记录');
        this.plugin.refresh();
        return;
      }
      if(await this.draft.undoLast()){if(this.lastWrittenPath){this.plugin.records.markDirty(this.lastWrittenPath);this.lastWrittenPath=undefined;}this.feedback.set('已撤销记录');this.plugin.refresh();}
    }catch(error){this.sync(errorText(error));}
  }
  private syncPrivacy(enabled:boolean){
    this.contentEl.classList.toggle('is-record-privacy',enabled);
    const active=this.contentEl.ownerDocument.activeElement;
    if(enabled&&(active===this.input?.inputEl||active===this.inlineEditor?.input.inputEl))(active as HTMLElement).blur();
  }
  async onClose(){
    this.flushChanged();window.clearTimeout(this.focusClearTimer);this.contentEl.removeEventListener('keydown',this.onKeyDown,true);
    this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.feedback.clear();this.feedback.dispose();
    this.dragCleanup?.();this.dragCleanup=undefined;this.state=this.getState();this.closed=true;
    const edit=this.inlineEdit;this.inlineEdit=undefined;edit?.editor?.destroy();
    render(null,this.contentEl);
    this.input?.destroy();this.input=undefined;this.contentEl.replaceChildren();
  }
}

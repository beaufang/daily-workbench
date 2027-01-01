// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type HomePlugin from '../src/main';
import { msg, type MessageKey } from '../src/i18n';
import type { CaptureDraft } from '../src/capture-service';
import type { RecordEntry, RecordSnapshot } from '../src/record-service';
import { RecordsPane } from '../src/view/records-pane';
import { ViewSession } from '../src/view/session';

vi.mock('obsidian',async()=>{
 const base=await vi.importActual<typeof import('./obsidian-dom')>('./obsidian-dom');
 return {
  ...base,
  AbstractInputSuggest:class{},
  Notice:class{},
  TFile:class{},
  Menu:class{addItem(){return this;}addSeparator(){return this;}showAtPosition(){}showAtMouseEvent(){}},
  MarkdownRenderer:{render:async(_app:unknown,md:string,el:HTMLElement)=>{const p=el.ownerDocument.createElement('p');p.textContent=md;el.append(p);}},
 };
});
vi.mock('../src/view/record-files',()=>({saveRecordFiles:vi.fn()}));
vi.mock('../src/view/record-input',()=>({
 restoreRecordSelection:vi.fn(),
 RecordInput:class {
  inputEl=document.createElement('textarea');
  attachmentBar=document.createElement('div');
  attachmentPaths:string[]=[];
  isComposing=false;
  private onChange:(text:string)=>void;
  constructor(_app:unknown,_data:unknown,container:HTMLElement,options:{value:string;onChange:(text:string)=>void}){
   this.inputEl.className='wb-record-input';this.inputEl.value=options.value;
   this.onChange=options.onChange;
   this.inputEl.oninput=()=>this.onChange(this.value);
   container.append(this.inputEl,this.attachmentBar);
  }
  get value(){return this.inputEl.value;}
  set value(v:string){this.inputEl.value=v;}
  get selection(){return {anchor:this.value.length,head:this.value.length};}
  commitValue(v:string){this.inputEl.value=v;}
  restoreAttachments(paths:string[]){this.attachmentPaths=[...paths];}
  setDisabled(v:boolean){this.inputEl.disabled=v;}
  readyToRender=async()=>{};
  beforeRender(){}
  restoreFocus(){}
  mount(container:HTMLElement){container.append(this.inputEl,this.attachmentBar);}
  insertSnippet=vi.fn();
  destroy(){this.inputEl.remove();this.attachmentBar.remove();}
 }
}));

const q=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>scope.querySelector<T>(selector)!;
const qa=<T extends Element=HTMLElement>(selector:string,scope:ParentNode=document)=>Array.from(scope.querySelectorAll<T>(selector));
const entry=(path:string,date:string,time:string,line:number,text:string):RecordEntry=>({path,date,time,heading:time,text,line,lastLine:line,version:'v1'});

beforeAll(()=>{
 Object.defineProperty(Node.prototype,'instanceOf',{configurable:true,value(this:unknown,ctor:new(...args:never[])=>unknown){return this instanceof ctor;}});
 Object.defineProperty(HTMLElement.prototype,'createEl',{configurable:true,writable:true,value(this:HTMLElement,tag:string){const child=this.ownerDocument.createElement(tag);this.append(child);return child;}});
 Object.defineProperty(HTMLElement.prototype,'createDiv',{configurable:true,writable:true,value(this:HTMLElement,cls?:string){const child=this.ownerDocument.createElement('div');if(cls)child.className=cls;this.append(child);return child;}});
 Object.defineProperty(window,'createDiv',{configurable:true,writable:true,value(cls?:string){const d=document.createElement('div');if(cls)d.className=cls;return d;}});
});
afterEach(()=>{document.body.replaceChildren();vi.clearAllMocks();});

describe('records pane',()=>{
 async function setup(opts?:{solo?:boolean;railCollapsed?:boolean}){
  const root=document.body.appendChild(document.createElement('div'));
  const col=root.appendChild(document.createElement('div'));
  const today='2026-12-15';
  const now=new Date(2026,11,15,10,0,0);
  const rows=[
   entry('Daily/2026-12-15.md','2026-12-15','09:30',3,'第一条记录 #开发'),
   entry('Daily/2026-12-14.md','2026-12-14','18:00',3,'昨天记录 #复盘'),
  ];
  const snapshot:RecordSnapshot={items:rows,dates:['2026-12-15','2026-12-14'],failures:0};
  const draft={target:{kind:'note',path:'Daily/2026-12-15.md',heading:'记录'},busy:false,error:undefined,input:'',submit:vi.fn(async()=>true)} as unknown as CaptureDraft;
  const plugin={
   app:{workspace:{requestSaveLayout:vi.fn()}},
   t:(key:MessageKey)=>msg('zh',key),resolvedLocale:()=>'zh',recordPrivacy:false,
   onRecordPrivacy:()=>()=>{},savePrefs:vi.fn(async()=>{}),save:vi.fn(async()=>{}),refresh:vi.fn(),openSettings:vi.fn(),openTarget:vi.fn(),
   settings:{savedRecordFilters:[],recordView:{text:'',range:'all',limit:20}},
   data:{allowed:()=>true,ensureLinkCandidates:async()=>{},sanitize:(text:string)=>({text}),treeVersion:1,policyVersion:1,hasLinkCandidates:()=>false,resolveLink:()=>null,resolveInteractiveLink:()=>null},
   workbench:{isDaily:()=>false,display:()=>''},
   records:{sectionHeading:()=>'记录',markDirty:vi.fn(),snapshot:async()=>snapshot,setStarred:vi.fn(),edit:vi.fn(),reload:vi.fn()},
   recordDrag:{start:vi.fn()},
  } as unknown as HomePlugin;
  const session=new ViewSession();
  let solo=!!opts?.solo;
  let railCollapsed=!!opts?.railCollapsed;
  let pane!:RecordsPane;
  const repaint=async()=>{
   pane.beforeRender();
   col.replaceChildren();
   await pane.renderRecords(col,snapshot,today,now,draft,()=>true);
  };
  pane=new RecordsPane(plugin,session,{
   contentEl:root,phone:()=>false,isSoloRecords:()=>solo,recordsRailCollapsed:()=>railCollapsed,toggleRecordsRail:()=>{railCollapsed=!railCollapsed;void repaint();},
   renderDaily:vi.fn(),render:repaint,scheduleSearchRender:()=>void repaint(),rowArrow:vi.fn(),
   openTagSearch:vi.fn(),addTask:vi.fn(),promoteToTask:vi.fn(async()=>true),notify:vi.fn(),
  });

  await repaint();
  return {root,col,rows,pane,session,repaint,setRailCollapsed:(v:boolean)=>{railCollapsed=v;},setSolo:(v:boolean)=>{solo=v;}};
 }
 it('renders capture, filters, cached markdown records, inline editing and detached edit on filter',async()=>{
  const {root,col,rows,pane,repaint}=await setup();
  expect(qa('.wb-day',col)).toHaveLength(2);
  expect(qa('.wb-record',col)).toHaveLength(2);
  expect(q('.wb-record-text',col).classList.contains('wb-md')).toBe(true);
  expect(q('.wb-record-text',col).textContent).toBe('第一条记录 #开发');
  expect(q<HTMLButtonElement>('[data-wb-focus="capture-submit"]',col).disabled).toBe(true);

  const captureInput=q<HTMLTextAreaElement>('[data-wb-focus="capture-input"]',col);
  captureInput.value='新草稿';
  captureInput.dispatchEvent(new Event('input',{bubbles:true}));
  expect(q<HTMLButtonElement>('[data-wb-focus="capture-submit"]',col).disabled).toBe(false);

  const firstCard=qa('.wb-record',col)[0];
  firstCard.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}));
  expect(q('.wb-record.is-editing .wb-record-editor',col)).not.toBeNull();
  const editorField=q<HTMLTextAreaElement>('.wb-record-editor .wb-record-input',col);
  editorField.value='原位改写';
  editorField.dispatchEvent(new Event('input',{bubbles:true}));

  pane.recordText='不会命中';
  await repaint();
  expect(q('.wb-records > .wb-record-editor',col)).not.toBeNull();
  expect(q<HTMLTextAreaElement>('.wb-record-editor .wb-record-input',col)).toBe(editorField);

  pane.recordText='';
  await repaint();
  expect(q('.wb-record.is-editing .wb-record-editor',col)).not.toBeNull();
  expect(q<HTMLTextAreaElement>('.wb-record-editor .wb-record-input',col)).toBe(editorField);

  const relatedHost=root.appendChild(document.createElement('div'));
  pane.renderTaskRecords(relatedHost,{sources:[rows[0]],progress:[],missing:false,ambiguous:false},vi.fn());
  expect(qa('.wb-related-record',relatedHost)).toHaveLength(1);
  pane.renderTaskRecords(relatedHost,{sources:[],progress:[],missing:false,ambiguous:false},vi.fn());
  expect(relatedHost.childElementCount).toBe(0);

  await pane.dispose();
  expect(col.childElementCount).toBe(0);
 });

 it('restores the source text after a filtered editor is remounted and discarded',async()=>{
  const {pane,col,repaint,rows}=await setup();
  q('.wb-record',col).dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}));
  const input=q<HTMLTextAreaElement>('.wb-record-editor .wb-record-input',col);
  input.value='不保存的修改';
  input.dispatchEvent(new Event('input',{bubbles:true}));
  pane.recordText='不会命中';await repaint();
  pane.recordText='';await repaint();
  q('.wb-record-editor .wb-detail-actions button.wb-text-button:not([hidden])',col).click();
  q('.wb-record-editor .wb-gate-confirm',col).click();
  expect(col.querySelector('.wb-record-editor')).toBeNull();
  expect(q('.wb-record',col).querySelector('.wb-record-text')?.textContent).toBe(rows[0].text);
  await pane.dispose();
 });

 function expectOneHover(el:HTMLElement){
  const timer=vi.spyOn(window,'setTimeout');
  try{
   el.dispatchEvent(new MouseEvent('mouseenter'));
   expect(timer).toHaveBeenCalledTimes(1);
  }finally{timer.mockRestore();}
 }

 it('schedules a single annotation preview after repeated column updates',async()=>{
  const {pane,col,repaint,rows}=await setup();
  rows[0].heading='09:30:00';
  rows[1].text='[[Daily/2026-12-15#09:30:00]]\n批注内容';
  pane['expandedAnnotations'].add(rows[0].path+'#'+rows[0].heading);
  await repaint();
  const ann=q('.wb-ann-item',col);
  for(let i=0;i<5;i++)pane['paintRecordsColumn']!();
  expect(q('.wb-ann-item',col)).toBe(ann);
  expectOneHover(ann);
  await pane.dispose();
 });

 it('schedules one related-record preview after refreshing the same task',async()=>{
  const {root,pane,rows}=await setup();
  const host=root.appendChild(document.createElement('div'));
  const paint=()=>pane.renderTaskRecords(host,{sources:[rows[0]],progress:[],missing:false,ambiguous:false},vi.fn());
  paint();
  const link=q('.wb-related-record',host);
  for(let i=0;i<5;i++)paint();
  expect(q('.wb-related-record',host)).toBe(link);
  expectOneHover(link);
  await pane.dispose();
 });

 it('deduplicates solo rail toolbar controls and anchors the record batch bar after the timeline',async()=>{
  const {col,pane,session,repaint,setRailCollapsed}=await setup({solo:true,railCollapsed:false});
  expect(col.querySelector('[data-wb-focus="records-range"]')).toBeNull();
  expect(col.querySelector('[data-wb-focus="records-calendar"]')).toBeNull();
  expect(col.querySelector('[data-wb-focus="records-topics"]')).toBeNull();
  expect(col.querySelector('[data-wb-focus="records-select"]')).not.toBeNull();
  setRailCollapsed(true);
  await repaint();
  expect(col.querySelector('[data-wb-focus="records-range"]')).not.toBeNull();
  expect(col.querySelector('[data-wb-focus="records-topics"]')).not.toBeNull();

  session.recordSelecting=new Set();
  await repaint();
  const section=q('.wb-records-col',col);
  const children=Array.from(section.children);
  const timelineIdx=children.findIndex(el=>el.classList.contains('wb-records'));
  const batchIdx=children.findIndex(el=>el.classList.contains('wb-record-batch-bar'));
  expect(timelineIdx).toBeGreaterThan(-1);
  expect(batchIdx).toBeGreaterThan(timelineIdx);
  await pane.dispose();
 });
});

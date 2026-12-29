import { Fragment, render } from 'preact';
import { node } from './view/dom';

export interface ShortcutRow {chords:string[][];action:string}
export interface ShortcutGroup {id:string;title:string;rows:ShortcutRow[]}

export const SHORTCUT_GROUPS:ShortcutGroup[]=[
 {id:'global',title:'全局',rows:[
  {chords:[['Ctrl / Cmd','K']],action:'搜索工作台功能（编辑文字时保留插入链接）'},
  {chords:[['Alt','P']],action:'瞬间切换记录隐私模式（仅遮蔽记录区域，任务保持清晰）'},
  {chords:[['Ctrl / Cmd','Z']],action:'撤销最近一次工作台写回操作'},
  {chords:[['/']],action:'聚焦当前栏的搜索框'},
  {chords:[['?']],action:'打开快捷键总览'},
  {chords:[['Esc']],action:'关闭浮层、任务详情、退出批量选择或取消行内闸门'},
 ]},
 {id:'tasks',title:'任务与看板',rows:[
  {chords:[['N']],action:'聚焦任务快速添加框（支持 #清单 !优先级 @日期/属性 >父任务 * [[笔记]] 自动补全）'},
  {chords:[['Tab']],action:'进入当前任务行或卡片；整行只占一个停靠点'},
  {chords:[['↑'],['↓']],action:'在任务行或同列卡片之间移动焦点'},
  {chords:[['←'],['→']],action:'在行内控件之间移动'},
  {chords:[['Enter']],action:'打开右侧即时同步任务详情'},
  {chords:[['Space']],action:'完成或重新打开任务'},
  {chords:[['A']],action:'在当前任务下快速添加子任务（支持 !优先级 @日期/属性 *）'},
  {chords:[['S']],action:'切换进行中或待开始'},
  {chords:[['Z']],action:'专注当前任务（或进入沉浸专注，不改任务状态）'},
  {chords:[['F']],action:'加入或移出今日聚焦（目标视图中为关注）'},
  {chords:[['P']],action:'设置优先级'},
  {chords:[['D']],action:'修改截止日期'},
  {chords:[['W']],action:'设置计划日期'},
  {chords:[['T']],action:'置顶或取消置顶任务'},
  {chords:[['拖动任务行']],action:'拖到另一条任务上直接加入子任务（支持跨日记与撤销）'},
  {chords:[['Shift','点击复选框']],action:'直接进入批量选择并勾选该任务'},
  {chords:[['['],[']']],action:'折叠或展开子任务'},
  {chords:[['Ctrl / Cmd','['],['Ctrl / Cmd',']']],action:'提升一级或降为子任务'},
  {chords:[['Alt','['],['Alt',']']],action:'在长期目标之间快速切换'},
  {chords:[['Alt','↑'],['Alt','↓']],action:'同层上移或下移'},
  {chords:[['Ctrl / Cmd','↑'],['Ctrl / Cmd','↓']],action:'跳到父任务或第一个子任务'},
 ]},
 {id:'records',title:'记录行',rows:[
  {chords:[['Tab']],action:'进入当前记录行；整行只占一个停靠点'},
  {chords:[['↑'],['↓']],action:'在相邻记录之间移动焦点'},
  {chords:[['←'],['→']],action:'在正文链接、展开全文与操作之间移动'},
  {chords:[['双击正文']],action:'原位无缝编辑当前记录'},
  {chords:[['右键','批注到工作台']],action:'在文章中选中片段，无污染写入工作台批注'},
  {chords:[['Alt','点击下划线']],action:'或点击句末批注角标，在侧边栏定位该批注'},
  {chords:[['Shift','点击标签']],action:'在全局搜索中检索该标签'},
  {chords:[['Esc']],action:'让记录行失焦'},
  {chords:[['/']],action:'聚焦记录搜索'},
 ]},
 {id:'layout',title:'双栏与比例',rows:[
  {chords:[['拖动缝']],action:'调整记录与任务双栏的宽度比例'},
  {chords:[['方向键']],action:'聚焦分隔缝后微调比例'},
  {chords:[['Shift','方向键']],action:'加速调整比例'},
  {chords:[['Home']],action:'恢复默认 42:58 黄金比例；双击缝等效'},
 ]},
 {id:'editor',title:'编辑器与模态',rows:[
  {chords:[['Ctrl / Cmd','K']],action:'在任务或记录正文中插入链接（默认）'},
  {chords:[['Ctrl / Cmd','B'],['Ctrl / Cmd','I']],action:'在任务或记录正文中切换粗体或斜体（默认）'},
  {chords:[['Ctrl / Cmd','E']],action:'在展开长文弹窗或独立写作标签页中切换编辑与预览'},
  {chords:[['Ctrl / Cmd','Shift','O']],action:'将展开长文弹窗的草稿无损弹出为独立写作标签页'},
  {chords:[['Ctrl / Cmd','S']],action:'在独立写作标签页中保存或原位更新当前记录'},
  {chords:[['Ctrl / Cmd','Enter']],action:'提交记录或立即保存正文修改'},
  {chords:[['Esc']],action:'关闭模态或任务详情'},
  {chords:[['Tab']],action:'在字段与操作之间移动'},
 ]},
];

const SHORTCUT_GROUPS_EN:ShortcutGroup[]=[
 {id:'global',title:'Global',rows:[
  {chords:[['Ctrl / Cmd','K']],action:'Search Workbench features outside text editors'},
  {chords:[['Alt','P']],action:'Toggle record privacy mode (blurs logs while keeping tasks clear)'},
  {chords:[['Ctrl / Cmd','Z']],action:'Undo the most recent Workbench writeback'},
  {chords:[['/']],action:'Focus search input in the current pane'},
  {chords:[['?']],action:'Open keyboard shortcuts overview'},
  {chords:[['Esc']],action:'Close popovers, task details, exit batch mode, or cancel inline gate'},
 ]},
 {id:'tasks',title:'Tasks & Board',rows:[
  {chords:[['N']],action:'Focus quick add (supports #list !priority @due >parent * [[note]])'},
  {chords:[['Tab']],action:'Enter the current task row or board card (one tab stop per row)'},
  {chords:[['↑'],['↓']],action:'Move focus between task rows or cards in a column'},
  {chords:[['←'],['→']],action:'Move focus between inline controls'},
  {chords:[['Enter']],action:'Open live-synced task details side panel'},
  {chords:[['Space']],action:'Complete or reopen a task'},
  {chords:[['A']],action:'Quick-add a subtask under the current task'},
  {chords:[['S']],action:'Toggle In Progress or Pending'},
  {chords:[['Z']],action:'Focus current task (or open immersive focus without changing stage)'},
  {chords:[['F']],action:'Add/remove Today’s Focus (or Focus in Goal view)'},
  {chords:[['P']],action:'Set priority'},
  {chords:[['D']],action:'Set due date'},
  {chords:[['W']],action:'Set scheduled date'},
  {chords:[['T']],action:'Pin or unpin task'},
  {chords:[['Drag task row']],action:'Drop onto another task to reparent as subtask'},
  {chords:[['Shift','Click checkbox']],action:'Enter batch selection and select the task'},
  {chords:[['['],[']']],action:'Collapse or expand subtasks'},
  {chords:[['Ctrl / Cmd','['],['Ctrl / Cmd',']']],action:'Outdent or indent task'},
  {chords:[['Alt','['],['Alt',']']],action:'Cycle between long-term goals'},
  {chords:[['Alt','↑'],['Alt','↓']],action:'Reorder task within its sibling group'},
  {chords:[['Ctrl / Cmd','↑'],['Ctrl / Cmd','↓']],action:'Jump to parent or first subtask'},
 ]},
 {id:'records',title:'Log Entries',rows:[
  {chords:[['Tab']],action:'Enter the current log entry (one tab stop per entry)'},
  {chords:[['↑'],['↓']],action:'Move focus between log entries'},
  {chords:[['←'],['→']],action:'Move focus between inline links, expand toggle, and actions'},
  {chords:[['Double-click body']],action:'Edit the log entry seamlessly inline'},
  {chords:[['Right-click','Annotate']],action:'Save an annotation from a selected passage in a note'},
  {chords:[['Alt','Click underline']],action:'Or click the annotation badge to locate it in the sidebar'},
  {chords:[['Shift','Click tag']],action:'Search tag in Obsidian global search'},
  {chords:[['Esc']],action:'Blur log entry'},
  {chords:[['/']],action:'Focus log search'},
 ]},
 {id:'layout',title:'Split & Proportions',rows:[
  {chords:[['Drag seam']],action:'Resize the split ratio between Logs and Tasks'},
  {chords:[['Arrow keys']],action:'Nudge split ratio while seam is focused'},
  {chords:[['Shift','Arrow keys']],action:'Adjust split ratio in larger steps'},
  {chords:[['Home']],action:'Reset to default 42:58 ratio (double-clicking seam also resets)'},
 ]},
 {id:'editor',title:'Editors & Modals',rows:[
  {chords:[['Ctrl / Cmd','K']],action:'Insert Markdown link (default)'},
  {chords:[['Ctrl / Cmd','B'],['Ctrl / Cmd','I']],action:'Toggle bold or italic formatting (default)'},
  {chords:[['Ctrl / Cmd','E']],action:'Toggle edit and preview in expanded composer or studio tab'},
  {chords:[['Ctrl / Cmd','Shift','O']],action:'Pop out expanded composer draft to a standalone studio tab'},
  {chords:[['Ctrl / Cmd','S']],action:'Save or update the current record in studio tab'},
  {chords:[['Ctrl / Cmd','Enter']],action:'Submit log entry or save edits immediately'},
  {chords:[['Esc']],action:'Close modal or task details'},
  {chords:[['Tab']],action:'Move between fields and actions'},
 ]},
];

export function shortcutGroups(locale:'zh'|'en'='zh'):ShortcutGroup[]{
 return locale==='en'?SHORTCUT_GROUPS_EN:SHORTCUT_GROUPS;
}

function ShortcutItems({rows,locale='zh'}:{rows:readonly ShortcutRow[];locale?:'zh'|'en'}){
 const orText=locale==='en'?'or':'或';
 return <>{rows.map((row,i)=><Fragment key={i}>
  <dt>{row.chords.map((chord,ci)=><Fragment key={ci}>
   {ci>0&&<span class="wb-shortcut-plus">{orText}</span>}
   {chord.map((key,ki)=><Fragment key={ki}>{ki>0&&<span class="wb-shortcut-plus">+</span>}<kbd>{key}</kbd></Fragment>)}
  </Fragment>)}</dt>
  <dd>{row.action}</dd>
 </Fragment>)}</>;
}

export function ShortcutList({rows,className='wb-shortcut-list',locale='zh'}:{rows:readonly ShortcutRow[];className?:string;locale?:'zh'|'en'}){
 return <dl class={className}><ShortcutItems rows={rows} locale={locale}/></dl>;
}

export function renderShortcutList(parent:HTMLElement,rows:ShortcutRow[],className='wb-shortcut-list',locale:'zh'|'en'='zh'){
 const list=node('dl',parent,className);
 render(<ShortcutItems rows={rows} locale={locale}/>,list);
 return ()=>render(null,list);
}

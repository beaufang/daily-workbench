import { node } from './view/dom';

interface ShortcutRow {chords:string[][];action:string}
interface ShortcutGroup {id:string;title:string;rows:ShortcutRow[]}

export const SHORTCUT_GROUPS:ShortcutGroup[]=[
 {id:'global',title:'全局',rows:[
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
  {chords:[['F']],action:'加入或移出今日聚焦（目标视图中为关注）'},
  {chords:[['P']],action:'设置优先级'},
  {chords:[['D']],action:'修改截止日期'},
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

export function renderShortcutList(parent:HTMLElement,rows:ShortcutRow[],className='wb-shortcut-list'){
 const list=node('dl',parent,className);
 for(const row of rows){
  const term=node('dt',list);
  row.chords.forEach((chord,index)=>{
   if(index)node('span',term,'wb-shortcut-plus','或');
   chord.forEach((key,index)=>{if(index)node('span',term,'wb-shortcut-plus','+');node('kbd',term,'',key);});
  });
  node('dd',list,'',row.action);
 }
 return list;
}

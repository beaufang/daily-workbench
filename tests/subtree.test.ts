import { describe, it, expect } from 'vitest';
import { HomeDataService } from '../src/data-service';
import type { SafeStore } from '../src/source';
import { defaultSettings } from '../src/settings';
import { CaptureService } from '../src/capture-service';
import { WorkbenchService } from '../src/workbench/service';
import { missingIdInsertions, taskSpan } from '../src/workbench/metadata';
import { scanWorkbench } from '../src/workbench/parse';
import { alignBlock, listSection, reindent, subtreeSpan } from '../src/workbench/text';
import { assertSubtree, insertSubtree, moveSubtree, reorderSiblingBlock, removeSubtree } from '../src/workbench/structure';
import { sortSubtasks } from '../src/workbench/tree';
const root='## 工作台\n';
const deep=()=>root+'### 工作\n- [ ] 甲 <!-- wb:id=a -->\n  > 甲注\n  - [ ] 乙 <!-- wb:id=b -->\n    - [ ] 丙 <!-- wb:id=c -->\n  - [ ] 戊 <!-- wb:id=e -->\n- [ ] 丁 <!-- wb:id=d -->\n### 阅读\n- [ ] 己 <!-- wb:id=f -->\n';
function fixture(initial:Record<string,string>={}){
 const files={...initial};const visits:string[]=[];const folders=new Set(['Daily','Notes','Templates']);let now=new Date('2026-10-14T04:00:00Z');let sequence=0;
 const store:SafeStore={
  async children(path){visits.push('children:'+path);const direct=(list:string[],folder:boolean)=>list.filter(f=>path?f.startsWith(path+'/')&&f.slice(path.length+1).indexOf('/')<0:!f.includes('/')).map(p=>({path:p,folder}));return direct([...folders],true).concat(direct(Object.keys(files),false));},
  async stat(path){visits.push('stat:'+path);return folders.has(path)?{path,folder:true}:path in files?{path,folder:false}:null;},async metadata(){return {};},
  async read(path){visits.push('read:'+path);if(!(path in files))throw Error('missing');return files[path];},
  async process(path,transform){visits.push('process:'+path);return files[path]=transform(files[path]);},
  async create(path,text){if(path in files)throw Error('exists');files[path]=text;},async mkdir(path){folders.add(path);}
 };
 const settings=defaultSettings();const data=new HomeDataService(store,settings);
 const capture=new CaptureService(data,{now:()=>now,daily:()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'}),format:p=>`${p.year}-${p.month}-${p.day}`});
 const service=new WorkbenchService(data,capture,{isDaily:relative=>/^\d{4}-\d{2}-\d{2}\.md$/.test(relative),id:()=>`new-${++sequence}`});
 const row=async(id:string)=>{const snapshot=await service.snapshot();const result=snapshot.byId.get(id);if(!result)throw Error('missing row '+id);return result;};
 return {files,store,settings,data,capture,service,visits,folders,row,setNow:(date:Date)=>now=date};
}
const shape=(text:string)=>[...text.matchAll(/^( *)- \[[ x-]\] .*?<!-- wb:id=([a-z-]+) -->/gm)].map(match=>match[1].length+':'+match[2]).join(' ');
describe('子树写回原语：整块取放（D5）',()=>{
 it('reindent 整块加缩进：含备注与三层后代的块逐行右移，空行原样不引入尾随空格',()=>{
  const block='- [ ] 甲 <!-- wb:id=a -->\n  > 甲注\n  - [ ] 乙 <!-- wb:id=b -->\n\n    - [ ] 丙 <!-- wb:id=c -->\n';
  expect(reindent(block,2)).toBe('  - [ ] 甲 <!-- wb:id=a -->\n    > 甲注\n    - [ ] 乙 <!-- wb:id=b -->\n\n      - [ ] 丙 <!-- wb:id=c -->\n');
 });
 it('reindent 负 delta 整块左移，缩进不足时抛冲突而不是写出坏缩进',()=>{
  expect(reindent('    - [ ] 四空格 <!-- wb:id=a -->\n      > 注\n',-2)).toBe('  - [ ] 四空格 <!-- wb:id=a -->\n    > 注\n');
  expect(reindent('  - [ ] 甲 <!-- wb:id=a -->\n',0)).toBe('  - [ ] 甲 <!-- wb:id=a -->\n');
  expect(()=>reindent('- [ ] 顶格 <!-- wb:id=a -->\n',-2)).toThrow();
 });
 it('subtreeSpan 覆盖本行到全部更深行（备注与后代都在块里）',()=>{
  const text=deep();const parsed=scanWorkbench(text,'Daily/2026-10-14.md');
  const span=subtreeSpan(text,parsed.byId.get('a')!);
  expect(span.text).toBe('- [ ] 甲 <!-- wb:id=a -->\n  > 甲注\n  - [ ] 乙 <!-- wb:id=b -->\n    - [ ] 丙 <!-- wb:id=c -->\n  - [ ] 戊 <!-- wb:id=e -->\n');
  expect(text.slice(span.start,span.end)).toBe(span.text);
 });
 it('insertSubtree 落在父的子树块末尾：最后一个子级自带子级时也不会插进那个子级的子树中间',()=>{
  const text=deep();const parsed=scanWorkbench(text,'Daily/2026-10-14.md');
  const output=insertSubtree(text,{kind:'node',row:parsed.byId.get('a')!},'- [ ] 新 <!-- wb:id=new -->');
  expect(shape(output)).toBe('0:a 2:b 4:c 2:e 2:new 0:d 0:f');
  expect(output).toBe(deep().replace('- [ ] 丁','  - [ ] 新 <!-- wb:id=new -->\n- [ ] 丁'));
 });
 it('insertSubtree 带 index 时插到第 index 个兄弟之前，缩进跟随现有兄弟',()=>{
  const text=deep();const parsed=scanWorkbench(text,'Daily/2026-10-14.md');
  const output=insertSubtree(text,{kind:'node',row:parsed.byId.get('a')!},'- [ ] 头 <!-- wb:id=head -->',0);
  expect(shape(output)).toBe('0:a 2:head 2:b 4:c 2:e 0:d 0:f');
  expect(output).toBe(deep().replace('  - [ ] 乙','  - [ ] 头 <!-- wb:id=head -->\n  - [ ] 乙'));
 });
 it('insertSubtree 插到清单章节末尾；index 越界抛冲突',()=>{
  const text=deep();const parsed=scanWorkbench(text,'Daily/2026-10-14.md');
  expect(shape(insertSubtree(text,{kind:'list',name:'阅读'},'- [ ] 末尾 <!-- wb:id=tail -->'))).toBe('0:a 2:b 4:c 2:e 0:d 0:f 0:tail');
  expect(()=>insertSubtree(text,{kind:'node',row:parsed.byId.get('a')!},'- [ ] x <!-- wb:id=x -->',9)).toThrow();
 });
 it('removeSubtree 后正文逐字节等于「删掉那一块」，span 不覆盖解析出的后代时抛冲突',()=>{
  const text=deep();const parsed=scanWorkbench(text,'Daily/2026-10-14.md');
  expect(removeSubtree(text,parsed.byId.get('b')!)).toBe(text.replace('  - [ ] 乙 <!-- wb:id=b -->\n    - [ ] 丙 <!-- wb:id=c -->\n',''));
  const tampered=text.replace('- [ ] 丁 <!-- wb:id=d -->','- [ ] 丙 <!-- wb:id=c -->\n- [ ] 丁 <!-- wb:id=d -->').replace('    - [ ] 丙 <!-- wb:id=c -->\n','');
  expect(()=>removeSubtree(tampered,parsed.byId.get('b')!)).toThrow();
 });
 it('moveSubtree 跨父：整块（备注 ＋ 三层后代）跟着走，其余正文逐字节不变',()=>{
  const text=deep();const parsed=scanWorkbench(text,'Daily/2026-10-14.md');
  const output=moveSubtree(text,parsed.byId.get('b')!,{kind:'node',row:parsed.byId.get('d')!});
  expect(shape(output)).toBe('0:a 2:e 0:d 2:b 4:c 0:f');
  expect(output).toBe(root+'### 工作\n- [ ] 甲 <!-- wb:id=a -->\n  > 甲注\n  - [ ] 戊 <!-- wb:id=e -->\n- [ ] 丁 <!-- wb:id=d -->\n  - [ ] 乙 <!-- wb:id=b -->\n    - [ ] 丙 <!-- wb:id=c -->\n### 阅读\n- [ ] 己 <!-- wb:id=f -->\n');
 });
 it('moveSubtree 顶部与末尾：index 0 插到第一个兄弟之前，清单宿主插到章节末尾',()=>{
  const text=deep();const parsed=scanWorkbench(text,'Daily/2026-10-14.md');
  expect(shape(moveSubtree(text,parsed.byId.get('d')!,{kind:'node',row:parsed.byId.get('a')!},0))).toBe('0:a 2:d 2:b 4:c 2:e 0:f');
  expect(shape(moveSubtree(text,parsed.byId.get('a')!,{kind:'list',name:'阅读'}))).toBe('0:d 0:f 0:a 2:b 4:c 2:e');
 });
 it('moveSubtree 越界拒绝：宿主不存在或 index 超出兄弟数都抛冲突',()=>{
  const text=deep();const parsed=scanWorkbench(text,'Daily/2026-10-14.md');
  expect(()=>moveSubtree(text,parsed.byId.get('b')!,{kind:'node',row:parsed.byId.get('a')!},9)).toThrow();
  expect(()=>moveSubtree(text,parsed.byId.get('b')!,{kind:'node',row:{...parsed.byId.get('a')!,id:'nope'}},0)).toThrow();
 });
 it('reorderSiblingBlock 整块交换：备注与子树随兄弟同行，边界拒绝',()=>{
  const text=deep();const parsed=scanWorkbench(text,'Daily/2026-10-14.md');
  expect(shape(reorderSiblingBlock(text,parsed.byId.get('d')!,-1))).toBe('0:d 0:a 2:b 4:c 2:e 0:f');
  expect(reorderSiblingBlock(text,parsed.byId.get('d')!,-1)).toBe(root+'### 工作\n- [ ] 丁 <!-- wb:id=d -->\n- [ ] 甲 <!-- wb:id=a -->\n  > 甲注\n  - [ ] 乙 <!-- wb:id=b -->\n    - [ ] 丙 <!-- wb:id=c -->\n  - [ ] 戊 <!-- wb:id=e -->\n### 阅读\n- [ ] 己 <!-- wb:id=f -->\n');
  expect(shape(reorderSiblingBlock(text,parsed.byId.get('e')!,-1))).toBe('0:a 2:e 2:b 4:c 0:d 0:f');
  expect(()=>reorderSiblingBlock(text,parsed.byId.get('b')!,-1)).toThrow();
  expect(()=>reorderSiblingBlock(text,parsed.byId.get('a')!,-1)).toThrow();
 });
 it('写后不变量：id 集合、祖先链与清单归属都必须与预期一致，否则抛冲突',()=>{
  const text=deep();const parsed=scanWorkbench(text,'Daily/2026-10-14.md');
  const moved=moveSubtree(text,parsed.byId.get('b')!,{kind:'node',row:parsed.byId.get('d')!});
  const expected={id:'b',ancestors:['d'],list:'工作',ids:['b','c']};
  expect(assertSubtree(moved,'Daily/2026-10-14.md',expected).id).toBe('b');
  expect(()=>assertSubtree(moved,'Daily/2026-10-14.md',{...expected,ancestors:['a']})).toThrow();
  expect(()=>assertSubtree(moved,'Daily/2026-10-14.md',{...expected,list:'阅读'})).toThrow();
  expect(()=>assertSubtree(moved,'Daily/2026-10-14.md',{...expected,ids:['b']})).toThrow();
  expect(()=>assertSubtree(moved,'Daily/2026-10-14.md',{...expected,id:'c',ids:['c']})).toThrow();
 });
});
const file='Daily/2026-10-14.md';
describe('结构调整：升降级、粘贴、排序、移动到清单与撤销（D5 / D9b）',()=>{
 it('降为子任务：整块移到上一个兄弟的子树块末尾，撤销后日记逐字节回到操作前',async()=>{
  const f=fixture({[file]:deep()});const before=f.files[file];
  const token=await f.service.demote(await f.row('e'));
  expect(shape(f.files[file])).toBe('0:a 2:b 4:c 4:e 0:d 0:f');
  expect((await f.row('e')).ancestors).toEqual(['a','b']);
  await token.undo();expect(f.files[file]).toBe(before);
 });
 it('提升一级：插到原父的下一个兄弟位置；根任务不能提升',async()=>{
  const f=fixture({[file]:deep()});const before=f.files[file];
  const token=await f.service.promote(await f.row('c'));
  expect(shape(f.files[file])).toBe('0:a 2:b 2:c 2:e 0:d 0:f');
  expect((await f.row('c')).ancestors).toEqual(['a']);
  await token.undo();expect(f.files[file]).toBe(before);
  await expect(f.service.promote(await f.row('a'))).rejects.toThrow('根任务');
 });
 it('孙任务不能降级；没有上一个兄弟也不能降级；会出现第四层时拒绝并说明',async()=>{
  const f=fixture({[file]:deep()});
  await expect(f.service.demote(await f.row('c'))).rejects.toThrow('孙任务不能再降级');
  await expect(f.service.demote(await f.row('b'))).rejects.toThrow('上一个兄弟');
  const tall=fixture({[file]:root+'### 工作\n- [ ] 甲 <!-- wb:id=a -->\n- [ ] 乙 <!-- wb:id=b -->\n  - [ ] 丙 <!-- wb:id=c -->\n    - [ ] 丁 <!-- wb:id=d -->\n'});
  await expect(tall.service.demote(await tall.row('b'))).rejects.toThrow('降级后会有第四层');
  expect(tall.files[file]).toBe(root+'### 工作\n- [ ] 甲 <!-- wb:id=a -->\n- [ ] 乙 <!-- wb:id=b -->\n  - [ ] 丙 <!-- wb:id=c -->\n    - [ ] 丁 <!-- wb:id=d -->\n');
 });
 it('粘贴为子任务与粘贴为兄弟：跨父整块搬走，越界时说明「粘贴后会有第四层」',async()=>{
  const f=fixture({[file]:deep()});const before=f.files[file];
  const token=await f.service.paste(await f.row('e'),await f.row('b'),'child');
  expect(shape(f.files[file])).toBe('0:a 2:b 4:c 4:e 0:d 0:f');
  await token.undo();expect(f.files[file]).toBe(before);
  await f.service.paste(await f.row('b'),await f.row('d'),'sibling');
  expect(shape(f.files[file])).toBe('0:a 2:e 0:d 0:b 2:c 0:f');
  const tall=fixture({[file]:root+'### 工作\n- [ ] 甲 <!-- wb:id=a -->\n- [ ] 乙 <!-- wb:id=b -->\n  - [ ] 丙 <!-- wb:id=c -->\n    - [ ] 丁 <!-- wb:id=d -->\n- [ ] 戊 <!-- wb:id=e -->\n  - [ ] 己 <!-- wb:id=f -->\n    - [ ] 庚 <!-- wb:id=g -->\n'});
  await expect(tall.service.paste(await tall.row('b'),await tall.row('a'),'child')).rejects.toThrow('粘贴后会有第四层');
  await expect(tall.service.paste(await tall.row('d'),await tall.row('g'),'child')).rejects.toThrow('孙任务');
  await expect(tall.service.paste(await tall.row('b'),await tall.row('b'),'sibling')).rejects.toThrow('自己');
  await expect(tall.service.paste(await tall.row('b'),await tall.row('d'),'child')).rejects.toThrow('它自己的子任务');
  expect(tall.files[file]).toBe(root+'### 工作\n- [ ] 甲 <!-- wb:id=a -->\n- [ ] 乙 <!-- wb:id=b -->\n  - [ ] 丙 <!-- wb:id=c -->\n    - [ ] 丁 <!-- wb:id=d -->\n- [ ] 戊 <!-- wb:id=e -->\n  - [ ] 己 <!-- wb:id=f -->\n    - [ ] 庚 <!-- wb:id=g -->\n');
 });
 it('同层上移下移整块交换（子树随动），撤销逐字节回到操作前',async()=>{
  const f=fixture({[file]:deep()});const before=f.files[file];
  const token=await f.service.reorderSibling(await f.row('d'),-1);
  expect(shape(f.files[file])).toBe('0:d 0:a 2:b 4:c 2:e 0:f');
  await token.undo();expect(f.files[file]).toBe(before);
  await expect(f.service.reorderSibling(await f.row('b'),-1)).rejects.toMatchObject({code:'conflict'});
  await expect(f.service.reorderSibling(await f.row('a'),-1)).rejects.toMatchObject({code:'conflict'});
  await f.service.reorderSibling(await f.row('e'),-1);
  expect(shape(f.files[file])).toBe('0:a 2:e 2:b 4:c 0:d 0:f');
 });
 it('子任务整块移到其他清单后成为根任务，可撤销且拒绝同清单移动',async()=>{
  const f=fixture({[file]:deep()});const before=f.files[file];
  const token=await f.service.move(await f.row('b'),'阅读');
  const moved=await f.row('b');
  expect(moved.parentId).toBeUndefined();
  expect(moved.ancestors).toEqual([]);
  expect(moved.list).toBe('阅读');
  expect(moved.children.map(row=>row.id)).toEqual(['c']);
  expect((await f.row('a')).children.map(row=>row.id)).toEqual(['e']);
  expect(shape(f.files[file])).toBe('0:a 2:e 0:d 0:f 0:b 2:c');
  await token.undo();expect(f.files[file]).toBe(before);
  await expect(f.service.move(await f.row('a'),'工作')).rejects.toThrow('任务已在这个清单中');
 });
 it('结构操作撞上祖先未重新打开时统一提示「先重新打开上层的 <名称>」',async()=>{
  const f=fixture({[file]:deep()});const before=f.files[file];
  await f.service.setCompleted(await f.row('a'),true);
  await expect(f.service.demote(await f.row('e'))).rejects.toThrow('先重新打开上层的 甲');
  await expect(f.service.reorderSibling(await f.row('b'),1)).rejects.toThrow('先重新打开上层的 甲');
  await expect(f.service.move(await f.row('b'),'阅读')).rejects.toThrow('先重新打开上层的 甲');
  expect(f.files[file]).not.toBe(before);
  await f.service.setCompleted(await f.row('a'),false);
  await f.service.reorderSibling(await f.row('b'),1);
  expect(shape(f.files[file])).toBe('0:a 2:e 2:b 4:c 0:d 0:f');
 });
 it('批量移动逐条取当前版本：祖先先被移走后，后代用旧记录会被拒（视图据此跳过已在目标清单的节点）',async()=>{
  const f=fixture({[file]:deep()});
  const stale=await f.row('b');
  await f.service.move(await f.row('a'),'阅读');
  const current=(await f.service.snapshot()).byId.get('b');
  expect(current?.list).toBe('阅读');
  await expect(f.service.move(stale,'阅读')).rejects.toThrow('正本已变化，请刷新后重试');
  expect(shape(f.files[file])).toBe('0:d 0:f 0:a 2:b 4:c 2:e');
 });
 it('拖动加入子任务（同日记）：支持根任务/子任务/孙任务重挂，校验越界且撤销逐字节恢复',async()=>{
  const f=fixture({[file]:deep()});const before=f.files[file];
  const token=await f.service.moveToParent(await f.row('d'),await f.row('a'));
  expect(shape(f.files[file])).toBe('0:a 2:b 4:c 2:e 2:d 0:f');
  expect((await f.row('d')).ancestors).toEqual(['a']);
  await token.undo();expect(f.files[file]).toBe(before);

  const promoteByDrop=await f.service.moveToParent(await f.row('c'),await f.row('a'));
  expect(shape(f.files[file])).toBe('0:a 2:b 2:e 2:c 0:d 0:f');
  expect((await f.row('c')).ancestors).toEqual(['a']);
  await promoteByDrop.undo();expect(f.files[file]).toBe(before);

  await expect(f.service.moveToParent(await f.row('a'),await f.row('a'))).rejects.toThrow('它自己下面');
  await expect(f.service.moveToParent(await f.row('b'),await f.row('a'))).rejects.toThrow('已经是它的子任务');
  await expect(f.service.moveToParent(await f.row('a'),await f.row('b'))).rejects.toThrow('它自己的子任务');
  await expect(f.service.moveToParent(await f.row('d'),await f.row('c'))).rejects.toThrow('孙任务不能再添加子任务');
  await expect(f.service.moveToParent(await f.row('a'),await f.row('d'))).rejects.toThrow('拖入后会有第四层');
  expect(f.files[file]).toBe(before);
 });
 it('拖动加入子任务（跨日记）：整棵子树与备注原子迁入目标日记，双文件撤销逐字节还原',async()=>{
  const day1='Daily/2026-10-13.md';
  const day2='Daily/2026-10-14.md';
  const text1=root+'### 工作\n- [ ] 旧目标 <!-- wb:id=old -->\n';
  const text2=root+'### 阅读\n- [ ] 新任务 <!-- wb:id=mv -->\n  > 迁移备注\n  - [ ] 子项 <!-- wb:id=mv-sub -->\n- [ ] 保留项 <!-- wb:id=stay -->\n';
  const f=fixture({[day1]:text1,[day2]:text2});
  const token=await f.service.moveToParent(await f.row('mv'),await f.row('old'));
  expect(shape(f.files[day1])).toBe('0:old 2:mv 4:mv-sub');
  expect(shape(f.files[day2])).toBe('0:stay');
  expect(f.files[day1]).toContain('    > 迁移备注');
  const moved=await f.row('mv');
  expect(moved.path).toBe(day1);
  expect(moved.list).toBe('工作');
  expect(moved.ancestors).toEqual(['old']);
  expect(moved.children.map(child=>child.id)).toEqual(['mv-sub']);
  await token.undo();
  expect(f.files[day1]).toBe(text1);
  expect(f.files[day2]).toBe(text2);
 });
 it('跨日记拖动后若任一文件被外部修改，自动撤销被拒且不破坏两侧文件',async()=>{
  const day1='Daily/2026-10-13.md';
  const day2='Daily/2026-10-14.md';
  const f=fixture({[day1]:root+'### 工作\n- [ ] 甲 <!-- wb:id=a -->\n',[day2]:root+'### 工作\n- [ ] 乙 <!-- wb:id=b -->\n'});
  const token=await f.service.moveToParent(await f.row('b'),await f.row('a'));
  f.files[day1]+='\n外部补充\n';
  const snapshot1=f.files[day1],snapshot2=f.files[day2];
  await expect(token.undo()).rejects.toThrow('原日记已继续编辑');
  expect(f.files[day1]).toBe(snapshot1);
  expect(f.files[day2]).toBe(snapshot2);
 });
 it('addSubtask 支持完整快捷属性（优先级、日期、进行中、聚焦、置顶、重复）并可撤销',async()=>{
  const f=fixture({[file]:deep()});const before=f.files[file];
  const created=await f.service.addSubtask(await f.row('a'),{
   title:'补完单测',priority:'high',due:'2026-10-20',focused:true,pinned:true,state:'doing',recurrence:'every week',
  });
  const child=await f.row(created.id);
  expect(child.parentId).toBe('a');
  expect(child.depth).toBe(2);
  expect(child.state).toBe('doing');
  expect(child.priority).toBe('high');
  expect(child.due).toBe('2026-10-20');
  expect(child.focused).toBe(true);
  expect(child.pinned).toBe(true);
  expect(child.recurrence).toBe('every week');
  await expect(f.service.addSubtask(await f.row('c'),{title:'越界'})).rejects.toThrow('孙任务不能再添加子任务');
  await created.undo();expect(f.files[file]).toBe(before);
 });
 it('sortSubtasks 按 置顶 → 未完成原序 → 已暂停 → 已完成(最近优先) → 已取消 排序',()=>{
  const text=root+'### 工作\n- [ ] 父任务 <!-- wb:id=p -->\n  - [x] 早完成 ✅ 2026-10-12 <!-- wb:id=d1 -->\n  - [=] 搁置中 <!-- wb:id=z1 -->\n  - [-] 已取消 <!-- wb:id=x1 -->\n  - [ ] 普通一 <!-- wb:id=u1 -->\n  - [x] 刚完成 ✅ 2026-10-15 <!-- wb:pin --> <!-- wb:id=d2 -->\n  - [/] 进行中置顶 <!-- wb:pin --> <!-- wb:id=u2 -->\n  - [ ] 普通二 <!-- wb:id=u3 -->\n';
  const parent=scanWorkbench(text,file).byId.get('p')!;
  expect(sortSubtasks(parent.children).map(row=>row.id)).toEqual(['u2','u1','u3','z1','d2','d1','x1']);
 });
 it('支持 Tab 缩进子任务补全 id、对齐搬运，代码块内不误切 span，同名清单插入锁定工作台节内',async()=>{
  const tabDoc=root+'### 工作\n- [ ] 父任务 <!-- wb:id=p1 -->\n\t- [ ] Tab子任务\n\t\t- [ ] Tab孙任务\n';
  let seq=0;
  expect(missingIdInsertions(tabDoc,()=>'x'+ ++seq)).toHaveLength(2);
  const fencedDoc=root+'### 工作\n- [ ] 带代码块任务 <!-- wb:id=f1 -->\n  ```ts\nconst a = 1;\n# 伪标题\n  ```\n- [ ] 下一个 <!-- wb:id=f2 -->\n';
  const parsedFence=scanWorkbench(fencedDoc,'Daily/2026-10-14.md');
  const span=taskSpan(fencedDoc,parsedFence.byId.get('f1')!);
  expect(span.text).toContain('# 伪标题');
  expect(span.text).not.toContain('下一个');
  expect(alignBlock('\t- [ ] 乙\n\t\t- [ ] 丙\n','  ')).toBe('  - [ ] 乙\n      - [ ] 丙\n');
  const multiSection='## 日记\n### 工作\n笔记内容\n\n## 工作台\n';
  const inserted=listSection(multiSection,'工作');
  expect(inserted.end).toBeGreaterThan(inserted.text.indexOf('## 工作台'));
  const day1='Daily/2026-10-13.md';
  const day2='Daily/2026-10-14.md';
  const f=fixture({
   [day1]:root+'### 工作\n- [ ] 宿主 <!-- wb:id=h1 -->\n',
   [day2]:root+'### 工作\n- [ ] [[已删除或重名笔记|关联目标]] <!-- wb:id=lnk -->\n',
  });
  await f.service.postpone(await f.row('lnk'),'2026-10-20');
  expect(f.files[day2]).toContain('[[已删除或重名笔记|关联目标]] <!-- wb:id=lnk --> ⏳ 2026-10-20');
  let tampered=false;
  const process=f.store.process;
  const mvHost=await f.row('h1');
  const mvRow=await f.row('lnk');
  f.store.process=async(path,transform)=>{
   if(path===day2)throw Error('disk-fail');
   const out=await process(path,transform);
   if(path===day1&&!tampered){tampered=true;f.files[day1]+='\n外部插入\n';}
   return out;
  };
  const caught=await f.service.moveToParent(mvRow,mvHost).catch((error:Error)=>error);
  expect(caught).toBeInstanceOf(Error);
  expect((caught as Error).message).toContain(day1);
  expect((caught as Error).message).toContain(day2);
  f.store.process=process;
 });
});

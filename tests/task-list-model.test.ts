import { expect, it } from 'vitest';
import { emptyTaskView } from '../src/task-view-settings';
import { scanWorkbench, type WorkbenchRecord } from '../src/workbench/parse';
import { boardColumns } from '../src/workbench/board-columns';
import { indexTasks, taskListModel } from '../src/workbench/task-list-model';
import { smartRows, splitStates, taskCounts, type SmartKind } from '../src/workbench/query';
import { taskKey } from '../src/workbench/long-term-goals';

const today='2026-12-15';
const searchText=(row:WorkbenchRecord)=>row.title;
const rows=()=>scanWorkbench([
 '## 工作台','### 工作',
 '- [x] 已归档 <!-- wb:id=done -->',
 '  - [ ] 当天 📅 2026-12-15 <!-- wb:id=today -->',
 '    - [/] 进行中 <!-- wb:id=doing -->',
 '- [ ] 逾期 📅 2026-12-13 <!-- wb:id=late -->',
 '- [ ] 普通 <!-- wb:id=plain -->'
].join('\n'),'Daily/'+today+'.md').items;

it('keeps open descendants of a completed parent exactly once in the smart tree',()=>{
 const scoped=rows();
 const model=taskListModel({scope:{scope:'smart',smart:'all'},scoped,today,view:emptyTaskView(),searchText});
 expect(model.shown.map(row=>row.id).sort()).toEqual(['late','plain','today']);
 expect(model.shown.find(row=>row.id==='today')?.children[0].id).toBe('doing');
 expect(model.split.done[0].id).toBe('done');
 expect(model.flat).toBe(false);
});

it('indexes projected rows by source and never overwrites a daily row with the same id',()=>{
 const daily=rows();
 const goal={...daily[1],path:'Goals/A.md',goalPath:'Goals/A.md'};
 const index=indexTasks(daily,[goal]);
 expect(index.rowIndex.get('late')).toBe(daily[1]);
 expect(index.rowByKey.get(taskKey(goal))).toBe(goal);
 expect(index.activeByList.get('工作')).toBe(4);
});

it('counts smart scopes identically to querying each scope including problems, children and goal projections',()=>{
 const daily=rows();
 const projected=rows().map(row=>({...row,path:'Goals/A.md',goalPath:'Goals/A.md'}));
 daily[0].problem='格式冲突';
 for(const include of [true,false]){
  const counts=taskCounts(daily,projected,include,today);
  for(const key of Object.keys(counts) as SmartKind[]){
   const roots=!include&&(key==='all'||key==='board')?daily:[...daily,...projected];
   expect(counts[key]).toEqual(splitStates(smartRows(roots,key,today)).active.length);
  }
 }
});

it('keeps projected cards in their own column and retains the defaults for new tasks',()=>{
 const daily=rows();
 const goal={...daily[1],id:'goal',path:'Goals/A.md',goalPath:'Goals/A.md'};
 const cols=boardColumns({group:'list',rows:[...daily,goal],lists:[{name:'工作'}],view:emptyTaskView(),
  today,now:new Date(2026,11,15),selectedList:'工作',scopeTab:'all',goalTitle:'目标',searchText});
 expect(cols.map(col=>col.key)).toEqual(['工作','__goals__']);
 expect(cols[0].rows.every(row=>!row.goalPath)).toBe(true);
 expect(cols[0].addDefaults).toMatchObject({list:'工作',state:'pending'});
 expect(cols[1].rows).toEqual([goal]);
});

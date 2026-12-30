import { expect, it } from 'vitest';
import { BOARD_GROUPS, emptyTaskView, normalizeTaskViews, type BoardDays, type BoardGroup } from '../src/task-view-settings';
import { boardColumns } from '../src/workbench/board-columns';
import { scanWorkbench, type WorkbenchRecord } from '../src/workbench/parse';
import { queryRecords } from '../src/workbench/query';

const today='2026-03-01';
const base=scanWorkbench('## 工作台\n### 工作\n- [ ] 任务 <!-- wb:id=base -->','Daily/2025-01-01.md').items[0];
const row=(id:string,fields:Partial<WorkbenchRecord>={}):WorkbenchRecord=>({...base,id,title:id,...fields});
function cards(rows:WorkbenchRecord[],boardDays?:BoardDays,group:BoardGroup='stage',text=''){
 const view=emptyTaskView();
 view.query={...view.query,boardDays,text};
 return boardColumns({rows,group,view,lists:[{name:'工作'}],today,now:new Date(2026,2,1),selectedList:'',scopeTab:'all',
  goalTitle:'目标',searchText:r=>r.title}).flatMap(col=>col.rows.map(item=>item.id)).sort();
}

it.each([[30,'2026-01-31','2026-01-30'],[90,'2025-12-02','2025-12-01'],[180,'2025-09-03','2025-09-02']] as const)('includes today in a %i day board window',(days,first,old)=>{
 const rows=[row('today',{path:today+'.md'}),row('first',{text:'任务 ➕ '+first}),row('old',{path:old+'.md'}),row('unknown',{path:'Goals/A.md'})];
 expect(cards(rows)).toHaveLength(4);
 for(const group of BOARD_GROUPS)expect(cards(rows,days,group)).toEqual(['first','today','unknown']);
});

it('retains actionable tasks and recent completions without bypassing other filters',()=>{
 const rows=[row('old'),row('late',{due:'2025-12-30'}),row('due',{due:'2026-03-08'}),row('later',{due:'2026-03-09'}),
  row('plan',{scheduled:today}),row('doing',{state:'doing'}),row('pin',{pinned:true}),row('star',{focused:true}),
  row('problem',{problem:'invalid'}),row('closed',{state:'done',due:'2025-01-01',completed:'2025-02-01',pinned:true}),
  row('done',{state:'done',completed:today}),row('parent',{children:[row('child',{depth:2,scheduled:'2026-03-07'})]})];
 expect(cards(rows,30)).toEqual(['child','doing','done','due','late','pin','plan','problem','star']);
 expect(cards(rows,30,'stage','plan')).toEqual(['plan']);
});

it('keeps board ranges local to the view and ignores unknown saved values and list queries',()=>{
 const stored=normalizeTaskViews({all:{query:{boardDays:90}},focus:{query:{boardDays:0}},other:{query:{boardDays:'30'}},legacy:{}});
 expect(stored.all.query.boardDays).toBe(90);
 for(const key of ['focus','other','legacy'])expect(stored[key].query).not.toHaveProperty('boardDays');
 expect(queryRecords([base],stored.all.query,today,r=>r.title)).toEqual([base]);
});

import { it, expect } from 'vitest';
import { DEFAULT_SPLIT, MAX_SPLIT, MIN_SPLIT, clampSplit, defaultLayout, normalizeLayout } from '../src/workbench/layout';

it('默认布局为双栏、42% 分栏、按状态分组看板',()=>{
 const layout=defaultLayout();
 expect(layout).toEqual({mode:'dual',splitRatio:DEFAULT_SPLIT,boardGroup:'stage'});
});

it('分栏比例夹取、取整与无效值回退',()=>{
 expect(clampSplit(10)).toBe(MIN_SPLIT);
 expect(clampSplit(90)).toBe(MAX_SPLIT);
 expect(clampSplit(48.26)).toBe(48.3);
 expect(clampSplit(Number.NaN)).toBe(DEFAULT_SPLIT);
});

it('规范化：保留合法两栏布局、夹取比例、校验看板分组',()=>{
 expect(normalizeLayout({mode:'tasks',splitRatio:55,boardGroup:'priority'})).toEqual({mode:'tasks',splitRatio:55,boardGroup:'priority'});
 expect(normalizeLayout({mode:'records',splitRatio:5,boardGroup:'list'})).toEqual({mode:'records',splitRatio:MIN_SPLIT,boardGroup:'list'});
 expect(normalizeLayout({mode:'dual',splitRatio:'bad',boardGroup:'unknown'})).toEqual({mode:'dual',splitRatio:DEFAULT_SPLIT,boardGroup:'stage'});
});

it('规范化：兼容旧版多屏树结构，单屏记录/任务平滑迁移，其余回退双栏',()=>{
 expect(normalizeLayout(undefined)).toEqual(defaultLayout());
 expect(normalizeLayout({tree:{t:'pane',id:'p1',mod:'records'}})).toEqual({mode:'records',splitRatio:DEFAULT_SPLIT,boardGroup:'stage'});
 expect(normalizeLayout({tree:{t:'pane',id:'p1',mod:'tasks'}})).toEqual({mode:'tasks',splitRatio:DEFAULT_SPLIT,boardGroup:'stage'});
 expect(normalizeLayout({tree:{t:'split',dir:'row',size:'50%',a:{t:'pane',id:'a',mod:'records'},b:{t:'pane',id:'b',mod:'tasks'}},preset:'write'})).toEqual({mode:'dual',splitRatio:DEFAULT_SPLIT,boardGroup:'stage'});
 expect(normalizeLayout({tree:{t:'pane',id:'p1',mod:'course'}})).toEqual(defaultLayout());
});

it('记录侧栏折叠标记仅在为 true 时保留，默认与 false 均省略',()=>{
 expect(normalizeLayout({mode:'records',splitRatio:42,boardGroup:'stage',recordsRailCollapsed:true})).toEqual({mode:'records',splitRatio:42,boardGroup:'stage',recordsRailCollapsed:true});
 expect(normalizeLayout({mode:'records',splitRatio:42,boardGroup:'stage',recordsRailCollapsed:false})).toEqual({mode:'records',splitRatio:42,boardGroup:'stage'});
 expect(normalizeLayout({mode:'records',splitRatio:42,boardGroup:'stage',recordsRailCollapsed:'yes'})).toEqual({mode:'records',splitRatio:42,boardGroup:'stage'});
});
it('全部任务包含目标任务开关仅在为 true 时保留，默认与 false 均省略',()=>{
 expect(normalizeLayout({mode:'tasks',splitRatio:42,boardGroup:'stage',includeGoalTasks:true})).toEqual({mode:'tasks',splitRatio:42,boardGroup:'stage',includeGoalTasks:true});
 expect(normalizeLayout({mode:'tasks',splitRatio:42,boardGroup:'stage',includeGoalTasks:false})).toEqual({mode:'tasks',splitRatio:42,boardGroup:'stage'});
 expect(normalizeLayout({mode:'tasks',splitRatio:42,boardGroup:'stage',includeGoalTasks:'yes'})).toEqual({mode:'tasks',splitRatio:42,boardGroup:'stage'});
});
it('目标快捷栏折叠标记仅在为 true 时保留，默认与 false 均省略',()=>{
 expect(normalizeLayout({mode:'dual',splitRatio:42,boardGroup:'stage',goalShortcutsCollapsed:true})).toEqual({mode:'dual',splitRatio:42,boardGroup:'stage',goalShortcutsCollapsed:true});
 expect(normalizeLayout({mode:'dual',splitRatio:42,boardGroup:'stage',goalShortcutsCollapsed:false})).toEqual({mode:'dual',splitRatio:42,boardGroup:'stage'});
 expect(normalizeLayout({mode:'dual',splitRatio:42,boardGroup:'stage',goalShortcutsCollapsed:'yes'})).toEqual({mode:'dual',splitRatio:42,boardGroup:'stage'});
});

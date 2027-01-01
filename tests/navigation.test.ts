import {expect,it} from 'vitest';
import {findNavigation,navigationPrefs,NAV_ITEMS} from '../src/navigation';
import {applyViewState,defaultSettings,sharedSettingsSnapshot,viewStateSnapshot} from '../src/settings';

it('功能词和多个关键词支持中英文查找',()=>{
 expect(findNavigation('  打卡 ').map(item=>item.id)).toEqual(['checkin']);
 expect(findNavigation('周报')[0].id).toBe('weekly');
 expect(findNavigation('月度回望')[0].id).toBe('monthly');
 expect(findNavigation('年度回望')[0].id).toBe('yearly');
 expect(findNavigation('monthly')[0].id).toBe('monthly');
 expect(findNavigation('yearly')[0].id).toBe('yearly');
 expect(findNavigation('跟读')[0].id).toBe('sidebar');
 expect(findNavigation('快捷键')[0].id).toBe('shortcuts');
 expect(findNavigation('  WeEKly  复盘 ')[0].id).toBe('weekly');
 expect(NAV_ITEMS).toHaveLength(16);
 expect(findNavigation('无此功能')).toEqual([]);
 expect(findNavigation('')).toEqual(NAV_ITEMS);
 expect(new Set(NAV_ITEMS.map(item=>item.id)).size).toBe(NAV_ITEMS.length);
});
it('固定和最近使用去重、限量，忽略退役功能，允许取消全部固定',()=>{
 expect(navigationPrefs(null)).toEqual({pins:[],recent:[]});
 expect(navigationPrefs({pins:[],recent:null})).toEqual({pins:[],recent:[]});
 expect(navigationPrefs({pins:['retired','vault','vault','history','daily'],recent:[7,'random','studio','random','board','goals']})).toEqual({pins:['vault','history'],recent:['random','studio','board']});
});
it('常用功能只随设备视图保存，重新读取会过滤非法数据',()=>{
 const settings=defaultSettings();
 applyViewState(settings,{navigation:{pins:['weekly','fake'],recent:['daily']}});
 expect(sharedSettingsSnapshot(settings)).not.toHaveProperty('navigation');
 const restored=defaultSettings();
 applyViewState(restored,viewStateSnapshot(settings));
 expect(restored.navigation).toEqual({pins:['weekly'],recent:['daily']});
});

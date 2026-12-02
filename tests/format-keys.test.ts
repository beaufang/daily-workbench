import { describe, expect, it } from 'vitest';
import { EDITOR_FORMATS, effectiveFormatKeys, matchesHotkey } from '../src/format-keys';

describe('生效格式键',()=>{
 const defaults=EDITOR_FORMATS[0].defaults;
 it('优先用户改绑；显式清空不回退',()=>{
  const custom=[{modifiers:['Alt'],key:'Q'}];const app={hotkeyManager:{getHotkeys:()=>custom,getDefaultHotkeys:()=>defaults}};
  expect(effectiveFormatKeys(app,'editor:toggle-bold',defaults)).toEqual(custom);
  app.hotkeyManager.getHotkeys=()=>[];expect(effectiveFormatKeys(app,'editor:toggle-bold',defaults)).toEqual([]);
 });
 it('取不到自定义时使用当前 app 默认键；读取失败使用稳定默认',()=>{
  expect(effectiveFormatKeys({hotkeyManager:{getHotkeys:()=>undefined,getDefaultHotkeys:()=>[]}},'id',defaults)).toEqual([]);
  expect(effectiveFormatKeys({hotkeyManager:{getHotkeys:()=>{throw Error('unavailable');}}},'id',defaults)).toEqual(defaults);
  expect(effectiveFormatKeys({},'id',defaults)).toEqual(defaults);
  expect(effectiveFormatKeys({hotkeyManager:{getHotkeys:()=>[{key:'B',modifiers:['Unknown']}]}},'id',defaults)).toEqual(defaults);
 });
 it('Mod 按平台映射，修饰键必须完全一致',()=>{
  const event={key:'b',ctrlKey:true,metaKey:false,altKey:false,shiftKey:false};const key=defaults[0];
  expect(matchesHotkey(event,key,false)).toBe(true);expect(matchesHotkey(event,key,true)).toBe(false);
  expect(matchesHotkey({...event,ctrlKey:false,metaKey:true},key,true)).toBe(true);
  expect(matchesHotkey({...event,shiftKey:true},key,false)).toBe(false);
 });
});

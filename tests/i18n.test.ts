import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
vi.mock('obsidian',()=>({Menu:{},Notice:{},Platform:{isMacOS:false},setIcon:()=>{}}));
import { MESSAGES, resolveLocale } from '../src/i18n';
import { shortcutGroups } from '../src/shortcut-help';

function walkTs(dir:string):string[]{
 const out:string[]=[];
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const full=path.join(dir,entry.name);
  if(entry.isDirectory())out.push(...walkTs(full));
  else if(entry.name.endsWith('.ts'))out.push(full);
 }
 return out;
}

function placeholders(text:string):string[]{
 return [...new Set([...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(match=>match[1]))].sort();
}

describe('i18n parity and coverage',()=>{
 it('zh 与 en 键集合完全一致且无空值',()=>{
  const zhKeys=Object.keys(MESSAGES.zh).sort();
  const enKeys=Object.keys(MESSAGES.en).sort();
  expect(enKeys).toEqual(zhKeys);
  for(const key of zhKeys){
   const k=key as keyof typeof MESSAGES.zh;
   expect(MESSAGES.zh[k].trim().length,key+' zh').toBeGreaterThan(0);
   expect(MESSAGES.en[k].trim().length,key+' en').toBeGreaterThan(0);
  }
 });

 it('zh 与 en 占位符集合一一对应',()=>{
  for(const key of Object.keys(MESSAGES.zh) as (keyof typeof MESSAGES.zh & string)[]){
   expect(placeholders(MESSAGES.en[key]),key).toEqual(placeholders(MESSAGES.zh[key]));
  }
 });

 it('en 文案与快捷键帮助不含中文字符',()=>{
  const cjk=/[\u4e00-\u9fff]/;
  for(const [key,value] of Object.entries(MESSAGES.en) as [string,string][]){
   expect(cjk.test(value),key+': '+value).toBe(false);
  }
  for(const group of shortcutGroups('en')){
   expect(cjk.test(group.title),group.title).toBe(false);
   for(const row of group.rows){
    expect(cjk.test(row.action),row.action).toBe(false);
    for(const combo of row.chords){
     for(const part of combo)expect(cjk.test(part),part).toBe(false);
    }
   }
  }
 });

 it('MESSAGES 中的每个键都在 src/ 中有引用（零死键）',()=>{
  const i18nFile=path.resolve(process.cwd(),'src/i18n.ts');
  const srcText=walkTs(path.resolve(process.cwd(),'src'))
   .filter(file=>path.resolve(file)!==i18nFile)
   .map(file=>fs.readFileSync(file,'utf8'))
   .join('\n');
  const unused=Object.keys(MESSAGES.zh).filter(key=>!new RegExp('[\'"`]'+key+'[\'"`]').test(srcText));
  expect(unused).toEqual([]);
 });

 it('resolveLocale 正确映射中文与英文宿主语言',()=>{
  expect(resolveLocale('en')).toBe('en');
  expect(resolveLocale('en-US')).toBe('en');
  expect(resolveLocale('en-GB')).toBe('en');
  expect(resolveLocale('fr')).toBe('en');
  expect(resolveLocale('zh-CN')).toBe('zh');
  expect(resolveLocale('zh')).toBe('zh');
 });
});

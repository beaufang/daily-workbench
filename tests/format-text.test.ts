import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatText, type TextFormat } from '../src/format-text';

const formats:Record<string,TextFormat>={
 'editor:toggle-bold':{kind:'wrap',marker:'**'},'editor:toggle-italics':{kind:'wrap',marker:'*'},
 'editor:toggle-strikethrough':{kind:'wrap',marker:'~~'},'editor:toggle-highlight':{kind:'wrap',marker:'=='},
 'editor:toggle-code':{kind:'wrap',marker:'`'},'editor:insert-link':{kind:'link'}
};
const cases:{id:string;scenario:string;text:string;anchor:number;head:number;expected:string;selection:{anchor:number;head:number}[]}[]=JSON.parse(readFileSync(new URL('./fixtures/record-format.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
describe('Obsidian 1.14.5 实机格式化矩阵',()=>{
 for(const row of cases)it(row.id+' '+row.scenario,()=>{
  expect(formatText(row.text,{anchor:row.anchor,head:row.head},formats[row.id])).toEqual({text:row.expected,selection:row.selection[0]});
 });
});

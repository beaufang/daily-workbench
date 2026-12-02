import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error
import { applyCommentPlan, commentPlan, javascriptComments, cssComments } from '../scripts/comments.mjs';

const temporary: string[] = [];
const fixture = () => { const root = mkdtempSync(join(tmpdir(), 'home-comments-')); temporary.push(root); for (const dir of ['src','tests','styles','scripts','qa/archive']) mkdirSync(join(root,dir),{recursive:true}); return root; };
afterEach(() => { for (const root of temporary.splice(0)) { if (!resolve(root).startsWith(resolve(tmpdir()) + sep)) throw Error('Unsafe temporary path'); rmSync(root,{recursive:true,force:true}); } });

describe('注释清单与转换', () => {
  it('覆盖行中与模板插值的注释，保留字符串、模板文本和正则', () => {
    const source = 'const a=1; /* inline */ const u="https://example.test"; const r=/https?:\\/\\//; const t=`/* text */ ${1 /* expression */}`; // tail\n';
    const ranges: {start:number;end:number}[] = javascriptComments(source);
    expect(ranges.map(range=>source.slice(range.start,range.end))).toEqual(['/* inline */','/* expression */','// tail']);
    const css = '.x{content:"/* string */";background:url(https://example.test/a/*x);}/* real */';
    expect(cssComments(css).map((range:{start:number;end:number})=>css.slice(range.start,range.end))).toEqual(['/* real */']);
  });
  it('归档与 PowerShell 均纳入清单，转换保留可执行行为且再次执行零变化', () => {
    const root = fixture();
    const js = join(root,'qa/archive/one.js');
    writeFileSync(js,'const x=1/* inline */+2; globalThis.value=x; // tail\n');
    writeFileSync(join(root,'qa/one.ps1'),'#requires -Version 7.3\n$value="<# string #>" # comment\n');
    writeFileSync(join(root,'src/one.ts'),'// @ts-expect-error\nconst x:number="text"; /* trailing */\n');
    const plan = commentPlan(root);
    expect(plan.files.map((file:{path:string})=>file.path)).toContain('qa/archive/one.js');
    expect(applyCommentPlan(plan,root)).toBe(3);
    const value = new Function(readFileSync(js,'utf8')+'; return x;')();
    expect(value).toBe(3);
    expect(readFileSync(join(root,'qa/one.ps1'),'utf8')).toContain('#requires -Version 7.3');
    expect(readFileSync(join(root,'src/one.ts'),'utf8')).toContain('// @ts-expect-error');
    expect(commentPlan(root).files.every((file:{edits:unknown[]})=>file.edits.length===0)).toBe(true);
    expect(applyCommentPlan(commentPlan(root),root)).toBe(0);
  },30000);
  it('移除 CSS 注释时保持复合选择器与后代选择器的区别', () => {
    const root=fixture(),file=join(root,'styles/one.css');
    writeFileSync(file,'.a/**/.b{color:red}.c /* spacer */ .d{color:blue}');
    applyCommentPlan(commentPlan(root),root);
    const result=readFileSync(file,'utf8');
    expect(result).toContain('.a.b{');
    expect(result).toContain('.c  .d{');
  });
  it.each(['"', "'"])('CSS URL 内的 %s 字符串保留括号与注释字样', quote => {
    const root=fixture(),file=join(root,'styles/one.css');
    const css='.x{background:url('+quote+'a)/*not-comment*/'+quote+')}';
    writeFileSync(file,css+'/* real */');
    expect(cssComments(css)).toEqual([]);
    expect(applyCommentPlan(commentPlan(root),root)).toBe(1);
    expect(readFileSync(file,'utf8')).toBe(css);
    expect(applyCommentPlan(commentPlan(root),root)).toBe(0);
  });
  it('拒绝过期偏移和篡改计划，在写任何文件前发现变化', () => {
    const root=fixture(), one=join(root,'src/one.ts'), two=join(root,'src/two.ts');
    writeFileSync(one,'/* one */ const one=1;'); writeFileSync(two,'/* two */ const two=2;');
    const plan=commentPlan(root);
    writeFileSync(two,'const prefix=0; /* two */ const two=2;');
    expect(()=>applyCommentPlan(plan,root)).toThrow('重新生成计划');
    expect(readFileSync(one,'utf8')).toBe('/* one */ const one=1;');
    const changed=commentPlan(root);changed.files[0].edits[0].end=999;
    expect(()=>applyCommentPlan(changed,root)).toThrow('重新生成计划');
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
// @ts-expect-error
import { sourceModuleFiles } from '../scripts/source-files.mjs';

const root = join(__dirname, '..');
const qa = join(root, 'qa');
const contract = JSON.parse(readFileSync(join(qa, 'contract.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(qa, 'journeys.json'), 'utf8'));
const scripts:string[] = manifest.scripts.filter((entry:{kind:string})=>entry.kind!=='retired').map((entry:{file:string})=>entry.file);
const read = (path:string) => readFileSync(path, 'utf8');
const source = (sourceModuleFiles(join(root,'src')) as string[]).map(read).join('\n');
const styles = read(join(root,'styles.css'));
const declares = (text:string,name:string) => new RegExp(`(^|[^A-Za-z0-9_-])${name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}([^A-Za-z0-9_-]|$)`).test(text);

function references(text:string) {
  const selectors = new Set<string>(); const members = new Set<string>();
  const file = ts.createSourceFile('qa.js',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const visit = (node:ts.Node) => {
    if (ts.isStringLiteralLike(node)||ts.isTemplateHead(node)||ts.isTemplateMiddle(node)||ts.isTemplateTail(node)) {
      for (const token of node.text.matchAll(/(?<!data-)\bwb-[a-z0-9]+(?:-[a-z0-9]+)*/g)) {
        if (!node.text.endsWith(token[0]+'-')) selectors.add(token[0]);
      }
    }
    if (ts.isPropertyAccessExpression(node)&&ts.isIdentifier(node.expression)&&node.expression.text==='view') members.add(node.name.text);
    ts.forEachChild(node,visit);
  };
  visit(file); return {selectors:[...selectors],members:[...members]};
}

describe('QA 契约', () => {
  it('活跃脚本只使用现役选择器或该脚本明确登记的缺席断言', () => {
    const known = new Set([...contract.selectors,...contract.styleOnlySelectors]);
    const missing:string[] = [];
    for (const name of scripts) {
      const absent = contract.absentSelectors?.[name]||[];
      for (const token of references(read(join(qa,name))).selectors) if (!known.has(token)&&!absent.includes(token)) missing.push(`${token} @ ${name}`);
    }
    expect(missing.sort()).toEqual([]);
  });
  it('活跃脚本不能使用退役视图成员', () => {
    const known = new Set([...contract.members,...contract.qaOwnedMembers]);
    const missing:string[] = [];
    for (const name of scripts) for (const token of references(read(join(qa,name))).members) if (!known.has(token)) missing.push(`${token} @ ${name}`);
    expect(missing.sort()).toEqual([]);
  });
  it('现役选择器必须在实现或样式里存在', () => {
    expect(contract.selectors.filter((name:string)=>!declares(source,name))).toEqual([]);
    expect(contract.styleOnlySelectors.filter((name:string)=>!declares(styles.replaceAll('--wb-','wb-'),name))).toEqual([]);
  });
  it('登记成员确实属于 HomeView，不能用其他类的同名词掩盖缺失', () => {
    const entry = join(root,'src','home-view.tsx');
    const config = ts.readConfigFile(join(root,'tsconfig.json'),ts.sys.readFile).config;
    const program = ts.createProgram([entry],ts.convertCompilerOptionsFromJson(config.compilerOptions,root).options);
    const checker = program.getTypeChecker();
    const home = program.getSourceFile(entry)!.statements.find(node=>ts.isClassDeclaration(node)&&node.name?.text==='HomeView') as ts.ClassDeclaration;
    const members = new Set(checker.getTypeAtLocation(home).getProperties().map(symbol=>symbol.name));
    expect(contract.members.filter((name:string)=>!members.has(name))).toEqual([]);
  });
  it('退役脚本状态不向现役脚本提供豁免', () => {
    expect(contract.staleSelectors).toBeUndefined();
    expect(contract.retiredMembers).toBeUndefined();
    expect(contract.knownBrokenScripts).toBeUndefined();
    const names = new Set(scripts);
    for (const [name,tokens] of Object.entries(contract.absentSelectors||{})) {
      expect(names.has(name),name).toBe(true);
      for (const token of tokens as string[]) expect(references(read(join(qa,name))).selectors,`${token} @ ${name}`).toContain(token);
    }
  });
});

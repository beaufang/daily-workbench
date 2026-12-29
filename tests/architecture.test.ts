import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
// @ts-expect-error
import { sourceModuleFiles, sourceTreeFiles } from '../scripts/source-files.mjs';

const root = resolve(__dirname, '../src');
const options = ts.convertCompilerOptionsFromJson(
  ts.readConfigFile(resolve(root, '../tsconfig.json'), ts.sys.readFile).config.compilerOptions,
  resolve(root, '..'),
).options;

type Reference = { specifier: string; runtime: boolean };
type Edge = Reference & { target: string };

function withoutParentheses(node: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
}

function references(source: ts.SourceFile, checker: ts.TypeChecker): Reference[] {
  const result: Reference[] = [];
  const add = (node: ts.Expression | undefined, runtime: boolean) => {
    const specifier = node && withoutParentheses(node);
    if (specifier && ts.isStringLiteralLike(specifier)) {
      result.push({ specifier: specifier.text, runtime: runtime && !source.isDeclarationFile });
    }
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      const namedTypes = bindings && ts.isNamedImports(bindings) && bindings.elements.length > 0
        && bindings.elements.every(entry => entry.isTypeOnly);
      add(node.moduleSpecifier, !clause?.isTypeOnly && (!!clause?.name || !namedTypes));
    } else if (ts.isExportDeclaration(node)) {
      const clause = node.exportClause;
      const namedTypes = clause && ts.isNamedExports(clause) && clause.elements.length > 0
        && clause.elements.every(entry => entry.isTypeOnly);
      add(node.moduleSpecifier, !node.isTypeOnly && !namedTypes);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(node.moduleReference.expression, !node.isTypeOnly);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      if (ts.isStringLiteral(node.argument.literal)) add(node.argument.literal, false);
    } else if (ts.isCallExpression(node)) {
      const callee = withoutParentheses(node.expression);
      const loader = ts.isIdentifier(callee) && callee.text === 'require'
        && !checker.getSymbolAtLocation(callee)?.declarations?.some(declaration =>
          !declaration.getSourceFile().isDeclarationFile
          && !(ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient));
      if (callee.kind === ts.SyntaxKind.ImportKeyword || loader) {
        add(node.arguments[0], true);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return result;
}

function inspectModules(input: Map<string, string>) {
  const programOptions = { ...options, allowJs: true, lib: undefined, noResolve: true, noLib: true, types: [] };
  const readFile = (path: string) => input.get(resolve(path));
  const fileExists = (path: string) => input.has(resolve(path));
  const host: ts.CompilerHost = {
    ...ts.createCompilerHost(programOptions),
    readFile,
    fileExists,
    directoryExists: undefined,
    getDirectories: () => [],
    realpath: undefined,
    getSourceFile(path, version) {
      const text = readFile(path);
      return text === undefined ? undefined : ts.createSourceFile(path, text, version, true);
    },
  };
  const program = ts.createProgram([...input.keys()], programOptions, host);
  const checker = program.getTypeChecker();
  const imports = new Map(program.getSourceFiles().map(source => [resolve(source.fileName), references(source, checker)]));
  const graph = new Map<string, Edge[]>();
  for (const [path, refs] of imports) {
    const edges = refs.flatMap(reference => {
      const target = ts.resolveModuleName(reference.specifier, path, options, { fileExists, readFile }).resolvedModule;
      return target ? [{ ...reference, target: resolve(target.resolvedFileName) }] : [];
    });
    graph.set(path, edges);
  }
  return { imports, graph };
}

const sourcePaths: string[] = sourceModuleFiles(root);
const { graph } = inspectModules(new Map(sourcePaths.map(path => [path, readFileSync(path, 'utf8')])));

function reachable(start: string) {
  const seen = new Set([start]);
  for (const path of seen) {
    for (const { target } of graph.get(path) ?? []) seen.add(target);
  }
  return seen;
}

describe('架构不变量', () => {
  it('区分运行时引用与显式类型引用', () => {
    const text = [
      "import './side-effect';",
      "import { type One } from './import-type';",
      "import { type Two, value } from './mixed';",
      "export { type Three } from './export-type';",
      "export * from './re-export';",
      "type Deferred = import('./type-query').Deferred;",
      "const later = import(('./lazy'));",
      "declare const require: (name: string) => unknown;",
      "const cjs = (require)('./cjs');",
      "import legacy = require('./import-equals');",
      "const method = store.require('./not-a-module');",
      "function callback(require: (name: string) => string) { require('./shadowed'); }",
    ].join('\n');
    const path = join(root, 'references.ts');
    const { imports } = inspectModules(new Map([[path, text]]));
    expect(imports.get(path)).toEqual([
      { specifier: './side-effect', runtime: true },
      { specifier: './import-type', runtime: false },
      { specifier: './mixed', runtime: true },
      { specifier: './export-type', runtime: false },
      { specifier: './re-export', runtime: true },
      { specifier: './type-query', runtime: false },
      { specifier: './lazy', runtime: true },
      { specifier: './cjs', runtime: true },
      { specifier: './import-equals', runtime: true },
    ]);
  });

  it('模块解析限于交给检查器的生产源码', () => {
    const source = join(root, 'sample.ts');
    const included = join(root, 'included.ts');
    const { graph: checked } = inspectModules(new Map([
      [source, "import './included'; import './source'; import '../tests/architecture.test';"],
      [included, 'export {};'],
    ]));
    expect(checked.get(source)?.map(edge => edge.target)).toEqual([included]);
  });

  it('无扩展名导入能解析到 TSX，并检查组件的反向引用', () => {
    const source = join(root, 'sample.ts');
    const view = join(root, 'screen.tsx');
    const { graph: checked } = inspectModules(new Map([
      [source, "import './screen';"],
      [view, "import './sample'; export const Screen = () => <div/>;"],
    ]));
    expect(checked.get(source)?.map(edge => edge.target)).toEqual([view]);
    expect(checked.get(view)?.map(edge => edge.target)).toEqual([source]);
  });

  it('JavaScript 和模块扩展名参与可达性与循环检查', () => {
    const source = join(root, 'sample.ts');
    const bridge = join(root, 'bridge.js');
    const unreferenced = join(root, 'orphan.mjs');
    const legacy = join(root, 'legacy.cjs');
    const typed = join(root, 'typed.mts');
    const component = join(root, 'component.jsx');
    const { graph: checked } = inspectModules(new Map([
      [source, "import './bridge.js'; import './legacy.cjs'; import './typed.mts'; import './component.jsx';"],
      [bridge, "export * from './sample';"],
      [unreferenced, 'export {};'],
      [legacy, "module.exports = require('./bridge.js');"],
      [typed, "export { thing } from './component.jsx';"],
      [component, "export const thing = <div/>;"],
    ]));
    expect(checked.get(source)?.map(edge => edge.target)).toEqual([bridge, legacy, typed, component]);
    expect(checked.get(bridge)?.map(edge => edge.target)).toEqual([source]);
    expect(checked.get(unreferenced)).toEqual([]);
    expect(checked.get(legacy)?.map(edge => edge.target)).toEqual([bridge]);
    expect(checked.get(typed)?.map(edge => edge.target)).toEqual([component]);
  });

  it('源码遍历不跟随指向其他目录的根链接', () => {
    const directory = mkdtempSync(join(tmpdir(), 'workbench-source-'));
    const actual = join(directory, 'target');
    const file = join(actual, 'index.ts');
    const alias = join(directory, 'alias');
    mkdirSync(actual);
    writeFileSync(file, 'export {};');
    try {
      symlinkSync(actual, alias, process.platform === 'win32' ? 'junction' : 'dir');
      try {
        expect(() => sourceTreeFiles(alias)).toThrow('源码目录不能为链接');
        expect(() => sourceTreeFiles(directory)).toThrow('源码路径不能为链接');
      } finally {
        if (process.platform === 'win32') rmdirSync(alias);
        else unlinkSync(alias);
      }
    } finally {
      unlinkSync(file);
      rmdirSync(actual);
      rmdirSync(directory);
    }
  });

  it('运行时导入没有环，类型引用不引入运行时耦合', () => {
    const complete = new Set<string>();
    const visiting: string[] = [];
    const cycles: string[] = [];
    const visit = (path: string) => {
      const index = visiting.indexOf(path);
      if (index >= 0) {
        cycles.push([...visiting.slice(index), path].map(file => relative(root, file)).join(' → '));
        return;
      }
      if (complete.has(path)) return;
      visiting.push(path);
      for (const { target, runtime } of graph.get(path) ?? []) if (runtime) visit(target);
      visiting.pop();
      complete.add(path);
    };
    for (const path of graph.keys()) visit(path);
    expect(cycles).toEqual([]);
  });

  it('来源词汇与寿命原语保持独立，不反向依赖业务屏', () => {
    for (const path of ['source.ts', 'task-view-settings.ts', 'view/render-queue.ts', 'view/deferred-save.ts']) {
      expect(graph.get(join(root, path)), path).toEqual([]);
    }
  });

  it('设置模型的全部依赖不回到业务服务或任务查询，类型导入也不能接回依赖环', () => {
    const visited = reachable(join(root, 'settings.ts'));
    const forbidden = ['data-service.ts', 'capture-service.ts', 'workbench/query.ts', 'workbench/metadata.ts'];
    expect(forbidden.filter(path => visited.has(join(root, path)))).toEqual([]);
  });

  it('生产模块均可由插件入口到达', () => {
    const used = reachable(join(root, 'main.ts'));
    expect([...graph.keys()].filter(path => !used.has(path)).map(path => relative(root, path))).toEqual([]);
  });
});

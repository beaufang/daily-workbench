function key(node) {
  if (!node) return;
  const name = node.property ?? node.key;
  if (name?.type === 'Literal') return name.value;
  if (!node.computed) return name?.name;
}

function fixed(node) {
  if (node.type === 'ConditionalExpression') return fixed(node.consequent) && fixed(node.alternate);
  if (node.type === 'TemplateLiteral') return node.expressions.length === 0;
  return node.type === 'Literal' && typeof node.value === 'string';
}

function checkStyles(context) {
  function check(value, property) {
    if (value?.type !== 'ConditionalExpression' || !fixed(value) || String(property).startsWith('--')) return;
    context.report({ node: value, message: 'Use CSS classes to switch between fixed styles.' });
  }
  return {
    AssignmentExpression({ left, right }) {
      if (left.type !== 'MemberExpression' || key(left.object) !== 'style') return;
      const type = context.sourceCode.parserServices.getTypeAtLocation(left.object);
      if (type.getProperty('setProperty') || type.getProperty('cssText')) check(right, key(left));
    },
    CallExpression({ callee, arguments: args }) {
      if (callee.type !== 'MemberExpression') return;
      const method = key(callee);
      if (method === 'setProperty' && key(callee.object) === 'style') check(args[1], args[0]?.value);
      if (!['setCssProps', 'setCssStyles'].includes(method) || args[0]?.type !== 'ObjectExpression') return;
      for (const prop of args[0].properties) {
        if (prop.type === 'Property') check(prop.value, key(prop));
      }
    },
  };
}

function isPlugin(type) {
  const symbol = type.getSymbol();
  if (symbol?.name === 'Plugin' && symbol.declarations?.some(d =>
    /[\\/]obsidian[\\/]obsidian\.d\.ts$/.test(d.getSourceFile().fileName))) return true;
  return type.getBaseTypes()?.some(isPlugin) ?? false;
}

function checkDetach(context) {
  return {
    CallExpression(node) {
      if (key(node.callee) !== 'detachLeavesOfType') return;
      const ancestors = context.sourceCode.getAncestors(node);
      const fn = ancestors.findLast(parent => ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(parent.type));
      const method = fn?.parent;
      if (method?.type !== 'MethodDefinition' || key(method) !== 'onunload' || method.static) return;
      if (node.parent.type === 'ExpressionStatement' && node.parent.parent === fn.body) return;
      const cls = method.parent.parent;
      if (!isPlugin(context.sourceCode.parserServices.getTypeAtLocation(cls))) return;
      context.report({ node, message: 'Do not detach workspace leaves during plugin unload.' });
    },
  };
}

export default {
  rules: {
    'no-conditional-static-style': { create: checkStyles },
    'no-nested-detach': { create: checkDetach },
  },
};

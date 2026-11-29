// SPDX-License-Identifier: Apache-2.0
import { readFile, readdir } from 'node:fs/promises';
import { resolve, relative, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export function sourceViolations(source, name = 'input.ts') {
  const errors = [];
  const ast = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const specifier = node => {
    if (!ts.isStringLiteral(node) || !node.text.startsWith('.')) {
      errors.push('Only local relative runtime imports are allowed');
    }
  };
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) specifier(node.moduleSpecifier);
    }
    if (ts.isImportEqualsDeclaration(node)) errors.push('Import assignments are forbidden');
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) specifier(node.argument.literal);
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        if (node.arguments[0]) specifier(node.arguments[0]);
        else errors.push('Invalid dynamic import');
      }
      if (ts.isIdentifier(node.expression) && ['eval', 'require', 'Function'].includes(node.expression.text)) {
        errors.push('Dynamic code execution/CommonJS is forbidden');
      }
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Function') {
      errors.push('Dynamic code execution is forbidden');
    }
    if (node.kind === ts.SyntaxKind.AnyKeyword) errors.push('Explicit any is forbidden');
    ts.forEachChild(node, visit);
  }
  visit(ast);
  if (/@ts-(ignore|nocheck)\b/.test(source)) errors.push('Type checking cannot be disabled');
  return errors;
}

async function files(root) {
  const result = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = resolve(root, entry.name);
    if (entry.isDirectory()) result.push(...await files(path));
    else if (entry.name.endsWith('.ts')) result.push(path);
  }
  return result;
}

export async function checkPolicy(root) {
  const errors = [];
  for (const entry of await readdir(resolve(root, 'packages'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const directory = resolve(root, 'packages', entry.name);
    const manifest = JSON.parse(await readFile(resolve(directory, 'package.json'), 'utf8'));
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      if (Object.keys(manifest[field] ?? {}).length) errors.push(`${entry.name}: ${field} requires an approved architecture change`);
    }
    if (!manifest.private) errors.push(`${entry.name}: publication is not approved`);
    const sourceRoot = resolve(directory, 'src');
    for (const path of await files(sourceRoot)) {
      const source = await readFile(path, 'utf8');
      for (const issue of sourceViolations(source, path)) errors.push(`${relative(root, path)}: ${issue}`);
      const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
      function visit(node) {
        let spec;
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) spec = node.moduleSpecifier;
        if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) spec = node.arguments[0];
        if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) spec = node.argument.literal;
        if (spec && ts.isStringLiteral(spec) && spec.text.startsWith('.')) {
          const destination = resolve(dirname(path), spec.text);
          if (!destination.startsWith(sourceRoot + sep)) errors.push(`${relative(root, path)}: cross-package source imports require an ADR`);
          if (!spec.text.endsWith('.js')) errors.push(`${relative(root, path)}: imports must use an explicit .js extension`);
        }
        ts.forEachChild(node, visit);
      }
      visit(ast);
    }
  }
  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const errors = await checkPolicy(root);
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  else console.log('Policy passed: private packages, no runtime dependencies, no cross-package source imports, no explicit any.');
}

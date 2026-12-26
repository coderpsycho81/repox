import ts from 'typescript';
import type { EdgeKind, ExportedSymbol, Language, LanguageAdapter, ParsedImport, ParsedModule } from '../schema.js';

const SCRIPT_KINDS: Record<string, [ts.ScriptKind, Language]> = {
  ts: [ts.ScriptKind.TS, 'typescript'],
  mts: [ts.ScriptKind.TS, 'typescript'],
  cts: [ts.ScriptKind.TS, 'typescript'],
  tsx: [ts.ScriptKind.TSX, 'typescript'],
  js: [ts.ScriptKind.JSX, 'javascript'],
  mjs: [ts.ScriptKind.JS, 'javascript'],
  cjs: [ts.ScriptKind.JS, 'javascript'],
  jsx: [ts.ScriptKind.JSX, 'javascript'],
};

const kindOf = (path: string) => SCRIPT_KINDS[path.slice(path.lastIndexOf('.') + 1)];

const isExported = (node: ts.Node): boolean =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false);

const isDefault = (node: ts.Node): boolean =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) ?? false);

function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : bindingNames(element.name)));
}

/** Matches `process.env` and `import.meta.env`. */
function isEnvObject(node: ts.Expression): boolean {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'env') return false;
  if (ts.isIdentifier(node.expression)) return node.expression.text === 'process';
  return ts.isMetaProperty(node.expression) && node.expression.keywordToken === ts.SyntaxKind.ImportKeyword;
}

export const ecmascriptAdapter: LanguageAdapter = {
  language: (path) => kindOf(path)?.[1] ?? null,

  parse(path, text): ParsedModule {
    const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, kindOf(path)![0]);
    const imports: ParsedImport[] = [];
    const exports: ExportedSymbol[] = [];
    const env: ParsedModule['env'] = [];
    const lineAt = (node: ts.Node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
    const addExport = (name: string, node: ts.Node) => exports.push({ name, line: lineAt(node) });

    const readImport = (node: ts.ImportDeclaration) => {
      if (!ts.isStringLiteral(node.moduleSpecifier)) return;
      const clause = node.importClause;
      const names: string[] = [];
      let kind: EdgeKind = 'static';
      if (clause) {
        const bindings = clause.namedBindings;
        if (clause.name) names.push('default');
        if (bindings && ts.isNamespaceImport(bindings)) names.push('*');
        const named = bindings && ts.isNamedImports(bindings) ? [...bindings.elements] : [];
        names.push(...named.map((element) => (element.propertyName ?? element.name).text));
        const onlyTypes = named.length > 0 && names.length === named.length && named.every((element) => element.isTypeOnly);
        if (clause.isTypeOnly || onlyTypes) kind = 'type';
      }
      imports.push({ specifier: node.moduleSpecifier.text, line: lineAt(node), kind, names });
    };

    const readExport = (node: ts.ExportDeclaration) => {
      const clause = node.exportClause;
      const pairs: [string, string][] = !clause
        ? [['*', '*']]
        : ts.isNamespaceExport(clause)
          ? [['*', clause.name.text]]
          : clause.elements.map((element) => [(element.propertyName ?? element.name).text, element.name.text]);
      for (const [, exposed] of pairs) if (exposed !== '*') addExport(exposed, node);
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        imports.push({
          specifier: node.moduleSpecifier.text,
          line: lineAt(node),
          kind: node.isTypeOnly ? 'type' : 'reexport',
          names: pairs.map(([imported]) => imported),
          reexports: pairs,
        });
      }
    };

    const readCall = (node: ts.CallExpression) => {
      const argument = node.arguments[0];
      if (!argument || !ts.isStringLiteralLike(argument)) return;
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        imports.push({ specifier: argument.text, line: lineAt(node), kind: 'dynamic', names: ['*'] });
      } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        imports.push({ specifier: argument.text, line: lineAt(node), kind: 'require', names: ['*'] });
      }
    };

    for (const statement of file.statements) {
      if (ts.isExportAssignment(statement)) addExport(statement.isExportEquals ? '*' : 'default', statement);
      else if (isExported(statement)) {
        if (isDefault(statement)) addExport('default', statement);
        else if (ts.isVariableStatement(statement)) {
          for (const declaration of statement.declarationList.declarations) {
            for (const name of bindingNames(declaration.name)) addExport(name, declaration);
          }
        } else if ('name' in statement && statement.name && ts.isIdentifier(statement.name as ts.Node)) {
          addExport((statement.name as ts.Identifier).text, statement);
        }
      }
    }

    // An explicit stack: generated files can nest deeper than the call stack allows.
    const stack: ts.Node[] = [file];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (ts.isImportDeclaration(node)) readImport(node);
      else if (ts.isExportDeclaration(node)) readExport(node);
      else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
        const target = node.moduleReference.expression;
        if (ts.isStringLiteral(target)) {
          imports.push({ specifier: target.text, line: lineAt(node), kind: node.isTypeOnly ? 'type' : 'require', names: ['*'] });
        }
      } else if (ts.isCallExpression(node)) readCall(node);
      else if (ts.isPropertyAccessExpression(node) && isEnvObject(node.expression)) {
        env.push({ name: node.name.text, line: lineAt(node) });
      } else if (ts.isElementAccessExpression(node) && isEnvObject(node.expression) && ts.isStringLiteralLike(node.argumentExpression)) {
        env.push({ name: node.argumentExpression.text, line: lineAt(node) });
      }
      ts.forEachChild(node, (child) => void stack.push(child));
    }

    imports.sort((a, b) => a.line - b.line);
    env.sort((a, b) => a.line - b.line);
    return { imports, exports, env, entryLine: text.startsWith('#!') ? 1 : null };
  },
};

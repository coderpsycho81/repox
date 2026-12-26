import { ecmascriptAdapter, globToRegExp, joinPath, maskPython, pythonAdapter } from '@repox/core';
import { describe, expect, it } from 'vitest';

describe('ECMAScript adapter', () => {
  const parse = (text: string) => ecmascriptAdapter.parse('a.ts', text);

  it('classifies every import form', () => {
    const { imports } = parse([
      "import a, { b as c } from './1';", "import * as d from './2';", "import type { E } from './3';", "import { type F } from './4';",
      "export { g as h } from './5';", "export * from './6';", "const i = import('./7');", "const j = require('./8');", "import './9';",
    ].join('\n'));
    expect(imports.map(({ specifier, kind, names, line }) => [specifier, kind, names, line])).toEqual([
      ['./1', 'static', ['default', 'b'], 1], ['./2', 'static', ['*'], 2], ['./3', 'type', ['E'], 3], ['./4', 'type', ['F'], 4],
      ['./5', 'reexport', ['g'], 5], ['./6', 'reexport', ['*'], 6], ['./7', 'dynamic', ['*'], 7], ['./8', 'require', ['*'], 8], ['./9', 'static', [], 9],
    ]);
    expect(imports[4]!.reexports).toEqual([['g', 'h']]);
  });

  it('ignores imports inside strings and comments', () => {
    expect(parse("// import x from './no'\nconst s = \"import y from './no'\";").imports).toEqual([]);
  });

  it('lists exports and environment reads', () => {
    const { exports, env } = parse("export const { a, b: [c] } = x;\nexport default class {}\nexport interface D {}\nprocess.env.ONE; process.env['TWO']; import.meta.env.THREE;");
    expect(exports.map((item) => item.name)).toEqual(['a', 'c', 'default', 'D']);
    expect(env.map((item) => item.name).sort()).toEqual(['ONE', 'THREE', 'TWO']);
  });

  it('survives input that does not parse', () => {
    expect(() => parse('import {{{ from "x\nexport ((')).not.toThrow();
  });

  it('handles very deep nesting', () => {
    expect(() => parse(`x${'.a()'.repeat(3000)}`)).not.toThrow();
  });
});

describe('Python adapter', () => {
  const parse = (text: string) => pythonAdapter.parse('a.py', text);

  it('reads multi-line, relative and conditional imports', () => {
    const { imports } = parse('import os, a.b as c\nfrom ..pkg import (\n  one,  # note\n  two as three,\n)\nif TYPE_CHECKING:\n    from .t import T\ndef f():\n    import lazy\n');
    expect(imports.map(({ specifier, level, kind, names, line }) => [specifier, level, kind, names, line])).toEqual([
      ['os', 0, 'static', ['*'], 1], ['a.b', 0, 'static', ['*'], 1], ['pkg', 2, 'static', ['one', 'two'], 2], ['t', 1, 'type', ['T'], 7], ['lazy', 0, 'dynamic', ['*'], 9],
    ]);
  });

  it('keeps offsets when masking and ignores text in literals', () => {
    const text = 'x = """\nimport no\n"""\ny = "a\\"b" # import no\nimport yes\n';
    expect(maskPython(text)).toHaveLength(text.length);
    expect(parse(text).imports.map((item) => item.specifier)).toEqual(['yes']);
  });

  it('finds environment reads outside comments', () => {
    expect(parse('os.environ["A"]\nos.getenv("B", 1)\nos.environ.get(\'C\')\n# os.getenv("D")\n').env).toEqual([{ name: 'A', line: 1 }, { name: 'B', line: 2 }, { name: 'C', line: 3 }]);
  });
});

describe('paths and globs', () => {
  it('refuses to climb out of the root', () => {
    expect(joinPath('src/a', '../b')).toBe('src/b');
    expect(joinPath('src', '../../b')).toBeNull();
  });

  it('matches the documented subset', () => {
    expect(globToRegExp('src/**/*.ts').test('src/a.ts')).toBe(true);
    expect(globToRegExp('src/**/*.ts').test('src/a/b/c.ts')).toBe(true);
    expect(globToRegExp('src/*.ts').test('src/a/b.ts')).toBe(false);
    expect(globToRegExp('src/**').test('src/a/b.ts')).toBe(true);
    expect(globToRegExp('a.ts').test('abts')).toBe(false);
  });
});

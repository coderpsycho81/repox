import type { ExportedSymbol, LanguageAdapter, ParsedImport, ParsedModule } from '../schema.js';

/**
 * Blanks out comments and string contents while keeping every offset and newline,
 * so later passes can match statements without being fooled by literals.
 */
export function maskPython(text: string): string {
  const out = text.split('');
  const blank = (from: number, to: number) => {
    for (let i = from; i < to && i < out.length; i++) if (out[i] !== '\n') out[i] = ' ';
  };
  for (let i = 0; i < text.length; ) {
    const char = text[i]!;
    if (char === '#') {
      const end = text.indexOf('\n', i);
      const stop = end < 0 ? text.length : end;
      blank(i, stop);
      i = stop;
    } else if (char === '"' || char === "'") {
      const triple = text.startsWith(char.repeat(3), i);
      const quote = triple ? char.repeat(3) : char;
      let end = i + quote.length;
      // A backslash keeps the next character even in raw strings, so prefixes need no special case.
      while (end < text.length && !text.startsWith(quote, end)) {
        if (text[end] === '\\') end++;
        else if (!triple && text[end] === '\n') break;
        end++;
      }
      blank(i + quote.length, end);
      i = end + quote.length;
    } else i++;
  }
  return out.join('');
}

interface LogicalLine {
  text: string;
  line: number;
}

/** Joins bracketed and backslash-continued lines, and splits on semicolons. */
function logicalLines(masked: string): LogicalLine[] {
  const result: LogicalLine[] = [];
  let depth = 0;
  let current = '';
  let start = 1;
  let line = 1;
  const flush = (next: number) => {
    if (current.trim()) result.push({ text: current, line: start });
    current = '';
    start = next;
  };
  for (let i = 0; i < masked.length; i++) {
    const char = masked[i]!;
    if (char === '\n') {
      line++;
      if (depth > 0) current += ' ';
      else if (current.endsWith('\\')) current = `${current.slice(0, -1)} `;
      else flush(line);
      continue;
    }
    if ('([{'.includes(char)) depth++;
    else if (')]}'.includes(char)) depth = Math.max(0, depth - 1);
    if (char === ';' && depth === 0) flush(line);
    else current += char;
  }
  flush(line);
  return result;
}

const splitNames = (list: string): string[] =>
  list.replace(/[()]/g, ' ').split(',').map((item) => item.trim().split(/\s+as\s+/)[0]!.trim()).filter(Boolean);

export const pythonAdapter: LanguageAdapter = {
  language: (path) => (path.endsWith('.py') ? 'python' : null),

  parse(_path, text): ParsedModule {
    const masked = maskPython(text);
    const imports: ParsedImport[] = [];
    const exports: ExportedSymbol[] = [];
    let entryLine: number | null = text.startsWith('#!') ? 1 : null;
    let typeOnlyIndent: number | null = null;

    for (const { text: raw, line } of logicalLines(masked)) {
      const indent = raw.length - raw.trimStart().length;
      const statement = raw.trim();
      if (typeOnlyIndent !== null && indent <= typeOnlyIndent) typeOnlyIndent = null;
      if (/^if\s+(?:typing\.)?TYPE_CHECKING\s*:/.test(statement)) typeOnlyIndent = indent;
      const kind = typeOnlyIndent !== null ? 'type' : indent > 0 ? 'dynamic' : 'static';

      const from = /^from\s+(\.*)\s*([\w.]*)\s+import\s+(.+)$/.exec(statement);
      const plain = /^import\s+(.+)$/.exec(statement);
      if (from) {
        imports.push({ specifier: from[2]!, level: from[1]!.length, line, kind, names: splitNames(from[3]!) });
      } else if (plain) {
        for (const name of splitNames(plain[1]!)) imports.push({ specifier: name, level: 0, line, kind, names: ['*'] });
      }

      if (indent === 0) {
        const definition = /^(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/.exec(statement);
        const assignment = /^([A-Z][A-Z0-9_]*)\s*(?::[^=]+)?=(?!=)/.exec(statement);
        const name = definition?.[1] ?? assignment?.[1];
        if (name && !name.startsWith('_')) exports.push({ name, line });
        if (/^if\s+__name__\s*==/.test(statement)) entryLine ??= line;
      }
    }

    const env: ParsedModule['env'] = [];
    const access = /\b(?:os\.)?(?:environ\s*(?:\[|\.get\(|\.setdefault\()|getenv\()\s*["']([A-Za-z_]\w*)["']/g;
    for (const match of text.matchAll(access)) {
      // The masked copy keeps code and blanks literals, so this drops matches inside strings and comments.
      if (masked[match.index] !== text[match.index]) continue;
      env.push({ name: match[1]!, line: text.slice(0, match.index).split('\n').length });
    }
    return { imports, exports, env, entryLine };
  },
};

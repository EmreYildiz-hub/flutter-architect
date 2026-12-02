/**
 * Best-effort, dependency-free reading and surgical editing of Dart source.
 * Used for edits in user files (registrations, routes, annotations). When a
 * structure is not recognised the functions return undefined, and callers
 * report a manual step instead of guessing.
 */

export interface ConstructorParam {
  readonly name: string;
  /** Declared or field-derived type, e.g. "IProductService" or "String?". */
  readonly type: string | undefined;
  readonly named: boolean;
  readonly required: boolean;
}

export interface DartClass {
  readonly name: string;
  readonly abstract: boolean;
  readonly extendsType: string | undefined;
  readonly implementsTypes: readonly string[];
  readonly annotations: readonly string[];
  /** Index of the `class` line in the file's lines. */
  readonly line: number;
  /** Unnamed constructor parameters; undefined when none is declared (implicit default). */
  readonly params: readonly ConstructorParam[] | undefined;
}

const CLASS_RE =
  /^(?:(?:abstract|sealed|base|final|interface|mixin)\s+)*class\s+([A-Za-z_]\w*)(?:<[^{]*?>)?(?:\s+extends\s+([\w.<>, ?]+?))?(?:\s+with\s+[\w.<>, ?]+?)?(?:\s+implements\s+([\w.<>, ?]+?))?\s*\{/;

/** Index of the bracket that closes the one at `open` ((, [, {), skipping strings and comments. */
export function matchingBracket(source: string, open: number): number {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const stack: string[] = [];
  for (let i = open; i < source.length; i++) {
    const ch = source[i] as string;
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i = source.indexOf('\n', i);
      if (i < 0) {
        return -1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      i = source.indexOf('*/', i + 2) + 1;
      if (i <= 0) {
        return -1;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      const triple = source.startsWith(ch.repeat(3), i);
      const end = triple ? ch.repeat(3) : ch;
      let j = i + end.length;
      while (j < source.length && !source.startsWith(end, j)) {
        j += source[j] === '\\' ? 2 : 1;
      }
      i = j + end.length - 1;
      continue;
    }
    if (pairs[ch]) {
      stack.push(pairs[ch]);
    } else if (ch === ')' || ch === ']' || ch === '}') {
      if (stack.pop() !== ch) {
        return -1;
      }
      if (stack.length === 0) {
        return i;
      }
    }
  }
  return -1;
}

/** Splits a parameter or argument list at top-level commas. */
export function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if ('([{<'.includes(ch)) {
      depth++;
    } else if (')]}>'.includes(ch)) {
      depth--;
    }
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

function fieldType(body: string, field: string): string | undefined {
  const escaped = field.replace(/\$/g, '\\$');
  const match = new RegExp(`(?:final|late|var)?\\s*([A-Za-z_][\\w<>, ?]*?)\\s+${escaped}\\s*[;=]`).exec(body);
  const type = match?.[1]?.trim().replace(/^(final|late|static|const)\s+/, '');
  return type && type !== 'final' && type !== 'var' ? type : undefined;
}

function parseParam(raw: string, named: boolean, optionalGroup: boolean, body: string): ConstructorParam | undefined {
  let text = raw.replace(/\s*=.*$/s, '').replace(/^@\w+(\([^)]*\))?\s*/, '').trim();
  const required = named ? /^required\s/.test(text) : !optionalGroup;
  text = text.replace(/^required\s+/, '');
  if (/^super\./.test(text)) {
    return undefined;
  }
  const thisMatch = /^this\.(\w+)$/.exec(text);
  if (thisMatch) {
    const field = thisMatch[1] as string;
    return { name: field.replace(/^_/, ''), type: fieldType(body, field), named, required };
  }
  const typed = /^(.+?)\s+(\w+)$/.exec(text);
  if (typed) {
    return { name: typed[2] as string, type: (typed[1] as string).trim(), named, required };
  }
  return { name: text, type: undefined, named, required };
}

function parseParams(list: string, body: string): ConstructorParam[] {
  const params: ConstructorParam[] = [];
  const groupStart = list.search(/[{[]/);
  const positional = groupStart < 0 ? list : list.slice(0, groupStart);
  for (const p of splitTopLevel(positional)) {
    const param = parseParam(p, false, false, body);
    if (param) {
      params.push(param);
    }
  }
  if (groupStart >= 0) {
    const named = list[groupStart] === '{';
    const inner = list.slice(groupStart + 1, list.lastIndexOf(named ? '}' : ']'));
    for (const p of splitTopLevel(inner)) {
      const param = parseParam(p, named, !named, body);
      if (param) {
        params.push(param);
      }
    }
  }
  return params;
}

/** Top-level classes of a Dart file with their unnamed constructor. */
export function parseClasses(input: string): DartClass[] {
  const source = input.replace(/\r\n/g, '\n');
  const lines = source.split(/\r?\n/);
  const classes: DartClass[] = [];
  let offset = 0;
  lines.forEach((line, index) => {
    const lineStart = offset;
    offset += line.length + 1;
    const match = CLASS_RE.exec(line);
    if (!match || /^\s/.test(line)) {
      return;
    }
    const name = match[1] as string;
    const open = source.indexOf('{', lineStart + line.indexOf('class'));
    const close = matchingBracket(source, open);
    const body = close > open ? source.slice(open + 1, close) : '';
    const annotations: string[] = [];
    for (let i = index - 1; i >= 0 && /^\s*@/.test(lines[i] ?? ''); i--) {
      annotations.unshift((lines[i] as string).trim());
    }
    let params: ConstructorParam[] | undefined;
    const ctor = new RegExp(`(?:^|[\\s;}])(?:const\\s+)?${name}\\s*\\(`, 'm').exec(body);
    if (ctor) {
      const parenOpen = body.indexOf('(', ctor.index + ctor[0].length - 1);
      const parenClose = matchingBracket(body, parenOpen);
      if (parenClose > parenOpen) {
        params = parseParams(body.slice(parenOpen + 1, parenClose), body);
      }
    }
    classes.push({
      name,
      abstract: /\b(abstract|sealed|interface)\b/.test(line.slice(0, line.indexOf('class'))),
      extendsType: match[2]?.trim(),
      implementsTypes: (match[3] ?? '').split(',').map((s) => s.trim()).filter(Boolean),
      annotations,
      line: index,
      params,
    });
  });
  return classes;
}

/** Adds `package:` imports that are missing, right after the last import. */
export function addImports(source: string, packageName: string, paths: readonly string[]): string {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const existing = new Set(lines.filter((l) => l.startsWith('import ')).map((l) => l.trim().replace(/"/g, "'")));
  const fresh = [...new Set(paths)]
    .map((p) => `import '${p.startsWith('/') ? `package:${packageName}${p}` : p}';`)
    .filter((l) => !existing.has(l))
    .sort();
  if (fresh.length === 0) {
    return source;
  }
  let last = -1;
  lines.forEach((l, i) => {
    if (l.startsWith('import ')) {
      last = i;
    }
  });
  if (last < 0) {
    // After a leading `library`/comment block is not needed for our files: put imports first.
    lines.unshift(...fresh, '');
  } else {
    lines.splice(last + 1, 0, ...fresh);
  }
  return lines.join(eol);
}

/**
 * Appends items to the list literal that starts at the first match of
 * `anchor` (the match must end at or before the `[`). Returns undefined when
 * the list cannot be found. Items already present (exact text) are skipped.
 */
export function appendToList(source: string, anchor: RegExp, items: readonly string[]): string | undefined {
  const match = anchor.exec(source);
  if (!match) {
    return undefined;
  }
  const open = source.indexOf('[', match.index + match[0].length - 1);
  const close = open < 0 ? -1 : matchingBracket(source, open);
  if (close < 0) {
    return undefined;
  }
  const inner = source.slice(open + 1, close);
  const fresh = items.filter((item) => !inner.replace(/\s+/g, '').includes(item.replace(/\s+/g, '')));
  if (fresh.length === 0) {
    return source;
  }
  const trimmed = inner.replace(/\s+$/, '');
  const needsComma = trimmed.length > 0 && !trimmed.endsWith(',') && !trimmed.endsWith('[');
  const insertion = `${needsComma ? ',' : ''}${fresh.map((i) => `\n${i},`).join('')}\n`;
  return source.slice(0, open + 1) + trimmed + insertion + source.slice(close);
}

/** Inserts text right before the line that matches `before`. */
export function insertBeforeLine(source: string, before: RegExp, text: string): string | undefined {
  const lines = source.split(/\r?\n/);
  const index = lines.findIndex((l) => before.test(l));
  if (index < 0) {
    return undefined;
  }
  lines.splice(index, 0, text);
  return lines.join(source.includes('\r\n') ? '\r\n' : '\n');
}

/** Inserts members before the closing brace of a class. */
export function addClassMembers(input: string, className: string, members: string): string | undefined {
  const eol = input.includes('\r\n') ? '\r\n' : '\n';
  const source = input.replace(/\r\n/g, '\n');
  const cls = parseClasses(source).find((c) => c.name === className);
  if (!cls) {
    return undefined;
  }
  const lines = source.split(/\r?\n/);
  const start = lines.slice(0, cls.line).join('\n').length + (cls.line > 0 ? 1 : 0);
  const open = source.indexOf('{', start);
  const close = matchingBracket(source, open);
  if (close < 0) {
    return undefined;
  }
  const before = source.slice(0, close).replace(/\s+$/, '');
  return `${before}\n${members}\n${source.slice(close)}`.replace(/\n/g, eol);
}

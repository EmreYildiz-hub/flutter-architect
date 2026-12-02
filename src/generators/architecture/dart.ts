/** Small helpers for emitting Dart source text. */

export interface DartContext {
  /** pubspec `name`, used for package imports. */
  readonly packageName: string;
  /** Human readable app title. */
  readonly appTitle: string;
  /**
   * True when the project depends on `material_ui` (Flutter 3.47+ projects).
   * Material imports then use `package:material_ui/material_ui.dart`, because
   * `package:flutter/material.dart` is deprecated there.
   */
  readonly materialUi?: boolean;
}

export const FLUTTER_MATERIAL = 'package:flutter/material.dart';
export const MATERIAL_UI = 'package:material_ui/material_ui.dart';

/** The Material import a project uses. */
export function materialImport(materialUi: boolean | undefined): string {
  return materialUi ? MATERIAL_UI : FLUTTER_MATERIAL;
}

/** True when the pubspec declares the material_ui package. */
export function usesMaterialUi(pubspec: { readonly dependencies: Readonly<Record<string, unknown>> }): boolean {
  return 'material_ui' in pubspec.dependencies;
}

/**
 * Renders an import block: `dart:` imports first, then `package:` imports,
 * each group alphabetically sorted (the `directives_ordering` lint order).
 * Entries starting with "/" are project files (`package:<name>/...`).
 */
export function imports(ctx: DartContext, entries: readonly (string | false | undefined)[]): string {
  const uris = [
    ...new Set(
      entries
        .filter((e): e is string => typeof e === 'string' && e.length > 0)
        .map((e) => (e === FLUTTER_MATERIAL ? materialImport(ctx.materialUi) : e))
        .map((e) => (e.startsWith('/') ? `package:${ctx.packageName}${e}` : e)),
    ),
  ];
  const dart = uris.filter((u) => u.startsWith('dart:')).sort();
  const pkg = uris.filter((u) => !u.startsWith('dart:')).sort();
  const block = (list: string[]) => list.map((u) => `import '${u}';`).join('\n');
  return [block(dart), block(pkg)].filter(Boolean).join('\n\n');
}

/** Joins source lines, dropping `false`/`undefined` entries (conditional lines). */
export function lines(...parts: (string | false | undefined)[]): string {
  return parts.filter((p): p is string => typeof p === 'string').join('\n');
}

/** Escapes a value for a single-quoted Dart string literal. */
export function dartString(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\$/g, '\\$')}'`;
}

/** "my_shop_app" → "My Shop App". */
export function titleFromPackageName(name: string): string {
  return name
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/** Ensures a file ends with exactly one newline. */
export function file(content: string): string {
  return `${content.replace(/\s+$/, '')}\n`;
}

const PAGE_WIDTH = 80;

/**
 * Renders a delimited list the way `dart format` (tall style) does: on one
 * line when it fits in 80 columns, otherwise one item per line with a
 * trailing comma.
 */
export function delimited(indent: number, head: string, items: readonly string[], tail: string): string {
  const pad = ' '.repeat(indent);
  const flat = `${pad}${head}${items.join(', ')}${tail}`;
  if (flat.length <= PAGE_WIDTH && items.every((i) => !i.includes('\n'))) {
    return flat;
  }
  return [`${pad}${head}`, ...items.map((i) => `${pad}  ${i},`), `${pad}${tail}`].join('\n');
}

/** `head => body;` on one line when it fits, otherwise broken after `=>`. */
export function arrow(indent: number, head: string, body: string): string {
  const pad = ' '.repeat(indent);
  const flat = `${pad}${head} => ${body};`;
  return flat.length <= PAGE_WIDTH ? flat : `${pad}${head} =>\n${pad}    ${body};`;
}

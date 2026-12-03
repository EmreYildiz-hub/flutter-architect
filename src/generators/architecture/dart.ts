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
  // An entry may carry a combinator: "package:x/x.dart hide Foo".
  const block = (list: string[]) =>
    list
      .map((u) => {
        const [uri, ...combinator] = u.split(' ');
        return `import '${uri}'${combinator.length ? ` ${combinator.join(' ')}` : ''};`;
      })
      .join('\n');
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

/** Classes exported by package:injectable that a generated class name can clash with. */
const INJECTABLE_CLASSES: ReadonlySet<string> = new Set([
  'DisposeMethod',
  'Environment',
  'ExternalModule',
  'FactoryMethod',
  'FactoryParam',
  'GetItHelper',
  'IgnoreParam',
  'Injectable',
  'InjectableInit',
  'LazySingleton',
  'Module',
  'Named',
  'NoEnvOrContains',
  'NoEnvOrContainsAll',
  'NoEnvOrContainsAny',
  'Order',
  'PostConstruct',
  'PreResolve',
  'Scope',
  'SimpleEnvironmentFilter',
  'Singleton',
]);

/**
 * The injectable import, hiding exported classes that share a name with
 * project classes the file uses (e.g. an `Order` entity for an "orders" feature).
 */
export function injectableImport(usedClassNames: readonly string[]): string {
  const clashes = [...new Set(usedClassNames.filter((name) => INJECTABLE_CLASSES.has(name)))].sort();
  return clashes.length ? `package:injectable/injectable.dart hide ${clashes.join(', ')}` : 'package:injectable/injectable.dart';
}

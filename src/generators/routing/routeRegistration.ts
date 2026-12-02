import type { Routing } from '../../core/config/architectureConfig';
import { addClassMembers, addImports, appendToList, insertBeforeLine, parseClasses, type ConstructorParam } from '../../core/dart/dartSource';
import { camelCase, words } from '../../core/naming/naming';
import type { FileOperation } from '../../core/filesystem/fileTransaction';
import { materialImport } from '../architecture/dart';
import { emptyEdit, isResolvableType, mergeEdit, overlay, stripNullable, writeEdit, type EditResult } from '../shared/edits';

export const ROUTER_FILE = 'lib/core/routing/app_router.dart';
export const ROUTE_PATHS_FILE = 'lib/core/routing/route_paths.dart';

export interface PageTarget {
  readonly className: string;
  /** Project-relative path of the page file, e.g. lib/features/x/presentation/pages/x_page.dart. */
  readonly filePath: string;
  readonly params: readonly ConstructorParam[];
  /** Custom URL path; defaults to a kebab-case path derived from the page name. */
  readonly path?: string;
}

export interface RouteContext {
  readonly packageName: string;
  /** Project uses material_ui instead of package:flutter/material.dart. */
  readonly materialUi?: boolean;
  readonly routing: Routing;
  readonly files: ReadonlyMap<string, string>;
  readonly importOf: (className: string) => string | undefined;
}

/** "ProductDetailPage" → { constant: "productDetail", path: "/product-detail" }. */
export function routeNames(className: string): { constant: string; path: string } {
  const w = words(className);
  if (w.length > 1 && w[w.length - 1] === 'page') {
    w.pop();
  }
  return { constant: camelCase(w.join(' ')), path: `/${w.join('-')}` };
}

/** AutoRoute route class with `replaceInRouteName: 'Page,Route'`. */
export function autoRouteName(className: string): string {
  return className.endsWith('Page') ? `${className.slice(0, -4)}Route` : `${className}Route`;
}

const libImport = (path: string) => `/${path.replace(/^lib\//, '')}`;

/**
 * Builds constructor arguments from the navigation payload. One model-typed
 * parameter can be passed (GoRouter `extra`, Navigator `arguments`); anything
 * else is reported as unresolved.
 */
function routeArguments(page: PageTarget, payload: string, unresolved: string[], typeImports: string[], importOf: (c: string) => string | undefined): string {
  const args: string[] = [];
  let used = false;
  for (const p of page.params) {
    if (p.name === 'key') {
      continue;
    }
    if (!isResolvableType(p.type) || used) {
      if (p.required) {
        unresolved.push(`${p.name}${p.type ? `: ${p.type}` : ''}`);
      }
      continue;
    }
    const type = stripNullable(p.type);
    const nullable = p.type.endsWith('?') || !p.required;
    const imp = importOf(type);
    if (imp) {
      typeImports.push(imp);
    }
    const expr = nullable ? `${payload} as ${type}?` : `${payload}! as ${type}`;
    args.push(p.named ? `${p.name}: ${expr}` : expr);
    used = true;
  }
  return args.join(', ');
}

function construct(page: PageTarget, args: string): string {
  return args ? `${page.className}(${args})` : `const ${page.className}()`;
}

/** Registers a page in the project's router. */
export function registerRoute(page: PageTarget, ctx: RouteContext): EditResult {
  const edit = emptyEdit();
  const names = routeNames(page.className);
  const path = page.path ?? names.path;
  const pageImport = libImport(page.filePath);

  if (ctx.routing === 'none') {
    edit.manualSteps.push('routingNone');
    return edit;
  }
  const router = ctx.files.get(ROUTER_FILE);

  const addPathConstant = (): string | undefined => {
    const paths = ctx.files.get(ROUTE_PATHS_FILE);
    if (paths === undefined) {
      return undefined;
    }
    if (new RegExp(`\\b${names.constant}\\s*=`).test(paths)) {
      return `RoutePaths.${names.constant}`;
    }
    const updated = addClassMembers(paths, 'RoutePaths', `  static const String ${names.constant} = '${path}';`);
    if (updated === undefined) {
      return undefined;
    }
    writeEdit(edit, ROUTE_PATHS_FILE, updated, true);
    return `RoutePaths.${names.constant}`;
  };

  switch (ctx.routing) {
    case 'go_router': {
      const typeImports: string[] = [];
      const args = routeArguments(page, 'state.extra', edit.unresolved, typeImports, ctx.importOf);
      const pathExpr = addPathConstant() ?? `'${path}'`;
      const route = `GoRoute(path: ${pathExpr}, builder: (context, state) => ${construct(page, args)})`;
      if (edit.unresolved.length) {
        edit.operations.length = 0;
        edit.modifications.length = 0;
        edit.manualSteps.push('unresolvedRouteParams');
        edit.snippets.push(route);
        return edit;
      }
      if (router !== undefined && new RegExp(`builder: \\(context, state\\) => (const )?${page.className}\\(`).test(router)) {
        edit.operations.length = 0;
        edit.modifications.length = 0;
        edit.manualSteps.push('routeExists');
        return edit;
      }
      const updated = router === undefined ? undefined : appendToList(router, /routes:\s*(<RouteBase>)?\[/, [route]);
      if (updated === undefined) {
        edit.manualSteps.push('routingManual');
        edit.snippets.push(route);
        return edit;
      }
      writeEdit(edit, ROUTER_FILE, addImports(updated, ctx.packageName, [pageImport, ...typeImports]), true);
      return edit;
    }

    case 'auto_route': {
      const routeClass = autoRouteName(page.className);
      const route = `AutoRoute(page: ${routeClass}.page, path: '${path}')`;
      if (router !== undefined && router.includes(`${routeClass}.page`)) {
        edit.manualSteps.push('routeExists');
        return edit;
      }
      const updated = router === undefined ? undefined : appendToList(router, /get routes\s*=>\s*\[/, [route]);
      if (updated === undefined) {
        edit.manualSteps.push('routingManual');
        edit.snippets.push(route);
        return edit;
      }
      // app_router.gr.dart is a part of app_router.dart: argument types must be imported here.
      const argImports = page.params
        .filter((p) => p.name !== 'key' && p.type !== undefined)
        .map((p) => ctx.importOf(stripNullable(p.type as string)))
        .filter((p): p is string => p !== undefined);
      const needsFlutter = page.params.some((p) => p.name !== 'key');
      writeEdit(
        edit,
        ROUTER_FILE,
        addImports(updated, ctx.packageName, [pageImport, ...argImports, ...(needsFlutter ? [materialImport(ctx.materialUi)] : [])]),
        true,
      );
      const source = ctx.files.get(page.filePath);
      const cls = source === undefined ? undefined : parseClasses(source).find((c) => c.name === page.className);
      if (source !== undefined && cls && !cls.annotations.some((a) => a.startsWith('@RoutePage'))) {
        const eol = source.includes('\r\n') ? '\r\n' : '\n';
        const lines = source.split(/\r?\n/);
        lines.splice(cls.line, 0, '@RoutePage()');
        writeEdit(edit, page.filePath, addImports(lines.join(eol), ctx.packageName, ['package:auto_route/auto_route.dart']), true);
      }
      edit.manualSteps.push('runBuildRunner');
      return edit;
    }

    case 'navigator_1': {
      const typeImports: string[] = [];
      const args = routeArguments(page, 'settings.arguments', edit.unresolved, typeImports, ctx.importOf);
      const pathExpr = addPathConstant() ?? `'${path}'`;
      const entry = `      ${pathExpr} => ${construct(page, args)},`;
      if (edit.unresolved.length) {
        edit.operations.length = 0;
        edit.modifications.length = 0;
        edit.manualSteps.push('unresolvedRouteParams');
        edit.snippets.push(entry.trim());
        return edit;
      }
      if (router !== undefined && router.includes(`=> ${construct(page, args)}`)) {
        edit.operations.length = 0;
        edit.modifications.length = 0;
        edit.manualSteps.push('routeExists');
        return edit;
      }
      const updated = router === undefined ? undefined : insertBeforeLine(router, /^\s*_ =>/, entry);
      if (updated === undefined) {
        edit.manualSteps.push('routingManual');
        edit.snippets.push(entry.trim());
        return edit;
      }
      writeEdit(edit, ROUTER_FILE, addImports(updated, ctx.packageName, [pageImport, ...typeImports]), true);
      return edit;
    }

    case 'navigator_2': {
      edit.manualSteps.push('routingManual');
      edit.snippets.push(`// 1. Add a ${page.className}RoutePath to AppRoutePath.`, `// 2. Parse '${path}' in AppRouteInformationParser.`, `// 3. Add MaterialPage(child: ${page.className}(...)) in AppRouterDelegate.build.`);
      return edit;
    }
  }
}

/**
 * Registers every page among freshly generated files (feature generator).
 * Classes declared in the generated files are importable even though they
 * are not on disk yet.
 */
export function registerGeneratedPages(operations: readonly FileOperation[], pagePaths: readonly string[], ctx: RouteContext): EditResult {
  const generated = new Map<string, string>();
  for (const op of operations) {
    if (op.kind === 'file' && op.path.endsWith('.dart')) {
      for (const cls of parseClasses(op.content)) {
        generated.set(cls.name, libImport(op.path));
      }
    }
  }
  const importOf = (name: string) => generated.get(name) ?? ctx.importOf(name);
  const result = emptyEdit();
  let files = new Map(ctx.files);
  for (const path of pagePaths) {
    const op = operations.find((o) => o.path === path);
    if (op?.kind !== 'file') {
      continue;
    }
    const page = parseClasses(op.content).find((c) => !c.name.startsWith('_') && /Page$/.test(c.name));
    if (!page) {
      continue;
    }
    files.set(path, op.content);
    const edit = registerRoute({ className: page.name, filePath: path, params: page.params ?? [] }, { ...ctx, files, importOf });
    mergeEdit(result, edit);
    files = overlay(files, edit);
  }
  return result;
}

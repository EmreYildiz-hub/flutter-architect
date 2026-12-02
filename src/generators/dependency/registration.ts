import type { DependencyInjection } from '../../core/config/architectureConfig';
import type { ConstructorParam } from '../../core/dart/dartSource';
import { addImports, appendToList, parseClasses } from '../../core/dart/dartSource';
import { camelCase } from '../../core/naming/naming';
import { emptyEdit, isResolvableType, stripNullable, writeEdit, type EditResult } from '../shared/edits';
import { insertGetItRegistrations } from './getItRegistration';

export type Lifecycle = 'lazySingleton' | 'singleton' | 'factory';

export const INJECTION_FILE = 'lib/core/di/injection.dart';
export const PROVIDERS_FILE = 'lib/core/di/providers.dart';
export const APP_PROVIDERS_FILE = 'lib/core/di/app_providers.dart';

export interface RegistrationTarget {
  readonly className: string;
  /** Project-relative path of the class file, e.g. lib/core/clock.dart. */
  readonly filePath: string;
  /** Type the class is registered as (an interface or the class itself). */
  readonly registerAs: string;
  readonly params: readonly ConstructorParam[];
  readonly lifecycle: Lifecycle;
  /** Fixed argument expressions per parameter name and DI (e.g. a base URL). */
  readonly overrides?: Readonly<Record<string, string>>;
}

export interface RegistrationContext {
  readonly packageName: string;
  readonly di: DependencyInjection;
  /** Current content of project files, keyed by project-relative path. */
  readonly files: ReadonlyMap<string, string>;
  /** Import path ("/core/…") of a class by name, if known. */
  readonly importOf: (className: string) => string | undefined;
}

/** The interface a class is registered as: I<Name> when implemented, else the only interface, else itself. */
export function registrationType(className: string, implementsTypes: readonly string[]): string {
  const conventional = implementsTypes.find((t) => t === `I${className}`);
  if (conventional) {
    return conventional;
  }
  return implementsTypes.length === 1 ? (implementsTypes[0] as string) : className;
}

const libImport = (path: string) => `/${path.replace(/^lib\//, '')}`;

function argumentList(target: RegistrationTarget, resolve: (type: string) => string | undefined, unresolved: string[]): string {
  const args: string[] = [];
  for (const p of target.params) {
    const override = target.overrides?.[p.name];
    if (!p.required && override === undefined) {
      continue;
    }
    const expr = override ?? (isResolvableType(p.type) ? resolve(stripNullable(p.type)) : undefined);
    if (expr === undefined) {
      unresolved.push(`${p.name}${p.type ? `: ${p.type}` : ''}`);
      continue;
    }
    args.push(p.named ? `${p.name}: ${expr}` : expr);
  }
  return args.join(', ');
}

/** Riverpod provider variable declared as Provider<type> in any of the given files. */
function findProvider(files: ReadonlyMap<string, string>, type: string): { name: string; path: string } | undefined {
  const pattern = new RegExp(`final\\s+(\\w+)\\s*=\\s*Provider(?:\\.autoDispose)?<${type.replace(/[<>?]/g, '\\$&')}>`);
  for (const [path, content] of files) {
    const match = pattern.exec(content);
    if (match) {
      return { name: match[1] as string, path };
    }
  }
  return undefined;
}

const INJECTABLE_ANNOTATION = /^@(injectable|lazySingleton|singleton|Injectable|LazySingleton|Singleton)\b/;

/**
 * Registers a class in the project's DI. Edits are surgical (marker, list or
 * annotation); anything that cannot be done safely becomes a manual step with
 * a snippet.
 */
export function registerDependency(target: RegistrationTarget, ctx: RegistrationContext): EditResult {
  const edit = emptyEdit();
  const asType = target.registerAs;
  const typeImports = [libImport(target.filePath), asType !== target.className ? ctx.importOf(asType) : undefined].filter(
    (p): p is string => p !== undefined,
  );

  switch (ctx.di) {
    case 'get_it': {
      const args = argumentList(target, (type) => `sl<${type}>()`, edit.unresolved);
      const call =
        target.lifecycle === 'singleton'
          ? `..registerSingleton<${asType}>(${target.className}(${args}))`
          : `..register${target.lifecycle === 'factory' ? 'Factory' : 'LazySingleton'}<${asType}>(() => ${target.className}(${args}))`;
      if (edit.unresolved.length) {
        edit.manualSteps.push('unresolvedDependencies');
        edit.snippets.push(`sl${call};`);
        return edit;
      }
      const source = ctx.files.get(INJECTION_FILE);
      if (source === undefined) {
        edit.manualSteps.push('diFileMissing');
        edit.snippets.push(`sl${call};`);
        return edit;
      }
      const depImports = target.params.map((p) => (p.type ? ctx.importOf(stripNullable(p.type)) : undefined)).filter((p): p is string => p !== undefined);
      const result = insertGetItRegistrations(source, ctx.packageName, [call], [...typeImports, ...depImports]);
      if (result.status === 'marker_missing') {
        edit.manualSteps.push('diMarkerMissing');
        edit.snippets.push(`sl${call};`);
      } else if (result.status === 'unchanged') {
        edit.manualSteps.push('alreadyRegistered');
      } else {
        writeEdit(edit, INJECTION_FILE, result.content, true);
      }
      return edit;
    }

    case 'get_it_injectable': {
      const source = ctx.files.get(target.filePath);
      const cls = source === undefined ? undefined : parseClasses(source).find((c) => c.name === target.className);
      if (source === undefined || !cls) {
        edit.manualSteps.push('manualRegistration');
        return edit;
      }
      if (cls.annotations.some((a) => INJECTABLE_ANNOTATION.test(a))) {
        edit.manualSteps.push('alreadyRegistered');
        return edit;
      }
      const base = target.lifecycle === 'factory' ? 'Injectable' : target.lifecycle === 'singleton' ? 'Singleton' : 'LazySingleton';
      const annotation = asType === target.className ? `@${base.charAt(0).toLowerCase()}${base.slice(1)}` : `@${base}(as: ${asType})`;
      const eol = source.includes('\r\n') ? '\r\n' : '\n';
      const lines = source.split(/\r?\n/);
      lines.splice(cls.line, 0, annotation);
      const withImports = addImports(lines.join(eol), ctx.packageName, [
        'package:injectable/injectable.dart',
        ...(asType !== target.className && ctx.importOf(asType) ? [ctx.importOf(asType) as string] : []),
      ]);
      writeEdit(edit, target.filePath, withImports, true);
      edit.manualSteps.push('runBuildRunner');
      return edit;
    }

    case 'riverpod': {
      const imports = [...typeImports];
      const args = argumentList(
        target,
        (type) => {
          const provider = findProvider(ctx.files, type);
          if (!provider) {
            return undefined;
          }
          if (provider.path !== PROVIDERS_FILE) {
            imports.push(libImport(provider.path));
          }
          return `ref.watch(${provider.name})`;
        },
        edit.unresolved,
      );
      const name = `${camelCase(target.className)}Provider`;
      const declaration = `final ${name} = Provider${target.lifecycle === 'factory' ? '.autoDispose' : ''}<${asType}>((ref) => ${target.className}(${args}));`;
      if (edit.unresolved.length) {
        edit.manualSteps.push('unresolvedDependencies');
        edit.snippets.push(declaration);
        return edit;
      }
      if (findProvider(ctx.files, asType)) {
        edit.manualSteps.push('alreadyRegistered');
        return edit;
      }
      const source = ctx.files.get(PROVIDERS_FILE);
      if (source === undefined) {
        edit.manualSteps.push('diFileMissing');
        edit.snippets.push(declaration);
        return edit;
      }
      const updated = `${addImports(source, ctx.packageName, imports).replace(/\s+$/, '')}\n\n${declaration}\n`;
      writeEdit(edit, PROVIDERS_FILE, updated, true);
      return edit;
    }

    case 'provider': {
      const args = argumentList(target, (type) => `context.read<${type}>()`, edit.unresolved);
      const entry = `Provider<${asType}>(create: (context) => ${target.className}(${args}))`;
      if (edit.unresolved.length) {
        edit.manualSteps.push('unresolvedDependencies');
        edit.snippets.push(entry);
        return edit;
      }
      const source = ctx.files.get(APP_PROVIDERS_FILE);
      if (source !== undefined && new RegExp(`Provider<${asType}>`).test(source)) {
        edit.manualSteps.push('alreadyRegistered');
        return edit;
      }
      const updated = source === undefined ? undefined : appendToList(source, /return\s*\[/, [entry]);
      if (updated === undefined) {
        edit.manualSteps.push('diFileMissing');
        edit.snippets.push(entry);
        return edit;
      }
      writeEdit(edit, APP_PROVIDERS_FILE, addImports(updated, ctx.packageName, typeImports), true);
      return edit;
    }

    case 'manual': {
      const args = argumentList(target, (type) => camelCase(type.replace(/^I(?=[A-Z])/, '')), edit.unresolved);
      const field = camelCase(target.className);
      edit.manualSteps.push('manualRegistration');
      edit.snippets.push(`final ${asType} ${field};`, `${field}: ${target.className}(${args}),`);
      edit.unresolved.length = 0;
      return edit;
    }
  }
}

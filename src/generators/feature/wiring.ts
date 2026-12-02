import { camelCase } from '../../core/naming/naming';
import { dataChain, NETWORK_MANAGER_IMPORT, type DataNode } from './dataLayer';
import { importOf, type FeatureContext } from './featureSpec';

/**
 * How presentation code obtains its dependencies, per DI choice.
 * Everything here returns Dart source fragments plus the imports they need.
 */
export interface Wiring {
  /** Expression that creates the Cubit/Bloc (or the facade when state is None). */
  readonly expression: string;
  readonly imports: readonly string[];
  /** Page becomes a ConsumerWidget (Riverpod). */
  readonly consumer: boolean;
  /** Page takes `AppDependencies dependencies` (manual DI). */
  readonly needsDependencies: boolean;
}

/** True when GetIt/injectable registration is used for this feature. */
export function usesLocator(ctx: FeatureContext, register: boolean): boolean {
  return register && (ctx.di === 'get_it' || ctx.di === 'get_it_injectable');
}

export function providerName(node: DataNode): string {
  return `${camelCase(node.impl.className)}Provider`;
}

/** Inline construction of a node, resolving the NetworkManager per DI. */
function construct(ctx: FeatureContext, node: DataNode, scope: 'build' | 'state'): { expr: string; imports: string[]; deps: boolean } {
  if (node.dependency) {
    const inner = construct(ctx, node.dependency, scope);
    return { expr: `${node.impl.className}(${inner.expr})`, imports: [importOf(node.implFolder, node.impl), ...inner.imports], deps: inner.deps };
  }
  const own = importOf(node.implFolder, node.impl);
  if (!node.remote) {
    return { expr: `${node.impl.className}()`, imports: [own], deps: false };
  }
  switch (ctx.di) {
    case 'get_it':
    case 'get_it_injectable':
      return { expr: `${node.impl.className}(sl<NetworkManager>())`, imports: [own, '/core/di/injection.dart', NETWORK_MANAGER_IMPORT], deps: false };
    case 'riverpod':
      return { expr: `${node.impl.className}(ref.read(networkManagerProvider))`, imports: [own, '/core/di/providers.dart'], deps: false };
    case 'provider':
      return {
        expr: `${node.impl.className}(context.read<NetworkManager>())`,
        imports: [own, 'package:provider/provider.dart', NETWORK_MANAGER_IMPORT],
        deps: false,
      };
    case 'manual':
      return {
        expr: `${node.impl.className}(${scope === 'state' ? 'widget.' : ''}dependencies.networkManager)`,
        imports: [own],
        deps: true,
      };
  }
}

/** Obtains the facade (top data node) from presentation code. */
export function facadeAccess(ctx: FeatureContext, register: boolean, scope: 'build' | 'state'): Wiring | undefined {
  const chain = dataChain(ctx);
  const top = chain[chain.length - 1];
  if (!top) {
    return undefined;
  }
  if (usesLocator(ctx, register)) {
    return { expression: `sl<${top.iface.className}>()`, imports: ['/core/di/injection.dart', importOf(top.ifaceFolder, top.iface)], consumer: false, needsDependencies: false };
  }
  if (ctx.di === 'riverpod') {
    return { expression: `ref.read(${providerName(top)})`, imports: [`/${ctx.paths.providers}/${ctx.names.providers.fileName}`], consumer: true, needsDependencies: false };
  }
  const built = construct(ctx, top, scope);
  return { expression: built.expr, imports: built.imports, consumer: false, needsDependencies: built.deps };
}

/** Creates the Cubit/Bloc inside `BlocProvider.create`. */
export function stateAccess(ctx: FeatureContext, register: boolean): Wiring {
  const stateClass = ctx.state === 'bloc' ? ctx.names.bloc : ctx.names.cubit;
  const stateImport = importOf(ctx.paths.state, stateClass);
  if (usesLocator(ctx, register)) {
    return { expression: `sl<${stateClass.className}>()`, imports: ['/core/di/injection.dart', stateImport], consumer: false, needsDependencies: false };
  }
  const access = facadeAccess(ctx, register, 'build');
  if (!access) {
    return { expression: `${stateClass.className}()`, imports: [stateImport], consumer: false, needsDependencies: false };
  }
  return {
    expression: `${stateClass.className}(${access.expression})`,
    imports: [stateImport, ...access.imports],
    consumer: access.consumer,
    needsDependencies: access.needsDependencies,
  };
}

/** GetIt registrations for the feature (inserted into core/di/injection.dart). */
export function getItRegistrations(ctx: FeatureContext): { lines: string[]; imports: string[] } {
  const chain = dataChain(ctx);
  const regs: string[] = [];
  const imports: string[] = [];
  for (const node of chain) {
    const args = node.dependency ? `sl<${node.dependency.iface.className}>()` : node.remote ? 'sl<NetworkManager>()' : '';
    regs.push(`..registerLazySingleton<${node.iface.className}>(() => ${node.impl.className}(${args}))`);
    imports.push(importOf(node.implFolder, node.impl));
    if (node.iface !== node.impl) {
      imports.push(importOf(node.ifaceFolder, node.iface));
    }
    if (!node.dependency && node.remote) {
      imports.push(NETWORK_MANAGER_IMPORT);
    }
  }
  if (ctx.hasState) {
    const stateClass = ctx.state === 'bloc' ? ctx.names.bloc : ctx.names.cubit;
    const top = chain[chain.length - 1];
    regs.push(`..registerFactory<${stateClass.className}>(() => ${stateClass.className}(${top ? `sl<${top.iface.className}>()` : ''}))`);
    imports.push(importOf(ctx.paths.state, stateClass));
  }
  return { lines: regs, imports };
}

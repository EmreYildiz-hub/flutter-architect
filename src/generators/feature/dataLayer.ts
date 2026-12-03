import type { DartName } from '../../core/naming/naming';
import { file, imports, injectableImport, lines, type DartContext } from '../architecture/dart';
import { importOf, type FeatureContext } from './featureSpec';

/** One class of the feature's data chain (service, data source, repository, use case). */
export interface DataNode {
  readonly role: 'service' | 'dataSource' | 'repository' | 'useCase';
  readonly iface: DartName;
  readonly ifaceFolder: string;
  readonly impl: DartName;
  readonly implFolder: string;
  /** Node this one wraps; undefined for the bottom node. */
  readonly dependency?: DataNode;
  /** True when the bottom node talks to the app's NetworkManager. */
  readonly remote: boolean;
  /** Item type this node returns (model or entity). */
  readonly returns: DartName;
  readonly returnsFolder: string;
  /** True when this node converts models of its dependency to entities. */
  readonly mapsToEntity: boolean;
  /** Method presentation code calls. */
  readonly method: 'fetchAll' | 'call';
}

export const NETWORK_MANAGER = { className: 'NetworkManager', fileName: 'network_manager.dart' };
export const NETWORK_MANAGER_IMPORT = '/core/network/network_manager.dart';

/** Builds the data chain from bottom to top; the last node is the facade. */
export function dataChain(ctx: FeatureContext): DataNode[] {
  if (!ctx.hasData) {
    return [];
  }
  const n = ctx.names;
  const p = ctx.paths;
  const model = { returns: n.model, returnsFolder: p.models };
  const entity = { returns: n.entity, returnsFolder: p.entities };
  const access = ctx.choices.dataAccess;
  const nodes: DataNode[] = [];

  if (access === 'service_interface' || access === 'service_repository') {
    nodes.push({
      role: 'service',
      iface: n.serviceInterface,
      ifaceFolder: p.services,
      impl: n.service,
      implFolder: p.services,
      remote: ctx.remote,
      ...model,
      mapsToEntity: false,
      method: 'fetchAll',
    });
  }
  if (access === 'repository_datasource') {
    nodes.push({
      role: 'dataSource',
      iface: n.dataSourceInterface,
      ifaceFolder: p.dataSources,
      impl: n.dataSource,
      implFolder: p.dataSources,
      remote: ctx.remote,
      ...model,
      mapsToEntity: false,
      method: 'fetchAll',
    });
  }
  if (access === 'repository_datasource' || access === 'service_repository') {
    const below = nodes[nodes.length - 1];
    nodes.push({
      role: 'repository',
      iface: n.repositoryInterface,
      ifaceFolder: p.repositoryInterfaces,
      impl: n.repository,
      implFolder: p.repositories,
      ...(below && { dependency: below }),
      remote: false,
      ...(ctx.clean ? entity : model),
      mapsToEntity: ctx.clean,
      method: 'fetchAll',
    });
  }
  if (ctx.clean) {
    const below = nodes[nodes.length - 1];
    nodes.push({
      role: 'useCase',
      iface: n.useCase,
      ifaceFolder: p.useCases,
      impl: n.useCase,
      implFolder: p.useCases,
      ...(below && { dependency: below }),
      remote: false,
      ...entity,
      mapsToEntity: below !== undefined && below.returns === n.model,
      method: 'call',
    });
  }
  return nodes;
}

export function facadeNode(ctx: FeatureContext): DataNode | undefined {
  const chain = dataChain(ctx);
  return chain[chain.length - 1];
}

/** `Future<Result<List<X>>>` for a node. */
function resultType(node: DataNode): string {
  return `Future<Result<List<${node.returns.className}>>>`;
}

function fieldName(node: DataNode): string {
  const role = node.role === 'dataSource' ? 'dataSource' : node.role;
  return `_${role}`;
}

function injectableAnnotation(ctx: FeatureContext, node: DataNode, register: boolean): string | false {
  if (!register || ctx.di !== 'get_it_injectable') {
    return false;
  }
  return node.iface === node.impl ? '@lazySingleton' : `@LazySingleton(as: ${node.iface.className})`;
}

export function interfaceFile(dart: DartContext, node: DataNode): string {
  return file(
    lines(
      imports(dart, ['/core/utils/result.dart', importOf(node.returnsFolder, node.returns)]),
      '',
      `/// Data contract of the feature. Implemented by [${node.impl.className}].`,
      `abstract interface class ${node.iface.className} {`,
      `  ${resultType(node)} fetchAll();`,
      '}',
    ),
  );
}

export function implementationFile(dart: DartContext, ctx: FeatureContext, node: DataNode, register: boolean): string {
  const annotation = injectableAnnotation(ctx, node, register);
  const own = node.iface !== node.impl;
  const header = [
    annotation && injectableImport([ctx.names.entity.className, node.returns.className]),
    '/core/utils/result.dart',
    importOf(node.returnsFolder, node.returns),
    own && importOf(node.ifaceFolder, node.iface),
  ];

  // Bottom node: network or in-memory.
  if (!node.dependency) {
    if (node.remote) {
      return file(
        lines(
          imports(dart, [...header, NETWORK_MANAGER_IMPORT]),
          '',
          `/// [${node.iface.className}] backed by the app's [NetworkManager].`,
          annotation,
          `class ${node.impl.className} implements ${node.iface.className} {`,
          `  const ${node.impl.className}(this._networkManager);`,
          '',
          '  final NetworkManager _networkManager;',
          '',
          '  @override',
          `  ${resultType(node)} fetchAll() {`,
          '    return _networkManager.get(',
          `      '${ctx.n.endpoint}',`,
          '      parser: (data) => (data as List<dynamic>)',
          `          .map((e) => ${node.returns.className}.fromJson(e as Map<String, dynamic>))`,
          '          .toList(),',
          '    );',
          '  }',
          '}',
        ),
      );
    }
    return file(
      lines(
        imports(dart, header),
        '',
        `/// In-memory [${node.iface.className}]. Replace it with a real data source`,
        '/// once your API or database is available.',
        annotation,
        `class ${node.impl.className} implements ${node.iface.className} {`,
        `  final List<${node.returns.className}> _items = [];`,
        '',
        '  @override',
        `  ${resultType(node)} fetchAll() async {`,
        '    return Success(List.unmodifiable(_items));',
        '  }',
        '}',
      ),
    );
  }

  // Wrapping node: repository or use case.
  const dep = node.dependency;
  const depField = fieldName(dep);
  const signature = node.role === 'useCase' ? `${resultType(node)} call(NoParams params)` : `${resultType(node)} fetchAll()`;
  const body = node.mapsToEntity
    ? lines(
        `  ${signature} async {`,
        `    final result = await ${depField}.fetchAll();`,
        `    return result.when<Result<List<${node.returns.className}>>>(`,
        '      success: (models) => Success(models.map((m) => m.toEntity()).toList()),',
        '      failure: (error) => Failure(error),',
        '    );',
        '  }',
      )
    : lines(`  ${signature} => ${depField}.fetchAll();`);
  return file(
    lines(
      imports(dart, [
        ...header,
        importOf(dep.ifaceFolder, dep.iface),
        node.role === 'useCase' && '/core/usecases/usecase.dart',
      ]),
      '',
      node.role === 'useCase'
        ? `/// Loads all ${ctx.n.title.toLowerCase()}.`
        : `/// [${node.iface.className}] that delegates to [${dep.iface.className}].`,
      annotation,
      node.role === 'useCase'
        ? `class ${node.impl.className} implements UseCase<List<${node.returns.className}>, NoParams> {`
        : `class ${node.impl.className} implements ${node.iface.className} {`,
      `  const ${node.impl.className}(this.${depField});`,
      '',
      `  final ${dep.iface.className} ${depField};`,
      '',
      '  @override',
      body,
      '}',
    ),
  );
}

/** Files of the whole chain. */
export function dataFiles(dart: DartContext, ctx: FeatureContext, register: boolean): { path: string; content: string }[] {
  const files: { path: string; content: string }[] = [];
  for (const node of dataChain(ctx)) {
    if (node.iface !== node.impl) {
      files.push({ path: `lib/${node.ifaceFolder}/${node.iface.fileName}`, content: interfaceFile(dart, node) });
    }
    files.push({ path: `lib/${node.implFolder}/${node.impl.fileName}`, content: implementationFile(dart, ctx, node, register) });
  }
  return files;
}


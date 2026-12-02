import * as assert from 'node:assert/strict';
import { DEFAULT_CHOICES, type ArchitectureChoices } from '../../src/core/config/architectureConfig';
import { addImports, appendToList, matchingBracket, parseClasses, splitTopLevel } from '../../src/core/dart/dartSource';
import { generateArchitecture } from '../../src/generators/architecture/architectureGenerator';
import { registerDependency, registrationType, type Lifecycle } from '../../src/generators/dependency/registration';
import { addNetwork, addStorage } from '../../src/generators/infrastructure/infrastructure';
import { autoRouteName, registerRoute, routeNames } from '../../src/generators/routing/routeRegistration';

const SERVICE = `import 'package:shop/core/network/network_manager.dart';

/// Talks to the API.
class ProductService implements IProductService {
  const ProductService(this._networkManager, {required this.clock, this.label = 'x'});

  final NetworkManager _networkManager;
  final Clock clock;
  final String label;
}

abstract interface class IProductService {}

class Clock {
  DateTime now() => DateTime.now();
}
`;

function project(c: Partial<ArchitectureChoices> = {}): Map<string, string> {
  const files = new Map<string, string>();
  for (const op of generateArchitecture({ packageName: 'shop', choices: { ...DEFAULT_CHOICES, ...c } }).operations) {
    if (op.kind === 'file') {
      files.set(op.path, op.content);
    }
  }
  files.set('lib/features/products/product_service.dart', SERVICE);
  return files;
}

const importOf = (name: string) =>
  ({ IProductService: '/features/products/product_service.dart', Clock: '/features/products/product_service.dart', ProductModel: '/features/products/product_model.dart' })[name];

function register(c: Partial<ArchitectureChoices>, lifecycle: Lifecycle = 'lazySingleton', className = 'ProductService') {
  const files = project(c);
  const cls = parseClasses(SERVICE).find((x) => x.name === className);
  assert.ok(cls);
  return registerDependency(
    {
      className,
      filePath: 'lib/features/products/product_service.dart',
      registerAs: registrationType(cls.name, cls.implementsTypes),
      params: cls.params ?? [],
      lifecycle,
    },
    { packageName: 'shop', di: { ...DEFAULT_CHOICES, ...c }.dependencyInjection, files, importOf },
  );
}

const content = (edit: { operations: { path: string; kind: string; content?: string }[] }, path: string) =>
  (edit.operations.find((o) => o.path === path) as { content: string } | undefined)?.content ?? '';

describe('Dart source helpers', () => {
  it('parses classes, interfaces and constructor parameters', () => {
    const classes = parseClasses(SERVICE);
    assert.deepEqual(classes.map((c) => [c.name, c.abstract]), [
      ['ProductService', false],
      ['IProductService', true],
      ['Clock', false],
    ]);
    assert.deepEqual(classes[0]?.implementsTypes, ['IProductService']);
    assert.deepEqual(classes[0]?.params, [
      { name: 'networkManager', type: 'NetworkManager', named: false, required: true },
      { name: 'clock', type: 'Clock', named: true, required: true },
      { name: 'label', type: 'String', named: true, required: false },
    ]);
    assert.equal(classes[2]?.params, undefined);
  });

  it('matches brackets while skipping strings and comments', () => {
    const src = "f([a, ']', /* ] */ b]) // ]";
    assert.equal(matchingBracket(src, 2), src.indexOf('])'));
    assert.deepEqual(splitTopLevel('a, b<c, d>, e(f, g)'), ['a', 'b<c, d>', 'e(f, g)']);
  });

  it('appends to lists of any shape and skips duplicates', () => {
    assert.equal(appendToList('x = [];', /x = \[/, ['a']), 'x = [\na,\n];');
    assert.equal(appendToList('x = [a];', /x = \[/, ['b']), 'x = [a,\nb,\n];');
    assert.equal(appendToList('x = [\n  a,\n];', /x = \[/, ['a']), 'x = [\n  a,\n];');
    assert.equal(appendToList('y', /x = \[/, ['a']), undefined);
  });

  it('adds missing imports after the last import', () => {
    const out = addImports("import 'a.dart';\n\nvoid f() {}\n", 'shop', ['/b.dart', 'a.dart']);
    assert.equal(out, "import 'a.dart';\nimport 'package:shop/b.dart';\n\nvoid f() {}\n");
  });
});

describe('Register Dependency', () => {
  it('registers with GetIt as the interface and resolves constructor dependencies', () => {
    const edit = register({});
    assert.deepEqual(edit.unresolved, []);
    assert.match(
      content(edit, 'lib/core/di/injection.dart'),
      /sl\.registerLazySingleton<IProductService>\(\s*\(\) => ProductService\(sl<NetworkManager>\(\), clock: sl<Clock>\(\)\)/,
    );
  });

  it('supports factory and singleton lifecycles', () => {
    assert.match(content(register({}, 'factory'), 'lib/core/di/injection.dart'), /registerFactory<IProductService>/);
    assert.match(content(register({}, 'singleton'), 'lib/core/di/injection.dart'), /registerSingleton<IProductService>\(ProductService\(/);
  });

  it('annotates the class for Injectable', () => {
    const edit = register({ dependencyInjection: 'get_it_injectable' });
    const file = content(edit, 'lib/features/products/product_service.dart');
    assert.match(file, /@LazySingleton\(as: IProductService\)\nclass ProductService/);
    assert.match(file, /import 'package:injectable\/injectable.dart';/);
    assert.ok(edit.manualSteps.includes('runBuildRunner'));
  });

  it('adds Riverpod providers only when every dependency has a provider', () => {
    const edit = register({ dependencyInjection: 'riverpod' });
    assert.deepEqual(edit.unresolved, ['clock: Clock']);
    assert.deepEqual(edit.operations, []);
    const clock = register({ dependencyInjection: 'riverpod' }, 'lazySingleton', 'Clock');
    assert.match(content(clock, 'lib/core/di/providers.dart'), /final clockProvider = Provider<Clock>\(\s*\(ref\) => Clock\(\),?\s*\);?/);
  });

  it('adds a Provider entry to the app providers list', () => {
    const edit = register({ dependencyInjection: 'provider' });
    assert.match(
      content(edit, 'lib/core/di/app_providers.dart'),
      /Provider<IProductService>\(create: \(context\) => ProductService\(context\.read<NetworkManager>\(\), clock: context\.read<Clock>\(\)\)\)/,
    );
  });

  it('gives a snippet for manual DI', () => {
    const edit = register({ dependencyInjection: 'manual' });
    assert.deepEqual(edit.operations, []);
    assert.ok(edit.manualSteps.includes('manualRegistration'));
    assert.match(edit.snippets.join('\n'), /final IProductService productService;/);
  });

  it('does not register a type twice', () => {
    const files = project();
    const first = register({});
    files.set('lib/core/di/injection.dart', content(first, 'lib/core/di/injection.dart'));
    const again = registerDependency(
      { className: 'ProductService', filePath: 'lib/features/products/product_service.dart', registerAs: 'IProductService', params: [], lifecycle: 'lazySingleton' },
      { packageName: 'shop', di: 'get_it', files, importOf },
    );
    assert.deepEqual(again.manualSteps, ['alreadyRegistered']);
  });
});

describe('Generate Routing', () => {
  const page = (params: { name: string; type: string; named: boolean; required: boolean }[] = []) => ({
    className: 'ProductDetailPage',
    filePath: 'lib/features/products/presentation/pages/product_detail_page.dart',
    params,
  });
  const routeCtx = (routing: ArchitectureChoices['routing']) => ({ packageName: 'shop', routing, files: project({ routing }), importOf });
  const item = [{ name: 'item', type: 'ProductModel', named: true, required: true }];

  it('derives route names', () => {
    assert.deepEqual(routeNames('ProductDetailPage'), { constant: 'productDetail', path: '/product-detail' });
    assert.equal(autoRouteName('ProductsPage'), 'ProductsRoute');
  });

  it('adds a GoRoute with a path constant and passes the item through extra', () => {
    const edit = registerRoute(page(item), routeCtx('go_router'));
    assert.match(content(edit, 'lib/core/routing/route_paths.dart'), /static const String productDetail = '\/product-detail';/);
    const router = content(edit, 'lib/core/routing/app_router.dart');
    assert.match(router, /GoRoute\(path: RoutePaths\.productDetail, builder: \(context, state\) => ProductDetailPage\(item: state\.extra! as ProductModel\)\)/);
    assert.match(router, /import 'package:shop\/features\/products\/product_model.dart';/);
  });

  it('uses a const constructor for pages without parameters and a custom path', () => {
    const edit = registerRoute({ ...page(), path: '/details' }, routeCtx('go_router'));
    assert.match(content(edit, 'lib/core/routing/app_router.dart'), /=> const ProductDetailPage\(\)/);
    assert.match(content(edit, 'lib/core/routing/route_paths.dart'), /'\/details'/);
  });

  it('adds AutoRoute entries and annotates the page', () => {
    const ctx = routeCtx('auto_route');
    ctx.files.set(page().filePath, 'class ProductDetailPage extends StatelessWidget {}\n');
    const edit = registerRoute(page(item), ctx);
    assert.match(content(edit, 'lib/core/routing/app_router.dart'), /AutoRoute\(page: ProductDetailRoute\.page, path: '\/product-detail'\)/);
    assert.match(content(edit, page().filePath), /@RoutePage\(\)\nclass ProductDetailPage/);
  });

  it('adds a case to the Navigator 1.0 route table', () => {
    const edit = registerRoute(page(item), routeCtx('navigator_1'));
    assert.match(content(edit, 'lib/core/routing/app_router.dart'), /RoutePaths\.productDetail => ProductDetailPage\(item: settings\.arguments! as ProductModel\),\n\s*_ =>/);
  });

  it('reports pages that cannot be routed automatically', () => {
    const primitive = registerRoute(page([{ name: 'id', type: 'int', named: true, required: true }]), routeCtx('go_router'));
    assert.deepEqual(primitive.manualSteps, ['unresolvedRouteParams']);
    assert.deepEqual(primitive.operations, []);
    assert.deepEqual(registerRoute(page(), routeCtx('navigator_2')).manualSteps, ['routingManual']);
    assert.deepEqual(registerRoute(page(), routeCtx('none')).manualSteps, ['routingNone']);
  });
});

describe('Network and storage generators', () => {
  const ctx = (c: Partial<ArchitectureChoices>) => ({ packageName: 'shop', di: { ...DEFAULT_CHOICES, ...c }.dependencyInjection, files: project(c), importOf });

  it('adds Dio to a project without network', () => {
    const c = { network: 'none' as const };
    const result = addNetwork('dio', { ...DEFAULT_CHOICES, ...c, $schemaVersion: 1, features: {} }, ctx(c));
    assert.equal(result.alreadyConfigured, false);
    assert.ok(result.operations.some((o) => o.path === 'lib/core/network/network_interceptor.dart'));
    assert.match(content(result, 'lib/core/errors/app_exception.dart'), /final class NetworkException extends AppException/);
    assert.match(content(result, 'lib/core/di/injection.dart'), /NetworkManager\(baseUrl: const String\.fromEnvironment\('API_BASE_URL'/);
    assert.deepEqual(result.configPatch, { network: 'dio' });
  });

  it('refuses when a network layer exists', () => {
    assert.equal(addNetwork('http', { ...DEFAULT_CHOICES, $schemaVersion: 1, features: {} }, ctx({})).alreadyConfigured, true);
  });

  it('adds secure storage next to shared preferences', () => {
    const result = addStorage('secure_storage', { ...DEFAULT_CHOICES, $schemaVersion: 1, features: {} }, ctx({}));
    assert.deepEqual(result.configPatch, { storage: 'both' });
    assert.ok(result.operations.some((o) => o.path === 'lib/core/storage/secure_storage.dart'));
    assert.match(content(result, 'lib/core/di/injection.dart'), /registerLazySingleton<SecureStorage>/);
  });

  it('registers storage through the AppModule for Injectable', () => {
    const c = { dependencyInjection: 'get_it_injectable' as const, storage: 'none' as const };
    const result = addStorage('both', { ...DEFAULT_CHOICES, ...c, $schemaVersion: 1, features: {} }, ctx(c));
    const module = content(result, 'lib/core/di/app_module.dart');
    assert.match(module, /PreferencesStorage get preferencesStorage => PreferencesStorage\(\);/);
    assert.match(module, /SecureStorage get secureStorage => const SecureStorage\(\);/);
    assert.match(module, /import 'package:shop\/core\/storage\/secure_storage.dart';/);
  });
});

describe('AutoRoute argument imports', () => {
  it('imports argument types into app_router.dart for the generated part file', () => {
    const files = project({ routing: 'auto_route' });
    const edit = registerRoute(
      { className: 'ProductDetailPage', filePath: 'lib/p.dart', params: [{ name: 'item', type: 'ProductModel', named: true, required: true }] },
      { packageName: 'shop', routing: 'auto_route', files, importOf },
    );
    const router = content(edit, 'lib/core/routing/app_router.dart');
    assert.match(router, /import 'package:flutter\/material.dart';/);
    assert.match(router, /import 'package:shop\/features\/products\/product_model.dart';/);
  });
});

import * as assert from 'node:assert/strict';
import { DEFAULT_CHOICES, type ArchitectureChoices } from '../../src/core/config/architectureConfig';
import { parseFields } from '../../src/core/naming/fields';
import { featureNames } from '../../src/core/naming/naming';
import { generateArchitecture } from '../../src/generators/architecture/architectureGenerator';
import { insertGetItRegistrations } from '../../src/generators/dependency/getItRegistration';
import { generateFeature, INJECTION_PATH, validateFeature } from '../../src/generators/feature/featureGenerator';
import { ALL_PARTS, type FeatureInput, type FeatureParts } from '../../src/generators/feature/featureSpec';
import { generateEmptyPage, generateModel, generateWidget, modelName, pageName } from '../../src/generators/standalone';

const FIELDS = parseFields('id: int, name: String, price: double?').fields;

function input(c: Partial<ArchitectureChoices> = {}, extra: Partial<FeatureInput> = {}): FeatureInput {
  return {
    packageName: 'shop',
    names: featureNames('products'),
    choices: { ...DEFAULT_CHOICES, ...c },
    state: 'cubit',
    fields: FIELDS,
    parts: ALL_PARTS,
    ...extra,
  };
}

function injection(c: Partial<ArchitectureChoices> = {}): string {
  const op = generateArchitecture({ packageName: 'shop', choices: { ...DEFAULT_CHOICES, ...c } }).operations.find((o) => o.path === INJECTION_PATH);
  return op && op.kind === 'file' ? op.content : '';
}

function files(i: FeatureInput, sources = { injection: injection(i.choices) }) {
  const result = generateFeature(i, sources);
  return { result, files: new Map(result.operations.map((o) => [o.path, o.kind === 'file' ? o.content : ''])) };
}

const parts = (p: Partial<FeatureParts>): FeatureParts => ({ model: false, data: false, state: false, pages: [], widget: false, registerDependencies: false, ...p });

describe('feature generator', () => {
  it('creates the pragmatic feature-first layout with Service + IService and Cubit', () => {
    const { files: f } = files(input());
    assert.deepEqual([...f.keys()].sort(), [
      INJECTION_PATH,
      'lib/features/products/data/models/product_model.dart',
      'lib/features/products/data/services/i_product_service.dart',
      'lib/features/products/data/services/product_service.dart',
      'lib/features/products/presentation/cubit/product_cubit.dart',
      'lib/features/products/presentation/cubit/product_state.dart',
      'lib/features/products/presentation/pages/product_detail_page.dart',
      'lib/features/products/presentation/pages/products_page.dart',
      'lib/features/products/presentation/widgets/product_list_tile.dart',
    ]);
  });

  it('separates Bloc, event and state', () => {
    const { files: f } = files(input({}, { state: 'bloc' }));
    const dir = 'lib/features/products/presentation/bloc';
    assert.match(f.get(`${dir}/product_bloc.dart`) ?? '', /class ProductBloc extends Bloc<ProductEvent, ProductState>/);
    assert.match(f.get(`${dir}/product_event.dart`) ?? '', /final class ProductFetched extends ProductEvent/);
    assert.match(f.get(`${dir}/product_state.dart`) ?? '', /final class ProductSuccess extends ProductState/);
    assert.equal([...f.keys()].some((p) => p.includes('/cubit/')), false);
  });

  it('generates no state files when state management is None', () => {
    const { files: f } = files(input({ stateManagement: 'none' }, { state: 'none' }));
    assert.equal([...f.keys()].some((p) => /cubit|bloc/.test(p)), false);
    assert.match(f.get('lib/features/products/presentation/pages/products_page.dart') ?? '', /FutureBuilder/);
  });

  it('creates the initial, loading, success and error states', () => {
    const state = files(input()).files.get('lib/features/products/presentation/cubit/product_state.dart') ?? '';
    for (const s of ['ProductInitial', 'ProductLoading', 'ProductSuccess', 'ProductError']) {
      assert.match(state, new RegExp(`final class ${s} extends ProductState`));
    }
  });

  it('uses Repository + DataSource when chosen', () => {
    const { files: f } = files(input({ dataAccess: 'repository_datasource' }));
    assert.ok(f.has('lib/features/products/data/data_sources/i_product_remote_data_source.dart'));
    assert.ok(f.has('lib/features/products/data/repositories/product_repository.dart'));
    assert.equal([...f.keys()].some((p) => p.includes('/services/')), false);
    assert.match(f.get('lib/features/products/presentation/cubit/product_cubit.dart') ?? '', /final IProductRepository _repository;/);
  });

  it('builds the Clean Architecture chain with entity and use case', () => {
    const { files: f } = files(input({ architecture: 'clean', dataAccess: 'repository_datasource' }));
    assert.ok(f.has('lib/features/products/domain/entities/product.dart'));
    assert.ok(f.has('lib/features/products/domain/repositories/i_product_repository.dart'));
    assert.match(f.get('lib/features/products/domain/use_cases/get_products.dart') ?? '', /class GetProducts implements UseCase<List<Product>, NoParams>/);
    assert.match(f.get('lib/features/products/data/models/product_model.dart') ?? '', /Product toEntity\(\)/);
    assert.match(f.get('lib/features/products/data/repositories/product_repository.dart') ?? '', /m\.toEntity\(\)/);
  });

  it('uses a flat layout for feature-first', () => {
    const { files: f } = files(input({ architecture: 'feature_first' }));
    assert.ok(f.has('lib/features/products/cubit/product_cubit.dart'));
    assert.ok(f.has('lib/features/products/models/product_model.dart'));
  });

  it('registers services and cubits in GetIt above the marker', () => {
    const { files: f, result } = files(input());
    const di = f.get(INJECTION_PATH) ?? '';
    assert.deepEqual(result.modifications, [INJECTION_PATH]);
    assert.match(di, /\.\.registerLazySingleton<IProductService>\(\(\) => ProductService\(sl<NetworkManager>\(\)\)\)/);
    assert.match(di, /\.\.registerFactory<ProductCubit>\(\(\) => ProductCubit\(sl<IProductService>\(\)\)\);/);
    assert.ok(di.indexOf('registerFactory<ProductCubit>') < di.indexOf('// flutter_architect:registrations'));
    assert.match(di, /import 'package:shop\/features\/products\/presentation\/cubit\/product_cubit.dart';/);
    assert.match(f.get('lib/features/products/presentation/pages/products_page.dart') ?? '', /sl<ProductCubit>\(\)\.\.load\(\)/);
  });

  it('uses injectable annotations instead of editing injection.dart', () => {
    const { files: f, result } = files(input({ dependencyInjection: 'get_it_injectable' }));
    assert.equal(f.has(INJECTION_PATH), false);
    assert.match(f.get('lib/features/products/data/services/product_service.dart') ?? '', /@LazySingleton\(as: IProductService\)/);
    assert.match(f.get('lib/features/products/presentation/cubit/product_cubit.dart') ?? '', /@injectable/);
    assert.ok(result.manualSteps.includes('runBuildRunner'));
  });

  it('wires Riverpod through providers and never uses GetIt', () => {
    const { files: f } = files(input({ dependencyInjection: 'riverpod' }));
    const all = [...f.values()].join('\n');
    assert.doesNotMatch(all, /GetIt|sl</);
    assert.match(f.get('lib/features/products/presentation/providers/product_providers.dart') ?? '', /final productServiceProvider = Provider<IProductService>/);
    assert.match(f.get('lib/features/products/presentation/pages/products_page.dart') ?? '', /extends ConsumerWidget/);
  });

  it('wires Provider and manual DI inline', () => {
    assert.match(
      files(input({ dependencyInjection: 'provider' })).files.get('lib/features/products/presentation/pages/products_page.dart') ?? '',
      /ProductCubit\(ProductService\(context\.read<NetworkManager>\(\)\)\)/,
    );
    const manual = files(input({ dependencyInjection: 'manual' })).files.get('lib/features/products/presentation/pages/products_page.dart') ?? '';
    assert.match(manual, /final AppDependencies dependencies;/);
    assert.match(manual, /dependencies\.networkManager/);
  });

  it('uses an in-memory data source without a network package', () => {
    const service = files(input({ network: 'none' })).files.get('lib/features/products/data/services/product_service.dart') ?? '';
    assert.match(service, /In-memory/);
    assert.doesNotMatch(service, /NetworkManager/);
  });

  it('generates only the requested parts and wires to existing ones', () => {
    const { files: f } = files(input({}, { parts: parts({ state: true }), existing: { model: true, data: true, state: false, widget: false } }));
    assert.deepEqual([...f.keys()].sort(), [
      'lib/features/products/presentation/cubit/product_cubit.dart',
      'lib/features/products/presentation/cubit/product_state.dart',
    ]);
    assert.match(f.get('lib/features/products/presentation/cubit/product_cubit.dart') ?? '', /Future<void> load\(\)/);
    const generic = files(input({}, { parts: parts({ state: true }) })).files.get('lib/features/products/presentation/cubit/product_cubit.dart') ?? '';
    assert.match(generic, /Future<void> run\(Future<void> Function\(\) action\)/);
  });

  it('validates impossible combinations', () => {
    assert.deepEqual(validateFeature(input({}, { parts: parts({ pages: ['list'] }) })), ['listNeedsData']);
    assert.deepEqual(validateFeature(input({}, { parts: parts({ pages: ['form'], widget: true }) })), ['pageNeedsModel', 'widgetNeedsModel']);
    assert.deepEqual(validateFeature(input({}, { parts: parts({}) })), ['nothingSelected']);
    assert.deepEqual(validateFeature(input({ dataAccess: 'custom' }, { parts: { ...ALL_PARTS, pages: ['list'] } })), ['listNeedsData']);
  });

  it('builds the item in the form page when every required field is editable', () => {
    const form = files(input({}, { parts: { ...ALL_PARTS, pages: ['form'] } })).files.get('lib/features/products/presentation/pages/product_form_page.dart') ?? '';
    assert.match(form, /final item = ProductModel\(/);
    assert.match(form, /double\.tryParse/);
    const withDate = files(input({}, { fields: parseFields('id: int, at: DateTime').fields, parts: { ...ALL_PARTS, pages: ['form'] } }));
    assert.match(withDate.files.get('lib/features/products/presentation/pages/product_form_page.dart') ?? '', /<String, Object\?>\{/);
  });
});

describe('GetIt registration insertion', () => {
  const source = "import 'package:get_it/get_it.dart';\n\nfinal GetIt sl = GetIt.instance;\n\nvoid configureDependencies() {\n  sl.registerSingleton<AppConfig>(AppConfig.fromEnvironment());\n\n  // flutter_architect:registrations\n}\n";

  it('inserts above the marker and adds imports', () => {
    const result = insertGetItRegistrations(source, 'shop', ['..registerLazySingleton<A>(() => A())', '..registerFactory<B>(() => B())'], ['/a.dart']);
    assert.equal(result.status, 'updated');
    const content = result.status === 'updated' ? result.content : '';
    assert.match(content, /import 'package:shop\/a.dart';\n/);
    assert.match(content, / {2}sl\n {4}\.\.registerLazySingleton<A>\(\(\) => A\(\)\)\n {4}\.\.registerFactory<B>\(\(\) => B\(\)\);\n\n {2}\/\/ flutter_architect:registrations/);
  });

  it('uses a plain call for a single registration', () => {
    const result = insertGetItRegistrations(source, 'shop', ['..registerFactory<B>(() => B())'], []);
    assert.match(result.status === 'updated' ? result.content : '', / {2}sl\.registerFactory<B>\(\(\) => B\(\)\);/);
  });

  it('skips types that are already registered and reports a missing marker', () => {
    assert.deepEqual(insertGetItRegistrations(source, 'shop', ['..registerLazySingleton<AppConfig>(() => x)'], []), { status: 'unchanged' });
    assert.deepEqual(insertGetItRegistrations('void main() {}', 'shop', ['..registerFactory<B>(() => B())'], []), { status: 'marker_missing' });
  });

  it('keeps Windows line endings', () => {
    const result = insertGetItRegistrations(source.replace(/\n/g, '\r\n'), 'shop', ['..registerFactory<B>(() => B())'], []);
    assert.equal(result.status === 'updated' && /[^\r]\n/.test(result.content), false);
  });
});

describe('standalone generators', () => {
  it('names models, pages and widgets centrally', () => {
    assert.equal(modelName('product image').className, 'ProductImageModel');
    assert.equal(modelName('ProductModel').fileName, 'product_model.dart');
    assert.equal(pageName('settings').className, 'SettingsPage');
    assert.equal(pageName('Ayarlar Sayfası').className, 'AyarlarSayfasiPage');
  });

  it('generates each model serialization', () => {
    const fields = parseFields('id: int, created_at: DateTime').fields;
    const manual = generateModel('shop', 'order', 'shared/models', fields, 'manual').operations[0];
    assert.match(manual?.kind === 'file' ? manual.content : '', /DateTime\.parse\(json\['created_at'\] as String\)/);
    const json = generateModel('shop', 'order', 'shared/models', fields, 'json_serializable');
    assert.match(json.operations[0]?.kind === 'file' ? json.operations[0].content : '', /@JsonKey\(name: 'created_at'\)/);
    assert.equal(json.codeGeneration, true);
    const freezed = generateModel('shop', 'order', 'shared/models', fields, 'freezed').operations[0];
    assert.match(freezed?.kind === 'file' ? freezed.content : '', /abstract class OrderModel with _\$OrderModel/);
  });

  it('generates widget kinds', () => {
    const props = parseFields('label: String, onTap: VoidCallback?', { allowWidgetTypes: true }).fields;
    const custom = generateWidget('price badge', 'shared/widgets', 'custom', props).operations[0];
    assert.equal(custom?.path, 'lib/shared/widgets/price_badge.dart');
    assert.match(custom?.kind === 'file' ? custom.content : '', /InkWell\(onTap: onTap, child: Text\(label\)\)/);
    const stateful = generateWidget('rating', 'shared/widgets', 'stateful', []).operations[0];
    assert.match(stateful?.kind === 'file' ? stateful.content : '', /State<Rating> createState/);
    const page = generateEmptyPage('settings', 'features/settings/presentation/pages').operations[0];
    assert.equal(page?.path, 'lib/features/settings/presentation/pages/settings_page.dart');
  });
});

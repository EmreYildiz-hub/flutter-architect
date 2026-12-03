import * as assert from 'node:assert/strict';
import { createConfig, DEFAULT_CHOICES, type ArchitectureChoices } from '../../src/core/config/architectureConfig';
import { featureNames } from '../../src/core/naming/naming';
import { generateArchitecture } from '../../src/generators/architecture/architectureGenerator';
import { generateFeature, validateFeature } from '../../src/generators/feature/featureGenerator';
import { featureChoices, modelGenerationOrder, quickFeatureRequest, quickFeatureState } from '../../src/generators/feature/quickFeature';
import { addNetwork } from '../../src/generators/infrastructure/infrastructure';
import {
  generateCommonWidget,
  suggestedWidgetName,
  supportsDropdownInitialValue,
  WRAPPED_WIDGETS,
  type CommonWidgetInput,
} from '../../src/generators/widget/commonWidget';

const config = (c: Partial<ArchitectureChoices> = {}, features = {}) => ({ ...createConfig({ ...DEFAULT_CHOICES, ...c }), features });

function widget(extra: Partial<CommonWidgetInput> = {}): { path: string; className: string; content: string } {
  const result = generateCommonWidget({ name: 'custom_text_form_field', kind: 'stateless', wraps: 'textFormField', folder: 'shared/widgets', ...extra });
  const op = result.operations[0];
  assert.ok(op && op.kind === 'file');
  return { path: result.path, className: result.className, content: op.content };
}

describe('common widget generator', () => {
  it('names the file in snake_case and the class in PascalCase', () => {
    const w = widget({ name: 'Custom Text Form Field' });
    assert.equal(w.path, 'lib/shared/widgets/custom_text_form_field.dart');
    assert.equal(w.className, 'CustomTextFormField');
    assert.match(w.content, /^import 'package:flutter\/material\.dart';/);
    assert.match(w.content, /class CustomTextFormField extends StatelessWidget \{/);
  });

  it('wires a TextEditingController into TextFormField', () => {
    const { content } = widget();
    assert.match(content, /const CustomTextFormField\(\{\n {4}required this\.textEditingController,/);
    assert.match(content, /super\.key,\n {2}\}\);/);
    assert.match(content, /final TextEditingController textEditingController;/);
    assert.match(content, /return TextFormField\(\n {6}controller: textEditingController,/);
    assert.match(content, /this\.obscureText = false,/);
    assert.match(content, /decoration: InputDecoration\(labelText: labelText, hintText: hintText\),/);
  });

  it('uses widget.<field> inside the State of a stateful widget', () => {
    const { content } = widget({ kind: 'stateful' });
    assert.match(content, /class CustomTextFormField extends StatefulWidget/);
    assert.match(content, /State<CustomTextFormField> createState\(\) => _CustomTextFormFieldState\(\);/);
    assert.match(content, /class _CustomTextFormFieldState extends State<CustomTextFormField>/);
    assert.match(content, /controller: widget\.textEditingController,/);
  });

  it('makes the dropdown generic with items, onChanged and value', () => {
    const { content } = widget({ name: 'custom_dropdown', wraps: 'dropdownButtonFormField' });
    assert.match(content, /class CustomDropdown<T> extends StatelessWidget/);
    assert.match(content, /required this\.items,/);
    assert.match(content, /required this\.onChanged,/);
    assert.match(content, /final List<DropdownMenuItem<T>> items;/);
    assert.match(content, /final ValueChanged<T\?>\? onChanged;/);
    assert.match(content, /return DropdownButtonFormField<T>\(/);
    assert.match(content, /initialValue: value,/);

    const old = widget({ name: 'custom_dropdown', wraps: 'dropdownButtonFormField', dropdownInitialValue: false, kind: 'stateful' });
    assert.match(old.content, /\n {6}value: widget\.value,/);
    assert.match(old.content, /State<CustomDropdown<T>> createState\(\) => _CustomDropdownState<T>\(\);/);
  });

  it('gives buttons onPressed and a text child', () => {
    for (const wraps of ['elevatedButton', 'filledButton', 'outlinedButton', 'textButton'] as const) {
      const { content } = widget({ name: 'primary_button', wraps });
      const flutterWidget = wraps.charAt(0).toUpperCase() + wraps.slice(1);
      assert.match(content, new RegExp(`return ${flutterWidget}\\(`));
      assert.match(content, /required this\.onPressed,/);
      assert.match(content, /required this\.text,/);
      assert.match(content, /final VoidCallback\? onPressed;/);
      assert.match(content, /onPressed: onPressed,/);
      assert.match(content, /child: Text\(text\),/);
    }
  });

  it('honours material_ui projects and the lib/ root folder', () => {
    const w = widget({ materialUi: true, folder: 'features/login/widgets' });
    assert.equal(w.path, 'lib/features/login/widgets/custom_text_form_field.dart');
    assert.match(w.content, /^import 'package:material_ui\/material_ui\.dart';/);
    assert.equal(widget({ folder: '' }).path, 'lib/custom_text_form_field.dart');
  });

  it('suggests names and detects DropdownButtonFormField.initialValue support', () => {
    assert.equal(suggestedWidgetName('textFormField'), 'custom_text_form_field');
    assert.equal(suggestedWidgetName('dropdownButtonFormField'), 'custom_dropdown');
    assert.equal(WRAPPED_WIDGETS.length, 6);
    assert.equal(supportsDropdownInitialValue('^3.9.0'), true);
    assert.equal(supportsDropdownInitialValue('>=3.10.0 <4.0.0'), true);
    assert.equal(supportsDropdownInitialValue('^3.8.1'), false);
    assert.equal(supportsDropdownInitialValue(undefined), false);
  });
});

describe('quick feature scaffold', () => {
  it('uses the project state management or a per-feature override', () => {
    assert.equal(quickFeatureState(config(), 'orders'), 'cubit');
    assert.equal(quickFeatureState(config({ stateManagement: 'bloc' }), 'orders'), 'bloc');
    assert.equal(quickFeatureState(config({ stateManagement: 'both' }), 'orders'), undefined);
    assert.equal(quickFeatureState(config({ stateManagement: 'both' }, { orders: { stateManagement: 'bloc' } }), 'Orders'), 'bloc');
  });

  it('fills the feature folder for the default architecture', () => {
    const c = config();
    const request = quickFeatureRequest(c, 'orders', 'cubit');
    const input = { packageName: 'shop', names: featureNames('orders'), choices: c, state: request.state, fields: [], parts: request.parts };
    assert.deepEqual(validateFeature(input), []);
    const paths = generateFeature(input).operations.map((o) => o.path);
    for (const expected of [
      'lib/features/orders/presentation/cubit/order_cubit.dart',
      'lib/features/orders/presentation/cubit/order_state.dart',
      'lib/features/orders/presentation/pages/orders_page.dart',
      'lib/features/orders/presentation/widgets/order_list_tile.dart',
      'lib/features/orders/data/models/order_model.dart',
    ]) {
      assert.ok(paths.includes(expected), `missing ${expected}`);
    }
    assert.equal(request.parts.registerRoutes, true);
    assert.equal(request.parts.registerDependencies, true);
  });

  it('follows Clean Architecture with Bloc and skips the data layer for custom data access', () => {
    const clean = config({ architecture: 'clean', stateManagement: 'bloc', dataAccess: 'repository_datasource' });
    const request = quickFeatureRequest(clean, 'orders', 'bloc');
    const paths = generateFeature({ packageName: 'shop', names: featureNames('orders'), choices: clean, state: 'bloc', fields: [], parts: request.parts }).operations.map((o) => o.path);
    assert.ok(paths.includes('lib/features/orders/presentation/bloc/order_bloc.dart'));
    assert.ok(paths.includes('lib/features/orders/presentation/bloc/order_event.dart'));
    assert.ok(paths.some((p) => p.startsWith('lib/features/orders/domain/')));

    const custom = quickFeatureRequest(config({ dataAccess: 'custom', routing: 'none', dependencyInjection: 'riverpod' }), 'orders', 'none');
    assert.equal(custom.parts.data, false);
    assert.deepEqual(custom.parts.pages, ['detail']);
    assert.equal(custom.parts.state, false);
    assert.equal(custom.parts.registerRoutes, undefined);
    assert.equal(custom.parts.registerDependencies, false);
  });
});

describe('dio network layer', () => {
  const INTERCEPTORS = [
    'lib/core/network/interceptors/interceptors.dart',
    'lib/core/network/interceptors/auth_interceptor.dart',
    'lib/core/network/interceptors/unauthorized_interceptor.dart',
    'lib/core/network/interceptors/retry_interceptor.dart',
  ];

  it('generates auth, unauthorized and retry interceptors with the architecture', () => {
    const files = new Map(
      generateArchitecture({ packageName: 'shop', choices: DEFAULT_CHOICES }).operations.map((o) => [o.path, o.kind === 'file' ? o.content : '']),
    );
    for (const path of INTERCEPTORS) {
      assert.ok(files.has(path), `missing ${path}`);
    }
    const manager = files.get('lib/core/network/network_manager.dart') ?? '';
    assert.match(manager, /import 'package:shop\/core\/network\/interceptors\/interceptors\.dart';/);
    assert.match(manager, /TokenProvider\? tokenProvider,/);
    assert.match(manager, /if \(tokenProvider != null\) AuthInterceptor\(tokenProvider\),/);
    assert.match(manager, /RetryInterceptor\(dio: _dio, maxRetries: maxRetries\)/);
    assert.match(manager, /401 => /);
    assert.match(files.get('lib/core/network/interceptors/auth_interceptor.dart') ?? '', /'Bearer \$token'/);
    assert.match(files.get('lib/core/network/interceptors/retry_interceptor.dart') ?? '', /\{502, 503, 504\}/);
  });

  it('contains no hard-coded secrets or real endpoints', () => {
    const all = generateArchitecture({ packageName: 'shop', choices: DEFAULT_CHOICES })
      .operations.filter((o) => o.path.startsWith('lib/core/network/'))
      .map((o) => (o.kind === 'file' ? o.content : ''))
      .join('\n');
    assert.doesNotMatch(all, /https?:\/\//);
    assert.doesNotMatch(all, /ApiKey|X-Api-Key|prod_/i);
  });

  it('adds the interceptors when a network layer is added later', () => {
    const result = addNetwork('dio', config({ network: 'none' }), {
      packageName: 'shop',
      di: 'get_it',
      files: new Map(),
      importOf: () => undefined,
    });
    const paths = result.operations.map((o) => o.path);
    for (const path of INTERCEPTORS) {
      assert.ok(paths.includes(path), `missing ${path}`);
    }
    const http = addNetwork('http', config({ network: 'none' }), { packageName: 'shop', di: 'get_it', files: new Map(), importOf: () => undefined });
    assert.ok(!http.operations.some((o) => o.path.includes('/interceptors/')));
  });
});

describe('injectable name clashes', () => {
  it('hides injectable classes that share a name with the feature entity', () => {
    const c = config({ architecture: 'clean', stateManagement: 'bloc', dependencyInjection: 'get_it_injectable', dataAccess: 'repository_datasource' });
    const request = quickFeatureRequest(c, 'orders', 'bloc');
    const ops = generateFeature({ packageName: 'shop', names: featureNames('orders'), choices: c, state: 'bloc', fields: [], parts: request.parts }).operations;
    const withInjectable = ops.filter((o) => o.kind === 'file' && o.content.includes('package:injectable/injectable.dart'));
    assert.ok(withInjectable.length > 0);
    for (const op of withInjectable) {
      assert.ok(op.kind === 'file' && op.content.includes("import 'package:injectable/injectable.dart' hide Order;"), op.path);
    }
    const products = generateFeature({ packageName: 'shop', names: featureNames('products'), choices: c, state: 'bloc', fields: [], parts: request.parts }).operations;
    assert.ok(products.some((o) => o.kind === 'file' && o.content.includes("import 'package:injectable/injectable.dart';")));
  });
});

describe('model generation choice in the quick feature scaffold', () => {
  it('defaults to the saved setting and lists it first', () => {
    const c = config({ modelGeneration: 'json_serializable' });
    assert.equal(quickFeatureRequest(c, 'auth', 'cubit').modelGeneration, 'json_serializable');
    assert.deepEqual(modelGenerationOrder('json_serializable'), ['json_serializable', 'manual', 'freezed']);
    assert.deepEqual(modelGenerationOrder('manual'), ['manual', 'json_serializable', 'freezed']);
    assert.equal(featureChoices(c, {}), c);
    assert.equal(featureChoices(c, { modelGeneration: 'json_serializable' }), c);
  });

  for (const saved of ['json_serializable', 'freezed'] as const) {
    it(`generates a plain Dart class without .g.dart when "normal class" is chosen (saved: ${saved})`, () => {
      const c = config({ modelGeneration: saved });
      const request = quickFeatureRequest(c, 'auth', 'cubit', 'manual');
      const choices = featureChoices(c, request);
      assert.equal(choices.modelGeneration, 'manual');
      const result = generateFeature({ packageName: 'shop', names: featureNames('auth'), choices, state: 'cubit', fields: [], parts: request.parts });
      const model = result.operations.find((o) => o.path.endsWith('/auth_model.dart'));
      assert.ok(model && model.kind === 'file');
      assert.match(model.content, /^class AuthModel \{/m);
      assert.match(model.content, /factory AuthModel\.fromJson\(Map<String, dynamic> json\)/);
      assert.match(model.content, /Map<String, dynamic> toJson\(\)/);
      for (const op of result.operations) {
        assert.ok(op.kind !== 'file' || !/\.g\.dart|\.freezed\.dart|json_annotation|freezed_annotation|@JsonSerializable|@freezed/.test(op.content), op.path);
      }
      assert.ok(!result.packages.some((p) => ['json_serializable', 'freezed', 'build_runner', 'json_annotation'].includes(p.name)));
      assert.ok(!result.manualSteps.includes('runBuildRunner'));
    });
  }

  it('generates json_serializable models with a .g.dart part when chosen', () => {
    const c = config({ modelGeneration: 'manual' });
    const request = quickFeatureRequest(c, 'auth', 'cubit', 'json_serializable');
    const result = generateFeature({ packageName: 'shop', names: featureNames('auth'), choices: featureChoices(c, request), state: 'cubit', fields: [], parts: request.parts });
    const model = result.operations.find((o) => o.path.endsWith('/auth_model.dart'));
    assert.ok(model && model.kind === 'file');
    assert.match(model.content, /part 'auth_model\.g\.dart';/);
    assert.ok(result.manualSteps.includes('runBuildRunner'));
  });
});

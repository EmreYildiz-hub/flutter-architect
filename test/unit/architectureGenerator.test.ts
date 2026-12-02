import * as assert from 'node:assert/strict';
import { DEFAULT_CHOICES, type ArchitectureChoices } from '../../src/core/config/architectureConfig';
import {
  CONFIG_PATH,
  generateArchitecture,
  isFlutterTemplateFile,
} from '../../src/generators/architecture/architectureGenerator';
import { delimited, dartString, imports, titleFromPackageName, usesMaterialUi } from '../../src/generators/architecture/dart';

function generate(c: Partial<ArchitectureChoices> = {}) {
  const { operations, config } = generateArchitecture({ packageName: 'shop', choices: { ...DEFAULT_CHOICES, ...c } });
  const files = new Map(operations.filter((o) => o.kind === 'file').map((o) => [o.path, o.kind === 'file' ? o.content : '']));
  const dirs = operations.filter((o) => o.kind === 'directory').map((o) => o.path);
  return { files, dirs, config };
}

describe('architecture generator', () => {
  it('creates the default pragmatic feature-first structure', () => {
    const { files, dirs } = generate();
    for (const path of [
      'lib/main.dart',
      'lib/app/app.dart',
      'lib/app/bootstrap.dart',
      'lib/core/di/injection.dart',
      'lib/core/network/network_manager.dart',
      'lib/core/network/network_interceptor.dart',
      'lib/core/routing/app_router.dart',
      'lib/core/storage/preferences_storage.dart',
      'lib/core/theme/app_theme.dart',
      'lib/core/utils/app_bloc_observer.dart',
      'lib/core/extensions/context_extensions.dart',
      CONFIG_PATH,
    ]) {
      assert.ok(files.has(path), `missing ${path}`);
    }
    assert.ok(dirs.includes('lib/features'));
    assert.ok(dirs.includes('lib/shared/formatters'));
  });

  it('uses package imports with the pubspec name', () => {
    assert.match(generate().files.get('lib/main.dart') ?? '', /import 'package:shop\/app\/bootstrap.dart';/);
  });

  it('generates no state management files when None is chosen', () => {
    const { files } = generate({ stateManagement: 'none' });
    assert.equal(files.has('lib/core/utils/app_bloc_observer.dart'), false);
    assert.doesNotMatch(files.get('lib/app/bootstrap.dart') ?? '', /Bloc/);
  });

  it('never creates cubit/bloc folders at architecture level', () => {
    const { dirs } = generate({ stateManagement: 'bloc' });
    assert.equal(dirs.some((d) => /cubit|bloc/.test(d)), false);
  });

  it('registers services with GetIt', () => {
    const injection = generate().files.get('lib/core/di/injection.dart') ?? '';
    assert.match(injection, /final GetIt sl = GetIt\.instance;/);
    assert.match(injection, /registerLazySingleton<NetworkManager>/);
    assert.match(injection, /registerLazySingleton<PreferencesStorage>/);
    assert.match(injection, /\/\/ flutter_architect:registrations/);
  });

  it('prepares injectable annotations and code generation', () => {
    const { files } = generate({ dependencyInjection: 'get_it_injectable' });
    assert.match(files.get('lib/core/di/injection.dart') ?? '', /@InjectableInit\(\)/);
    assert.match(files.get('lib/core/di/app_module.dart') ?? '', /@module/);
  });

  it('uses Riverpod providers and no service locator for Riverpod', () => {
    const { files } = generate({ dependencyInjection: 'riverpod' });
    const all = [...files.values()].join('\n');
    assert.doesNotMatch(all, /get_it|GetIt/);
    assert.match(files.get('lib/core/di/providers.dart') ?? '', /final networkManagerProvider = Provider<NetworkManager>/);
    assert.match(files.get('lib/app/bootstrap.dart') ?? '', /ProviderScope/);
  });

  it('uses MultiProvider for Provider', () => {
    const { files } = generate({ dependencyInjection: 'provider' });
    assert.match(files.get('lib/app/bootstrap.dart') ?? '', /MultiProvider\(providers: buildAppProviders\(\)/);
  });

  it('creates no service locator for manual DI', () => {
    const { files } = generate({ dependencyInjection: 'manual' });
    assert.doesNotMatch([...files.values()].join('\n'), /GetIt/);
    assert.match(files.get('lib/app/app.dart') ?? '', /final AppDependencies dependencies;/);
  });

  it('creates no router files when routing is None', () => {
    const { files } = generate({ routing: 'none' });
    assert.equal([...files.keys()].some((p) => p.includes('/routing/')), false);
    assert.match(files.get('lib/app/app.dart') ?? '', /home: const HomePage\(\)/);
  });

  it('creates no network files when network is None', () => {
    const { files } = generate({ network: 'none' });
    assert.equal([...files.keys()].some((p) => p.includes('/network/')), false);
    assert.doesNotMatch(files.get('lib/core/errors/app_exception.dart') ?? '', /NetworkException/);
    assert.doesNotMatch(files.get('lib/core/config/app_config.dart') ?? '', /apiBaseUrl/);
  });

  it('adds the use case base class only for Clean Architecture', () => {
    assert.ok(generate({ architecture: 'clean' }).files.has('lib/core/usecases/usecase.dart'));
    assert.equal(generate().files.has('lib/core/usecases/usecase.dart'), false);
  });

  it('respects custom folder choices', () => {
    const { files, dirs } = generate({ architecture: 'custom', customFolders: ['shared/widgets'] });
    assert.deepEqual(dirs.sort(), ['lib/features', 'lib/shared/widgets']);
    assert.equal(files.has('lib/core/extensions/context_extensions.dart'), false);
  });

  it('writes the chosen theme only', () => {
    const dark = generate({ theme: 'dark' }).files.get('lib/core/theme/app_theme.dart') ?? '';
    assert.match(dark, /get dark/);
    assert.doesNotMatch(dark, /get light/);
  });

  it('keeps feature overrides of a previous config', () => {
    const { config } = generateArchitecture({
      packageName: 'shop',
      choices: DEFAULT_CHOICES,
      previousConfig: { ...DEFAULT_CHOICES, $schemaVersion: 1, features: { orders: { stateManagement: 'bloc' } } },
    });
    assert.deepEqual(config.features, { orders: { stateManagement: 'bloc' } });
  });

  it('only produces safe relative paths', () => {
    for (const { files } of [generate(), generate({ architecture: 'clean', dependencyInjection: 'get_it_injectable' })]) {
      for (const path of files.keys()) {
        assert.doesNotMatch(path, /^\/|\.\.|\\/);
      }
    }
  });

  it('recognises untouched flutter create template files only', () => {
    const template = 'class MyHomePage extends StatefulWidget {}\nvoid _incrementCounter() {}';
    assert.equal(isFlutterTemplateFile('lib/main.dart', template), true);
    assert.equal(isFlutterTemplateFile('lib/main.dart', 'void main() {}'), false);
    assert.equal(isFlutterTemplateFile('test/widget_test.dart', "testWidgets('Counter increments smoke test'"), true);
    assert.equal(isFlutterTemplateFile('lib/other.dart', template), false);
  });
});

describe('Dart emit helpers', () => {
  it('sorts imports with dart: first', () => {
    assert.equal(
      imports({ packageName: 'shop', appTitle: 'Shop' }, ['/b.dart', 'package:a/a.dart', 'dart:io', false]),
      "import 'dart:io';\n\nimport 'package:a/a.dart';\nimport 'package:shop/b.dart';",
    );
  });

  it('wraps lists like dart format', () => {
    assert.equal(delimited(2, 'return [', ['a', 'b'], '];'), '  return [a, b];');
    const long = delimited(2, 'return [', ['x'.repeat(40), 'y'.repeat(40)], '];');
    assert.equal(long, `  return [\n    ${'x'.repeat(40)},\n    ${'y'.repeat(40)},\n  ];`);
  });

  it('escapes Dart strings and builds titles', () => {
    assert.equal(dartString("it's $5"), "'it\\'s \\$5'");
    assert.equal(titleFromPackageName('my_shop_app'), 'My Shop App');
  });
});

describe('Material import (Flutter 3.47+ material_ui)', () => {
  const material = (materialUi: boolean) =>
    generateArchitecture({ packageName: 'shop', choices: DEFAULT_CHOICES, materialUi }).operations
      .filter((o) => o.kind === 'file')
      .map((o) => (o.kind === 'file' ? o.content : ''))
      .join('\n');

  it('uses package:material_ui when the project depends on it', () => {
    const all = material(true);
    assert.match(all, /import 'package:material_ui\/material_ui.dart';/);
    assert.doesNotMatch(all, /package:flutter\/material.dart/);
  });

  it('keeps package:flutter/material.dart otherwise', () => {
    const all = material(false);
    assert.match(all, /import 'package:flutter\/material.dart';/);
    assert.doesNotMatch(all, /material_ui/);
  });

  it('detects material_ui from the pubspec', () => {
    assert.equal(usesMaterialUi({ dependencies: { flutter: {}, material_ui: {} } }), true);
    assert.equal(usesMaterialUi({ dependencies: { flutter: {} } }), false);
  });
});

import * as assert from 'node:assert/strict';
import { analyzeProject, detectLayout } from '../../src/analyzers/projectAnalyzer';
import { createConfig, DEFAULT_CHOICES } from '../../src/core/config/architectureConfig';
import { parsePubspec } from '../../src/core/flutter/pubspec';
import { parseFields } from '../../src/core/naming/fields';
import { featureNames } from '../../src/core/naming/naming';
import { generateFeature } from '../../src/generators/feature/featureGenerator';
import { ALL_PARTS } from '../../src/generators/feature/featureSpec';
import {
  parseBundle,
  render,
  renderTemplate,
  SENTINEL_NAME,
  SENTINEL_PACKAGE,
  TemplateError,
  templateVariables,
  toTemplate,
  unknownVariables,
} from '../../src/templates/templateEngine';

const PUBSPEC = parsePubspec(`name: shop
dependencies:
  flutter:
    sdk: flutter
  cupertino_icons: ^1.0.8
  dio: ^5.0.0
  equatable: ^2.0.0
  get_it: ^8.0.0
  go_router: ^16.0.0
  provider: ^6.0.0
dev_dependencies:
  flutter_test:
    sdk: flutter
`);

describe('Project Analyzer', () => {
  const files = new Map([
    ['lib/main.dart', "import 'package:flutter/material.dart';\nimport 'package:shop/di/injection.config.dart';\nimport 'package:shop/app.dart';\nimport 'package:shop/missing.dart';\nimport 'package:http/http.dart';\nimport 'package:get_it/get_it.dart';\nimport 'package:provider/provider.dart';\n"],
    ['lib/app.dart', "import 'widgets/button.dart';\nimport '../outside.dart';\npart 'app.g.dart';\npart 'app_extra.dart';\n"],
    ['lib/widgets/button.dart', "import 'package:dio/dio.dart';\n"],
    ['test/app_test.dart', "import 'package:flutter_test/flutter_test.dart';\nimport 'package:shop/app.dart';\n"],
  ]);
  const directories = ['lib/widgets', 'lib/widget', 'lib/features', 'lib/features/product', 'lib/features/products', 'lib/Utils', 'lib/utils'];
  const report = analyzeProject({ pubspec: PUBSPEC, files, directories });
  const of = (kind: string) => report.findings.filter((f) => f.kind === kind);

  it('finds broken package and relative imports and missing parts, but not generated parts', () => {
    assert.deepEqual(
      of('brokenImport').map((f) => [f.path, f.line, f.subject]),
      [
        ['lib/app.dart', 2, '../outside.dart'],
        ['lib/app.dart', 4, 'app_extra.dart'],
        ['lib/main.dart', 4, 'package:shop/missing.dart'],
      ],
    );
  });

  it('finds imported packages that are not declared', () => {
    assert.deepEqual(of('undeclaredPackage').map((f) => f.subject), ['http']);
  });

  it('finds unused dependencies, ignoring sdk and implicit packages', () => {
    assert.deepEqual(of('unusedDependency').map((f) => [f.subject, f.severity]), [
      ['equatable', 'warning'],
      ['go_router', 'warning'],
    ]);
  });

  it('marks unused packages planned by the architecture as info', () => {
    const planned = analyzeProject({ pubspec: PUBSPEC, files, directories, expectedPackages: ['equatable'] });
    assert.equal(planned.findings.find((f) => f.subject === 'equatable')?.severity, 'info');
  });

  it('finds duplicate folders and similar features', () => {
    assert.deepEqual(of('duplicateFolder').map((f) => [f.subject, f.other]).sort(), [
      ['lib/Utils', 'lib/utils'],
      ['lib/widget', 'lib/widgets'],
    ]);
    assert.deepEqual(of('similarFeature').map((f) => [f.subject, f.other]), [['lib/features/product', 'lib/features/products']]);
  });

  it('reports several DI packages and a missing configuration', () => {
    const di = of('multipleDependencyInjection');
    assert.equal(di.length, 1);
    assert.deepEqual(di[0]?.subject.split(', ').sort(), ['get_it', 'provider']);
    assert.equal(of('noArchitectureConfig').length, 1);
  });

  it('compares the configuration with files and packages', () => {
    const config = createConfig({ ...DEFAULT_CHOICES, routing: 'auto_route' });
    const withConfig = analyzeProject({ pubspec: PUBSPEC, files, directories, config, expectedFiles: ['lib/core/di/injection.dart', 'lib/app.dart'] });
    assert.deepEqual(withConfig.findings.filter((f) => f.kind === 'missingArchitectureFile').map((f) => f.subject), ['lib/core/di/injection.dart']);
    assert.deepEqual(withConfig.findings.filter((f) => f.kind === 'configMismatch').map((f) => f.subject), ['routing: auto_route']);
  });

  it('orders findings by severity and counts files', () => {
    const severities = report.findings.map((f) => f.severity);
    assert.deepEqual(severities, [...severities].sort((a, b) => ['error', 'warning', 'info'].indexOf(a) - ['error', 'warning', 'info'].indexOf(b)));
    assert.deepEqual(report.counts, { dartFiles: 4, libFiles: 3, testFiles: 1 });
  });

  it('detects the folder structure', () => {
    assert.equal(detectLayout(['lib/features', 'lib/features/a', 'lib/features/a/data', 'lib/features/a/domain']), 'clean');
    assert.equal(detectLayout(['lib/features', 'lib/features/a']), 'feature_first');
    assert.equal(detectLayout(['lib/screens', 'lib/models', 'lib/services']), 'layer_first');
    assert.equal(detectLayout([]), 'flat');
  });
});

describe('Template engine', () => {
  it('renders placeholders and rejects unknown ones', () => {
    const vars = templateVariables('Order Items', 'my_app');
    assert.equal(render('{{entity.pascal}}Cubit in {{ feature.snake }} of {{package}}', vars), 'OrderItemCubit in order_items of my_app');
    assert.throws(() => render('{{entity.plural}}', vars), (e: unknown) => e instanceof TemplateError && e.detail === 'entity.plural');
  });

  it('keeps rendered paths inside lib/ or test/', () => {
    const vars = templateVariables('x', 'app');
    assert.throws(() => renderTemplate([{ path: '../evil.dart', content: '' }], vars), TemplateError);
    assert.throws(() => renderTemplate([{ path: 'android/app/build.gradle', content: '' }], vars), TemplateError);
    assert.deepEqual(renderTemplate([{ path: 'lib/{{feature.snake}}/a.dart', content: '{{entity.camel}}' }], vars), [
      { kind: 'file', path: 'lib/x/a.dart', content: 'x' },
    ]);
  });

  it('round-trips a built-in feature: template + new name == direct generation', () => {
    const fields = parseFields('id: int, name: String').fields;
    const generate = (name: string, pkg: string) =>
      generateFeature({ packageName: pkg, names: featureNames(name), choices: DEFAULT_CHOICES, state: 'cubit', fields, parts: { ...ALL_PARTS, registerDependencies: false, pages: ['list', 'detail', 'form'] } }).operations;
    const template = generate(SENTINEL_NAME, SENTINEL_PACKAGE).map((o) => ({ path: toTemplate(o.path), content: toTemplate(o.kind === 'file' ? o.content : '') }));
    assert.deepEqual(unknownVariables(template), []);
    assert.equal(template.some((f) => /zq|Zq/.test(f.path + f.content)), false, 'no sentinel left behind');
    const rendered = renderTemplate(template, templateVariables('order items', 'shop'));
    assert.deepEqual(rendered, generate('order items', 'shop'));
  });

  it('validates imported bundles', () => {
    const ok = { $schemaVersion: 1, name: 'Team page', description: '', files: [{ path: 'lib/{{feature.snake}}/p.dart', content: 'x' }] };
    assert.equal(parseBundle(ok).name, 'Team page');
    for (const bad of [
      null,
      { ...ok, $schemaVersion: 2 },
      { ...ok, name: '' },
      { ...ok, files: [] },
      { ...ok, files: [{ path: '../../.ssh/id_rsa', content: '' }] },
      { ...ok, files: [{ path: 'lib/a.dart' }] },
      { ...ok, files: Array.from({ length: 201 }, (_, i) => ({ path: `lib/${i}.dart`, content: '' })) },
    ]) {
      assert.throws(() => parseBundle(bad), TemplateError, JSON.stringify(bad)?.slice(0, 60));
    }
  });
});

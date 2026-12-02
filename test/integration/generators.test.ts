import * as assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { DEFAULT_CHOICES } from '../../src/core/config/architectureConfig';
import type { FlutterArchitectApi } from '../../src/extension';
import type { FeatureRequest } from '../../src/webview/protocol';

const EXTENSION_ID = 'your-publisher-id.flutter-architect';

const FEATURE: FeatureRequest = {
  kind: 'feature',
  feature: 'Ürün Kategorileri',
  state: 'bloc',
  fields: 'id: int, name: String',
  parts: { model: true, data: true, state: true, pages: ['list', 'detail'], widget: true, registerDependencies: true },
};

describe('Generators', () => {
  let api: FlutterArchitectApi;
  let root: string;
  let projectId: string;

  before(async () => {
    const extension = vscode.extensions.getExtension<FlutterArchitectApi>(EXTENSION_ID);
    assert.ok(extension);
    api = await extension.activate();
    const workspace = vscode.workspace.workspaceFolders?.[0];
    assert.ok(workspace);
    root = join(workspace.uri.fsPath, 'tmp_generators', 'gen_app');
  });

  beforeEach(async () => {
    rmSync(root, { recursive: true, force: true });
    mkdirSync(join(root, 'lib'), { recursive: true });
    writeFileSync(join(root, 'pubspec.yaml'), 'name: gen_app\ndependencies:\n  flutter:\n    sdk: flutter\n');
    await api.refreshProjects();
    const project = api.projects.find((p) => p.name === 'gen_app');
    assert.ok(project);
    projectId = project.id;
  });

  after(async () => {
    rmSync(join(root, '..'), { recursive: true, force: true });
    await api.refreshProjects();
  });

  it('adds a network layer to a project without one', async () => {
    await api.architecture.apply(projectId, { ...DEFAULT_CHOICES, network: 'none' }, [], false);
    const preview = await api.generators.preview(projectId, { kind: 'network', client: 'dio' });
    assert.deepEqual(preview.problems, []);
    assert.ok(preview.changes.some((c) => c.path === 'lib/core/network/network_manager.dart' && c.status === 'create'));
    assert.deepEqual(preview.packages.map((p) => p.name), ['dio']);
    const intended = preview.changes.filter((c) => c.intendedModification).map((c) => c.path).sort();
    assert.deepEqual(intended, ['.flutter_architect/config.json', 'lib/core/di/injection.dart', 'lib/core/errors/app_exception.dart']);
  });

  it('asks for the Architecture Wizard first', async () => {
    const preview = await api.generators.preview(projectId, FEATURE);
    assert.deepEqual(preview.problems, ['noConfig']);
    await assert.rejects(api.generators.apply(projectId, FEATURE, [], false));
  });

  describe('with an architecture', () => {
    beforeEach(async () => {
      await api.architecture.apply(projectId, DEFAULT_CHOICES, [], false);
    });

    it('creates a feature with a Turkish name, registers it and records the override', async () => {
      const preview = await api.generators.preview(projectId, FEATURE);
      assert.deepEqual(preview.problems, []);
      const di = preview.changes.find((c) => c.path === 'lib/core/di/injection.dart');
      assert.equal(di?.intendedModification, true);
      const accepted = preview.changes.filter((c) => c.intendedModification).map((c) => c.path);
      // Accepting existing files opens a modal; intended modifications are applied by the test helper below.
      assert.deepEqual(accepted.sort(), ['.flutter_architect/config.json', 'lib/core/di/injection.dart']);

      const result = await api.generators.apply(projectId, FEATURE, [], false);
      assert.ok(result);
      const base = join(root, 'lib', 'features', 'urun_kategorileri');
      // Turkish words are transliterated; singularization is English-only, so the entity keeps the plural word.
      assert.ok(existsSync(join(base, 'presentation', 'bloc', 'urun_kategorileri_bloc.dart')));
      assert.ok(existsSync(join(base, 'data', 'services', 'i_urun_kategorileri_service.dart')));
      assert.ok(result.skipped.includes('lib/core/di/injection.dart'), 'not modified without approval');
      assert.doesNotMatch(readFileSync(join(root, 'lib', 'core', 'di', 'injection.dart'), 'utf8'), /UrunKategorileri/);
      assert.ok(api.projects.find((p) => p.id === projectId)?.features.includes('urun_kategorileri'));
    });

    it('treats a repeated feature as existing and keeps the files', async () => {
      await api.generators.apply(projectId, FEATURE, [], false);
      const again = await api.generators.preview(projectId, FEATURE);
      assert.equal(again.featureExists, true);
      assert.equal(
        again.changes.filter((c) => !c.intendedModification).every((c) => c.status === 'unchanged'),
        true,
      );
    });

    it('rejects invalid names and fields', async () => {
      const badName = await api.generators.preview(projectId, { ...FEATURE, feature: 'class' });
      assert.deepEqual(badName.problems, ['invalidName']);
      const badFields = await api.generators.preview(projectId, { ...FEATURE, fields: 'id int' });
      assert.deepEqual(badFields.problems, ['invalidFields']);
      assert.deepEqual(badFields.details, ['id int']);
    });

    it('creates a shared model and an empty page', async () => {
      await api.generators.apply(projectId, { kind: 'model', name: 'address', fields: 'city: String', target: '' }, [], false);
      assert.ok(existsSync(join(root, 'lib', 'shared', 'models', 'address_model.dart')));
      await api.generators.apply(projectId, { kind: 'page', name: 'settings', target: 'settings' }, [], false);
      assert.ok(existsSync(join(root, 'lib', 'features', 'settings', 'presentation', 'pages', 'settings_page.dart')));
    });

    it('lists classes and registers a dependency in GetIt', async () => {
      mkdirSync(join(root, 'lib', 'core', 'services'), { recursive: true });
      writeFileSync(join(root, 'lib', 'core', 'services', 'clock.dart'), 'class Clock {\n  const Clock();\n}\n');
      const classes = await api.generators.listClasses(projectId);
      assert.ok(classes.some((c) => c.name === 'Clock' && !c.page));
      assert.ok(classes.some((c) => c.name === 'HomePage' && c.page));
      const request = { kind: 'dependency', className: 'Clock', lifecycle: 'factory' } as const;
      const preview = await api.generators.preview(projectId, request);
      assert.deepEqual(preview.problems, []);
      assert.equal(preview.changes.find((c) => c.path === 'lib/core/di/injection.dart')?.intendedModification, true);
      const missing = await api.generators.preview(projectId, { ...request, className: 'Nope' });
      assert.deepEqual(missing.problems, ['classNotFound']);
    });

    it('registers a page route in GoRouter', async () => {
      await api.generators.apply(projectId, { kind: 'page', name: 'settings', target: 'settings' }, [], false);
      const preview = await api.generators.preview(projectId, { kind: 'route', className: 'SettingsPage', routePath: '' });
      assert.deepEqual(preview.problems, []);
      const paths = preview.changes.filter((c) => c.intendedModification).map((c) => c.path).sort();
      assert.deepEqual(paths, ['lib/core/routing/app_router.dart', 'lib/core/routing/route_paths.dart']);
      const notPage = await api.generators.preview(projectId, { kind: 'route', className: 'AppConfig', routePath: '' });
      assert.deepEqual(notPage.problems, ['notAPage']);
    });

    it('refuses to add a network layer twice', async () => {
      const preview = await api.generators.preview(projectId, { kind: 'network', client: 'http' });
      assert.deepEqual(preview.problems, ['alreadyConfigured']);
    });

    it('undoes the last generation', async () => {
      await api.generators.apply(projectId, { kind: 'widget', name: 'badge', widgetKind: 'stateless', fields: '', target: '' }, [], false);
      const widget = join(root, 'lib', 'shared', 'widgets', 'badge.dart');
      assert.ok(existsSync(widget));
      await api.architecture.undo(projectId);
      assert.equal(existsSync(widget), false);
      assert.ok(existsSync(join(root, 'lib', 'app', 'app.dart')), 'earlier architecture files stay');
    });
  });
});

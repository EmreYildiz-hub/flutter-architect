import * as assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { FlutterArchitectV1 } from '../../src/api/v1';
import { DEFAULT_CHOICES } from '../../src/core/config/architectureConfig';
import type { FlutterArchitectApi } from '../../src/extension';

const MAIN = 'void main() {} // mine\n';

describe('API v1', () => {
  let full: FlutterArchitectApi;
  let api: FlutterArchitectV1;
  let root: string;
  let id: string;

  const rejects = (promise: Promise<unknown>, code: string) =>
    assert.rejects(promise, (e: Error & { code?: string }) => {
      assert.equal(e.code, code, e.message);
      assert.ok(e.message.length > 0);
      return true;
    });

  before(async () => {
    const extension = vscode.extensions.getExtension<FlutterArchitectApi>('EmreY.flutter-architect');
    assert.ok(extension);
    full = await extension.activate();
    api = full.v1;
    const workspace = vscode.workspace.workspaceFolders?.[0];
    assert.ok(workspace);
    root = join(workspace.uri.fsPath, 'tmp_api', 'api_app');
  });

  beforeEach(async () => {
    rmSync(root, { recursive: true, force: true });
    mkdirSync(join(root, 'lib'), { recursive: true });
    writeFileSync(join(root, 'pubspec.yaml'), 'name: api_app\nenvironment:\n  sdk: ^3.5.0\ndependencies:\n  flutter:\n    sdk: flutter\n');
    writeFileSync(join(root, 'lib', 'main.dart'), MAIN);
    const project = (await api.projects()).find((p) => p.name === 'api_app');
    assert.ok(project);
    assert.equal(project.choices, undefined);
    id = project.id;
  });

  after(async () => {
    rmSync(join(root, '..'), { recursive: true, force: true });
    await full.refreshProjects();
  });

  it('lists every option with texts in the asked language', () => {
    const tr = api.options('tr');
    const en = api.options('en');
    assert.equal(api.version, 1);
    assert.deepEqual(tr.map((o) => o.key), en.map((o) => o.key));
    assert.equal(en.find((o) => o.key === 'stateManagement')?.default, 'cubit');
    assert.notEqual(tr.find((o) => o.key === 'architecture')?.title, 'Architecture');
    for (const option of [...tr, ...en]) {
      assert.ok(option.values.some((v) => v.id === option.default));
      assert.ok(option.values.every((v) => v.title && v.description && !v.title.startsWith('option.')), option.key);
    }
    assert.deepEqual(JSON.parse(JSON.stringify(tr)), tr);
  });

  it('previews without writing', async () => {
    const preview = await api.preview(id, { stateManagement: 'bloc' });
    assert.ok(preview.create.includes('.flutter_architect/config.json'));
    assert.ok(preview.kept.includes('lib/main.dart'));
    assert.ok(preview.missingPackages.includes('flutter_bloc'));
    assert.ok(!existsSync(join(root, '.flutter_architect')));
  });

  it('applies, keeps existing files and undoes only its own run', async () => {
    await rejects(api.undo(id), 'nothingToUndo');
    const result = await api.apply(id, {});
    assert.ok(result.written.includes('.flutter_architect/config.json'));
    assert.ok(result.kept.includes('lib/main.dart'));
    assert.equal(result.packages.state, 'not_requested');
    assert.equal(readFileSync(join(root, 'lib', 'main.dart'), 'utf8'), MAIN);
    const saved = (await api.projects()).find((p) => p.id === id);
    assert.equal(saved?.choices?.routing, DEFAULT_CHOICES.routing);
    assert.equal(saved?.canUndo, true);

    assert.deepEqual((await api.undo(id)).kept, []);
    assert.ok(!existsSync(join(root, '.flutter_architect', 'config.json')));
    assert.equal(readFileSync(join(root, 'lib', 'main.dart'), 'utf8'), MAIN);

    await full.architecture.apply(id, DEFAULT_CHOICES, [], false);
    await rejects(api.undo(id), 'nothingToUndo');
    assert.ok(existsSync(join(root, '.flutter_architect', 'config.json')));
  });

  it('refuses bad choices, other architectures and parallel writes', async () => {
    await rejects(api.preview(id, { stateManagement: 'redux' }), 'invalidChoice');
    await rejects(api.preview(id, { colour: 'red' } as never), 'invalidChoice');
    await rejects(api.preview('file:///nowhere', {}), 'projectMissing');
    const first = api.apply(id, {});
    await rejects(api.apply(id, {}), 'busy');
    await first;
    await rejects(api.apply(id, { stateManagement: 'bloc' }), 'alreadyConfigured');
    const again = await api.preview(id, {});
    assert.deepEqual(again.create, []);
  });

  it('creates a feature without touching shared files', async () => {
    await rejects(api.applyFeature(id, { name: 'orders' }), 'invalidFeature');
    await api.apply(id, { stateManagement: 'both' });
    const injection = join(root, 'lib', 'core', 'di', 'injection.dart');
    const before = readFileSync(injection, 'utf8');
    await rejects(api.previewFeature(id, { name: 'orders' }), 'stateNeeded');
    await rejects(api.previewFeature(id, { name: '1 class', state: 'cubit' }), 'invalidFeature');
    const preview = await api.previewFeature(id, { name: 'orders', state: 'cubit' });
    assert.ok(preview.create.every((p) => p.includes('orders') || p.includes('order')), preview.create.join());
    const result = await api.applyFeature(id, { name: 'orders', state: 'cubit' });
    assert.ok(result.written.some((p) => p.startsWith('lib/features/orders/')));
    assert.ok(result.kept.includes('lib/core/di/injection.dart'), result.kept.join());
    assert.equal(readFileSync(injection, 'utf8'), before);
    assert.ok((await api.projects()).find((p) => p.id === id)?.features.includes('orders'));
    await api.undo(id);
    assert.ok(!existsSync(join(root, 'lib', 'features', 'orders', 'cubit')));
    assert.ok(existsSync(join(root, '.flutter_architect', 'config.json')));
  });
});

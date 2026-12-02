import * as assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { DEFAULT_CHOICES } from '../../src/core/config/architectureConfig';
import type { FlutterArchitectApi } from '../../src/extension';

const EXTENSION_ID = 'your-publisher-id.flutter-architect';

const TEMPLATE_MAIN = `import 'package:flutter/material.dart';

void main() => runApp(const MyApp());

class MyApp extends StatelessWidget {
  const MyApp({super.key});
  @override
  Widget build(BuildContext context) => const MaterialApp(home: MyHomePage());
}

class MyHomePage extends StatefulWidget {
  const MyHomePage({super.key});
  @override
  State<MyHomePage> createState() => _MyHomePageState();
}

class _MyHomePageState extends State<MyHomePage> {
  int _counter = 0;
  void _incrementCounter() => setState(() => _counter++);
  @override
  Widget build(BuildContext context) => Text('$_counter');
}
`;

describe('Architecture Wizard', () => {
  let api: FlutterArchitectApi;
  let root: string;
  let projectId: string;

  before(async () => {
    const extension = vscode.extensions.getExtension<FlutterArchitectApi>(EXTENSION_ID);
    assert.ok(extension);
    api = await extension.activate();
    const workspace = vscode.workspace.workspaceFolders?.[0];
    assert.ok(workspace);
    root = join(workspace.uri.fsPath, 'tmp_wizard', 'wizard_app');
  });

  beforeEach(async () => {
    rmSync(root, { recursive: true, force: true });
    mkdirSync(join(root, 'lib'), { recursive: true });
    writeFileSync(
      join(root, 'pubspec.yaml'),
      'name: wizard_app\nenvironment:\n  sdk: ^3.5.0\ndependencies:\n  flutter:\n    sdk: flutter\n  dio: ^5.9.0\n',
    );
    writeFileSync(join(root, 'lib', 'main.dart'), TEMPLATE_MAIN);
    await api.refreshProjects();
    const project = api.projects.find((p) => p.name === 'wizard_app');
    assert.ok(project, `temporary project detected: ${JSON.stringify(api.projects.map((p) => p.label))} ${String((await vscode.workspace.findFiles('**/pubspec.yaml')).map((u) => u.path))}`);
    projectId = project.id;
  });

  after(async () => {
    rmSync(join(root, '..'), { recursive: true, force: true });
    await api.refreshProjects();
  });

  it('previews without writing anything', async () => {
    const preview = await api.architecture.preview(projectId, DEFAULT_CHOICES);
    const main = preview.changes.find((c) => c.path === 'lib/main.dart');
    assert.equal(main?.status, 'conflict');
    assert.equal(main?.templateFile, true);
    assert.ok(preview.changes.some((c) => c.path === 'lib/app/app.dart' && c.status === 'create'));
    assert.deepEqual(
      preview.packages.filter((p) => p.installed).map((p) => p.name),
      ['dio'],
    );
    assert.equal(existsSync(join(root, 'lib', 'app')), false);
  });

  it('creates the architecture, keeps unapproved files and can undo', async () => {
    const result = await api.architecture.apply(projectId, DEFAULT_CHOICES, [], false);
    assert.ok(result);
    assert.equal(readFileSync(join(root, 'lib', 'main.dart'), 'utf8'), TEMPLATE_MAIN);
    assert.ok(existsSync(join(root, 'lib', 'core', 'di', 'injection.dart')));
    assert.ok(existsSync(join(root, '.flutter_architect', 'config.json')));
    assert.equal(result.packages.state, 'not_requested');
    assert.ok(result.packages.added.includes('go_router'));
    assert.equal(api.projects.find((p) => p.id === projectId)?.config?.stateManagement, 'cubit');

    const undo = await api.architecture.undo(projectId);
    assert.deepEqual(undo.failures, []);
    assert.equal(existsSync(join(root, 'lib', 'app')), false);
    assert.equal(existsSync(join(root, '.flutter_architect')), false);
    assert.equal(readFileSync(join(root, 'lib', 'main.dart'), 'utf8'), TEMPLATE_MAIN);
  });

  it('is idempotent: a second run finds everything unchanged', async () => {
    const choices = { ...DEFAULT_CHOICES, stateManagement: 'bloc' as const, routing: 'none' as const };
    await api.architecture.apply(projectId, choices, [], false);
    const preview = await api.architecture.preview(projectId, choices);
    const statuses = new Set(preview.changes.filter((c) => c.path !== 'lib/main.dart').map((c) => c.status));
    assert.deepEqual([...statuses], ['unchanged']);
  });

  it('generates only what was chosen (no routing, no network, no state)', async () => {
    const choices = { ...DEFAULT_CHOICES, stateManagement: 'none' as const, routing: 'none' as const, network: 'none' as const };
    await api.architecture.apply(projectId, choices, [], false);
    assert.equal(existsSync(join(root, 'lib', 'core', 'routing')), false);
    assert.equal(existsSync(join(root, 'lib', 'core', 'network')), false);
    assert.equal(existsSync(join(root, 'lib', 'core', 'utils', 'app_bloc_observer.dart')), false);
  });

  it('opens a dry run report without touching the project', async () => {
    await api.architecture.dryRun(projectId, DEFAULT_CHOICES);
    const editor = vscode.window.activeTextEditor;
    assert.equal(editor?.document.languageId, 'markdown');
    assert.match(editor?.document.getText() ?? '', /wizard_app/);
    assert.equal(existsSync(join(root, 'lib', 'app')), false);
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
  });

  it('refuses unknown projects', async () => {
    await assert.rejects(api.architecture.preview('file:///nope', DEFAULT_CHOICES));
  });
});

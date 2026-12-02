import * as assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { DEFAULT_CHOICES } from '../../src/core/config/architectureConfig';
import type { FlutterArchitectApi } from '../../src/extension';
import { CommandIds } from '../../src/commands/commandIds';

const EXTENSION_ID = 'your-publisher-id.flutter-architect';

describe('Project analysis and templates', () => {
  let api: FlutterArchitectApi;
  let root: string;
  let projectId: string;

  before(async () => {
    const extension = vscode.extensions.getExtension<FlutterArchitectApi>(EXTENSION_ID);
    assert.ok(extension);
    api = await extension.activate();
    const workspace = vscode.workspace.workspaceFolders?.[0];
    assert.ok(workspace);
    root = join(workspace.uri.fsPath, 'tmp_phase5', 'p5_app');
    rmSync(root, { recursive: true, force: true });
    mkdirSync(join(root, 'lib'), { recursive: true });
    writeFileSync(join(root, 'pubspec.yaml'), 'name: p5_app\ndependencies:\n  flutter:\n    sdk: flutter\n  dio: ^5.9.0\n');
    await api.refreshProjects();
    const project = api.projects.find((p) => p.name === 'p5_app');
    assert.ok(project);
    projectId = project.id;
  });

  after(async () => {
    rmSync(join(root, '..'), { recursive: true, force: true });
    await api.refreshProjects();
  });

  it('analyzes a project without changing it', async () => {
    writeFileSync(join(root, 'lib', 'main.dart'), "import 'package:p5_app/missing.dart';\nimport 'package:http/http.dart';\n");
    const report = await api.analyzer.analyze(projectId);
    const kinds = report.findings.map((f) => f.kind);
    assert.ok(kinds.includes('brokenImport'));
    assert.ok(kinds.includes('undeclaredPackage'));
    assert.ok(kinds.includes('unusedDependency'));
    assert.ok(kinds.includes('noArchitectureConfig'));
    assert.equal(existsSync(join(root, '.flutter_architect')), false);
  });

  it('creates a template from the built-in feature and generates from it', async () => {
    await api.architecture.apply(projectId, DEFAULT_CHOICES, [], false);
    await api.refreshProjects();
    const id = await api.templates.createFromBuiltIn(projectId, 'Team Feature', 'Our feature', 'feature');
    assert.equal(id, 'team_feature');
    const list = await api.templates.list(projectId);
    assert.deepEqual(list.map((t) => [t.id, t.name]), [['team_feature', 'Team Feature']]);
    assert.ok((list[0]?.files ?? 0) > 5);
    assert.ok(existsSync(join(root, '.flutter_architect', 'templates', 'team_feature', 'files', 'lib', 'features', '{{feature.snake}}')));

    const request = { kind: 'template', templateId: 'team_feature', name: 'order items' } as const;
    const preview = await api.generators.preview(projectId, request);
    assert.deepEqual(preview.problems, []);
    assert.ok(preview.changes.some((c) => c.path === 'lib/features/order_items/presentation/cubit/order_item_cubit.dart'));
    await api.generators.apply(projectId, request, [], false);
    assert.ok(existsSync(join(root, 'lib', 'features', 'order_items', 'data', 'models', 'order_item_model.dart')));

    const second = await api.templates.createFromBuiltIn(projectId, 'Team Feature', '', 'cubit');
    assert.equal(second, 'team_feature_2', 'never overwrites an existing template');
  });

  it('reports template placeholders that do not exist', async () => {
    const dir = join(root, '.flutter_architect', 'templates', 'broken', 'files', 'lib');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(root, '.flutter_architect', 'templates', 'broken', 'template.json'), '{"name":"Broken"}');
    writeFileSync(join(dir, 'a.dart'), '{{entity.plural}}');
    const preview = await api.generators.preview(projectId, { kind: 'template', templateId: 'broken', name: 'x' });
    assert.deepEqual(preview.problems, ['templateError']);
    assert.match(preview.details[0] ?? '', /entity\.plural/);
  });

  it('opens the analysis section from the command', async () => {
    await vscode.commands.executeCommand(CommandIds.analyzeProject);
    const dashboards = () =>
      vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('flutterArchitect.dashboard'));
    for (let i = 0; i < 100 && dashboards().length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(dashboards().length, 1);
    await vscode.window.tabGroups.close(dashboards());
  });
});

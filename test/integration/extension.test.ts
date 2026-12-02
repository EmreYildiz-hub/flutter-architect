import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { CommandIds } from '../../src/commands/commandIds';
import type { FlutterArchitectApi } from '../../src/extension';

const EXTENSION_ID = 'your-publisher-id.flutter-architect';

function dashboardTabs(): vscode.Tab[] {
  return vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter((tab) => tab.input instanceof vscode.TabInputWebview && tab.input.viewType.endsWith('flutterArchitect.dashboard'));
}

async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe('Flutter Architect extension', () => {
  let api: FlutterArchitectApi;

  before(async () => {
    const extension = vscode.extensions.getExtension<FlutterArchitectApi>(EXTENSION_ID);
    assert.ok(extension, 'extension is installed');
    api = await extension.activate();
  });

  afterEach(async () => {
    await vscode.window.tabGroups.close(dashboardTabs());
  });

  it('registers every command', async () => {
    const registered = new Set(await vscode.commands.getCommands(true));
    for (const id of Object.values(CommandIds)) {
      assert.ok(registered.has(id), `missing command ${id}`);
    }
  });

  it('detects the Flutter fixture and ignores the Dart-only package', async () => {
    await api.refreshProjects();
    const projects = api.projects.filter((p) => !p.label.includes('tmp_wizard'));
    assert.equal(projects.length, 1);
    const project = projects[0];
    assert.equal(project?.name, 'fixture_app');
    assert.deepEqual(project?.stack?.stateManagement, ['flutter_bloc']);
    assert.deepEqual(project?.stack?.routing, ['go_router']);
    assert.equal(project?.hasArchitectureConfig, false);
  });

  it('opens a single dashboard and can reopen it after closing', async () => {
    await vscode.commands.executeCommand(CommandIds.openDashboard);
    await vscode.commands.executeCommand(CommandIds.openSettings);
    await waitFor(() => dashboardTabs().length === 1);

    await vscode.window.tabGroups.close(dashboardTabs());
    await waitFor(() => dashboardTabs().length === 0);

    await vscode.commands.executeCommand(CommandIds.openDashboard, 'documentation');
    await waitFor(() => dashboardTabs().length === 1);
  });

  it('opens the wizard from Initialize Architecture', async () => {
    await vscode.commands.executeCommand(CommandIds.initializeArchitecture);
    await waitFor(() => dashboardTabs().length === 1);
  });

  it('opens the dashboard for planned capabilities instead of failing', async () => {
    await vscode.commands.executeCommand(CommandIds.createCubit);
    await waitFor(() => dashboardTabs().length === 1);
  });

  it('ignores invalid section arguments', async () => {
    await vscode.commands.executeCommand(CommandIds.openDashboard, '<script>');
    await waitFor(() => dashboardTabs().length === 1);
  });
});

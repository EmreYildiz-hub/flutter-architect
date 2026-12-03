import * as assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { CommandIds } from '../../src/commands/commandIds';
import { DEFAULT_CHOICES } from '../../src/core/config/architectureConfig';
import type { FlutterArchitectApi } from '../../src/extension';

const EXTENSION_ID = 'EmreY.flutter-architect';

type Window = Record<string, unknown>;

/**
 * Replaces the dialogs the quick commands use with scripted answers:
 * input boxes return `inputs` in order, quick picks select the item whose
 * `value` is next in `picks`, modal messages press their first button.
 */
function scriptDialogs(inputs: string[], picks: string[]): { errors: string[]; restore: () => void } {
  const window = vscode.window as unknown as Window;
  const names = ['showInputBox', 'showQuickPick', 'showInformationMessage', 'showWarningMessage', 'showErrorMessage'];
  const original = new Map(names.map((n) => [n, window[n]]));
  const errors: string[] = [];
  const firstButton = (...args: unknown[]) => {
    const options = args[1];
    const modal = typeof options === 'object' && options !== null && (options as { modal?: boolean }).modal === true;
    return Promise.resolve(modal ? args[2] : undefined);
  };
  Object.assign(window, {
    showInputBox: () => Promise.resolve(inputs.shift()),
    showQuickPick: (items: readonly { value?: unknown }[]) => {
      const wanted = picks.shift();
      return Promise.resolve(items.find((i) => i.value === wanted));
    },
    showInformationMessage: firstButton,
    showWarningMessage: firstButton,
    showErrorMessage: (message: string) => {
      errors.push(message);
      return Promise.resolve(undefined);
    },
  });
  return {
    errors,
    restore: () => {
      for (const [name, fn] of original) {
        window[name] = fn;
      }
    },
  };
}

describe('Quick generators (Explorer / Command Palette)', () => {
  let api: FlutterArchitectApi;
  let root: string;
  let projectId: string;

  before(async () => {
    const extension = vscode.extensions.getExtension<FlutterArchitectApi>(EXTENSION_ID);
    assert.ok(extension);
    api = await extension.activate();
    const workspace = vscode.workspace.workspaceFolders?.[0];
    assert.ok(workspace);
    root = join(workspace.uri.fsPath, 'tmp_quick', 'quick_app');
    rmSync(root, { recursive: true, force: true });
    mkdirSync(join(root, 'lib'), { recursive: true });
    writeFileSync(join(root, 'pubspec.yaml'), 'name: quick_app\nenvironment:\n  sdk: ^3.9.0\ndependencies:\n  flutter:\n    sdk: flutter\n');
    await api.refreshProjects();
    const project = api.projects.find((p) => p.name === 'quick_app');
    assert.ok(project);
    projectId = project.id;
    await api.architecture.apply(projectId, { ...DEFAULT_CHOICES, stateManagement: 'both' }, [], false);
    await api.refreshProjects();
  });

  after(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    rmSync(join(root, '..'), { recursive: true, force: true });
    await api.refreshProjects();
  });

  it('contributes both commands to the Explorer context menu', () => {
    const manifest = vscode.extensions.getExtension(EXTENSION_ID)?.packageJSON as {
      contributes: { menus: Record<string, { command: string }[]> };
    };
    const explorer = manifest.contributes.menus['explorer/context']?.map((m) => m.command) ?? [];
    assert.ok(explorer.includes(CommandIds.scaffoldFeature));
    assert.ok(explorer.includes(CommandIds.createCommonWidget));
  });

  it('scaffolds a feature from its name (asking Cubit or Bloc when the project uses both)', async () => {
    const dialogs = scriptDialogs(['orders'], ['bloc', 'manual']);
    try {
      await vscode.commands.executeCommand(CommandIds.scaffoldFeature, vscode.Uri.file(join(root, 'lib')));
    } finally {
      dialogs.restore();
    }
    assert.deepEqual(dialogs.errors, []);
    const feature = join(root, 'lib', 'features', 'orders');
    for (const file of [
      'presentation/bloc/order_bloc.dart',
      'presentation/bloc/order_event.dart',
      'presentation/bloc/order_state.dart',
      'presentation/pages/orders_page.dart',
      'presentation/pages/order_detail_page.dart',
      'presentation/widgets/order_list_tile.dart',
      'data/models/order_model.dart',
    ]) {
      assert.ok(existsSync(join(feature, file)), `missing ${file}`);
    }
    assert.match(readFileSync(join(root, 'lib', 'core', 'di', 'injection.dart'), 'utf8'), /OrderBloc/);
    const model = readFileSync(join(feature, 'data/models/order_model.dart'), 'utf8');
    assert.match(model, /class OrderModel \{/);
    assert.doesNotMatch(model, /\.g\.dart/);
  });

  it('asks json_serializable or a plain class and remembers the choice', async () => {
    const dialogs = scriptDialogs(['profiles'], ['cubit', 'json_serializable']);
    try {
      await vscode.commands.executeCommand(CommandIds.scaffoldFeature, vscode.Uri.file(join(root, 'lib')));
    } finally {
      dialogs.restore();
    }
    assert.deepEqual(dialogs.errors, []);
    const model = readFileSync(join(root, 'lib', 'features', 'profiles', 'data', 'models', 'profile_model.dart'), 'utf8');
    assert.match(model, /part 'profile_model\.g\.dart';/);
    const saved = JSON.parse(readFileSync(join(root, '.flutter_architect', 'config.json'), 'utf8')) as { modelGeneration: string };
    assert.equal(saved.modelGeneration, 'json_serializable');
    assert.equal(api.projects.find((p) => p.id === projectId)?.config?.modelGeneration, 'json_serializable');
  });

  it('creates a common widget in the clicked folder', async () => {
    const folder = join(root, 'lib', 'shared', 'widgets');
    mkdirSync(folder, { recursive: true });
    const dialogs = scriptDialogs(['custom_text_form_field'], ['stateless', 'textFormField']);
    try {
      await vscode.commands.executeCommand(CommandIds.createCommonWidget, vscode.Uri.file(folder));
    } finally {
      dialogs.restore();
    }
    assert.deepEqual(dialogs.errors, []);
    const content = readFileSync(join(folder, 'custom_text_form_field.dart'), 'utf8');
    assert.match(content, /class CustomTextFormField extends StatelessWidget/);
    assert.match(content, /required this\.textEditingController/);
    assert.match(content, /return TextFormField\(/);
    assert.match(content, /controller: textEditingController/);
  });

  it('creates a generic stateful dropdown in lib/shared/widgets from the Command Palette', async () => {
    const dialogs = scriptDialogs(['custom_dropdown'], ['stateful', 'dropdownButtonFormField']);
    try {
      await vscode.commands.executeCommand(CommandIds.createCommonWidget);
    } finally {
      dialogs.restore();
    }
    assert.deepEqual(dialogs.errors, []);
    const content = readFileSync(join(root, 'lib', 'shared', 'widgets', 'custom_dropdown.dart'), 'utf8');
    assert.match(content, /class CustomDropdown<T> extends StatefulWidget/);
    assert.match(content, /initialValue: widget\.value/);
  });
});

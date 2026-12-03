import * as vscode from 'vscode';
import { CommandIds, type CommandId } from '../commands/commandIds';
import { CAPABILITIES } from '../core/features/featureCatalog';
import type { ProjectStore } from '../core/flutter/projectStore';
import { translator } from '../settings/extensionSettings';

const ICONS: Partial<Record<CommandId, string>> = {
  [CommandIds.openDashboard]: 'layout',
  [CommandIds.initializeArchitecture]: 'wand',
  [CommandIds.createFeature]: 'package',
  [CommandIds.scaffoldFeature]: 'new-folder',
  [CommandIds.createCubit]: 'symbol-class',
  [CommandIds.createBloc]: 'symbol-event',
  [CommandIds.createService]: 'server-process',
  [CommandIds.createModel]: 'symbol-structure',
  [CommandIds.createWidget]: 'symbol-misc',
  [CommandIds.createCommonWidget]: 'symbol-color',
  [CommandIds.createPage]: 'file',
  [CommandIds.registerDependency]: 'plug',
  [CommandIds.generateRouting]: 'type-hierarchy',
  [CommandIds.analyzeProject]: 'search',
  [CommandIds.openSettings]: 'settings-gear',
};

/** Sidebar list of the extension's capabilities. */
export class QuickActionsProvider implements vscode.TreeDataProvider<vscode.TreeItem>, vscode.Disposable {
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changeEmitter.event;
  private readonly subscription: { dispose(): void };

  constructor(private readonly store: ProjectStore) {
    this.subscription = store.onDidChange(() => this.refresh());
  }

  refresh(): void {
    this.changeEmitter.fire();
  }

  getTreeItem(element: vscode.TreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): vscode.TreeItem[] {
    const t = translator();
    const items: vscode.TreeItem[] = [];

    if (!this.store.loading && this.store.projects.length === 0) {
      const empty = new vscode.TreeItem(t('tree.noProject'));
      empty.iconPath = new vscode.ThemeIcon('info');
      items.push(empty);
    }

    for (const capability of CAPABILITIES) {
      const item = new vscode.TreeItem(t(capability.titleKey));
      item.tooltip = t(capability.descriptionKey);
      item.iconPath = new vscode.ThemeIcon(ICONS[capability.command] ?? 'circle-outline');
      item.command = { command: capability.command, title: t(capability.titleKey) };
      if (capability.status === 'planned') {
        item.description = t('badge.planned');
      }
      items.push(item);
    }
    return items;
  }

  dispose(): void {
    this.subscription.dispose();
    this.changeEmitter.dispose();
  }
}

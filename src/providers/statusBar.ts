import * as vscode from 'vscode';
import { CommandIds } from '../commands/commandIds';
import type { ProjectStore } from '../core/flutter/projectStore';
import { readSettings, translator } from '../settings/extensionSettings';

/** Status bar entry shown while a Flutter project is open. */
export class StatusBarController implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem('flutterArchitect.status', vscode.StatusBarAlignment.Left, 0);
  private readonly subscription: { dispose(): void };

  constructor(private readonly store: ProjectStore) {
    this.item.name = 'Flutter Architect';
    this.item.command = CommandIds.openDashboard;
    this.subscription = store.onDidChange(() => this.update());
    this.update();
  }

  update(): void {
    const active = this.store.active;
    if (!readSettings().showStatusBarItem || !active) {
      this.item.hide();
      return;
    }
    const t = translator();
    this.item.text = `$(layers) ${active.name}`;
    this.item.tooltip = `${t('app.name')} — ${active.label}\n${t('statusBar.tooltip')}`;
    this.item.show();
  }

  dispose(): void {
    this.subscription.dispose();
    this.item.dispose();
  }
}

import * as vscode from 'vscode';
import { CAPABILITIES, type Capability } from '../core/features/featureCatalog';
import { isSectionId } from '../core/features/sections';
import { translator } from '../settings/extensionSettings';
import { DashboardPanel, type DashboardDependencies } from '../webview/DashboardPanel';
import { CommandIds, type CommandId } from './commandIds';
import { QuickGenerators } from './quickGenerators';

type Handler = (...args: unknown[]) => unknown;

/** Wraps a handler so that no failure is ever swallowed silently. */
function guarded(id: CommandId, handler: Handler, log: vscode.LogOutputChannel): Handler {
  return async (...args: unknown[]) => {
    try {
      return await handler(...args);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.error(`Command ${id} failed: ${message}`);
      void vscode.window.showErrorMessage(translator()('error.unexpected', { message }));
      return undefined;
    }
  };
}

function plannedHandler(capability: Capability, deps: DashboardDependencies): Handler {
  return () => {
    DashboardPanel.show(deps, capability.section);
    const t = translator();
    void vscode.window.showInformationMessage(t('notice.planned', { feature: t(capability.titleKey) }));
  };
}

export function registerCommands(deps: DashboardDependencies): vscode.Disposable[] {
  const quick = new QuickGenerators(deps);
  const handlers = new Map<CommandId, Handler>([
    [
      CommandIds.openDashboard,
      (section?: unknown) => {
        DashboardPanel.show(deps, isSectionId(section) ? section : undefined);
      },
    ],
    [CommandIds.openSettings, () => DashboardPanel.show(deps, 'settings')],
    [CommandIds.initializeArchitecture, () => DashboardPanel.show(deps, 'architecture')],
    [CommandIds.createFeature, () => DashboardPanel.show(deps, 'features')],
    [CommandIds.scaffoldFeature, (target?: unknown) => quick.scaffoldFeature(target)],
    [CommandIds.createCubit, () => DashboardPanel.show(deps, 'generators', 'cubit')],
    [CommandIds.createBloc, () => DashboardPanel.show(deps, 'generators', 'bloc')],
    [CommandIds.createService, () => DashboardPanel.show(deps, 'generators', 'service')],
    [CommandIds.createModel, () => DashboardPanel.show(deps, 'generators', 'model')],
    [CommandIds.createWidget, () => DashboardPanel.show(deps, 'generators', 'widget')],
    [CommandIds.createCommonWidget, (target?: unknown) => quick.createCommonWidget(target)],
    [CommandIds.createPage, () => DashboardPanel.show(deps, 'generators', 'page')],
    [CommandIds.registerDependency, () => DashboardPanel.show(deps, 'generators', 'dependency')],
    [CommandIds.generateRouting, () => DashboardPanel.show(deps, 'generators', 'routing')],
    [CommandIds.analyzeProject, () => DashboardPanel.show(deps, 'analysis')],
    [
      CommandIds.refreshProjects,
      () =>
        vscode.window.withProgress(
          { location: { viewId: 'flutterArchitect.quickActions' } },
          () => deps.store.refresh(),
        ),
    ],
  ]);

  for (const capability of CAPABILITIES) {
    if (capability.status === 'planned') {
      handlers.set(capability.command, plannedHandler(capability, deps));
    } else if (!handlers.has(capability.command)) {
      throw new Error(`Capability ${capability.command} is marked available but has no handler.`);
    }
  }

  return [...handlers].map(([id, handler]) =>
    vscode.commands.registerCommand(id, guarded(id, handler, deps.log)),
  );
}

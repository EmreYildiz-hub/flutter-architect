import * as vscode from 'vscode';
import { createApiV1, type FlutterArchitectV1 } from './api/v1';
import { registerCommands } from './commands/registerCommands';
import { detectFlutterProjects } from './core/flutter/projectDetector';
import type { ProjectSummary } from './core/flutter/projectSummary';
import { ProjectStore } from './core/flutter/projectStore';
import { QuickActionsProvider } from './providers/quickActionsProvider';
import { AnalyzerService } from './services/analyzerService';
import { ArchitectureService } from './services/architectureService';
import { ChangeRunner } from './services/changeRunner';
import { GeneratorService } from './services/generatorService';
import { TemplateService } from './services/templateService';
import { PREVIEW_SCHEME, PreviewDocumentProvider } from './services/previewDocuments';
import { StatusBarController } from './providers/statusBar';
import { affectsExtensionSettings } from './settings/extensionSettings';
import { DashboardPanel, type DashboardDependencies } from './webview/DashboardPanel';

const ACTIVE_PROJECT_KEY = 'flutterArchitect.activeProjectId';
const REFRESH_DEBOUNCE_MS = 400;

/** Companion extensions use `v1`; the other members are internal and exposed for integration tests. */
export interface FlutterArchitectApi {
  readonly v1: FlutterArchitectV1;
  readonly projects: readonly ProjectSummary[];
  refreshProjects(): Promise<void>;
  readonly architecture: ArchitectureService;
  readonly generators: GeneratorService;
  readonly analyzer: AnalyzerService;
  readonly templates: TemplateService;
}

export function activate(context: vscode.ExtensionContext): FlutterArchitectApi {
  const log = vscode.window.createOutputChannel('Flutter Architect', { log: true });

  const store = new ProjectStore(
    () =>
      detectFlutterProjects((pubspec, error) => {
        log.warn(`Could not read ${pubspec.fsPath}: ${String(error)}`);
      }),
    context.workspaceState.get<string>(ACTIVE_PROJECT_KEY),
  );

  const previews = new PreviewDocumentProvider();
  const runner = new ChangeRunner(log, previews, context.workspaceState);
  const architecture = new ArchitectureService(store, runner);
  const templates = new TemplateService(architecture);
  const generators = new GeneratorService(store, architecture, runner, templates);
  const analyzer = new AnalyzerService(architecture);

  const deps: DashboardDependencies = {
    analyzer,
    templates,
    architecture,
    generators,
    runner,
    extensionUri: context.extensionUri,
    extensionId: context.extension.id,
    version: String((context.extension.packageJSON as { version?: unknown }).version ?? ''),
    store,
    log,
  };

  const quickActions = new QuickActionsProvider(store);
  const statusBar = new StatusBarController(store);

  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleRefresh = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      store.refresh().catch((error: unknown) => log.error(`Project scan failed: ${String(error)}`));
    }, REFRESH_DEBOUNCE_MS);
  };

  const pubspecWatcher = vscode.workspace.createFileSystemWatcher('**/{pubspec.yaml,.flutter_architect/config.json}');

  context.subscriptions.push(
    log,
    previews,
    vscode.workspace.registerTextDocumentContentProvider(PREVIEW_SCHEME, previews),
    quickActions,
    statusBar,
    pubspecWatcher,
    vscode.window.registerTreeDataProvider('flutterArchitect.quickActions', quickActions),
    vscode.window.registerWebviewPanelSerializer(DashboardPanel.viewType, {
      deserializeWebviewPanel: async (panel) => DashboardPanel.revive(panel, deps),
    }),
    ...registerCommands(deps),
    store.onDidChange(() => {
      void context.workspaceState.update(ACTIVE_PROJECT_KEY, store.activeId);
      void vscode.commands.executeCommand('setContext', 'flutterArchitect.hasFlutterProject', store.projects.length > 0);
    }),
    pubspecWatcher.onDidCreate(scheduleRefresh),
    pubspecWatcher.onDidChange(scheduleRefresh),
    pubspecWatcher.onDidDelete(scheduleRefresh),
    vscode.workspace.onDidChangeWorkspaceFolders(scheduleRefresh),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (affectsExtensionSettings(event)) {
        quickActions.refresh();
        statusBar.update();
        DashboardPanel.currentPanel?.refresh();
      }
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => DashboardPanel.currentPanel?.refresh()),
    { dispose: () => clearTimeout(refreshTimer) },
    { dispose: () => DashboardPanel.currentPanel?.dispose() },
  );

  store.refresh().catch((error: unknown) => log.error(`Project scan failed: ${String(error)}`));
  log.info(`Flutter Architect ${deps.version} activated.`);

  return {
    v1: createApiV1({ store, architecture, generators, runner }),
    get projects() {
      return store.projects;
    },
    refreshProjects: () => store.refresh(),
    architecture,
    generators,
    analyzer,
    templates,
  };
}

export function deactivate(): void {
  // All resources are registered in context.subscriptions and disposed by VS Code.
}

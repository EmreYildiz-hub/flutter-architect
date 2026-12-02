import * as vscode from 'vscode';
import { CAPABILITIES } from '../core/features/featureCatalog';
import type { SectionId } from '../core/features/sections';
import type { ProjectStore } from '../core/flutter/projectStore';
import { getMessages } from '../localization/i18n';
import { currentLocale, readSettings, translator, updateSetting } from '../settings/extensionSettings';
import type { AnalysisReport } from '../analyzers/projectAnalyzer';
import type { AnalyzerService } from '../services/analyzerService';
import type { ArchitectureService } from '../services/architectureService';
import { UserFacingError, type ChangeRunner } from '../services/changeRunner';
import type { GeneratorService } from '../services/generatorService';
import type { TemplateService } from '../services/templateService';
import { createFlutterProject } from '../services/newProjectService';
import { buildDashboardHtml, createNonce } from './html';
import {
  parseWebviewMessage,
  type DashboardDocument,
  type DashboardState,
  type GeneratorTab,
  type HostMessage,
  type WebviewMessage,
} from './protocol';

export interface DashboardDependencies {
  readonly templates: TemplateService;
  readonly analyzer: AnalyzerService;
  readonly architecture: ArchitectureService;
  readonly generators: GeneratorService;
  readonly runner: ChangeRunner;
  readonly extensionUri: vscode.Uri;
  readonly extensionId: string;
  readonly version: string;
  readonly store: ProjectStore;
  readonly log: vscode.LogOutputChannel;
}

/** `vsce package` lower-cases these file names, so both spellings are tried (case-sensitive file systems). */
const DOCUMENT_FILES: Readonly<Record<DashboardDocument, readonly string[]>> = {
  readme: ['README.md', 'readme.md'],
  changelog: ['CHANGELOG.md', 'changelog.md'],
};

/** The single Flutter Architect dashboard panel. */
export class DashboardPanel implements vscode.Disposable {
  static readonly viewType = 'flutterArchitect.dashboard';
  private static current: DashboardPanel | undefined;

  private readonly disposables: vscode.Disposable[] = [];
  private ready = false;
  private readonly reports = new Map<string, AnalysisReport>();
  private pendingSection: { section: SectionId; tab?: GeneratorTab } | undefined;

  static get currentPanel(): DashboardPanel | undefined {
    return DashboardPanel.current;
  }

  /** Opens (or reveals) the dashboard, optionally on a given section. */
  static show(deps: DashboardDependencies, section?: SectionId, tab?: GeneratorTab): DashboardPanel {
    if (DashboardPanel.current) {
      DashboardPanel.current.panel.reveal(undefined, false);
    } else {
      const panel = vscode.window.createWebviewPanel(
        DashboardPanel.viewType,
        translator()('app.name'),
        vscode.ViewColumn.Active,
        DashboardPanel.webviewOptions(deps.extensionUri),
      );
      DashboardPanel.current = new DashboardPanel(panel, deps);
    }
    if (section) {
      DashboardPanel.current.navigate(section, tab);
    }
    return DashboardPanel.current;
  }

  /** Restores a panel that VS Code kept open across a window reload. */
  static revive(panel: vscode.WebviewPanel, deps: DashboardDependencies): void {
    DashboardPanel.current?.dispose();
    panel.webview.options = DashboardPanel.webviewOptions(deps.extensionUri);
    DashboardPanel.current = new DashboardPanel(panel, deps);
  }

  private static webviewOptions(extensionUri: vscode.Uri): vscode.WebviewOptions & vscode.WebviewPanelOptions {
    return {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(extensionUri, 'dist', 'webview'),
        vscode.Uri.joinPath(extensionUri, 'media'),
      ],
    };
  }

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly deps: DashboardDependencies,
  ) {
    this.panel.iconPath = vscode.Uri.joinPath(deps.extensionUri, 'media', 'icons', 'activity.svg');
    this.panel.webview.html = this.renderHtml();
    this.disposables.push(
      this.panel.onDidDispose(() => this.dispose()),
      this.panel.webview.onDidReceiveMessage((raw: unknown) => {
        void this.handleMessage(raw);
      }),
      deps.store.onDidChange(() => this.postState()),
    );
  }

  navigate(section: SectionId, tab?: GeneratorTab): void {
    const target = tab ? { section, tab } : { section };
    if (this.ready) {
      void this.post({ type: 'navigate', ...target });
    } else {
      this.pendingSection = target;
    }
  }

  /** Re-sends the full state, e.g. after a language change. */
  refresh(): void {
    this.panel.title = translator()('app.name');
    this.postState();
  }

  dispose(): void {
    if (DashboardPanel.current === this) {
      DashboardPanel.current = undefined;
    }
    this.ready = false;
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
    this.panel.dispose();
  }

  private renderHtml(): string {
    const webview = this.panel.webview;
    const asset = (...segments: string[]) =>
      webview.asWebviewUri(vscode.Uri.joinPath(this.deps.extensionUri, ...segments)).toString();
    return buildDashboardHtml({
      cspSource: webview.cspSource,
      scriptUri: asset('dist', 'webview', 'dashboard.js'),
      styleUri: asset('media', 'styles', 'dashboard.css'),
      nonce: createNonce(),
      lang: currentLocale(),
      title: translator()('app.name'),
    });
  }

  private buildState(): DashboardState {
    const { store } = this.deps;
    const locale = currentLocale();
    return {
      version: this.deps.version,
      locale,
      messages: getMessages(locale),
      settings: readSettings(),
      capabilities: CAPABILITIES,
      projects: store.projects,
      ...(store.activeId !== undefined && { activeProjectId: store.activeId }),
      loading: store.loading,
      canUndo: store.activeId !== undefined && this.deps.runner.canUndo(store.activeId),
      trusted: vscode.workspace.isTrusted,
    };
  }

  private postState(): void {
    if (this.ready) {
      void this.post({ type: 'state', state: this.buildState() });
    }
  }

  private async post(message: HostMessage): Promise<void> {
    try {
      await this.panel.webview.postMessage(message);
    } catch (error) {
      // The panel can be disposed while a message is in flight; that is not an error for the user.
      this.deps.log.debug(`Dashboard message not delivered: ${String(error)}`);
    }
  }

  private async openDocument(document: DashboardDocument): Promise<void> {
    for (const name of DOCUMENT_FILES[document]) {
      const uri = vscode.Uri.joinPath(this.deps.extensionUri, name);
      try {
        await vscode.workspace.fs.stat(uri);
      } catch {
        continue;
      }
      await vscode.commands.executeCommand('markdown.showPreview', uri);
      return;
    }
    throw new Error(`${DOCUMENT_FILES[document].join(' / ')} not found in the extension folder.`);
  }

  private async sendTemplates(projectId: string): Promise<void> {
    await this.post({ type: 'templates/list', projectId, templates: await this.deps.templates.list(projectId) });
  }

  private async handleMessage(raw: unknown): Promise<void> {
    const message = parseWebviewMessage(raw);
    if (!message) {
      this.deps.log.warn(`Ignored invalid dashboard message: ${JSON.stringify(raw)}`);
      return;
    }
    try {
      await this.dispatch(message);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      this.deps.log.error(`Dashboard action "${message.type}" failed: ${text}`);
      if (message.type.startsWith('wizard/') || message.type.startsWith('generator/') || message.type.startsWith('analysis/') || message.type.startsWith('templates/')) {
        await this.post({ type: 'wizard/error', message: text });
      }
      void vscode.window.showErrorMessage(
        error instanceof UserFacingError ? text : translator()('error.unexpected', { message: text }),
      );
    }
  }

  private async dispatch(message: WebviewMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        this.ready = true;
        this.postState();
        if (this.pendingSection) {
          await this.post({ type: 'navigate', ...this.pendingSection });
          this.pendingSection = undefined;
        }
        return;
      case 'refresh':
        await this.deps.store.refresh();
        return;
      case 'runCommand':
        await vscode.commands.executeCommand(message.command);
        return;
      case 'selectProject':
        if (!this.deps.store.select(message.projectId)) {
          this.deps.log.warn(`Unknown project selected from dashboard: ${message.projectId}`);
        }
        return;
      case 'updateSetting':
        await updateSetting(message.update);
        return;
      case 'openDocument':
        await this.openDocument(message.document);
        return;
      case 'createFlutterProject':
        await createFlutterProject(this.deps.log);
        return;
      case 'wizard/preview': {
        const preview = await this.deps.architecture.preview(message.projectId, message.choices);
        await this.post({ type: 'wizard/preview', preview });
        return;
      }
      case 'wizard/dryRun':
        await this.deps.architecture.dryRun(message.projectId, message.choices);
        return;
      case 'wizard/diff':
        await this.deps.architecture.showDiff(message.projectId, message.choices, message.path);
        return;
      case 'wizard/apply': {
        const result = await this.deps.architecture.apply(
          message.projectId,
          message.choices,
          message.acceptedConflicts,
          message.installPackages,
        );
        await this.post(result ? { type: 'wizard/result', result } : { type: 'wizard/idle' });
        this.postState();
        return;
      }
      case 'wizard/undo': {
        const { failures } = await this.deps.architecture.undo(message.projectId);
        await this.post({ type: 'wizard/undone', keptFiles: failures });
        this.postState();
        return;
      }
      case 'generator/preview': {
        const preview = await this.deps.generators.preview(message.projectId, message.request);
        await this.post({ type: 'generator/preview', preview });
        return;
      }
      case 'templates/list':
        await this.sendTemplates(message.projectId);
        return;
      case 'templates/create': {
        const id = await this.deps.templates.createFromBuiltIn(message.projectId, message.name, message.description, message.source);
        await this.sendTemplates(message.projectId);
        await this.deps.templates.reveal(message.projectId, id);
        return;
      }
      case 'templates/import':
        if (await this.deps.templates.importBundle(message.projectId)) {
          await this.sendTemplates(message.projectId);
        }
        return;
      case 'templates/export':
        await this.deps.templates.exportBundle(message.projectId, message.id);
        return;
      case 'templates/delete':
        if (await this.deps.templates.remove(message.projectId, message.id)) {
          await this.sendTemplates(message.projectId);
        }
        return;
      case 'templates/reveal':
        await this.deps.templates.reveal(message.projectId, message.id);
        return;
      case 'analysis/run': {
        const report = await this.deps.analyzer.analyze(message.projectId);
        this.reports.set(message.projectId, report);
        await this.post({ type: 'analysis/report', projectId: message.projectId, report });
        return;
      }
      case 'analysis/export': {
        const report = this.reports.get(message.projectId) ?? (await this.deps.analyzer.analyze(message.projectId));
        await this.deps.analyzer.exportReport(report);
        return;
      }
      case 'openFile':
        await this.deps.analyzer.openFile(message.projectId, message.path, message.line);
        return;
      case 'generator/classes': {
        const classes = await this.deps.generators.listClasses(message.projectId);
        await this.post({ type: 'generator/classes', projectId: message.projectId, classes });
        return;
      }
      case 'generator/diff':
        await this.deps.generators.showDiff(message.projectId, message.request, message.path);
        return;
      case 'generator/apply': {
        const result = await this.deps.generators.apply(
          message.projectId,
          message.request,
          message.acceptedConflicts,
          message.installPackages,
        );
        await this.post(result ? { type: 'generator/result', result } : { type: 'wizard/idle' });
        this.postState();
        return;
      }
      case 'wizard/buildRunner':
        this.deps.architecture.runBuildRunner(message.projectId);
        return;
      case 'openVsCodeSettings':
        await vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${this.deps.extensionId}`);
        return;
    }
  }
}

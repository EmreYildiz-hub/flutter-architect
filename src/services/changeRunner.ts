import * as vscode from 'vscode';
import {
  applyPlan,
  CancelledError,
  revertJournal,
  TransactionError,
  type ChangePlan,
  type FileOperation,
  type TransactionJournal,
} from '../core/filesystem/fileTransaction';
import type { NodeFileSystem } from '../core/filesystem/nodeFileSystem';
import { pubAddArguments, type PackageStatus } from '../core/package_manager/packageRequirements';
import { isFlutterTemplateFile } from '../generators/architecture/architectureGenerator';
import { translator } from '../settings/extensionSettings';
import { runProcess } from '../utils/process';
import type { GenerationResult, ManualStepId, PreviewChange } from '../webview/protocol';
import { formatOperations, type FormatResult } from './dartFormatter';
import { isMissingExecutable, resolveFlutterTools } from './flutterSdk';
import type { PreviewDocumentProvider } from './previewDocuments';

/** Raised for problems the user can fix; the message is already localized. */
export class UserFacingError extends Error {}

export interface ApplyRequest {
  readonly projectId: string;
  readonly root: vscode.Uri;
  readonly fs: NodeFileSystem;
  readonly plan: ChangePlan;
  readonly acceptedConflicts: readonly string[];
  readonly missingPackages: readonly PackageStatus[];
  readonly installPackages: boolean;
  readonly codeGeneration: boolean;
  readonly manualSteps: readonly ManualStepId[];
  readonly snippets: readonly string[];
  /** Outcome of formatting the generated code before the preview. */
  readonly formatted: GenerationResult['formatted'];
}

/**
 * Shared engine of every generator: preview mapping, diff, apply with
 * explicit consent, dart format, package installation and undo.
 */
const MAX_PERSISTED_UNDO = 4 * 1024 * 1024;

/**
 * Writing files and running Flutter/Dart tools is only allowed in trusted
 * workspaces (VS Code Restricted Mode keeps the extension read-only).
 */
export function ensureTrusted(): void {
  if (!vscode.workspace.isTrusted) {
    throw new UserFacingError(translator()('trust.required'));
  }
}

export class ChangeRunner {
  private readonly journals = new Map<string, TransactionJournal>();
  private readonly runs = new Map<string, number>();

  constructor(
    private readonly log: vscode.LogOutputChannel,
    private readonly previews: PreviewDocumentProvider,
    /** Workspace state: keeps the last run per project so Undo survives a window reload. */
    private readonly memory?: vscode.Memento,
  ) {}

  private static key(projectId: string): string {
    return `flutterArchitect.undo:${projectId}`;
  }

  private journal(projectId: string): TransactionJournal | undefined {
    return this.journals.get(projectId) ?? this.memory?.get<TransactionJournal>(ChangeRunner.key(projectId));
  }

  private remember(projectId: string, journal: TransactionJournal | undefined): void {
    this.runs.set(projectId, this.runNumber(projectId) + 1);
    if (journal) {
      this.journals.set(projectId, journal);
    } else {
      this.journals.delete(projectId);
    }
    // Very large runs stay in memory only, to keep workspace state small.
    const persist = journal && JSON.stringify(journal).length <= MAX_PERSISTED_UNDO ? journal : undefined;
    void this.memory?.update(ChangeRunner.key(projectId), persist);
  }

  /** Formats generated Dart code before planning (see dartFormatter). */
  formatGenerated(operations: readonly FileOperation[], sdkConstraint: string | undefined): Promise<FormatResult> {
    if (!vscode.workspace.isTrusted) {
      return Promise.resolve({ operations: [...operations], status: 'skipped' });
    }
    return formatOperations(resolveFlutterTools().dart, operations, sdkConstraint, (message) => this.log.warn(message));
  }

  /** Changes with every run and undo, so a caller can tell whether the last run is its own. */
  runNumber(projectId: string): number {
    return this.runs.get(projectId) ?? 0;
  }

  canUndo(projectId: string): boolean {
    return this.journal(projectId) !== undefined;
  }

  describe(plan: ChangePlan, modifications: readonly string[] = []): PreviewChange[] {
    const intended = new Set(modifications);
    return plan.changes.map((change) => ({
      path: change.operation.path,
      kind: change.operation.kind,
      status: change.status,
      templateFile:
        change.status === 'conflict' && isFlutterTemplateFile(change.operation.path, change.existingContent ?? ''),
      intendedModification: change.status === 'conflict' && intended.has(change.operation.path),
    }));
  }

  async showDiff(root: vscode.Uri, plan: ChangePlan, path: string): Promise<void> {
    const change = plan.changes.find((c) => c.operation.path === path);
    if (!change || change.operation.kind !== 'file') {
      throw new Error(`No generated file at ${path}.`);
    }
    const generated = this.previews.set(path, change.operation.content);
    if (change.status === 'conflict') {
      await vscode.commands.executeCommand(
        'vscode.diff',
        vscode.Uri.joinPath(root, ...path.split('/')),
        generated,
        translator()('wizard.diffTitle', { path }),
        { preview: true },
      );
    } else {
      await vscode.window.showTextDocument(generated, { preview: true });
    }
  }

  async apply(request: ApplyRequest): Promise<GenerationResult | undefined> {
    ensureTrusted();
    const t = translator();
    const { plan, fs, root } = request;
    if (plan.changes.some((c) => c.status === 'blocked')) {
      throw new UserFacingError(t('wizard.error.blocked'));
    }
    const conflicts = new Set(plan.changes.filter((c) => c.status === 'conflict').map((c) => c.operation.path));
    const accepted = new Set(request.acceptedConflicts.filter((path) => conflicts.has(path)));
    if (accepted.size > 0) {
      const confirm = t('wizard.confirm.overwriteButton');
      const answer = await vscode.window.showWarningMessage(
        t('wizard.confirm.overwrite', { count: accepted.size }),
        { modal: true, detail: [...accepted].join('\n') },
        confirm,
      );
      if (answer !== confirm) {
        return undefined;
      }
    }

    let result;
    try {
      result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: t('wizard.progress.writing'), cancellable: true },
        (_progress, token) =>
          applyPlan(fs, plan, { acceptedConflicts: accepted, isCancelled: () => token.isCancellationRequested }),
      );
    } catch (error) {
      if (error instanceof CancelledError) {
        void vscode.window.showInformationMessage(t('wizard.cancelled'));
        return undefined;
      }
      if (error instanceof TransactionError) {
        this.log.error(`Transaction failed at ${error.failedPath}: ${error.message}`);
        const rollback = error.rolledBack
          ? t('transaction.rolledBack')
          : t('transaction.rollbackIncomplete', { paths: error.rollbackFailures.join(', ') });
        throw new UserFacingError(`${t(`transaction.${error.reason}`, { path: error.failedPath })} ${rollback}`);
      }
      throw error;
    }
    this.remember(request.projectId, result.journal);
    this.log.info(`Wrote ${result.written.length} file(s) in ${root.fsPath}; ${result.skipped.length} kept.`);

    const tools = resolveFlutterTools();
    const formatted = result.written.some((p) => p.endsWith('.dart')) ? request.formatted : 'skipped';
    let packages: GenerationResult['packages'];
    const missing = request.missingPackages;
    if (missing.length === 0) {
      packages = { state: 'none_missing', added: [] };
    } else if (!request.installPackages) {
      packages = { state: 'not_requested', added: missing.map((p) => p.name) };
    } else {
      packages = await this.installPackages(tools.flutter, root.fsPath, missing);
    }
    return {
      projectId: request.projectId,
      written: result.written,
      skipped: result.skipped,
      formatted,
      packages,
      codeGeneration: request.codeGeneration,
      canUndo: true,
      manualSteps: request.manualSteps,
      snippets: request.snippets,
    };
  }

  async undo(projectId: string, fs: NodeFileSystem): Promise<string[]> {
    ensureTrusted();
    const journal = this.journal(projectId);
    if (!journal) {
      throw new UserFacingError(translator()('wizard.error.nothingToUndo'));
    }
    const failures = await revertJournal(fs, journal);
    this.remember(projectId, undefined);
    this.log.info(`Undo finished with ${failures.length} file(s) kept.`);
    return failures.map((f) => f.path);
  }

  runBuildRunner(root: vscode.Uri): void {
    ensureTrusted();
    const tools = resolveFlutterTools();
    const terminal = vscode.window.createTerminal({ name: 'Flutter Architect: build_runner', cwd: root });
    terminal.show();
    terminal.sendText(`"${tools.dart}" run build_runner build --delete-conflicting-outputs`);
  }

  private async installPackages(
    flutter: string,
    cwd: string,
    missing: readonly PackageStatus[],
  ): Promise<GenerationResult['packages']> {
    const t = translator();
    const args = pubAddArguments(missing);
    const added = missing.map((p) => p.name);
    this.log.info(`Running: flutter ${args.join(' ')}`);
    try {
      const result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: t('wizard.progress.packages') },
        () => runProcess(flutter, args, { cwd, onOutput: (chunk) => this.log.info(chunk.trimEnd()) }),
      );
      if (result.exitCode === 0) {
        return { state: 'installed', added };
      }
      const output = `${result.stderr}\n${result.stdout}`.trim().split('\n').slice(-6).join('\n');
      return { state: 'failed', added, message: output };
    } catch (error) {
      return {
        state: 'failed',
        added,
        message: isMissingExecutable(error) ? t('wizard.error.flutterMissing') : String(error),
      };
    }
  }
}

import * as vscode from 'vscode';
import { checkPackageName, isValidOrganization } from '../core/validation/dartNames';
import { translator } from '../settings/extensionSettings';
import { runProcess, type ProcessResult } from '../utils/process';
import { ensureTrusted } from './changeRunner';
import { isMissingExecutable, resolveFlutterTools } from './flutterSdk';

/** Runs `flutter create` for a validated name and organisation inside `parent`. */
export function runFlutterCreate(
  parent: string,
  name: string,
  org: string,
  options: { signal?: AbortSignal; onOutput?: (chunk: string) => void; offline?: boolean } = {},
): Promise<ProcessResult> {
  if (checkPackageName(name) || !isValidOrganization(org)) {
    throw new Error(`Invalid project name or organisation: ${name}, ${org}`);
  }
  const tools = resolveFlutterTools();
  const args = ['create', '--org', org, '--project-name', name, ...(options.offline ? ['--no-pub'] : []), name];
  return runProcess(tools.flutter, args, {
    cwd: parent,
    ...(options.signal && { signal: options.signal }),
    ...(options.onOutput && { onOutput: options.onOutput }),
  });
}

/**
 * Creates a new Flutter project with `flutter create`, then offers to open it
 * so the Architecture Wizard can run on it.
 */
export async function createFlutterProject(log: vscode.LogOutputChannel): Promise<void> {
  ensureTrusted();
  const t = translator();
  const parent = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: t('newProject.selectParent'),
  });
  const parentUri = parent?.[0];
  if (!parentUri) {
    return;
  }
  const name = await vscode.window.showInputBox({
    title: t('newProject.title'),
    prompt: t('newProject.namePrompt'),
    placeHolder: 'my_app',
    validateInput: async (value) => {
      const problem = checkPackageName(value);
      if (problem) {
        return t(`newProject.nameProblem.${problem}`);
      }
      try {
        await vscode.workspace.fs.stat(vscode.Uri.joinPath(parentUri, value));
        return t('newProject.exists');
      } catch {
        return undefined;
      }
    },
  });
  if (!name) {
    return;
  }
  const org = await vscode.window.showInputBox({
    title: t('newProject.title'),
    prompt: t('newProject.orgPrompt'),
    value: 'com.example',
    validateInput: (value) => (isValidOrganization(value) ? undefined : t('newProject.orgInvalid')),
  });
  if (!org) {
    return;
  }

  const target = vscode.Uri.joinPath(parentUri, name);
  let result;
  try {
    result = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: t('newProject.progress', { name }), cancellable: true },
      (_progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        return runFlutterCreate(parentUri.fsPath, name, org, { signal: controller.signal, onOutput: (chunk) => log.info(chunk.trimEnd()) });
      },
    );
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      void vscode.window.showInformationMessage(t('wizard.cancelled'));
      return;
    }
    throw new Error(isMissingExecutable(error) ? t('wizard.error.flutterMissing') : String(error));
  }
  if (result.exitCode !== 0) {
    throw new Error(`${t('newProject.failed')}\n${result.stderr.trim().split('\n').slice(-5).join('\n')}`);
  }

  const open = t('newProject.open');
  const answer = await vscode.window.showInformationMessage(t('newProject.created', { name }), open);
  if (answer === open) {
    await vscode.commands.executeCommand('vscode.openFolder', target, {
      forceNewWindow: (vscode.workspace.workspaceFolders?.length ?? 0) > 0,
    });
  }
}

import * as vscode from 'vscode';
import { planChanges } from '../core/filesystem/fileTransaction';
import type { ProjectSummary } from '../core/flutter/projectSummary';
import { parsePubspec } from '../core/flutter/pubspec';
import { checkName, snakeCase } from '../core/naming/naming';
import { usesMaterialUi } from '../generators/architecture/dart';
import type { FeatureState } from '../generators/feature/featureSpec';
import { modelGenerationOrder, quickFeatureRequest, quickFeatureState } from '../generators/feature/quickFeature';
import {
  generateCommonWidget,
  supportsDropdownInitialValue,
  WRAPPED_WIDGETS,
  type CommonWidgetKind,
  type WrappedWidget,
} from '../generators/widget/commonWidget';
import type { MessageKey } from '../localization/en';
import { ensureTrusted, UserFacingError } from '../services/changeRunner';
import { translator } from '../settings/extensionSettings';
import type { DashboardDependencies } from '../webview/DashboardPanel';
import type { GenerationResult, GeneratorPreview } from '../webview/protocol';
import { CommandIds } from './commandIds';

/** Folder that receives common widgets when the command is not run on a folder. */
export const DEFAULT_WIDGET_FOLDER = 'shared/widgets';

function nameProblem(value: string): string | undefined {
  const problem = checkName(value);
  return problem ? translator()('generator.problem.invalidName') : undefined;
}

function isInside(child: vscode.Uri, parent: vscode.Uri): boolean {
  const base = parent.path.replace(/\/$/, '');
  return child.path === base || child.path.startsWith(`${base}/`);
}

/** "lib/shared/widgets" for a folder (or the folder of a file) inside lib/. */
async function libFolder(root: vscode.Uri, target: vscode.Uri | undefined): Promise<string | undefined> {
  if (!target || !isInside(target, root)) {
    return undefined;
  }
  let folder = target;
  try {
    const stat = await vscode.workspace.fs.stat(target);
    if (stat.type !== vscode.FileType.Directory) {
      folder = vscode.Uri.joinPath(target, '..');
    }
  } catch {
    return undefined;
  }
  const rel = folder.path.slice(root.path.replace(/\/$/, '').length + 1);
  if (rel === 'lib') {
    return '';
  }
  return rel.startsWith('lib/') ? rel.slice('lib/'.length) : undefined;
}

/** Quick, dialog-based generators started from the Explorer or the Command Palette. */
export class QuickGenerators {
  constructor(private readonly deps: DashboardDependencies) {}

  /** The project the command applies to: the clicked resource, the active editor or a pick. */
  private async project(target: vscode.Uri | undefined): Promise<ProjectSummary | undefined> {
    const t = translator();
    if (this.deps.store.projects.length === 0) {
      await this.deps.store.refresh();
    }
    const projects = this.deps.store.projects.filter((p) => !p.error);
    const uri = target ?? vscode.window.activeTextEditor?.document.uri;
    if (uri) {
      const owner = projects
        .filter((p) => isInside(uri, vscode.Uri.parse(p.id)))
        .sort((a, b) => b.id.length - a.id.length)[0];
      if (owner) {
        return owner;
      }
    }
    if (projects.length === 0) {
      void vscode.window.showWarningMessage(t('quick.noProject'));
      return undefined;
    }
    if (projects.length === 1) {
      return projects[0];
    }
    const active = projects.find((p) => p.id === this.deps.store.activeId);
    const picked = await vscode.window.showQuickPick(
      projects.map((p) => ({ label: p.name, description: p.label, project: p, picked: p === active })),
      { placeHolder: t('quick.pickProject') },
    );
    return picked?.project;
  }

  async scaffoldFeature(target?: unknown): Promise<void> {
    ensureTrusted();
    const t = translator();
    const project = await this.project(target instanceof vscode.Uri ? target : undefined);
    if (!project) {
      return;
    }
    const config = project.config;
    if (!config) {
      const open = t('quick.openWizard');
      const answer = await vscode.window.showWarningMessage(t('generator.problem.noConfig'), open);
      if (answer === open) {
        await vscode.commands.executeCommand(CommandIds.initializeArchitecture);
      }
      return;
    }

    const summary = t('quick.feature.summary', {
      architecture: t(`option.architecture.${config.architecture}` as MessageKey),
      state: t(`option.stateManagement.${config.stateManagement}` as MessageKey),
      di: t(`option.dependencyInjection.${config.dependencyInjection}` as MessageKey),
    });
    const name = await vscode.window.showInputBox({
      title: t('quick.feature.title'),
      prompt: summary,
      placeHolder: t('quick.feature.placeholder'),
      validateInput: (value) => {
        const problem = nameProblem(value);
        if (problem) {
          return problem;
        }
        return project.features.includes(snakeCase(value))
          ? { message: t('quick.feature.exists', { name: snakeCase(value) }), severity: vscode.InputBoxValidationSeverity.Warning }
          : undefined;
      },
    });
    if (name === undefined) {
      return;
    }

    let state = quickFeatureState(config, name);
    if (state === undefined) {
      const picked = await vscode.window.showQuickPick(
        [
          { label: 'Cubit', value: 'cubit' as FeatureState },
          { label: 'Bloc', value: 'bloc' as FeatureState },
          { label: t('option.stateManagement.none'), value: 'none' as FeatureState },
        ],
        { title: t('quick.feature.title'), placeHolder: t('quick.feature.pickState') },
      );
      if (!picked) {
        return;
      }
      state = picked.value;
    }

    const savedModel = config.modelGeneration;
    const model = await vscode.window.showQuickPick(
      modelGenerationOrder(savedModel).map((m) => ({
        label: t(`quick.feature.model.${m}` as MessageKey),
        ...(m === savedModel && { description: t('quick.feature.model.saved') }),
        detail: t(`quick.feature.model.${m}.detail` as MessageKey),
        value: m,
      })),
      { title: t('quick.feature.title'), placeHolder: t('quick.feature.pickModel') },
    );
    if (!model) {
      return;
    }

    const request = quickFeatureRequest(config, name, state, model.value);
    const preview = await this.deps.generators.preview(project.id, request);
    if (preview.problems.length > 0) {
      throw new UserFacingError(t(`generator.problem.${preview.problems[0] as string}` as MessageKey));
    }
    const decision = await this.confirm(preview, t('quick.feature.confirm', { name: snakeCase(name) }));
    if (!decision) {
      return;
    }
    const result = await this.deps.generators.apply(project.id, request, decision.accepted, decision.installPackages);
    await this.report(project, result, t('quick.feature.done', { name: snakeCase(name) }), /_page\.dart$/);
  }

  async createCommonWidget(target?: unknown): Promise<void> {
    ensureTrusted();
    const t = translator();
    const uri = target instanceof vscode.Uri ? target : undefined;
    const project = await this.project(uri);
    if (!project) {
      return;
    }
    const title = t('quick.widget.title');
    const name = await vscode.window.showInputBox({
      title,
      prompt: t('quick.widget.namePrompt'),
      placeHolder: 'custom_text_form_field',
      validateInput: nameProblem,
    });
    if (name === undefined) {
      return;
    }

    const kind = await vscode.window.showQuickPick(
      [
        { label: 'StatelessWidget', description: t('quick.widget.default'), value: 'stateless' as CommonWidgetKind },
        { label: 'StatefulWidget', value: 'stateful' as CommonWidgetKind },
      ],
      { title, placeHolder: t('quick.widget.pickKind') },
    );
    if (!kind) {
      return;
    }

    const wraps = await vscode.window.showQuickPick(
      WRAPPED_WIDGETS.map((w) => ({ label: t(`quick.widget.wraps.${w}` as MessageKey), description: t(`quick.widget.wrapsDetail.${w}` as MessageKey), value: w as WrappedWidget })),
      { title, placeHolder: t('quick.widget.pickWraps'), matchOnDescription: true },
    );
    if (!wraps) {
      return;
    }

    const { root, fs } = this.deps.architecture.locate(project.id);
    const pubspecText = await fs.readText('pubspec.yaml');
    if (pubspecText === undefined) {
      throw new UserFacingError(t('wizard.error.projectMissing'));
    }
    const pubspec = parsePubspec(pubspecText);
    const folder = (await libFolder(root, uri)) ?? DEFAULT_WIDGET_FOLDER;
    const generated = generateCommonWidget({
      name,
      kind: kind.value,
      wraps: wraps.value,
      folder,
      materialUi: usesMaterialUi(pubspec),
      dropdownInitialValue: supportsDropdownInitialValue(pubspec.dartSdk),
    });
    const formatted = await this.deps.runner.formatGenerated(generated.operations, pubspec.dartSdk);
    const plan = await planChanges(fs, formatted.operations);
    const conflicts = plan.changes.filter((c) => c.status === 'conflict').map((c) => c.operation.path);
    const result = await this.deps.runner.apply({
      projectId: project.id,
      root,
      fs,
      plan,
      // The runner asks before overwriting an existing file.
      acceptedConflicts: conflicts,
      missingPackages: [],
      installPackages: false,
      codeGeneration: false,
      manualSteps: [],
      formatted: formatted.status,
      snippets: [],
    });
    await this.report(project, result, t('quick.widget.done', { name: generated.className, path: generated.path }), /\.dart$/);
  }

  /** Shows what will be written and asks for consent. */
  private async confirm(
    preview: GeneratorPreview,
    message: string,
  ): Promise<{ accepted: string[]; installPackages: boolean } | undefined> {
    const t = translator();
    const created = preview.changes.filter((c) => c.status === 'create');
    const modified = preview.changes.filter((c) => c.status === 'conflict' && (c.intendedModification || c.templateFile));
    const kept = preview.changes.filter((c) => c.status === 'conflict' && !c.intendedModification && !c.templateFile);
    if (created.length === 0 && modified.length === 0) {
      void vscode.window.showInformationMessage(t('quick.nothingToDo'));
      return undefined;
    }
    const missing = preview.packages.filter((p) => !p.installed).map((p) => p.name);
    const detail = [
      ...created.map((c) => `+ ${c.path}`),
      ...modified.map((c) => `~ ${c.path}`),
      ...kept.map((c) => `= ${c.path} (${t('quick.kept')})`),
      ...(missing.length > 0 ? ['', t('quick.missingPackages', { packages: missing.join(', ') })] : []),
      ...preview.manualSteps.filter((s) => s !== 'runBuildRunner').map((s) => `• ${t(`generator.manual.${s}` as MessageKey)}`),
    ].join('\n');
    const create = t('quick.create');
    const createAndInstall = t('quick.createAndInstall');
    const buttons = missing.length > 0 ? [createAndInstall, create] : [create];
    const answer = await vscode.window.showInformationMessage(message, { modal: true, detail }, ...buttons);
    if (answer === undefined) {
      return undefined;
    }
    return {
      accepted: modified.map((c) => c.path),
      installPackages: answer === createAndInstall,
    };
  }

  private async report(project: ProjectSummary, result: GenerationResult | undefined, message: string, openPattern: RegExp): Promise<void> {
    if (!result) {
      return;
    }
    const t = translator();
    const { root } = this.deps.architecture.locate(project.id);
    const main = result.written.find((p) => openPattern.test(p)) ?? result.written.find((p) => p.endsWith('.dart'));
    if (main) {
      await vscode.window.showTextDocument(vscode.Uri.joinPath(root, ...main.split('/')), { preview: false });
    }
    const buildRunner = t('quick.runBuildRunner');
    const actions = result.codeGeneration ? [buildRunner] : [];
    const failed = result.packages.state === 'failed' ? ` ${t('quick.packagesFailed', { packages: result.packages.added.join(', ') })}` : '';
    const answer = await vscode.window.showInformationMessage(`${message}${failed}`, ...actions);
    if (answer === buildRunner) {
      this.deps.runner.runBuildRunner(root);
    }
  }
}

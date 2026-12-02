import * as vscode from 'vscode';
import {
  diffChoices,
  evaluateRules,
  OPTION_KEYS,
  type ArchitectureChoices,
} from '../core/config/architectureConfig';
import { planChanges, type ChangePlan } from '../core/filesystem/fileTransaction';
import { NodeFileSystem } from '../core/filesystem/nodeFileSystem';
import { parsePubspec } from '../core/flutter/pubspec';
import type { ProjectStore } from '../core/flutter/projectStore';
import type { ProjectSummary } from '../core/flutter/projectSummary';
import {
  needsCodeGeneration,
  packageStatus,
  requiredPackages,
  type PackageStatus,
} from '../core/package_manager/packageRequirements';
import { CONFIG_PATH, generateArchitecture } from '../generators/architecture/architectureGenerator';
import { usesMaterialUi } from '../generators/architecture/dart';
import type { MessageKey } from '../localization/en';
import { translator } from '../settings/extensionSettings';
import type { ArchitecturePreview, GenerationResult, PreviewWarning } from '../webview/protocol';
import { UserFacingError, type ChangeRunner } from './changeRunner';

export { UserFacingError };

interface Prepared {
  readonly project: ProjectSummary;
  readonly root: vscode.Uri;
  readonly fs: NodeFileSystem;
  readonly plan: ChangePlan;
  readonly packages: PackageStatus[];
  readonly formatted: GenerationResult['formatted'];
}

/** Orchestrates the Architecture Wizard: preview, dry run, apply and undo. */
export class ArchitectureService {
  constructor(
    private readonly store: ProjectStore,
    private readonly runner: ChangeRunner,
  ) {}

  async preview(projectId: string, choices: ArchitectureChoices): Promise<ArchitecturePreview> {
    const prepared = await this.prepare(projectId, choices);
    const { project, plan } = prepared;
    const warnings: PreviewWarning[] = [];
    if (!project.hasLibFolder) {
      warnings.push('noLibFolder');
    }
    if (project.configIssues?.length) {
      warnings.push('invalidConfig');
    }
    return {
      projectId,
      rules: evaluateRules(choices),
      warnings,
      changes: this.runner.describe(plan),
      packages: prepared.packages,
      configChanges: project.config ? diffChoices(project.config, choices) : [],
      codeGeneration: needsCodeGeneration(choices),
    };
  }

  /** Opens a diff between the current file and the generated content. */
  async showDiff(projectId: string, choices: ArchitectureChoices, path: string): Promise<void> {
    const { root, plan } = await this.prepare(projectId, choices);
    await this.runner.showDiff(root, plan, path);
  }

  /** Writes nothing; opens a Markdown report of what would happen. */
  async dryRun(projectId: string, choices: ArchitectureChoices): Promise<void> {
    const preview = await this.preview(projectId, choices);
    const project = this.project(projectId);
    const t = translator();
    const section = (status: string) =>
      preview.changes.filter((c) => c.status === status).map((c) => `- \`${c.path}\`${c.kind === 'directory' ? '/' : ''}`);
    const missing = preview.packages.filter((p) => !p.installed);
    const report = [
      `# ${t('dryRun.title', { project: project.name })}`,
      '',
      `> ${t('dryRun.note')}`,
      '',
      `## ${t('dryRun.choices')}`,
      '',
      ...OPTION_KEYS.map((key) => `- **${t(`option.${key}.title`)}:** ${t(`option.${key}.${choices[key]}` as MessageKey)}`),
      '',
      `## ${t('dryRun.create')}`,
      '',
      ...(section('create').length ? section('create') : [`_${t('dryRun.none')}_`]),
      '',
      `## ${t('dryRun.conflicts')}`,
      '',
      ...(section('conflict').length ? section('conflict') : [`_${t('dryRun.none')}_`]),
      '',
      `## ${t('dryRun.unchanged')}`,
      '',
      ...(section('unchanged').length ? section('unchanged') : [`_${t('dryRun.none')}_`]),
      '',
      `## ${t('dryRun.packages')}`,
      '',
      ...(missing.length ? missing.map((p) => `- \`${p.name}\`${p.dev ? ' (dev)' : ''}`) : [`_${t('dryRun.none')}_`]),
      '',
      ...(preview.rules.length
        ? [`## ${t('dryRun.notes')}`, '', ...preview.rules.map((r) => `- ${t(`rule.${r.id}` as MessageKey)}`)]
        : []),
    ].join('\n');
    const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: report });
    await vscode.window.showTextDocument(document, { preview: false });
  }

  async apply(
    projectId: string,
    choices: ArchitectureChoices,
    acceptedConflicts: readonly string[],
    installPackages: boolean,
  ): Promise<GenerationResult | undefined> {
    const { plan, fs, root, packages, formatted } = await this.prepare(projectId, choices);
    const codeGeneration = needsCodeGeneration(choices);
    const result = await this.runner.apply({
      projectId,
      root,
      fs,
      plan,
      acceptedConflicts,
      missingPackages: packages.filter((p) => !p.installed),
      installPackages,
      codeGeneration,
      manualSteps: codeGeneration ? ['runBuildRunner'] : [],
      snippets: [],
      formatted,
    });
    await this.store.refresh();
    return result;
  }

  async undo(projectId: string): Promise<{ failures: string[] }> {
    const { fs } = this.locate(projectId);
    const failures = await this.runner.undo(projectId, fs);
    await this.store.refresh();
    return { failures };
  }

  runBuildRunner(projectId: string): void {
    this.runner.runBuildRunner(this.locate(projectId).root);
  }

  private project(projectId: string): ProjectSummary {
    const project = this.store.projects.find((p) => p.id === projectId);
    if (!project) {
      throw new UserFacingError(translator()('wizard.error.projectMissing'));
    }
    return project;
  }

  locate(projectId: string): { project: ProjectSummary; root: vscode.Uri; fs: NodeFileSystem } {
    const project = this.project(projectId);
    const root = vscode.Uri.parse(projectId);
    if (root.scheme !== 'file') {
      throw new UserFacingError(translator()('wizard.error.unsupportedScheme', { scheme: root.scheme }));
    }
    return { project, root, fs: new NodeFileSystem(root.fsPath) };
  }

  private async prepare(projectId: string, choices: ArchitectureChoices): Promise<Prepared> {
    const { project, root, fs } = this.locate(projectId);
    const pubspecText = await fs.readText('pubspec.yaml');
    if (pubspecText === undefined) {
      throw new UserFacingError(translator()('wizard.error.projectMissing'));
    }
    const pubspec = parsePubspec(pubspecText);
    let previousRaw: Record<string, unknown> | undefined;
    const configText = await fs.readText(CONFIG_PATH);
    if (configText !== undefined) {
      try {
        const parsed: unknown = JSON.parse(configText);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          previousRaw = parsed as Record<string, unknown>;
        }
      } catch {
        // Invalid JSON: reported as a warning; the file is shown as a conflict.
      }
    }
    const output = generateArchitecture({
      packageName: pubspec.name,
      materialUi: usesMaterialUi(pubspec),
      choices,
      ...(project.config && { previousConfig: project.config }),
      ...(previousRaw && { previousConfigRaw: previousRaw }),
    });
    const formatted = await this.runner.formatGenerated(output.operations, pubspec.dartSdk);
    const plan = await planChanges(fs, formatted.operations);
    return { project, root, fs, plan, packages: packageStatus(requiredPackages(choices), pubspec), formatted: formatted.status };
  }
}

import * as vscode from 'vscode';
import { analyzeProject, type AnalysisReport, type Finding } from '../analyzers/projectAnalyzer';
import { parsePubspec } from '../core/flutter/pubspec';
import { requiredPackages } from '../core/package_manager/packageRequirements';
import { generateArchitecture } from '../generators/architecture/architectureGenerator';
import { usesMaterialUi } from '../generators/architecture/dart';
import type { MessageKey } from '../localization/en';
import { translator } from '../settings/extensionSettings';
import type { ArchitectureService } from './architectureService';
import { UserFacingError } from './changeRunner';

const SCANNED_ROOTS = ['lib', 'test', 'bin', 'integration_test'];
const MAX_FILES = 5000;

/** Runs the read-only Project Analyzer and opens its findings. */
export class AnalyzerService {
  constructor(private readonly architecture: ArchitectureService) {}

  async analyze(projectId: string): Promise<AnalysisReport> {
    const { project, root, fs } = this.architecture.locate(projectId);
    const pubspecText = await fs.readText('pubspec.yaml');
    if (pubspecText === undefined) {
      throw new UserFacingError(translator()('wizard.error.projectMissing'));
    }
    const pubspec = parsePubspec(pubspecText);
    const files = new Map<string, string>();
    for (const folder of SCANNED_ROOTS) {
      const uris = await vscode.workspace.findFiles(new vscode.RelativePattern(root, `${folder}/**/*.dart`), undefined, MAX_FILES);
      for (const uri of uris) {
        const path = relative(root, uri);
        const content = path ? await fs.readText(path) : undefined;
        if (content !== undefined) {
          files.set(path, content);
        }
      }
    }
    const directories = await this.directories(root, 'lib');
    const config = project.config;
    return analyzeProject({
      pubspec,
      files,
      directories,
      ...(config && {
        config,
        expectedFiles: generateArchitecture({ packageName: pubspec.name, choices: config, materialUi: usesMaterialUi(pubspec) })
          .operations.filter((o) => o.kind === 'file' && o.path.startsWith('lib/'))
          .map((o) => o.path),
        expectedPackages: requiredPackages(config).map((p) => p.name),
      }),
    });
  }

  /** Opens a Markdown version of a report in an untitled editor. */
  async exportReport(report: AnalysisReport): Promise<void> {
    const t = translator();
    const lines = [
      `# ${t('analysis.report.title', { project: report.projectName })}`,
      '',
      `- **${t('analysis.layout')}:** ${t(`analysis.layout.${report.layout}`)}`,
      `- **${t('analysis.files')}:** ${t('analysis.counts', { lib: report.counts.libFiles, test: report.counts.testFiles })}`,
      `- **${t('analysis.features')}:** ${report.features.length ? report.features.join(', ') : t('overview.noneDetected')}`,
      '',
      `## ${t('overview.detectedStack')}`,
      '',
      ...Object.entries(report.stack).map(([category, packages]) => `- ${t(`category.${category}` as MessageKey)}: ${packages.length ? packages.join(', ') : '—'}`),
      '',
      `## ${t('analysis.findings')} (${report.findings.length})`,
      '',
      ...(report.findings.length
        ? report.findings.map((f) => `- **${t(`analysis.severity.${f.severity}`)}** ${describeFinding(f)}${f.path ? ` — \`${f.path}${f.line ? `:${f.line}` : ''}\`` : ''}`)
        : [t('analysis.clean')]),
      '',
      `> ${t('analysis.readOnly')}`,
    ];
    const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: lines.join('\n') });
    await vscode.window.showTextDocument(document, { preview: false });
  }

  async openFile(projectId: string, path: string, line: number | undefined): Promise<void> {
    const { root } = this.architecture.locate(projectId);
    if (path.split('/').includes('..')) {
      return;
    }
    const uri = vscode.Uri.joinPath(root, ...path.split('/'));
    const position = new vscode.Position(Math.max((line ?? 1) - 1, 0), 0);
    await vscode.window.showTextDocument(uri, { selection: new vscode.Range(position, position), preview: true });
  }

  private async directories(root: vscode.Uri, folder: string): Promise<string[]> {
    const result: string[] = [];
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 12) {
        return;
      }
      let entries: [string, vscode.FileType][];
      try {
        entries = await vscode.workspace.fs.readDirectory(vscode.Uri.joinPath(root, ...dir.split('/')));
      } catch {
        return;
      }
      for (const [name, type] of entries) {
        if (type === vscode.FileType.Directory) {
          const path = `${dir}/${name}`;
          result.push(path);
          await walk(path, depth + 1);
        }
      }
    };
    await walk(folder, 0);
    return result;
  }
}

/** One-line description of a finding in the current language. */
export function describeFinding(f: Finding): string {
  const t = translator();
  return t(`analysis.finding.${f.kind}`, { subject: f.subject, other: f.other ?? '' });
}

function relative(root: vscode.Uri, uri: vscode.Uri): string {
  const base = root.path.replace(/\/$/, '');
  return uri.path.startsWith(`${base}/`) ? uri.path.slice(base.length + 1) : '';
}


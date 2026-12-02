import * as vscode from 'vscode';
import { DEFAULT_MODEL_FIELDS, parseFields } from '../core/naming/fields';
import { featureNames, snakeCase } from '../core/naming/naming';
import { parsePubspec } from '../core/flutter/pubspec';
import { usesMaterialUi } from '../generators/architecture/dart';
import { generateFeature } from '../generators/feature/featureGenerator';
import { ALL_PARTS, type FeatureParts } from '../generators/feature/featureSpec';
import { generateEmptyPage, generateModel } from '../generators/standalone';
import { translator } from '../settings/extensionSettings';
import {
  parseBundle,
  SENTINEL_NAME,
  SENTINEL_PACKAGE,
  TEMPLATE_SCHEMA_VERSION,
  TemplateError,
  TEMPLATES_DIR,
  toTemplate,
  unknownVariables,
  type TemplateBundle,
  type TemplateFile,
} from '../templates/templateEngine';
import type { TemplateInfo, TemplateSource } from '../webview/protocol';
import type { ArchitectureService } from './architectureService';
import { ensureTrusted, UserFacingError } from './changeRunner';

const META = 'template.json';
const FILES = 'files';

/** Project-level custom templates in .flutter_architect/templates/<id>/. */
export class TemplateService {
  constructor(private readonly architecture: ArchitectureService) {}

  async list(projectId: string): Promise<TemplateInfo[]> {
    const { root } = this.architecture.locate(projectId);
    const dir = vscode.Uri.joinPath(root, ...TEMPLATES_DIR.split('/'));
    let entries: [string, vscode.FileType][];
    try {
      entries = await vscode.workspace.fs.readDirectory(dir);
    } catch {
      return [];
    }
    const templates: TemplateInfo[] = [];
    for (const [id, type] of entries) {
      if (type !== vscode.FileType.Directory) {
        continue;
      }
      try {
        const meta = JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(dir, id, META)))) as Record<string, unknown>;
        const files = await this.load(projectId, id);
        templates.push({
          id,
          name: typeof meta['name'] === 'string' ? meta['name'] : id,
          description: typeof meta['description'] === 'string' ? meta['description'] : '',
          files: files.length,
        });
      } catch {
        // A folder without a readable template.json is not a template.
      }
    }
    return templates.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Template files with placeholder paths (relative to the project root). */
  async load(projectId: string, id: string): Promise<TemplateFile[]> {
    if (!/^[a-z0-9_]+$/.test(id)) {
      throw new UserFacingError(translator()('templates.error.notFound'));
    }
    const { root } = this.architecture.locate(projectId);
    const base = vscode.Uri.joinPath(root, ...TEMPLATES_DIR.split('/'), id, FILES);
    const files: TemplateFile[] = [];
    const walk = async (uri: vscode.Uri, prefix: string): Promise<void> => {
      for (const [name, type] of await vscode.workspace.fs.readDirectory(uri)) {
        const child = vscode.Uri.joinPath(uri, name);
        const path = prefix ? `${prefix}/${name}` : name;
        if (type === vscode.FileType.Directory) {
          await walk(child, path);
        } else if (type === vscode.FileType.File) {
          files.push({ path, content: new TextDecoder().decode(await vscode.workspace.fs.readFile(child)) });
        }
      }
    };
    try {
      await walk(base, '');
    } catch {
      throw new UserFacingError(translator()('templates.error.notFound'));
    }
    return files.sort((a, b) => a.path.localeCompare(b.path));
  }

  /** Creates a template from a built-in generator's output, following the project's architecture. */
  async createFromBuiltIn(projectId: string, name: string, description: string, source: TemplateSource): Promise<string> {
    const { project, fs } = this.architecture.locate(projectId);
    const config = project.config;
    const pubspecText = await fs.readText('pubspec.yaml');
    const materialUi = pubspecText !== undefined && usesMaterialUi(parsePubspec(pubspecText));
    if (!config) {
      throw new UserFacingError(translator()('generator.noConfig'));
    }
    const names = featureNames(SENTINEL_NAME);
    const fields = parseFields(DEFAULT_MODEL_FIELDS).fields;
    const none: FeatureParts = { model: false, data: false, state: false, pages: [], widget: false, registerDependencies: false };
    const state = config.stateManagement === 'both' ? 'cubit' : config.stateManagement;
    const feature = (parts: FeatureParts, s: 'cubit' | 'bloc' | 'none' = state) =>
      generateFeature({ packageName: SENTINEL_PACKAGE, names, choices: config, state: s, fields, parts, materialUi }).operations;
    let operations;
    switch (source) {
      case 'feature':
        operations = feature({ ...ALL_PARTS, registerDependencies: false, pages: ['list', 'detail', 'form'] });
        break;
      case 'cubit':
      case 'bloc':
        operations = feature({ ...none, state: true }, source);
        break;
      case 'service':
        operations = feature({ ...none, model: true, data: true }, 'none');
        break;
      case 'model':
        operations = generateModel(SENTINEL_PACKAGE, names.entity, `features/${names.feature}/data/models`, fields, config.modelGeneration).operations;
        break;
      case 'page':
        operations = generateEmptyPage(names.entity, `features/${names.feature}/presentation/pages`, materialUi).operations;
        break;
    }
    const files: TemplateFile[] = operations
      .filter((o) => o.kind === 'file')
      .map((o) => ({ path: toTemplate(o.path), content: toTemplate(o.kind === 'file' ? o.content : '') }));
    return this.write(projectId, { $schemaVersion: TEMPLATE_SCHEMA_VERSION, name, description, files });
  }

  async exportBundle(projectId: string, id: string): Promise<void> {
    const templates = await this.list(projectId);
    const info = templates.find((t) => t.id === id);
    if (!info) {
      throw new UserFacingError(translator()('templates.error.notFound'));
    }
    const bundle: TemplateBundle = {
      $schemaVersion: TEMPLATE_SCHEMA_VERSION,
      name: info.name,
      description: info.description,
      files: await this.load(projectId, id),
    };
    const target = await vscode.window.showSaveDialog({
      title: translator()('templates.export'),
      filters: { [translator()('templates.fileFilter')]: ['json'] },
      defaultUri: vscode.Uri.file(`${id}.fatemplate.json`),
    });
    if (!target) {
      return;
    }
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(`${JSON.stringify(bundle, null, 2)}\n`));
    void vscode.window.showInformationMessage(translator()('templates.exported', { path: target.fsPath }));
  }

  async importBundle(projectId: string): Promise<string | undefined> {
    const t = translator();
    const picked = await vscode.window.showOpenDialog({
      title: t('templates.import'),
      canSelectMany: false,
      filters: { [translator()('templates.fileFilter')]: ['json'] },
    });
    const uri = picked?.[0];
    if (!uri) {
      return undefined;
    }
    let bundle: TemplateBundle;
    try {
      bundle = parseBundle(JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri))));
    } catch (error) {
      throw new UserFacingError(t('templates.error.invalid', { detail: error instanceof TemplateError ? error.detail || error.code : String(error) }));
    }
    const unknown = unknownVariables(bundle.files);
    if (unknown.length) {
      throw new UserFacingError(t('templates.error.unknownVariables', { names: unknown.join(', ') }));
    }
    return this.write(projectId, bundle);
  }

  async remove(projectId: string, id: string): Promise<boolean> {
    ensureTrusted();
    const t = translator();
    const { root } = this.architecture.locate(projectId);
    const confirm = t('templates.delete');
    const answer = await vscode.window.showWarningMessage(t('templates.confirmDelete', { id }), { modal: true, detail: t('templates.trashNote') }, confirm);
    if (answer !== confirm || !/^[a-z0-9_]+$/.test(id)) {
      return false;
    }
    await vscode.workspace.fs.delete(vscode.Uri.joinPath(root, ...TEMPLATES_DIR.split('/'), id), { recursive: true, useTrash: true });
    return true;
  }

  async reveal(projectId: string, id: string): Promise<void> {
    const { root } = this.architecture.locate(projectId);
    if (!/^[a-z0-9_]+$/.test(id)) {
      return;
    }
    const meta = vscode.Uri.joinPath(root, ...TEMPLATES_DIR.split('/'), id, META);
    await vscode.commands.executeCommand('revealInExplorer', meta);
    await vscode.window.showTextDocument(meta, { preview: true });
  }

  /** Writes a template folder under a fresh id; never overwrites an existing template. */
  private async write(projectId: string, bundle: TemplateBundle): Promise<string> {
    ensureTrusted();
    const { root, fs } = this.architecture.locate(projectId);
    const base = snakeCase(bundle.name) || 'template';
    const existing = new Set((await this.list(projectId)).map((t) => t.id));
    let id = base;
    for (let i = 2; existing.has(id) || (await fs.stat(`${TEMPLATES_DIR}/${id}`)) !== undefined; i++) {
      id = `${base}_${i}`;
    }
    const folder = vscode.Uri.joinPath(root, ...TEMPLATES_DIR.split('/'), id);
    const meta = { $schemaVersion: TEMPLATE_SCHEMA_VERSION, name: bundle.name, description: bundle.description };
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(folder, META), new TextEncoder().encode(`${JSON.stringify(meta, null, 2)}\n`));
    for (const file of bundle.files) {
      await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(folder, FILES, ...file.path.split('/')), new TextEncoder().encode(file.content));
    }
    return id;
  }
}

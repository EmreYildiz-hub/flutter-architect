import * as vscode from 'vscode';
import { parseClasses, type DartClass } from '../core/dart/dartSource';
import { registerDependency, registrationType, type RegistrationContext } from '../generators/dependency/registration';
import { addNetwork, addStorage } from '../generators/infrastructure/infrastructure';
import { registerGeneratedPages, registerRoute } from '../generators/routing/routeRegistration';
import type { EditResult } from '../generators/shared/edits';
import { serializeConfig, type ArchitectureConfig } from '../core/config/architectureConfig';
import { planChanges, type ChangePlan, type FileOperation } from '../core/filesystem/fileTransaction';
import type { NodeFileSystem } from '../core/filesystem/nodeFileSystem';
import { parsePubspec } from '../core/flutter/pubspec';
import type { ProjectStore } from '../core/flutter/projectStore';
import type { ProjectSummary } from '../core/flutter/projectSummary';
import { DEFAULT_MODEL_FIELDS, parseFields, type FieldSpec } from '../core/naming/fields';
import { checkName, featureNames, snakeCase } from '../core/naming/naming';
import { packageStatus, type PackageRequirement, type PackageStatus } from '../core/package_manager/packageRequirements';
import { CONFIG_PATH } from '../generators/architecture/architectureGenerator';
import { usesMaterialUi } from '../generators/architecture/dart';
import { facadeNode } from '../generators/feature/dataLayer';
import { generateFeature, INJECTION_PATH, validateFeature } from '../generators/feature/featureGenerator';
import { createFeatureContext, type ExistingParts, type FeatureInput } from '../generators/feature/featureSpec';
import { featureChoices } from '../generators/feature/quickFeature';
import { generateEmptyPage, generateModel, generateWidget } from '../generators/standalone';
import { translator } from '../settings/extensionSettings';
import type {
  GenerationResult,
  GeneratorPreview,
  GeneratorProblem,
  GeneratorRequest,
  ManualStepId,
  ProjectClass,
} from '../webview/protocol';
import type { ArchitectureService } from './architectureService';
import { UserFacingError, type ChangeRunner } from './changeRunner';
import type { TemplateService } from './templateService';
import { renderTemplate, templateVariables, TemplateError } from '../templates/templateEngine';

interface Prepared {
  readonly project: ProjectSummary;
  readonly root: vscode.Uri;
  readonly fs: NodeFileSystem;
  readonly problems: GeneratorProblem[];
  readonly details: string[];
  readonly featureExists: boolean;
  readonly plan: ChangePlan;
  readonly modifications: string[];
  readonly packages: PackageStatus[];
  readonly manualSteps: ManualStepId[];
  readonly formatted: GenerationResult['formatted'];
  readonly snippets: string[];
}

interface ProjectIndex {
  readonly classes: Map<string, { path: string; cls: DartClass }>;
  readonly files: Map<string, string>;
}

/** Infrastructure files that DI and routing edits read. */
const INFRA_FILES = [
  'lib/core/di/injection.dart',
  'lib/core/di/providers.dart',
  'lib/core/di/app_providers.dart',
  'lib/core/di/app_module.dart',
  'lib/core/di/app_dependencies.dart',
  'lib/core/config/app_config.dart',
  'lib/core/errors/app_exception.dart',
  'lib/core/routing/app_router.dart',
  'lib/core/routing/route_paths.dart',
];

const WIDGET_BASES = /^(StatelessWidget|StatefulWidget|ConsumerWidget|ConsumerStatefulWidget|HookWidget|HookConsumerWidget)$/;
const GENERATED_FILE = /\.(g|freezed|gr|config|mocks)\.dart$/;
const MAX_SCANNED_FILES = 3000;

const EMPTY_PLAN: ChangePlan = { changes: [] };

/** Feature, Cubit, Bloc, Service, Model, Widget and Page generators. */
export class GeneratorService {
  constructor(
    private readonly store: ProjectStore,
    private readonly architecture: ArchitectureService,
    private readonly runner: ChangeRunner,
    private readonly templates: TemplateService,
  ) {}

  async preview(projectId: string, request: GeneratorRequest): Promise<GeneratorPreview> {
    const p = await this.prepare(projectId, request);
    return {
      projectId,
      problems: p.problems,
      details: p.details,
      featureExists: p.featureExists,
      changes: this.runner.describe(p.plan, p.modifications),
      packages: p.packages,
      manualSteps: p.manualSteps,
      codeGeneration: p.manualSteps.includes('runBuildRunner'),
      snippets: p.snippets,
    };
  }

  /** Classes declared in lib/, for the dependency and route pickers. */
  async listClasses(projectId: string): Promise<ProjectClass[]> {
    const { root, fs } = this.architecture.locate(projectId);
    const index = await this.scan(root, fs, false);
    return [...index.classes.entries()]
      .filter(([name, { cls }]) => !name.startsWith('_') && !cls.abstract)
      .map(([name, { path, cls }]) => ({ name, path, page: isPage(cls) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  private async scan(root: vscode.Uri, fs: NodeFileSystem, keepProviders: boolean): Promise<ProjectIndex> {
    const uris = await vscode.workspace.findFiles(new vscode.RelativePattern(root, 'lib/**/*.dart'), undefined, MAX_SCANNED_FILES);
    const classes = new Map<string, { path: string; cls: DartClass }>();
    const files = new Map<string, string>();
    for (const uri of uris) {
      const path = relative(root, uri);
      if (!path || GENERATED_FILE.test(path)) {
        continue;
      }
      const content = await fs.readText(path);
      if (content === undefined) {
        continue;
      }
      for (const cls of parseClasses(content)) {
        if (!classes.has(cls.name)) {
          classes.set(cls.name, { path, cls });
        }
      }
      if (keepProviders && /providers?\.dart$/.test(path)) {
        files.set(path, content);
      }
    }
    for (const path of INFRA_FILES) {
      const content = await fs.readText(path);
      if (content !== undefined) {
        files.set(path, content);
      }
    }
    return { classes, files };
  }

  async showDiff(projectId: string, request: GeneratorRequest, path: string): Promise<void> {
    const p = await this.prepare(projectId, request);
    await this.runner.showDiff(p.root, p.plan, path);
  }

  async apply(
    projectId: string,
    request: GeneratorRequest,
    acceptedConflicts: readonly string[],
    installPackages: boolean,
  ): Promise<GenerationResult | undefined> {
    const p = await this.prepare(projectId, request);
    if (p.problems.length > 0) {
      throw new UserFacingError(translator()(`generator.problem.${p.problems[0] as GeneratorProblem}`));
    }
    const result = await this.runner.apply({
      projectId,
      root: p.root,
      fs: p.fs,
      plan: p.plan,
      acceptedConflicts,
      missingPackages: p.packages.filter((pkg) => !pkg.installed),
      installPackages,
      codeGeneration: p.manualSteps.includes('runBuildRunner'),
      manualSteps: p.manualSteps,
      formatted: p.formatted,
      snippets: p.snippets,
    });
    await this.store.refresh();
    return result;
  }

  private async prepare(projectId: string, request: GeneratorRequest): Promise<Prepared> {
    const { project, root, fs } = this.architecture.locate(projectId);
    const base = {
      project,
      root,
      fs,
      details: [] as string[],
      featureExists: false,
      modifications: [] as string[],
      manualSteps: [] as ManualStepId[],
      snippets: [] as string[],
    };
    const config = project.config;
    if (!config) {
      return { ...base, problems: ['noConfig'], plan: EMPTY_PLAN, packages: [], formatted: 'skipped' };
    }
    const pubspecText = await fs.readText('pubspec.yaml');
    if (pubspecText === undefined) {
      throw new UserFacingError(translator()('wizard.error.projectMissing'));
    }
    const pubspec = parsePubspec(pubspecText);

    if (request.kind === 'dependency' || request.kind === 'route' || request.kind === 'network' || request.kind === 'storage') {
      return this.prepareEdit(base, config, pubspec.name, pubspec, request);
    }

    if (request.kind === 'template') {
      if (checkName(request.name)) {
        return { ...base, problems: ['invalidName'], plan: EMPTY_PLAN, packages: [], formatted: 'skipped' };
      }
      const files = await this.templates.load(projectId, request.templateId);
      let rendered: FileOperation[];
      try {
        rendered = renderTemplate(files, templateVariables(request.name, pubspec.name));
      } catch (error) {
        if (error instanceof TemplateError) {
          return { ...base, problems: ['templateError'], details: [`${error.code}: ${error.detail}`], plan: EMPTY_PLAN, packages: [], formatted: 'skipped' };
        }
        throw error;
      }
      const formattedTemplate = await this.runner.formatGenerated(rendered, pubspec.dartSdk);
      return {
        ...base,
        problems: [],
        plan: await planChanges(fs, formattedTemplate.operations),
        packages: [],
        formatted: formattedTemplate.status,
      };
    }

    const nameToCheck = request.kind === 'feature' ? request.feature : request.name;
    if (checkName(nameToCheck)) {
      return { ...base, problems: ['invalidName'], plan: EMPTY_PLAN, packages: [], formatted: 'skipped' };
    }
    if (request.kind !== 'feature' && request.target !== '' && checkName(request.target)) {
      return { ...base, problems: ['invalidName'], plan: EMPTY_PLAN, packages: [], formatted: 'skipped' };
    }

    const fieldsText = request.kind === 'page' ? '' : request.fields;
    const parsed = parseFields(fieldsText, { allowWidgetTypes: request.kind === 'widget' });
    if (parsed.errors.length > 0) {
      return {
        ...base,
        problems: ['invalidFields'],
        details: parsed.errors.map((e) => e.input),
        plan: EMPTY_PLAN,
        packages: [],
        formatted: 'skipped',
      };
    }

    let operations: FileOperation[];
    let required: PackageRequirement[];
    let manualSteps: ManualStepId[] = [];
    let modifications: string[] = [];
    let problems: GeneratorProblem[] = [];
    let featureExists = false;

    if (request.kind === 'feature') {
      const names = featureNames(request.feature);
      featureExists = project.features.includes(names.feature);
      const fields: FieldSpec[] = parsed.fields.length > 0 || !request.parts.model ? parsed.fields : parseFields(DEFAULT_MODEL_FIELDS).fields;
      const choices = featureChoices(config, request);
      const input: FeatureInput = {
        packageName: pubspec.name,
        materialUi: usesMaterialUi(pubspec),
        names,
        choices,
        state: request.state,
        fields,
        parts: request.parts,
        existing: await this.existingParts(fs, { packageName: pubspec.name, names, choices, state: request.state, fields, parts: request.parts }),
      };
      problems = validateFeature(input);
      const injection = await fs.readText(INJECTION_PATH);
      const generated = generateFeature(input, injection === undefined ? {} : { injection });
      operations = generated.operations;
      required = generated.packages;
      manualSteps = generated.manualSteps;
      modifications = generated.modifications;
      if (request.parts.registerRoutes && problems.length === 0) {
        const index = await this.scan(root, fs, false);
        const generatedPaths = new Set(operations.map((o) => o.path));
        const pagePaths = operations.filter((o) => /\/pages\/[^/]+_page\.dart$/.test(o.path)).map((o) => o.path);
        const routes = registerGeneratedPages(operations, pagePaths, {
          packageName: pubspec.name,
          materialUi: usesMaterialUi(pubspec),
          routing: config.routing,
          files: index.files,
          importOf: (name) => importPath(index, name),
        });
        for (const op of routes.operations) {
          const i = operations.findIndex((o) => o.path === op.path);
          if (i >= 0) {
            operations[i] = op;
          } else {
            operations.push(op);
          }
        }
        modifications.push(...routes.modifications.filter((m) => !generatedPaths.has(m) && !modifications.includes(m)));
        manualSteps.push(...routes.manualSteps.filter((m) => !manualSteps.includes(m)));
        base.snippets.push(...routes.snippets);
      }
      // A model generation chosen for this feature becomes the project setting for the next ones.
      const modelChanged = choices.modelGeneration !== config.modelGeneration;
      const stateOp = request.parts.state ? await this.configOverride(fs, choices, names.feature, request.state) : undefined;
      const configOp = stateOp ?? (modelChanged ? await this.configPatchOp(fs, config, { modelGeneration: choices.modelGeneration }) : undefined);
      if (configOp) {
        operations.push(configOp);
        modifications.push(CONFIG_PATH);
      }
    } else {
      const folder = this.targetFolder(config, request);
      const result =
        request.kind === 'model'
          ? generateModel(pubspec.name, request.name, folder, parsed.fields, config.modelGeneration)
          : request.kind === 'widget'
            ? generateWidget(request.name, folder, request.widgetKind, parsed.fields, usesMaterialUi(pubspec))
            : generateEmptyPage(request.name, folder, usesMaterialUi(pubspec));
      operations = result.operations;
      required = result.packages;
      if (result.codeGeneration) {
        manualSteps = ['runBuildRunner'];
      }
    }

    const formattedOps = await this.runner.formatGenerated(operations, pubspec.dartSdk);
    const plan = problems.length > 0 ? EMPTY_PLAN : await planChanges(fs, formattedOps.operations);
    return {
      ...base,
      problems,
      featureExists,
      plan,
      modifications,
      manualSteps,
      packages: packageStatus(required, pubspec),
      formatted: formattedOps.status,
    };
  }

  private async prepareEdit(
    base: Omit<Prepared, 'problems' | 'plan' | 'packages' | 'formatted'>,
    config: ArchitectureConfig,
    packageName: string,
    pubspec: ReturnType<typeof parsePubspec>,
    request: Extract<GeneratorRequest, { kind: 'dependency' | 'route' | 'network' | 'storage' }>,
  ): Promise<Prepared> {
    const index = await this.scan(base.root, base.fs, config.dependencyInjection === 'riverpod');
    const fail = (problem: GeneratorProblem): Prepared => ({ ...base, problems: [problem], plan: EMPTY_PLAN, packages: [], formatted: 'skipped' });
    const ctx: RegistrationContext = {
      packageName,
      di: config.dependencyInjection,
      files: index.files,
      importOf: (name) => importPath(index, name),
    };
    let edit: EditResult;
    let packages: PackageRequirement[] = [];
    let configPatch: Partial<ArchitectureConfig> | undefined;

    if (request.kind === 'dependency' || request.kind === 'route') {
      const found = index.classes.get(request.className);
      if (!found || found.cls.abstract) {
        return fail('classNotFound');
      }
      const classFile = await base.fs.readText(found.path);
      const files = new Map(index.files);
      if (classFile !== undefined) {
        files.set(found.path, classFile);
      }
      if (request.kind === 'dependency') {
        edit = registerDependency(
          {
            className: found.cls.name,
            filePath: found.path,
            registerAs: registrationType(found.cls.name, found.cls.implementsTypes),
            params: found.cls.params ?? [],
            lifecycle: request.lifecycle,
          },
          { ...ctx, files },
        );
      } else {
        if (!isPage(found.cls)) {
          return fail('notAPage');
        }
        if (request.routePath !== '' && !/^\/[A-Za-z0-9\-_/:]*$/.test(request.routePath)) {
          return fail('invalidRoutePath');
        }
        edit = registerRoute(
          {
            className: found.cls.name,
            filePath: found.path,
            params: found.cls.params ?? [],
            ...(request.routePath !== '' && { path: request.routePath }),
          },
          { packageName, routing: config.routing, files, importOf: ctx.importOf, materialUi: usesMaterialUi(pubspec) },
        );
      }
    } else {
      const infra = request.kind === 'network' ? addNetwork(request.client, config, ctx) : addStorage(request.storage, config, ctx);
      if (infra.alreadyConfigured) {
        return fail('alreadyConfigured');
      }
      edit = infra;
      packages = infra.packages;
      configPatch = infra.configPatch;
    }

    const operations: FileOperation[] = [...edit.operations];
    const modifications = [...edit.modifications];
    if (configPatch) {
      const op = await this.configPatchOp(base.fs, config, configPatch);
      if (op) {
        operations.push(op);
        modifications.push(CONFIG_PATH);
      }
    }
    const formatted = await this.runner.formatGenerated(operations, pubspec.dartSdk);
    const plan = await planChanges(base.fs, formatted.operations);
    return {
      ...base,
      problems: [],
      plan,
      modifications,
      manualSteps: edit.manualSteps,
      snippets: edit.snippets,
      packages: packageStatus(packages, pubspec),
      formatted: formatted.status,
    };
  }

  private async configPatchOp(fs: NodeFileSystem, config: ArchitectureConfig, patch: Partial<ArchitectureConfig>): Promise<FileOperation | undefined> {
    const raw = await fs.readText(CONFIG_PATH);
    let original: Record<string, unknown> | undefined;
    try {
      const parsed: unknown = raw === undefined ? undefined : JSON.parse(raw);
      original = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined;
    } catch {
      original = undefined;
    }
    return { kind: 'file', path: CONFIG_PATH, content: serializeConfig({ ...config, ...patch }, original) };
  }

  /** Where standalone artefacts go: a feature's folder or lib/shared. */
  private targetFolder(config: ArchitectureConfig, request: Extract<GeneratorRequest, { kind: 'model' | 'widget' | 'page' }>): string {
    const shared = request.kind === 'model' ? 'shared/models' : 'shared/widgets';
    if (request.target === '') {
      if (request.kind === 'page') {
        throw new UserFacingError(translator()('generator.problem.invalidName'));
      }
      return shared;
    }
    const ctx = createFeatureContext({
      packageName: '',
      names: featureNames(request.target),
      choices: config,
      state: 'cubit',
      fields: [],
      parts: { model: false, data: false, state: false, pages: [], widget: false, registerDependencies: false },
    });
    return request.kind === 'model' ? ctx.paths.models : request.kind === 'widget' ? ctx.paths.widgets : ctx.paths.pages;
  }

  /** Detects parts that already exist so new code wires itself to them. */
  private async existingParts(fs: NodeFileSystem, input: FeatureInput): Promise<ExistingParts> {
    const everything = createFeatureContext({
      ...input,
      parts: { model: true, data: true, state: true, pages: [], widget: true, registerDependencies: false },
    });
    const exists = async (folder: string, file: string) => (await fs.stat(`lib/${folder}/${file}`)) === 'file';
    const facade = facadeNode(everything);
    const stateClass = input.state === 'bloc' ? everything.names.bloc : everything.names.cubit;
    return {
      model: await exists(everything.paths.models, everything.names.model.fileName),
      data: facade ? await exists(facade.ifaceFolder, facade.iface.fileName) : false,
      state: input.state !== 'none' && (await exists(everything.paths.state, stateClass.fileName)),
      widget: await exists(everything.paths.widgets, everything.names.tile.fileName),
    };
  }

  /** Records a per-feature state management override in config.json. */
  private async configOverride(
    fs: NodeFileSystem,
    config: ArchitectureConfig,
    feature: string,
    state: 'cubit' | 'bloc' | 'none',
  ): Promise<FileOperation | undefined> {
    const projectDefault = config.stateManagement;
    const current = config.features[feature]?.stateManagement;
    const needed = projectDefault === 'both' || state !== projectDefault;
    if (!needed || current === state) {
      return undefined;
    }
    const raw = await fs.readText(CONFIG_PATH);
    let original: Record<string, unknown> | undefined;
    try {
      const parsed: unknown = raw === undefined ? undefined : JSON.parse(raw);
      original = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined;
    } catch {
      original = undefined;
    }
    const next: ArchitectureConfig = {
      ...config,
      features: { ...config.features, [snakeCase(feature)]: { ...config.features[feature], stateManagement: state } },
    };
    return { kind: 'file', path: CONFIG_PATH, content: serializeConfig(next, original) };
  }
}

function isPage(cls: DartClass): boolean {
  return cls.extendsType !== undefined && WIDGET_BASES.test(cls.extendsType);
}

function relative(root: vscode.Uri, uri: vscode.Uri): string {
  const base = root.path.replace(/\/$/, '');
  return uri.path.startsWith(`${base}/`) ? uri.path.slice(base.length + 1) : '';
}

function importPath(index: ProjectIndex, className: string): string | undefined {
  const found = index.classes.get(className);
  return found ? `/${found.path.replace(/^lib\//, '')}` : undefined;
}

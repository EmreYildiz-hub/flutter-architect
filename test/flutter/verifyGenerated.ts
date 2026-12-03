/**
 * Golden check: generates architectures into real Flutter projects and runs
 * `flutter pub add`, `build_runner`, `dart format`, `flutter analyze` and
 * `flutter test` on them. Needs the Flutter SDK and network access (pub.dev).
 *
 *   npm run test:flutter            # all scenarios
 *   npm run test:flutter -- 2 4     # only scenarios 2 and 4
 */
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_CHOICES, type ArchitectureChoices } from '../../src/core/config/architectureConfig';
import { applyPlan, planChanges } from '../../src/core/filesystem/fileTransaction';
import { NodeFileSystem } from '../../src/core/filesystem/nodeFileSystem';
import { needsCodeGeneration, pubAddArguments, requiredPackages } from '../../src/core/package_manager/packageRequirements';
import { generateArchitecture } from '../../src/generators/architecture/architectureGenerator';
import { parseFields } from '../../src/core/naming/fields';
import { featureNames } from '../../src/core/naming/naming';
import { packageStatus } from '../../src/core/package_manager/packageRequirements';
import { parsePubspec } from '../../src/core/flutter/pubspec';
import { ALL_PARTS, createFeatureContext, type FeatureInput } from '../../src/generators/feature/featureSpec';
import { generateFeature, INJECTION_PATH } from '../../src/generators/feature/featureGenerator';
import { generateEmptyPage, generateModel, generateWidget } from '../../src/generators/standalone';
import { featureChoices, quickFeatureRequest, quickFeatureState } from '../../src/generators/feature/quickFeature';
import { generateCommonWidget, supportsDropdownInitialValue, WRAPPED_WIDGETS } from '../../src/generators/widget/commonWidget';
import { DEFAULT_MODEL_FIELDS } from '../../src/core/naming/fields';
import type { FileOperation } from '../../src/core/filesystem/fileTransaction';
import { readdirSync, readFileSync } from 'node:fs';
import { parseClasses } from '../../src/core/dart/dartSource';
import { registerDependency, registrationType } from '../../src/generators/dependency/registration';
import { addNetwork, addStorage } from '../../src/generators/infrastructure/infrastructure';
import { registerGeneratedPages, registerRoute } from '../../src/generators/routing/routeRegistration';
import type { EditResult } from '../../src/generators/shared/edits';
import { createConfig } from '../../src/core/config/architectureConfig';
import { usesMaterialUi } from '../../src/generators/architecture/dart';
import { analyzeProject } from '../../src/analyzers/projectAnalyzer';
import { renderTemplate, SENTINEL_NAME, SENTINEL_PACKAGE, templateVariables, toTemplate } from '../../src/templates/templateEngine';
import { runProcess } from '../../src/utils/process';

const FLUTTER = process.platform === 'win32' ? 'flutter.bat' : 'flutter';
const DART = process.platform === 'win32' ? 'dart.bat' : 'dart';

export const SCENARIOS: readonly { name: string; choices: ArchitectureChoices }[] = [
  { name: 'default (cubit, get_it, dio, go_router)', choices: DEFAULT_CHOICES },
  {
    name: 'clean, bloc, injectable, http, auto_route, freezed, both storages, dark',
    choices: {
      ...DEFAULT_CHOICES,
      architecture: 'clean',
      stateManagement: 'bloc',
      dependencyInjection: 'get_it_injectable',
      dataAccess: 'repository_datasource',
      network: 'http',
      routing: 'auto_route',
      modelGeneration: 'freezed',
      storage: 'both',
      theme: 'dark',
    },
  },
  {
    name: 'feature-first, no state, riverpod, custom network, navigator 1, json_serializable, secure, light',
    choices: {
      ...DEFAULT_CHOICES,
      architecture: 'feature_first',
      stateManagement: 'none',
      dependencyInjection: 'riverpod',
      network: 'custom',
      routing: 'navigator_1',
      modelGeneration: 'json_serializable',
      storage: 'secure_storage',
      theme: 'light',
    },
  },
  {
    name: 'custom, both, provider, no network, navigator 2, custom storage',
    choices: {
      ...DEFAULT_CHOICES,
      architecture: 'custom',
      customFolders: ['shared/widgets'],
      stateManagement: 'both',
      dependencyInjection: 'provider',
      dataAccess: 'custom',
      network: 'none',
      routing: 'navigator_2',
      storage: 'custom',
    },
  },
  {
    name: 'manual DI, dio, no routing, no storage',
    choices: { ...DEFAULT_CHOICES, dependencyInjection: 'manual', routing: 'none', storage: 'none', theme: 'light' },
  },
  {
    name: 'get_it without services',
    choices: { ...DEFAULT_CHOICES, stateManagement: 'none', network: 'none', storage: 'none' },
  },
];

async function step(label: string, command: string, args: string[], cwd: string): Promise<void> {
  const started = Date.now();
  const result = await runProcess(command, args, { cwd });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (result.exitCode !== 0) {
    throw new Error(`${label} failed (${seconds}s)\n${result.stdout}\n${result.stderr}`);
  }
  process.stdout.write(`    ✔ ${label} (${seconds}s)\n`);
}

const FIELDS = parseFields(
  'id: int, name: String, price: double?, active: bool, tags: List<String>, created_at: DateTime, note: String?',
).fields;

/** Set from the `flutter create` base project: Flutter 3.47+ projects depend on material_ui. */
let MATERIAL_UI = false;

async function generateFeatures(
  fs: NodeFileSystem,
  choices: ArchitectureChoices,
): Promise<{ packages: { name: string; dev: boolean }[]; codeGeneration: boolean }> {
  const projectState = choices.stateManagement === 'both' ? 'bloc' : choices.stateManagement;
  const otherState = projectState === 'none' ? 'cubit' : 'none';
  const listable = choices.dataAccess !== 'custom';
  const inputs: FeatureInput[] = [
    {
      packageName: 'verify_app',
      names: featureNames('products'),
      choices,
      state: projectState,
      fields: FIELDS,
      materialUi: MATERIAL_UI,
      parts: { ...ALL_PARTS, registerRoutes: true, pages: listable ? ['list', 'detail', 'form'] : ['detail', 'form'] },
    },
    {
      packageName: 'verify_app',
      names: featureNames('Sipariş Kalemleri'),
      choices,
      state: otherState,
      fields: parseFields('id: String, quantity: int, meta: Map<String, dynamic>?').fields,
      materialUi: MATERIAL_UI,
      parts: { ...ALL_PARTS, widget: false, pages: listable ? ['list', 'form'] : ['form'] },
    },
  ];
  // Quick "Scaffold Feature" command: name only, everything else from the config.
  const config = createConfig(choices);
  const quickState = quickFeatureState(config, 'orders') ?? 'cubit';
  // Plain Dart model whatever the project uses (the command asks; manual is the no-.g.dart answer).
  const quick = quickFeatureRequest(config, 'orders', quickState, 'manual');
  inputs.push({
    packageName: 'verify_app',
    names: featureNames('orders'),
    choices: featureChoices(choices, quick),
    state: quickState,
    fields: parseFields(DEFAULT_MODEL_FIELDS).fields,
    materialUi: MATERIAL_UI,
    parts: quick.parts,
  });
  const packages: { name: string; dev: boolean }[] = [];
  let codeGeneration = false;
  for (const input of inputs) {
    const injection = await fs.readText(INJECTION_PATH);
    const result = generateFeature(input, injection === undefined ? {} : { injection });
    const operations = [...result.operations];
    const modifications = new Set(result.modifications);
    if (input.parts.registerRoutes) {
      const index = await projectIndex(fs);
      const pages = operations.filter((o) => /\/pages\/[^/]+_page\.dart$/.test(o.path)).map((o) => o.path);
      const routes = registerGeneratedPages(operations, pages, { packageName: 'verify_app', materialUi: MATERIAL_UI, routing: choices.routing, files: index.files, importOf: index.importOf });
      for (const op of routes.operations) {
        const i = operations.findIndex((o) => o.path === op.path);
        if (i >= 0) {
          operations[i] = op;
        } else {
          operations.push(op);
        }
      }
      routes.modifications.filter((m) => !result.operations.some((o) => o.path === m)).forEach((m) => modifications.add(m));
      codeGeneration ||= routes.manualSteps.includes('runBuildRunner');
    }
    await write(fs, operations, modifications);
    packages.push(...result.packages);
    codeGeneration ||= result.manualSteps.includes('runBuildRunner');
  }
  const ctx = createFeatureContext(inputs[0] as FeatureInput);
  const model = generateModel('verify_app', 'Product Image', ctx.paths.models, parseFields('url: String, width: int?, takenAt: DateTime?').fields, choices.modelGeneration);
  const widget = generateWidget('price badge', 'shared/widgets', 'custom', parseFields('label: String, onTap: VoidCallback?', { allowWidgetTypes: true }).fields, MATERIAL_UI);
  const stateful = generateWidget('rating bar', ctx.paths.widgets, 'stateful', [], MATERIAL_UI);
  const page = generateEmptyPage('settings', ctx.paths.pages, MATERIAL_UI);
  // "Create Common Widget": every wrapped widget, stateless and stateful.
  const dropdownInitialValue = supportsDropdownInitialValue(parsePubspec((await fs.readText('pubspec.yaml')) ?? '').dartSdk);
  for (const wraps of WRAPPED_WIDGETS) {
    for (const kind of ['stateless', 'stateful'] as const) {
      const common = generateCommonWidget({ name: `custom ${wraps} ${kind}`, kind, wraps, folder: 'shared/widgets', materialUi: MATERIAL_UI, dropdownInitialValue });
      await write(fs, common.operations, new Set());
    }
  }
  for (const r of [model, widget, stateful, page]) {
    await write(fs, r.operations, new Set());
    packages.push(...r.packages);
    codeGeneration ||= r.codeGeneration;
  }

  // Phase 4: route a hand-made page, register hand-written classes, add missing infrastructure.
  const settings = page.operations[0];
  if (settings?.kind === 'file') {
    const index = await projectIndex(fs);
    codeGeneration ||= await applyEdit(fs, registerRoute({ className: 'SettingsPage', filePath: settings.path, params: [] }, { packageName: 'verify_app', materialUi: MATERIAL_UI, routing: choices.routing, files: index.files, importOf: index.importOf }));
  }
  await fs.createDirectory('lib/core/services').catch(() => undefined);
  await fs.writeText(
    'lib/core/services/clock.dart',
    "class Clock {\n  const Clock();\n\n  DateTime now() => DateTime.now();\n}\n\nabstract interface class IGreetingService {\n  String greet();\n}\n\nclass GreetingService implements IGreetingService {\n  const GreetingService(this._clock);\n\n  final Clock _clock;\n\n  @override\n  String greet() => _clock.now().toIso8601String();\n}\n",
  );
  for (const className of ['Clock', 'GreetingService']) {
    const index = await projectIndex(fs);
    const cls = parseClasses((await fs.readText('lib/core/services/clock.dart')) ?? '').find((c) => c.name === className);
    if (cls) {
      codeGeneration ||= await applyEdit(
        fs,
        registerDependency(
          { className, filePath: 'lib/core/services/clock.dart', registerAs: registrationType(className, cls.implementsTypes), params: cls.params ?? [], lifecycle: 'lazySingleton' },
          { packageName: 'verify_app', di: choices.dependencyInjection, files: index.files, importOf: index.importOf },
        ),
      );
    }
  }
  for (const add of [
    (ctx: Parameters<typeof addNetwork>[2]) => addNetwork('dio', config, ctx),
    (ctx: Parameters<typeof addNetwork>[2]) => addStorage('both', config, ctx),
  ]) {
    const index = await projectIndex(fs);
    const result = add({ packageName: 'verify_app', di: choices.dependencyInjection, files: index.files, importOf: index.importOf });
    if (!result.alreadyConfigured) {
      packages.push(...result.packages);
      codeGeneration ||= await applyEdit(fs, result);
    }
  }
  // Phase 5: a feature made from a custom template (built-in feature → placeholders → new name).
  const template = generateFeature({
    packageName: SENTINEL_PACKAGE,
    names: featureNames(SENTINEL_NAME),
    choices,
    state: projectState,
    fields: FIELDS,
    materialUi: MATERIAL_UI,
    parts: { ...ALL_PARTS, registerDependencies: false, pages: listable ? ['list', 'detail'] : ['detail'] },
  }).operations.map((o) => ({ path: toTemplate(o.path), content: toTemplate(o.kind === 'file' ? o.content : '') }));
  await write(fs, renderTemplate(template, templateVariables('team members', 'verify_app')), new Set());
  return { packages, codeGeneration };
}

/** Runs our own Project Analyzer on the generated project: it must not report errors. */
async function selfAnalyze(fs: NodeFileSystem, dir: string): Promise<void> {
  const index = await projectIndex(fs);
  const files = new Map([...index.files].filter(([p]) => p.endsWith('.dart')));
  for (const [p, c] of (await testFiles(fs)).entries()) {
    files.set(p, c);
  }
  const directories: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(join(dir, d), { withFileTypes: true })) {
      if (e.isDirectory()) {
        directories.push(`${d}/${e.name}`);
        walk(`${d}/${e.name}`);
      }
    }
  };
  walk('lib');
  const report = analyzeProject({ pubspec: parsePubspec(readFileSync(join(dir, 'pubspec.yaml'), 'utf8')), files, directories });
  const errors = report.findings.filter((f) => f.severity === 'error');
  if (errors.length) {
    throw new Error(`Project Analyzer found errors: ${JSON.stringify(errors)}`);
  }
  process.stdout.write(`    ✔ project analyzer: no errors (${report.findings.length} findings, layout ${report.layout})\n`);
}

async function testFiles(fs: NodeFileSystem): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  for (const e of readdirSync(join(fsRoot(fs), 'test'), { withFileTypes: true })) {
    if (e.isFile() && e.name.endsWith('.dart')) {
      result.set(`test/${e.name}`, (await fs.readText(`test/${e.name}`)) ?? '');
    }
  }
  return result;
}

async function projectIndex(fs: NodeFileSystem): Promise<{ files: Map<string, string>; importOf: (name: string) => string | undefined }> {
  const files = new Map<string, string>();
  const classes = new Map<string, string>();
  const walk = async (dir: string): Promise<void> => {
    for (const entry of readdirSync(join(fsRoot(fs), dir), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(path);
      } else if (path.endsWith('.dart') && !/\.(g|freezed|gr|config)\.dart$/.test(path)) {
        const content = (await fs.readText(path)) ?? '';
        files.set(path, content);
        for (const cls of parseClasses(content)) {
          if (!classes.has(cls.name)) {
            classes.set(cls.name, `/${path.replace(/^lib\//, '')}`);
          }
        }
      }
    }
  };
  await walk('lib');
  return { files, importOf: (name) => classes.get(name) };
}

function fsRoot(fs: NodeFileSystem): string {
  return (fs as unknown as { root: string }).root;
}

/** Writes an edit (its modifications are intended) and tells whether build_runner is needed. */
async function applyEdit(fs: NodeFileSystem, edit: EditResult): Promise<boolean> {
  await write(fs, edit.operations, new Set(edit.modifications));
  return edit.manualSteps.includes('runBuildRunner');
}

async function write(fs: NodeFileSystem, operations: FileOperation[], accepted: ReadonlySet<string>): Promise<void> {
  const plan = await planChanges(fs, operations);
  const unexpected = plan.changes.filter((c) => c.status === 'conflict' && !accepted.has(c.operation.path));
  if (unexpected.length) {
    throw new Error(`Unexpected conflicts: ${unexpected.map((c) => c.operation.path).join(', ')}`);
  }
  await applyPlan(fs, plan, { acceptedConflicts: accepted });
}

async function main(): Promise<void> {
  const only = process.argv.slice(2).map(Number).filter(Boolean);
  const work = mkdtempSync(join(tmpdir(), 'fa-verify-'));
  const base = join(work, 'base');
  let failures = 0;
  try {
    await step('flutter create', FLUTTER, ['create', '--no-pub', '--project-name', 'verify_app', base], work);
    MATERIAL_UI = usesMaterialUi(parsePubspec(readFileSync(join(base, 'pubspec.yaml'), 'utf8')));
    process.stdout.write(`    Material import: ${MATERIAL_UI ? 'package:material_ui' : 'package:flutter/material'}\n`);
    for (const [index, scenario] of SCENARIOS.entries()) {
      if (only.length && !only.includes(index + 1)) {
        continue;
      }
      process.stdout.write(`\n  ${index + 1}. ${scenario.name}\n`);
      const dir = join(work, `s${index + 1}`);
      cpSync(base, dir, { recursive: true });
      try {
        const fs = new NodeFileSystem(dir);
        const { operations } = generateArchitecture({ packageName: 'verify_app', choices: scenario.choices, materialUi: MATERIAL_UI });
        const plan = await planChanges(fs, operations);
        const conflicts = new Set(plan.changes.filter((c) => c.status === 'conflict').map((c) => c.operation.path));
        await applyPlan(fs, plan, { acceptedConflicts: conflicts });

        const pubAdd = pubAddArguments(requiredPackages(scenario.choices));
        if (pubAdd.length) {
          await step('flutter pub add', FLUTTER, pubAdd, dir);
        } else {
          await step('flutter pub get', FLUTTER, ['pub', 'get'], dir);
        }
        if (needsCodeGeneration(scenario.choices)) {
          await step('build_runner', DART, ['run', 'build_runner', 'build', '--delete-conflicting-outputs'], dir);
        }
        await step('dart format (unchanged)', DART, ['format', '--output=none', '--set-exit-if-changed', 'lib', 'test'], dir);
        await step('flutter analyze', FLUTTER, ['analyze', '--no-pub'], dir);
        await step('flutter test', FLUTTER, ['test', '--no-pub'], dir);

        // Phase 3: features and standalone generators on top of the architecture.
        const extra = await generateFeatures(fs, scenario.choices);
        const pubspec = parsePubspec(readFileSync(join(dir, 'pubspec.yaml'), 'utf8'));
        const missing = packageStatus(extra.packages, pubspec).filter((p) => !p.installed);
        if (missing.length) {
          await step('flutter pub add (features)', FLUTTER, pubAddArguments(missing), dir);
        }
        if (extra.codeGeneration) {
          await step('build_runner (features)', DART, ['run', 'build_runner', 'build', '--delete-conflicting-outputs'], dir);
        }
        await selfAnalyze(fs, dir);
        await step('dart format (as the extension does)', DART, ['format', 'lib', 'test'], dir);
        await step('flutter analyze (features)', FLUTTER, ['analyze', '--no-pub'], dir);
        await step('flutter test (features)', FLUTTER, ['test', '--no-pub'], dir);
      } catch (error) {
        failures++;
        process.stdout.write(`    ✘ ${error instanceof Error ? error.message : String(error)}\n    (kept at ${dir})\n`);
      }
    }
  } finally {
    if (failures === 0) {
      rmSync(work, { recursive: true, force: true });
    }
  }
  process.stdout.write(failures ? `\n${failures} scenario(s) failed.\n` : '\nAll scenarios passed.\n');
  process.exitCode = failures ? 1 : 0;
}

if (require.main === module) {
  void main();
}

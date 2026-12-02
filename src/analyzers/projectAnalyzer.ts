import type { ArchitectureConfig } from '../core/config/architectureConfig';
import { detectStack, type DetectedStack } from '../core/flutter/packageCatalog';
import type { PubspecInfo } from '../core/flutter/pubspec';
import { singularizeWord, words } from '../core/naming/naming';

/**
 * Read-only project analysis. Pure: the caller supplies file contents and the
 * directory list; nothing here touches the file system or changes the project.
 */

export type LayoutStyle = 'feature_first' | 'clean' | 'layer_first' | 'flat' | 'unknown';
export type Severity = 'error' | 'warning' | 'info';

export type FindingKind =
  | 'missingArchitectureFile'
  | 'brokenImport'
  | 'undeclaredPackage'
  | 'unusedDependency'
  | 'duplicateFolder'
  | 'similarFeature'
  | 'noArchitectureConfig'
  | 'multipleStateManagement'
  | 'multipleDependencyInjection'
  | 'multipleRouting'
  | 'configMismatch';

export interface Finding {
  readonly kind: FindingKind;
  readonly severity: Severity;
  /** Project-relative file or folder the finding is about. */
  readonly path?: string;
  /** 1-based line for file findings. */
  readonly line?: number;
  /** Kind-specific value (package name, import URI, config key …). */
  readonly subject: string;
  /** Second value where useful (e.g. the other folder of a duplicate). */
  readonly other?: string;
}

export interface AnalysisInput {
  readonly pubspec: PubspecInfo;
  /** Dart files under lib/, test/, bin/ and integration_test/: path → content. */
  readonly files: ReadonlyMap<string, string>;
  /** Every directory under lib/ (project-relative, "/"-separated). */
  readonly directories: readonly string[];
  readonly config?: ArchitectureConfig;
  /** Files the configured architecture is expected to have. */
  readonly expectedFiles?: readonly string[];
  /** Packages the configured architecture installs (unused ones are only informational). */
  readonly expectedPackages?: readonly string[];
}

export interface AnalysisReport {
  readonly projectName: string;
  readonly layout: LayoutStyle;
  readonly stack: DetectedStack;
  readonly features: readonly string[];
  readonly counts: { readonly dartFiles: number; readonly libFiles: number; readonly testFiles: number };
  readonly findings: readonly Finding[];
}

/** Packages that are used without a `package:` import, or are tools. */
const IMPLICITLY_USED = new Set([
  'flutter',
  'flutter_localizations',
  'cupertino_icons',
  'flutter_native_splash',
  'flutter_launcher_icons',
  'intl_utils',
]);

const GENERATED = /\.(g|freezed|gr|config|mocks)\.dart$/;
const IMPORT_RE = /^\s*(?:import|export)\s+['"]([^'"]+)['"]/gm;
const PART_RE = /^\s*part\s+['"]([^'"]+)['"]\s*;/gm;

function lineOf(content: string, index: number): number {
  return content.slice(0, index).split('\n').length;
}

function resolveRelative(from: string, target: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const segment of target.split('/')) {
    if (segment === '..') {
      parts.pop();
    } else if (segment !== '.' && segment !== '') {
      parts.push(segment);
    }
  }
  return parts.join('/');
}

export function detectLayout(directories: readonly string[]): LayoutStyle {
  const has = (d: string) => directories.includes(d);
  const features = directories.filter((d) => /^lib\/features\/[^/]+$/.test(d));
  if (features.length > 0) {
    const clean = features.some((f) => has(`${f}/domain`) && has(`${f}/data`));
    return clean ? 'clean' : 'feature_first';
  }
  const layers = ['screens', 'pages', 'views', 'models', 'services', 'widgets', 'providers', 'controllers', 'repositories'];
  if (layers.filter((l) => has(`lib/${l}`)).length >= 2) {
    return 'layer_first';
  }
  return directories.some((d) => d.startsWith('lib/')) ? 'unknown' : 'flat';
}

/** Folders in the same parent that differ only by case, separators or plural form. */
function duplicateFolders(directories: readonly string[]): Finding[] {
  const byParent = new Map<string, string[]>();
  for (const dir of directories) {
    const parent = dir.split('/').slice(0, -1).join('/');
    byParent.set(parent, [...(byParent.get(parent) ?? []), dir]);
  }
  const findings: Finding[] = [];
  for (const [, siblings] of byParent) {
    const seen = new Map<string, string>();
    for (const dir of siblings.sort()) {
      const name = dir.split('/').pop() ?? '';
      const w = words(name);
      const last = w.pop();
      const key = [...w, last === undefined ? '' : singularizeWord(last)].join('_');
      const previous = seen.get(key);
      if (previous) {
        findings.push({ kind: dir.startsWith('lib/features/') ? 'similarFeature' : 'duplicateFolder', severity: 'warning', path: previous, subject: previous, other: dir });
      } else {
        seen.set(key, dir);
      }
    }
  }
  return findings;
}

export function analyzeProject(input: AnalysisInput): AnalysisReport {
  const { pubspec, files } = input;
  const findings: Finding[] = [];
  const declared = new Set([...Object.keys(pubspec.dependencies), ...Object.keys(pubspec.devDependencies)]);
  const used = new Set<string>();
  const paths = new Set(files.keys());
  const self = pubspec.name;

  for (const [path, content] of files) {
    if (GENERATED.test(path)) {
      continue;
    }
    for (const match of content.matchAll(IMPORT_RE)) {
      const uri = match[1] as string;
      const line = lineOf(content, match.index ?? 0);
      if (uri.startsWith('dart:')) {
        continue;
      }
      if (uri.startsWith('package:')) {
        const [pkg, ...rest] = uri.slice('package:'.length).split('/');
        if (!pkg) {
          continue;
        }
        used.add(pkg);
        if (pkg === self) {
          const target = `lib/${rest.join('/')}`;
          // Files produced by build_runner (injection.config.dart, *.g.dart …) appear after code generation.
          if (!paths.has(target) && !GENERATED.test(target)) {
            findings.push({ kind: 'brokenImport', severity: 'error', path, line, subject: uri });
          }
        } else if (!declared.has(pkg) && !IMPLICITLY_USED.has(pkg) && pkg !== 'flutter_test') {
          findings.push({ kind: 'undeclaredPackage', severity: 'error', path, line, subject: pkg });
        }
        continue;
      }
      const target = resolveRelative(path, uri);
      if (!paths.has(target) && !GENERATED.test(target)) {
        findings.push({ kind: 'brokenImport', severity: 'error', path, line, subject: uri });
      }
    }
    for (const match of content.matchAll(PART_RE)) {
      const target = resolveRelative(path, match[1] as string);
      // Generated parts may legitimately be missing until build_runner runs.
      if (!paths.has(target) && !GENERATED.test(target)) {
        findings.push({ kind: 'brokenImport', severity: 'error', path, line: lineOf(content, match.index ?? 0), subject: match[1] as string });
      }
    }
  }

  for (const name of Object.keys(pubspec.dependencies)) {
    if (!used.has(name) && !IMPLICITLY_USED.has(name) && pubspec.dependencies[name]?.source !== 'sdk') {
      const planned = input.expectedPackages?.includes(name) === true;
      findings.push({
        kind: 'unusedDependency',
        severity: planned ? 'info' : 'warning',
        path: 'pubspec.yaml',
        subject: name,
        ...(planned && { other: 'architecture' }),
      });
    }
  }

  findings.push(...duplicateFolders(input.directories));

  const stack = detectStack(pubspec);
  const multiples: [FindingKind, readonly string[]][] = [
    ['multipleStateManagement', stack.stateManagement.filter((p) => p !== 'bloc' && p !== 'hydrated_bloc')],
    ['multipleDependencyInjection', stack.dependencyInjection.filter((p) => p !== 'injectable' && p !== 'injectable_generator')],
    ['multipleRouting', stack.routing.filter((p) => p !== 'auto_route_generator')],
  ];
  for (const [kind, packages] of multiples) {
    const distinct = new Set(packages.map((p) => (/riverpod/.test(p) ? 'riverpod' : p)));
    if (distinct.size > 1) {
      findings.push({ kind, severity: 'info', path: 'pubspec.yaml', subject: [...distinct].join(', ') });
    }
  }

  if (!input.config) {
    findings.push({ kind: 'noArchitectureConfig', severity: 'info', subject: '.flutter_architect/config.json' });
  } else {
    for (const expected of input.expectedFiles ?? []) {
      if (!paths.has(expected) && expected.endsWith('.dart')) {
        findings.push({ kind: 'missingArchitectureFile', severity: 'warning', path: expected, subject: expected });
      }
    }
    const expectations: [keyof ArchitectureConfig, string, readonly string[]][] = [
      ['routing', 'go_router', ['go_router']],
      ['routing', 'auto_route', ['auto_route']],
      ['dependencyInjection', 'get_it', ['get_it']],
      ['dependencyInjection', 'get_it_injectable', ['get_it', 'injectable']],
      ['dependencyInjection', 'riverpod', ['flutter_riverpod', 'riverpod', 'hooks_riverpod']],
      ['dependencyInjection', 'provider', ['provider']],
      ['network', 'dio', ['dio']],
      ['network', 'http', ['http']],
    ];
    for (const [key, value, packages] of expectations) {
      if (input.config[key] === value && !packages.some((p) => declared.has(p))) {
        findings.push({ kind: 'configMismatch', severity: 'warning', path: 'pubspec.yaml', subject: `${key}: ${value}`, other: packages.join(' / ') });
      }
    }
  }

  const libFiles = [...paths].filter((p) => p.startsWith('lib/') && !GENERATED.test(p)).length;
  const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  return {
    projectName: pubspec.name,
    layout: detectLayout(input.directories),
    stack,
    features: input.directories.filter((d) => /^lib\/features\/[^/]+$/.test(d)).map((d) => d.split('/').pop() as string),
    counts: {
      dartFiles: paths.size,
      libFiles,
      testFiles: [...paths].filter((p) => p.startsWith('test/') || p.startsWith('integration_test/')).length,
    },
    findings: findings.sort((a, b) => order[a.severity] - order[b.severity] || a.kind.localeCompare(b.kind) || (a.path ?? '').localeCompare(b.path ?? '')),
  };
}

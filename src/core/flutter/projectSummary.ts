import { parseConfig, type ArchitectureConfig, type ConfigIssue } from '../config/architectureConfig';
import { detectStack, type DetectedStack } from './packageCatalog';
import { parsePubspec } from './pubspec';

/** Serializable description of a Flutter project, shared with the dashboard. */
export interface ProjectSummary {
  /** Stable id: the project root URI as a string. */
  readonly id: string;
  readonly name: string;
  /** Human readable location relative to the workspace. */
  readonly label: string;
  readonly version?: string;
  readonly dartSdk?: string;
  readonly dependencyCount: number;
  readonly hasArchitectureConfig: boolean;
  readonly stack?: DetectedStack;
  /** Set when pubspec.yaml exists but cannot be parsed. */
  readonly error?: string;
  /** Saved architecture configuration, when `.flutter_architect/config.json` is valid. */
  readonly config?: ArchitectureConfig;
  /** Problems found in the configuration file (invalid JSON is reported as `invalid_json`). */
  readonly configIssues?: readonly (ConfigIssue | { readonly path: ''; readonly code: 'invalid_json' })[];
  /** True when the project has a `lib/` folder. */
  readonly hasLibFolder: boolean;
  /** Folder names under `lib/features`. */
  readonly features: readonly string[];
}

export interface ProjectSource {
  readonly id: string;
  readonly label: string;
  /** Folder name, used as a fallback name when pubspec.yaml is unreadable. */
  readonly folderName: string;
  readonly pubspecContent: string;
  /** Content of `.flutter_architect/config.json`, when present. */
  readonly configContent?: string;
  readonly hasLibFolder: boolean;
  readonly features?: readonly string[];
}

function readConfig(content: string | undefined): Pick<ProjectSummary, 'config' | 'configIssues'> {
  if (content === undefined) {
    return {};
  }
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return { configIssues: [{ path: '', code: 'invalid_json' }] };
  }
  const parsed = parseConfig(raw);
  return {
    ...(parsed.config && { config: parsed.config }),
    ...(parsed.issues.length > 0 && { configIssues: parsed.issues }),
  };
}

/**
 * Builds a summary from raw pubspec content. Returns `undefined` for valid
 * pubspecs that are not Flutter projects (pure Dart packages).
 */
export function summarizeProject(source: ProjectSource): ProjectSummary | undefined {
  let pubspec;
  try {
    pubspec = parsePubspec(source.pubspecContent);
  } catch (error) {
    return {
      id: source.id,
      name: source.folderName,
      label: source.label,
      dependencyCount: 0,
      hasArchitectureConfig: source.configContent !== undefined,
      hasLibFolder: source.hasLibFolder,
      features: source.features ?? [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
  if (!pubspec.isFlutterProject) {
    return undefined;
  }
  return {
    id: source.id,
    name: pubspec.name,
    label: source.label,
    ...(pubspec.version !== undefined && { version: pubspec.version }),
    ...(pubspec.dartSdk !== undefined && { dartSdk: pubspec.dartSdk }),
    dependencyCount: Object.keys(pubspec.dependencies).length,
    hasArchitectureConfig: source.configContent !== undefined,
    hasLibFolder: source.hasLibFolder,
    features: source.features ?? [],
    stack: detectStack(pubspec),
    ...readConfig(source.configContent),
  };
}

/**
 * Label of a project relative to its workspace folder. Works on URI paths
 * (always "/"-separated), so it behaves identically on Windows, macOS and Linux.
 */
export function projectLabel(
  folderName: string,
  folderUriPath: string,
  projectUriPath: string,
  multiRoot: boolean,
): string {
  const base = folderUriPath.replace(/\/+$/, '');
  const target = projectUriPath.replace(/\/+$/, '');
  let relative = '';
  if (target !== base && target.toLowerCase().startsWith(base.toLowerCase() + '/')) {
    relative = target.slice(base.length + 1);
  }
  if (!relative) {
    return folderName;
  }
  return multiRoot ? `${folderName}/${relative}` : relative;
}

export function compareProjects(a: ProjectSummary, b: ProjectSummary): number {
  const depth = (s: ProjectSummary) => s.label.split('/').length;
  return depth(a) - depth(b) || a.label.localeCompare(b.label);
}

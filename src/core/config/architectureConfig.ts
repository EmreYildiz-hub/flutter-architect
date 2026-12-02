/**
 * Project architecture configuration stored in `.flutter_architect/config.json`.
 * Pure module: validation, defaults and compatibility rules.
 */

export const CONFIG_SCHEMA_VERSION = 1;

export const OPTION_VALUES = {
  architecture: ['pragmatic_feature_first', 'clean', 'feature_first', 'custom'],
  stateManagement: ['cubit', 'bloc', 'both', 'none'],
  dependencyInjection: ['get_it', 'get_it_injectable', 'riverpod', 'provider', 'manual'],
  dataAccess: ['service_interface', 'repository_datasource', 'service_repository', 'custom'],
  network: ['dio', 'http', 'custom', 'none'],
  routing: ['go_router', 'auto_route', 'navigator_1', 'navigator_2', 'none'],
  modelGeneration: ['manual', 'json_serializable', 'freezed'],
  storage: ['shared_preferences', 'secure_storage', 'both', 'custom', 'none'],
  theme: ['light_dark', 'light', 'dark'],
} as const;

export type OptionKey = keyof typeof OPTION_VALUES;
export const OPTION_KEYS = Object.keys(OPTION_VALUES) as OptionKey[];

export type Architecture = (typeof OPTION_VALUES.architecture)[number];
export type StateManagement = (typeof OPTION_VALUES.stateManagement)[number];
export type DependencyInjection = (typeof OPTION_VALUES.dependencyInjection)[number];
export type DataAccess = (typeof OPTION_VALUES.dataAccess)[number];
export type Network = (typeof OPTION_VALUES.network)[number];
export type Routing = (typeof OPTION_VALUES.routing)[number];
export type ModelGeneration = (typeof OPTION_VALUES.modelGeneration)[number];
export type Storage = (typeof OPTION_VALUES.storage)[number];
export type Theme = (typeof OPTION_VALUES.theme)[number];

/** Folders a custom architecture may switch on or off. */
export const CUSTOM_FOLDERS = [
  'core/extensions',
  'shared/widgets',
  'shared/dialogs',
  'shared/models',
  'shared/enums',
  'shared/helpers',
  'shared/formatters',
] as const;
export type CustomFolder = (typeof CUSTOM_FOLDERS)[number];

export interface ArchitectureChoices {
  readonly architecture: Architecture;
  readonly stateManagement: StateManagement;
  readonly dependencyInjection: DependencyInjection;
  readonly dataAccess: DataAccess;
  readonly network: Network;
  readonly routing: Routing;
  readonly modelGeneration: ModelGeneration;
  readonly storage: Storage;
  readonly theme: Theme;
  /** Only used when `architecture` is `custom`. */
  readonly customFolders: readonly CustomFolder[];
}

/** Per-feature overrides; only the state management choice is overridable today. */
export interface FeatureOverride {
  readonly stateManagement?: Exclude<StateManagement, 'both'>;
}

export interface ArchitectureConfig extends ArchitectureChoices {
  readonly $schemaVersion: number;
  readonly features: Readonly<Record<string, FeatureOverride>>;
}

export const DEFAULT_CHOICES: ArchitectureChoices = {
  architecture: 'pragmatic_feature_first',
  stateManagement: 'cubit',
  dependencyInjection: 'get_it',
  dataAccess: 'service_interface',
  network: 'dio',
  routing: 'go_router',
  modelGeneration: 'manual',
  storage: 'shared_preferences',
  theme: 'light_dark',
  customFolders: [...CUSTOM_FOLDERS],
};

export function isOptionValue<K extends OptionKey>(key: K, value: unknown): value is ArchitectureChoices[K] {
  return (OPTION_VALUES[key] as readonly unknown[]).includes(value);
}

export interface ConfigIssue {
  /** JSON path of the problem, e.g. "routing" or "features.orders.stateManagement". */
  readonly path: string;
  readonly code: 'invalid_value' | 'invalid_type' | 'unsupported_version';
  readonly value?: unknown;
}

export interface ParsedConfig {
  /** Present when the document is usable (possibly with defaults filled in). */
  readonly config?: ArchitectureConfig;
  readonly issues: readonly ConfigIssue[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses untrusted JSON. Invalid values are reported, never silently replaced:
 * callers decide whether to continue with defaults.
 */
export function parseConfig(raw: unknown): ParsedConfig {
  if (!isRecord(raw)) {
    return { issues: [{ path: '', code: 'invalid_type', value: raw }] };
  }
  const issues: ConfigIssue[] = [];
  const version = raw['$schemaVersion'] ?? CONFIG_SCHEMA_VERSION;
  if (version !== CONFIG_SCHEMA_VERSION) {
    return { issues: [{ path: '$schemaVersion', code: 'unsupported_version', value: version }] };
  }

  const choices: Record<string, unknown> = { ...DEFAULT_CHOICES };
  for (const key of OPTION_KEYS) {
    if (!(key in raw)) {
      continue;
    }
    if (isOptionValue(key, raw[key])) {
      choices[key] = raw[key];
    } else {
      issues.push({ path: key, code: 'invalid_value', value: raw[key] });
    }
  }

  if ('customFolders' in raw) {
    const folders = raw['customFolders'];
    if (Array.isArray(folders) && folders.every((f) => (CUSTOM_FOLDERS as readonly unknown[]).includes(f))) {
      choices['customFolders'] = [...new Set(folders as CustomFolder[])];
    } else {
      issues.push({ path: 'customFolders', code: 'invalid_value', value: folders });
    }
  }

  const features: Record<string, FeatureOverride> = {};
  const rawFeatures = raw['features'];
  if (rawFeatures !== undefined && !isRecord(rawFeatures)) {
    issues.push({ path: 'features', code: 'invalid_type', value: rawFeatures });
  } else if (rawFeatures) {
    for (const [name, override] of Object.entries(rawFeatures)) {
      if (!isRecord(override)) {
        issues.push({ path: `features.${name}`, code: 'invalid_type', value: override });
        continue;
      }
      const sm = override['stateManagement'];
      if (sm === undefined) {
        features[name] = {};
      } else if (sm === 'cubit' || sm === 'bloc' || sm === 'none') {
        features[name] = { stateManagement: sm };
      } else {
        issues.push({ path: `features.${name}.stateManagement`, code: 'invalid_value', value: sm });
      }
    }
  }

  return {
    config: {
      $schemaVersion: CONFIG_SCHEMA_VERSION,
      ...(choices as unknown as ArchitectureChoices),
      features,
    },
    issues,
  };
}

/** Serialises a config; unknown keys from the original document are preserved. */
export function serializeConfig(config: ArchitectureConfig, original?: Record<string, unknown>): string {
  const ordered: Record<string, unknown> = { ...(original ?? {}) };
  ordered['$schemaVersion'] = config.$schemaVersion;
  for (const key of OPTION_KEYS) {
    ordered[key] = config[key];
  }
  if (config.architecture === 'custom') {
    ordered['customFolders'] = config.customFolders;
  } else {
    delete ordered['customFolders'];
  }
  ordered['features'] = config.features;
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

export function createConfig(choices: ArchitectureChoices, previous?: ArchitectureConfig): ArchitectureConfig {
  return {
    $schemaVersion: CONFIG_SCHEMA_VERSION,
    ...choices,
    customFolders: [...choices.customFolders],
    features: previous?.features ?? {},
  };
}

/** Validates untrusted choices coming from the UI. */
export function parseChoices(raw: unknown): ArchitectureChoices | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  for (const key of OPTION_KEYS) {
    if (!isOptionValue(key, raw[key])) {
      return undefined;
    }
  }
  const folders = raw['customFolders'];
  if (!Array.isArray(folders) || !folders.every((f) => (CUSTOM_FOLDERS as readonly unknown[]).includes(f))) {
    return undefined;
  }
  const choices = {} as Record<string, unknown>;
  for (const key of OPTION_KEYS) {
    choices[key] = raw[key];
  }
  choices['customFolders'] = [...new Set(folders)];
  return choices as unknown as ArchitectureChoices;
}

export type RuleSeverity = 'error' | 'warning';

export interface RuleResult {
  readonly id: string;
  readonly severity: RuleSeverity;
}

interface Rule extends RuleResult {
  readonly applies: (c: ArchitectureChoices) => boolean;
}

/**
 * Compatibility rule table. Errors block generation, warnings are shown in the
 * summary. Message texts live in localization under `rule.<id>`.
 */
const RULES: readonly Rule[] = [
  {
    id: 'riverpodWithBloc',
    severity: 'warning',
    applies: (c) => c.dependencyInjection === 'riverpod' && c.stateManagement !== 'none',
  },
  {
    id: 'providerWithBloc',
    severity: 'warning',
    applies: (c) => c.dependencyInjection === 'provider' && c.stateManagement !== 'none',
  },
  {
    id: 'codeGeneration',
    severity: 'warning',
    applies: (c) =>
      c.dependencyInjection === 'get_it_injectable' || c.routing === 'auto_route' || c.modelGeneration !== 'manual',
  },
  {
    id: 'customArchitectureNoFolders',
    severity: 'error',
    applies: (c) => c.architecture === 'custom' && c.customFolders.length === 0,
  },
];

export function evaluateRules(choices: ArchitectureChoices): RuleResult[] {
  return RULES.filter((rule) => rule.applies(choices)).map(({ id, severity }) => ({ id, severity }));
}

export interface ChoiceChange {
  readonly key: OptionKey;
  readonly from: string;
  readonly to: string;
}

/** Differences between the saved configuration and new choices. */
export function diffChoices(previous: ArchitectureChoices, next: ArchitectureChoices): ChoiceChange[] {
  return OPTION_KEYS.filter((key) => previous[key] !== next[key]).map((key) => ({
    key,
    from: previous[key],
    to: next[key],
  }));
}

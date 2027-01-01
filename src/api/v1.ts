import {
  DEFAULT_CHOICES,
  diffChoices,
  evaluateRules,
  isOptionValue,
  OPTION_KEYS,
  OPTION_VALUES,
  parseChoices,
  type ArchitectureChoices,
  type OptionKey,
} from '../core/config/architectureConfig';
import type { ProjectStore } from '../core/flutter/projectStore';
import type { ProjectSummary } from '../core/flutter/projectSummary';
import type { FeatureState } from '../generators/feature/featureSpec';
import { quickFeatureRequest, quickFeatureState, type QuickFeatureRequest } from '../generators/feature/quickFeature';
import type { MessageKey } from '../localization/en';
import { createTranslator, type Locale } from '../localization/i18n';
import type { ArchitectureService } from '../services/architectureService';
import { ensureTrusted, type ChangeRunner } from '../services/changeRunner';
import type { GeneratorService } from '../services/generatorService';
import { translator } from '../settings/extensionSettings';
import type { GenerationResult, PreviewChange } from '../webview/protocol';

/**
 * Stable API for companion extensions. Everything in and out is plain JSON.
 *
 * It is made for remote use, so it never opens a question on this computer and
 * never changes or replaces an existing file: such files are reported in
 * `kept`, and the user can approve them in the wizard. Packages are added only
 * when `installPackages` is set.
 */
export interface FlutterArchitectV1 {
  readonly version: 1;
  /** Wizard choices with texts, in the given language (default: the extension's language). */
  options(locale?: Locale): ApiOption[];
  projects(): Promise<ApiProject[]>;
  preview(projectId: string, choices: PartialChoices): Promise<ApiPreview>;
  apply(projectId: string, choices: PartialChoices, options?: ApplyOptions): Promise<ApiResult>;
  previewFeature(projectId: string, feature: ApiFeature): Promise<ApiPreview>;
  applyFeature(projectId: string, feature: ApiFeature, options?: ApplyOptions): Promise<ApiResult>;
  /** Takes back the last `apply`/`applyFeature` of this API. Returns files that were kept because they changed since. */
  undo(projectId: string): Promise<{ readonly kept: readonly string[] }>;
}

/** Missing keys use the project's saved choice, or the wizard default. */
export type PartialChoices = Readonly<Partial<Record<OptionKey, string>>>;

export interface ApplyOptions {
  readonly installPackages?: boolean;
}

export interface ApiFeature {
  readonly name: string;
  /** Needed only when the project uses both Cubit and Bloc. */
  readonly state?: 'cubit' | 'bloc';
}

export interface ApiOption {
  readonly key: OptionKey;
  readonly title: string;
  readonly default: string;
  readonly values: readonly { readonly id: string; readonly title: string; readonly description: string }[];
}

export interface ApiProject {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  /** Saved choices; absent when the wizard has not run in this project. */
  readonly choices?: Readonly<Record<OptionKey, string>>;
  readonly features: readonly string[];
  readonly canUndo: boolean;
}

export interface ApiPreview {
  readonly create: readonly string[];
  /** Existing files that differ from the generated ones. They will not be touched. */
  readonly kept: readonly string[];
  readonly missingPackages: readonly string[];
  readonly codeGeneration: boolean;
  /** Localized notes about the choices. */
  readonly notes: readonly string[];
}

export interface ApiResult {
  readonly written: readonly string[];
  readonly kept: readonly string[];
  readonly packages: GenerationResult['packages'];
  readonly codeGeneration: boolean;
  /** Localized steps the user still has to do by hand. */
  readonly manualSteps: readonly string[];
  readonly canUndo: boolean;
}

export type ApiErrorCode =
  | 'projectMissing'
  | 'invalidChoice'
  | 'alreadyConfigured'
  | 'blocked'
  | 'invalidFeature'
  | 'stateNeeded'
  | 'busy'
  | 'cancelled'
  | 'nothingToUndo';

/** `message` is localized and can be shown as is. */
export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface Dependencies {
  readonly store: ProjectStore;
  readonly architecture: ArchitectureService;
  readonly generators: GeneratorService;
  readonly runner: ChangeRunner;
}

export function createApiV1({ store, architecture, generators, runner }: Dependencies): FlutterArchitectV1 {
  const busy = new Set<string>();
  /** Undo state of the last run made here; a later run on this computer replaces it. */
  const ownRuns = new Map<string, number>();

  const canUndo = (id: string): boolean => ownRuns.has(id) && ownRuns.get(id) === runner.runNumber(id);

  const find = async (id: string): Promise<ProjectSummary> => {
    await store.refresh();
    const project = store.projects.find((p) => p.id === id);
    if (!project || project.error !== undefined) {
      throw new ApiError('projectMissing', translator()('wizard.error.projectMissing'));
    }
    return project;
  };

  const resolveChoices = (project: ProjectSummary, input: PartialChoices): ArchitectureChoices => {
    const t = translator();
    for (const [key, value] of Object.entries(input)) {
      if (!(OPTION_KEYS as readonly string[]).includes(key) || !isOptionValue(key as OptionKey, value)) {
        throw new ApiError('invalidChoice', t('api.invalidChoice', { choice: `${key}: ${String(value)}` }));
      }
    }
    const choices = parseChoices({ ...(project.config ?? DEFAULT_CHOICES), ...input });
    if (!choices) {
      throw new ApiError('invalidChoice', t('api.invalidChoice', { choice: '' }));
    }
    // The saved configuration is never replaced here, so other choices would
    // leave files of two architectures next to each other.
    if (project.configIssues?.length || (project.config && diffChoices(project.config, choices).length > 0)) {
      throw new ApiError('alreadyConfigured', t('api.alreadyConfigured'));
    }
    const blocking = evaluateRules(choices).find((r) => r.severity === 'error');
    if (blocking) {
      throw new ApiError('invalidChoice', t(`rule.${blocking.id}` as MessageKey));
    }
    return choices;
  };

  const featureRequest = (project: ProjectSummary, feature: ApiFeature): QuickFeatureRequest => {
    const t = translator();
    if (!project.config) {
      throw new ApiError('invalidFeature', t('generator.problem.noConfig'));
    }
    const fixed = quickFeatureState(project.config, feature.name);
    const state: FeatureState | undefined = fixed ?? feature.state;
    if (state === undefined || (fixed === undefined && state !== 'cubit' && state !== 'bloc')) {
      throw new ApiError('stateNeeded', t('quick.feature.pickState'));
    }
    return quickFeatureRequest(project.config, feature.name, state);
  };

  const split = (changes: readonly PreviewChange[]): Pick<ApiPreview, 'create' | 'kept'> => {
    const blocked = changes.filter((c) => c.status === 'blocked');
    if (blocked.length > 0) {
      throw new ApiError('blocked', `${translator()('wizard.error.blocked')} ${blocked.map((c) => c.path).join(', ')}`);
    }
    const paths = (status: PreviewChange['status']) => changes.filter((c) => c.status === status && c.kind === 'file').map((c) => c.path);
    return { create: paths('create'), kept: paths('conflict') };
  };

  const write = async (id: string, kept: readonly string[], action: () => Promise<GenerationResult | undefined>): Promise<ApiResult> => {
    const before = runner.runNumber(id);
    const result = await action();
    if (!result) {
      throw new ApiError('cancelled', translator()('wizard.cancelled'));
    }
    if (runner.runNumber(id) !== before) {
      ownRuns.set(id, runner.runNumber(id));
    }
    const t = translator();
    return {
      written: result.written,
      kept,
      packages: result.packages,
      codeGeneration: result.codeGeneration,
      manualSteps: result.manualSteps.map((s) => t(`generator.manual.${s}` as MessageKey)),
      canUndo: canUndo(id),
    };
  };

  /** One write per project at a time; a second request fails at once. */
  const exclusive = async <T>(id: string, action: () => Promise<T>): Promise<T> => {
    ensureTrusted();
    if (busy.has(id)) {
      throw new ApiError('busy', translator()('api.busy'));
    }
    busy.add(id);
    try {
      return await action();
    } finally {
      busy.delete(id);
    }
  };

  const previewFeature = async (project: ProjectSummary, request: QuickFeatureRequest): Promise<ApiPreview> => {
    const t = translator();
    const preview = await generators.preview(project.id, request);
    const problem = preview.problems[0];
    if (problem) {
      throw new ApiError('invalidFeature', t(`generator.problem.${problem}`));
    }
    return {
      ...split(preview.changes),
      missingPackages: preview.packages.filter((p) => !p.installed).map((p) => p.name),
      codeGeneration: preview.codeGeneration,
      notes: preview.manualSteps.map((s) => t(`generator.manual.${s}` as MessageKey)),
    };
  };

  const preview = async (project: ProjectSummary, choices: ArchitectureChoices): Promise<ApiPreview> => {
    const t = translator();
    const result = await architecture.preview(project.id, choices);
    return {
      ...split(result.changes),
      missingPackages: result.packages.filter((p) => !p.installed).map((p) => p.name),
      codeGeneration: result.codeGeneration,
      notes: [
        ...result.rules.map((r) => t(`rule.${r.id}` as MessageKey)),
        ...result.warnings.map((w) => t(`wizard.warning.${w}` as MessageKey)),
      ],
    };
  };

  return {
    version: 1,
    options: (locale) => apiOptions(locale),
    projects: async () => {
      await store.refresh();
      return store.projects
        .filter((p) => p.error === undefined)
        .map((p) => ({
          id: p.id,
          name: p.name,
          label: p.label,
          ...(p.config && { choices: savedChoices(p.config) }),
          features: p.features,
          canUndo: canUndo(p.id),
        }));
    },
    preview: async (id, input) => {
      const project = await find(id);
      return preview(project, resolveChoices(project, input));
    },
    apply: (id, input, options) =>
      exclusive(id, async () => {
        const project = await find(id);
        const choices = resolveChoices(project, input);
        const { kept } = await preview(project, choices);
        return write(id, kept, () => architecture.apply(id, choices, [], options?.installPackages === true));
      }),
    previewFeature: async (id, feature) => {
      const project = await find(id);
      return previewFeature(project, featureRequest(project, feature));
    },
    applyFeature: (id, feature, options) =>
      exclusive(id, async () => {
        const project = await find(id);
        const request = featureRequest(project, feature);
        const { kept } = await previewFeature(project, request);
        return write(id, kept, () => generators.apply(id, request, [], options?.installPackages === true));
      }),
    undo: (id) =>
      exclusive(id, async () => {
        await find(id);
        if (!canUndo(id)) {
          throw new ApiError('nothingToUndo', translator()('wizard.error.nothingToUndo'));
        }
        const { failures } = await architecture.undo(id);
        ownRuns.delete(id);
        return { kept: failures };
      }),
  };
}

function savedChoices(choices: ArchitectureChoices): Record<OptionKey, string> {
  return Object.fromEntries(OPTION_KEYS.map((key) => [key, choices[key]])) as Record<OptionKey, string>;
}

function apiOptions(locale: Locale | undefined): ApiOption[] {
  const t = locale === undefined ? translator() : createTranslator(locale);
  return OPTION_KEYS.map((key) => ({
    key,
    title: t(`option.${key}.title`),
    default: DEFAULT_CHOICES[key],
    values: OPTION_VALUES[key].map((id) => ({
      id,
      title: t(`option.${key}.${id}` as MessageKey),
      description: t(`option.${key}.${id}.description` as MessageKey),
    })),
  }));
}

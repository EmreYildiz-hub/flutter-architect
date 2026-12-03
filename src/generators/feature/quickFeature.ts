import type { ArchitectureChoices, ArchitectureConfig, ModelGeneration } from '../../core/config/architectureConfig';
import { snakeCase } from '../../core/naming/naming';
import type { FeatureParts, FeatureState } from './featureSpec';

/** Feature request built by the quick "Scaffold Feature" command (no dashboard). */
export interface QuickFeatureRequest {
  readonly kind: 'feature';
  readonly feature: string;
  readonly state: FeatureState;
  readonly fields: string;
  readonly parts: FeatureParts;
  /** Chosen model generation: `manual` is a plain Dart class without .g.dart files. */
  readonly modelGeneration: ModelGeneration;
}

/**
 * State management a new feature uses: a saved per-feature override wins,
 * otherwise the project choice. Undefined means the user has to choose
 * (project uses both Cubit and Bloc).
 */
export function quickFeatureState(config: ArchitectureConfig, feature: string): FeatureState | undefined {
  const override = config.features[snakeCase(feature)]?.stateManagement;
  if (override) {
    return override;
  }
  return config.stateManagement === 'both' ? undefined : config.stateManagement;
}

/**
 * Fills a feature folder with everything the saved architecture calls for:
 * model, data layer (service/repository/data source per data access choice),
 * state (Cubit or Bloc), list + detail pages, list tile widget, DI
 * registration and routes. Model fields fall back to the defaults. The model
 * uses `modelGeneration` (default: the project's saved setting); `manual` is a
 * plain Dart class with hand-written fromJson/toJson and no .g.dart file.
 */
export function quickFeatureRequest(
  config: ArchitectureConfig,
  feature: string,
  state: FeatureState,
  modelGeneration: ModelGeneration = config.modelGeneration,
): QuickFeatureRequest {
  const data = config.dataAccess !== 'custom';
  const routes = config.routing === 'go_router' || config.routing === 'auto_route' || config.routing === 'navigator_1';
  const register = config.dependencyInjection === 'get_it' || config.dependencyInjection === 'get_it_injectable';
  return {
    kind: 'feature',
    feature,
    state,
    fields: '',
    modelGeneration,
    parts: {
      model: true,
      data,
      state: state !== 'none',
      pages: data ? ['list', 'detail'] : ['detail'],
      widget: true,
      registerDependencies: register,
      ...(routes && { registerRoutes: true }),
    },
  };
}

/** Choices a feature request is generated with: its own model generation wins over the saved one. */
export function featureChoices<C extends ArchitectureChoices>(config: C, request: { readonly modelGeneration?: ModelGeneration }): C {
  return request.modelGeneration && request.modelGeneration !== config.modelGeneration
    ? { ...config, modelGeneration: request.modelGeneration }
    : config;
}

/** Model generation choices of the quick command, the saved one first. */
export function modelGenerationOrder(saved: ModelGeneration): ModelGeneration[] {
  const all: ModelGeneration[] = ['manual', 'json_serializable', 'freezed'];
  return [saved, ...all.filter((m) => m !== saved)];
}

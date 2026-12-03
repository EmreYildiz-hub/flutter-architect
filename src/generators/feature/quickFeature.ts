import type { ArchitectureConfig } from '../../core/config/architectureConfig';
import { snakeCase } from '../../core/naming/naming';
import type { FeatureParts, FeatureState } from './featureSpec';

/** Feature request built by the quick "Scaffold Feature" command (no dashboard). */
export interface QuickFeatureRequest {
  readonly kind: 'feature';
  readonly feature: string;
  readonly state: FeatureState;
  readonly fields: string;
  readonly parts: FeatureParts;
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
 * registration and routes. Model fields fall back to the defaults.
 */
export function quickFeatureRequest(config: ArchitectureConfig, feature: string, state: FeatureState): QuickFeatureRequest {
  const data = config.dataAccess !== 'custom';
  const routes = config.routing === 'go_router' || config.routing === 'auto_route' || config.routing === 'navigator_1';
  const register = config.dependencyInjection === 'get_it' || config.dependencyInjection === 'get_it_injectable';
  return {
    kind: 'feature',
    feature,
    state,
    fields: '',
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

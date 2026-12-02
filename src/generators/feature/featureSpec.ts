import type {
  ArchitectureChoices,
  DependencyInjection,
  ModelGeneration,
  Network,
} from '../../core/config/architectureConfig';
import type { FieldSpec } from '../../core/naming/fields';
import { dartName, interfaceName, type DartName, type FeatureNames } from '../../core/naming/naming';

export type FeatureState = 'cubit' | 'bloc' | 'none';
export type PageKind = 'list' | 'detail' | 'form';

/** Which parts of a feature to generate. Standalone generators use subsets. */
export interface FeatureParts {
  readonly model: boolean;
  readonly data: boolean;
  readonly state: boolean;
  readonly pages: readonly PageKind[];
  readonly widget: boolean;
  /** Register classes in the project's DI (GetIt registrations / injectable annotations). */
  readonly registerDependencies: boolean;
  /** Add the generated pages to the project's router. */
  readonly registerRoutes?: boolean;
}

export const ALL_PARTS: FeatureParts = {
  model: true,
  data: true,
  state: true,
  pages: ['list', 'detail'],
  widget: true,
  registerDependencies: true,
};

/** Parts that already exist on disk; generated code wires itself to them. */
export interface ExistingParts {
  readonly model: boolean;
  readonly data: boolean;
  readonly state: boolean;
  readonly widget: boolean;
}

export interface FeatureInput {
  readonly packageName: string;
  readonly names: FeatureNames;
  readonly choices: ArchitectureChoices;
  readonly state: FeatureState;
  readonly fields: readonly FieldSpec[];
  readonly parts: FeatureParts;
  readonly existing?: ExistingParts;
  /** Project uses material_ui instead of package:flutter/material.dart. */
  readonly materialUi?: boolean;
}

/** Resolved everything a template needs: names, paths and flags. */
export interface FeatureContext {
  readonly packageName: string;
  readonly n: FeatureNames;
  readonly choices: ArchitectureChoices;
  readonly clean: boolean;
  readonly state: FeatureState;
  readonly di: DependencyInjection;
  readonly network: Network;
  readonly modelGeneration: ModelGeneration;
  readonly fields: readonly FieldSpec[];
  /** True when the feature talks to the app's NetworkManager. */
  readonly remote: boolean;
  readonly hasModel: boolean;
  readonly hasData: boolean;
  readonly hasState: boolean;
  readonly hasWidget: boolean;
  readonly names: FeatureClassNames;
  readonly paths: FeaturePaths;
}

export interface FeatureClassNames {
  readonly model: DartName;
  readonly entity: DartName;
  readonly service: DartName;
  readonly serviceInterface: DartName;
  readonly dataSource: DartName;
  readonly dataSourceInterface: DartName;
  readonly repository: DartName;
  readonly repositoryInterface: DartName;
  readonly useCase: DartName;
  readonly cubit: DartName;
  readonly bloc: DartName;
  readonly event: DartName;
  readonly state: DartName;
  readonly listPage: DartName;
  readonly detailPage: DartName;
  readonly formPage: DartName;
  readonly tile: DartName;
  readonly providers: DartName;
}

/** Project-relative folders of every artefact (without "lib/" prefix for imports). */
export interface FeaturePaths {
  readonly root: string;
  readonly models: string;
  readonly entities: string;
  readonly services: string;
  readonly dataSources: string;
  readonly repositories: string;
  readonly repositoryInterfaces: string;
  readonly useCases: string;
  readonly state: string;
  readonly pages: string;
  readonly widgets: string;
  readonly providers: string;
}

function featurePaths(feature: string, architecture: ArchitectureChoices['architecture'], state: FeatureState): FeaturePaths {
  const root = `features/${feature}`;
  const stateFolder = state === 'bloc' ? 'bloc' : 'cubit';
  if (architecture === 'feature_first') {
    return {
      root,
      models: `${root}/models`,
      entities: `${root}/models`,
      services: `${root}/services`,
      dataSources: `${root}/data_sources`,
      repositories: `${root}/repositories`,
      repositoryInterfaces: `${root}/repositories`,
      useCases: `${root}/use_cases`,
      state: `${root}/${stateFolder}`,
      pages: `${root}/pages`,
      widgets: `${root}/widgets`,
      providers: `${root}/providers`,
    };
  }
  const clean = architecture === 'clean';
  return {
    root,
    models: `${root}/data/models`,
    entities: `${root}/domain/entities`,
    services: `${root}/data/services`,
    dataSources: `${root}/data/data_sources`,
    repositories: `${root}/data/repositories`,
    repositoryInterfaces: clean ? `${root}/domain/repositories` : `${root}/data/repositories`,
    useCases: `${root}/domain/use_cases`,
    state: `${root}/presentation/${stateFolder}`,
    pages: `${root}/presentation/pages`,
    widgets: `${root}/presentation/widgets`,
    providers: `${root}/presentation/providers`,
  };
}

export function featureClassNames(n: FeatureNames): FeatureClassNames {
  const e = n.entity;
  return {
    model: dartName(e, 'model'),
    entity: dartName(e),
    service: dartName(e, 'service'),
    serviceInterface: interfaceName(e, 'service'),
    dataSource: dartName(e, 'remote data source'),
    dataSourceInterface: interfaceName(e, 'remote data source'),
    repository: dartName(e, 'repository'),
    repositoryInterface: interfaceName(e, 'repository'),
    useCase: dartName('get', n.feature === e ? `${e} list` : n.feature),
    cubit: dartName(e, 'cubit'),
    bloc: dartName(e, 'bloc'),
    event: dartName(e, 'event'),
    state: dartName(e, 'state'),
    listPage: dartName(n.feature === e ? `${e} list` : n.feature, 'page'),
    detailPage: dartName(e, 'detail page'),
    formPage: dartName(e, 'form page'),
    tile: dartName(e, 'list tile'),
    providers: dartName(e, 'providers'),
  };
}

export function createFeatureContext(input: FeatureInput): FeatureContext {
  const c = input.choices;
  const existing = input.existing ?? { model: false, data: false, state: false, widget: false };
  const hasModel = input.parts.model || existing.model;
  return {
    packageName: input.packageName,
    n: input.names,
    choices: c,
    clean: c.architecture === 'clean',
    state: input.state,
    di: c.dependencyInjection,
    network: c.network,
    modelGeneration: c.modelGeneration,
    fields: input.fields,
    remote: c.network === 'dio' || c.network === 'http',
    hasModel,
    hasData: hasModel && c.dataAccess !== 'custom' && (input.parts.data || existing.data),
    hasState: input.state !== 'none' && (input.parts.state || existing.state),
    hasWidget: hasModel && (input.parts.widget || existing.widget),
    names: featureClassNames(input.names),
    paths: featurePaths(input.names.feature, c.architecture, input.state),
  };
}

/** Type the presentation layer works with: the entity (Clean) or the model. */
export function itemType(ctx: FeatureContext): DartName {
  return ctx.clean ? ctx.names.entity : ctx.names.model;
}

export function importOf(folder: string, name: DartName): string {
  return `/${folder}/${name.fileName}`;
}

import {
  createConfig,
  serializeConfig,
  type ArchitectureChoices,
  type ArchitectureConfig,
  type CustomFolder,
} from '../../core/config/architectureConfig';
import type { FileOperation } from '../../core/filesystem/fileTransaction';
import { titleFromPackageName, type DartContext } from './dart';
import { appServices } from './services';
import * as app from './templates/app';
import * as core from './templates/core';
import * as di from './templates/di';
import * as network from './templates/network';
import * as routing from './templates/routing';
import * as storage from './templates/storage';

export const CONFIG_PATH = '.flutter_architect/config.json';

export interface ArchitectureInput {
  readonly packageName: string;
  readonly choices: ArchitectureChoices;
  /** Previously saved configuration; its feature overrides are kept. */
  readonly previousConfig?: ArchitectureConfig;
  /** Raw JSON of the previous config file, so unknown keys survive. */
  readonly previousConfigRaw?: Record<string, unknown>;
  /** Project uses material_ui instead of package:flutter/material.dart. */
  readonly materialUi?: boolean;
}

export interface ArchitectureOutput {
  readonly operations: FileOperation[];
  readonly config: ArchitectureConfig;
}

const FOLDERS_BY_ARCHITECTURE: Readonly<Record<Exclude<ArchitectureChoices['architecture'], 'custom'>, readonly CustomFolder[]>> = {
  pragmatic_feature_first: [
    'core/extensions',
    'shared/widgets',
    'shared/dialogs',
    'shared/models',
    'shared/enums',
    'shared/helpers',
    'shared/formatters',
  ],
  clean: ['core/extensions', 'shared/widgets', 'shared/dialogs', 'shared/models', 'shared/enums', 'shared/helpers'],
  feature_first: ['core/extensions', 'shared/widgets', 'shared/helpers'],
};

export function optionalFolders(c: ArchitectureChoices): readonly CustomFolder[] {
  return c.architecture === 'custom' ? c.customFolders : FOLDERS_BY_ARCHITECTURE[c.architecture];
}

/**
 * Produces every file and folder of the chosen architecture. Pure: the result
 * is a list of operations that the caller previews and applies.
 */
export function generateArchitecture(input: ArchitectureInput): ArchitectureOutput {
  const c = input.choices;
  const ctx: DartContext = { packageName: input.packageName, appTitle: titleFromPackageName(input.packageName), materialUi: input.materialUi === true };
  const services = appServices(c);
  const ops: FileOperation[] = [];
  const write = (path: string, content: string) => ops.push({ kind: 'file', path, content });
  const dir = (path: string) => ops.push({ kind: 'directory', path });

  // app/
  write('lib/main.dart', app.mainDart(ctx));
  write('lib/app/app.dart', app.appDart(ctx, c));
  write('lib/app/bootstrap.dart', app.bootstrapDart(ctx, c));
  write('lib/app/home_page.dart', app.homePage(ctx, c));

  // core/
  write('lib/core/config/app_config.dart', core.appConfig(c));
  write('lib/core/constants/app_constants.dart', core.appConstants(ctx));
  write('lib/core/errors/app_exception.dart', core.appException(c));
  write('lib/core/utils/result.dart', core.result(ctx));
  write('lib/core/theme/app_theme.dart', core.appTheme(ctx, c));
  if (c.stateManagement !== 'none') {
    write('lib/core/utils/app_bloc_observer.dart', core.appBlocObserver(ctx));
  }
  if (c.architecture === 'clean') {
    write('lib/core/usecases/usecase.dart', core.useCase(ctx));
  }

  // core/di
  switch (c.dependencyInjection) {
    case 'get_it':
      write('lib/core/di/injection.dart', di.getItInjection(ctx, services));
      break;
    case 'get_it_injectable':
      write('lib/core/di/injection.dart', di.injectableInjection(ctx));
      write('lib/core/di/app_module.dart', di.injectableModule(ctx, services));
      break;
    case 'riverpod':
      write('lib/core/di/providers.dart', di.riverpodProviders(ctx, services));
      break;
    case 'provider':
      write('lib/core/di/app_providers.dart', di.providerProviders(ctx, services));
      break;
    case 'manual':
      write('lib/core/di/app_dependencies.dart', di.manualDependencies(ctx, services));
      break;
  }

  // core/network
  if (c.network === 'dio') {
    write('lib/core/network/network_manager.dart', network.dioNetworkManager(ctx));
    write('lib/core/network/network_interceptor.dart', network.dioInterceptor(ctx));
    for (const [path, content] of network.dioInterceptorFiles(ctx)) {
      write(path, content);
    }
  } else if (c.network === 'http') {
    write('lib/core/network/network_manager.dart', network.httpNetworkManager(ctx));
  } else if (c.network === 'custom') {
    write('lib/core/network/network_client.dart', network.customNetworkClient(ctx));
  }

  // core/routing
  switch (c.routing) {
    case 'go_router':
      write('lib/core/routing/route_paths.dart', routing.routePaths());
      write('lib/core/routing/app_router.dart', routing.goRouter(ctx));
      break;
    case 'auto_route':
      write('lib/core/routing/app_router.dart', routing.autoRouter(ctx));
      break;
    case 'navigator_1':
      write('lib/core/routing/route_paths.dart', routing.routePaths());
      write('lib/core/routing/app_router.dart', routing.navigator1Router(ctx));
      break;
    case 'navigator_2':
      write('lib/core/routing/route_paths.dart', routing.routePaths());
      write('lib/core/routing/app_router.dart', routing.navigator2Router(ctx));
      break;
    case 'none':
      break;
  }

  // core/storage
  if (c.storage === 'shared_preferences' || c.storage === 'both') {
    write('lib/core/storage/preferences_storage.dart', storage.preferencesStorage());
  }
  if (c.storage === 'secure_storage' || c.storage === 'both') {
    write('lib/core/storage/secure_storage.dart', storage.secureStorage());
  }
  if (c.storage === 'custom') {
    write('lib/core/storage/key_value_storage.dart', storage.customStorage());
  }

  // Optional folders and the features root.
  for (const folder of optionalFolders(c)) {
    if (folder === 'core/extensions') {
      write('lib/core/extensions/context_extensions.dart', core.contextExtensions(ctx));
    } else {
      dir(`lib/${folder}`);
    }
  }
  dir('lib/features');

  write('test/widget_test.dart', app.widgetTest(ctx, c));

  const config = createConfig(c, input.previousConfig);
  write(CONFIG_PATH, serializeConfig(config, input.previousConfigRaw));

  return { operations: ops, config };
}

/**
 * True for files that are still the unmodified `flutter create` counter
 * template. Those are pre-selected for replacement in the preview (the user
 * still confirms); any other existing file is left untouched by default.
 */
export function isFlutterTemplateFile(path: string, content: string): boolean {
  if (path === 'lib/main.dart') {
    return content.includes('class MyHomePage extends StatefulWidget') && content.includes('_incrementCounter');
  }
  if (path === 'test/widget_test.dart') {
    return content.includes('Counter increments smoke test');
  }
  return false;
}

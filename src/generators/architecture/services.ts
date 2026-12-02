import type { ArchitectureChoices } from '../../core/config/architectureConfig';

/** An app-wide dependency created by the architecture and registered in DI. */
export interface AppService {
  /** Dart type name. */
  readonly type: string;
  /** Project-relative import path (starting with "/"). */
  readonly importPath: string;
  /** lowerCamelCase name for fields, getters and providers. */
  readonly name: string;
  /**
   * Dart expression that creates the service. `config` refers to an
   * `AppConfig` instance available in scope.
   */
  readonly create: string;
  /** True when `create` is a const expression. */
  readonly isConst: boolean;
  /** True when `create` uses `config`. */
  readonly usesConfig: boolean;
}

/** Services the chosen architecture creates, in registration order (AppConfig excluded). */
export function appServices(c: ArchitectureChoices): AppService[] {
  const services: AppService[] = [];
  if (c.network === 'dio' || c.network === 'http') {
    services.push({
      type: 'NetworkManager',
      importPath: '/core/network/network_manager.dart',
      name: 'networkManager',
      create: 'NetworkManager(baseUrl: config.apiBaseUrl)',
      isConst: false,
      usesConfig: true,
    });
  }
  if (c.storage === 'shared_preferences' || c.storage === 'both') {
    services.push({
      type: 'PreferencesStorage',
      importPath: '/core/storage/preferences_storage.dart',
      name: 'preferencesStorage',
      create: 'PreferencesStorage()',
      isConst: false,
      usesConfig: false,
    });
  }
  if (c.storage === 'secure_storage' || c.storage === 'both') {
    services.push({
      type: 'SecureStorage',
      importPath: '/core/storage/secure_storage.dart',
      name: 'secureStorage',
      create: 'SecureStorage()',
      isConst: true,
      usesConfig: false,
    });
  }
  return services;
}

export const APP_CONFIG_IMPORT = '/core/config/app_config.dart';

/** Marker comment after which Flutter Architect appends feature registrations. */
export const DI_REGISTRATION_MARKER = '// flutter_architect:registrations';

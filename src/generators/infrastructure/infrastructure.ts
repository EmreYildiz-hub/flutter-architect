import type { ArchitectureConfig } from '../../core/config/architectureConfig';
import { addClassMembers, insertBeforeLine } from '../../core/dart/dartSource';
import type { PackageRequirement } from '../../core/package_manager/packageRequirements';
import { titleFromPackageName, type DartContext } from '../architecture/dart';
import { appException } from '../architecture/templates/core';
import { dioInterceptor, dioInterceptorFiles, dioNetworkManager, httpNetworkManager } from '../architecture/templates/network';
import { preferencesStorage, secureStorage } from '../architecture/templates/storage';
import { registerDependency, type RegistrationContext } from '../dependency/registration';
import { emptyEdit, mergeEdit, writeEdit, type EditResult } from '../shared/edits';

export type NetworkClient = 'dio' | 'http';
export type StorageKind = 'shared_preferences' | 'secure_storage' | 'both';

export interface InfrastructureResult extends EditResult {
  readonly packages: PackageRequirement[];
  /** Config values to save (network/storage). */
  readonly configPatch: Partial<Pick<ArchitectureConfig, 'network' | 'storage'>>;
  readonly alreadyConfigured: boolean;
}

const APP_EXCEPTION = 'lib/core/errors/app_exception.dart';
const APP_CONFIG = 'lib/core/config/app_config.dart';
const APP_MODULE = 'lib/core/di/app_module.dart';

function dart(ctx: RegistrationContext): DartContext {
  return { packageName: ctx.packageName, appTitle: titleFromPackageName(ctx.packageName) };
}

/** Registers a service in an injectable project through the AppModule. */
function addModuleMember(edit: EditResult, ctx: RegistrationContext, member: string, importPath: string): void {
  const module = ctx.files.get(APP_MODULE);
  const updated = module === undefined ? undefined : addClassMembers(module, 'AppModule', member);
  if (updated === undefined) {
    edit.manualSteps.push('manualRegistration');
    edit.snippets.push(member.trim());
    return;
  }
  const withImport = updated.includes(`package:${ctx.packageName}${importPath}`)
    ? updated
    : updated.replace(/(import [^\n]+\n)(?![\s\S]*import )/, `$1import 'package:${ctx.packageName}${importPath}';\n`);
  writeEdit(edit, APP_MODULE, withImport, true);
  edit.manualSteps.push('runBuildRunner');
}

/** Adds a Dio or HTTP network layer to a project that has none. */
export function addNetwork(client: NetworkClient, config: ArchitectureConfig, ctx: RegistrationContext): InfrastructureResult {
  const edit = emptyEdit();
  const result: InfrastructureResult = {
    ...edit,
    packages: [{ name: client, dev: false }],
    configPatch: { network: client },
    alreadyConfigured: config.network === 'dio' || config.network === 'http',
  };
  if (result.alreadyConfigured) {
    return result;
  }
  const d = dart(ctx);
  const managerPath = 'lib/core/network/network_manager.dart';
  writeEdit(result, managerPath, client === 'dio' ? dioNetworkManager(d) : httpNetworkManager(d), ctx.files.has(managerPath));
  if (client === 'dio') {
    const interceptor = 'lib/core/network/network_interceptor.dart';
    writeEdit(result, interceptor, dioInterceptor(d), ctx.files.has(interceptor));
    for (const [path, content] of dioInterceptorFiles(d)) {
      writeEdit(result, path, content, ctx.files.has(path));
    }
  }

  const exceptions = ctx.files.get(APP_EXCEPTION);
  if (exceptions === undefined) {
    writeEdit(result, APP_EXCEPTION, appException({ ...config, network: client }), false);
  } else if (!/class NetworkException\b/.test(exceptions)) {
    const block = [
      '/// A request failed or returned an unexpected response.',
      'final class NetworkException extends AppException {',
      '  const NetworkException(super.message, {this.statusCode, super.cause});',
      '',
      '  final int? statusCode;',
      '}',
      '',
    ].join('\n');
    const updated = insertBeforeLine(exceptions, /^\/\/\/ Any failure that does not have/, block) ?? `${exceptions.replace(/\s+$/, '')}\n\n${block}`;
    writeEdit(result, APP_EXCEPTION, updated, true);
  }

  const appConfig = ctx.files.get(APP_CONFIG) ?? '';
  const hasBaseUrl = /\bapiBaseUrl\b/.test(appConfig);
  const literal = "const String.fromEnvironment('API_BASE_URL', defaultValue: 'https://api.example.com')";
  const baseUrl: Record<string, string> = {
    get_it: hasBaseUrl ? 'sl<AppConfig>().apiBaseUrl' : literal,
    riverpod: hasBaseUrl ? 'ref.watch(appConfigProvider).apiBaseUrl' : literal,
    provider: hasBaseUrl ? 'context.read<AppConfig>().apiBaseUrl' : literal,
    manual: hasBaseUrl ? 'config.apiBaseUrl' : literal,
  };
  if (ctx.di === 'get_it_injectable') {
    addModuleMember(
      result,
      ctx,
      hasBaseUrl
        ? '\n  @lazySingleton\n  NetworkManager networkManager(AppConfig config) =>\n      NetworkManager(baseUrl: config.apiBaseUrl);'
        : `\n  @lazySingleton\n  NetworkManager get networkManager => NetworkManager(baseUrl: ${literal});`,
      '/core/network/network_manager.dart',
    );
  } else {
    mergeEdit(
      result,
      registerDependency(
        {
          className: 'NetworkManager',
          filePath: managerPath,
          registerAs: 'NetworkManager',
          params: [{ name: 'baseUrl', type: 'String', named: true, required: true }],
          lifecycle: 'lazySingleton',
          overrides: { baseUrl: baseUrl[ctx.di] ?? literal },
        },
        { ...ctx, importOf: (name) => (name === 'AppConfig' ? '/core/config/app_config.dart' : ctx.importOf(name)) },
      ),
    );
  }
  return result;
}

/** Adds Shared Preferences and/or Secure Storage wrappers. */
export function addStorage(kind: StorageKind, config: ArchitectureConfig, ctx: RegistrationContext): InfrastructureResult {
  const current = config.storage;
  const wantsPrefs = kind !== 'secure_storage';
  const wantsSecure = kind !== 'shared_preferences';
  const hasPrefs = current === 'shared_preferences' || current === 'both';
  const hasSecure = current === 'secure_storage' || current === 'both';
  const addPrefs = wantsPrefs && !hasPrefs;
  const addSecure = wantsSecure && !hasSecure;
  const finalPrefs = hasPrefs || wantsPrefs;
  const finalSecure = hasSecure || wantsSecure;
  const result: InfrastructureResult = {
    ...emptyEdit(),
    packages: [
      ...(addPrefs ? [{ name: 'shared_preferences', dev: false }] : []),
      ...(addSecure ? [{ name: 'flutter_secure_storage', dev: false }] : []),
    ],
    configPatch: { storage: finalPrefs && finalSecure ? 'both' : finalPrefs ? 'shared_preferences' : 'secure_storage' },
    alreadyConfigured: !addPrefs && !addSecure,
  };
  if (result.alreadyConfigured) {
    return result;
  }
  const services = [
    ...(addPrefs ? [{ className: 'PreferencesStorage', file: 'lib/core/storage/preferences_storage.dart', content: preferencesStorage(), getter: 'preferencesStorage', create: 'PreferencesStorage()' }] : []),
    ...(addSecure ? [{ className: 'SecureStorage', file: 'lib/core/storage/secure_storage.dart', content: secureStorage(), getter: 'secureStorage', create: 'const SecureStorage()' }] : []),
  ];
  for (const s of services) {
    writeEdit(result, s.file, s.content, ctx.files.has(s.file));
    if (ctx.di === 'get_it_injectable') {
      addModuleMember(result, ctx, `\n  @lazySingleton\n  ${s.className} get ${s.getter} => ${s.create};`, `/${s.file.replace(/^lib\//, '')}`);
      // Keep later edits seeing the updated module.
      const module = result.operations.find((o) => o.path === APP_MODULE);
      if (module?.kind === 'file') {
        ctx = { ...ctx, files: new Map([...ctx.files, [APP_MODULE, module.content]]) };
      }
      continue;
    }
    const reg = registerDependency(
      { className: s.className, filePath: s.file, registerAs: s.className, params: [], lifecycle: 'lazySingleton' },
      ctx,
    );
    mergeEdit(result, reg);
    for (const op of reg.operations) {
      if (op.kind === 'file') {
        ctx = { ...ctx, files: new Map([...ctx.files, [op.path, op.content]]) };
      }
    }
  }
  return result;
}

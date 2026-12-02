import { arrow, delimited, file, imports, lines, type DartContext } from '../dart';
import { APP_CONFIG_IMPORT, DI_REGISTRATION_MARKER, type AppService } from '../services';

const constCreate = (s: AppService) => (s.isConst ? `const ${s.create}` : s.create);

export function getItInjection(ctx: DartContext, services: readonly AppService[]): string {
  const registrations = services.map((s) =>
    s.usesConfig
      ? `    ..registerLazySingleton<${s.type}>(\n      () => ${s.create.replace(/\bconfig\b/g, 'sl<AppConfig>()')},\n    )`
      : `    ..registerLazySingleton<${s.type}>(() => ${constCreate(s)})`,
  );
  return file(
    lines(
      imports(ctx, ['package:get_it/get_it.dart', APP_CONFIG_IMPORT, ...services.map((s) => s.importPath)]),
      '',
      '/// Global service locator.',
      'final GetIt sl = GetIt.instance;',
      '',
      '/// Registers app-wide dependencies. Call once before `runApp`.',
      'void configureDependencies() {',
      registrations.length
        ? lines('  sl', '    ..registerSingleton<AppConfig>(AppConfig.fromEnvironment())', ...registrations.map((r, i) => (i === registrations.length - 1 ? `${r};` : r)))
        : '  sl.registerSingleton<AppConfig>(AppConfig.fromEnvironment());',
      '',
      `  ${DI_REGISTRATION_MARKER}`,
      '}',
    ),
  );
}

export function injectableInjection(ctx: DartContext): string {
  return file(
    lines(
      imports(ctx, [
        'package:get_it/get_it.dart',
        'package:injectable/injectable.dart',
        '/core/di/injection.config.dart',
      ]),
      '',
      '/// Global service locator.',
      'final GetIt sl = GetIt.instance;',
      '',
      '/// Registers every `@injectable` class. Run',
      '/// `dart run build_runner build --delete-conflicting-outputs` after changes.',
      '@InjectableInit()',
      'void configureDependencies() => sl.init();',
    ),
  );
}

export function injectableModule(ctx: DartContext, services: readonly AppService[]): string {
  const members = services.map((s) =>
    s.usesConfig
      ? lines('  @lazySingleton', arrow(2, `${s.type} ${s.name}(AppConfig config)`, s.create))
      : lines('  @lazySingleton', arrow(2, `${s.type} get ${s.name}`, constCreate(s))),
  );
  return file(
    lines(
      imports(ctx, ['package:injectable/injectable.dart', APP_CONFIG_IMPORT, ...services.map((s) => s.importPath)]),
      '',
      '/// Registers third-party and app-wide dependencies for injectable.',
      '@module',
      'abstract class AppModule {',
      '  @singleton',
      '  AppConfig get config => AppConfig.fromEnvironment();',
      ...members.flatMap((m) => ['', m]),
      '}',
    ),
  );
}

export function riverpodProviders(ctx: DartContext, services: readonly AppService[]): string {
  const providers = services.map((s) => {
    const body = s.usesConfig ? s.create.replace(/\bconfig\b/g, 'ref.watch(appConfigProvider)') : constCreate(s);
    return delimited(0, `final ${s.name}Provider = Provider<${s.type}>(`, [`(ref) => ${body}`], ');');
  });
  return file(
    lines(
      imports(ctx, ['package:flutter_riverpod/flutter_riverpod.dart', APP_CONFIG_IMPORT, ...services.map((s) => s.importPath)]),
      '',
      delimited(0, 'final appConfigProvider = Provider<AppConfig>(', ['(ref) => AppConfig.fromEnvironment()'], ');'),
      ...providers.flatMap((p) => ['', p]),
    ),
  );
}

export function providerProviders(ctx: DartContext, services: readonly AppService[]): string {
  const entries = services.map((s) =>
    s.isConst
      ? `Provider<${s.type}>.value(value: const ${s.create})`
      : `Provider<${s.type}>(create: (_) => ${s.create})`,
  );
  return file(
    lines(
      imports(ctx, [
        'package:provider/provider.dart',
        'package:provider/single_child_widget.dart',
        APP_CONFIG_IMPORT,
        ...services.map((s) => s.importPath),
      ]),
      '',
      '/// App-wide providers, placed above the app in `bootstrap`.',
      'List<SingleChildWidget> buildAppProviders() {',
      '  final config = AppConfig.fromEnvironment();',
      delimited(2, 'return [', ['Provider<AppConfig>.value(value: config)', ...entries], '];'),
      '}',
    ),
  );
}

export function manualDependencies(ctx: DartContext, services: readonly AppService[]): string {
  const fields = [{ type: 'AppConfig', name: 'config' }, ...services];
  return file(
    lines(
      imports(ctx, [APP_CONFIG_IMPORT, ...services.map((s) => s.importPath)]),
      '',
      '/// Creates and owns app-wide dependencies. Pass it down explicitly to the',
      '/// widgets and classes that need it.',
      'final class AppDependencies {',
      delimited(2, 'const AppDependencies._({', fields.map((f) => `required this.${f.name}`), '});'),
      '',
      '  factory AppDependencies.create() {',
      '    final config = AppConfig.fromEnvironment();',
      delimited(4, 'return AppDependencies._(', ['config: config', ...services.map((s) => `${s.name}: ${constCreate(s)}`)], ');'),
      '  }',
      '',
      ...fields.map((f) => `  final ${f.type} ${f.name};`),
      '}',
    ),
  );
}

import type { ArchitectureChoices } from '../../../core/config/architectureConfig';
import { file, imports, lines, type DartContext } from '../dart';

export const HOME_MESSAGE = 'Flutter Architect is ready.';

export function mainDart(ctx: DartContext): string {
  return file(lines(imports(ctx, ['/app/bootstrap.dart']), '', 'Future<void> main() => bootstrap();'));
}

export function homePage(ctx: DartContext, c: ArchitectureChoices): string {
  const auto = c.routing === 'auto_route';
  return file(
    lines(
      imports(ctx, [
        auto && 'package:auto_route/auto_route.dart',
        'package:flutter/material.dart',
        '/core/constants/app_constants.dart',
      ]),
      '',
      auto && '@RoutePage()',
      'class HomePage extends StatelessWidget {',
      '  const HomePage({super.key});',
      '',
      '  @override',
      '  Widget build(BuildContext context) {',
      '    return Scaffold(',
      '      appBar: AppBar(title: const Text(AppConstants.appName)),',
      `      body: const Center(child: Text('${HOME_MESSAGE}')),`,
      '    );',
      '  }',
      '}',
    ),
  );
}

function themeLines(c: ArchitectureChoices): string[] {
  switch (c.theme) {
    case 'light_dark':
      return ['theme: AppTheme.light,', 'darkTheme: AppTheme.dark,', 'themeMode: ThemeMode.system,'];
    case 'light':
      return ['theme: AppTheme.light,'];
    case 'dark':
      return ['theme: AppTheme.dark,'];
  }
}

function routingLines(c: ArchitectureChoices): { constructor: string; lines: string[]; imports: string[] } {
  switch (c.routing) {
    case 'go_router':
      return { constructor: 'MaterialApp.router', lines: ['routerConfig: appRouter,'], imports: ['/core/routing/app_router.dart'] };
    case 'auto_route':
      return { constructor: 'MaterialApp.router', lines: ['routerConfig: appRouter.config(),'], imports: ['/core/routing/app_router.dart'] };
    case 'navigator_1':
      return {
        constructor: 'MaterialApp',
        lines: ['initialRoute: RoutePaths.home,', 'onGenerateRoute: AppRouter.onGenerateRoute,'],
        imports: ['/core/routing/app_router.dart', '/core/routing/route_paths.dart'],
      };
    case 'navigator_2':
      return {
        constructor: 'MaterialApp.router',
        lines: ['routerDelegate: appRouterDelegate,', 'routeInformationParser: appRouteInformationParser,'],
        imports: ['/core/routing/app_router.dart'],
      };
    case 'none':
      return { constructor: 'MaterialApp', lines: ['home: const HomePage(),'], imports: ['/app/home_page.dart'] };
  }
}

export function appDart(ctx: DartContext, c: ArchitectureChoices): string {
  const routing = routingLines(c);
  const manual = c.dependencyInjection === 'manual';
  return file(
    lines(
      imports(ctx, [
        'package:flutter/material.dart',
        '/core/constants/app_constants.dart',
        '/core/theme/app_theme.dart',
        manual && '/core/di/app_dependencies.dart',
        ...routing.imports,
      ]),
      '',
      '/// Root widget of the app.',
      'class App extends StatelessWidget {',
      manual ? '  const App({required this.dependencies, super.key});' : '  const App({super.key});',
      manual && '',
      manual && '  final AppDependencies dependencies;',
      '',
      '  @override',
      '  Widget build(BuildContext context) {',
      `    return ${routing.constructor}(`,
      '      title: AppConstants.appName,',
      '      debugShowCheckedModeBanner: false,',
      ...themeLines(c).map((l) => `      ${l}`),
      ...routing.lines.map((l) => `      ${l}`),
      '    );',
      '  }',
      '}',
    ),
  );
}

export function bootstrapDart(ctx: DartContext, c: ArchitectureChoices): string {
  const bloc = c.stateManagement !== 'none';
  const di = c.dependencyInjection;
  let run: string;
  switch (di) {
    case 'riverpod':
      run = '  runApp(const ProviderScope(child: App()));';
      break;
    case 'provider':
      run = '  runApp(MultiProvider(providers: buildAppProviders(), child: const App()));';
      break;
    case 'manual':
      run = '  runApp(App(dependencies: AppDependencies.create()));';
      break;
    default:
      run = '  runApp(const App());';
  }
  return file(
    lines(
      imports(ctx, [
        'dart:developer',
        'package:flutter/widgets.dart',
        bloc && 'package:flutter_bloc/flutter_bloc.dart',
        di === 'riverpod' && 'package:flutter_riverpod/flutter_riverpod.dart',
        di === 'provider' && 'package:provider/provider.dart',
        '/app/app.dart',
        (di === 'get_it' || di === 'get_it_injectable') && '/core/di/injection.dart',
        di === 'provider' && '/core/di/app_providers.dart',
        di === 'manual' && '/core/di/app_dependencies.dart',
        bloc && '/core/utils/app_bloc_observer.dart',
      ]),
      '',
      '/// Initializes services and error handling, then starts the app.',
      'Future<void> bootstrap() async {',
      '  WidgetsFlutterBinding.ensureInitialized();',
      '',
      '  FlutterError.onError = (details) {',
      '    log(',
      '      details.exceptionAsString(),',
      "      name: 'flutter',",
      '      stackTrace: details.stack,',
      '    );',
      '  };',
      '  WidgetsBinding.instance.platformDispatcher.onError = (error, stackTrace) {',
      "    log('$error', name: 'app', stackTrace: stackTrace);",
      '    return true;',
      '  };',
      '',
      bloc && '  Bloc.observer = const AppBlocObserver();',
      (di === 'get_it' || di === 'get_it_injectable') && '  configureDependencies();',
      (bloc || di === 'get_it' || di === 'get_it_injectable') && '',
      run,
      '}',
    ),
  );
}

export function widgetTest(ctx: DartContext, c: ArchitectureChoices): string {
  const manual = c.dependencyInjection === 'manual';
  return file(
    lines(
      imports(ctx, [
        'package:flutter_test/flutter_test.dart',
        '/app/app.dart',
        manual && '/core/di/app_dependencies.dart',
      ]),
      '',
      'void main() {',
      "  testWidgets('App shows the home page', (tester) async {",
      manual
        ? '    await tester.pumpWidget(App(dependencies: AppDependencies.create()));'
        : '    await tester.pumpWidget(const App());',
      '    await tester.pumpAndSettle();',
      '',
      `    expect(find.text('${HOME_MESSAGE}'), findsOneWidget);`,
      '  });',
      '}',
    ),
  );
}

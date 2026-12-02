import { file, imports, lines, type DartContext } from '../dart';

const HOME_PAGE = '/app/home_page.dart';
const ROUTE_PATHS = '/core/routing/route_paths.dart';

export function routePaths(): string {
  return file(
    lines(
      '/// Paths of every route in the app.',
      'abstract final class RoutePaths {',
      "  static const String home = '/';",
      '}',
    ),
  );
}

export function goRouter(ctx: DartContext): string {
  return file(
    lines(
      imports(ctx, ['package:go_router/go_router.dart', HOME_PAGE, ROUTE_PATHS]),
      '',
      '/// Router of the app. Add feature routes to [GoRouter.routes].',
      'final GoRouter appRouter = GoRouter(',
      '  initialLocation: RoutePaths.home,',
      '  routes: <RouteBase>[',
      '    GoRoute(',
      '      path: RoutePaths.home,',
      '      builder: (context, state) => const HomePage(),',
      '    ),',
      '  ],',
      ');',
    ),
  );
}

export function autoRouter(ctx: DartContext): string {
  return file(
    lines(
      imports(ctx, ['package:auto_route/auto_route.dart', HOME_PAGE]),
      '',
      "part 'app_router.gr.dart';",
      '',
      '/// Router of the app. Run',
      '/// `dart run build_runner build --delete-conflicting-outputs` after changes.',
      "@AutoRouterConfig(replaceInRouteName: 'Page,Route')",
      'class AppRouter extends RootStackRouter {',
      '  @override',
      '  List<AutoRoute> get routes => [',
      '    AutoRoute(page: HomeRoute.page, initial: true),',
      '  ];',
      '}',
      '',
      'final AppRouter appRouter = AppRouter();',
    ),
  );
}

const UNKNOWN_PAGE = lines(
  'class _UnknownRoutePage extends StatelessWidget {',
  '  const _UnknownRoutePage();',
  '',
  '  @override',
  '  Widget build(BuildContext context) {',
  "    return const Scaffold(body: Center(child: Text('Page not found')));",
  '  }',
  '}',
);

export function navigator1Router(ctx: DartContext): string {
  return file(
    lines(
      imports(ctx, ['package:flutter/material.dart', HOME_PAGE, ROUTE_PATHS]),
      '',
      '/// Named-route table for `MaterialApp.onGenerateRoute`.',
      'abstract final class AppRouter {',
      '  static Route<void> onGenerateRoute(RouteSettings settings) {',
      '    final Widget page = switch (settings.name) {',
      '      RoutePaths.home => const HomePage(),',
      '      _ => const _UnknownRoutePage(),',
      '    };',
      '    return MaterialPageRoute<void>(builder: (_) => page, settings: settings);',
      '  }',
      '}',
      '',
      UNKNOWN_PAGE,
    ),
  );
}

export function navigator2Router(ctx: DartContext): string {
  return file(
    lines(
      imports(ctx, ['package:flutter/material.dart', HOME_PAGE, ROUTE_PATHS]),
      '',
      '/// Parsed location of the app.',
      'sealed class AppRoutePath {',
      '  const AppRoutePath();',
      '}',
      '',
      'final class HomeRoutePath extends AppRoutePath {',
      '  const HomeRoutePath();',
      '}',
      '',
      'final class UnknownRoutePath extends AppRoutePath {',
      '  const UnknownRoutePath();',
      '}',
      '',
      '/// Converts URLs into [AppRoutePath]s and back.',
      'class AppRouteInformationParser extends RouteInformationParser<AppRoutePath> {',
      '  @override',
      '  Future<AppRoutePath> parseRouteInformation(',
      '    RouteInformation routeInformation,',
      '  ) async {',
      '    final path = routeInformation.uri.path;',
      '    return path.isEmpty || path == RoutePaths.home',
      '        ? const HomeRoutePath()',
      '        : const UnknownRoutePath();',
      '  }',
      '',
      '  @override',
      '  RouteInformation restoreRouteInformation(AppRoutePath configuration) {',
      '    return switch (configuration) {',
      '      HomeRoutePath() => RouteInformation(uri: Uri.parse(RoutePaths.home)),',
      "      UnknownRoutePath() => RouteInformation(uri: Uri.parse('/404')),",
      '    };',
      '  }',
      '}',
      '',
      '/// Builds the page stack for the current [AppRoutePath].',
      'class AppRouterDelegate extends RouterDelegate<AppRoutePath>',
      '    with ChangeNotifier, PopNavigatorRouterDelegateMixin<AppRoutePath> {',
      '  @override',
      '  final GlobalKey<NavigatorState> navigatorKey = GlobalKey<NavigatorState>();',
      '',
      '  AppRoutePath _current = const HomeRoutePath();',
      '',
      '  @override',
      '  AppRoutePath get currentConfiguration => _current;',
      '',
      '  @override',
      '  Future<void> setNewRoutePath(AppRoutePath configuration) async {',
      '    _current = configuration;',
      '    notifyListeners();',
      '  }',
      '',
      '  @override',
      '  Widget build(BuildContext context) {',
      '    return Navigator(',
      '      key: navigatorKey,',
      '      pages: [',
      "        const MaterialPage<void>(key: ValueKey('home'), child: HomePage()),",
      '        if (_current is UnknownRoutePath)',
      '          const MaterialPage<void>(',
      "            key: ValueKey('unknown'),",
      '            child: _UnknownRoutePage(),',
      '          ),',
      '      ],',
      '      onDidRemovePage: (page) {',
      "        if (page.key == const ValueKey('unknown')) {",
      '          _current = const HomeRoutePath();',
      '          notifyListeners();',
      '        }',
      '      },',
      '    );',
      '  }',
      '}',
      '',
      'final AppRouterDelegate appRouterDelegate = AppRouterDelegate();',
      'final AppRouteInformationParser appRouteInformationParser =',
      '    AppRouteInformationParser();',
      '',
      UNKNOWN_PAGE,
    ),
  );
}

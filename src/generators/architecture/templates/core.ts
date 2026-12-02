import type { ArchitectureChoices } from '../../../core/config/architectureConfig';
import { dartString, file, imports, lines, type DartContext } from '../dart';

export function appConfig(c: ArchitectureChoices): string {
  const network = c.network !== 'none';
  return file(
    lines(
      '/// Compile-time configuration.',
      '///',
      '/// Override values with `--dart-define`, for example:',
      network
        ? '/// `flutter run --dart-define=APP_ENV=production --dart-define=API_BASE_URL=https://api.example.com`'
        : '/// `flutter run --dart-define=APP_ENV=production`',
      'final class AppConfig {',
      network
        ? '  const AppConfig({required this.environment, required this.apiBaseUrl});'
        : '  const AppConfig({required this.environment});',
      '',
      '  factory AppConfig.fromEnvironment() => const AppConfig(',
      "    environment: String.fromEnvironment('APP_ENV', defaultValue: 'development'),",
      network &&
        "    apiBaseUrl: String.fromEnvironment(\n      'API_BASE_URL',\n      defaultValue: 'https://api.example.com',\n    ),",
      '  );',
      '',
      '  final String environment;',
      network && '  final String apiBaseUrl;',
      '',
      "  bool get isProduction => environment == 'production';",
      '}',
    ),
  );
}

export function appConstants(ctx: DartContext): string {
  return file(
    lines(
      '/// App-wide constant values.',
      'abstract final class AppConstants {',
      `  static const String appName = ${dartString(ctx.appTitle)};`,
      '}',
    ),
  );
}

export function appException(c: ArchitectureChoices): string {
  return file(
    lines(
      '/// Base type for failures the app knows how to handle and present.',
      'sealed class AppException implements Exception {',
      '  const AppException(this.message, {this.cause});',
      '',
      '  final String message;',
      '  final Object? cause;',
      '',
      '  @override',
      "  String toString() => '$runtimeType: $message';",
      '}',
      '',
      c.network !== 'none' &&
        lines(
          '/// A request failed or returned an unexpected response.',
          'final class NetworkException extends AppException {',
          '  const NetworkException(super.message, {this.statusCode, super.cause});',
          '',
          '  final int? statusCode;',
          '}',
          '',
        ),
      '/// Any failure that does not have a more specific type.',
      'final class UnexpectedException extends AppException {',
      '  const UnexpectedException(super.message, {super.cause});',
      '}',
    ),
  );
}

export function result(ctx: DartContext): string {
  return file(
    lines(
      imports(ctx, ['/core/errors/app_exception.dart']),
      '',
      '/// Outcome of an operation that can fail: either [Success] or [Failure].',
      'sealed class Result<T> {',
      '  const Result();',
      '',
      '  R when<R>({',
      '    required R Function(T value) success,',
      '    required R Function(AppException error) failure,',
      '  }) => switch (this) {',
      '    Success<T>(:final value) => success(value),',
      '    Failure<T>(:final error) => failure(error),',
      '  };',
      '}',
      '',
      'final class Success<T> extends Result<T> {',
      '  const Success(this.value);',
      '',
      '  final T value;',
      '}',
      '',
      'final class Failure<T> extends Result<T> {',
      '  const Failure(this.error);',
      '',
      '  final AppException error;',
      '}',
    ),
  );
}

export function appBlocObserver(ctx: DartContext): string {
  return file(
    lines(
      imports(ctx, ['dart:developer', 'package:flutter_bloc/flutter_bloc.dart']),
      '',
      '/// Logs state changes and errors of every Cubit and Bloc.',
      'class AppBlocObserver extends BlocObserver {',
      '  const AppBlocObserver();',
      '',
      '  @override',
      '  void onChange(BlocBase<dynamic> bloc, Change<dynamic> change) {',
      '    super.onChange(bloc, change);',
      "    log('${bloc.runtimeType} $change', name: 'bloc');",
      '  }',
      '',
      '  @override',
      '  void onError(BlocBase<dynamic> bloc, Object error, StackTrace stackTrace) {',
      "    log('${bloc.runtimeType} $error', name: 'bloc', stackTrace: stackTrace);",
      '    super.onError(bloc, error, stackTrace);',
      '  }',
      '}',
    ),
  );
}

export function appTheme(ctx: DartContext, c: ArchitectureChoices): string {
  const light = lines(
    '  static ThemeData get light => ThemeData(',
    '    colorScheme: ColorScheme.fromSeed(seedColor: seedColor),',
    '    useMaterial3: true,',
    '  );',
  );
  const dark = lines(
    '  static ThemeData get dark => ThemeData(',
    '    colorScheme: ColorScheme.fromSeed(',
    '      seedColor: seedColor,',
    '      brightness: Brightness.dark,',
    '    ),',
    '    useMaterial3: true,',
    '  );',
  );
  return file(
    lines(
      imports(ctx, ['package:flutter/material.dart']),
      '',
      '/// Light and dark themes of the app.',
      'abstract final class AppTheme {',
      '  static const Color seedColor = Color(0xFF2B6CB0);',
      '',
      c.theme !== 'dark' && light,
      c.theme === 'light_dark' && '',
      c.theme !== 'light' && dark,
      '}',
    ),
  );
}

export function contextExtensions(ctx: DartContext): string {
  return file(
    lines(
      imports(ctx, ['package:flutter/material.dart']),
      '',
      '/// Shortcuts for frequently used inherited values.',
      'extension BuildContextX on BuildContext {',
      '  ThemeData get theme => Theme.of(this);',
      '',
      '  TextTheme get textTheme => Theme.of(this).textTheme;',
      '',
      '  ColorScheme get colorScheme => Theme.of(this).colorScheme;',
      '',
      '  Size get screenSize => MediaQuery.sizeOf(this);',
      '}',
    ),
  );
}

export function useCase(ctx: DartContext): string {
  return file(
    lines(
      imports(ctx, ['/core/utils/result.dart']),
      '',
      '/// Base contract for a single business operation of the domain layer.',
      'abstract interface class UseCase<T, Params> {',
      '  Future<Result<T>> call(Params params);',
      '}',
      '',
      '/// Use as `Params` when a use case needs no input.',
      'final class NoParams {',
      '  const NoParams();',
      '}',
    ),
  );
}

import * as path from 'node:path';
import * as vscode from 'vscode';

export interface FlutterTools {
  readonly flutter: string;
  readonly dart: string;
}

/**
 * Locates the Flutter SDK: the Dart extension's `dart.flutterSdkPath` setting,
 * then the FLUTTER_ROOT environment variable, then `flutter` on PATH.
 */
export function resolveFlutterTools(): FlutterTools {
  const windows = process.platform === 'win32';
  const flutterName = windows ? 'flutter.bat' : 'flutter';
  const dartName = windows ? 'dart.bat' : 'dart';
  const configured = vscode.workspace.getConfiguration('dart').get<unknown>('flutterSdkPath');
  const sdk = typeof configured === 'string' && configured.trim() ? configured.trim() : process.env['FLUTTER_ROOT'];
  if (sdk) {
    return { flutter: path.join(sdk, 'bin', flutterName), dart: path.join(sdk, 'bin', dartName) };
  }
  return { flutter: flutterName, dart: dartName };
}

/** True for spawn errors that mean "executable not found". */
export function isMissingExecutable(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

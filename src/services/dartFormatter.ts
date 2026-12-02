import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { FileOperation } from '../core/filesystem/fileTransaction';
import { runProcess } from '../utils/process';

export interface FormatResult {
  readonly operations: FileOperation[];
  readonly status: 'formatted' | 'skipped' | 'failed';
}

/** "^3.5.0" or ">=3.4.0 <4.0.0" → "3.5" / "3.4" (dart format --language-version). */
export function languageVersion(sdkConstraint: string | undefined): string | undefined {
  const match = /(\d+)\.(\d+)/.exec(sdkConstraint ?? '');
  return match ? `${match[1]}.${match[2]}` : undefined;
}

/**
 * Formats generated Dart files with the user's `dart format` before they are
 * previewed, so the preview, the diff and the written file are identical and a
 * second run reports "unchanged". Falls back to the unformatted content when
 * Dart is not available.
 */
export async function formatOperations(
  dart: string,
  operations: readonly FileOperation[],
  sdkConstraint: string | undefined,
  onError: (message: string) => void,
): Promise<FormatResult> {
  const dartFiles = operations.filter((o) => o.kind === 'file' && o.path.endsWith('.dart'));
  if (dartFiles.length === 0) {
    return { operations: [...operations], status: 'skipped' };
  }
  const dir = await mkdtemp(join(tmpdir(), 'flutter-architect-format-'));
  try {
    for (const op of dartFiles) {
      const target = join(dir, ...op.path.split('/'));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, op.kind === 'file' ? op.content : '', 'utf8');
    }
    const version = languageVersion(sdkConstraint);
    const result = await runProcess(dart, ['format', ...(version ? [`--language-version=${version}`] : []), dir], { cwd: dir });
    if (result.exitCode !== 0) {
      onError(`dart format could not format the preview: ${result.stderr || result.stdout}`);
      return { operations: [...operations], status: 'failed' };
    }
    const formatted: FileOperation[] = [];
    for (const op of operations) {
      if (op.kind === 'file' && op.path.endsWith('.dart')) {
        formatted.push({ ...op, content: await readFile(join(dir, ...op.path.split('/')), 'utf8') });
      } else {
        formatted.push(op);
      }
    }
    return { operations: formatted, status: 'formatted' };
  } catch (error) {
    onError(`dart format unavailable for the preview: ${String(error)}`);
    return { operations: [...operations], status: 'skipped' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

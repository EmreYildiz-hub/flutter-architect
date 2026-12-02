import { assertSafeRelativePath } from '../validation/pathValidation';
import type { FileSystemPort } from './fileSystemPort';

export interface FileWrite {
  readonly kind: 'file';
  readonly path: string;
  readonly content: string;
}

export interface DirectoryCreate {
  readonly kind: 'directory';
  readonly path: string;
}

export type FileOperation = FileWrite | DirectoryCreate;

/**
 * - create: file/folder does not exist
 * - unchanged: identical content already present (nothing to do)
 * - conflict: a different file exists; only written when the user accepts it
 * - blocked: the path exists with the wrong type (e.g. a folder where a file goes)
 */
export type ChangeStatus = 'create' | 'unchanged' | 'conflict' | 'blocked';

export interface PlannedChange {
  readonly operation: FileOperation;
  readonly status: ChangeStatus;
  /** Current content for conflicts, used for previews and undo. */
  readonly existingContent?: string;
}

export interface ChangePlan {
  readonly changes: readonly PlannedChange[];
}

function parentDirectories(path: string): string[] {
  const parts = path.split('/');
  const result: string[] = [];
  for (let i = 1; i < parts.length; i++) {
    result.push(parts.slice(0, i).join('/'));
  }
  return result;
}

/** Computes what applying the operations would do. Never writes. */
export async function planChanges(fs: FileSystemPort, operations: readonly FileOperation[]): Promise<ChangePlan> {
  const seen = new Set<string>();
  const changes: PlannedChange[] = [];
  for (const operation of operations) {
    assertSafeRelativePath(operation.path);
    if (seen.has(operation.path)) {
      throw new Error(`Duplicate operation for "${operation.path}".`);
    }
    seen.add(operation.path);

    const type = await fs.stat(operation.path);
    if (operation.kind === 'directory') {
      changes.push({ operation, status: type === undefined ? 'create' : type === 'directory' ? 'unchanged' : 'blocked' });
      continue;
    }
    if (type === undefined) {
      changes.push({ operation, status: 'create' });
    } else if (type === 'directory') {
      changes.push({ operation, status: 'blocked' });
    } else {
      const existingContent = (await fs.readText(operation.path)) ?? '';
      changes.push(
        existingContent === operation.content
          ? { operation, status: 'unchanged' }
          : { operation, status: 'conflict', existingContent },
      );
    }
  }
  return { changes };
}

/** Record of everything a transaction did, enough to undo it. */
export interface TransactionJournal {
  readonly createdDirectories: readonly string[];
  readonly createdFiles: readonly { path: string; content: string }[];
  readonly overwrittenFiles: readonly { path: string; previous: string; content: string }[];
}

export interface ApplyResult {
  readonly journal: TransactionJournal;
  readonly written: readonly string[];
  readonly skipped: readonly string[];
}

/** Why a transaction failed; used to show a localized message. */
export type TransactionFailure = 'blocked' | 'createdMeanwhile' | 'changedMeanwhile' | 'writeFailed';

class ConcurrentChangeError extends Error {
  constructor(readonly reason: 'createdMeanwhile' | 'changedMeanwhile', path: string) {
    super(reason === 'createdMeanwhile' ? `"${path}" was created by someone else after the preview.` : `"${path}" changed after the preview.`);
  }
}

export class TransactionError extends Error {
  constructor(
    message: string,
    readonly reason: TransactionFailure,
    readonly failedPath: string,
    readonly rolledBack: boolean,
    readonly rollbackFailures: readonly string[],
  ) {
    super(message);
    this.name = 'TransactionError';
  }
}

export interface ApplyOptions {
  /** Conflicting paths the user explicitly agreed to overwrite. */
  readonly acceptedConflicts: ReadonlySet<string>;
  /** Checked between writes; returning true aborts and rolls back. */
  readonly isCancelled?: () => boolean;
}

export class CancelledError extends Error {
  constructor() {
    super('Operation cancelled.');
    this.name = 'CancelledError';
  }
}

/**
 * Applies a plan. Conflicts are only written when accepted; blocked paths abort
 * the whole transaction before anything is written. Any failure or
 * cancellation rolls back what was already done.
 */
export async function applyPlan(fs: FileSystemPort, plan: ChangePlan, options: ApplyOptions): Promise<ApplyResult> {
  const blocked = plan.changes.find((c) => c.status === 'blocked');
  if (blocked) {
    throw new TransactionError(`"${blocked.operation.path}" exists with a different type.`, 'blocked', blocked.operation.path, true, []);
  }

  const createdDirectories: string[] = [];
  const createdFiles: { path: string; content: string }[] = [];
  const overwrittenFiles: { path: string; previous: string; content: string }[] = [];
  const written: string[] = [];
  const skipped: string[] = [];
  const journal: TransactionJournal = { createdDirectories, createdFiles, overwrittenFiles };

  const ensureDirectory = async (dir: string) => {
    if ((await fs.stat(dir)) === undefined) {
      await fs.createDirectory(dir);
      createdDirectories.push(dir);
    }
  };

  let current = '';
  try {
    for (const change of plan.changes) {
      if (options.isCancelled?.()) {
        throw new CancelledError();
      }
      const { operation } = change;
      current = operation.path;
      if (change.status === 'unchanged') {
        skipped.push(operation.path);
        continue;
      }
      if (change.status === 'conflict' && !options.acceptedConflicts.has(operation.path)) {
        skipped.push(operation.path);
        continue;
      }
      for (const dir of parentDirectories(operation.path)) {
        await ensureDirectory(dir);
      }
      if (operation.kind === 'directory') {
        await ensureDirectory(operation.path);
        continue;
      }
      // Re-check right before writing: the file may have changed since planning.
      const latest = await fs.readText(operation.path);
      if (change.status === 'create' && latest !== undefined) {
        throw new ConcurrentChangeError('createdMeanwhile', operation.path);
      }
      if (change.status === 'conflict' && latest !== change.existingContent) {
        throw new ConcurrentChangeError('changedMeanwhile', operation.path);
      }
      await fs.writeText(operation.path, operation.content);
      if (change.status === 'conflict') {
        overwrittenFiles.push({ path: operation.path, previous: change.existingContent ?? '', content: operation.content });
      } else {
        createdFiles.push({ path: operation.path, content: operation.content });
      }
      written.push(operation.path);
    }
  } catch (error) {
    const failures = await revertJournal(fs, journal);
    if (error instanceof CancelledError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    const reason = error instanceof ConcurrentChangeError ? error.reason : 'writeFailed';
    throw new TransactionError(message, reason, current, failures.length === 0, failures.map((f) => f.path));
  }
  return { journal, written, skipped };
}

export interface RevertFailure {
  readonly path: string;
  readonly reason: 'modified_since' | 'error';
}

/**
 * Undoes a journal. Files the user edited after generation are left alone and
 * reported, so undo never destroys the user's own work.
 */
export async function revertJournal(fs: FileSystemPort, journal: TransactionJournal): Promise<RevertFailure[]> {
  const failures: RevertFailure[] = [];
  for (const file of [...journal.overwrittenFiles].reverse()) {
    try {
      if ((await fs.readText(file.path)) !== file.content) {
        failures.push({ path: file.path, reason: 'modified_since' });
        continue;
      }
      await fs.writeText(file.path, file.previous);
    } catch {
      failures.push({ path: file.path, reason: 'error' });
    }
  }
  for (const file of [...journal.createdFiles].reverse()) {
    try {
      const content = await fs.readText(file.path);
      if (content === undefined) {
        continue;
      }
      if (content !== file.content) {
        failures.push({ path: file.path, reason: 'modified_since' });
        continue;
      }
      await fs.delete(file.path);
    } catch {
      failures.push({ path: file.path, reason: 'error' });
    }
  }
  // Deepest directories first; a directory that is no longer empty is kept.
  const dirs = [...journal.createdDirectories].sort((a, b) => b.split('/').length - a.split('/').length);
  for (const dir of dirs) {
    try {
      await fs.delete(dir);
    } catch {
      // Not empty (user added files) — keep it, this is not a failure.
    }
  }
  return failures;
}

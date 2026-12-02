import type { FileOperation } from '../../core/filesystem/fileTransaction';

/** Something the user has to do by hand, with an optional code snippet. */
export type ManualStepId =
  | 'diMarkerMissing'
  | 'diFileMissing'
  | 'runBuildRunner'
  | 'manualRegistration'
  | 'unresolvedDependencies'
  | 'alreadyRegistered'
  | 'routingManual'
  | 'routingNone'
  | 'routeExists'
  | 'unresolvedRouteParams';

export interface EditResult {
  /** File writes; existing files listed in `modifications` are intended updates. */
  readonly operations: FileOperation[];
  readonly modifications: string[];
  readonly manualSteps: ManualStepId[];
  /** Code the user can paste when an automatic edit is not possible. */
  readonly snippets: string[];
  /** Names that could not be resolved (dependencies, route parameters). */
  readonly unresolved: string[];
}

export function emptyEdit(): EditResult {
  return { operations: [], modifications: [], manualSteps: [], snippets: [], unresolved: [] };
}

/** Records an updated version of an existing file (or a new file when `existed` is false). */
export function writeEdit(edit: EditResult, path: string, content: string, existed: boolean): void {
  const index = edit.operations.findIndex((o) => o.path === path);
  const op: FileOperation = { kind: 'file', path, content };
  if (index >= 0) {
    edit.operations[index] = op;
  } else {
    edit.operations.push(op);
  }
  if (existed && !edit.modifications.includes(path)) {
    edit.modifications.push(path);
  }
}

const PRIMITIVE = /^(String|int|double|num|bool|DateTime|Duration|Object|dynamic|List<.*>|Map<.*>|Set<.*>|Iterable<.*>|.*Function.*|VoidCallback|ValueChanged<.*>)\??$/;

/** Types a DI container cannot provide by itself. */
export function isResolvableType(type: string | undefined): type is string {
  return type !== undefined && !PRIMITIVE.test(type) && /^[A-Z]/.test(type);
}

export function stripNullable(type: string): string {
  return type.replace(/\?$/, '');
}

/** Merges `source` into `target`, keeping later writes of the same file. */
export function mergeEdit(target: EditResult, source: EditResult): void {
  for (const op of source.operations) {
    if (op.kind === 'file') {
      writeEdit(target, op.path, op.content, source.modifications.includes(op.path) || target.modifications.includes(op.path));
    }
  }
  target.manualSteps.push(...source.manualSteps.filter((s) => !target.manualSteps.includes(s)));
  target.snippets.push(...source.snippets);
  target.unresolved.push(...source.unresolved);
}

/** Current file contents with the edit's writes applied on top. */
export function overlay(files: ReadonlyMap<string, string>, edit: EditResult): Map<string, string> {
  const next = new Map(files);
  for (const op of edit.operations) {
    if (op.kind === 'file') {
      next.set(op.path, op.content);
    }
  }
  return next;
}

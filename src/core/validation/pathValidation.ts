/**
 * Guards for paths that the extension writes. All generated paths are relative,
 * "/"-separated and must stay inside the project root.
 */

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
// eslint-disable-next-line no-control-regex -- control characters are exactly what must be rejected
const INVALID_CHARS = /[<>:"|?*\u0000-\u001f\\]/;

export type PathProblem =
  | 'empty'
  | 'absolute'
  | 'traversal'
  | 'invalid_character'
  | 'reserved_name'
  | 'trailing_dot_or_space';

/** Returns the first problem of a relative path, or undefined when it is safe. */
export function checkRelativePath(path: string): PathProblem | undefined {
  if (path.trim() === '') {
    return 'empty';
  }
  if (path.startsWith('/') || /^[a-zA-Z]:/.test(path) || path.startsWith('\\')) {
    return 'absolute';
  }
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') {
      return 'empty';
    }
    if (segment === '..') {
      return 'traversal';
    }
    if (INVALID_CHARS.test(segment)) {
      return 'invalid_character';
    }
    if (WINDOWS_RESERVED.test(segment)) {
      return 'reserved_name';
    }
    if (/[. ]$/.test(segment)) {
      return 'trailing_dot_or_space';
    }
  }
  return undefined;
}

export class UnsafePathError extends Error {
  constructor(
    readonly path: string,
    readonly problem: PathProblem,
  ) {
    super(`Unsafe path "${path}": ${problem}`);
    this.name = 'UnsafePathError';
  }
}

export function assertSafeRelativePath(path: string): void {
  const problem = checkRelativePath(path);
  if (problem) {
    throw new UnsafePathError(path, problem);
  }
}

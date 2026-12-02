/** Dart reserved words that cannot be used as package names. */
const RESERVED = new Set(
  (
    'abstract as assert async await base break case catch class const continue covariant default deferred do dynamic ' +
    'else enum export extends extension external factory false final finally for function get hide if implements ' +
    'import in interface is late library mixin new null of on operator part required rethrow return sealed set ' +
    'show static super switch sync this throw true try type typedef var void when while with yield'
  ).split(' '),
);

export type PackageNameProblem = 'empty' | 'format' | 'reserved' | 'flutter';

/** Validates a pub package name (used by `flutter create`). */
export function checkPackageName(name: string): PackageNameProblem | undefined {
  if (name.length === 0) {
    return 'empty';
  }
  if (!/^[a-z][a-z0-9_]*$/.test(name)) {
    return 'format';
  }
  if (RESERVED.has(name)) {
    return 'reserved';
  }
  if (name === 'flutter' || name === 'flutter_test' || name === 'test') {
    return 'flutter';
  }
  return undefined;
}

/** Validates a reverse-domain organisation such as `com.example`. */
export function isValidOrganization(org: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(org);
}

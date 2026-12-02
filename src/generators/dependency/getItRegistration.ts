import { DI_REGISTRATION_MARKER } from '../architecture/services';

export type RegistrationResult =
  | { readonly status: 'updated'; readonly content: string }
  | { readonly status: 'unchanged' }
  | { readonly status: 'marker_missing' };

/**
 * Inserts GetIt registrations above the Flutter Architect marker comment and
 * appends missing imports after the last import. Never rewrites anything else;
 * registrations whose type is already registered are skipped.
 */
export function insertGetItRegistrations(
  source: string,
  packageName: string,
  registrations: readonly string[],
  importPaths: readonly string[],
): RegistrationResult {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const markerIndex = lines.findIndex((l) => l.trim() === DI_REGISTRATION_MARKER);
  if (markerIndex < 0) {
    return { status: 'marker_missing' };
  }
  const registeredType = (line: string) => /register\w*<([^>]+)>/.exec(line)?.[1];
  const existingTypes = new Set(lines.map(registeredType).filter((t): t is string => t !== undefined));
  const fresh = registrations.filter((r) => {
    const type = registeredType(r);
    return type === undefined || !existingTypes.has(type);
  });
  if (fresh.length === 0) {
    return { status: 'unchanged' };
  }

  const indent = /^(\s*)/.exec(lines[markerIndex] ?? '')?.[1] ?? '  ';
  const block =
    fresh.length === 1
      ? [`${indent}sl.${(fresh[0] ?? '').replace(/^\.\./, '')};`]
      : [`${indent}sl`, ...fresh.map((r, i) => `${indent}  ${r}${i === fresh.length - 1 ? ';' : ''}`)];
  const before = lines.slice(0, markerIndex);
  if (before.length > 0 && before[before.length - 1]?.trim() !== '') {
    block.unshift('');
  }
  lines.splice(markerIndex, 0, ...block, '');

  const existingImports = new Set(lines.filter((l) => l.startsWith('import ')).map((l) => l.trim()));
  const newImports = [...new Set(importPaths)]
    .map((p) => `import '${p.startsWith('/') ? `package:${packageName}${p}` : p}';`)
    .filter((l) => !existingImports.has(l))
    .sort();
  if (newImports.length > 0) {
    let lastImport = -1;
    lines.forEach((l, i) => {
      if (l.startsWith('import ')) {
        lastImport = i;
      }
    });
    lines.splice(lastImport + 1, 0, ...newImports);
  }
  return { status: 'updated', content: lines.join(eol) };
}

import type { FileOperation } from '../core/filesystem/fileTransaction';
import { camelCase, pascalCase, singularize, snakeCase, words } from '../core/naming/naming';
import { checkRelativePath } from '../core/validation/pathValidation';

/**
 * Custom templates use logic-less `{{variable}}` placeholders. Nothing in a
 * template is ever executed, so importing a template from someone else is safe.
 */

export const TEMPLATE_SCHEMA_VERSION = 1;
export const TEMPLATES_DIR = '.flutter_architect/templates';
export const MAX_TEMPLATE_FILES = 200;
export const MAX_TEMPLATE_BYTES = 2 * 1024 * 1024;

export type TemplateVariables = Readonly<Record<string, string>>;

/** Every variable available to templates, for a name such as "order items". */
export function templateVariables(name: string, packageName: string): TemplateVariables {
  const feature = snakeCase(name);
  const entity = singularize(feature);
  const title = (s: string) => words(s).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return {
    package: packageName,
    'feature.snake': feature,
    'feature.camel': camelCase(feature),
    'feature.pascal': pascalCase(feature),
    'feature.kebab': feature.replace(/_/g, '-'),
    'feature.title': title(feature),
    'feature.words': words(feature).join(' '),
    'entity.snake': entity,
    'entity.camel': camelCase(entity),
    'entity.pascal': pascalCase(entity),
    'entity.kebab': entity.replace(/_/g, '-'),
    'entity.title': title(entity),
    'entity.words': words(entity).join(' '),
  };
}

export const VARIABLE_NAMES = Object.keys(templateVariables('a', 'a'));

const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/g;

export class TemplateError extends Error {
  constructor(
    readonly code: 'unknownVariable' | 'unsafePath' | 'invalidBundle' | 'tooLarge' | 'empty',
    readonly detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = 'TemplateError';
  }
}

export function render(text: string, vars: TemplateVariables): string {
  return text.replace(PLACEHOLDER, (_match, key: string) => {
    const value = vars[key];
    if (value === undefined) {
      throw new TemplateError('unknownVariable', key);
    }
    return value;
  });
}

export interface TemplateFile {
  /** Output path with placeholders, e.g. lib/features/{{feature.snake}}/x.dart. */
  readonly path: string;
  readonly content: string;
}

/** Renders a template into file operations; every output path must stay in lib/ or test/. */
export function renderTemplate(files: readonly TemplateFile[], vars: TemplateVariables): FileOperation[] {
  if (files.length === 0) {
    throw new TemplateError('empty', '');
  }
  return files.map((f) => {
    const path = render(f.path, vars);
    if (checkRelativePath(path) || !/^(lib|test)\//.test(path)) {
      throw new TemplateError('unsafePath', path);
    }
    return { kind: 'file', path, content: render(f.content, vars) };
  });
}

/**
 * Turns code generated for a sentinel name back into placeholders, so a
 * built-in generator's output becomes an editable template.
 */
export const SENTINEL_NAME = 'zq sample items';
export const SENTINEL_PACKAGE = 'zq_sample_app';

export function toTemplate(content: string, sentinel: TemplateVariables = templateVariables(SENTINEL_NAME, SENTINEL_PACKAGE)): string {
  // Longest values first: plural forms contain the singular ones.
  const pairs = Object.entries(sentinel).sort((a, b) => b[1].length - a[1].length);
  let result = content;
  for (const [key, value] of pairs) {
    result = result.split(value).join(`{{${key}}}`);
  }
  return result;
}

export interface TemplateBundle {
  readonly $schemaVersion: number;
  readonly name: string;
  readonly description: string;
  readonly files: readonly TemplateFile[];
}

/** Validates an imported bundle (untrusted JSON). */
export function parseBundle(raw: unknown): TemplateBundle {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new TemplateError('invalidBundle', 'not an object');
  }
  const b = raw as Record<string, unknown>;
  if (b['$schemaVersion'] !== TEMPLATE_SCHEMA_VERSION) {
    throw new TemplateError('invalidBundle', 'unsupported version');
  }
  const name = b['name'];
  const description = b['description'] ?? '';
  const files = b['files'];
  if (typeof name !== 'string' || !name.trim() || name.length > 100 || typeof description !== 'string' || description.length > 1000) {
    throw new TemplateError('invalidBundle', 'name');
  }
  if (!Array.isArray(files) || files.length === 0) {
    throw new TemplateError('empty', '');
  }
  if (files.length > MAX_TEMPLATE_FILES) {
    throw new TemplateError('tooLarge', `${files.length} files`);
  }
  let bytes = 0;
  const parsed = files.map((f: unknown) => {
    const file = f as Record<string, unknown>;
    if (typeof file !== 'object' || file === null || typeof file['path'] !== 'string' || typeof file['content'] !== 'string') {
      throw new TemplateError('invalidBundle', 'file');
    }
    bytes += file['content'].length;
    // Placeholders are replaced by safe sample values to validate the path shape.
    const sample = file['path'].replace(PLACEHOLDER, 'x');
    if (checkRelativePath(sample) || !/^(lib|test)\//.test(sample)) {
      throw new TemplateError('unsafePath', file['path']);
    }
    return { path: file['path'], content: file['content'] };
  });
  if (bytes > MAX_TEMPLATE_BYTES) {
    throw new TemplateError('tooLarge', `${bytes} bytes`);
  }
  return { $schemaVersion: TEMPLATE_SCHEMA_VERSION, name: name.trim(), description, files: parsed };
}

/** Placeholders used by a template that are not known variables. */
export function unknownVariables(files: readonly TemplateFile[]): string[] {
  const unknown = new Set<string>();
  for (const f of files) {
    for (const text of [f.path, f.content]) {
      for (const match of text.matchAll(PLACEHOLDER)) {
        if (!VARIABLE_NAMES.includes(match[1] as string)) {
          unknown.add(match[1] as string);
        }
      }
    }
  }
  return [...unknown];
}

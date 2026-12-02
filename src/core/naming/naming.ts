/**
 * Naming Generator: the single place that turns user input into Dart file
 * names (snake_case), class names (PascalCase) and identifiers (camelCase).
 * Pure module.
 */

const TURKISH: Readonly<Record<string, string>> = {
  ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', I: 'I', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U',
};

const DART_RESERVED = new Set(
  (
    'abstract as assert async await base break case catch class const continue covariant default deferred do ' +
    'dynamic else enum export extends extension external factory false final finally for function get hide if ' +
    'implements import in interface is late library mixin new null of on operator part required rethrow return ' +
    'sealed set show static super switch sync this throw true try type typedef var void when while with yield'
  ).split(' '),
);

/** Names that would clash with Dart/Flutter core types when used as a class. */
const RESERVED_CLASS_NAMES = new Set(['Object', 'String', 'List', 'Map', 'Set', 'Widget', 'State', 'Type', 'Function', 'Record', 'Never', 'Null', 'Future', 'Stream', 'Iterable', 'Duration', 'DateTime', 'Uri', 'Color', 'Text', 'Icon', 'Image', 'Route', 'Page']);

/** Transliterates Turkish and other accented letters to ASCII. */
export function transliterate(input: string): string {
  const turkish = [...input].map((ch) => TURKISH[ch] ?? ch).join('');
  return turkish.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Splits any input ("Product Category", "productCategory", "product-category",
 * "ÜrünKategorisi") into lowercase ASCII words.
 */
export function words(input: string): string[] {
  return transliterate(input)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

const capitalize = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export function snakeCase(input: string): string {
  return words(input).join('_');
}

export function pascalCase(input: string): string {
  return words(input).map(capitalize).join('');
}

export function camelCase(input: string): string {
  const [first = '', ...rest] = words(input);
  return first + rest.map(capitalize).join('');
}

const IRREGULAR: Readonly<Record<string, string>> = {
  people: 'person',
  children: 'child',
  men: 'man',
  women: 'woman',
  mice: 'mouse',
  geese: 'goose',
  feet: 'foot',
  teeth: 'tooth',
};

/** Words that look plural but are not (or are identical in both forms). */
const UNCHANGED = new Set([
  'news', 'status', 'series', 'species', 'data', 'info', 'information', 'settings', 'analytics', 'access',
  'address', 'business', 'process', 'class', 'bus', 'campus', 'virus', 'bonus', 'canvas', 'gas', 'alias', 'atlas',
  'analysis', 'basis', 'thesis', 'crisis', 'axis', 'equipment', 'feedback', 'media', 'auth', 'sms', 'faq', 'chess',
]);

/** Controlled English singularization of the last word of a name. */
export function singularizeWord(word: string): string {
  const w = word.toLowerCase();
  if (IRREGULAR[w]) {
    return IRREGULAR[w];
  }
  if (UNCHANGED.has(w) || w.length <= 3) {
    return w;
  }
  if (/[^aeiou]ies$/.test(w)) {
    return w.slice(0, -3) + 'y';
  }
  if (/(ss|x|z|ch|sh)es$/.test(w)) {
    return w.slice(0, -2);
  }
  if (/(ss|us|is|os)$/.test(w)) {
    return w;
  }
  if (w.endsWith('s')) {
    return w.slice(0, -1);
  }
  return w;
}

export function singularize(input: string): string {
  const parts = words(input);
  const last = parts.pop();
  return last === undefined ? '' : [...parts, singularizeWord(last)].join('_');
}

export type NameProblem = 'empty' | 'starts_with_digit' | 'reserved' | 'too_long';

/** Validates a name the user typed for a feature, class or file. */
export function checkName(input: string): NameProblem | undefined {
  const parts = words(input);
  if (parts.length === 0) {
    return 'empty';
  }
  if (/^[0-9]/.test(parts[0] ?? '')) {
    return 'starts_with_digit';
  }
  const snake = parts.join('_');
  if (snake.length > 60) {
    return 'too_long';
  }
  if (DART_RESERVED.has(snake) || RESERVED_CLASS_NAMES.has(pascalCase(snake))) {
    return 'reserved';
  }
  return undefined;
}

/** Every name derived from a feature, e.g. "Products" → ProductCubit, product_cubit.dart. */
export interface FeatureNames {
  /** Folder name under lib/features, e.g. "products". */
  readonly feature: string;
  /** Singular snake_case entity, e.g. "product". */
  readonly entity: string;
  /** Singular PascalCase, e.g. "Product". */
  readonly pascal: string;
  /** Singular camelCase, e.g. "product". */
  readonly camel: string;
  /** Plural PascalCase for list pages, e.g. "Products". */
  readonly pluralPascal: string;
  /** Plural camelCase, e.g. "products". */
  readonly pluralCamel: string;
  /** REST path, e.g. "/products". */
  readonly endpoint: string;
  /** Human readable plural title, e.g. "Products". */
  readonly title: string;
}

export function featureNames(input: string): FeatureNames {
  const feature = snakeCase(input);
  const entity = singularize(feature);
  const plural = feature === entity ? `${entity}_list` : feature;
  return {
    feature,
    entity,
    pascal: pascalCase(entity),
    camel: camelCase(entity),
    pluralPascal: pascalCase(plural),
    pluralCamel: camelCase(plural),
    endpoint: `/${feature.replace(/_/g, '-')}`,
    title: words(feature).map(capitalize).join(' '),
  };
}

/** Class and file name pairs for one artefact, e.g. ("ProductCubit", "product_cubit.dart"). */
export interface DartName {
  readonly className: string;
  readonly fileName: string;
}

export function dartName(...parts: string[]): DartName {
  const joined = parts.join(' ');
  return { className: pascalCase(joined), fileName: `${snakeCase(joined)}.dart` };
}

/** Interface name with the "I" prefix: ("product service") → IProductService, i_product_service.dart. */
export function interfaceName(...parts: string[]): DartName {
  return dartName('i', ...parts);
}

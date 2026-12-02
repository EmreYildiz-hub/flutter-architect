import { parseDocument } from 'yaml';

export type DependencySource = 'hosted' | 'sdk' | 'git' | 'path';

export interface DependencySpec {
  readonly source: DependencySource;
  /** Version constraint for hosted packages, e.g. "^8.1.6". */
  readonly version?: string;
  /** SDK name for sdk dependencies, e.g. "flutter". */
  readonly sdk?: string;
}

export interface PubspecInfo {
  readonly name: string;
  readonly description?: string;
  readonly version?: string;
  readonly dartSdk?: string;
  readonly dependencies: Readonly<Record<string, DependencySpec>>;
  readonly devDependencies: Readonly<Record<string, DependencySpec>>;
  /** True when `dependencies.flutter` is `sdk: flutter`. */
  readonly isFlutterProject: boolean;
}

export class PubspecParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PubspecParseError';
  }
}

type YamlMap = Record<string, unknown>;

function isMap(value: unknown): value is YamlMap {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    return String(value);
  }
  return undefined;
}

function toDependencySpec(value: unknown): DependencySpec {
  if (value === null || value === undefined) {
    return { source: 'hosted' };
  }
  const plain = optionalString(value);
  if (plain !== undefined) {
    return { source: 'hosted', version: plain };
  }
  if (isMap(value)) {
    const sdk = optionalString(value['sdk']);
    if (sdk !== undefined) {
      return { source: 'sdk', sdk };
    }
    if ('git' in value) {
      return { source: 'git' };
    }
    if ('path' in value) {
      return { source: 'path' };
    }
    const version = optionalString(value['version']);
    return version === undefined ? { source: 'hosted' } : { source: 'hosted', version };
  }
  return { source: 'hosted' };
}

function toDependencyMap(value: unknown): Record<string, DependencySpec> {
  const result: Record<string, DependencySpec> = {};
  if (!isMap(value)) {
    return result;
  }
  for (const [name, spec] of Object.entries(value)) {
    result[name] = toDependencySpec(spec);
  }
  return result;
}

/** Parses pubspec.yaml content. Never touches the file system. */
export function parsePubspec(content: string): PubspecInfo {
  const doc = parseDocument(content, { prettyErrors: false, uniqueKeys: false });
  const firstError = doc.errors[0];
  if (firstError) {
    throw new PubspecParseError(firstError.message);
  }
  const root: unknown = doc.toJS();
  if (!isMap(root)) {
    throw new PubspecParseError('The document is not a YAML mapping.');
  }
  const name = optionalString(root['name']);
  if (!name) {
    throw new PubspecParseError('The required "name" field is missing.');
  }

  const dependencies = toDependencyMap(root['dependencies']);
  const environment = isMap(root['environment']) ? root['environment'] : {};
  const description = optionalString(root['description']);
  const version = optionalString(root['version']);
  const dartSdk = optionalString(environment['sdk']);

  return {
    name,
    ...(description !== undefined && { description }),
    ...(version !== undefined && { version }),
    ...(dartSdk !== undefined && { dartSdk }),
    dependencies,
    devDependencies: toDependencyMap(root['dev_dependencies']),
    isFlutterProject: dependencies['flutter']?.sdk === 'flutter',
  };
}

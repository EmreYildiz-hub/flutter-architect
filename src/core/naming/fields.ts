import { camelCase, checkName, words } from './naming';

/** A field of a generated model or widget, parsed from "name: Type". */
export interface FieldSpec {
  /** Dart identifier (camelCase). */
  readonly name: string;
  /** JSON key as the user wrote it (e.g. "created_at"). */
  readonly jsonKey: string;
  /** Dart type without the trailing "?". */
  readonly type: string;
  readonly nullable: boolean;
  readonly kind: FieldKind;
  /** For lists: element type; for models: the model class. */
  readonly inner?: string;
}

export type FieldKind = 'int' | 'double' | 'num' | 'bool' | 'String' | 'DateTime' | 'list' | 'map' | 'model' | 'callback' | 'widget';

const PRIMITIVES = new Set(['int', 'double', 'num', 'bool', 'String']);

export interface FieldParseError {
  readonly index: number;
  readonly input: string;
  readonly problem: 'syntax' | 'name' | 'type' | 'duplicate';
}

export interface FieldParseResult {
  readonly fields: FieldSpec[];
  readonly errors: FieldParseError[];
}

function classify(type: string, allowWidgetTypes: boolean): Pick<FieldSpec, 'kind' | 'inner'> | undefined {
  if (PRIMITIVES.has(type)) {
    return { kind: type as FieldKind };
  }
  if (type === 'DateTime') {
    return { kind: 'DateTime' };
  }
  const list = /^List<(int|double|num|bool|String|DateTime|[A-Z][A-Za-z0-9]*)>$/.exec(type);
  if (list) {
    return { kind: 'list', inner: list[1] as string };
  }
  if (type === 'Map<String, dynamic>' || type === 'Map<String,dynamic>') {
    return { kind: 'map' };
  }
  if (allowWidgetTypes && (type === 'VoidCallback' || /^ValueChanged<[A-Za-z0-9]+>$/.test(type))) {
    return { kind: 'callback' };
  }
  if (allowWidgetTypes && type === 'Widget') {
    return { kind: 'widget' };
  }
  if (/^[A-Z][A-Za-z0-9]*$/.test(type)) {
    return { kind: 'model', inner: type };
  }
  return undefined;
}

/**
 * Parses "id: int, name: String, price: double?, tags: List<String>" (comma or
 * newline separated). Field names may be in any case or language; they are
 * converted with the Naming Generator.
 */
export function parseFields(input: string, options: { allowWidgetTypes?: boolean } = {}): FieldParseResult {
  const fields: FieldSpec[] = [];
  const errors: FieldParseError[] = [];
  const entries = input
    .split(/[\n,](?![^<]*>)/)
    .map((e) => e.trim())
    .filter(Boolean);
  entries.forEach((entry, index) => {
    const match = /^([^:]+):\s*(.+)$/.exec(entry);
    if (!match) {
      errors.push({ index, input: entry, problem: 'syntax' });
      return;
    }
    const rawName = (match[1] ?? '').trim();
    let type = (match[2] ?? '').trim().replace(/\s+/g, ' ');
    if (checkName(rawName)) {
      errors.push({ index, input: entry, problem: 'name' });
      return;
    }
    const nullable = type.endsWith('?');
    if (nullable) {
      type = type.slice(0, -1).trim();
    }
    type = type.replace(/^Map<String,\s*dynamic>$/, 'Map<String, dynamic>');
    const kind = classify(type, options.allowWidgetTypes === true);
    if (!kind) {
      errors.push({ index, input: entry, problem: 'type' });
      return;
    }
    const name = camelCase(rawName);
    if (fields.some((f) => f.name === name)) {
      errors.push({ index, input: entry, problem: 'duplicate' });
      return;
    }
    fields.push({ name, jsonKey: words(rawName).length > 1 ? rawName.trim() : name, type, nullable, ...kind });
  });
  return { fields, errors };
}

export const DEFAULT_MODEL_FIELDS = 'id: int, name: String';

/** Full Dart type including nullability. */
export function dartType(field: FieldSpec): string {
  return field.nullable ? `${field.type}?` : field.type;
}

/** First String field, used as a title in lists. */
export function titleField(fields: readonly FieldSpec[]): FieldSpec | undefined {
  return fields.find((f) => f.kind === 'String' && f.name !== 'id') ?? fields.find((f) => f.kind === 'String');
}

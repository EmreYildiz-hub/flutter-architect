import type { ModelGeneration } from '../../core/config/architectureConfig';
import { dartType, type FieldSpec } from '../../core/naming/fields';
import { snakeCase } from '../../core/naming/naming';
import { dartString, file, imports, lines, type DartContext } from '../architecture/dart';

export interface ModelOptions {
  readonly className: string;
  readonly fileName: string;
  /** Folder of the model without "lib/" (used for imports of nested models). */
  readonly folder: string;
  readonly fields: readonly FieldSpec[];
  readonly serialization: ModelGeneration;
  /** Adds `toEntity()` mapping to this entity (Clean Architecture). */
  readonly entity?: { readonly className: string; readonly importPath: string };
}

function nestedImports(o: ModelOptions): string[] {
  const types = new Set<string>();
  for (const f of o.fields) {
    const nested = f.kind === 'model' ? f.inner : f.kind === 'list' && /^[A-Z]/.test(f.inner ?? '') && f.inner !== 'DateTime' && f.inner !== 'String' ? f.inner : undefined;
    if (nested && nested !== o.className) {
      types.add(nested);
    }
  }
  return [...types].map((t) => `/${o.folder}/${snakeCase(t)}.dart`);
}

const isModelType = (t: string | undefined) => t !== undefined && /^[A-Z]/.test(t) && t !== 'String' && t !== 'DateTime';

function fromJson(f: FieldSpec): string {
  const v = `json[${dartString(f.jsonKey)}]`;
  const q = f.nullable ? '?' : '';
  switch (f.kind) {
    case 'double':
      return `(${v} as num${q})${q}.toDouble()`;
    case 'DateTime':
      return f.nullable ? `${v} == null ? null : DateTime.parse(${v} as String)` : `DateTime.parse(${v} as String)`;
    case 'model':
      return f.nullable
        ? `${v} == null ? null : ${f.type}.fromJson(${v} as Map<String, dynamic>)`
        : `${f.type}.fromJson(${v} as Map<String, dynamic>)`;
    case 'list': {
      const inner = f.inner ?? 'dynamic';
      const element =
        inner === 'double'
          ? '(e as num).toDouble()'
          : inner === 'DateTime'
            ? 'DateTime.parse(e as String)'
            : isModelType(inner)
              ? `${inner}.fromJson(e as Map<String, dynamic>)`
              : `e as ${inner}`;
      return `(${v} as List<dynamic>${q})${q}.map((e) => ${element}).toList()`;
    }
    case 'map':
      return `${v} as Map<String, dynamic>${q}`;
    default:
      return `${v} as ${dartType(f)}`;
  }
}

function toJson(f: FieldSpec): string {
  const q = f.nullable ? '?' : '';
  switch (f.kind) {
    case 'DateTime':
      return `${f.name}${q}.toIso8601String()`;
    case 'model':
      return `${f.name}${q}.toJson()`;
    case 'list':
      if (f.inner === 'DateTime') {
        return `${f.name}${q}.map((e) => e.toIso8601String()).toList()`;
      }
      return isModelType(f.inner) ? `${f.name}${q}.map((e) => e.toJson()).toList()` : f.name;
    default:
      return f.name;
  }
}

function constructor(className: string, fields: readonly FieldSpec[]): string {
  if (fields.length === 0) {
    return `  const ${className}();`;
  }
  return lines(
    `  const ${className}({`,
    ...fields.map((f) => (f.nullable ? `    this.${f.name},` : `    required this.${f.name},`)),
    '  });',
  );
}

function equality(className: string, fields: readonly FieldSpec[]): string {
  const compare = fields.map((f) =>
    f.kind === 'list' ? `listEquals(other.${f.name}, ${f.name})` : f.kind === 'map' ? `mapEquals(other.${f.name}, ${f.name})` : `other.${f.name} == ${f.name}`,
  );
  const hashParts = fields.map((f) => {
    if (f.kind === 'list') {
      return `Object.hashAll(${f.name}${f.nullable ? ' ?? const []' : ''})`;
    }
    if (f.kind === 'map') {
      // Keys only: equal maps always have equal key sets, so this stays consistent with mapEquals.
      return `Object.hashAllUnordered(${f.name}${f.nullable ? '?.keys ?? const []' : '.keys'})`;
    }
    return f.name;
  });
  const hash =
    hashParts.length === 0
      ? '0'
      : hashParts.length === 1
        ? `${hashParts[0]}.hashCode`
        : hashParts.length <= 20
          ? `Object.hash(${hashParts.join(', ')})`
          : `Object.hashAll([${hashParts.join(', ')}])`;
  return lines(
    '  @override',
    '  bool operator ==(Object other) =>',
    '      identical(this, other) ||',
    `      other is ${className}${compare.map((c) => ` &&\n          ${c}`).join('')};`,
    '',
    '  @override',
    `  int get hashCode => ${hash};`,
  );
}

function toStringMethod(className: string, fields: readonly FieldSpec[]): string {
  return lines('  @override', `  String toString() => '${className}(${fields.map((f) => `${f.name}: $${f.name}`).join(', ')})';`);
}

function copyWith(className: string, fields: readonly FieldSpec[]): string {
  if (fields.length === 0) {
    return `  ${className} copyWith() => ${className}();`;
  }
  return lines(
    `  ${className} copyWith({`,
    ...fields.map((f) => `    ${f.type}? ${f.name},`),
    '  }) {',
    `    return ${className}(`,
    ...fields.map((f) => `      ${f.name}: ${f.name} ?? this.${f.name},`),
    '    );',
    '  }',
  );
}

function toEntity(o: ModelOptions): string | false {
  if (!o.entity) {
    return false;
  }
  return lines(
    `  ${o.entity.className} toEntity() => ${o.entity.className}(`,
    ...o.fields.map((f) => `    ${f.name}: ${f.name},`),
    '  );',
  );
}

function manualModel(ctx: DartContext, o: ModelOptions): string {
  return file(
    lines(
      imports(ctx, ['package:flutter/foundation.dart', ...nestedImports(o), o.entity?.importPath]),
      '',
      '@immutable',
      `class ${o.className} {`,
      constructor(o.className, o.fields),
      '',
      `  factory ${o.className}.fromJson(Map<String, dynamic> json) {`,
      `    return ${o.className}(`,
      ...o.fields.map((f) => `      ${f.name}: ${fromJson(f)},`),
      '    );',
      '  }',
      '',
      ...o.fields.map((f) => `  final ${dartType(f)} ${f.name};`),
      o.fields.length > 0 && '',
      '  Map<String, dynamic> toJson() => {',
      ...o.fields.map((f) => `    ${dartString(f.jsonKey)}: ${toJson(f)},`),
      '  };',
      '',
      copyWith(o.className, o.fields),
      ...(o.entity ? ['', toEntity(o) as string] : []),
      '',
      equality(o.className, o.fields),
      '',
      toStringMethod(o.className, o.fields),
      '}',
    ),
  );
}

function jsonKey(f: FieldSpec): string | false {
  return f.jsonKey !== f.name && `@JsonKey(name: ${dartString(f.jsonKey)})`;
}

function jsonSerializableModel(ctx: DartContext, o: ModelOptions): string {
  const nested = o.fields.some((f) => f.kind === 'model' || (f.kind === 'list' && isModelType(f.inner)));
  const base = o.fileName.replace(/\.dart$/, '');
  return file(
    lines(
      imports(ctx, ['package:json_annotation/json_annotation.dart', ...nestedImports(o), o.entity?.importPath]),
      '',
      `part '${base}.g.dart';`,
      '',
      nested ? '@JsonSerializable(explicitToJson: true)' : '@JsonSerializable()',
      `class ${o.className} {`,
      constructor(o.className, o.fields),
      '',
      `  factory ${o.className}.fromJson(Map<String, dynamic> json) =>`,
      `      _$${o.className}FromJson(json);`,
      '',
      ...o.fields.flatMap((f) => [jsonKey(f) && `  ${jsonKey(f)}`, `  final ${dartType(f)} ${f.name};`].filter((l): l is string => Boolean(l))),
      o.fields.length > 0 && '',
      `  Map<String, dynamic> toJson() => _$${o.className}ToJson(this);`,
      ...(o.entity ? ['', toEntity(o) as string] : []),
      '}',
    ),
  );
}

function freezedModel(ctx: DartContext, o: ModelOptions): string {
  const base = o.fileName.replace(/\.dart$/, '');
  return file(
    lines(
      imports(ctx, ['package:freezed_annotation/freezed_annotation.dart', ...nestedImports(o), o.entity?.importPath]),
      '',
      `part '${base}.freezed.dart';`,
      `part '${base}.g.dart';`,
      '',
      '@freezed',
      `abstract class ${o.className} with _$${o.className} {`,
      o.fields.length === 0
        ? `  const factory ${o.className}() = _${o.className};`
        : lines(
            `  const factory ${o.className}({`,
            ...o.fields.map((f) => {
              const key = jsonKey(f);
              return `    ${key ? `${key} ` : ''}${f.nullable ? '' : 'required '}${dartType(f)} ${f.name},`;
            }),
            `  }) = _${o.className};`,
          ),
      o.entity && '',
      o.entity && `  const ${o.className}._();`,
      '',
      `  factory ${o.className}.fromJson(Map<String, dynamic> json) =>`,
      `      _$${o.className}FromJson(json);`,
      ...(o.entity ? ['', toEntity(o) as string] : []),
      '}',
    ),
  );
}

export function modelFile(ctx: DartContext, o: ModelOptions): string {
  switch (o.serialization) {
    case 'manual':
      return manualModel(ctx, o);
    case 'json_serializable':
      return jsonSerializableModel(ctx, o);
    case 'freezed':
      return freezedModel(ctx, o);
  }
}

/** Plain immutable domain entity (Clean Architecture). */
export function entityFile(ctx: DartContext, className: string, fields: readonly FieldSpec[], modelFolder: string): string {
  const nested = nestedImports({ className, fileName: '', folder: modelFolder, fields, serialization: 'manual' });
  return file(
    lines(
      imports(ctx, ['package:flutter/foundation.dart', ...nested]),
      '',
      '@immutable',
      `class ${className} {`,
      constructor(className, fields),
      '',
      ...fields.map((f) => `  final ${dartType(f)} ${f.name};`),
      fields.length > 0 && '',
      equality(className, fields),
      '',
      toStringMethod(className, fields),
      '}',
    ),
  );
}

import type { ModelGeneration } from '../core/config/architectureConfig';
import type { FileOperation } from '../core/filesystem/fileTransaction';
import { dartType, type FieldSpec } from '../core/naming/fields';
import { dartName, snakeCase, words, type DartName } from '../core/naming/naming';
import type { PackageRequirement } from '../core/package_manager/packageRequirements';
import { dartString, file, lines, materialImport, titleFromPackageName } from './architecture/dart';
import { modelFile } from './model/modelTemplates';

/** "product" or "ProductModel" → ProductModel / product_model.dart. */
export function modelName(input: string): DartName {
  const w = words(input);
  return w[w.length - 1] === 'model' ? dartName(...w) : dartName(...w, 'model');
}

export interface StandaloneResult {
  readonly operations: FileOperation[];
  readonly packages: PackageRequirement[];
  readonly codeGeneration: boolean;
}

export function generateModel(packageName: string, name: string, folder: string, fields: readonly FieldSpec[], serialization: ModelGeneration): StandaloneResult {
  const n = modelName(name);
  const content = modelFile(
    { packageName, appTitle: titleFromPackageName(packageName) },
    { className: n.className, fileName: n.fileName, folder, fields, serialization },
  );
  const packages: PackageRequirement[] =
    serialization === 'manual'
      ? []
      : serialization === 'json_serializable'
        ? [
            { name: 'json_annotation', dev: false },
            { name: 'json_serializable', dev: true },
            { name: 'build_runner', dev: true },
          ]
        : [
            { name: 'freezed_annotation', dev: false },
            { name: 'json_annotation', dev: false },
            { name: 'freezed', dev: true },
            { name: 'json_serializable', dev: true },
            { name: 'build_runner', dev: true },
          ];
  return { operations: [{ kind: 'file', path: `lib/${folder}/${n.fileName}`, content }], packages, codeGeneration: serialization !== 'manual' };
}

export type WidgetKind = 'stateless' | 'stateful' | 'custom';

export function widgetName(input: string): DartName {
  return dartName(...words(input));
}

function props(fields: readonly FieldSpec[]): { ctor: string; decls: string[] } {
  const params = fields.map((f) => (f.nullable ? `this.${f.name}` : `required this.${f.name}`));
  return {
    ctor: params.length ? `{${params.join(', ')}, super.key}` : '{super.key}',
    decls: fields.map((f) => `  final ${dartType(f)} ${f.name};`),
  };
}

/** Body that shows the widget's properties (custom widgets). */
function customBody(fields: readonly FieldSpec[]): string {
  const child = fields.find((f) => f.kind === 'widget');
  const tap = fields.find((f) => f.kind === 'callback' && f.type === 'VoidCallback');
  const text = fields.find((f) => f.kind === 'String');
  const content = child
    ? child.nullable
      ? `${child.name} ?? const SizedBox.shrink()`
      : child.name
    : text
      ? `Text(${text.nullable ? `${text.name} ?? ''` : text.name})`
      : 'const SizedBox.shrink()';
  return tap ? `InkWell(onTap: ${tap.name}, child: ${content})` : content;
}

export function generateWidget(name: string, folder: string, kind: WidgetKind, fields: readonly FieldSpec[], materialUi = false): StandaloneResult {
  const n = widgetName(name);
  const used = kind === 'custom' ? fields : [];
  const { ctor, decls } = props(used);
  const content =
    kind === 'stateful'
      ? file(
          lines(
            `import '${materialImport(materialUi)}';`,
            '',
            `class ${n.className} extends StatefulWidget {`,
            `  const ${n.className}({super.key});`,
            '',
            '  @override',
            `  State<${n.className}> createState() => _${n.className}State();`,
            '}',
            '',
            `class _${n.className}State extends State<${n.className}> {`,
            '  @override',
            '  Widget build(BuildContext context) {',
            '    return const Placeholder();',
            '  }',
            '}',
          ),
        )
      : file(
          lines(
            `import '${materialImport(materialUi)}';`,
            '',
            `class ${n.className} extends StatelessWidget {`,
            `  const ${n.className}(${ctor});`,
            ...(decls.length ? ['', ...decls] : []),
            '',
            '  @override',
            '  Widget build(BuildContext context) {',
            `    return ${kind === 'custom' ? customBody(used) : 'const Placeholder()'};`,
            '  }',
            '}',
          ),
        );
  return { operations: [{ kind: 'file', path: `lib/${folder}/${n.fileName}`, content }], packages: [], codeGeneration: false };
}

/** "settings" → SettingsPage / settings_page.dart. */
export function pageName(input: string): DartName {
  const w = words(input);
  return w[w.length - 1] === 'page' ? dartName(...w) : dartName(...w, 'page');
}

export function generateEmptyPage(name: string, folder: string, materialUi = false): StandaloneResult {
  const n = pageName(name);
  const title = words(snakeCase(name).replace(/_page$/, ''))
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  const content = file(
    lines(
      `import '${materialImport(materialUi)}';`,
      '',
      `class ${n.className} extends StatelessWidget {`,
      `  const ${n.className}({super.key});`,
      '',
      '  @override',
      '  Widget build(BuildContext context) {',
      '    return Scaffold(',
      `      appBar: AppBar(title: const Text(${dartString(title)})),`,
      '      body: const SizedBox.shrink(),',
      '    );',
      '  }',
      '}',
    ),
  );
  return { operations: [{ kind: 'file', path: `lib/${folder}/${n.fileName}`, content }], packages: [], codeGeneration: false };
}

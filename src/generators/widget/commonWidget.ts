import type { FileOperation } from '../../core/filesystem/fileTransaction';
import { words } from '../../core/naming/naming';
import { file, lines, materialImport } from '../architecture/dart';
import { widgetName } from '../standalone';

/** Flutter widgets a common (shared) widget can wrap. */
export const WRAPPED_WIDGETS = [
  'textFormField',
  'elevatedButton',
  'filledButton',
  'outlinedButton',
  'textButton',
  'dropdownButtonFormField',
] as const;
export type WrappedWidget = (typeof WRAPPED_WIDGETS)[number];

export type CommonWidgetKind = 'stateless' | 'stateful';

export interface CommonWidgetInput {
  /** Name as typed, e.g. "custom_text_form_field" or "Custom Text Form Field". */
  readonly name: string;
  readonly kind: CommonWidgetKind;
  readonly wraps: WrappedWidget;
  /** Project-relative folder without the "lib/" prefix, e.g. "shared/widgets". */
  readonly folder: string;
  /** Project uses material_ui instead of package:flutter/material.dart. */
  readonly materialUi?: boolean;
  /**
   * DropdownButtonFormField.value was replaced by `initialValue` in Flutter 3.35
   * (Dart 3.9). False keeps the old parameter for older SDKs.
   */
  readonly dropdownInitialValue?: boolean;
}

/** One constructor parameter of the generated widget. */
interface Param {
  readonly type: string;
  readonly name: string;
  readonly required?: boolean;
  readonly defaultValue?: string;
  /** Named argument passed to the wrapped widget; undefined when the param is used elsewhere. */
  readonly arg?: string;
}

interface Spec {
  readonly widget: string;
  /** Type parameter of the generated class (generic dropdown). */
  readonly generic?: string;
  readonly params: readonly Param[];
  /** Extra named arguments built from several params (e.g. decoration). */
  readonly extra?: (ref: (name: string) => string) => readonly string[];
}

const decoration = (ref: (name: string) => string) => [
  `decoration: InputDecoration(labelText: ${ref('labelText')}, hintText: ${ref('hintText')})`,
];

const button = (widget: string): Spec => ({
  widget,
  params: [
    { type: 'VoidCallback?', name: 'onPressed', required: true, arg: 'onPressed' },
    { type: 'String', name: 'text', required: true },
    { type: 'ButtonStyle?', name: 'style', arg: 'style' },
  ],
  extra: (ref) => [`child: Text(${ref('text')})`],
});

function spec(wraps: WrappedWidget, dropdownInitialValue: boolean): Spec {
  switch (wraps) {
    case 'textFormField':
      return {
        widget: 'TextFormField',
        params: [
          { type: 'TextEditingController', name: 'textEditingController', required: true, arg: 'controller' },
          { type: 'String?', name: 'labelText' },
          { type: 'String?', name: 'hintText' },
          { type: 'TextInputType?', name: 'keyboardType', arg: 'keyboardType' },
          { type: 'bool', name: 'obscureText', defaultValue: 'false', arg: 'obscureText' },
          { type: 'FormFieldValidator<String>?', name: 'validator', arg: 'validator' },
          { type: 'ValueChanged<String>?', name: 'onChanged', arg: 'onChanged' },
        ],
        extra: decoration,
      };
    case 'dropdownButtonFormField':
      return {
        widget: 'DropdownButtonFormField<T>',
        generic: 'T',
        params: [
          { type: 'List<DropdownMenuItem<T>>', name: 'items', required: true, arg: 'items' },
          { type: 'ValueChanged<T?>?', name: 'onChanged', required: true, arg: 'onChanged' },
          { type: 'T?', name: 'value', arg: dropdownInitialValue ? 'initialValue' : 'value' },
          { type: 'String?', name: 'labelText' },
          { type: 'String?', name: 'hintText' },
          { type: 'FormFieldValidator<T>?', name: 'validator', arg: 'validator' },
        ],
        extra: decoration,
      };
    case 'elevatedButton':
      return button('ElevatedButton');
    case 'filledButton':
      return button('FilledButton');
    case 'outlinedButton':
      return button('OutlinedButton');
    case 'textButton':
      return button('TextButton');
  }
}

/** Suggested name for the input box, e.g. "custom_text_form_field". */
export function suggestedWidgetName(wraps: WrappedWidget): string {
  return wraps === 'dropdownButtonFormField' ? 'custom_dropdown' : `custom_${words(wraps).join('_')}`;
}

/** True when the pubspec SDK constraint guarantees Dart 3.9+ (Flutter 3.35+). */
export function supportsDropdownInitialValue(dartSdk: string | undefined): boolean {
  const match = /(?:\^|>=)\s*(\d+)\.(\d+)/.exec(dartSdk ?? '');
  if (!match) {
    return false;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major > 3 || (major === 3 && minor >= 9);
}

function constructorParam(p: Param): string {
  if (p.required) {
    return `required this.${p.name}`;
  }
  return p.defaultValue === undefined ? `this.${p.name}` : `this.${p.name} = ${p.defaultValue}`;
}

/**
 * A reusable widget that wraps one Flutter widget and exposes the parameters
 * it needs to compile (plus a few recommended ones). Pure.
 */
export function generateCommonWidget(input: CommonWidgetInput): { operations: FileOperation[]; path: string; className: string } {
  const n = widgetName(input.name);
  const s = spec(input.wraps, input.dropdownInitialValue ?? true);
  const cls = n.className;
  const typeParams = s.generic ? `<${s.generic}>` : '';
  const stateful = input.kind === 'stateful';
  const ref = (name: string) => (stateful ? `widget.${name}` : name);

  const ctorParams = [...s.params.map(constructorParam), 'super.key'];
  const fields = s.params.map((p) => `  final ${p.type} ${p.name};`);
  const args = [
    ...s.params.filter((p) => p.arg !== undefined).map((p) => `${p.arg}: ${ref(p.name)}`),
    ...(s.extra?.(ref) ?? []),
  ];
  const build = [
    '  @override',
    '  Widget build(BuildContext context) {',
    `    return ${s.widget}(`,
    ...args.map((a) => `      ${a},`),
    '    );',
    '  }',
  ];
  const header = [
    `class ${cls}${typeParams} extends ${stateful ? 'StatefulWidget' : 'StatelessWidget'} {`,
    `  const ${cls}({`,
    ...ctorParams.map((p) => `    ${p},`),
    '  });',
    '',
    ...fields,
  ];

  const body = stateful
    ? [
        ...header,
        '',
        '  @override',
        `  State<${cls}${typeParams}> createState() => _${cls}State${typeParams}();`,
        '}',
        '',
        `class _${cls}State${typeParams} extends State<${cls}${typeParams}> {`,
        ...build,
        '}',
      ]
    : [...header, '', ...build, '}'];

  const content = file(lines(`import '${materialImport(input.materialUi)}';`, '', ...body));
  const path = input.folder === '' ? `lib/${n.fileName}` : `lib/${input.folder}/${n.fileName}`;
  return { operations: [{ kind: 'file', path, content }], path, className: cls };
}

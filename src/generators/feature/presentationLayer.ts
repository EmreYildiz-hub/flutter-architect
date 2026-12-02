import { titleField, type FieldSpec } from '../../core/naming/fields';
import { words } from '../../core/naming/naming';
import { dartString, file, imports, lines, type DartContext } from '../architecture/dart';
import { dataChain, facadeNode } from './dataLayer';
import { importOf, itemType, type FeatureContext } from './featureSpec';
import { facadeAccess, providerName, stateAccess } from './wiring';

const label = (f: FieldSpec) => {
  const w = words(f.name);
  return w.map((x, i) => (i === 0 ? x.charAt(0).toUpperCase() + x.slice(1) : x)).join(' ');
};

function itemImport(ctx: FeatureContext): string {
  return importOf(ctx.clean ? ctx.paths.entities : ctx.paths.models, itemType(ctx));
}

/** Text shown for a field value. */
function display(f: FieldSpec, target: string): string {
  if (f.kind === 'String') {
    return f.nullable ? `${target}.${f.name} ?? ''` : `${target}.${f.name}`;
  }
  return `'\${${target}.${f.name}}'`;
}

// ------------------------------------------------------------------ tile

export function tileFile(dart: DartContext, ctx: FeatureContext): string {
  const item = itemType(ctx).className;
  const title = titleField(ctx.fields) ?? ctx.fields[0];
  const subtitle = ctx.fields.find((f) => f !== title && f.name !== 'id' && (f.kind === 'String' || f.kind === 'int' || f.kind === 'double' || f.kind === 'num'));
  return file(
    lines(
      imports(dart, ['package:flutter/material.dart', itemImport(ctx)]),
      '',
      `/// Row of the ${ctx.n.title.toLowerCase()} list.`,
      `class ${ctx.names.tile.className} extends StatelessWidget {`,
      `  const ${ctx.names.tile.className}({required this.item, this.onTap, super.key});`,
      '',
      `  final ${item} item;`,
      '  final VoidCallback? onTap;',
      '',
      '  @override',
      '  Widget build(BuildContext context) {',
      '    return ListTile(',
      `      title: Text(${title ? display(title, 'item') : 'item.toString()'}),`,
      subtitle && `      subtitle: Text(${display(subtitle, 'item')}),`,
      '      onTap: onTap,',
      '    );',
      '  }',
      '}',
    ),
  );
}

function rowWidget(ctx: FeatureContext, withDetail: boolean): string {
  const onTap = withDetail
    ? lines(
        '              onTap: () => Navigator.of(context).push(',
        '                MaterialPageRoute<void>(',
        `                  builder: (_) => ${ctx.names.detailPage.className}(item: items[index]),`,
        '                ),',
        '              ),',
      )
    : false;
  if (ctx.hasWidget) {
    return lines(`            itemBuilder: (context, index) => ${ctx.names.tile.className}(`, '              item: items[index],', onTap, '            ),');
  }
  const title = titleField(ctx.fields) ?? ctx.fields[0];
  return lines(
    '            itemBuilder: (context, index) => ListTile(',
    `              title: Text(${title ? display(title, 'items[index]') : 'items[index].toString()'}),`,
    onTap,
    '            ),',
  );
}

function listView(ctx: FeatureContext, withDetail: boolean): string {
  return lines(
    '          ListView.builder(',
    '            itemCount: items.length,',
    rowWidget(ctx, withDetail),
    '          )',
  );
}

function pageImports(ctx: FeatureContext, withDetail: boolean, needsItemType = false): (string | false)[] {
  return [
    'package:flutter/material.dart',
    needsItemType && itemImport(ctx),
    ctx.hasWidget && importOf(ctx.paths.widgets, ctx.names.tile),
    withDetail && importOf(ctx.paths.pages, ctx.names.detailPage),
  ];
}

function errorView(retry: string): string {
  return lines(
    '        Center(',
    '          child: Column(',
    '            mainAxisSize: MainAxisSize.min,',
    '            children: [',
    '              Text(message),',
    '              const SizedBox(height: 12),',
    `              FilledButton(onPressed: ${retry}, child: const Text('Retry')),`,
    '            ],',
    '          ),',
    '        )',
  );
}

function pageClassHeader(ctx: FeatureContext, consumer: boolean, needsDependencies: boolean): string[] {
  const page = ctx.names.listPage.className;
  return [
    `/// Lists all ${ctx.n.title.toLowerCase()}.`,
    `class ${page} extends ${consumer ? 'ConsumerWidget' : 'StatelessWidget'} {`,
    needsDependencies ? `  const ${page}({required this.dependencies, super.key});` : `  const ${page}({super.key});`,
    ...(needsDependencies ? ['', '  final AppDependencies dependencies;'] : []),
    '',
    '  @override',
    consumer ? '  Widget build(BuildContext context, WidgetRef ref) {' : '  Widget build(BuildContext context) {',
  ];
}

function dependencyImports(consumer: boolean, needsDependencies: boolean): (string | false)[] {
  return [consumer && 'package:flutter_riverpod/flutter_riverpod.dart', needsDependencies && '/core/di/app_dependencies.dart'];
}

/** List page backed by the feature's Cubit or Bloc. */
function stateListPage(dart: DartContext, ctx: FeatureContext, register: boolean, withDetail: boolean): string {
  const access = stateAccess(ctx, register);
  const bloc = ctx.state === 'bloc';
  const owner = bloc ? ctx.names.bloc.className : ctx.names.cubit.className;
  const s = ctx.names.state.className;
  const p = ctx.n.pascal;
  const start = bloc ? `..add(const ${p}Fetched())` : '..load()';
  const retry = bloc ? `() => context.read<${owner}>().add(const ${p}Fetched())` : `() => context.read<${owner}>().load()`;
  const view = `_${ctx.names.listPage.className}View`;
  return file(
    lines(
      imports(dart, [
        ...pageImports(ctx, withDetail),
        'package:flutter_bloc/flutter_bloc.dart',
        ...access.imports,
        ...dependencyImports(access.consumer, access.needsDependencies),
      ]),
      '',
      ...pageClassHeader(ctx, access.consumer, access.needsDependencies),
      `    return BlocProvider<${owner}>(`,
      `      create: (context) => ${access.expression}${start},`,
      `      child: const ${view}(),`,
      '    );',
      '  }',
      '}',
      '',
      `class ${view} extends StatelessWidget {`,
      `  const ${view}();`,
      '',
      '  @override',
      '  Widget build(BuildContext context) {',
      '    return Scaffold(',
      `      appBar: AppBar(title: const Text(${dartString(ctx.n.title)})),`,
      `      body: BlocBuilder<${owner}, ${s}>(`,
      '        builder: (context, state) => switch (state) {',
      `          ${p}Initial() || ${p}Loading() => const Center(`,
      '            child: CircularProgressIndicator(),',
      '          ),',
      `          ${p}Error(:final message) =>`,
      errorView(retry).replace(/^ {8}/gm, '            '),
      ',',
      `          ${p}Success(:final items) when items.isEmpty => const Center(`,
      `            child: Text(${dartString(`No ${ctx.n.title.toLowerCase()} yet.`)}),`,
      '          ),',
      `          ${p}Success(:final items) =>`,
      listView(ctx, withDetail).replace(/^ {10}/gm, '            '),
      ',',
      '        },',
      '      ),',
      '    );',
      '  }',
      '}',
    ).replace(/\n,/g, ','),
  );
}

/** List page without state management: Riverpod FutureProvider or FutureBuilder. */
function plainListPage(dart: DartContext, ctx: FeatureContext, register: boolean, withDetail: boolean): string {
  const item = itemType(ctx).className;
  const page = ctx.names.listPage.className;
  const empty = `const Center(child: Text(${dartString(`No ${ctx.n.title.toLowerCase()} yet.`)}))`;
  if (ctx.di === 'riverpod') {
    return file(
      lines(
        imports(dart, [
          ...pageImports(ctx, withDetail),
          'package:flutter_riverpod/flutter_riverpod.dart',
          `/${ctx.paths.providers}/${ctx.names.providers.fileName}`,
        ]),
        '',
        `/// Lists all ${ctx.n.title.toLowerCase()}.`,
        `class ${page} extends ConsumerWidget {`,
        `  const ${page}({super.key});`,
        '',
        '  @override',
        '  Widget build(BuildContext context, WidgetRef ref) {',
        '    return Scaffold(',
        `      appBar: AppBar(title: const Text(${dartString(ctx.n.title)})),`,
        `      body: ref.watch(${ctx.n.pluralCamel}Provider).when(`,
        '        loading: () => const Center(child: CircularProgressIndicator()),',
        '        error: (error, _) => Center(child: Text(error.toString())),',
        '        data: (items) => items.isEmpty',
        `            ? ${empty}`,
        '            : ' + listView(ctx, withDetail).trimStart().replace(/^ {12}/gm, '                ').replace(/^ {10}\)/m, '              )') + ',',
        '      ),',
        '    );',
        '  }',
        '}',
      ),
    );
  }
  const access = facadeAccess(ctx, register, 'state');
  if (!access) {
    throw new Error('A list page needs a data layer.');
  }
  const facade = facadeNode(ctx);
  const call = facade?.method === 'call' ? `${access.expression}(const NoParams())` : `${access.expression}.fetchAll()`;
  const state = `_${page}State`;
  return file(
    lines(
      imports(dart, [
        ...pageImports(ctx, withDetail, true),
        '/core/utils/result.dart',
        facade?.method === 'call' && '/core/usecases/usecase.dart',
        ...access.imports,
        ...dependencyImports(false, access.needsDependencies),
      ]),
      '',
      `/// Lists all ${ctx.n.title.toLowerCase()}.`,
      `class ${page} extends StatefulWidget {`,
      access.needsDependencies ? `  const ${page}({required this.dependencies, super.key});` : `  const ${page}({super.key});`,
      ...(access.needsDependencies ? ['', '  final AppDependencies dependencies;'] : []),
      '',
      '  @override',
      `  State<${page}> createState() => ${state}();`,
      '}',
      '',
      `class ${state} extends State<${page}> {`,
      `  late Future<Result<List<${item}>>> _future;`,
      '',
      '  @override',
      '  void initState() {',
      '    super.initState();',
      `    _future = ${call};`,
      '  }',
      '',
      '  @override',
      '  Widget build(BuildContext context) {',
      '    return Scaffold(',
      `      appBar: AppBar(title: const Text(${dartString(ctx.n.title)})),`,
      `      body: FutureBuilder<Result<List<${item}>>>(`,
      '        future: _future,',
      '        builder: (context, snapshot) {',
      '          final result = snapshot.data;',
      '          if (result == null) {',
      '            return const Center(child: CircularProgressIndicator());',
      '          }',
      '          return result.when(',
      '            success: (items) => items.isEmpty',
      `                ? ${empty}`,
      '                : ' + listView(ctx, withDetail).trimStart().replace(/^ {12}/gm, '                    ').replace(/^ {10}\)/m, '                  )') + ',',
      '            failure: (error) => Center(child: Text(error.message)),',
      '          );',
      '        },',
      '      ),',
      '    );',
      '  }',
      '}',
    ),
  );
}

export function listPageFile(dart: DartContext, ctx: FeatureContext, register: boolean, withDetail: boolean): string {
  return ctx.hasState ? stateListPage(dart, ctx, register, withDetail) : plainListPage(dart, ctx, register, withDetail);
}

// ------------------------------------------------------------------ detail

export function detailPageFile(dart: DartContext, ctx: FeatureContext): string {
  const item = itemType(ctx).className;
  const page = ctx.names.detailPage.className;
  const title = titleField(ctx.fields);
  return file(
    lines(
      imports(dart, ['package:flutter/material.dart', itemImport(ctx)]),
      '',
      `/// Shows every field of a ${ctx.n.entity.replace(/_/g, ' ')}.`,
      `class ${page} extends StatelessWidget {`,
      `  const ${page}({required this.item, super.key});`,
      '',
      `  final ${item} item;`,
      '',
      '  @override',
      '  Widget build(BuildContext context) {',
      '    return Scaffold(',
      `      appBar: AppBar(title: Text(${title ? display(title, 'item') : dartString(ctx.n.title)})),`,
      '      body: ListView(',
      '        children: [',
      ...ctx.fields.map((f) =>
        lines(
          '          ListTile(',
          `            title: Text(${dartString(label(f))}),`,
          `            subtitle: Text(${f.kind === 'String' ? display(f, 'item') : `'\${item.${f.name}}'`}),`,
          '          ),',
        ),
      ),
      '        ],',
      '      ),',
      '    );',
      '  }',
      '}',
    ),
  );
}

// ------------------------------------------------------------------ form

const FORM_KINDS = new Set(['String', 'int', 'double', 'num', 'bool']);

export function formFields(fields: readonly FieldSpec[]): FieldSpec[] {
  return fields.filter((f) => FORM_KINDS.has(f.kind));
}

/** True when the form can build the item itself (every required field is editable). */
export function formBuildsItem(fields: readonly FieldSpec[]): boolean {
  return fields.every((f) => f.nullable || FORM_KINDS.has(f.kind));
}

function parseExpression(f: FieldSpec): string {
  const text = `_${f.name}Controller.text.trim()`;
  switch (f.kind) {
    case 'String':
      return f.nullable ? `${text}.isEmpty ? null : ${text}` : text;
    case 'int':
      return f.nullable ? `int.tryParse(${text})` : `int.parse(${text})`;
    case 'double':
      return f.nullable ? `double.tryParse(${text})` : `double.parse(${text})`;
    case 'num':
      return f.nullable ? `num.tryParse(${text})` : `num.parse(${text})`;
    default:
      return `_${f.name}`;
  }
}

function validator(f: FieldSpec): string | false {
  const parse = f.kind === 'int' ? 'int' : f.kind === 'double' ? 'double' : f.kind === 'num' ? 'num' : undefined;
  const empty = "value == null || value.trim().isEmpty";
  if (parse) {
    const message = f.kind === 'int' ? 'Enter a whole number' : 'Enter a number';
    return f.nullable
      ? `validator: (value) => ${empty} || ${parse}.tryParse(value.trim()) != null ? null : '${message}',`
      : `validator: (value) => ${parse}.tryParse(value?.trim() ?? '') == null ? '${message}' : null,`;
  }
  return !f.nullable && `validator: (value) => ${empty} ? 'Required' : null,`;
}

export function formPageFile(dart: DartContext, ctx: FeatureContext): string {
  const item = itemType(ctx).className;
  const page = ctx.names.formPage.className;
  const state = `_${page}State`;
  const editable = formFields(ctx.fields);
  const texts = editable.filter((f) => f.kind !== 'bool');
  const toggles = editable.filter((f) => f.kind === 'bool');
  const buildsItem = formBuildsItem(ctx.fields);
  const result = buildsItem
    ? lines(`    final item = ${item}(`, ...editable.map((f) => `      ${f.name}: ${parseExpression(f)},`), '    );', '    Navigator.of(context).pop(item);')
    : lines('    Navigator.of(context).pop(<String, Object?>{', ...editable.map((f) => `      ${dartString(f.jsonKey)}: ${parseExpression(f)},`), '    });');
  const initial = (f: FieldSpec) =>
    f.kind === 'String' ? `widget.initial?.${f.name} ?? ''` : `'\${widget.initial?.${f.name} ?? ''}'`;
  const keyboard = (f: FieldSpec) => (f.kind === 'int' ? 'TextInputType.number' : f.kind === 'String' ? false : 'const TextInputType.numberWithOptions(decimal: true)');
  return file(
    lines(
      imports(dart, ['package:flutter/material.dart', itemImport(ctx)]),
      '',
      buildsItem
        ? `/// Creates or edits a ${ctx.n.entity.replace(/_/g, ' ')}. Pops the resulting [${item}].`
        : `/// Edits the simple fields of a ${ctx.n.entity.replace(/_/g, ' ')}. Pops a map of the entered values.`,
      `class ${page} extends StatefulWidget {`,
      `  const ${page}({this.initial, super.key});`,
      '',
      `  final ${item}? initial;`,
      '',
      '  @override',
      `  State<${page}> createState() => ${state}();`,
      '}',
      '',
      `class ${state} extends State<${page}> {`,
      '  final _formKey = GlobalKey<FormState>();',
      ...texts.map((f) => `  late final _${f.name}Controller = TextEditingController(\n    text: ${initial(f)},\n  );`),
      ...toggles.map((f) => `  late bool _${f.name} = widget.initial?.${f.name} ?? false;`),
      '',
      texts.length > 0 && lines('  @override', '  void dispose() {', ...texts.map((f) => `    _${f.name}Controller.dispose();`), '    super.dispose();', '  }', ''),
      '  void _submit() {',
      '    if (!(_formKey.currentState?.validate() ?? false)) {',
      '      return;',
      '    }',
      result,
      '  }',
      '',
      '  @override',
      '  Widget build(BuildContext context) {',
      '    return Scaffold(',
      '      appBar: AppBar(',
      '        title: Text(',
      `          widget.initial == null ? ${dartString(`New ${ctx.n.entity.replace(/_/g, ' ')}`)} : ${dartString(`Edit ${ctx.n.entity.replace(/_/g, ' ')}`)},`,
      '        ),',
      '      ),',
      '      body: Form(',
      '        key: _formKey,',
      '        child: ListView(',
      '          padding: const EdgeInsets.all(16),',
      '          children: [',
      ...texts.map((f) =>
        lines(
          '            TextFormField(',
          `              controller: _${f.name}Controller,`,
          `              decoration: const InputDecoration(labelText: ${dartString(label(f))}),`,
          keyboard(f) && `              keyboardType: ${keyboard(f)},`,
          validator(f) && `              ${validator(f)}`,
          '            ),',
          '            const SizedBox(height: 12),',
        ),
      ),
      ...toggles.map((f) =>
        lines(
          '            SwitchListTile(',
          `              title: const Text(${dartString(label(f))}),`,
          `              value: _${f.name},`,
          `              onChanged: (value) => setState(() => _${f.name} = value),`,
          '            ),',
        ),
      ),
      "            FilledButton(onPressed: _submit, child: const Text('Save')),",
      '          ],',
      '        ),',
      '      ),',
      '    );',
      '  }',
      '}',
    ),
  );
}

// ------------------------------------------------------------------ riverpod

export function riverpodProvidersFile(dart: DartContext, ctx: FeatureContext): string {
  const chain = dataChain(ctx);
  const top = chain[chain.length - 1];
  const providers = chain.map((node) => {
    const arg = node.dependency
      ? `ref.watch(${providerName(node.dependency)})`
      : node.remote
        ? 'ref.watch(networkManagerProvider)'
        : '';
    return `final ${providerName(node)} = Provider<${node.iface.className}>(\n  (ref) => ${node.impl.className}(${arg}),\n);`;
  });
  const needsList = !ctx.hasState && top;
  const call = top?.method === 'call' ? `(const NoParams())` : '.fetchAll()';
  return file(
    lines(
      imports(dart, [
        'package:flutter_riverpod/flutter_riverpod.dart',
        chain.some((n) => !n.dependency && n.remote) && '/core/di/providers.dart',
        needsList && itemImport(ctx),
        needsList && top?.method === 'call' && '/core/usecases/usecase.dart',
        ...chain.flatMap((n) => [importOf(n.implFolder, n.impl), n.iface !== n.impl && importOf(n.ifaceFolder, n.iface)]),
      ]),
      '',
      ...providers.flatMap((p, i) => (i === 0 ? [p] : ['', p])),
      ...(needsList && top
        ? [
            '',
            `final ${ctx.n.pluralCamel}Provider = FutureProvider<List<${itemType(ctx).className}>>((ref) async {`,
            `  final result = await ref.watch(${providerName(top)})${call};`,
            '  return result.when(success: (items) => items, failure: (error) => throw error);',
            '});',
          ]
        : []),
    ),
  );
}


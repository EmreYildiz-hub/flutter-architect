import { file, imports, injectableImport, lines, type DartContext } from '../architecture/dart';
import { facadeNode } from './dataLayer';
import { importOf, itemType, type FeatureContext } from './featureSpec';

function annotation(ctx: FeatureContext, register: boolean): string | false {
  return register && ctx.di === 'get_it_injectable' && '@injectable';
}

/** `part of` state file shared by Cubit and Bloc. */
export function stateFile(ctx: FeatureContext): string {
  const s = ctx.names.state.className;
  const p = ctx.n.pascal;
  const facade = facadeNode(ctx);
  const owner = ctx.state === 'bloc' ? ctx.names.bloc : ctx.names.cubit;
  return file(
    lines(
      `part of '${owner.fileName}';`,
      '',
      `sealed class ${s} extends Equatable {`,
      `  const ${s}();`,
      '',
      '  @override',
      '  List<Object?> get props => [];',
      '}',
      '',
      `final class ${p}Initial extends ${s} {`,
      `  const ${p}Initial();`,
      '}',
      '',
      `final class ${p}Loading extends ${s} {`,
      `  const ${p}Loading();`,
      '}',
      '',
      facade
        ? lines(
            `final class ${p}Success extends ${s} {`,
            `  const ${p}Success(this.items);`,
            '',
            `  final List<${itemType(ctx).className}> items;`,
            '',
            '  @override',
            '  List<Object?> get props => [items];',
            '}',
          )
        : lines(`final class ${p}Success extends ${s} {`, `  const ${p}Success();`, '}'),
      '',
      `final class ${p}Error extends ${s} {`,
      `  const ${p}Error(this.message);`,
      '',
      '  final String message;',
      '',
      '  @override',
      '  List<Object?> get props => [message];',
      '}',
    ),
  );
}

function facadeCall(ctx: FeatureContext, field: string): string {
  const facade = facadeNode(ctx);
  return facade?.method === 'call' ? `${field}(const NoParams())` : `${field}.fetchAll()`;
}

function headerImports(ctx: FeatureContext, register: boolean): (string | false | undefined)[] {
  const facade = facadeNode(ctx);
  return [
    'package:equatable/equatable.dart',
    'package:flutter_bloc/flutter_bloc.dart',
    annotation(ctx, register) && injectableImport([ctx.names.entity.className, itemType(ctx).className]),
    facade && importOf(facade.ifaceFolder, facade.iface),
    facade && importOf(ctx.clean ? ctx.paths.entities : ctx.paths.models, itemType(ctx)),
    facade?.method === 'call' && '/core/usecases/usecase.dart',
  ];
}

export function cubitFile(dart: DartContext, ctx: FeatureContext, register: boolean): string {
  const c = ctx.names.cubit.className;
  const s = ctx.names.state.className;
  const p = ctx.n.pascal;
  const facade = facadeNode(ctx);
  const body = facade
    ? lines(
        `  ${c}(this._${facade.role}) : super(const ${p}Initial());`,
        '',
        `  final ${facade.iface.className} _${facade.role};`,
        '',
        '  Future<void> load() async {',
        `    emit(const ${p}Loading());`,
        `    final result = await ${facadeCall(ctx, `_${facade.role}`)};`,
        '    emit(',
        `      result.when<${s}>(`,
        `        success: ${p}Success.new,`,
        `        failure: (error) => ${p}Error(error.message),`,
        '      ),',
        '    );',
        '  }',
      )
    : lines(
        `  ${c}() : super(const ${p}Initial());`,
        '',
        '  /// Runs [action] and reflects its progress in the state.',
        '  Future<void> run(Future<void> Function() action) async {',
        `    emit(const ${p}Loading());`,
        '    try {',
        '      await action();',
        `      emit(const ${p}Success());`,
        '    } on Object catch (error) {',
        `      emit(${p}Error(error.toString()));`,
        '    }',
        '  }',
      );
  return file(
    lines(
      imports(dart, headerImports(ctx, register)),
      '',
      `part '${ctx.names.state.fileName}';`,
      '',
      annotation(ctx, register),
      `class ${c} extends Cubit<${s}> {`,
      body,
      '}',
    ),
  );
}

export function eventFile(ctx: FeatureContext): string {
  const e = ctx.names.event.className;
  const p = ctx.n.pascal;
  const facade = facadeNode(ctx);
  return file(
    lines(
      `part of '${ctx.names.bloc.fileName}';`,
      '',
      `sealed class ${e} extends Equatable {`,
      `  const ${e}();`,
      '',
      '  @override',
      '  List<Object?> get props => [];',
      '}',
      '',
      facade
        ? lines(`/// Requests the ${ctx.n.title.toLowerCase()} list.`, `final class ${p}Fetched extends ${e} {`, `  const ${p}Fetched();`, '}')
        : lines(
            '/// Runs an action and reflects its progress in the state.',
            `final class ${p}ActionRequested extends ${e} {`,
            `  const ${p}ActionRequested(this.action);`,
            '',
            '  final Future<void> Function() action;',
            '',
            '  @override',
            '  List<Object?> get props => [action];',
            '}',
          ),
    ),
  );
}

export function blocFile(dart: DartContext, ctx: FeatureContext, register: boolean): string {
  const b = ctx.names.bloc.className;
  const e = ctx.names.event.className;
  const s = ctx.names.state.className;
  const p = ctx.n.pascal;
  const facade = facadeNode(ctx);
  const body = facade
    ? lines(
        `  ${b}(this._${facade.role}) : super(const ${p}Initial()) {`,
        `    on<${p}Fetched>(_onFetched);`,
        '  }',
        '',
        `  final ${facade.iface.className} _${facade.role};`,
        '',
        `  Future<void> _onFetched(${p}Fetched event, Emitter<${s}> emit) async {`,
        `    emit(const ${p}Loading());`,
        `    final result = await ${facadeCall(ctx, `_${facade.role}`)};`,
        '    emit(',
        `      result.when<${s}>(`,
        `        success: ${p}Success.new,`,
        `        failure: (error) => ${p}Error(error.message),`,
        '      ),',
        '    );',
        '  }',
      )
    : lines(
        `  ${b}() : super(const ${p}Initial()) {`,
        `    on<${p}ActionRequested>(_onActionRequested);`,
        '  }',
        '',
        '  Future<void> _onActionRequested(',
        `    ${p}ActionRequested event,`,
        `    Emitter<${s}> emit,`,
        '  ) async {',
        `    emit(const ${p}Loading());`,
        '    try {',
        '      await event.action();',
        `      emit(const ${p}Success());`,
        '    } on Object catch (error) {',
        `      emit(${p}Error(error.toString()));`,
        '    }',
        '  }',
      );
  return file(
    lines(
      imports(dart, headerImports(ctx, register)),
      '',
      `part '${ctx.names.event.fileName}';`,
      `part '${ctx.names.state.fileName}';`,
      '',
      annotation(ctx, register),
      `class ${b} extends Bloc<${e}, ${s}> {`,
      body,
      '}',
    ),
  );
}

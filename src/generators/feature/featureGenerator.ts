import type { FileOperation } from '../../core/filesystem/fileTransaction';
import type { PackageRequirement } from '../../core/package_manager/packageRequirements';
import { titleFromPackageName, type DartContext } from '../architecture/dart';
import { insertGetItRegistrations } from '../dependency/getItRegistration';
import { entityFile, modelFile } from '../model/modelTemplates';
import { dataChain, dataFiles } from './dataLayer';
import { createFeatureContext, importOf, type FeatureContext, type FeatureInput } from './featureSpec';
import {
  detailPageFile,
  formPageFile,
  listPageFile,
  riverpodProvidersFile,
  tileFile,
} from './presentationLayer';
import { blocFile, cubitFile, eventFile, stateFile } from './stateLayer';
import { getItRegistrations } from './wiring';

export const INJECTION_PATH = 'lib/core/di/injection.dart';

export type ManualStep = 'diMarkerMissing' | 'diFileMissing' | 'runBuildRunner';

export interface FeatureGeneration {
  readonly operations: FileOperation[];
  /** Existing files this generation intentionally modifies (pre-approved in the preview). */
  readonly modifications: string[];
  readonly manualSteps: ManualStep[];
  readonly packages: PackageRequirement[];
}

export interface FeatureSources {
  /** Current content of lib/core/di/injection.dart, when it exists. */
  readonly injection?: string;
}

/** Problems that make a requested combination impossible. */
export type FeatureProblem = 'listNeedsData' | 'pageNeedsModel' | 'widgetNeedsModel' | 'nothingSelected';

export function validateFeature(input: FeatureInput): FeatureProblem[] {
  const ctx = createFeatureContext(input);
  const problems: FeatureProblem[] = [];
  const p = input.parts;
  if (p.pages.includes('list') && !ctx.hasData) {
    problems.push('listNeedsData');
  }
  if ((p.pages.includes('detail') || p.pages.includes('form')) && !ctx.hasModel) {
    problems.push('pageNeedsModel');
  }
  if (p.widget && !ctx.hasModel) {
    problems.push('widgetNeedsModel');
  }
  if (!p.model && !p.data && !p.state && p.pages.length === 0 && !p.widget) {
    problems.push('nothingSelected');
  }
  return problems;
}

function featurePackages(ctx: FeatureContext, register: boolean): PackageRequirement[] {
  const list: PackageRequirement[] = [];
  if (ctx.hasState) {
    list.push({ name: 'flutter_bloc', dev: false }, { name: 'equatable', dev: false });
  }
  if (ctx.hasModel && ctx.modelGeneration === 'json_serializable') {
    list.push({ name: 'json_annotation', dev: false }, { name: 'json_serializable', dev: true }, { name: 'build_runner', dev: true });
  }
  if (ctx.hasModel && ctx.modelGeneration === 'freezed') {
    list.push(
      { name: 'freezed_annotation', dev: false },
      { name: 'json_annotation', dev: false },
      { name: 'freezed', dev: true },
      { name: 'json_serializable', dev: true },
      { name: 'build_runner', dev: true },
    );
  }
  if (register && ctx.di === 'get_it_injectable') {
    list.push({ name: 'injectable', dev: false }, { name: 'injectable_generator', dev: true }, { name: 'build_runner', dev: true });
  }
  if (ctx.di === 'riverpod' && ctx.hasData) {
    list.push({ name: 'flutter_riverpod', dev: false });
  }
  if (ctx.di === 'provider' && ctx.remote && ctx.hasData) {
    list.push({ name: 'provider', dev: false });
  }
  const seen = new Set<string>();
  return list.filter((p) => !seen.has(p.name) && seen.add(p.name));
}

/** Generates a feature (or a subset of it for the standalone generators). Pure. */
export function generateFeature(input: FeatureInput, sources: FeatureSources = {}): FeatureGeneration {
  const ctx = createFeatureContext(input);
  const dart: DartContext = { packageName: input.packageName, appTitle: titleFromPackageName(input.packageName), materialUi: input.materialUi === true };
  const parts = input.parts;
  const register = parts.registerDependencies;
  const ops: FileOperation[] = [];
  const modifications: string[] = [];
  const manualSteps: ManualStep[] = [];
  const write = (path: string, content: string) => ops.push({ kind: 'file', path, content });
  const n = ctx.names;
  const p = ctx.paths;

  if (parts.model) {
    write(
      `lib/${p.models}/${n.model.fileName}`,
      modelFile(dart, {
        className: n.model.className,
        fileName: n.model.fileName,
        folder: p.models,
        fields: ctx.fields,
        serialization: ctx.modelGeneration,
        ...(ctx.clean && { entity: { className: n.entity.className, importPath: importOf(p.entities, n.entity) } }),
      }),
    );
    if (ctx.clean) {
      write(`lib/${p.entities}/${n.entity.fileName}`, entityFile(dart, n.entity.className, ctx.fields, p.models));
    }
  }

  if (parts.data) {
    for (const f of dataFiles(dart, ctx, register)) {
      write(f.path, f.content);
    }
  }

  if (parts.state && ctx.state !== 'none') {
    if (ctx.state === 'cubit') {
      write(`lib/${p.state}/${n.cubit.fileName}`, cubitFile(dart, ctx, register));
    } else {
      write(`lib/${p.state}/${n.bloc.fileName}`, blocFile(dart, ctx, register));
      write(`lib/${p.state}/${n.event.fileName}`, eventFile(ctx));
    }
    write(`lib/${p.state}/${n.state.fileName}`, stateFile(ctx));
  }

  if (parts.widget && ctx.hasModel) {
    write(`lib/${p.widgets}/${n.tile.fileName}`, tileFile(dart, ctx));
  }

  const withDetail = parts.pages.includes('detail');
  if (parts.pages.includes('list')) {
    write(`lib/${p.pages}/${n.listPage.fileName}`, listPageFile(dart, ctx, register, withDetail));
  }
  if (withDetail) {
    write(`lib/${p.pages}/${n.detailPage.fileName}`, detailPageFile(dart, ctx));
  }
  if (parts.pages.includes('form')) {
    write(`lib/${p.pages}/${n.formPage.fileName}`, formPageFile(dart, ctx));
  }

  if (ctx.di === 'riverpod' && dataChain(ctx).length > 0 && (parts.data || parts.pages.includes('list'))) {
    write(`lib/${p.providers}/${n.providers.fileName}`, riverpodProvidersFile(dart, ctx));
  }

  if (register && ctx.di === 'get_it' && (parts.data || parts.state)) {
    const regs = getItRegistrations(ctx);
    if (regs.lines.length > 0) {
      if (sources.injection === undefined) {
        manualSteps.push('diFileMissing');
      } else {
        const result = insertGetItRegistrations(sources.injection, input.packageName, regs.lines, regs.imports);
        if (result.status === 'marker_missing') {
          manualSteps.push('diMarkerMissing');
        } else if (result.status === 'updated') {
          write(INJECTION_PATH, result.content);
          modifications.push(INJECTION_PATH);
        }
      }
    }
  }

  const packages = featurePackages(ctx, register);
  if (packages.some((pkg) => pkg.name === 'build_runner')) {
    manualSteps.push('runBuildRunner');
  }
  return { operations: ops, modifications, manualSteps, packages };
}

import { isCommandId, type CommandId } from '../commands/commandIds';
import {
  isOptionValue,
  parseChoices,
  type ArchitectureChoices,
  type ChoiceChange,
  type ModelGeneration,
  type RuleResult,
} from '../core/config/architectureConfig';
import type { Capability } from '../core/features/featureCatalog';
import type { AnalysisReport } from '../analyzers/projectAnalyzer';
import type { ChangeStatus } from '../core/filesystem/fileTransaction';
import type { FeatureParts, FeatureState, PageKind } from '../generators/feature/featureSpec';
import type { WidgetKind } from '../generators/standalone';
import type { PackageStatus } from '../core/package_manager/packageRequirements';
import type { SectionId } from '../core/features/sections';
import type { ProjectSummary } from '../core/flutter/projectSummary';
import type { Messages } from '../localization/en';
import type { Locale } from '../localization/i18n';
import { parseSettingUpdate, type ExtensionSettings, type SettingUpdate } from '../settings/settingsModel';

export type PreviewWarning = 'noLibFolder' | 'invalidConfig';

export interface PreviewChange {
  readonly path: string;
  readonly kind: 'file' | 'directory';
  readonly status: ChangeStatus;
  /** Existing file is the untouched `flutter create` template. */
  readonly templateFile: boolean;
  /** Existing file the generator intentionally updates (e.g. DI registrations); pre-selected. */
  readonly intendedModification: boolean;
}

export interface ArchitecturePreview {
  readonly projectId: string;
  readonly rules: readonly RuleResult[];
  readonly warnings: readonly PreviewWarning[];
  readonly changes: readonly PreviewChange[];
  readonly packages: readonly PackageStatus[];
  readonly configChanges: readonly ChoiceChange[];
  readonly codeGeneration: boolean;
}

import type { ManualStepId } from '../generators/shared/edits';
export type { ManualStepId };

export interface GenerationResult {
  readonly projectId: string;
  readonly written: readonly string[];
  readonly skipped: readonly string[];
  readonly formatted: 'formatted' | 'skipped' | 'failed';
  readonly packages: {
    readonly state: 'installed' | 'not_requested' | 'none_missing' | 'failed';
    readonly added: readonly string[];
    readonly message?: string;
  };
  readonly codeGeneration: boolean;
  readonly canUndo: boolean;
  readonly manualSteps: readonly ManualStepId[];
  readonly snippets: readonly string[];
}

export type ArchitectureResult = GenerationResult;

export type GeneratorTab = 'cubit' | 'bloc' | 'service' | 'model' | 'widget' | 'page' | 'dependency' | 'routing' | 'network' | 'storage';
export const GENERATOR_TABS: readonly GeneratorTab[] = ['cubit', 'bloc', 'service', 'model', 'widget', 'page', 'dependency', 'routing', 'network', 'storage'];

export type Lifecycle = 'lazySingleton' | 'singleton' | 'factory';

export interface DependencyRequest {
  readonly kind: 'dependency';
  readonly className: string;
  readonly lifecycle: Lifecycle;
}

export interface RouteRequest {
  readonly kind: 'route';
  readonly className: string;
  /** Optional URL path such as /products; derived from the class name when empty. */
  readonly routePath: string;
}

export interface NetworkRequest {
  readonly kind: 'network';
  readonly client: 'dio' | 'http';
}

export interface StorageRequest {
  readonly kind: 'storage';
  readonly storage: 'shared_preferences' | 'secure_storage' | 'both';
}

export type TemplateSource = 'feature' | 'cubit' | 'bloc' | 'service' | 'model' | 'page';
export const TEMPLATE_SOURCES: readonly TemplateSource[] = ['feature', 'cubit', 'bloc', 'service', 'model', 'page'];

export interface TemplateInfo {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly files: number;
}

export interface TemplateRequest {
  readonly kind: 'template';
  readonly templateId: string;
  /** Name the placeholders are derived from, e.g. "order items". */
  readonly name: string;
}

/** A class found in the project's lib/ folder (for pickers). */
export interface ProjectClass {
  readonly name: string;
  readonly path: string;
  readonly page: boolean;
}

export interface FeatureRequest {
  readonly kind: 'feature';
  /** Feature name as typed (converted by the Naming Generator). */
  readonly feature: string;
  readonly state: FeatureState;
  /** Model fields, "name: Type" list. */
  readonly fields: string;
  readonly parts: FeatureParts;
  /**
   * Model generation for this feature (quick Scaffold Feature asks for it); saved as the project
   * setting when it differs. Omitted: the project's saved setting.
   */
  readonly modelGeneration?: ModelGeneration;
}

export interface ModelRequest {
  readonly kind: 'model';
  readonly name: string;
  readonly fields: string;
  /** Feature folder name, or '' for lib/shared/models. */
  readonly target: string;
}

export interface WidgetRequest {
  readonly kind: 'widget';
  readonly name: string;
  readonly widgetKind: WidgetKind;
  readonly fields: string;
  /** Feature folder name, or '' for lib/shared/widgets. */
  readonly target: string;
}

export interface PageRequest {
  readonly kind: 'page';
  readonly name: string;
  /** Feature folder name. */
  readonly target: string;
}

export type GeneratorRequest =
  | FeatureRequest
  | ModelRequest
  | WidgetRequest
  | PageRequest
  | DependencyRequest
  | RouteRequest
  | NetworkRequest
  | StorageRequest
  | TemplateRequest;

export type GeneratorProblem =
  | 'noConfig'
  | 'invalidName'
  | 'invalidFields'
  | 'listNeedsData'
  | 'pageNeedsModel'
  | 'widgetNeedsModel'
  | 'nothingSelected'
  | 'classNotFound'
  | 'notAPage'
  | 'alreadyConfigured'
  | 'invalidRoutePath'
  | 'templateError';

export interface GeneratorPreview {
  readonly projectId: string;
  readonly problems: readonly GeneratorProblem[];
  /** Details for invalidFields, e.g. the entries that could not be parsed. */
  readonly details: readonly string[];
  readonly featureExists: boolean;
  readonly changes: readonly PreviewChange[];
  readonly packages: readonly PackageStatus[];
  readonly manualSteps: readonly ManualStepId[];
  readonly codeGeneration: boolean;
  /** Code to paste by hand when an automatic edit is not possible. */
  readonly snippets: readonly string[];
}

/** Everything the dashboard needs to render. Plain JSON. */
export interface DashboardState {
  readonly version: string;
  readonly locale: Locale;
  readonly messages: Messages;
  readonly settings: ExtensionSettings;
  readonly capabilities: readonly Capability[];
  readonly projects: readonly ProjectSummary[];
  readonly activeProjectId?: string;
  readonly loading: boolean;
  /** True when the last architecture run of the active project can be undone. */
  readonly canUndo: boolean;
  /** False in VS Code Restricted Mode: generators are disabled, analysis still works. */
  readonly trusted: boolean;
}

export const DASHBOARD_DOCUMENTS = ['readme', 'changelog'] as const;
export type DashboardDocument = (typeof DASHBOARD_DOCUMENTS)[number];

/** Host → webview. */
export type HostMessage =
  | { readonly type: 'state'; readonly state: DashboardState }
  | { readonly type: 'navigate'; readonly section: SectionId; readonly tab?: GeneratorTab }
  | { readonly type: 'generator/preview'; readonly preview: GeneratorPreview }
  | { readonly type: 'generator/result'; readonly result: GenerationResult }
  | { readonly type: 'generator/classes'; readonly projectId: string; readonly classes: readonly ProjectClass[] }
  | { readonly type: 'analysis/report'; readonly projectId: string; readonly report: AnalysisReport }
  | { readonly type: 'templates/list'; readonly projectId: string; readonly templates: readonly TemplateInfo[] }
  | { readonly type: 'wizard/preview'; readonly preview: ArchitecturePreview }
  | { readonly type: 'wizard/result'; readonly result: ArchitectureResult }
  | { readonly type: 'wizard/undone'; readonly keptFiles: readonly string[] }
  | { readonly type: 'wizard/error'; readonly message: string }
  | { readonly type: 'wizard/idle' };

/** Webview → host. */
export type WebviewMessage =
  | { readonly type: 'ready' }
  | { readonly type: 'refresh' }
  | { readonly type: 'runCommand'; readonly command: CommandId }
  | { readonly type: 'selectProject'; readonly projectId: string }
  | { readonly type: 'updateSetting'; readonly update: SettingUpdate }
  | { readonly type: 'openDocument'; readonly document: DashboardDocument }
  | { readonly type: 'openVsCodeSettings' }
  | { readonly type: 'createFlutterProject' }
  | { readonly type: 'wizard/preview'; readonly projectId: string; readonly choices: ArchitectureChoices }
  | { readonly type: 'wizard/dryRun'; readonly projectId: string; readonly choices: ArchitectureChoices }
  | { readonly type: 'wizard/diff'; readonly projectId: string; readonly choices: ArchitectureChoices; readonly path: string }
  | {
      readonly type: 'wizard/apply';
      readonly projectId: string;
      readonly choices: ArchitectureChoices;
      readonly acceptedConflicts: readonly string[];
      readonly installPackages: boolean;
    }
  | { readonly type: 'wizard/undo'; readonly projectId: string }
  | { readonly type: 'generator/preview'; readonly projectId: string; readonly request: GeneratorRequest }
  | { readonly type: 'generator/classes'; readonly projectId: string }
  | { readonly type: 'analysis/run'; readonly projectId: string }
  | { readonly type: 'templates/list'; readonly projectId: string }
  | { readonly type: 'templates/import'; readonly projectId: string }
  | { readonly type: 'templates/create'; readonly projectId: string; readonly name: string; readonly description: string; readonly source: TemplateSource }
  | { readonly type: 'templates/export' | 'templates/delete' | 'templates/reveal'; readonly projectId: string; readonly id: string }
  | { readonly type: 'analysis/export'; readonly projectId: string }
  | { readonly type: 'openFile'; readonly projectId: string; readonly path: string; readonly line?: number }
  | { readonly type: 'generator/diff'; readonly projectId: string; readonly request: GeneratorRequest; readonly path: string }
  | {
      readonly type: 'generator/apply';
      readonly projectId: string;
      readonly request: GeneratorRequest;
      readonly acceptedConflicts: readonly string[];
      readonly installPackages: boolean;
    }
  | { readonly type: 'wizard/buildRunner'; readonly projectId: string };

const PAGE_KINDS: readonly PageKind[] = ['list', 'detail', 'form'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseParts(raw: unknown): FeatureParts | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const flags = ['model', 'data', 'state', 'widget', 'registerDependencies'] as const;
  if (!flags.every((f) => typeof raw[f] === 'boolean')) {
    return undefined;
  }
  const pages = raw['pages'];
  if (!Array.isArray(pages) || !pages.every((p) => (PAGE_KINDS as readonly unknown[]).includes(p))) {
    return undefined;
  }
  if (raw['registerRoutes'] !== undefined && typeof raw['registerRoutes'] !== 'boolean') {
    return undefined;
  }
  return {
    ...(raw['registerRoutes'] === true && { registerRoutes: true }),
    model: raw['model'] as boolean,
    data: raw['data'] as boolean,
    state: raw['state'] as boolean,
    widget: raw['widget'] as boolean,
    registerDependencies: raw['registerDependencies'] as boolean,
    pages: [...new Set(pages as PageKind[])],
  };
}

const MAX_TEXT = 2000;
const identifier = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z_]\w{0,99}$/.test(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_TEXT;

/** Validates a generator request coming from the webview. */
export function parseGeneratorRequest(raw: unknown): GeneratorRequest | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  switch (raw['kind']) {
    case 'feature': {
      const parts = parseParts(raw['parts']);
      const state = raw['state'];
      if (!parts || !text(raw['feature']) || !text(raw['fields']) || (state !== 'cubit' && state !== 'bloc' && state !== 'none')) {
        return undefined;
      }
      const modelGeneration = raw['modelGeneration'];
      if (modelGeneration !== undefined && !isOptionValue('modelGeneration', modelGeneration)) {
        return undefined;
      }
      return {
        kind: 'feature',
        feature: raw['feature'],
        state,
        fields: raw['fields'],
        parts,
        ...(modelGeneration !== undefined && { modelGeneration }),
      };
    }
    case 'model':
      return text(raw['name']) && text(raw['fields']) && text(raw['target'])
        ? { kind: 'model', name: raw['name'], fields: raw['fields'], target: raw['target'] }
        : undefined;
    case 'widget': {
      const widgetKind = raw['widgetKind'];
      if (widgetKind !== 'stateless' && widgetKind !== 'stateful' && widgetKind !== 'custom') {
        return undefined;
      }
      return text(raw['name']) && text(raw['fields']) && text(raw['target'])
        ? { kind: 'widget', name: raw['name'], widgetKind, fields: raw['fields'], target: raw['target'] }
        : undefined;
    }
    case 'page':
      return text(raw['name']) && text(raw['target']) ? { kind: 'page', name: raw['name'], target: raw['target'] } : undefined;
    case 'dependency': {
      const lifecycle = raw['lifecycle'];
      if (lifecycle !== 'lazySingleton' && lifecycle !== 'singleton' && lifecycle !== 'factory') {
        return undefined;
      }
      return identifier(raw['className']) ? { kind: 'dependency', className: raw['className'], lifecycle } : undefined;
    }
    case 'route':
      return identifier(raw['className']) && text(raw['routePath'])
        ? { kind: 'route', className: raw['className'], routePath: raw['routePath'] }
        : undefined;
    case 'network': {
      const client = raw['client'];
      return client === 'dio' || client === 'http' ? { kind: 'network', client } : undefined;
    }
    case 'template':
      return typeof raw['templateId'] === 'string' && /^[a-z0-9_]{1,100}$/.test(raw['templateId']) && text(raw['name'])
        ? { kind: 'template', templateId: raw['templateId'], name: raw['name'] }
        : undefined;
    case 'storage': {
      const storage = raw['storage'];
      return storage === 'shared_preferences' || storage === 'secure_storage' || storage === 'both'
        ? { kind: 'storage', storage }
        : undefined;
    }
    default:
      return undefined;
  }
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Validates a message coming from the webview. Anything malformed is rejected,
 * so the host never acts on unexpected input.
 */
export function parseWebviewMessage(raw: unknown): WebviewMessage | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const message = raw as Record<string, unknown>;
  switch (message['type']) {
    case 'ready':
    case 'refresh':
    case 'openVsCodeSettings':
    case 'createFlutterProject':
      return { type: message['type'] };
    case 'generator/preview': {
      const projectId = nonEmptyString(message['projectId']);
      const request = parseGeneratorRequest(message['request']);
      return projectId && request ? { type: 'generator/preview', projectId, request } : undefined;
    }
    case 'templates/create': {
      const projectId = nonEmptyString(message['projectId']);
      const name = message['name'];
      const description = message['description'];
      const source = message['source'];
      if (!projectId || typeof name !== 'string' || !name.trim() || name.length > 100 || typeof description !== 'string' || description.length > 1000) {
        return undefined;
      }
      return (TEMPLATE_SOURCES as readonly unknown[]).includes(source)
        ? { type: 'templates/create', projectId, name: name.trim(), description, source: source as TemplateSource }
        : undefined;
    }
    case 'templates/export':
    case 'templates/delete':
    case 'templates/reveal': {
      const projectId = nonEmptyString(message['projectId']);
      const id = message['id'];
      return projectId && typeof id === 'string' && /^[a-z0-9_]{1,100}$/.test(id) ? { type: message['type'], projectId, id } : undefined;
    }
    case 'templates/list':
    case 'templates/import':
    case 'generator/classes':
    case 'analysis/run':
    case 'analysis/export': {
      const projectId = nonEmptyString(message['projectId']);
      return projectId ? { type: message['type'], projectId } : undefined;
    }
    case 'openFile': {
      const projectId = nonEmptyString(message['projectId']);
      const path = nonEmptyString(message['path']);
      const line = message['line'];
      if (!projectId || !path || path.length > 500 || (line !== undefined && (typeof line !== 'number' || !Number.isInteger(line) || line < 1))) {
        return undefined;
      }
      return { type: 'openFile', projectId, path, ...(typeof line === 'number' && { line }) };
    }
    case 'generator/diff': {
      const projectId = nonEmptyString(message['projectId']);
      const request = parseGeneratorRequest(message['request']);
      const path = nonEmptyString(message['path']);
      return projectId && request && path ? { type: 'generator/diff', projectId, request, path } : undefined;
    }
    case 'generator/apply': {
      const projectId = nonEmptyString(message['projectId']);
      const request = parseGeneratorRequest(message['request']);
      const accepted = message['acceptedConflicts'];
      const install = message['installPackages'];
      if (!projectId || !request || typeof install !== 'boolean' || !Array.isArray(accepted)) {
        return undefined;
      }
      if (!accepted.every((p): p is string => typeof p === 'string')) {
        return undefined;
      }
      return { type: 'generator/apply', projectId, request, acceptedConflicts: accepted, installPackages: install };
    }
    case 'wizard/undo':
    case 'wizard/buildRunner': {
      const projectId = nonEmptyString(message['projectId']);
      return projectId ? { type: message['type'], projectId } : undefined;
    }
    case 'wizard/preview':
    case 'wizard/dryRun': {
      const projectId = nonEmptyString(message['projectId']);
      const choices = parseChoices(message['choices']);
      return projectId && choices ? { type: message['type'], projectId, choices } : undefined;
    }
    case 'wizard/diff': {
      const projectId = nonEmptyString(message['projectId']);
      const choices = parseChoices(message['choices']);
      const path = nonEmptyString(message['path']);
      return projectId && choices && path ? { type: 'wizard/diff', projectId, choices, path } : undefined;
    }
    case 'wizard/apply': {
      const projectId = nonEmptyString(message['projectId']);
      const choices = parseChoices(message['choices']);
      const accepted = message['acceptedConflicts'];
      const install = message['installPackages'];
      if (!projectId || !choices || typeof install !== 'boolean' || !Array.isArray(accepted)) {
        return undefined;
      }
      if (!accepted.every((p): p is string => typeof p === 'string')) {
        return undefined;
      }
      return { type: 'wizard/apply', projectId, choices, acceptedConflicts: accepted, installPackages: install };
    }
    case 'runCommand': {
      const command = message['command'];
      return isCommandId(command) ? { type: 'runCommand', command } : undefined;
    }
    case 'selectProject': {
      const projectId = message['projectId'];
      return typeof projectId === 'string' && projectId.length > 0 ? { type: 'selectProject', projectId } : undefined;
    }
    case 'updateSetting': {
      const update = parseSettingUpdate(message['update']);
      return update ? { type: 'updateSetting', update } : undefined;
    }
    case 'openDocument': {
      const document = message['document'];
      return (DASHBOARD_DOCUMENTS as readonly unknown[]).includes(document)
        ? { type: 'openDocument', document: document as DashboardDocument }
        : undefined;
    }
    default:
      return undefined;
  }
}

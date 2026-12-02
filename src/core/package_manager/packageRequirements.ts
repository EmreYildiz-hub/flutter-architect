import type { ArchitectureChoices } from '../config/architectureConfig';
import type { PubspecInfo } from '../flutter/pubspec';

export interface PackageRequirement {
  readonly name: string;
  readonly dev: boolean;
}

const BUILD_RUNNER: PackageRequirement = { name: 'build_runner', dev: true };

/**
 * Packages the chosen architecture needs. Versions are intentionally not
 * hard-coded: `flutter pub add` resolves the newest versions that are
 * compatible with each other and with the user's Flutter SDK, and writes caret
 * constraints (never `any`).
 */
export function requiredPackages(c: ArchitectureChoices): PackageRequirement[] {
  const list: PackageRequirement[] = [];
  const add = (name: string, dev = false) => list.push({ name, dev });

  if (c.stateManagement !== 'none') {
    add('flutter_bloc');
    add('equatable');
  }
  switch (c.dependencyInjection) {
    case 'get_it':
      add('get_it');
      break;
    case 'get_it_injectable':
      add('get_it');
      add('injectable');
      add('injectable_generator', true);
      break;
    case 'riverpod':
      add('flutter_riverpod');
      break;
    case 'provider':
      add('provider');
      break;
    case 'manual':
      break;
  }
  if (c.network === 'dio') {
    add('dio');
  } else if (c.network === 'http') {
    add('http');
  }
  if (c.routing === 'go_router') {
    add('go_router');
  } else if (c.routing === 'auto_route') {
    add('auto_route');
    add('auto_route_generator', true);
  }
  if (c.modelGeneration === 'json_serializable') {
    add('json_annotation');
    add('json_serializable', true);
  } else if (c.modelGeneration === 'freezed') {
    add('freezed_annotation');
    add('json_annotation');
    add('freezed', true);
    add('json_serializable', true);
  }
  if (c.storage === 'shared_preferences' || c.storage === 'both') {
    add('shared_preferences');
  }
  if (c.storage === 'secure_storage' || c.storage === 'both') {
    add('flutter_secure_storage');
  }
  if (list.some((p) => p.dev)) {
    list.push(BUILD_RUNNER);
  }
  return list;
}

export function needsCodeGeneration(c: ArchitectureChoices): boolean {
  return requiredPackages(c).some((p) => p.name === 'build_runner');
}

export interface PackageStatus extends PackageRequirement {
  /** True when the package is already declared in dependencies or dev_dependencies. */
  readonly installed: boolean;
}

export function packageStatus(
  required: readonly PackageRequirement[],
  pubspec: Pick<PubspecInfo, 'dependencies' | 'devDependencies'>,
): PackageStatus[] {
  return required.map((p) => ({
    ...p,
    installed: p.name in pubspec.dependencies || p.name in pubspec.devDependencies,
  }));
}

/** Arguments for a single `flutter pub add` call (one resolution for all packages). */
export function pubAddArguments(missing: readonly PackageRequirement[]): string[] {
  if (missing.length === 0) {
    return [];
  }
  return ['pub', 'add', ...missing.map((p) => (p.dev ? `dev:${p.name}` : p.name))];
}

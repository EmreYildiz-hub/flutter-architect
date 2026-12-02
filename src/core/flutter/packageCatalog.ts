import type { PubspecInfo } from './pubspec';

export const PACKAGE_CATEGORIES = [
  'stateManagement',
  'dependencyInjection',
  'routing',
  'network',
  'modelGeneration',
  'storage',
] as const;

export type PackageCategory = (typeof PACKAGE_CATEGORIES)[number];

/**
 * Packages Flutter Architect recognises. Some packages legitimately belong to
 * more than one category (Provider and Riverpod handle both state and DI).
 */
const KNOWN_PACKAGES: Readonly<Record<string, readonly PackageCategory[]>> = {
  bloc: ['stateManagement'],
  flutter_bloc: ['stateManagement'],
  hydrated_bloc: ['stateManagement'],
  provider: ['stateManagement', 'dependencyInjection'],
  riverpod: ['stateManagement', 'dependencyInjection'],
  flutter_riverpod: ['stateManagement', 'dependencyInjection'],
  hooks_riverpod: ['stateManagement', 'dependencyInjection'],
  get_it: ['dependencyInjection'],
  injectable: ['dependencyInjection'],
  injectable_generator: ['dependencyInjection'],
  go_router: ['routing'],
  auto_route: ['routing'],
  auto_route_generator: ['routing'],
  dio: ['network'],
  http: ['network'],
  retrofit: ['network'],
  json_annotation: ['modelGeneration'],
  json_serializable: ['modelGeneration'],
  freezed: ['modelGeneration'],
  freezed_annotation: ['modelGeneration'],
  shared_preferences: ['storage'],
  flutter_secure_storage: ['storage'],
  hive: ['storage'],
  hive_flutter: ['storage'],
  isar: ['storage'],
  sqflite: ['storage'],
  drift: ['storage'],
};

export type DetectedStack = Readonly<Record<PackageCategory, readonly string[]>>;

export function categoriesOf(packageName: string): readonly PackageCategory[] {
  return KNOWN_PACKAGES[packageName] ?? [];
}

/** Groups the project's recognised packages (regular and dev) by category. */
export function detectStack(pubspec: Pick<PubspecInfo, 'dependencies' | 'devDependencies'>): DetectedStack {
  const buckets: Record<PackageCategory, Set<string>> = {
    stateManagement: new Set(),
    dependencyInjection: new Set(),
    routing: new Set(),
    network: new Set(),
    modelGeneration: new Set(),
    storage: new Set(),
  };
  const names = [...Object.keys(pubspec.dependencies), ...Object.keys(pubspec.devDependencies)];
  for (const name of names) {
    for (const category of categoriesOf(name)) {
      buckets[category].add(name);
    }
  }
  const result = {} as Record<PackageCategory, readonly string[]>;
  for (const category of PACKAGE_CATEGORIES) {
    result[category] = [...buckets[category]].sort();
  }
  return result;
}

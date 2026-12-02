import * as assert from 'node:assert/strict';
import { DEFAULT_CHOICES, type ArchitectureChoices } from '../../src/core/config/architectureConfig';
import { parsePubspec } from '../../src/core/flutter/pubspec';
import {
  needsCodeGeneration,
  packageStatus,
  pubAddArguments,
  requiredPackages,
} from '../../src/core/package_manager/packageRequirements';

const names = (c: Partial<ArchitectureChoices>) => requiredPackages({ ...DEFAULT_CHOICES, ...c }).map((p) => (p.dev ? `dev:${p.name}` : p.name));

describe('package requirements', () => {
  it('lists packages for the default architecture', () => {
    assert.deepEqual(names({}), ['flutter_bloc', 'equatable', 'get_it', 'dio', 'go_router', 'shared_preferences']);
  });

  it('adds nothing for technologies that were not chosen', () => {
    assert.deepEqual(
      names({ stateManagement: 'none', dependencyInjection: 'manual', network: 'none', routing: 'none', storage: 'none' }),
      [],
    );
    assert.deepEqual(names({ network: 'custom', storage: 'custom', stateManagement: 'none', routing: 'none' }), ['get_it']);
  });

  it('treats injectable as an integration level of get_it', () => {
    assert.deepEqual(names({ dependencyInjection: 'get_it_injectable', stateManagement: 'none', network: 'none', routing: 'none', storage: 'none' }), [
      'get_it',
      'injectable',
      'dev:injectable_generator',
      'dev:build_runner',
    ]);
  });

  it('never adds a second DI system for Riverpod or Provider', () => {
    assert.equal(names({ dependencyInjection: 'riverpod' }).includes('get_it'), false);
    assert.equal(names({ dependencyInjection: 'provider' }).includes('get_it'), false);
  });

  it('adds build_runner exactly once for code generation', () => {
    const list = names({ dependencyInjection: 'get_it_injectable', routing: 'auto_route', modelGeneration: 'freezed' });
    assert.equal(list.filter((n) => n === 'dev:build_runner').length, 1);
    assert.ok(needsCodeGeneration({ ...DEFAULT_CHOICES, modelGeneration: 'json_serializable' }));
    assert.equal(needsCodeGeneration(DEFAULT_CHOICES), false);
  });

  it('skips packages that are already installed (in either section)', () => {
    const pubspec = parsePubspec('name: app\ndependencies:\n  dio: ^5.0.0\ndev_dependencies:\n  go_router: ^16.0.0\n');
    const status = packageStatus(requiredPackages(DEFAULT_CHOICES), pubspec);
    assert.deepEqual(status.filter((p) => p.installed).map((p) => p.name), ['dio', 'go_router']);
  });

  it('builds a single flutter pub add call without any versions', () => {
    assert.deepEqual(pubAddArguments([{ name: 'dio', dev: false }, { name: 'build_runner', dev: true }]), [
      'pub',
      'add',
      'dio',
      'dev:build_runner',
    ]);
    assert.deepEqual(pubAddArguments([]), []);
  });
});

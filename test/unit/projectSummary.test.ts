import * as assert from 'node:assert/strict';
import { compareProjects, projectLabel, summarizeProject, type ProjectSummary } from '../../src/core/flutter/projectSummary';

const base = { id: 'file:///w/app', label: 'app', folderName: 'app', hasLibFolder: true };

describe('summarizeProject', () => {
  it('summarises a Flutter project', () => {
    const summary = summarizeProject({
      ...base,
      pubspecContent: 'name: app\ndependencies:\n  flutter:\n    sdk: flutter\n  get_it: ^8.0.3\n',
    });
    assert.ok(summary);
    assert.equal(summary.name, 'app');
    assert.equal(summary.dependencyCount, 2);
    assert.deepEqual(summary.stack?.dependencyInjection, ['get_it']);
    assert.equal(summary.error, undefined);
  });

  it('skips Dart-only packages', () => {
    assert.equal(summarizeProject({ ...base, pubspecContent: 'name: pkg\n' }), undefined);
  });

  it('reports unreadable pubspecs instead of hiding them', () => {
    const summary = summarizeProject({ ...base, folderName: 'broken', pubspecContent: 'name: [x' });
    assert.ok(summary?.error);
    assert.equal(summary.name, 'broken');
  });
});

describe('projectLabel', () => {
  it('uses the folder name for a project at the workspace root', () => {
    assert.equal(projectLabel('shop', '/Users/a/shop', '/Users/a/shop', false), 'shop');
    assert.equal(projectLabel('shop', '/Users/a/shop/', '/Users/a/shop', false), 'shop');
  });

  it('returns a relative path for nested projects', () => {
    assert.equal(projectLabel('mono', '/w/mono', '/w/mono/apps/client', false), 'apps/client');
  });

  it('prefixes the folder name in multi-root workspaces', () => {
    assert.equal(projectLabel('mono', '/w/mono', '/w/mono/apps/client', true), 'mono/apps/client');
  });

  it('handles Windows drive URI paths case-insensitively', () => {
    assert.equal(projectLabel('mono', '/c:/Work/Mono', '/C:/work/mono/apps/client', false), 'apps/client');
  });

  it('does not treat sibling folders with a shared prefix as nested', () => {
    assert.equal(projectLabel('app', '/w/app', '/w/app2', false), 'app');
  });
});

describe('compareProjects', () => {
  it('orders shallow projects first, then alphabetically', () => {
    const make = (label: string): ProjectSummary => ({
      id: label,
      name: label,
      label,
      dependencyCount: 0,
      hasArchitectureConfig: false,
      hasLibFolder: true,
      features: [],
    });
    const sorted = [make('apps/b'), make('root'), make('apps/a')].sort(compareProjects).map((p) => p.label);
    assert.deepEqual(sorted, ['root', 'apps/a', 'apps/b']);
  });
});

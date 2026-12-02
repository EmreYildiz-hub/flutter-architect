import * as assert from 'node:assert/strict';
import {
  DEFAULT_CHOICES,
  diffChoices,
  evaluateRules,
  parseChoices,
  parseConfig,
  serializeConfig,
} from '../../src/core/config/architectureConfig';

describe('architecture config', () => {
  it('parses a valid document and fills missing keys with defaults', () => {
    const { config, issues } = parseConfig({ stateManagement: 'bloc', features: { orders: { stateManagement: 'cubit' } } });
    assert.deepEqual(issues, []);
    assert.equal(config?.stateManagement, 'bloc');
    assert.equal(config?.routing, DEFAULT_CHOICES.routing);
    assert.deepEqual(config?.features, { orders: { stateManagement: 'cubit' } });
  });

  it('reports invalid values instead of silently fixing them', () => {
    const { issues } = parseConfig({ routing: 'fluro', features: { x: { stateManagement: 'both' } } });
    assert.deepEqual(
      issues.map((i) => i.path),
      ['routing', 'features.x.stateManagement'],
    );
  });

  it('rejects unsupported schema versions and non-objects', () => {
    assert.equal(parseConfig({ $schemaVersion: 99 }).config, undefined);
    assert.equal(parseConfig([]).config, undefined);
    assert.equal(parseConfig(null).config, undefined);
  });

  it('serializes deterministically and preserves unknown keys', () => {
    const { config } = parseConfig({ network: 'http' });
    assert.ok(config);
    const json = JSON.parse(serializeConfig(config, { teamNote: 'keep me', network: 'dio' })) as Record<string, unknown>;
    assert.equal(json['teamNote'], 'keep me');
    assert.equal(json['network'], 'http');
    assert.equal(json['$schemaVersion'], 1);
    assert.equal('customFolders' in json, false);
  });

  it('round-trips through serialize and parse', () => {
    const { config } = parseConfig({ architecture: 'custom', customFolders: ['shared/widgets'] });
    assert.ok(config);
    const again = parseConfig(JSON.parse(serializeConfig(config)));
    assert.deepEqual(again.config, config);
  });

  it('validates choices coming from the UI', () => {
    assert.deepEqual(parseChoices({ ...DEFAULT_CHOICES }), DEFAULT_CHOICES);
    assert.equal(parseChoices({ ...DEFAULT_CHOICES, network: 'grpc' }), undefined);
    assert.equal(parseChoices({ ...DEFAULT_CHOICES, customFolders: ['../../etc'] }), undefined);
    assert.equal(parseChoices('cubit'), undefined);
  });

  it('applies compatibility rules', () => {
    assert.deepEqual(evaluateRules(DEFAULT_CHOICES), []);
    const ids = (c: Partial<typeof DEFAULT_CHOICES>) => evaluateRules({ ...DEFAULT_CHOICES, ...c }).map((r) => r.id);
    assert.deepEqual(ids({ dependencyInjection: 'riverpod' }), ['riverpodWithBloc']);
    assert.deepEqual(ids({ dependencyInjection: 'riverpod', stateManagement: 'none' }), []);
    assert.deepEqual(ids({ dependencyInjection: 'provider' }), ['providerWithBloc']);
    assert.deepEqual(ids({ routing: 'auto_route' }), ['codeGeneration']);
    const custom = evaluateRules({ ...DEFAULT_CHOICES, architecture: 'custom', customFolders: [] });
    assert.deepEqual(custom, [{ id: 'customArchitectureNoFolders', severity: 'error' }]);
  });

  it('lists changed choices', () => {
    assert.deepEqual(diffChoices(DEFAULT_CHOICES, { ...DEFAULT_CHOICES, routing: 'none' }), [
      { key: 'routing', from: 'go_router', to: 'none' },
    ]);
  });
});

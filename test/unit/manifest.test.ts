import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CommandIds } from '../../src/commands/commandIds';
import { CAPABILITIES } from '../../src/core/features/featureCatalog';

const root = join(__dirname, '..', '..', '..');
const readJson = (file: string) => JSON.parse(readFileSync(join(root, file), 'utf8')) as Record<string, unknown>;

interface Manifest {
  contributes: { commands: { command: string; title: string }[] };
}

describe('package.json manifest', () => {
  const manifest = readJson('package.json') as unknown as Manifest;
  const nlsEn = readJson('package.nls.json');
  const nlsTr = readJson('package.nls.tr.json');

  it('contributes exactly the commands defined in code', () => {
    const contributed = manifest.contributes.commands.map((c) => c.command).sort();
    assert.deepEqual(contributed, Object.values(CommandIds).sort());
  });

  it('has every %placeholder% in both nls files', () => {
    const text = readFileSync(join(root, 'package.json'), 'utf8');
    const keys = [...text.matchAll(/"%([\w.]+)%"/g)].map((m) => m[1] as string);
    assert.ok(keys.length > 0);
    for (const key of keys) {
      assert.ok(key in nlsEn, `missing in package.nls.json: ${key}`);
      assert.ok(key in nlsTr, `missing in package.nls.tr.json: ${key}`);
    }
    assert.deepEqual(Object.keys(nlsTr).sort(), Object.keys(nlsEn).sort());
  });

  it('declares one capability per user-facing command', () => {
    const commands = CAPABILITIES.map((c) => c.command);
    assert.equal(new Set(commands).size, commands.length);
    const userFacing = Object.values(CommandIds).filter((id) => id !== CommandIds.refreshProjects);
    assert.deepEqual([...commands].sort(), userFacing.sort());
  });
});

describe('free version', () => {
  it('ships every capability as free (no licence checks)', () => {
    assert.deepEqual([...new Set(CAPABILITIES.map((c) => c.tier))], ['free']);
  });

  it('declares Restricted Mode and virtual workspace support', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      capabilities: { untrustedWorkspaces: { supported: unknown }; virtualWorkspaces: { supported: unknown } };
    };
    assert.equal(manifest.capabilities.untrustedWorkspaces.supported, 'limited');
    assert.equal(manifest.capabilities.virtualWorkspaces.supported, false);
  });
});

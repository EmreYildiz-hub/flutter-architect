import * as assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { summarizeProject } from '../../src/core/flutter/projectSummary';
import { runFlutterCreate } from '../../src/services/newProjectService';

describe('New Flutter project (scenario 1)', function () {
  this.timeout(120000);
  let parent: string;

  before(() => {
    parent = mkdtempSync(join(tmpdir(), 'fa-new-'));
  });

  after(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  it('creates a Flutter project that Flutter Architect detects', async function () {
    let result;
    try {
      result = await runFlutterCreate(parent, 'fresh_app', 'com.example', { offline: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.skip(); // No Flutter SDK on this machine.
      }
      throw error;
    }
    assert.equal(result.exitCode, 0, result.stderr);
    const pubspec = join(parent, 'fresh_app', 'pubspec.yaml');
    assert.ok(existsSync(pubspec));
    const summary = summarizeProject({
      id: 'file:///fresh_app',
      label: 'fresh_app',
      folderName: 'fresh_app',
      pubspecContent: readFileSync(pubspec, 'utf8'),
      hasLibFolder: existsSync(join(parent, 'fresh_app', 'lib')),
    });
    assert.equal(summary?.name, 'fresh_app');
    assert.equal(summary?.hasLibFolder, true);
  });

  it('rejects invalid names before running anything', () => {
    assert.throws(() => runFlutterCreate(parent, 'Bad Name', 'com.example'));
    assert.throws(() => runFlutterCreate(parent, 'class', 'com.example'));
    assert.throws(() => runFlutterCreate(parent, 'ok_name', 'example'));
  });
});

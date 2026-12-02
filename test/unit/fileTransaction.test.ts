import * as assert from 'node:assert/strict';
import {
  applyPlan,
  CancelledError,
  planChanges,
  revertJournal,
  TransactionError,
  type FileOperation,
} from '../../src/core/filesystem/fileTransaction';
import { UnsafePathError } from '../../src/core/validation/pathValidation';
import { MemoryFileSystem } from './helpers/memoryFileSystem';

const ops: FileOperation[] = [
  { kind: 'file', path: 'lib/main.dart', content: 'new main' },
  { kind: 'file', path: 'lib/app/app.dart', content: 'app' },
  { kind: 'file', path: 'lib/same.dart', content: 'same' },
  { kind: 'directory', path: 'lib/features' },
];

describe('file transaction', () => {
  it('classifies new, unchanged and conflicting paths', async () => {
    const fs = new MemoryFileSystem({ 'lib/main.dart': 'old main', 'lib/same.dart': 'same' });
    const plan = await planChanges(fs, ops);
    assert.deepEqual(
      plan.changes.map((c) => [c.operation.path, c.status]),
      [
        ['lib/main.dart', 'conflict'],
        ['lib/app/app.dart', 'create'],
        ['lib/same.dart', 'unchanged'],
        ['lib/features', 'create'],
      ],
    );
    assert.equal(plan.changes[0]?.existingContent, 'old main');
  });

  it('never overwrites a file without explicit acceptance', async () => {
    const fs = new MemoryFileSystem({ 'lib/main.dart': 'old main' });
    const result = await applyPlan(fs, await planChanges(fs, ops), { acceptedConflicts: new Set() });
    assert.equal(fs.files.get('lib/main.dart'), 'old main');
    assert.ok(result.skipped.includes('lib/main.dart'));
    assert.equal(fs.files.get('lib/app/app.dart'), 'app');
    assert.ok(fs.directories.has('lib/features'));
  });

  it('overwrites accepted conflicts and can undo them', async () => {
    const fs = new MemoryFileSystem({ 'lib/main.dart': 'old main' });
    const result = await applyPlan(fs, await planChanges(fs, ops), { acceptedConflicts: new Set(['lib/main.dart']) });
    assert.equal(fs.files.get('lib/main.dart'), 'new main');
    const failures = await revertJournal(fs, result.journal);
    assert.deepEqual(failures, []);
    assert.equal(fs.files.get('lib/main.dart'), 'old main');
    assert.equal(fs.files.has('lib/app/app.dart'), false);
    assert.equal(fs.directories.has('lib/app'), false);
    assert.equal(fs.directories.has('lib/features'), false);
  });

  it('keeps files the user edited after generation when undoing', async () => {
    const fs = new MemoryFileSystem();
    const result = await applyPlan(fs, await planChanges(fs, ops), { acceptedConflicts: new Set() });
    fs.files.set('lib/app/app.dart', 'user edit');
    const failures = await revertJournal(fs, result.journal);
    assert.deepEqual(failures, [{ path: 'lib/app/app.dart', reason: 'modified_since' }]);
    assert.equal(fs.files.get('lib/app/app.dart'), 'user edit');
    assert.equal(fs.files.has('lib/main.dart'), false);
  });

  it('rolls back everything when a write fails midway', async () => {
    const fs = new MemoryFileSystem({ 'lib/main.dart': 'old main' });
    fs.failOnWrite = 'lib/same.dart';
    await assert.rejects(
      applyPlan(fs, await planChanges(fs, ops), { acceptedConflicts: new Set(['lib/main.dart']) }),
      (error: unknown) => error instanceof TransactionError && error.rolledBack && error.failedPath === 'lib/same.dart',
    );
    assert.equal(fs.files.get('lib/main.dart'), 'old main');
    assert.equal(fs.files.has('lib/app/app.dart'), false);
    assert.equal(fs.directories.has('lib/app'), false);
  });

  it('rolls back when the user cancels', async () => {
    const fs = new MemoryFileSystem();
    let calls = 0;
    await assert.rejects(
      applyPlan(fs, await planChanges(fs, ops), { acceptedConflicts: new Set(), isCancelled: () => ++calls > 2 }),
      CancelledError,
    );
    assert.equal(fs.files.size, 0);
    assert.equal(fs.directories.size, 0);
  });

  it('refuses to write when a file changed after the preview', async () => {
    const fs = new MemoryFileSystem({ 'lib/main.dart': 'old main' });
    const plan = await planChanges(fs, ops);
    fs.files.set('lib/main.dart', 'edited meanwhile');
    await assert.rejects(applyPlan(fs, plan, { acceptedConflicts: new Set(['lib/main.dart']) }), /changed after the preview/);
    assert.equal(fs.files.get('lib/main.dart'), 'edited meanwhile');
  });

  it('blocks the whole transaction when a path has the wrong type', async () => {
    const fs = new MemoryFileSystem({}, ['lib', 'lib/main.dart']);
    const plan = await planChanges(fs, ops);
    assert.equal(plan.changes[0]?.status, 'blocked');
    await assert.rejects(applyPlan(fs, plan, { acceptedConflicts: new Set() }), TransactionError);
    assert.equal(fs.files.size, 0);
  });

  it('rejects unsafe and duplicate paths before touching anything', async () => {
    const fs = new MemoryFileSystem();
    await assert.rejects(planChanges(fs, [{ kind: 'file', path: '../outside.dart', content: '' }]), UnsafePathError);
    await assert.rejects(planChanges(fs, [{ kind: 'file', path: '/etc/passwd', content: '' }]), UnsafePathError);
    await assert.rejects(
      planChanges(fs, [
        { kind: 'file', path: 'a.dart', content: '1' },
        { kind: 'file', path: 'a.dart', content: '2' },
      ]),
      /Duplicate/,
    );
  });
});

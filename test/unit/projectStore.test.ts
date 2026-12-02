import * as assert from 'node:assert/strict';
import type { ProjectSummary } from '../../src/core/flutter/projectSummary';
import { ProjectStore } from '../../src/core/flutter/projectStore';

const project = (id: string): ProjectSummary => ({
  id,
  name: id,
  label: id,
  dependencyCount: 0,
  hasArchitectureConfig: false,
  hasLibFolder: true,
  features: [],
});

describe('ProjectStore', () => {
  it('selects the first project when nothing is preferred', async () => {
    const store = new ProjectStore(async () => [project('a'), project('b')]);
    await store.refresh();
    assert.equal(store.activeId, 'a');
  });

  it('keeps the preferred project when it still exists', async () => {
    const store = new ProjectStore(async () => [project('a'), project('b')], 'b');
    await store.refresh();
    assert.equal(store.active?.id, 'b');
  });

  it('falls back when the preferred project disappeared', async () => {
    const store = new ProjectStore(async () => [project('a')], 'gone');
    await store.refresh();
    assert.equal(store.activeId, 'a');
  });

  it('ignores selection of unknown projects', async () => {
    const store = new ProjectStore(async () => [project('a')]);
    await store.refresh();
    assert.equal(store.select('evil'), false);
    assert.equal(store.activeId, 'a');
  });

  it('queues one follow-up load for refreshes made during a load', async () => {
    let calls = 0;
    const store = new ProjectStore(async () => {
      calls++;
      return [project(`p${calls}`)];
    });
    await Promise.all([store.refresh(), store.refresh(), store.refresh()]);
    assert.equal(calls, 2);
    assert.equal(store.projects[0]?.id, 'p2', 'later callers see a load that started after their call');
    await store.refresh();
    assert.equal(calls, 3);
  });

  it('notifies listeners and resets loading even when loading fails', async () => {
    const store = new ProjectStore(async () => {
      throw new Error('disk');
    });
    const loadingStates: boolean[] = [];
    const sub = store.onDidChange(() => loadingStates.push(store.loading));
    await assert.rejects(store.refresh(), /disk/);
    assert.deepEqual(loadingStates, [true, false]);
    sub.dispose();
  });
});

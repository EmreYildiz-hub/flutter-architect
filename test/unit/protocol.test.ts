import * as assert from 'node:assert/strict';
import { CommandIds } from '../../src/commands/commandIds';
import { DEFAULT_CHOICES } from '../../src/core/config/architectureConfig';
import { isWindowsCommandNotFound } from '../../src/utils/process';
import { parseSettingUpdate } from '../../src/settings/settingsModel';
import { parseGeneratorRequest, parseWebviewMessage } from '../../src/webview/protocol';

describe('parseWebviewMessage', () => {
  it('accepts well-formed messages', () => {
    assert.deepEqual(parseWebviewMessage({ type: 'ready' }), { type: 'ready' });
    assert.deepEqual(parseWebviewMessage({ type: 'refresh', extra: 1 }), { type: 'refresh' });
    assert.deepEqual(parseWebviewMessage({ type: 'runCommand', command: CommandIds.createCubit }), {
      type: 'runCommand',
      command: CommandIds.createCubit,
    });
    assert.deepEqual(parseWebviewMessage({ type: 'openDocument', document: 'readme' }), {
      type: 'openDocument',
      document: 'readme',
    });
    assert.deepEqual(parseWebviewMessage({ type: 'updateSetting', update: { key: 'language', value: 'tr' } }), {
      type: 'updateSetting',
      update: { key: 'language', value: 'tr' },
    });
  });

  it('rejects commands that the extension does not own', () => {
    assert.equal(parseWebviewMessage({ type: 'runCommand', command: 'workbench.action.files.delete' }), undefined);
  });

  it('rejects malformed input', () => {
    for (const raw of [
      null,
      undefined,
      'ready',
      42,
      {},
      { type: 'unknown' },
      { type: 'selectProject' },
      { type: 'selectProject', projectId: '' },
      { type: 'openDocument', document: '../../etc/passwd' },
      { type: 'updateSetting', update: { key: 'language', value: 'de' } },
    ]) {
      assert.equal(parseWebviewMessage(raw), undefined, JSON.stringify(raw));
    }
  });
});

describe('parseSettingUpdate', () => {
  it('validates keys and value types', () => {
    assert.deepEqual(parseSettingUpdate({ key: 'showStatusBarItem', value: false }), {
      key: 'showStatusBarItem',
      value: false,
    });
    assert.equal(parseSettingUpdate({ key: 'showStatusBarItem', value: 'false' }), undefined);
    assert.equal(parseSettingUpdate({ key: 'other', value: true }), undefined);
    assert.equal(parseSettingUpdate(null), undefined);
  });
});

describe('wizard messages', () => {
  const choices = { ...DEFAULT_CHOICES };

  it('accepts valid wizard requests', () => {
    assert.deepEqual(parseWebviewMessage({ type: 'wizard/preview', projectId: 'file:///p', choices }), {
      type: 'wizard/preview',
      projectId: 'file:///p',
      choices,
    });
    assert.ok(
      parseWebviewMessage({
        type: 'wizard/apply',
        projectId: 'file:///p',
        choices,
        acceptedConflicts: ['lib/main.dart'],
        installPackages: true,
      }),
    );
  });

  it('rejects malformed wizard requests', () => {
    for (const raw of [
      { type: 'wizard/preview', projectId: 'file:///p', choices: { ...choices, routing: 'x' } },
      { type: 'wizard/preview', choices },
      { type: 'wizard/apply', projectId: 'p', choices, acceptedConflicts: [1], installPackages: true },
      { type: 'wizard/apply', projectId: 'p', choices, acceptedConflicts: [], installPackages: 'yes' },
      { type: 'wizard/diff', projectId: 'p', choices },
      { type: 'wizard/undo' },
    ]) {
      assert.equal(parseWebviewMessage(raw), undefined, JSON.stringify(raw));
    }
  });
});

describe('generator requests', () => {
  const parts = { model: true, data: true, state: true, pages: ['list'], widget: true, registerDependencies: true };

  it('accepts valid requests', () => {
    assert.ok(parseGeneratorRequest({ kind: 'feature', feature: 'products', state: 'cubit', fields: 'id: int', parts }));
    assert.ok(parseGeneratorRequest({ kind: 'model', name: 'x', fields: '', target: '' }));
    assert.ok(parseGeneratorRequest({ kind: 'widget', name: 'x', widgetKind: 'custom', fields: '', target: 'products' }));
    assert.ok(parseGeneratorRequest({ kind: 'page', name: 'x', target: 'products' }));
  });

  it('rejects malformed requests', () => {
    for (const raw of [
      { kind: 'feature', feature: 'p', state: 'redux', fields: '', parts },
      { kind: 'feature', feature: 'p', state: 'cubit', fields: '', parts: { ...parts, pages: ['admin'] } },
      { kind: 'feature', feature: 'p', state: 'cubit', fields: '', parts: { ...parts, model: 'yes' } },
      { kind: 'feature', feature: 'x'.repeat(5000), state: 'cubit', fields: '', parts },
      { kind: 'widget', name: 'x', widgetKind: 'inherited', fields: '', target: '' },
      { kind: 'script', name: 'x' },
    ]) {
      assert.equal(parseGeneratorRequest(raw), undefined, JSON.stringify(raw).slice(0, 80));
    }
  });
});

describe('Windows command detection', () => {
  it('recognises cmd.exe "command not found" messages', () => {
    assert.equal(isWindowsCommandNotFound("'flutter.bat' is not recognized as an internal or external command,"), true);
    assert.equal(isWindowsCommandNotFound("'flutter.bat' iç ya da dış komut, çalıştırılabilir program ya da toplu iş dosyası olarak tanınmıyor."), true);
    assert.equal(isWindowsCommandNotFound('Because shop depends on dio …'), false);
  });
});

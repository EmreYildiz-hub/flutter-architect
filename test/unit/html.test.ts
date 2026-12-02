import * as assert from 'node:assert/strict';
import { buildDashboardHtml, createNonce } from '../../src/webview/html';

describe('buildDashboardHtml', () => {
  const html = buildDashboardHtml({
    cspSource: 'vscode-resource:',
    scriptUri: 'vscode-resource:/dist/webview/dashboard.js',
    styleUri: 'vscode-resource:/media/styles/dashboard.css',
    nonce: 'abc123',
    lang: 'tr',
    title: 'Flutter "Architect" <x>',
  });

  it('uses a strict CSP bound to the nonce', () => {
    assert.match(html, /default-src 'none'/);
    assert.match(html, /script-src 'nonce-abc123'/);
    assert.match(html, /<script nonce="abc123" src="vscode-resource:\/dist\/webview\/dashboard.js">/);
    assert.doesNotMatch(html, /unsafe-inline|unsafe-eval|https?:/);
  });

  it('escapes attribute and title values', () => {
    assert.match(html, /<title>Flutter &quot;Architect&quot; &lt;x&gt;<\/title>/);
    assert.match(html, /<html lang="tr">/);
  });

  it('creates unique nonces', () => {
    assert.notEqual(createNonce(), createNonce());
    assert.ok(createNonce().length >= 16);
  });
});

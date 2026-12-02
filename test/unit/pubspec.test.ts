import * as assert from 'node:assert/strict';
import { detectStack } from '../../src/core/flutter/packageCatalog';
import { parsePubspec, PubspecParseError } from '../../src/core/flutter/pubspec';

const FLUTTER_PUBSPEC = `
name: shop
description: A shop
version: 1.2.3+4
environment:
  sdk: ">=3.4.0 <4.0.0"
dependencies:
  flutter:
    sdk: flutter
  flutter_bloc: ^9.1.1
  provider:
  dio: { version: ^5.9.0 }
  local_pkg:
    path: ../local_pkg
  remote_pkg:
    git: https://example.com/remote.git
dev_dependencies:
  freezed: ^3.2.0
  flutter_test:
    sdk: flutter
`;

describe('parsePubspec', () => {
  it('parses a Flutter pubspec', () => {
    const info = parsePubspec(FLUTTER_PUBSPEC);
    assert.equal(info.name, 'shop');
    assert.equal(info.version, '1.2.3+4');
    assert.equal(info.dartSdk, '>=3.4.0 <4.0.0');
    assert.equal(info.isFlutterProject, true);
    assert.deepEqual(info.dependencies['flutter_bloc'], { source: 'hosted', version: '^9.1.1' });
    assert.deepEqual(info.dependencies['provider'], { source: 'hosted' });
    assert.deepEqual(info.dependencies['dio'], { source: 'hosted', version: '^5.9.0' });
    assert.deepEqual(info.dependencies['local_pkg'], { source: 'path' });
    assert.deepEqual(info.dependencies['remote_pkg'], { source: 'git' });
    assert.deepEqual(info.devDependencies['flutter_test'], { source: 'sdk', sdk: 'flutter' });
  });

  it('recognises pure Dart packages', () => {
    const info = parsePubspec('name: utils\nenvironment:\n  sdk: ^3.5.0\n');
    assert.equal(info.isFlutterProject, false);
    assert.deepEqual(info.dependencies, {});
  });

  it('rejects invalid YAML', () => {
    assert.throws(() => parsePubspec('name: [unclosed'), PubspecParseError);
  });

  it('rejects documents without a name', () => {
    assert.throws(() => parsePubspec('version: 1.0.0\n'), /name/);
  });

  it('rejects non-mapping documents', () => {
    assert.throws(() => parsePubspec('- a\n- b\n'), PubspecParseError);
    assert.throws(() => parsePubspec(''), PubspecParseError);
  });
});

describe('detectStack', () => {
  it('groups known packages by category, including dev dependencies', () => {
    const stack = detectStack(parsePubspec(FLUTTER_PUBSPEC));
    assert.deepEqual(stack.stateManagement, ['flutter_bloc', 'provider']);
    assert.deepEqual(stack.dependencyInjection, ['provider']);
    assert.deepEqual(stack.network, ['dio']);
    assert.deepEqual(stack.modelGeneration, ['freezed']);
    assert.deepEqual(stack.routing, []);
    assert.deepEqual(stack.storage, []);
  });
});

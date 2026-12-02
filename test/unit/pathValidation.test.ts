import * as assert from 'node:assert/strict';
import { checkRelativePath } from '../../src/core/validation/pathValidation';
import { checkPackageName, isValidOrganization } from '../../src/core/validation/dartNames';

describe('checkRelativePath', () => {
  it('accepts normal project paths', () => {
    for (const path of ['lib/main.dart', '.flutter_architect/config.json', 'lib/core/di/injection.dart']) {
      assert.equal(checkRelativePath(path), undefined, path);
    }
  });

  it('rejects traversal, absolute and platform-invalid paths', () => {
    const cases: [string, string][] = [
      ['', 'empty'],
      ['lib//a.dart', 'empty'],
      ['./lib/a.dart', 'empty'],
      ['../a.dart', 'traversal'],
      ['lib/../../a.dart', 'traversal'],
      ['/etc/passwd', 'absolute'],
      ['C:/Windows/a.dart', 'absolute'],
      ['\\\\server\\share', 'absolute'],
      ['lib\\a.dart', 'invalid_character'],
      ['lib/a?.dart', 'invalid_character'],
      ['lib/a\u0000.dart', 'invalid_character'],
      ['lib/con.dart', 'reserved_name'],
      ['lib/NUL', 'reserved_name'],
      ['lib/folder./a.dart', 'trailing_dot_or_space'],
    ];
    for (const [path, problem] of cases) {
      assert.equal(checkRelativePath(path), problem, path);
    }
  });
});

describe('Dart names', () => {
  it('validates package names', () => {
    assert.equal(checkPackageName('my_app'), undefined);
    assert.equal(checkPackageName(''), 'empty');
    assert.equal(checkPackageName('MyApp'), 'format');
    assert.equal(checkPackageName('1app'), 'format');
    assert.equal(checkPackageName('ürün'), 'format');
    assert.equal(checkPackageName('class'), 'reserved');
    assert.equal(checkPackageName('flutter'), 'flutter');
  });

  it('validates organizations', () => {
    assert.equal(isValidOrganization('com.example'), true);
    assert.equal(isValidOrganization('example'), false);
    assert.equal(isValidOrganization('com..example'), false);
  });
});

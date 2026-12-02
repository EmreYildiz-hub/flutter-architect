import * as assert from 'node:assert/strict';
import { en, type MessageKey } from '../../src/localization/en';
import { createTranslator, format, resolveLocale } from '../../src/localization/i18n';
import { tr } from '../../src/localization/tr';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('localization', () => {
  it('has the same keys in every language', () => {
    assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
  });

  it('keeps placeholders identical across languages', () => {
    for (const key of Object.keys(en) as MessageKey[]) {
      assert.deepEqual(placeholders(tr[key]), placeholders(en[key]), `placeholder mismatch in ${key}`);
    }
  });

  it('has no empty translations', () => {
    for (const [key, value] of Object.entries(tr)) {
      assert.ok(value.trim().length > 0, `empty translation: ${key}`);
    }
  });

  it('resolves the locale from setting and display language', () => {
    assert.equal(resolveLocale('auto', 'tr'), 'tr');
    assert.equal(resolveLocale('auto', 'tr-TR'), 'tr');
    assert.equal(resolveLocale('auto', 'en-us'), 'en');
    assert.equal(resolveLocale('auto', 'pt-br'), 'en');
    assert.equal(resolveLocale('en', 'tr'), 'en');
    assert.equal(resolveLocale('tr', 'de'), 'tr');
    assert.equal(resolveLocale('garbage', 'de'), 'en');
  });

  it('formats placeholders and leaves unknown ones untouched', () => {
    assert.equal(format('Hello {name}, {missing}', { name: 'Ada' }), 'Hello Ada, {missing}');
    assert.equal(format('No params'), 'No params');
  });

  it('translates with parameters', () => {
    const t = createTranslator('tr');
    assert.match(t('notice.planned', { feature: 'Cubit Oluştur' }), /“Cubit Oluştur”/);
  });
});

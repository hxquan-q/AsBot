import assert from 'node:assert/strict';
import test from 'node:test';

import { loadLocale, loadTs, locales } from './load-ts.mjs';

const catalog = (locale) =>
  loadTs(
    new URL(`../../src/i18n/locales/admin-nav/${locale}.ts`, import.meta.url),
  ).default;

function flatten(value, prefix = '', out = {}) {
  for (const [key, item] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (item && typeof item === 'object') flatten(item, path, out);
    else out[path] = item;
  }
  return out;
}

test('every admin navigation catalog has the same keys, all with text', () => {
  const baseline = Object.keys(flatten(catalog('en-US'))).sort();
  for (const locale of locales) {
    const entries = flatten(catalog(locale));
    assert.deepEqual(Object.keys(entries).sort(), baseline, locale);
    for (const [key, text] of Object.entries(entries))
      assert.ok(typeof text === 'string' && text.trim(), `${locale}: ${key}`);
  }
});

test('the main locale files mount the admin navigation catalogs', () => {
  for (const locale of locales)
    assert.deepEqual(loadLocale(locale).adminNav, catalog(locale), locale);
});

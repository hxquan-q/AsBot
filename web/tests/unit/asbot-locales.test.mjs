import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { loadLocale, loadTs, locales } from './load-ts.mjs';

const catalog = (locale) =>
  loadTs(new URL(`../../src/i18n/locales/asbot/${locale}.ts`, import.meta.url))
    .default;

function flatten(value, prefix = '', out = {}) {
  for (const [key, item] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (item && typeof item === 'object') flatten(item, path, out);
    else out[path] = item;
  }
  return out;
}

const catalogs = Object.fromEntries(
  locales.map((locale) => [locale, flatten(catalog(locale))]),
);

test('every asbot catalog has the same non-empty keys and is mounted', () => {
  const keys = Object.keys(catalogs['en-US']).sort();
  for (const locale of locales) {
    assert.deepEqual(Object.keys(catalogs[locale]).sort(), keys, locale);
    for (const [key, text] of Object.entries(catalogs[locale]))
      assert.ok(typeof text === 'string' && text.trim(), `${locale}: ${key}`);
    assert.deepEqual(loadLocale(locale).asbot, catalog(locale), locale);
  }
});

test('every asbot key the components use is defined', () => {
  const root = new URL('../../src/', import.meta.url);
  for (const file of fs.readdirSync(root, { recursive: true })) {
    if (!/\.tsx?$/.test(file)) continue;
    const text = fs.readFileSync(
      new URL(file.replaceAll('\\', '/'), root),
      'utf8',
    );
    for (const match of text.matchAll(/['"]asbot\.([A-Za-z][\w.]*\w)['"]/g))
      assert.ok(match[1] in catalogs['en-US'], `${file}: ${match[1]}`);
  }
});

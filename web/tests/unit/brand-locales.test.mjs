import assert from 'node:assert/strict';
import test from 'node:test';

import { loadLocale, loadTs, locales } from './load-ts.mjs';

const brand = loadTs(new URL('../../src/brand/i18n.ts', import.meta.url));

function flatten(value, prefix = '', out = {}) {
  for (const [key, item] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (item && typeof item === 'object') flatten(item, path, out);
    else out[path] = item;
  }
  return out;
}

const UPSTREAM = /LangBot|langbot\.app|github\.com\/langbot-app/;
const raw = Object.fromEntries(
  locales.map((locale) => [locale, flatten(loadLocale(locale))]),
);
const branded = Object.fromEntries(
  locales.map((locale) => [
    locale,
    flatten(brand.applyBrandCopy(locale, loadLocale(locale))),
  ]),
);
const lists = {
  product: brand.PRODUCT_KEYS,
  hidden: brand.HIDDEN_WITH_SPACE_KEYS,
  url: brand.URL_KEYS,
  rewritten: Object.keys(brand.REWRITTEN),
};

test('every key that mentions LangBot is classified exactly once', () => {
  const upstreamKeys = new Set();
  for (const locale of locales)
    for (const [key, text] of Object.entries(raw[locale]))
      if (typeof text === 'string' && UPSTREAM.test(text))
        upstreamKeys.add(key);
  const classified = Object.values(lists).flat();
  for (const key of upstreamKeys)
    assert.equal(
      classified.filter((item) => item === key).length,
      1,
      `classify ${key} as product, rewritten, hidden or url`,
    );
  // Stale entries point at keys upstream renamed or reworded.
  for (const key of classified)
    assert.ok(upstreamKeys.has(key), `${key} no longer mentions LangBot`);
});

test('product, rewritten and url keys show no upstream name or address', () => {
  for (const locale of locales) {
    for (const key of [...lists.product, ...lists.rewritten])
      if (key in raw[locale])
        assert.ok(!UPSTREAM.test(branded[locale][key]), `${locale}: ${key}`);
    for (const key of lists.url)
      if (key in raw[locale]) assert.equal(branded[locale][key], '', key);
  }
});

const placeholders = (text) =>
  [...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();

test('rewrites cover every language and keep the placeholders', () => {
  for (const [key, texts] of Object.entries(brand.REWRITTEN)) {
    assert.deepEqual(Object.keys(texts).sort(), [...locales].sort(), key);
    for (const locale of locales)
      assert.deepEqual(
        placeholders(texts[locale]),
        placeholders(raw[locale][key]),
        `${locale}: ${key}`,
      );
  }
});

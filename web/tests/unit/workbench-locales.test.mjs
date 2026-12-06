import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { loadLocale, loadTs, locales } from './load-ts.mjs';

const catalog = (locale) =>
  loadTs(
    new URL(`../../src/i18n/locales/workbench/${locale}.ts`, import.meta.url),
  ).default;

function flatten(value, prefix = '', out = {}) {
  for (const [key, item] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (item && typeof item === 'object') flatten(item, path, out);
    else out[path] = item;
  }
  return out;
}

const placeholders = (text) =>
  [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
const CJK = /[　-鿿＀-￯]/;
// Words Japanese writes exactly as Simplified Chinese does.
const SAME_IN_JA_AND_ZH = new Set(['保存', '停止', '更新', '通知']);

const catalogs = Object.fromEntries(
  locales.map((locale) => [locale, flatten(catalog(locale))]),
);

test('every workbench catalog has the same keys and placeholders', () => {
  const baseline = catalogs['en-US'];
  for (const locale of locales) {
    const entries = catalogs[locale];
    assert.deepEqual(
      Object.keys(entries).sort(),
      Object.keys(baseline).sort(),
      locale,
    );
    for (const [key, text] of Object.entries(entries)) {
      assert.ok(typeof text === 'string' && text.trim(), `${locale}: ${key}`);
      assert.deepEqual(
        placeholders(text),
        placeholders(baseline[key]),
        `${locale}: ${key}`,
      );
    }
  }
});

test('the main locale files mount the workbench catalogs', () => {
  for (const locale of locales)
    assert.deepEqual(loadLocale(locale).workbench, catalog(locale), locale);
});

test('English has no CJK text and Japanese does not reuse the Chinese text', () => {
  for (const [key, text] of Object.entries(catalogs['en-US']))
    assert.ok(!CJK.test(text), `en-US: ${key}`);
  for (const [key, text] of Object.entries(catalogs['ja-JP'])) {
    if (SAME_IN_JA_AND_ZH.has(text)) continue;
    assert.notEqual(text, catalogs['zh-Hans'][key], `ja-JP: ${key}`);
  }
});

// Keys the components build from values rather than write out.
const DYNAMIC_KEYS = [
  ...[
    'thinking',
    'working',
    'completed',
    'failed',
    'stopped',
    'interrupted',
  ].map((phase) => `turn.${phase}`),
  ...[
    'read',
    'list',
    'search',
    'fetch',
    'update',
    'create',
    'delete',
    'run',
    'post',
    'wait',
    'other',
  ].map((action) => `step.${action}`),
  ...['today', 'yesterday', 'last7Days', 'earlier'].map(
    (group) => `tasks.${group}`,
  ),
  ...['running', 'failed', 'stopped'].map((badge) => `tasks.status.${badge}`),
  ...['digital_employee', 'assistant'].map((kind) => `bots.kind.${kind}`),
  ...['rendered', 'raw'].map((mode) => `artifact.${mode}`),
  ...['daily', 'weekdays', 'weekly'].flatMap((frequency) => [
    `schedules.frequencies.${frequency}`,
    `schedules.every.${frequency}`,
  ]),
  ...['bot', 'instruction', 'instructionTooLong', 'time', 'weekdays'].map(
    (problem) => `schedules.problem.${problem}`,
  ),
  ...[
    'running',
    'completed',
    'failed',
    'skipped',
    'interrupted',
    'cancelled',
    'retry_scheduled',
  ].map((status) => `schedules.runStatuses.${status}`),
  ...['completed', 'failed'].map((status) => `notify.${status}`),
  'errors.runner',
  'errors.network',
  'errors.unknown',
  'errors.schedule_limit',
  'errors.schedule_not_found',
  'errors.artifact_not_found',
  'errors.invalid_action_spec',
  'errors.timeout',
];

test('every workbench key the components use is defined', () => {
  const used = new Set(DYNAMIC_KEYS);
  for (const dir of ['src/app/workbench', 'src/components/assistant-ui']) {
    const root = new URL(`../../${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(root, { recursive: true })) {
      if (!/\.tsx?$/.test(file)) continue;
      const text = fs.readFileSync(
        new URL(file.replaceAll('\\', '/'), root),
        'utf8',
      );
      for (const match of text.matchAll(
        /['"]workbench\.([A-Za-z][\w.]*\w)['"]/g,
      ))
        used.add(match[1]);
    }
  }
  for (const key of used) assert.ok(key in catalogs['en-US'], key);
});

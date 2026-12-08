import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTs } from './load-ts.mjs';

const {
  artifactKind,
  csvTable,
  fileTypeLabel,
  formatBytes,
  htmlPreviewDocument,
  MAX_TEXT_PREVIEW_BYTES,
  mergeArtifacts,
  parseCsv,
  previewInline,
  previewTooLarge,
  runArtifacts,
} = loadTs(new URL('../../src/app/workbench/artifacts.ts', import.meta.url));

const file = (id, runId, name = `${id}.csv`) => ({
  artifact_id: id,
  name,
  mime_type: 'text/csv',
  size: 10,
  run_id: runId,
  created_at: '2026-01-05T08:00:00Z',
});
const BOM = String.fromCharCode(0xfeff);
const ids = (artifacts) => artifacts.map((artifact) => artifact.artifact_id);

test('files preview by type and only some are read inline', () => {
  const kind = (name, mime_type) => artifactKind({ name, mime_type });
  assert.equal(kind('report.csv', 'text/csv'), 'csv');
  assert.equal(kind('report.csv', 'application/octet-stream'), 'csv');
  assert.equal(kind('chart.html', 'text/html; charset=utf-8'), 'html');
  assert.equal(kind('photo.png', 'image/png'), 'image');
  assert.equal(kind('logo.svg', 'image/svg+xml'), 'other');
  assert.equal(kind('summary.pdf', 'application/pdf'), 'pdf');
  assert.equal(kind('notes.md', 'text/markdown'), 'text');
  assert.equal(
    kind(
      'sheet.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ),
    'other',
  );
  assert.equal(previewInline('image'), true);
  assert.equal(previewInline('csv'), true);
  assert.equal(previewInline('html'), false);
  assert.equal(previewInline('other'), false);
});

test('text files over the preview limit only download', () => {
  const limit = MAX_TEXT_PREVIEW_BYTES;
  assert.equal(previewTooLarge({ size: limit }, 'csv'), false);
  assert.equal(previewTooLarge({ size: limit + 1 }, 'csv'), true);
  assert.equal(previewTooLarge({ size: limit + 1 }, 'text'), true);
  assert.equal(previewTooLarge({ size: limit + 1 }, 'html'), true);
  // Images and PDF are shown from an object URL, not read into the page.
  assert.equal(previewTooLarge({ size: limit + 1 }, 'image'), false);
  assert.equal(previewTooLarge({ size: limit + 1 }, 'pdf'), false);
});

test('type labels and sizes read the way the cards show them', () => {
  assert.equal(
    fileTypeLabel({ name: 'sheet.xlsx', mime_type: 'application/zip' }),
    'XLSX',
  );
  assert.equal(
    fileTypeLabel({ name: 'export', mime_type: 'text/csv; charset=utf-8' }),
    'CSV',
  );
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(3 * 1024 * 1024), '3.0 MB');
});

test('CSV records keep quoted commas, quotes and line breaks', () => {
  assert.deepEqual(
    parseCsv(BOM + 'name,qty\r\n"Bolt, M6",5\n"say ""hi""","a\nb"\n'),
    [
      ['name', 'qty'],
      ['Bolt, M6', '5'],
      ['say "hi"', 'a\nb'],
    ],
  );
  assert.deepEqual(parseCsv(''), []);
  assert.deepEqual(parseCsv('a,b'), [['a', 'b']]);
  assert.throws(() => parseCsv('a,"open\n'), /incomplete/);
});

test('the CSV table caps rows and columns and says so', () => {
  const lines = ['c1,c2,c3', '1,2,3', '4,5', '7,8,9', '10,11,12'];
  const table = csvTable(lines.join('\n'), 2, 2);
  assert.deepEqual(table.header, ['c1', 'c2']);
  assert.deepEqual(table.rows, [
    ['1', '2'],
    ['4', '5'],
  ]);
  assert.equal(table.rowCount, 4);
  assert.equal(table.columnCount, 3);
  assert.equal(table.truncated, true);

  const whole = csvTable('a,b\n1\n');
  assert.deepEqual(whole.rows, [['1', '']]);
  assert.equal(whole.truncated, false);
});

test('the HTML preview document allows no scripts', () => {
  const doc = htmlPreviewDocument('<p>Demo</p>');
  assert.match(doc, /<body><p>Demo<\/p><\/body>/);
  assert.match(doc, /default-src 'none'/);
  assert.doesNotMatch(doc, /script-src/);
  assert.match(doc, /<meta name="referrer" content="no-referrer">/);
  // The base styles come after the policy and before the file, at zero specificity.
  assert.ok(doc.indexOf('Content-Security-Policy') < doc.indexOf('<style>'));
  assert.ok(doc.indexOf('</style>') < doc.indexOf('<body>'));
  assert.match(doc, /<style>:where\(html\)/);
});

test('streamed files the list lacks go first, without duplicates', () => {
  const listed = [file('b', 'run-2'), file('a', 'run-1')];
  const streamed = [file('b', 'run-2'), file('c', 'run-3'), file('d', 'run-3')];
  assert.deepEqual(ids(mergeArtifacts(listed, streamed)), ['d', 'c', 'b', 'a']);
  assert.deepEqual(ids(mergeArtifacts(listed, [])), ['b', 'a']);
});

test('a reply shows the files of its own run, oldest first', () => {
  const listed = [file('c', 'run-2'), file('b', 'run-1'), file('a', 'run-1')];
  assert.deepEqual(ids(runArtifacts(listed, [], 'run-1')), ['a', 'b']);
  assert.deepEqual(
    ids(
      runArtifacts(listed, [file('b', 'run-1'), file('d', 'run-1')], 'run-1'),
    ),
    ['a', 'b', 'd'],
  );
  // A turn without a run id only has what it streamed.
  assert.deepEqual(ids(runArtifacts(listed, [file('e', 'run-9')], undefined)), [
    'e',
  ]);
});

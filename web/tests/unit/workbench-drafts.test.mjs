import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { loadTs } from './load-ts.mjs';

const { draftFromResult } = loadTs(
  new URL('../../src/app/workbench/drafts.ts', import.meta.url),
);

// Line 4 of the recorded run: the `create_iqc_draft` tool result.
const fixture = readFileSync(
  new URL(
    '../../../tests/fixtures/workbench/agent_run.ndjson',
    import.meta.url,
  ),
  'utf8',
).split('\n');
const recorded = JSON.parse(fixture[3]).data.data;

const mcpText = (object) => ({
  value: [{ type: 'text', text: JSON.stringify(object) }],
});

test('the recorded draft result becomes a draft link', () => {
  assert.equal(recorded.tool_name, 'create_iqc_draft');
  assert.deepEqual(draftFromResult(recorded.result), {
    draftNo: 'IQC-RN-DEMO-0001',
    status: 'submitted',
    formUrl: 'https://mes.example.com/#/iqc/IQC-RN-DEMO-0001',
  });
});

test('a plain object result with form_url also counts', () => {
  assert.deepEqual(
    draftFromResult({ form_url: 'http://mes.example.com/draft/7' }),
    {
      draftNo: undefined,
      status: undefined,
      formUrl: 'http://mes.example.com/draft/7',
    },
  );
});

test('only absolute http and https addresses make a draft link', () => {
  for (const form_url of [
    'javascript:alert(1)',
    'data:text/html,<p>x</p>',
    '/#/iqc/IQC-RN-DEMO-0001',
    'mes.example.com/draft/7',
    '',
    42,
  ])
    assert.equal(
      draftFromResult(mcpText({ draft_no: 'D-1', form_url })),
      null,
      String(form_url),
    );
});

test('results without form_url stay plain tool results', () => {
  assert.equal(draftFromResult(null), null);
  assert.equal(draftFromResult('done'), null);
  assert.equal(draftFromResult(mcpText({ rows: 3 })), null);
  assert.equal(
    draftFromResult({ value: [{ type: 'text', text: 'Created the draft.' }] }),
    null,
  );
});

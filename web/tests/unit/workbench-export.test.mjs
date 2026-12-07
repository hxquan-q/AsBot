import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTs } from './load-ts.mjs';

const source = (path) => new URL(`../../src/app/${path}.ts`, import.meta.url);
const { closeFences, exportFileName } = loadTs(source('workbench/export'), {
  './api': {},
  './artifacts': loadTs(source('workbench/artifacts')),
  './turns': loadTs(source('workbench/turns'), {
    '@/app/home/agents/components/debug-execution': loadTs(
      source('home/agents/components/debug-execution'),
    ),
  }),
});

test('a code block left open is closed with its own fence', () => {
  assert.equal(
    closeFences('text\n```sql\nselect 1'),
    'text\n```sql\nselect 1\n```',
  );
  assert.equal(closeFences('~~~~\ncode'), '~~~~\ncode\n~~~~');
});

test('closed code blocks and inline backticks stay as they are', () => {
  const closed = '```\na\n```\n\n  ~~~\nb\n  ~~~  ';
  assert.equal(closeFences(closed), closed);
  assert.equal(closeFences('use `code` here'), 'use `code` here');
});

test('only a fence of the same character, as long or longer, closes a block', () => {
  assert.equal(closeFences('````\n```\n~~~~'), '````\n```\n~~~~\n````');
  assert.equal(closeFences('```\n```js'), '```\n```js\n```');
  assert.equal(closeFences('```\n`````'), '```\n`````');
});

test('the file name is the title on one line without unsafe characters', () => {
  assert.equal(exportFileName('月报: 3/4 "草稿"'), '月报_ 3_4 _草稿_.md');
  assert.equal(
    exportFileName('first line\nsecond\tline'),
    'first line second line.md',
  );
  assert.equal(exportFileName('notes. . '), 'notes.md');
  assert.equal(exportFileName('...'), 'task.md');
});

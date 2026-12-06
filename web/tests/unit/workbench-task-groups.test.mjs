import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTs } from './load-ts.mjs';

const source = (path) => new URL(`../../src/app/${path}.ts`, import.meta.url);
const { groupTasks, taskBadge } = loadTs(source('workbench/task-groups'));
const { toolAction } = loadTs(source('workbench/tool-taxonomy'));
const { summarizeTurn, elapsedLabel, formatValue, stepError } = loadTs(
  source('workbench/turn-summary'),
);
const { mergeTurn } = loadTs(source('workbench/turns'), {
  '@/app/home/agents/components/debug-execution': loadTs(
    source('home/agents/components/debug-execution'),
  ),
});

// Local times, so the day boundaries hold in any time zone.
const at = (day, hour) => new Date(2026, 0, day, hour).toISOString();
const task = (uuid, updatedAt) => ({ uuid, updated_at: updatedAt });

test('tasks group by the local day of their last update, newest first', () => {
  const now = new Date(2026, 0, 10, 15);
  const groups = groupTasks(
    [
      task('demo-older', at(1, 9)),
      task('demo-today-early', at(10, 0)),
      task('demo-yesterday', at(9, 23)),
      task('demo-today-late', at(10, 14)),
      task('demo-six-days', at(4, 0)),
      task('demo-seven-days', at(3, 23)),
    ],
    now,
  );
  assert.deepEqual(
    groups.map((group) => [group.key, group.tasks.map((item) => item.uuid)]),
    [
      ['today', ['demo-today-late', 'demo-today-early']],
      ['yesterday', ['demo-yesterday']],
      ['last7Days', ['demo-six-days']],
      ['earlier', ['demo-seven-days', 'demo-older']],
    ],
  );
  // Empty groups are left out.
  assert.deepEqual(
    groupTasks([task('demo-today', at(10, 1))], now).map((group) => group.key),
    ['today'],
  );
  assert.deepEqual(groupTasks([], now), []);
});

test('a row badge follows the latest run, or this tab following a run', () => {
  assert.equal(taskBadge(null, true), 'running');
  assert.equal(taskBadge('completed', true), 'running');
  assert.equal(taskBadge('running', false), 'running');
  assert.equal(taskBadge('failed', false), 'failed');
  assert.equal(taskBadge('cancelled', false), 'stopped');
  assert.equal(taskBadge('completed', false), null);
  assert.equal(taskBadge(null, false), null);
  assert.equal(taskBadge(undefined, false), null);
});

test('a tool name maps to the action its first word names', () => {
  assert.equal(toolAction('get_receipt_notice'), 'read');
  assert.equal(toolAction('getDemoOrder'), 'read');
  assert.equal(toolAction('create_iqc_draft'), 'create');
  assert.equal(toolAction('query_demo_orders'), 'search');
  assert.equal(toolAction('mcp__demo_mes__list_orders'), 'list');
  assert.equal(toolAction('mcp.demo_mes.update_order'), 'update');
  assert.equal(toolAction('export_box_files'), 'other');
  assert.equal(toolAction(''), 'other');
});

const RUN = 'run-demo-0001';
const result = (sequence, type, data, at) => ({
  kind: 'result',
  data: { type, data, sequence, timestamp: null, run_id: RUN, usage: null },
  at,
});
const started = (sequence, at) =>
  result(
    sequence,
    'tool.call.started',
    {
      tool_call_id: 'call-demo-1',
      tool_name: 'get_receipt_notice',
      parameters: { notice_no: 'RN-DEMO-0001' },
    },
    at,
  );
const completed = (sequence, at, error = null) =>
  result(
    sequence,
    'tool.call.completed',
    {
      tool_call_id: 'call-demo-1',
      tool_name: 'get_receipt_notice',
      result: { value: [{ type: 'text', text: '{"qty":500}' }] },
      error,
    },
    at,
  );

test('the status line phase and time come from the merged turn', () => {
  const sentAt = 1_000_000;
  const turn = (frames) => mergeTurn({ text: '演示', sent_at: sentAt, frames });

  let summary = summarizeTurn(turn([]), true, sentAt + 2_000);
  assert.equal(summary.phase, 'thinking');
  assert.equal(summary.elapsed, 2_000);

  summary = summarizeTurn(
    turn([started(1, sentAt + 500)]),
    true,
    sentAt + 12_000,
  );
  assert.equal(summary.phase, 'working');
  assert.equal(summary.elapsed, 12_000);
  assert.equal(summary.current.name, 'get_receipt_notice');

  const done = turn([
    started(1, sentAt + 500),
    completed(2, sentAt + 1_500),
    { kind: 'completed', data: { run_id: RUN }, at: sentAt + 41_000 },
  ]);
  summary = summarizeTurn(done, true, sentAt + 99_000);
  assert.equal(summary.phase, 'completed');
  assert.equal(summary.elapsed, 41_000);
  assert.equal(summary.current, undefined);
  assert.deepEqual(
    [done.tools[0].startedAt, done.tools[0].endedAt],
    [sentAt + 500, sentAt + 1_500],
  );

  const stopped = turn([
    { kind: 'error', code: 'cancelled', msg: 'the run was cancelled' },
  ]);
  assert.equal(summarizeTurn(stopped, true, sentAt).phase, 'stopped');
  const failed = turn([
    { kind: 'error', code: 'runner.llm_error', msg: 'failed' },
  ]);
  assert.equal(summarizeTurn(failed, true, sentAt).phase, 'failed');
  // A turn with no terminal frame that nothing follows was interrupted.
  assert.equal(
    summarizeTurn(turn([started(1)]), false, sentAt).phase,
    'interrupted',
  );
});

test('elapsed labels and tool values read as plain text', () => {
  assert.equal(elapsedLabel(400), '0s');
  assert.equal(elapsedLabel(12_400), '12s');
  assert.equal(elapsedLabel(184_000), '3m 4s');

  // The MCP wrapper comes off and JSON text is indented.
  assert.equal(
    formatValue({ value: [{ type: 'text', text: '{"qty":500}' }] }),
    '{\n  "qty": 500\n}',
  );
  assert.equal(formatValue('RN-DEMO-0001'), 'RN-DEMO-0001');
  assert.equal(formatValue(null), '');

  const failedStep = mergeTurn({
    text: '演示',
    frames: [started(1), completed(2, undefined, 'notice not found')],
  }).tools[0];
  assert.equal(failedStep.status, 'failed');
  assert.equal(stepError(failedStep), 'notice not found');
  const okStep = mergeTurn({
    text: '演示',
    frames: [started(1), completed(2)],
  }).tools[0];
  assert.equal(stepError(okStep), '');
});

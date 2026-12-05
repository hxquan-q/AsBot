import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTs } from './load-ts.mjs';

const source = (path) => new URL(`../../src/app/${path}.ts`, import.meta.url);
const { mergeTurn } = loadTs(source('workbench/turns'), {
  '@/app/home/agents/components/debug-execution': loadTs(
    source('home/agents/components/debug-execution'),
  ),
});

const RUN = 'run-demo-0001';
const result = (sequence, type, data) => ({
  kind: 'result',
  data: { type, data, sequence, timestamp: null, run_id: RUN, usage: null },
});
// Deltas carry the cumulative text so far, as the workbench stream sends them.
const delta = (sequence, msgSequence, content) =>
  result(sequence, 'message.delta', {
    chunk: {
      role: 'assistant',
      all_content: null,
      content,
      msg_sequence: msgSequence,
      provider_specific_fields: null,
    },
  });

const liveFrames = [
  delta(1, 1, '先查一下'),
  delta(2, 2, '先查一下演示单据。'),
  result(3, 'tool.call.started', {
    tool_call_id: 'call-demo-1',
    tool_name: 'get_demo_order',
    parameters: { order_no: 'demo-0001' },
  }),
  result(4, 'tool.call.completed', {
    tool_call_id: 'call-demo-1',
    tool_name: 'get_demo_order',
    result: { value: [{ type: 'text', text: '{"qty": 3}' }] },
    error: null,
  }),
  // The cumulative chunk after a tool call repeats the text before it.
  delta(5, 1, '先查一下演示单据。演示'),
  delta(6, 2, '先查一下演示单据。演示单据 demo-0001 共 3 件。'),
  result(7, 'message.completed', {
    message: { role: 'assistant', content: '演示单据 demo-0001 共 3 件。' },
    file_ids: [],
  }),
  result(8, 'run.completed', { finish_reason: 'stop' }),
  { kind: 'completed', data: { run_id: RUN } },
];

// History may keep only the last delta of each message.
const historyFrames = liveFrames.filter(
  (frame, index) =>
    frame.data?.type !== 'message.delta' ||
    liveFrames[index + 1]?.data?.type !== 'message.delta',
);

test('merging live frames one by one ends where merging the history frames does', () => {
  assert.equal(historyFrames.length, liveFrames.length - 2);
  let turn = { text: '演示单据有几件？', frames: [] };
  let merged;
  for (const frame of liveFrames) {
    turn = { ...turn, frames: [...turn.frames, frame] };
    merged = mergeTurn(turn);
  }
  const history = {
    event_id: 'wb:demo-task:demo-event',
    text: '演示单据有几件？',
    created_at: '2026-01-01T00:00:00Z',
    frames: historyFrames,
  };
  assert.deepEqual(merged, mergeTurn(history));
  assert.equal(
    merged.reply,
    '先查一下演示单据。\n\n演示单据 demo-0001 共 3 件。',
  );
  assert.deepEqual(
    merged.steps.map((step) => [step.kind, step.status]),
    [
      ['message', undefined],
      ['tool', 'completed'],
      ['message', undefined],
    ],
  );
  assert.deepEqual(merged.steps[1].parameters, { order_no: 'demo-0001' });
  assert.deepEqual(merged.state, { status: 'completed', run_id: RUN });
});

test('a turn without a terminal frame is running and shows the text so far', () => {
  const merged = mergeTurn({ text: '演示', frames: liveFrames.slice(0, 3) });
  assert.deepEqual(merged.state, { status: 'running' });
  assert.equal(merged.reply, '先查一下演示单据。');
  assert.equal(merged.steps.at(-1).status, 'running');
  assert.deepEqual(mergeTurn({ text: '演示', frames: [] }), {
    reply: '',
    steps: [],
    state: { status: 'running' },
  });
});

test('a cancelled run keeps its partial text and ends with the cancelled code', () => {
  const merged = mergeTurn({
    text: '演示',
    frames: [
      delta(1, 1, '这是一段'),
      delta(2, 2, '这是一段演示文字'),
      { kind: 'error', code: 'cancelled', msg: 'the run was cancelled' },
    ],
  });
  assert.equal(merged.reply, '这是一段演示文字');
  assert.deepEqual(merged.state, {
    status: 'error',
    code: 'cancelled',
    msg: 'the run was cancelled',
  });
});

test('a failed run ends with the runner code and no reply', () => {
  const merged = mergeTurn({
    text: '演示',
    frames: [
      result(1, 'run.failed', { code: 'runner.llm_error', retryable: true }),
      {
        kind: 'error',
        code: 'runner.llm_error',
        msg: 'Agent runner execution failed.',
      },
    ],
  });
  assert.equal(merged.reply, '');
  assert.deepEqual(merged.steps, []);
  assert.equal(merged.state.status, 'error');
  assert.equal(merged.state.code, 'runner.llm_error');
});

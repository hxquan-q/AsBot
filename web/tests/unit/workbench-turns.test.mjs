import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  // A turn sent from this tab knows when it was sent; history has `created_at`.
  let turn = {
    text: '演示单据有几件？',
    sent_at: Date.parse('2026-01-01T00:00:00Z'),
    frames: [],
  };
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
    tools: [],
    state: { status: 'running' },
    startedAt: undefined,
    endedAt: undefined,
    runId: undefined,
    artifacts: [],
  });
  // A running turn knows its run from the first frame that names it.
  assert.equal(
    mergeTurn({ text: '演示', frames: liveFrames.slice(0, 1) }).runId,
    RUN,
  );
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

// Recorded runs the backend tests share; each line is one stream frame.
const fixture = (name) =>
  readFileSync(
    new URL(
      `../../../tests/fixtures/workbench/${name}.ndjson`,
      import.meta.url,
    ),
    'utf8',
  )
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));

test('a recorded agent run merges into two tool steps and the final reply', () => {
  const merged = mergeTurn({
    text: '处理 RN-DEMO-0001',
    frames: fixture('agent_run'),
  });
  assert.equal(merged.state.status, 'completed');
  assert.deepEqual(
    merged.tools.map((tool) => [tool.name, tool.status]),
    [
      ['get_receipt_notice', 'completed'],
      ['create_iqc_draft', 'completed'],
    ],
  );
  assert.ok(merged.reply.startsWith('收料通知 **RN-DEMO-0001** 已到货待检'));
  assert.deepEqual(merged.artifacts, []);
});

test('recorded stopped and failed runs end with their error codes', () => {
  const stopped = mergeTurn({ text: '演示', frames: fixture('cancelled_run') });
  assert.equal(stopped.state.code, 'cancelled');
  assert.equal(stopped.reply, '好的，这是一段用来演示停止的较长');
  const failed = mergeTurn({ text: '演示', frames: fixture('failed_run') });
  assert.equal(failed.state.code, 'runner.llm_error');
  assert.equal(failed.reply, '');
  assert.deepEqual(failed.tools, []);
});

test('artifact frames are collected and an idle frame is not part of a turn', () => {
  const merged = mergeTurn({ text: '导出', frames: fixture('artifact_run') });
  assert.equal(merged.state.status, 'completed');
  assert.deepEqual(
    merged.artifacts.map((artifact) => [artifact.name, artifact.mime_type]),
    [['demo-inspection.csv', 'text/csv']],
  );
  const idle = fixture('idle_stream');
  assert.deepEqual(idle, [{ kind: 'idle' }]);
  assert.deepEqual(
    mergeTurn({ text: '演示', frames: [...liveFrames.slice(0, 2), ...idle] }),
    mergeTurn({ text: '演示', frames: liveFrames.slice(0, 2) }),
  );
});

test('a reply that stops inside a table row leaves that row out', () => {
  const table =
    '| 单据 | 数量 |\n| --- | --- |\n| RN-DEMO-0001 | 500 |\n| RN-DEMO-0002 | 3';
  const stopped = mergeTurn({
    text: '演示',
    frames: [
      delta(1, 1, table),
      { kind: 'error', code: 'cancelled', msg: 'the run was cancelled' },
    ],
  });
  assert.equal(
    stopped.reply,
    '| 单据 | 数量 |\n| --- | --- |\n| RN-DEMO-0001 | 500 |',
  );
  // A running reply hides the half row too; a completed one is shown as sent.
  assert.equal(
    mergeTurn({ text: '演示', frames: [delta(1, 1, table)] }).reply,
    stopped.reply,
  );
  const completed = mergeTurn({
    text: '演示',
    frames: [delta(1, 1, table), { kind: 'completed', data: { run_id: RUN } }],
  });
  assert.equal(completed.reply, table);
});

test('a reply that stops before the table separator leaves the header out', () => {
  const stoppedAt = (text) =>
    mergeTurn({
      text: '演示',
      frames: [
        delta(1, 1, text),
        { kind: 'error', code: 'cancelled', msg: 'the run was cancelled' },
      ],
    }).reply;
  const intro = '演示工单如下：\n\n';
  assert.equal(stoppedAt(`${intro}| 工单 | 数量 |`), '演示工单如下：');
  assert.equal(
    stoppedAt(`${intro}| 工单 | 数量 |\n| --- | -`),
    '演示工单如下：',
  );
  // A separator with fewer cells than the header is not a table yet.
  assert.equal(
    stoppedAt(`${intro}| 工单 | 零件 | 数量 |\n| --- | --- |`),
    '演示工单如下：',
  );
  assert.equal(
    stoppedAt(`${intro}| 工单 | 数量 |\n| :--- | ---: |`),
    `${intro}| 工单 | 数量 |\n| :--- | ---: |`,
  );
});

test('a step still open when the run ends is shown as not finished', () => {
  const started = result(1, 'tool.call.started', {
    tool_call_id: 'call_demo_0',
    tool_name: 'export_box_files',
    parameters: { paths: ['/workspace/demo-report.html'] },
  });
  const statusAfter = (end) =>
    mergeTurn({ text: '演示', frames: [started, ...end] }).tools.map(
      (tool) => tool.status,
    );
  assert.deepEqual(statusAfter([]), ['running']);
  assert.deepEqual(
    statusAfter([
      { kind: 'error', code: 'runner.tool_error', msg: 'demo tool error' },
    ]),
    ['failed'],
  );
  assert.deepEqual(
    statusAfter([{ kind: 'completed', data: { run_id: RUN } }]),
    ['failed'],
  );
});

const { replyParts } = loadTs(source('workbench/runtime'), {
  '@/app/home/agents/components/debug-execution': loadTs(
    source('home/agents/components/debug-execution'),
  ),
});

test('a reply becomes its text and tool calls in the order the run produced them', () => {
  const view = mergeTurn({ text: '演示单据有几件？', frames: liveFrames });
  assert.deepEqual(replyParts(view), [
    { type: 'text', text: '先查一下演示单据。' },
    {
      type: 'tool-call',
      toolCallId: 'call-demo-1',
      toolName: 'get_demo_order',
      args: { order_no: 'demo-0001' },
      argsText: '{\n  "order_no": "demo-0001"\n}',
      result: { value: [{ type: 'text', text: '{"qty": 3}' }] },
    },
    { type: 'text', text: '演示单据 demo-0001 共 3 件。' },
  ]);
});

test('reasoning, a failed call and a call the run left open keep their place', () => {
  const sentAt = 1_000_000;
  const view = mergeTurn({
    text: '演示',
    sent_at: sentAt,
    frames: [
      result(1, 'message.delta', {
        chunk: {
          role: 'assistant',
          all_content: null,
          content: '',
          msg_sequence: 0,
          provider_specific_fields: { reasoning_content: '先确认演示单号' },
        },
      }),
      {
        ...result(2, 'tool.call.started', {
          tool_call_id: 'call-demo-1',
          tool_name: 'mcp__demo_mes__get_demo_order',
          parameters: {},
        }),
        at: sentAt + 500,
      },
      {
        ...result(3, 'tool.call.completed', {
          tool_call_id: 'call-demo-1',
          tool_name: 'mcp__demo_mes__get_demo_order',
          result: null,
          error: 'demo order not found',
        }),
        at: sentAt + 1_500,
      },
      result(4, 'tool.call.started', {
        tool_call_id: 'call-demo-2',
        tool_name: 'list_demo_orders',
        parameters: 'today',
      }),
      { kind: 'error', code: 'cancelled', msg: 'the run was cancelled' },
    ],
  });
  assert.deepEqual(replyParts(view), [
    { type: 'reasoning', text: '先确认演示单号' },
    {
      type: 'tool-call',
      toolCallId: 'call-demo-1',
      toolName: 'mcp__demo_mes__get_demo_order',
      args: {},
      argsText: '',
      isError: true,
      result: 'demo order not found',
      timing: { startedAt: sentAt + 500, completedAt: sentAt + 1_500 },
    },
    // Left open by the stopped run: no result, so it takes the reply's status.
    {
      type: 'tool-call',
      toolCallId: 'call-demo-2',
      toolName: 'list_demo_orders',
      argsText: 'today',
    },
  ]);
  // A run that failed instead counts the open call as failed.
  const failed = mergeTurn({
    text: '演示',
    frames: [
      result(1, 'tool.call.started', {
        tool_call_id: 'call-demo-2',
        tool_name: 'list_demo_orders',
        parameters: { day: 'today' },
      }),
      { kind: 'error', code: 'runner.tool_error', msg: 'demo tool error' },
    ],
  });
  assert.equal(replyParts(failed)[0].isError, true);
  assert.equal(replyParts(failed)[0].result, undefined);
});

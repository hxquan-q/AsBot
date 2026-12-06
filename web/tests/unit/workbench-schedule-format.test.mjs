import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTs } from './load-ts.mjs';

const {
  MAX_INSTRUCTION,
  defaultScheduleForm,
  formFromSchedule,
  formatRunTime,
  frequencyText,
  runTone,
  scheduleProblem,
  schedulePayload,
  timingProblem,
  weekdayList,
  weekdayName,
} = loadTs(
  new URL('../../src/app/workbench/schedule-format.ts', import.meta.url),
);

const form = (patch = {}) => ({
  ...defaultScheduleForm('bot-demo-1'),
  instruction: 'Summarize the demo inspection results',
  ...patch,
});
// A stand-in for i18next's `t` that shows the key and its values.
const t = (key, values) => `${key} ${JSON.stringify(values)}`;

test('the payload sends weekdays only for weekly schedules, sorted once', () => {
  assert.deepEqual(schedulePayload(form({ time: '07:30' })), {
    frequency: 'daily',
    time: '07:30',
  });
  assert.deepEqual(
    schedulePayload(form({ frequency: 'weekdays', weekdays: [3] })),
    { frequency: 'weekdays', time: '09:00' },
  );
  assert.deepEqual(
    schedulePayload(form({ frequency: 'weekly', weekdays: [5, 1, 5] })),
    { frequency: 'weekly', time: '09:00', weekdays: [1, 5] },
  );
});

test('an existing schedule fills the editor', () => {
  const schedule = {
    bot_uuid: 'bot-demo-2',
    instruction: 'Count yesterday’s demo records',
    schedule: { frequency: 'weekly', time: '18:05', weekdays: [2, 4] },
  };
  assert.deepEqual(formFromSchedule(schedule), {
    botUuid: 'bot-demo-2',
    instruction: 'Count yesterday’s demo records',
    frequency: 'weekly',
    time: '18:05',
    weekdays: [2, 4],
  });
  // The server lists all days of a daily schedule; the editor keeps Monday.
  assert.deepEqual(
    formFromSchedule({
      ...schedule,
      schedule: { frequency: 'daily', time: '06:00', weekdays: [1, 2, 3] },
    }).weekdays,
    [1],
  );
});

test('the form names its first problem', () => {
  assert.equal(scheduleProblem(form()), null);
  assert.equal(scheduleProblem(form({ botUuid: '' })), 'bot');
  assert.equal(scheduleProblem(form({ instruction: '   ' })), 'instruction');
  assert.equal(
    scheduleProblem(form({ instruction: 'x'.repeat(MAX_INSTRUCTION + 1) })),
    'instructionTooLong',
  );
  assert.equal(
    scheduleProblem(form({ instruction: ` ${'x'.repeat(MAX_INSTRUCTION)} ` })),
    null,
  );
  for (const time of ['', '9:00', '24:00', '12:60', '12:00:00'])
    assert.equal(timingProblem(form({ time })), 'time', time);
  assert.equal(timingProblem(form({ time: '23:59' })), null);
  assert.equal(
    timingProblem(form({ frequency: 'weekly', weekdays: [] })),
    'weekdays',
  );
  assert.equal(timingProblem(form({ frequency: 'daily', weekdays: [] })), null);
});

test('weekdays are named Monday (1) to Sunday (7) in order', () => {
  assert.equal(weekdayName('en-US', 1), 'Mon');
  assert.equal(weekdayName('en-US', 7), 'Sun');
  assert.equal(weekdayList('en-US', [5, 1, 3, 1]), 'Mon, Wed, Fri');
  assert.equal(weekdayList('zh-Hans', [3, 1]), '周一、周三');
});

test('the frequency text picks the key for the frequency', () => {
  assert.equal(
    frequencyText(t, 'en-US', { frequency: 'daily', time: '08:00' }),
    'workbench.schedules.every.daily {"time":"08:00"}',
  );
  assert.equal(
    frequencyText(t, 'en-US', { frequency: 'weekdays', time: '08:00' }),
    'workbench.schedules.every.weekdays {"time":"08:00"}',
  );
  assert.equal(
    frequencyText(t, 'en-US', {
      frequency: 'weekly',
      time: '08:00',
      weekdays: [6, 2],
    }),
    'workbench.schedules.every.weekly {"days":"Tue, Sat","time":"08:00"}',
  );
});

test('run times show in the schedule time zone', () => {
  const iso = '2026-01-05T01:30:00Z';
  const shanghai = formatRunTime(iso, 'en-US', 'Asia/Shanghai');
  assert.match(shanghai, /Jan 5/);
  assert.match(shanghai, /09:30/);
  const utc = formatRunTime(iso, 'en-US', 'UTC');
  assert.match(utc, /01:30/);
  // An unknown zone falls back to the browser's own instead of throwing.
  assert.equal(
    formatRunTime(iso, 'en-US', 'Demo/Nowhere'),
    formatRunTime(iso, 'en-US'),
  );
});

test('run statuses map to badge tones', () => {
  assert.equal(runTone('completed'), 'green');
  assert.equal(runTone('failed'), 'red');
  assert.equal(runTone('interrupted'), 'red');
  assert.equal(runTone('running'), 'blue');
  assert.equal(runTone('skipped'), 'orange');
  assert.equal(runTone('retry_scheduled'), 'orange');
  assert.equal(runTone('cancelled'), 'gray');
  assert.equal(runTone('something_new'), 'gray');
});

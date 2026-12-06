import type { TFunction } from 'i18next';
import type { ScheduleSpec, WorkbenchSchedule } from './api';

export type Frequency = ScheduleSpec['frequency'];
export const FREQUENCIES: Frequency[] = ['daily', 'weekdays', 'weekly'];
/** Monday (1) to Sunday (7), the server's numbering. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
/** The server keeps an instruction of up to this many characters after trimming. */
export const MAX_INSTRUCTION = 8000;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** What the schedule editor holds. */
export interface ScheduleForm {
  botUuid: string;
  instruction: string;
  frequency: Frequency;
  time: string;
  /** Only sent for weekly schedules. */
  weekdays: number[];
}

export function defaultScheduleForm(botUuid = ''): ScheduleForm {
  return {
    botUuid,
    instruction: '',
    frequency: 'daily',
    time: '09:00',
    weekdays: [1],
  };
}

/** The editor's values for an existing schedule. */
export function formFromSchedule(schedule: WorkbenchSchedule): ScheduleForm {
  const { frequency, time, weekdays } = schedule.schedule;
  return {
    botUuid: schedule.bot_uuid,
    instruction: schedule.instruction,
    frequency,
    time,
    // The server lists the days of every frequency; only weekly ones are chosen.
    weekdays: frequency === 'weekly' && weekdays?.length ? weekdays : [1],
  };
}

/** The `schedule` object the server takes. */
export function schedulePayload(
  form: Pick<ScheduleForm, 'frequency' | 'time' | 'weekdays'>,
): ScheduleSpec {
  return form.frequency === 'weekly'
    ? {
        frequency: 'weekly',
        time: form.time,
        weekdays: [...new Set(form.weekdays)].sort((a, b) => a - b),
      }
    : { frequency: form.frequency, time: form.time };
}

export type ScheduleProblem =
  'bot' | 'instruction' | 'instructionTooLong' | 'time' | 'weekdays';

/** What keeps the timing from being previewed or saved, if anything. */
export function timingProblem(
  form: Pick<ScheduleForm, 'frequency' | 'time' | 'weekdays'>,
): ScheduleProblem | null {
  if (!TIME_PATTERN.test(form.time)) return 'time';
  if (form.frequency === 'weekly' && !form.weekdays.length) return 'weekdays';
  return null;
}

/** What keeps the form from being saved, if anything. */
export function scheduleProblem(form: ScheduleForm): ScheduleProblem | null {
  if (!form.botUuid) return 'bot';
  const instruction = form.instruction.trim();
  if (!instruction) return 'instruction';
  if (instruction.length > MAX_INSTRUCTION) return 'instructionTooLong';
  return timingProblem(form);
}

/** "Mon", "周一": the short name of a weekday numbered 1 (Monday) to 7. */
export function weekdayName(locale: string, day: number): string {
  // 1 January 2024 was a Monday.
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2024, 0, day)));
}

/** "Mon, Wed", "周一、周三": the chosen weekdays in order. */
export function weekdayList(locale: string, days: readonly number[]): string {
  const names = [...new Set(days)]
    .sort((a, b) => a - b)
    .map((day) => weekdayName(locale, day));
  // Conjunction lists keep separators where unit lists drop them ("周一周三").
  return new Intl.ListFormat(locale, {
    style: 'narrow',
    type: 'conjunction',
  }).format(names);
}

/** "Every weekday at 09:00", "每周一、周三 09:00": when a schedule fires. */
export function frequencyText(
  t: TFunction,
  locale: string,
  spec: ScheduleSpec,
): string {
  if (spec.frequency === 'weekly')
    return t('workbench.schedules.every.weekly', {
      days: weekdayList(locale, spec.weekdays ?? []),
      time: spec.time,
    });
  return t(`workbench.schedules.every.${spec.frequency}`, { time: spec.time });
}

/**
 * A UTC time from the server, shown in the schedule's time zone, or the
 * browser's when this browser does not know that zone.
 */
export function formatRunTime(
  iso: string,
  locale: string,
  timeZone?: string,
): string {
  const date = new Date(iso);
  const options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  };
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(
      date,
    );
  } catch {
    // RangeError for an IANA zone missing from this browser's time zone data.
    return new Intl.DateTimeFormat(locale, options).format(date);
  }
}

export type BadgeTone = 'blue' | 'green' | 'orange' | 'red' | 'gray';

/** Run statuses of the scheduler; an unknown one shows gray. */
export function runTone(status: string): BadgeTone {
  switch (status) {
    case 'completed':
      return 'green';
    case 'failed':
    case 'interrupted':
      return 'red';
    case 'running':
      return 'blue';
    case 'retry_scheduled':
    case 'skipped':
    case 'misfired':
      return 'orange';
    default:
      return 'gray';
  }
}

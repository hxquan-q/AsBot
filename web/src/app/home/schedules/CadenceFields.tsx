import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { backendClient } from '@/app/infra/http';
import {
  WEEKDAY_ORDER,
  cadencePayload,
  formatDateTime,
  previewForDisplay,
  type Cadence,
  type Frequency,
} from './helpers';
import { Choice, Field, TimezonePicker } from './parts';

const FREQUENCIES: Frequency[] = [
  'daily',
  'weekly',
  'interval',
  'once',
  'cron',
];
const ON =
  'data-[state=on]:border-primary/50 data-[state=on]:bg-accent data-[state=on]:text-accent-foreground';

/**
 * "When" for a schedule, shared by the schedules page and the workflow
 * canvas's schedule start so both read and write cadence the same way.
 */
export default function CadenceFields({
  value,
  onChange,
  timezone = 'picker',
  narrow = false,
  idPrefix = 'schedule',
  preview: toPreview = cadencePayload,
  disabled = false,
}: {
  value: Cadence;
  onChange: (patch: Partial<Cadence>) => void;
  /** `picker` edits `value.timezone`; a string is shown as a fixed hint. */
  timezone?: 'picker' | { hint: string };
  /** Single-column layout for side panels. */
  narrow?: boolean;
  idPrefix?: string;
  /** Request body for the preview; null skips it. */
  preview?: (value: Cadence) => Record<string, unknown> | null;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const body = useMemo(() => {
    const payload = toPreview(value);
    return payload ? JSON.stringify(payload) : null;
  }, [toPreview, value]);

  const id = (name: string) => `${idPrefix}-${name}`;

  return (
    <div className="grid gap-4">
      <ToggleGroup
        type="single"
        variant="outline"
        value={value.frequency}
        disabled={disabled}
        onValueChange={(next) =>
          next && onChange({ frequency: next as Frequency })
        }
        className="flex w-full flex-wrap"
        aria-label={t('schedules.frequency')}
      >
        {FREQUENCIES.map((item) => (
          <ToggleGroupItem
            key={item}
            value={item}
            className={cn('flex-1', narrow ? 'px-1.5 text-xs' : 'px-3', ON)}
          >
            {t(`schedules.frequencies.${item}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      {value.frequency === 'weekly' && (
        <Field label={t('schedules.onDays')}>
          <ToggleGroup
            type="multiple"
            variant="outline"
            disabled={disabled}
            value={value.weekdays.map(String)}
            onValueChange={(values) =>
              onChange({
                weekdays: WEEKDAY_ORDER.filter((day) =>
                  values.includes(String(day)),
                ),
              })
            }
            className="flex w-full"
            aria-label={t('schedules.onDays')}
          >
            {WEEKDAY_ORDER.map((day) => (
              <ToggleGroupItem
                key={day}
                value={String(day)}
                className={cn('flex-1', narrow && 'px-0 text-xs', ON)}
              >
                {t(`schedules.weekdayShort.${day}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
      )}

      <div className={cn('grid gap-4', !narrow && 'sm:grid-cols-2')}>
        {(value.frequency === 'daily' || value.frequency === 'weekly') && (
          <Field label={t('schedules.atTime')} htmlFor={id('time')}>
            <Input
              id={id('time')}
              type="time"
              disabled={disabled}
              value={value.time}
              onChange={(event) => onChange({ time: event.target.value })}
            />
          </Field>
        )}
        {value.frequency === 'interval' && (
          <Field label={t('schedules.every')}>
            <div className="flex gap-2">
              <Input
                type="number"
                min={1}
                disabled={disabled}
                aria-label={t('schedules.every')}
                value={value.interval_value}
                onChange={(event) =>
                  onChange({ interval_value: event.target.value })
                }
              />
              <Choice
                className="w-28 shrink-0"
                label={t('schedules.unit')}
                disabled={disabled}
                value={value.interval_unit}
                onChange={(unit) =>
                  onChange({ interval_unit: unit as Cadence['interval_unit'] })
                }
                options={[
                  { value: 'minutes', label: t('schedules.units.minutes') },
                  { value: 'hours', label: t('schedules.units.hours') },
                ]}
              />
            </div>
          </Field>
        )}
        {value.frequency === 'once' && (
          <Field label={t('schedules.runAt')} htmlFor={id('run-at')}>
            <Input
              id={id('run-at')}
              type="datetime-local"
              disabled={disabled}
              value={value.run_at}
              onChange={(event) => onChange({ run_at: event.target.value })}
            />
          </Field>
        )}
        {value.frequency === 'cron' && (
          <Field
            label={t('schedules.cron')}
            htmlFor={id('cron')}
            hint={t('schedules.cronHint')}
          >
            <Input
              id={id('cron')}
              className="font-mono"
              disabled={disabled}
              value={value.cron_expression}
              placeholder="0 9 * * 1-5"
              onChange={(event) =>
                onChange({ cron_expression: event.target.value })
              }
            />
          </Field>
        )}
        {timezone === 'picker' && (
          <Field label={t('schedules.timezone')}>
            <TimezonePicker
              value={value.timezone}
              disabled={disabled}
              onChange={(zone) => onChange({ timezone: zone })}
            />
          </Field>
        )}
      </div>

      {body && (
        <CadencePreview key={body} body={body} timezone={value.timezone} />
      )}
    </div>
  );
}

function CadencePreview({
  body,
  timezone,
}: {
  body: string;
  timezone: string;
}) {
  const { t } = useTranslation();
  const [result, setResult] = useState<
    ReturnType<typeof previewForDisplay> | 'loading' | 'invalid' | 'failed'
  >('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      backendClient
        .previewSchedule({ ...JSON.parse(body), count: 3 })
        .then((preview) => {
          if (active) setResult(previewForDisplay(preview));
        })
        .catch((error) => {
          if (active)
            setResult(error?.httpStatus === 400 ? 'invalid' : 'failed');
        });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [body, attempt]);

  return (
    <div
      className="rounded-lg border bg-muted/20 p-3"
      data-testid="schedule-preview"
    >
      <div className="mb-1.5 text-xs font-medium text-muted-foreground">
        {t('schedules.preview')}
      </div>
      {typeof result === 'object' && result.warning && (
        <div className="mb-2 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
          <AlertTriangle className="size-3.5" />
          {result.warning}
        </div>
      )}
      {result === 'failed' ? (
        <div className="flex items-center gap-2 text-sm">
          <span role="alert">
            {t('adminNav.list.sourceUnavailable', {
              source: t('schedules.preview'),
            })}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setResult('loading');
              setAttempt((n) => n + 1);
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : typeof result === 'object' && result.nextRuns.length ? (
        <ul className="grid gap-1 text-sm tabular-nums">
          {result.nextRuns.map((run) => (
            <li key={run}>{formatDateTime(run, timezone)}</li>
          ))}
        </ul>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {t(
            result === 'loading'
              ? 'common.loading'
              : result === 'invalid'
                ? 'schedules.previewInvalid'
                : 'schedules.noPreview',
          )}
        </p>
      )}
    </div>
  );
}

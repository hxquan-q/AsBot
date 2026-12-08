// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/ScheduleEditor.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE);
// and from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/scheduled-tasks/ScheduledTaskEditorPage.tsx
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot: a dialog instead of a page, holding the digital employee
// (fixed once created), the instruction and the timing; the timing is one of
// three frequencies (every day, every weekday, chosen weekdays) at an HH:MM
// time instead of cron presets, hour/minute selects or custom cron; the next
// three firings and the time zone come from the server's preview a moment
// after the timing changes; a note says scheduled runs carry no MES identity;
// server errors show in the dialog; the editor page's SOP, memory, model,
// notification and run-now sections are dropped; texts are translated.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { InfoIcon, Loader2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  createSchedule,
  previewSchedule,
  updateSchedule,
  type ScheduleSpec,
  type WorkbenchSchedule,
} from '../api';
import { useWorkbench } from '../context';
import { failureText } from '../errors';
import {
  FREQUENCIES,
  MAX_INSTRUCTION,
  WEEKDAYS,
  defaultScheduleForm,
  formFromSchedule,
  formatRunTime,
  scheduleProblem,
  schedulePayload,
  timingProblem,
  weekdayName,
  type Frequency,
  type ScheduleForm,
} from '../schedule-format';

/** How long the timing rests before the preview is asked for. */
const PREVIEW_DELAY = 400;

/** What the editor opens on: an existing schedule, or a new one for a bot. */
export type EditorTarget =
  { schedule: WorkbenchSchedule } | { schedule?: undefined; botUuid?: string };

type Preview =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; runs: string[]; timezone: string }
  | { status: 'failed'; error: unknown };

/** The server's next firings for the timing, asked for once it rests. */
function useSchedulePreview(form: ScheduleForm): Preview {
  // A string, so the request only goes out when the timing itself changes.
  const key = timingProblem(form) ? '' : JSON.stringify(schedulePayload(form));
  const [result, setResult] = useState<{ key: string; preview: Preview }>({
    key: '',
    preview: { status: 'idle' },
  });
  useEffect(() => {
    if (!key) return;
    let current = true;
    const timer = window.setTimeout(() => {
      previewSchedule(JSON.parse(key) as ScheduleSpec).then(
        (data) => {
          if (current)
            setResult({
              key,
              preview: {
                status: 'ready',
                runs: data.next_runs,
                timezone: data.timezone,
              },
            });
        },
        (error: unknown) => {
          if (current) setResult({ key, preview: { status: 'failed', error } });
        },
      );
    }, PREVIEW_DELAY);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [key]);
  if (!key) return { status: 'idle' };
  return result.key === key ? result.preview : { status: 'loading' };
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function PreviewBox({ preview }: { preview: Preview }) {
  const { t, i18n } = useTranslation();
  return (
    <div
      data-testid="workbench-schedule-preview"
      data-status={preview.status}
      aria-live="polite"
      className="border-border bg-muted/40 grid gap-2 rounded-xl border px-3 py-2.5 text-sm"
    >
      <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <span className="font-medium">{t('workbench.schedules.nextRuns')}</span>
        {preview.status === 'ready' ? (
          <span data-testid="workbench-schedule-timezone">
            {t('workbench.schedules.timezone', { zone: preview.timezone })}
          </span>
        ) : null}
      </div>
      {preview.status === 'idle' ? (
        <p className="text-muted-foreground text-xs">
          {t('workbench.schedules.previewIdle')}
        </p>
      ) : null}
      {preview.status === 'loading' ? (
        <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
          <Loader2Icon
            className="size-3.5 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
          {t('workbench.schedules.previewLoading')}
        </p>
      ) : null}
      {preview.status === 'failed' ? (
        <p role="alert" className="text-destructive text-xs">
          {failureText(t, preview.error)}
        </p>
      ) : null}
      {preview.status === 'ready' ? (
        <ol className="grid gap-1">
          {preview.runs.map((run) => (
            <li
              key={run}
              data-testid="workbench-schedule-preview-run"
              className="text-foreground tabular-nums"
            >
              {formatRunTime(run, i18n.language, preview.timezone)}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function EditorForm({
  target,
  onClose,
  onSaved,
}: {
  target: EditorTarget;
  onClose: () => void;
  onSaved: (schedule: WorkbenchSchedule, created: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const { bots } = useWorkbench();
  const editing = target.schedule;
  const [form, setForm] = useState<ScheduleForm>(() => {
    if (target.schedule) return formFromSchedule(target.schedule);
    // One bot needs no choosing.
    const only = bots?.length === 1 ? bots[0].uuid : '';
    return defaultScheduleForm(target.botUuid ?? only);
  });
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const preview = useSchedulePreview(form);
  const problem = tried ? scheduleProblem(form) : null;
  const change = (patch: Partial<ScheduleForm>) =>
    setForm((value) => ({ ...value, ...patch }));
  const toggleDay = (day: number) =>
    change({
      weekdays: form.weekdays.includes(day)
        ? form.weekdays.filter((item) => item !== day)
        : [...form.weekdays, day],
    });
  const botName = (uuid: string) =>
    bots?.find((bot) => bot.uuid === uuid)?.name ??
    t('workbench.schedules.unknownBot');

  async function save(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (scheduleProblem(form)) return;
    setSaving(true);
    setFailure(null);
    const instruction = form.instruction.trim();
    const schedule = schedulePayload(form);
    try {
      const saved = editing
        ? await updateSchedule(editing.uuid, { instruction, schedule })
        : await createSchedule({
            bot_uuid: form.botUuid,
            instruction,
            schedule,
          });
      onSaved(saved, !editing);
    } catch (error) {
      // The limit of ten (409), a rejected body (400), a bot no longer
      // assigned (403) or a lost connection: the dialog stays open and says so.
      setFailure(failureText(t, error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={save}
      noValidate
      data-testid="workbench-schedule-editor"
      className="grid gap-5"
    >
      <DialogHeader>
        <DialogTitle>
          {t(
            editing
              ? 'workbench.schedules.editTitle'
              : 'workbench.schedules.newTitle',
          )}
        </DialogTitle>
        <DialogDescription>
          {t('workbench.schedules.editorDescription')}
        </DialogDescription>
      </DialogHeader>

      <Field
        label={t('workbench.schedules.bot')}
        htmlFor="workbench-schedule-bot"
      >
        {editing ? (
          <p
            id="workbench-schedule-bot"
            className="border-input bg-muted/40 text-muted-foreground flex h-9 items-center rounded-md border px-3 text-sm"
          >
            {botName(editing.bot_uuid)}
          </p>
        ) : (
          <Select
            value={form.botUuid}
            onValueChange={(botUuid) => change({ botUuid })}
          >
            <SelectTrigger
              id="workbench-schedule-bot"
              data-testid="workbench-schedule-bot"
              aria-invalid={problem === 'bot'}
              className="w-full"
            >
              <SelectValue placeholder={t('workbench.schedules.pickBot')} />
            </SelectTrigger>
            <SelectContent>
              {(bots ?? []).map((bot) => (
                <SelectItem key={bot.uuid} value={bot.uuid}>
                  {bot.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field
        label={t('workbench.schedules.instruction')}
        htmlFor="workbench-schedule-instruction"
      >
        <Textarea
          id="workbench-schedule-instruction"
          data-testid="workbench-schedule-instruction"
          value={form.instruction}
          onChange={(event) => change({ instruction: event.target.value })}
          placeholder={t('workbench.schedules.instructionPlaceholder')}
          aria-invalid={
            problem === 'instruction' || problem === 'instructionTooLong'
          }
          rows={4}
          className="max-h-60 min-h-24 resize-y"
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('workbench.schedules.frequency')}
          htmlFor="workbench-schedule-frequency"
        >
          <Select
            value={form.frequency}
            onValueChange={(frequency) =>
              change({ frequency: frequency as Frequency })
            }
          >
            <SelectTrigger
              id="workbench-schedule-frequency"
              data-testid="workbench-schedule-frequency"
              className="w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FREQUENCIES.map((frequency) => (
                <SelectItem key={frequency} value={frequency}>
                  {t(`workbench.schedules.frequencies.${frequency}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field
          label={t('workbench.schedules.time')}
          htmlFor="workbench-schedule-time"
        >
          <Input
            id="workbench-schedule-time"
            data-testid="workbench-schedule-time"
            type="time"
            step={60}
            value={form.time}
            onChange={(event) => change({ time: event.target.value })}
            aria-invalid={problem === 'time'}
            className="tabular-nums"
          />
        </Field>
      </div>

      {form.frequency === 'weekly' ? (
        <div className="grid gap-2">
          <span
            id="workbench-schedule-weekdays"
            className="text-sm leading-none font-medium"
          >
            {t('workbench.schedules.weekdays')}
          </span>
          <div
            role="group"
            aria-labelledby="workbench-schedule-weekdays"
            className="flex flex-wrap gap-1.5"
          >
            {WEEKDAYS.map((day) => {
              const on = form.weekdays.includes(day);
              return (
                <Button
                  key={day}
                  type="button"
                  size="sm"
                  variant={on ? 'default' : 'outline'}
                  aria-pressed={on}
                  data-testid="workbench-schedule-weekday"
                  onClick={() => toggleDay(day)}
                  className="h-7 min-w-11 px-2 text-xs"
                >
                  {weekdayName(i18n.language, day)}
                </Button>
              );
            })}
          </div>
        </div>
      ) : null}

      <PreviewBox preview={preview} />

      <p
        data-testid="workbench-schedule-identity-note"
        className="bg-muted/60 text-muted-foreground flex gap-2 rounded-xl px-3 py-2.5 text-xs leading-relaxed"
      >
        <InfoIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        {t('workbench.schedules.identityNote')}
      </p>

      {problem || failure ? (
        <p
          role="alert"
          data-testid="workbench-schedule-error"
          className="text-destructive text-sm"
        >
          {problem
            ? t(`workbench.schedules.problem.${problem}`, {
                max: MAX_INSTRUCTION,
              })
            : failure}
        </p>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('workbench.schedules.cancel')}
        </Button>
        <Button
          type="submit"
          disabled={saving}
          data-testid="workbench-schedule-save"
        >
          {saving ? (
            <Loader2Icon
              className="animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          ) : null}
          {t('workbench.schedules.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Create or edit a schedule; closed while `target` is null. */
export function ScheduleEditor({
  target,
  onClose,
  onSaved,
}: {
  target: EditorTarget | null;
  onClose: () => void;
  onSaved: (schedule: WorkbenchSchedule, created: boolean) => void;
}) {
  // Keep the form while the dialog animates closed.
  const [shown, setShown] = useState(target);
  if (target && target !== shown) setShown(target);
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-4rem)] overflow-y-auto rounded-2xl sm:max-w-lg">
        {shown ? (
          <EditorForm
            key={shown.schedule?.uuid ?? 'new'}
            target={shown}
            onClose={onClose}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

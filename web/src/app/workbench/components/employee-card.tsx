// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/components/EmployeeCard.tsx
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot after the approved cobalt gallery draft (dev-docs/
// digital-employee/frontend-baseline.md, wb4): the employee's portrait as
// StaffDeck's large avatar beside the name, a three-line description and
// its category as a tag (its skills and knowledge bases are on its page, as
// listing them takes a prepared run each); the footer counts the employee's
// tasks with it and starts a task; the online status, stats row
// and management menu are dropped; the card opens the employee's page; the
// press feedback is the assistant-ui registry `pressable` (MIT); texts are
// translated.
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ArrowRightIcon, BarChart3Icon } from 'lucide-react';
import type { WorkbenchBot } from '../api';
import { EmployeeIcon } from './employee-icon';

const TAG_CLASS =
  'border-primary/15 bg-accent/60 text-accent-foreground max-w-full truncate rounded-full border px-2.5 py-0.5 text-xs';

export function EmployeeCard({
  bot,
  taskCount,
}: {
  bot: WorkbenchBot;
  /** The employee's tasks with this digital employee; null until known. */
  taskCount: number | null;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const open = () => navigate(`/workbench/bots/${bot.uuid}`);

  return (
    <div
      role="link"
      tabIndex={0}
      data-testid="workbench-employee-card"
      onClick={open}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      }}
      className="group bg-card border-border focus-visible:ring-ring/50 hover:border-primary/30 shadow-card relative flex h-full cursor-pointer flex-col rounded-2xl border p-4 transition-[box-shadow,border-color,scale] duration-200 ease-standard outline-none hover:shadow-raised focus-visible:ring-[3px] motion-safe:active:scale-[0.99] motion-reduce:transition-none"
    >
      <div className="flex min-w-0 flex-1 gap-4">
        <EmployeeIcon
          bot={bot}
          size="3xl"
          className="size-20 sm:size-24 xl:size-28"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">
          <div className="flex min-w-0 items-baseline gap-2">
            <strong className="text-foreground truncate text-heading leading-snug font-semibold">
              {bot.name}
            </strong>
            {bot.kind === 'assistant' ? (
              <span className="text-muted-foreground shrink-0 text-xs">
                {t('workbench.bots.kind.assistant')}
              </span>
            ) : null}
          </div>
          <p className="text-muted-foreground line-clamp-3 text-note leading-5 [overflow-wrap:anywhere]">
            {bot.description || t('workbench.bots.noDescription')}
          </p>
          {bot.category ? (
            <div className="mt-auto flex min-w-0 pt-1">
              <span className={TAG_CLASS}>{bot.category}</span>
            </div>
          ) : null}
        </div>
      </div>
      <div className="border-border mt-4 flex items-center justify-between gap-3 border-t pt-3 text-sm">
        <span
          data-testid="workbench-employee-task-count"
          className="text-muted-foreground flex min-w-0 items-center gap-1.5 tabular-nums"
        >
          <BarChart3Icon className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {t('workbench.bots.taskCount', { count: taskCount ?? 0 })}
          </span>
        </span>
        <button
          type="button"
          data-testid="workbench-employee-chat"
          className="text-primary hover:text-primary-strong focus-visible:ring-ring/50 -me-1.5 flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-0.5 font-medium transition-colors duration-150 ease-standard outline-none focus-visible:ring-2"
          onClick={(event) => {
            event.stopPropagation();
            navigate(`/workbench?bot=${encodeURIComponent(bot.uuid)}`);
          }}
        >
          {t('workbench.bots.chat')}
          <ArrowRightIcon
            className="size-4 transition-transform duration-150 ease-standard group-hover:translate-x-0.5 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  );
}

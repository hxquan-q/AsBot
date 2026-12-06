// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/EmployeeGalleryPage.tsx
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot: lists the digital employees assigned to the signed-in
// employee from the workbench context; the app header, team tab, management
// actions, editors and delete dialog are dropped; the search filters locally;
// the cards are grouped under the category an admin set on each digital
// employee, uncategorised last; colours come from theme tokens and texts are
// translated.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SearchIcon } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import type { WorkbenchBot } from '../api';
import { EmployeeCard } from '../components/employee-card';
import { useWorkbench } from '../context';

const GRID_CLASS =
  'grid grid-cols-1 content-start gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4';

/** The bots by category in the order the categories first appear, uncategorised last. */
function groupByCategory(
  bots: WorkbenchBot[],
): [string | null, WorkbenchBot[]][] {
  const groups = new Map<string | null, WorkbenchBot[]>();
  for (const bot of bots)
    groups.set(bot.category, [...(groups.get(bot.category) ?? []), bot]);
  return [...groups].sort(
    ([a], [b]) => Number(a === null) - Number(b === null),
  );
}

/** The digital employees and personal assistants the employee may use. */
export default function WorkbenchBotsPage() {
  const { t } = useTranslation();
  const { bots } = useWorkbench();
  const [search, setSearch] = useState('');
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!bots || !term) return bots;
    return bots.filter((bot) =>
      `${bot.name} ${bot.description}`.toLowerCase().includes(term),
    );
  }, [bots, search]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div
        className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 pt-8 pb-10"
        aria-busy={bots === null}
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold">
              {t('workbench.bots.title')}
            </h1>
            <p className="text-muted-foreground mt-1 text-sm">
              {t('workbench.bots.description')}
            </p>
          </div>
          <label className="bg-card border-border text-muted-foreground focus-within:border-muted-foreground/40 flex h-10 w-full max-w-72 items-center gap-2 rounded-xl border px-3 transition-colors">
            <SearchIcon className="size-4 shrink-0" aria-hidden="true" />
            <input
              type="search"
              autoComplete="off"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('workbench.bots.search')}
              aria-label={t('workbench.bots.search')}
              className="text-foreground placeholder:text-muted-foreground min-w-0 flex-1 border-0 bg-transparent text-sm outline-none"
            />
          </label>
        </div>
        {shown === null ? (
          <div className={GRID_CLASS}>
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-52 rounded-[20px]" />
            ))}
          </div>
        ) : shown.length ? (
          <BotGroups bots={shown} />
        ) : (
          <div className="border-border bg-muted/30 flex h-52 w-full flex-col items-center justify-center gap-3 rounded-[20px] border border-dashed px-6 text-center">
            <span className="bg-background text-muted-foreground ring-border grid size-9 place-items-center rounded-xl ring-1">
              <SearchIcon className="size-4" aria-hidden="true" />
            </span>
            <p className="text-muted-foreground text-sm font-medium">
              {bots?.length
                ? t('workbench.bots.noMatch')
                : t('workbench.bots.empty')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/** One grid per category; headings only once some digital employee has a category. */
function BotGroups({ bots }: { bots: WorkbenchBot[] }) {
  const { t } = useTranslation();
  const groups = groupByCategory(bots);
  const named = groups.some(([category]) => category !== null);
  return (
    <div className="flex flex-col gap-8">
      {groups.map(([category, members]) => {
        const heading = category ?? t('workbench.bots.uncategorized');
        return (
          <section
            key={category ?? ''}
            aria-label={named ? heading : undefined}
            data-testid="workbench-bot-group"
            className="flex flex-col gap-3"
          >
            {named ? (
              <h2 className="text-muted-foreground text-sm font-medium">
                {heading}
              </h2>
            ) : null}
            <div className={GRID_CLASS}>
              {members.map((bot) => (
                <EmployeeCard key={bot.uuid} bot={bot} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

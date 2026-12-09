// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/EmployeeGalleryPage.tsx
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot: lists the digital employees assigned to the signed-in
// employee from the workbench context; the app header, team tab, management
// actions, editors and delete dialog are dropped; the search filters locally;
// the categories an admin set on the digital employees become filter pills
// over one three-column grid, uncategorised last, laid out as the WorkBuddy
// expert gallery (dev-docs/digital-employee/frontend-baseline.md, R5) in the
// approved cobalt gallery draft (wb4): the title, a search and, for Workspace
// members, a button to add a digital employee in the administration pages on
// one row, the pills with the count under it, cards with the large portrait;
// colours come from theme tokens and texts are translated.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { PlusIcon, SearchIcon, UsersRoundIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { WorkbenchBot } from '../api';
import { EmployeeCard } from '../components/employee-card';
import { EmptyState } from '@/components/page/empty-state';
import { PageFilters, ResetListFilters } from '@/components/page/page-controls';
import { TitleSearch, WorkbenchPage } from '../components/workbench-page';
import { useWorkbench } from '../context';

const GRID_CLASS =
  'grid grid-cols-1 content-start gap-4 md:grid-cols-2 xl:grid-cols-3';
const ALL = '\u0000all';
const NONE = '\u0000none';

/** The categories in the order they first appear, uncategorised last. */
function categoriesOf(bots: WorkbenchBot[]): (string | null)[] {
  const seen = [...new Set(bots.map((bot) => bot.category))];
  return seen.sort((a, b) => Number(a === null) - Number(b === null));
}

/** The digital employees and personal assistants the employee may use. */
export default function WorkbenchBotsPage() {
  const { t } = useTranslation();
  const { bots, botsError, tasks, canManage } = useWorkbench();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(ALL);
  const categories = useMemo(() => categoriesOf(bots ?? []), [bots]);
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return bots?.filter(
      (bot) =>
        (category === ALL || (bot.category ?? NONE) === category) &&
        (!term ||
          `${bot.name} ${bot.description}`.toLowerCase().includes(term)),
    );
  }, [bots, search, category]);
  const taskCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of tasks ?? [])
      counts.set(task.bot_uuid, (counts.get(task.bot_uuid) ?? 0) + 1);
    return counts;
  }, [tasks]);

  return (
    <WorkbenchPage
      title={t('workbench.bots.title')}
      busy={bots === null && !botsError}
      actions={
        <>
          <TitleSearch
            value={search}
            onChange={setSearch}
            label={t('workbench.bots.search')}
          />
          {canManage ? (
            <Button asChild className="h-10 rounded-xl px-4">
              <Link
                to="/home/digital-employees?action=create"
                data-testid="workbench-bot-new"
              >
                <PlusIcon aria-hidden="true" />
                {t('workbench.bots.newEmployee')}
              </Link>
            </Button>
          ) : null}
        </>
      }
    >
      {categories.some((item) => item !== null) ? (
        <PageFilters
          label={t('workbench.bots.title')}
          value={category}
          onChange={setCategory}
          options={[
            {
              value: ALL,
              label: `${t('workbench.bots.all')} (${bots?.length ?? 0})`,
            },
            ...categories.map((item) => ({
              value: item ?? NONE,
              label: item ?? t('workbench.bots.uncategorized'),
            })),
          ]}
        />
      ) : null}
      {!shown && botsError ? null : !shown ? (
        <div className={GRID_CLASS}>
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-[188px] rounded-2xl" />
          ))}
        </div>
      ) : shown.length ? (
        <div data-testid="workbench-bot-group" className={GRID_CLASS}>
          {shown.map((bot) => (
            <EmployeeCard
              key={bot.uuid}
              bot={bot}
              taskCount={tasks ? (taskCounts.get(bot.uuid) ?? 0) : null}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          action={
            bots?.length ? (
              <ResetListFilters
                onReset={() => {
                  setSearch('');
                  setCategory(ALL);
                }}
              />
            ) : undefined
          }
          icon={bots?.length ? SearchIcon : UsersRoundIcon}
          title={
            bots?.length
              ? t('workbench.bots.noMatch')
              : t('workbench.bots.empty')
          }
          description={
            bots?.length
              ? t('workbench.empty.noMatchHint')
              : t('workbench.empty.botsHint')
          }
        />
      )}
    </WorkbenchPage>
  );
}

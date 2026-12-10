import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarClock,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import EntityLoadState from '@/components/EntityLoadState';
import { EmptyState } from '@/components/page/empty-state';
import { PageSearch } from '@/components/page/page-controls';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { backendClient, useCurrentWorkspace } from '@/app/infra/http';
import type {
  ScheduleOwnerType,
  ScheduledTask,
} from '@/app/infra/entities/schedule';
import { matchesScheduleSearch, serverDate } from './helpers';
import { Choice, taskState } from './parts';
import ScheduleEditor from './ScheduleEditor';
import ScheduleRow from './ScheduleRow';
import ScheduleSheet from './ScheduleSheet';
import { useScheduleOperations } from './useScheduleOperations';
import { PageHeader } from '@/components/page/page-header';

type View =
  'all' | 'active' | 'paused' | 'attention' | 'completed' | 'archived';
const VIEWS: View[] = [
  'all',
  'active',
  'paused',
  'attention',
  'completed',
  'archived',
];

function inView(task: ScheduledTask, view: View): boolean {
  const state = taskState(task);
  if (view === 'archived') return state === 'archived';
  if (state === 'archived') return false;
  if (view === 'all') return true;
  if (view === 'attention')
    return (
      state === 'needs_rebind' ||
      state === 'circuit' ||
      (state === 'active' &&
        ['failed', 'interrupted'].includes(task.last_run_status || ''))
    );
  if (view === 'active') return state === 'active' || state === 'circuit';
  return state === view;
}

export default function SchedulesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const workspace = useCurrentWorkspace();
  const canView = workspace?.permissions.includes('resource.view') ?? false;
  const canManage = workspace?.permissions.includes('resource.manage') ?? false;
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('all');
  const viewTabs = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState<ScheduleOwnerType | 'all'>('all');
  const [query, setQuery] = useState('');
  const sheetOpener = useRef<HTMLButtonElement>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheetTab, setSheetTab] = useState<'overview' | 'runs'>('overview');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduledTask | null>(null);

  const load = useCallback(async () => {
    if (!canView) return;
    setError(null);
    try {
      const result = await backendClient.getSchedules({
        include_archived: true,
      });
      setTasks(result.schedules || []);
    } catch (cause) {
      setError((cause as { msg?: string }).msg || t('schedules.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [canView, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // Deep links (e.g. from a workflow's schedule start) open one task.
  useEffect(() => {
    // The sidebar "New" menu links here to start a new schedule.
    if (searchParams.get('action') === 'create') {
      if (!workspace) return;
      if (canManage) {
        setEditing(null);
        setEditorOpen(true);
      }
      setSearchParams({}, { replace: true });
      return;
    }
    const task = searchParams.get('task');
    if (!task) return;
    setSheetTab(searchParams.get('tab') === 'runs' ? 'runs' : 'overview');
    setOpenId(task);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, workspace, canManage]);

  // Next-run times and run dots move on their own; keep them fresh.
  useEffect(() => {
    if (!canView) return;
    const timer = window.setInterval(() => void load(), 30000);
    return () => window.clearInterval(timer);
  }, [canView, load]);

  const counts = useMemo(
    () =>
      Object.fromEntries(
        VIEWS.map((item) => [
          item,
          tasks.filter((task) => inView(task, item)).length,
        ]),
      ) as Record<View, number>,
    [tasks],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tasks
      .filter((task) => inView(task, view))
      .filter((task) => source === 'all' || task.owner_type === source)
      .filter((task) => matchesScheduleSearch(task, needle))
      .sort((a, b) => {
        // Soonest first; tasks without a next run go last.
        const next = (task: ScheduledTask) =>
          task.next_run_at && task.status === 'active'
            ? (serverDate(task.next_run_at)?.valueOf() ?? 0)
            : Number.MAX_SAFE_INTEGER;
        return next(a) - next(b) || a.name.localeCompare(b.name);
      });
  }, [query, source, tasks, view]);

  const openTask = tasks.find((task) => task.uuid === openId) || null;

  const edit = useCallback(
    (task: ScheduledTask) => {
      // A workflow's start step owns its schedule and action.
      if (task.owner_type === 'workflow' && task.owner_ref) {
        navigate(`/home/workflows?id=${task.owner_ref}`);
        return;
      }
      setEditing(task);
      setEditorOpen(true);
    },
    [navigate],
  );
  const showRuns = useCallback(
    (task: ScheduledTask, opener: HTMLButtonElement | null) => {
      sheetOpener.current = opener;
      setSheetTab('runs');
      setOpenId(task.uuid);
    },
    [],
  );
  const { operations, version, bump, dialog } = useScheduleOperations({
    load,
    edit,
    runs: showRuns,
    onRemoved: (task) => {
      if (openId === task.uuid) setOpenId(null);
    },
  });

  if (!canView) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        {t('schedules.noPermission')}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <PageHeader
        className="pb-1"
        title={t('schedules.title')}
        description={t('schedules.description')}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Tabs
          ref={viewTabs}
          value={view}
          onValueChange={(value) => setView(value as View)}
          className="min-w-0 max-w-full"
        >
          <TabsList className="max-w-full justify-start overflow-x-auto">
            {VIEWS.map((item) => (
              <TabsTrigger key={item} value={item} className="gap-1.5">
                {t(`schedules.views.${item}`)}
                {counts[item] > 0 && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-caption tabular-nums',
                      item === 'attention'
                        ? 'bg-chart-4/15 text-warning-foreground'
                        : 'bg-muted-foreground/10 text-foreground',
                    )}
                  >
                    {counts[item]}
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <PageSearch
            className="basis-full sm:w-52 sm:flex-none sm:basis-auto"
            value={query}
            onChange={setQuery}
            label={t('schedules.searchPlaceholder')}
          />
          <Choice
            className="w-32 shrink-0"
            label={t('schedules.owner')}
            value={source}
            onChange={(value) => setSource(value as ScheduleOwnerType | 'all')}
            options={(
              ['all', 'user', 'conversation', 'workflow', 'plugin'] as const
            ).map((value) => ({
              value,
              label:
                value === 'all'
                  ? t('schedules.allSources')
                  : t(`schedules.owners.${value}`),
            }))}
          />
          <Button
            variant="outline"
            size="icon"
            className="shrink-0"
            onClick={() => void load()}
            aria-label={t('common.refresh')}
            title={t('common.refresh')}
          >
            <RefreshCw className="size-4" />
          </Button>
          {canManage && (
            <Button
              className="shrink-0"
              aria-label={t('schedules.create')}
              onClick={() => {
                setEditing(null);
                setEditorOpen(true);
              }}
            >
              <Plus className="size-4" />
              <span className="hidden sm:inline">{t('schedules.create')}</span>
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <AlertTriangle className="size-4" />
          {error}
        </div>
      )}

      {loading ? (
        <EntityLoadState />
      ) : tasks.length === 0 && !error ? (
        <EmptyState
          icon={CalendarClock}
          title={t('schedules.emptyTitle')}
          description={t('schedules.emptyHint')}
          action={
            canManage && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setEditorOpen(true);
                }}
              >
                <Plus className="size-4" />
                {t('schedules.create')}
              </Button>
            )
          }
        />
      ) : tasks.length > 0 &&
        visible.length === 0 &&
        view === 'all' &&
        source === 'all' &&
        !query.trim() ? (
        // Every task is archived: say so, and offer the archive and a new task.
        <EmptyState
          icon={CalendarClock}
          title={t('schedules.allArchivedTitle')}
          description={t('schedules.allArchivedHint')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  // This button leaves with the empty state; focus the tab.
                  flushSync(() => setView('archived'));
                  viewTabs.current
                    ?.querySelector<HTMLElement>(
                      '[role="tab"][data-state="active"]',
                    )
                    ?.focus();
                }}
              >
                {t('schedules.views.archived')}
              </Button>
              {canManage && (
                <Button
                  onClick={() => {
                    setEditing(null);
                    setEditorOpen(true);
                  }}
                >
                  <Plus className="size-4" />
                  {t('schedules.create')}
                </Button>
              )}
            </div>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState icon={Search} description={t('schedules.empty')} />
      ) : (
        <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-xl border bg-card">
          {visible.map((task) => (
            <ScheduleRow
              key={task.uuid}
              task={task}
              canManage={canManage}
              operations={operations}
              onOpen={(item, opener) => {
                sheetOpener.current = opener;
                setSheetTab('overview');
                setOpenId(item.uuid);
              }}
            />
          ))}
        </ul>
      )}

      <ScheduleSheet
        returnFocusRef={sheetOpener}
        task={openTask}
        open={!!openTask}
        onOpenChange={(open) => !open && setOpenId(null)}
        tab={sheetTab}
        onTabChange={setSheetTab}
        canManage={canManage}
        operations={operations}
        version={version}
      />

      <ScheduleEditor
        open={editorOpen}
        onOpenChange={setEditorOpen}
        task={editing}
        onSaved={() => {
          void load();
          bump();
        }}
      />

      {dialog}
    </div>
  );
}

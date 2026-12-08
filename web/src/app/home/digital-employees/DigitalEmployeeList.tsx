import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus, SquareUserRound, Users } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import { useCurrentWorkspace } from '@/app/infra/http';
import type { WorkbenchRole } from '@/app/infra/http/BackendClient';
import type { Bot } from '@/app/infra/entities/api';
import EntityLoadState from '@/components/EntityLoadState';
import { EmptyState } from '@/components/page/empty-state';
import { PageSearch } from '@/components/page/page-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import { useCreateOptions } from '@/app/home/components/quick-actions/useCreateOptions';
import { WorkspaceQuotaTooltip } from '@/app/home/components/workspace-quota/WorkspaceQuotaTooltip';
import { cn } from '@/lib/utils';
import CreateDigitalEmployeeDialog from './CreateDigitalEmployeeDialog';
import DigitalEmployeeMenu from './DigitalEmployeeMenu';
import EmployeeAvatar from './EmployeeAvatar';
import {
  adapterConfigOf,
  categoryOf,
  detailRoute,
  isDigitalEmployee,
} from './model';
import { useAccessLabel, useCanSeeRoles, useSharedLabel } from './hooks';

const ALL = '__all__';
const UNCATEGORIZED = '__none__';

export default function DigitalEmployeeList() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const workspace = useCurrentWorkspace();
  const canManage = workspace?.permissions.includes('resource.manage') ?? false;
  const canSeeRoles = useCanSeeRoles();
  const { refreshBots } = useSidebarData();
  const { options } = useCreateOptions();
  const create = options.find((option) => option.id === 'digital-employee');
  const accessLabel = useAccessLabel();
  const sharedLabel = useSharedLabel();

  const [bots, setBots] = useState<Bot[] | null>(null);
  const [roles, setRoles] = useState<WorkbenchRole[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(ALL);
  const createOpen = canManage && searchParams.get('action') === 'create';

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const [botsResp, rolesResp] = await Promise.all([
        httpClient.getBots(),
        // Without the right to read roles, access shows as "by role".
        canSeeRoles
          ? httpClient.listWorkbenchRoles().catch(() => null)
          : Promise.resolve(null),
      ]);
      setBots(botsResp.bots);
      setRoles(rolesResp?.roles ?? null);
    } catch {
      setLoadFailed(true);
    }
  }, [canSeeRoles]);

  useEffect(() => {
    void load();
  }, [load]);

  const reload = useCallback(() => {
    void load();
    void refreshBots();
  }, [load, refreshBots]);

  const employees = useMemo(
    () => (bots ?? []).filter(isDigitalEmployee),
    [bots],
  );
  const categories = useMemo(
    () =>
      Array.from(new Set(employees.map(categoryOf).filter(Boolean))).sort(
        (a, b) => a.localeCompare(b),
      ),
    [employees],
  );
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return employees
      .filter(
        (bot) =>
          category === ALL ||
          (category === UNCATEGORIZED
            ? !categoryOf(bot)
            : categoryOf(bot) === category),
      )
      .filter(
        (bot) =>
          !needle ||
          bot.name.toLowerCase().includes(needle) ||
          (bot.description ?? '').toLowerCase().includes(needle),
      )
      .sort((a, b) =>
        String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')),
      );
  }, [employees, category, query]);

  function setCreateOpen(open: boolean) {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (open) next.set('action', 'create');
        else next.delete('action');
        return next;
      },
      { replace: true },
    );
  }

  let createButton: ReactNode = null;
  if (create) {
    createButton = (
      <Button
        size="sm"
        className="rounded-lg"
        disabled={create.quota?.disabled}
        onClick={() => setCreateOpen(true)}
      >
        <Plus />
        {t('asbot.digitalEmployees.create')}
      </Button>
    );
    if (create.quota) {
      createButton = (
        <WorkspaceQuotaTooltip quota={create.quota} resource={create.label}>
          {createButton}
        </WorkspaceQuotaTooltip>
      );
    }
  }

  return (
    <div className="mx-auto flex h-full min-h-0 w-full flex-col gap-5">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            {t('asbot.digitalEmployees.title')}
            {bots && (
              <span
                className="rounded-full bg-muted px-2 text-xs font-medium text-muted-foreground tabular-nums"
                data-testid="digital-employee-count"
              >
                {employees.length}
              </span>
            )}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t('asbot.digitalEmployees.description')}
          </p>
        </div>
        <div
          role="toolbar"
          aria-label={t('asbot.digitalEmployees.title')}
          className="flex min-w-0 flex-wrap items-center gap-2"
        >
          <PageSearch
            value={query}
            onChange={setQuery}
            label={t('asbot.digitalEmployees.search')}
            className="w-56 flex-none"
          />
          {categories.length > 0 && (
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger
                size="sm"
                className="w-40"
                aria-label={t('asbot.digitalEmployees.category')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>
                  {t('asbot.digitalEmployees.allCategories')}
                </SelectItem>
                {categories.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
                <SelectItem value={UNCATEGORIZED}>
                  {t('asbot.digitalEmployees.uncategorized')}
                </SelectItem>
              </SelectContent>
            </Select>
          )}
          {createButton}
        </div>
      </div>

      <div className="-mx-2 flex min-h-0 flex-1 flex-col overflow-y-auto px-2">
        {loadFailed ? (
          <EntityLoadState error onRetry={() => void load()} />
        ) : !bots ? (
          <EntityLoadState />
        ) : shown.length > 0 ? (
          <ul
            className="grid gap-3 pb-4 sm:grid-cols-2 xl:grid-cols-3"
            data-testid="digital-employee-grid"
          >
            {shown.map((bot) => {
              const access = accessLabel(bot, roles);
              const shared = sharedLabel(bots, bot);
              const tag = categoryOf(bot);
              return (
                <li
                  key={bot.uuid}
                  data-testid="digital-employee-card"
                  className="group relative flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 transition-[border-color,box-shadow] duration-150 hover:border-primary/40 hover:shadow-sm"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <EmployeeAvatar
                      botUuid={bot.uuid!}
                      value={adapterConfigOf(bot).workbench_avatar}
                      className={cn(!bot.enable && 'opacity-60')}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <Link
                          to={detailRoute(bot.uuid!)}
                          className="truncate font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
                          title={bot.name}
                        >
                          {bot.name}
                        </Link>
                        <span
                          className={cn(
                            'size-2 shrink-0 rounded-full',
                            bot.enable
                              ? 'bg-emerald-500'
                              : 'bg-muted-foreground/40',
                          )}
                          role="img"
                          aria-label={t(
                            bot.enable
                              ? 'asbot.digitalEmployees.enabled'
                              : 'asbot.digitalEmployees.disabled',
                          )}
                          title={t(
                            bot.enable
                              ? 'asbot.digitalEmployees.enabled'
                              : 'asbot.digitalEmployees.disabled',
                          )}
                        />
                      </div>
                      <p
                        className="line-clamp-2 min-h-10 text-sm text-muted-foreground"
                        title={bot.description}
                      >
                        {bot.description ||
                          t('asbot.digitalEmployees.noDescription')}
                      </p>
                    </div>
                    {canManage && (
                      <DigitalEmployeeMenu
                        bot={bot}
                        bots={bots}
                        withToggle
                        onChanged={reload}
                        onDeleted={reload}
                      />
                    )}
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
                    {tag && (
                      <Badge variant="secondary" className="font-normal">
                        {tag}
                      </Badge>
                    )}
                    {access && (
                      <span
                        className="inline-flex min-w-0 items-center gap-1 text-muted-foreground"
                        data-testid="digital-employee-access"
                      >
                        <Users className="size-3.5 shrink-0" />
                        <span className="truncate">{access}</span>
                      </span>
                    )}
                    {shared && (
                      <Badge
                        variant="outline"
                        className="border-amber-200 bg-amber-50 font-normal text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300"
                        data-testid="digital-employee-shared"
                      >
                        {shared}
                      </Badge>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : employees.length > 0 ? (
          <EmptyState
            icon={SquareUserRound}
            message={t('asbot.digitalEmployees.noMatch')}
          />
        ) : (
          <EmptyState
            icon={SquareUserRound}
            title={t('asbot.digitalEmployees.emptyTitle')}
            message={t('asbot.digitalEmployees.emptyDescription')}
            action={createButton}
          />
        )}
      </div>

      {createOpen && bots && (
        <CreateDigitalEmployeeDialog
          open
          onOpenChange={setCreateOpen}
          bots={bots}
          onCreated={(uuid) => {
            void refreshBots();
            navigate(detailRoute(uuid));
          }}
        />
      )}
    </div>
  );
}

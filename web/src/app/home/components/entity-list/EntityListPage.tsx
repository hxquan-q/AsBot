import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom';
import { useCurrentWorkspace } from '@/app/infra/http';
import { useTranslation } from 'react-i18next';
import { type LucideIcon, Plus } from 'lucide-react';
import EntityLoadState from '@/components/EntityLoadState';
import {
  PageFilters,
  PageSearch,
  ResetListFilters,
} from '@/components/page/page-controls';
import { EmptyState } from '@/components/page/empty-state';
import { EntityCard, EntityGrid } from '@/components/page/entity-card';
import { PageHeader } from '@/components/page/page-header';
import { Button } from '@/components/ui/button';
import type { CreateOption } from '@/app/home/components/quick-actions/useCreateOptions';
import { WorkspaceQuotaTooltip } from '@/app/home/components/workspace-quota/WorkspaceQuotaTooltip';

/** What a list page needs to know about one of its items. */
export interface EntityListItem {
  id: string;
  name: string;
  description?: string;
  searchTerms?: string[];
  /** ISO time of the last edit; the most recent come first. */
  updatedAt?: string;
}

export interface EntityListFilter<T> {
  value: string;
  label: string;
  matches: (item: T) => boolean;
}

const ALL = '';

function byRecent(a: EntityListItem, b: EntityListItem) {
  if (!a.updatedAt && !b.updatedAt) return 0;
  if (!a.updatedAt) return 1;
  if (!b.updatedAt) return -1;
  return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
}

/**
 * The list of one kind of thing the workspace has, laid out as the reference
 * list page (dev-docs/digital-employee/frontend-baseline.md, R2): one centred
 * 848px column with the heading, a search row with the create action at its
 * end, optional filter pills, and the items in two columns.
 */
export default function EntityListPage<T extends EntityListItem>({
  title,
  description,
  headerActions,
  icon,
  items,
  refresh,
  loadFailed = false,
  loadNotice,
  listHeader,
  stackedBadges = false,
  itemRoute,
  itemIcon,
  itemBadges,
  itemActions,
  searchLabel,
  itemMuted,
  create,
  filters,
  banner,
}: {
  title: string;
  description?: string;
  headerActions?: ReactNode;
  /** Stands for the kind of item where one has no icon of its own. */
  icon: LucideIcon;
  items: T[];
  /** Reloads `items`; the page runs it when it opens. */
  refresh: () => Promise<void>;
  loadFailed?: boolean;
  loadNotice?: ReactNode;
  /** Supplementary content that scrolls with the results. */
  listHeader?: ReactNode;
  stackedBadges?: boolean;
  itemRoute: (item: T, query: string) => string;
  itemIcon?: (item: T) => ReactNode;
  itemBadges?: (item: T, normalizedQuery: string) => ReactNode;
  itemActions?: (item: T, query: string) => ReactNode;
  searchLabel?: string;
  itemMuted?: (item: T) => boolean;
  /** How to make a new item; absent when the member may not. */
  create?: CreateOption;
  /** Tabs that narrow the list; those matching no item are left out. */
  filters?: EntityListFilter<T>[];
  /** Shown above the header, such as a migration notice. */
  banner?: ReactNode;
}) {
  const { t } = useTranslation();
  const Icon = icon;
  const location = useLocation();
  const navigate = useNavigate();
  const workspace = useCurrentWorkspace();
  const workspaceId = workspace?.workspace.uuid;
  const accountId = workspace?.membership.account_uuid;
  const saved = location.state?.entityList;
  const view =
    workspaceId &&
    accountId &&
    saved?.workspaceId === workspaceId &&
    saved.accountId === accountId
      ? saved
      : undefined;
  const query: string = view?.query ?? '';
  const filter: string = view?.filter ?? ALL;
  const [loaded, setLoaded] = useState(false);

  const pageRef = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const navigationType = useNavigationType();

  function updateList(
    nextQuery: string,
    nextFilter: string,
    returnLink?: { href: string; action: string },
  ) {
    // Keep the current entry on Back/Reload without changing the URL or
    // adding history entries as the user types.
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
      },
      {
        replace: true,
        state: {
          ...location.state,
          entityList: {
            workspaceId,
            accountId,
            query: nextQuery,
            filter: nextFilter,
            returnLink,
          },
        },
        preventScrollReset: true,
        flushSync: true,
      },
    );
  }

  useEffect(() => {
    let cancelled = false;
    refresh().finally(() => {
      if (!cancelled) setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const usedFilters = useMemo(
    () =>
      (filters ?? []).filter((option) =>
        items.some((item) => option.matches(item)),
      ),
    [filters, items],
  );
  const activeFilter = usedFilters.find((option) => option.value === filter);
  const showFilters =
    usedFilters.length > 1 ||
    (usedFilters.length === 1 &&
      items.some((item) => !usedFilters[0].matches(item)));

  const needle = query.trim().toLowerCase();
  const shown = useMemo(() => {
    return items
      .filter((item) => !activeFilter || activeFilter.matches(item))
      .filter(
        (item) =>
          !needle ||
          item.name.toLowerCase().includes(needle) ||
          (item.description ?? '').toLowerCase().includes(needle) ||
          item.searchTerms?.some((term) => term.toLowerCase().includes(needle)),
      )
      .sort(byRecent);
  }, [items, activeFilter, needle]);

  useEffect(() => {
    if (restored.current || navigationType !== 'POP' || !view?.returnLink)
      return;
    if (!loaded) {
      const cancelRestore = () => {
        restored.current = true;
      };
      document.addEventListener('focusin', cancelRestore);
      document.addEventListener('pointerdown', cancelRestore);
      return () => {
        document.removeEventListener('focusin', cancelRestore);
        document.removeEventListener('pointerdown', cancelRestore);
      };
    }
    restored.current = true;
    if (document.activeElement !== document.body) return;
    const { href, action } = view.returnLink;
    const links = pageRef.current?.querySelectorAll<HTMLAnchorElement>(
      '[data-slot="entity-card"] a[href]',
    );
    const origin = Array.from(links ?? []).find(
      (link) =>
        link.getAttribute('href') === href &&
        (link.dataset.listAction ?? 'detail') === action,
    );
    (
      origin ??
      pageRef.current?.querySelector<HTMLElement>('input[type="search"]')
    )?.focus();
  }, [navigationType, loaded, view]);

  let createButton: ReactNode = null;
  if (create) {
    // On a phone the button keeps only its icon, so the search box stays usable.
    const label = (
      <span className="max-sm:sr-only">
        {t('sidebar.createItem', { name: create.label })}
      </span>
    );
    createButton = create.quota?.disabled ? (
      <Button size="sm" className="rounded-lg" disabled>
        <Plus />
        {label}
      </Button>
    ) : (
      <Button size="sm" className="rounded-lg" asChild>
        <Link to={create.route}>
          <Plus />
          {label}
        </Link>
      </Button>
    );
    // Says why the button is off when the plan's limit is reached.
    if (create.quota) {
      createButton = (
        <WorkspaceQuotaTooltip quota={create.quota} resource={create.label}>
          {createButton}
        </WorkspaceQuotaTooltip>
      );
    }
  }

  return (
    <div
      ref={pageRef}
      className="mx-auto flex h-full min-h-0 w-full max-w-[848px] flex-col gap-5"
    >
      {banner}
      <PageHeader
        title={title}
        description={description}
        actions={headerActions}
      />
      <div
        role="toolbar"
        aria-label={title}
        className="flex min-w-0 shrink-0 flex-col gap-3"
      >
        <div className="flex min-w-0 items-center gap-2">
          <PageSearch
            value={query}
            onChange={(next) => updateList(next, filter)}
            label={searchLabel ?? t('sidebar.search')}
          />
          {createButton}
        </div>
        {showFilters ? (
          <PageFilters
            label={title}
            value={activeFilter ? filter : ALL}
            onChange={(next) => updateList(query, next)}
            options={[
              { value: ALL, label: t('adminNav.list.all') },
              ...usedFilters.map((option) => ({
                value: option.value,
                label: option.label,
              })),
            ]}
          />
        ) : null}
      </div>
      <div
        className="-mx-2 flex min-h-0 flex-1 flex-col overflow-y-auto px-2"
        onClickCapture={(event) => {
          if (
            event.button ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            event.shiftKey
          )
            return;
          const link =
            event.target instanceof Element &&
            event.target.closest<HTMLAnchorElement>(
              '[data-slot="entity-card"] a[href]',
            );
          if (link && (!link.target || link.target === '_self')) {
            updateList(query, filter, {
              href: link.getAttribute('href')!,
              action: link.dataset.listAction ?? 'detail',
            });
          }
        }}
      >
        {listHeader}
        {loadNotice}
        {loadFailed ? (
          <EntityLoadState error onRetry={refresh} />
        ) : shown.length > 0 ? (
          <EntityGrid>
            {shown.map((item) => (
              <EntityCard
                key={item.id}
                to={itemRoute(item, query.trim())}
                icon={itemIcon?.(item) ?? <Icon />}
                name={item.name}
                description={item.description}
                badges={itemBadges?.(item, needle)}
                actions={itemActions?.(item, query.trim())}
                stackedBadges={stackedBadges}
                muted={itemMuted?.(item)}
              />
            ))}
          </EntityGrid>
        ) : loadNotice ? (
          (query || filter) && (
            <div className="flex justify-center">
              <ResetListFilters onReset={() => updateList('', ALL)} />
            </div>
          )
        ) : !loaded ? (
          <EntityLoadState />
        ) : items.length > 0 ? (
          <EmptyState
            icon={icon}
            description={t('sidebar.searchEmpty')}
            action={<ResetListFilters onReset={() => updateList('', ALL)} />}
          />
        ) : (
          <EmptyState
            icon={icon}
            description={t('common.noItems')}
            action={createButton}
          />
        )}
      </div>
    </div>
  );
}

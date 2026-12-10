import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  Link,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleCheck,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { backendClient, useCurrentWorkspace } from '@/app/infra/http';
import type {
  UpgradeCheckItem,
  UpgradeChecksResponse,
} from '@/app/infra/entities/api';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Sheet,
  SheetContent,
  preserveMovedFocus,
  SheetTrigger,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';

const k = (key: string) => `upgradeChecks.${key}`;

/** Actions that change data get a confirmation dialog first. */
const CONFIRMED_ACTIONS = new Set([
  'uninstall_essential',
  'remove_plugin',
  'promote_route_policy',
]);

function focusInlineResult(node: HTMLParagraphElement | null) {
  if (node && document.activeElement === document.body) node.focus();
}

/** Notify every mounted banner that the check list changed. */
const CHANGED_EVENT = 'langbot:upgrade-checks-changed';

function useUpgradeChecks(refreshKey: number) {
  const current = useCurrentWorkspace();
  const workspace = current?.workspace.uuid;
  const account = current?.membership.account_uuid;
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    workspace: string;
    account: string;
    revision: number;
    data: UpgradeChecksResponse;
  } | null>(null);
  const data =
    snapshot && snapshot.workspace === workspace && snapshot.account === account
      ? snapshot.data
      : null;
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    const invalidate = () => setRevision((n) => n + 1);
    window.addEventListener(CHANGED_EVENT, invalidate);
    return () => window.removeEventListener(CHANGED_EVENT, invalidate);
  }, []);
  useEffect(() => {
    if (!workspace || !account) return;
    let active = true;
    setLoading(true);
    backendClient
      .getUpgradeChecks()
      .then((response) => {
        if (!active) return;
        setSnapshot({ workspace, account, revision, data: response });
        setFailed(false);
      })
      .catch((error) => {
        if (!active) return;
        const temporary =
          error?.httpStatus != null
            ? error.httpStatus >= 500
            : error?.code === -1;
        // A successful mutation invalidates the old list even if the following read fails.
        setSnapshot((previous) =>
          temporary &&
          previous?.workspace === workspace &&
          previous.account === account &&
          previous.revision === revision
            ? previous
            : null,
        );
        setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workspace, account, refreshKey, attempt, revision]);
  const changed = useCallback(() => {
    window.dispatchEvent(new Event(CHANGED_EVENT));
  }, []);
  const currentList = Boolean(
    data && snapshot?.revision === revision && !failed,
  );
  return { data, loading, failed, currentList, reload, changed };
}

function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'msg' in error)
    return String((error as { msg: unknown }).msg);
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * "Upgrade check" assistant: a banner on the bot and Chat pages that opens a
 * Sheet listing behavior changes from the message policy migration. Each item
 * can be acted on, acknowledged one by one, or all at once.
 */
export default function UpgradeChecksBanner({
  dashboardHeading,
  refreshKey = 0,
}: {
  dashboardHeading?: React.RefObject<HTMLHeadingElement | null>;
  refreshKey?: number;
}) {
  const { t } = useTranslation();
  const currentWorkspace = useCurrentWorkspace();
  const canManage =
    currentWorkspace?.permissions.includes('resource.manage') ?? false;
  const { data, loading, failed, currentList, reload, changed } =
    useUpgradeChecks(refreshKey);
  const trigger = useRef<HTMLButtonElement>(null);
  const attachTrigger = useCallback(
    (button: HTMLButtonElement | null) => {
      const previous = trigger.current;
      if (!button && previous && document.activeElement === previous) {
        const heading = dashboardHeading?.current;
        queueMicrotask(() => {
          if (
            !previous.isConnected &&
            document.activeElement === document.body
          ) {
            heading?.focus({ preventScroll: true });
          }
        });
      }
      trigger.current = button;
    },
    [dashboardHeading],
  );
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const [inlineView, setInlineView] = useState<'pending' | 'confirmed' | null>(
    null,
  );
  const workspace = currentWorkspace?.workspace.uuid;
  const account = currentWorkspace?.membership.account_uuid;
  const entry = location.state?.dashboardChecks;
  const saved =
    workspace &&
    account &&
    entry?.workspace === workspace &&
    entry.account === account
      ? entry
      : null;
  const view = dashboardHeading ? (saved?.view ?? null) : inlineView;
  function setView(
    next: 'pending' | 'confirmed' | null,
    expanded?: boolean,
    returnCheckId?: string,
  ) {
    if (!dashboardHeading) {
      setInlineView(next);
      return;
    }
    // Keep the sheet with this dashboard history entry when following a check.
    void navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
      },
      {
        replace: true,
        flushSync: Boolean(returnCheckId),
        preventScrollReset: true,
        state: {
          ...location.state,
          dashboardChecks: next
            ? { workspace, account, view: next, expanded, returnCheckId }
            : null,
        },
      },
    );
  }
  const open = view !== null;
  const historyOnly = view === 'confirmed';
  const openList = useRef<HTMLUListElement>(null);
  const sheetTitle = useRef<HTMLHeadingElement>(null);
  const returnId =
    dashboardHeading && navigationType === 'POP' ? saved?.returnCheckId : null;
  const returnLink = useRef<HTMLAnchorElement>(null);
  const waitingForLink = useRef(false);
  useLayoutEffect(() => {
    if (!waitingForLink.current || loading) return;
    waitingForLink.current = false;
    if (returnId && document.activeElement === sheetTitle.current) {
      returnLink.current?.focus();
    }
  }, [loading, returnId]);
  const retryButton = useRef<HTMLButtonElement>(null);
  const [inlineEmptyFocused, setInlineEmptyFocused] = useState(false);
  const focusedRetry = useRef<'card' | 'sheet' | null>(null);
  useLayoutEffect(() => {
    if (failed) return;
    const origin = focusedRetry.current;
    focusedRetry.current = null;
    if (!origin || document.activeElement !== document.body) return;
    if (origin === 'sheet' && open) {
      const row = openList.current?.querySelector<HTMLElement>(':scope > li');
      (row ?? sheetTitle.current)?.focus();
    } else if (origin === 'card' && !open) {
      const target = trigger.current ?? dashboardHeading?.current;
      if (target) target.focus();
      else setInlineEmptyFocused(true);
    }
  }, [failed, open, dashboardHeading]);
  const focusAfterConfirm = useRef<{
    button: HTMLButtonElement;
    neighbors: string[];
  } | null>(null);
  useEffect(() => {
    if (!open) focusAfterConfirm.current = null;
  }, [open]);
  // Advances when this sheet closes or the page unmounts.
  const sheetVisit = useRef(0);
  useEffect(() => {
    if (!open) return;
    const visit = sheetVisit;
    return () => {
      visit.current += 1;
    };
  }, [open]);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [running, setBusy] = useState<string | null>(null);
  const actionOrigin = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<{
    item: UpgradeCheckItem;
    action: string;
  } | null>(null);
  const [botDirectory, setBotDirectory] = useState<{
    workspace: string;
    account: string;
    names: Record<string, string>;
  } | null>(null);

  const items = useMemo(() => data?.items ?? [], [data]);
  const openItems = items.filter((item) => !item.confirmed);
  const confirmedItems = items.filter((item) => item.confirmed);

  const allowsItemActions = (item: UpgradeCheckItem) =>
    canManage && !(dashboardHeading && item.confirmed);
  const pendingItem =
    pending && currentList
      ? items.find(
          (item) =>
            item.id === pending.item.id &&
            allowsItemActions(item) &&
            item.actions.includes(pending.action),
        )
      : null;
  useEffect(() => {
    if (pending && !pendingItem) setPending(null);
  }, [pending, pendingItem]);

  const waitingForList =
    submitted !== null && openItems.some((item) => item.id === submitted);
  const busy =
    running ??
    (waitingForList ? `${submitted}:confirm` : currentList ? null : 'refresh');

  useLayoutEffect(() => {
    if (submitted === null || waitingForList) return;
    const origin = focusAfterConfirm.current;
    focusAfterConfirm.current = null;
    setSubmitted(null);
    if (
      !open ||
      !origin ||
      (document.activeElement !== document.body &&
        document.activeElement !== origin.button)
    )
      return;
    const rows = Array.from(
      openList.current?.querySelectorAll<HTMLLIElement>(':scope > li') ?? [],
    );
    const byId = new Map(rows.map((row) => [row.dataset.checkId, row]));
    const nextId = origin.neighbors.find((id) => byId.has(id));
    const next = nextId ? byId.get(nextId) : rows[0];
    (next ?? retryButton.current ?? sheetTitle.current)?.focus();
  }, [open, submitted, waitingForList]);

  useEffect(() => {
    if (!open || !workspace || !account) return;
    let active = true;
    backendClient
      .getBots()
      .then((response) => {
        if (!active) return;
        setBotDirectory({
          workspace,
          account,
          names: Object.fromEntries(
            (response.bots ?? [])
              .filter((bot) => bot.uuid)
              .map((bot) => [bot.uuid as string, bot.name]),
          ),
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, workspace, account]);

  const loadError = (inSheet: boolean) =>
    failed && (
      <div
        role="alert"
        className="flex items-center justify-between gap-2 text-sm"
      >
        {t(
          data?.items.length
            ? 'adminNav.dashboard.pendingStale'
            : 'adminNav.dashboard.pendingFailed',
        )}
        <Button
          ref={inSheet ? retryButton : undefined}
          onFocus={() => {
            focusedRetry.current = inSheet ? 'sheet' : 'card';
          }}
          onBlur={() => {
            focusedRetry.current = null;
          }}
          className="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          size="sm"
          variant="ghost"
          aria-disabled={loading}
          onClick={() => {
            if (!loading) reload();
          }}
        >
          {t('common.retry')}
        </Button>
      </div>
    );

  if (
    !dashboardHeading &&
    !open &&
    !openItems.length &&
    !(failed && currentWorkspace?.permissions.includes('resource.view'))
  )
    return inlineEmptyFocused ? (
      <p
        tabIndex={-1}
        ref={focusInlineResult}
        onBlur={() => setInlineEmptyFocused(false)}
        className="w-fit rounded text-sm text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t(k('empty'))}
      </p>
    ) : null;

  const botName = (uuid?: string) => {
    if (!uuid) return t(k('unknownBot'));
    if (
      botDirectory &&
      botDirectory.workspace === workspace &&
      botDirectory.account === account
    )
      return botDirectory.names[uuid] || uuid;
    return uuid;
  };

  const run = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await work();
      changed();
      return true;
    } catch (error) {
      toast.error(t(k('failed'), { error: errorMessage(error) }));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const act = async (item: UpgradeCheckItem, action: string) => {
    let taskStarted = false;
    const ok = await run(`${item.id}:${action}`, async () => {
      const result = await backendClient.runUpgradeCheckAction(item.id, action);
      taskStarted = result?.task_id != null;
    });
    if (ok)
      toast.success(
        t(k(taskStarted ? 'taskStarted' : 'actionDone'), {
          action: t(k(`actions.${action}`)),
        }),
      );
  };

  const confirmOne = async (
    item: UpgradeCheckItem,
    button: HTMLButtonElement,
  ) => {
    if (busy !== null) return;
    const ids = openItems.map((candidate) => candidate.id);
    const index = ids.indexOf(item.id);
    focusAfterConfirm.current =
      document.activeElement === button
        ? {
            button,
            neighbors: [
              ...ids.slice(index + 1),
              ...ids.slice(0, index).reverse(),
            ],
          }
        : null;
    setSubmitted(item.id);
    const ok = await run(`${item.id}:confirm`, () =>
      backendClient.confirmUpgradeCheck(item.id),
    );
    if (!ok) {
      focusAfterConfirm.current = null;
      setSubmitted(null);
    }
  };

  const confirmAll = async () => {
    if (busy !== null) return;
    const visit = sheetVisit.current;
    if (await run('all', () => backendClient.confirmAllUpgradeChecks())) {
      toast.success(t(k('allConfirmed')));
      // Keep the page the user moved to while the request was running.
      if (sheetVisit.current === visit) setView(null);
    }
  };

  const describe = (item: UpgradeCheckItem) => {
    const params = item.params ?? {};
    switch (item.code) {
      case 'command_prefix_changed':
        return t(k('items.command_prefix_changed.body'), {
          bot: botName(params.bot_uuid),
          prefixes: (params.original_prefixes ?? []).join(' '),
        });
      case 'plugin_command_collision':
        return t(
          k(
            params.essential_installed
              ? 'items.plugin_command_collision.bodyEssential'
              : 'items.plugin_command_collision.body',
          ),
          {
            names: (params.names ?? []).map((name) => `/${name}`).join(' '),
          },
        );
      case 'command_admin_missing':
        return t(k('items.command_admin_missing.body'), {
          bot: botName(params.bot_uuid),
        });
      case 'command_plugin_enabled':
        return t(k('items.command_plugin_enabled.body'), {
          bot: botName(params.bot_uuid),
          plugin: params.plugin,
          scope: (params.scopes ?? []).includes(null)
            ? t(k('scopeDefault'))
            : t(k('scopeRoutes'), { count: params.scopes?.length ?? 0 }),
        });
      case 'equivalent_route_policies':
        return t(k('items.equivalent_route_policies.body'), {
          bot: botName(params.bot_uuid),
          count: params.route_ids?.length ?? 0,
        });
      case 'chat_settings_moved':
        return t(k('items.chat_settings_moved.body'), {
          bot: botName(params.bot_uuid),
          count: params.routes?.length ?? 0,
        });
      default:
        return item.code;
    }
  };

  const links = (item: UpgradeCheckItem) => {
    const uuid = item.params?.bot_uuid;
    if (!uuid) return null;
    const base = `/home/bots?id=${encodeURIComponent(uuid)}`;
    const target =
      item.code === 'command_admin_missing'
        ? { href: `${base}&tab=sessions`, label: k('links.admins') }
        : item.code === 'chat_settings_moved' ||
            item.code === 'equivalent_route_policies'
          ? { href: `${base}&section=policy`, label: k('links.policy') }
          : { href: `${base}&section=plugins`, label: k('links.commands') };
    return (
      <Button asChild variant="ghost" size="sm" className="h-7 px-2">
        <Link
          to={target.href}
          ref={item.id === returnId ? returnLink : undefined}
          onClick={(event) => {
            if (!dashboardHeading) {
              setView(null);
            } else if (
              event.button === 0 &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.shiftKey
            ) {
              setView(view, item.confirmed || saved?.expanded, item.id);
            }
          }}
        >
          {t(target.label)}
          <ArrowUpRight className="size-3.5" />
        </Link>
      </Button>
    );
  };

  const renderItem = (item: UpgradeCheckItem) => (
    <li
      key={item.id}
      data-check-id={item.id}
      tabIndex={item.confirmed ? undefined : -1}
      className="space-y-2 rounded-lg border bg-card p-3 focus-visible:ring-2 focus-visible:ring-ring"
      data-testid={`upgrade-check-${item.code}`}
    >
      <div className="flex items-start gap-2">
        {item.confirmed ? (
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" />
        ) : (
          <span
            aria-hidden="true"
            className="mt-1.5 size-2 shrink-0 rounded-full bg-amber-500"
          />
        )}
        <div className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
          <p className="text-sm font-medium">
            {t(k(`items.${item.code}.title`), { defaultValue: item.code })}
          </p>
          <p className="text-sm text-muted-foreground">{describe(item)}</p>
          {item.code === 'equivalent_route_policies' &&
            item.params?.changes_unrouted_commands && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                {t(k('items.equivalent_route_policies.unroutedCommands'))}
              </p>
            )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pl-6">
        {allowsItemActions(item) &&
          item.actions.map((action) => (
            <Button
              key={action}
              size="sm"
              variant="outline"
              className="h-7"
              disabled={busy !== null}
              onClick={(event) => {
                if (CONFIRMED_ACTIONS.has(action)) {
                  actionOrigin.current = event.currentTarget;
                  setPending({ item, action });
                } else {
                  void act(item, action);
                }
              }}
            >
              {busy === `${item.id}:${action}` && (
                <Loader2 className="size-3.5 animate-spin" />
              )}
              {t(k(`actions.${action}`), { defaultValue: action })}
            </Button>
          ))}
        {links(item)}
        {canManage && !item.confirmed && (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto h-7"
            disabled={busy !== null && busy !== `${item.id}:confirm`}
            aria-disabled={busy !== null}
            onBlur={(event) => {
              if (
                event.relatedTarget &&
                focusAfterConfirm.current?.button === event.currentTarget
              )
                focusAfterConfirm.current = null;
            }}
            onClick={(event) => void confirmOne(item, event.currentTarget)}
          >
            {busy === `${item.id}:confirm` ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Check className="size-3.5" />
            )}
            {t(k(`items.${item.code}.keep`), {
              defaultValue: t(k('acknowledge')),
            })}
          </Button>
        )}
      </div>
    </li>
  );

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(next) =>
          setView(next ? (openItems.length ? 'pending' : 'confirmed') : null)
        }
      >
        {loadError(false)}
        {openItems.length > 0 ||
        (dashboardHeading && confirmedItems.length > 0) ? (
          <div
            className={
              openItems.length > 0
                ? 'flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm dark:border-amber-900/60 dark:bg-amber-950/30'
                : 'flex flex-wrap items-center justify-between gap-2 text-sm'
            }
            data-testid="upgrade-checks-banner"
          >
            {openItems.length > 0 && (
              <Sparkles className="size-4 shrink-0 text-amber-600" />
            )}
            <span className="min-w-0 flex-1">
              {openItems.length > 0
                ? t(k('banner'), { count: openItems.length })
                : t(k('empty'))}
            </span>
            <SheetTrigger asChild>
              <Button
                ref={attachTrigger}
                type="button"
                size="sm"
                variant={openItems.length > 0 ? 'outline' : 'link'}
                className="min-h-8 max-w-full whitespace-normal pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              >
                {openItems.length > 0
                  ? t(k('review'))
                  : t(k('viewConfirmed'), { count: confirmedItems.length })}
              </Button>
            </SheetTrigger>
          </div>
        ) : dashboardHeading && !failed ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t(loading ? 'common.loading' : k('empty'))}
          </p>
        ) : null}
        <SheetContent
          className="flex w-full flex-col gap-0 p-0 sm:max-w-lg pointer-coarse:[&_:is(button,a)]:min-h-11 pointer-coarse:[&_:is(button,a)]:min-w-11 pointer-coarse:[&>button]:top-2 pointer-coarse:[&>button]:right-2 pointer-coarse:[&>button]:grid pointer-coarse:[&>button]:place-items-center"
          onOpenAutoFocus={(event) => {
            if (!returnId) return;
            event.preventDefault();
            waitingForLink.current = loading && !returnLink.current;
            (returnLink.current ?? sheetTitle.current)?.focus();
          }}
          onCloseAutoFocus={(event) => {
            if (preserveMovedFocus(event)) return;
            if (!trigger.current && dashboardHeading?.current) {
              event.preventDefault();
              dashboardHeading.current.focus({ preventScroll: true });
            }
          }}
        >
          <SheetHeader className="border-b p-5 pointer-coarse:pr-16">
            <SheetTitle
              ref={sheetTitle}
              onBlur={() => {
                waitingForLink.current = false;
              }}
              tabIndex={-1}
              className="w-fit rounded focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t(k('title'))}
            </SheetTitle>
            <SheetDescription>
              {historyOnly
                ? t(k('confirmedSection'), { count: confirmedItems.length })
                : t(k('description'))}
            </SheetDescription>
          </SheetHeader>
          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-4 p-5">
              {loadError(true)}
              {loading && !data && <Skeleton className="h-24 w-full" />}
              {historyOnly ? (
                <ul className="space-y-2">{confirmedItems.map(renderItem)}</ul>
              ) : (
                <>
                  {openItems.length === 0 && data && !failed && (
                    <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                      {t(k('empty'))}
                    </p>
                  )}
                  <ul ref={openList} className="space-y-2">
                    {openItems.map(renderItem)}
                  </ul>
                  {confirmedItems.length > 0 && (
                    <Collapsible
                      key={openItems.length === 0 ? 'confirmed' : 'pending'}
                      defaultOpen={
                        openItems.length === 0 ||
                        Boolean(dashboardHeading && saved?.expanded)
                      }
                      onOpenChange={
                        dashboardHeading
                          ? (expanded) => setView('pending', expanded)
                          : undefined
                      }
                    >
                      <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                        <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
                        {t(k('confirmedSection'), {
                          count: confirmedItems.length,
                        })}
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <ul className="mt-2 space-y-2">
                          {confirmedItems.map(renderItem)}
                        </ul>
                      </CollapsibleContent>
                    </Collapsible>
                  )}
                </>
              )}
            </div>
          </ScrollArea>
          {!historyOnly && canManage && openItems.length > 0 && (
            <SheetFooter className="border-t p-4">
              <Button
                disabled={busy !== null && busy !== 'all'}
                aria-disabled={busy !== null}
                onClick={confirmAll}
              >
                {busy === 'all' && <Loader2 className="size-4 animate-spin" />}
                {t(k('confirmAll'))}
              </Button>
            </SheetFooter>
          )}
        </SheetContent>
      </Sheet>
      <AlertDialog
        open={pending !== null}
        onOpenChange={(value) => {
          if (!value) setPending(null);
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            const origin = actionOrigin.current;
            actionOrigin.current = null;
            if (preserveMovedFocus(event)) return;
            const target =
              origin?.isConnected && !origin.disabled
                ? origin
                : (retryButton.current ?? sheetTitle.current);
            if (target) {
              event.preventDefault();
              target.focus();
            }
          }}
          className="max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending && t(k(`actions.${pending.action}`))}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending &&
                t(k(`confirm.${pending.action}`), {
                  bot: botName(pending.item.params?.bot_uuid),
                  plugin: pending.item.params?.plugin,
                  count: pending.item.params?.route_ids?.length ?? 0,
                })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="pointer-coarse:[&>button]:min-h-11 pointer-coarse:[&>button]:min-w-11">
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={!pendingItem}
              onClick={() => {
                if (pending && pendingItem)
                  void act(pendingItem, pending.action);
                setPending(null);
              }}
            >
              {t('common.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

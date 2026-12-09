// The sidebar's content follows paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/Sidebar.tsx and SidebarAccountMenu.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ./third_party/paperclip/LICENSE): nav rows, the grouped task list and an
// account menu at the bottom.
// Modified for AsBot: it sits in the product's one shell (AppShell with the
// shadcn/ui Sidebar in its `inset` variant, the page a raised panel beside the
// sidebar as in the WorkBuddy reference), so it folds to icons, becomes a drawer below 768px and
// can be resized like the administration sidebar; rows and the brand row take
// the shell's measured sizes; a framed "New task" button heads the rows as in
// the approved cobalt drafts (dev-docs/digital-employee/frontend-baseline.md,
// wb4); companies, plugins, projects, swipe gestures,
// banners and the breadcrumb bar are dropped; the tab's title counts the tasks
// with an unread reply; a skip link leads keyboard users past the sidebar;
// texts are translated.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import {
  BotIcon,
  CalendarClockIcon,
  FolderIcon,
  HouseIcon,
  LogOutIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarInset,
  useSidebar,
} from '@/components/ui/sidebar';
import { NavGroup, type NavItem } from '@/components/layout/nav-group';
import AppShell from '@/components/shell/app-shell';
import {
  ShellAccountTrigger,
  ShellBrandRow,
  ShellCollapseButton,
  ShellIconButton,
} from '@/components/shell/shell-sidebar';
import { isSupportAdminSession } from '@/app/infra/http';
import { buildDocumentTitle } from '@/hooks/useDocumentTitle';
import { getToken, logout, subscribeToken } from './api';
import { CommandPalette, PALETTE_SHORTCUT } from './components/command-palette';
import { SettingsDialog } from './components/settings-dialog';
import { TaskList } from './components/task-list';
import LoadErrorState from '@/components/LoadErrorState';
import { errorText } from './errors';
import { WorkbenchProvider, useWorkbench } from './context';

export default function WorkbenchLayout() {
  const token = useSyncExternalStore(subscribeToken, getToken);
  useEffect(() => {
    // Account changes in another tab require fresh drafts, lists and run state.
    function reloadSession(event: StorageEvent) {
      if (
        event.storageArea === localStorage &&
        (event.key === 'token' || event.key === null)
      )
        window.location.reload();
    }
    window.addEventListener('storage', reloadSession);
    return () => window.removeEventListener('storage', reloadSession);
  }, []);
  if (!token) return <Navigate to="/login" replace />;
  // Account routes reject a support admin token with a 401, which would end
  // the session; a support admin has no employee record anyway.
  if (isSupportAdminSession()) return <Navigate to="/home" replace />;
  return (
    <WorkbenchProvider>
      <WorkbenchShell />
    </WorkbenchProvider>
  );
}

function WorkbenchShell() {
  const { t } = useTranslation();
  const { bots, botsError, refreshBots, tasks } = useWorkbench();
  const [paletteOpen, setPaletteOpen] = useState(false);

  // The tab's title counts the tasks with an unread reply.
  const title = buildDocumentTitle(t('workbench.title'));
  const unread = tasks?.filter((task) => task.unread).length ?? 0;
  useEffect(() => {
    document.title = unread ? `(${unread}) ${title}` : title;
    return () => {
      document.title = title;
    };
  }, [title, unread]);

  return (
    <AppShell>
      {/* The first tab stop: past the sidebar's rows and tasks to the page.
          `not-sr-only` resets the padding, so the padding is set on focus. */}
      <a
        href="#workbench-main"
        data-testid="workbench-skip"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('workbench-main')?.focus();
        }}
        className="bg-background text-primary focus-visible:ring-ring/50 shadow-raised sr-only z-50 rounded-xl text-sm font-medium outline-none focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:px-4 focus:py-2 focus-visible:ring-2"
      >
        {t('workbench.nav.skipToContent')}
      </a>
      <WorkbenchSidebar onSearch={() => setPaletteOpen(true)} />
      <SidebarInset id="workbench-main" tabIndex={-1} className="outline-none">
        {bots === null && botsError && (
          <LoadErrorState
            compact
            title={t('workbench.bots.loadFailed')}
            description={errorText(t, botsError)}
            onRetry={refreshBots}
          />
        )}
        <Outlet />
      </SidebarInset>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </AppShell>
  );
}

/** The employee's entries of the product's one navigation, and their recent tasks. */
function WorkbenchSidebar({ onSearch }: { onSearch: () => void }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();
  const items: NavItem[] = [
    {
      key: 'home',
      title: t('workbench.nav.home'),
      icon: <HouseIcon />,
      to: '/workbench',
      active: pathname === '/workbench',
    },
    {
      key: 'bots',
      title: t('workbench.nav.bots'),
      icon: <BotIcon />,
      to: '/workbench/bots',
      active: pathname.startsWith('/workbench/bots'),
    },
    {
      key: 'schedules',
      title: t('workbench.nav.schedules'),
      icon: <CalendarClockIcon />,
      to: '/workbench/schedules',
      active: pathname.startsWith('/workbench/schedules'),
    },
    {
      key: 'files',
      title: t('workbench.nav.files'),
      icon: <FolderIcon />,
      to: '/workbench/files',
      active: pathname.startsWith('/workbench/files'),
    },
  ];
  return (
    <Sidebar collapsible="icon" variant="inset">
      <div
        data-testid="workbench-rail"
        className="flex min-h-0 flex-1 flex-col"
      >
        <ShellBrandRow
          actions={
            <>
              <SearchButton onClick={onSearch} />
              <ShellCollapseButton />
            </>
          }
        />
        <div className="px-3 pb-3 group-data-[collapsible=icon]:px-2">
          <Button
            asChild
            variant="outline"
            className="border-border bg-background text-primary hover:bg-accent hover:text-accent-foreground h-10 w-full gap-1.5 rounded-xl text-sm font-medium shadow-card group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:rounded-lg group-data-[collapsible=icon]:p-0"
          >
            <Link
              to="/workbench"
              data-testid="workbench-new-task"
              aria-label={t('workbench.nav.newTask')}
              title={t('workbench.nav.newTask')}
              onClick={() => {
                if (isMobile) setOpenMobile(false);
              }}
            >
              <PlusIcon className="size-4" aria-hidden="true" />
              <span className="group-data-[collapsible=icon]:hidden">
                {t('workbench.nav.newTask')}
              </span>
            </Link>
          </Button>
        </div>
        {/* The list fades out above the account row, so a row cut by it reads
            as more to scroll; the padding lets the last row clear the fade. */}
        <SidebarContent className="gap-0 [mask-image:linear-gradient(to_bottom,#000_calc(100%-2rem),transparent)]">
          <nav aria-label={t('workbench.title')}>
            <NavGroup items={items} />
          </nav>
          <div className="mt-3 min-h-0 pb-8 group-data-[collapsible=icon]:hidden">
            <TaskList />
          </div>
        </SidebarContent>
        <SidebarFooter className="border-sidebar-border border-t p-2">
          <AccountMenu />
        </SidebarFooter>
      </div>
    </Sidebar>
  );
}

function SearchButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <ShellIconButton
      label={t('workbench.palette.button', { shortcut: PALETTE_SHORTCUT })}
      onClick={() => {
        if (isMobile) setOpenMobile(false);
        onClick();
      }}
      data-testid="workbench-search"
      aria-keyshortcuts="Control+K Meta+K"
    >
      <SearchIcon />
    </ShellIconButton>
  );
}

function AccountMenu() {
  const { t } = useTranslation();
  const { me } = useWorkbench();
  const { isMobile } = useSidebar();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const name = me?.user_name ?? '';
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <ShellAccountTrigger
            name={name}
            data-testid="workbench-account"
            aria-label={t('workbench.account.menu')}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side={isMobile ? 'top' : 'right'}
          align="end"
          sideOffset={8}
          className="w-56 rounded-xl p-1.5"
        >
          <DropdownMenuLabel className="font-normal">
            <div className="truncate text-sm font-medium">{name}</div>
            {me ? (
              <div className="text-muted-foreground truncate text-xs">
                {t('workbench.account.userId', { id: me.user_id })}
              </div>
            ) : null}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            data-testid="workbench-settings-open"
            className="rounded-lg"
            onSelect={() => setSettingsOpen(true)}
          >
            <SettingsIcon />
            {t('workbench.account.settings')}
          </DropdownMenuItem>
          <DropdownMenuItem className="rounded-lg" onSelect={logout}>
            <LogOutIcon />
            {t('workbench.account.logout')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  );
}

// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/Layout.tsx, Sidebar.tsx and SidebarAccountMenu.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ./third_party/paperclip/LICENSE).
// Modified for AsBot: a resizable, collapsible rail with the workbench title,
// a search button for the command palette, four nav rows (new task, digital
// employees, scheduled tasks, files), the
// grouped task list and an account menu that shows the employee, opens the
// settings dialog and signs out; below 768px the rail moves into the mobile
// drawer (the shadcn/ui Sheet) behind a top bar with the menu, search and
// new-task buttons, and any navigation closes it; companies,
// plugins, projects, the swipe gestures, the bottom nav, banners and the
// breadcrumb bar are dropped; the tab's title counts the tasks with an unread
// reply; texts are translated.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import {
  BotIcon,
  BriefcaseBusinessIcon,
  CalendarClockIcon,
  ChevronsUpDownIcon,
  FolderIcon,
  LogOutIcon,
  MenuIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
} from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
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
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { buildDocumentTitle } from '@/hooks/useDocumentTitle';
import { cn } from '@/lib/utils';
import { getToken, logout, subscribeToken } from './api';
import { CommandPalette, PALETTE_SHORTCUT } from './components/command-palette';
import { SettingsDialog } from './components/settings-dialog';
import { SidebarNavItem } from './components/sidebar-nav-item';
import { SidebarShell } from './components/sidebar-shell';
import { TaskList } from './components/task-list';
import { WorkbenchProvider, useWorkbench } from './context';

const RAIL_SIZES = { default: 240, min: 208, max: 420 };
const RAIL_OPEN_KEY = 'workbench_rail_open';

export default function WorkbenchLayout() {
  const token = useSyncExternalStore(subscribeToken, getToken);
  if (!token) return <Navigate to="/workbench/login" replace />;
  return (
    <WorkbenchProvider>
      <WorkbenchShell />
    </WorkbenchProvider>
  );
}

function WorkbenchShell() {
  const { t } = useTranslation();
  const { tasks } = useWorkbench();
  const isMobile = useIsMobile();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = () => setPaletteOpen(true);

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
    <div
      className={cn(
        'bg-background text-foreground flex h-dvh overflow-clip',
        isMobile && 'flex-col',
      )}
    >
      {isMobile ? (
        <MobileNav onSearch={openPalette} />
      ) : (
        <DesktopRail onSearch={openPalette} />
      )}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Outlet />
      </main>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

/** The resizable rail, or a 48px strip with three buttons while it is collapsed. */
function DesktopRail({ onSearch }: { onSearch: () => void }) {
  const { t } = useTranslation();
  const [railOpen, setRailOpen] = useState(
    () => localStorage.getItem(RAIL_OPEN_KEY) !== '0',
  );
  const setRail = (open: boolean) => {
    localStorage.setItem(RAIL_OPEN_KEY, open ? '1' : '0');
    setRailOpen(open);
  };
  return (
    <>
      <SidebarShell
        open={railOpen}
        storageKey="workbench_rail_width"
        sizes={RAIL_SIZES}
        resizeLabel={t('workbench.rail.resize')}
        className={railOpen ? 'border-border border-r' : undefined}
      >
        <Rail onCollapse={() => setRail(false)} onSearch={onSearch} />
      </SidebarShell>
      {railOpen ? null : (
        <div
          data-testid="workbench-rail-collapsed"
          className="border-border bg-sidebar flex w-12 shrink-0 flex-col items-center gap-1 border-r py-2"
        >
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setRail(true)}
            aria-label={t('workbench.rail.expand')}
            title={t('workbench.rail.expand')}
            className="text-muted-foreground size-8"
          >
            <PanelLeftOpenIcon />
          </Button>
          <SearchButton onClick={onSearch} />
          <NewTaskButton />
        </div>
      )}
    </>
  );
}

/**
 * Below 768px: a top bar with the menu, search and new-task buttons, and the
 * rail in a sheet over the page (a modal dialog: Esc and the backdrop close it,
 * focus stays inside and returns to the menu button). The sheet stays open only
 * for the location it was opened at, so following any link in it, or from the
 * palette, closes it.
 */
function MobileNav({ onSearch }: { onSearch: () => void }) {
  const { t } = useTranslation();
  const location = useLocation();
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const open = openedAt === location.key;
  const close = () => setOpenedAt(null);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => setOpenedAt(next ? location.key : null)}
    >
      <div
        data-testid="workbench-topbar"
        className="border-border bg-sidebar flex h-12 shrink-0 items-center gap-1 border-b px-2"
      >
        <SheetTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('workbench.rail.expand')}
            title={t('workbench.rail.expand')}
            data-testid="workbench-menu"
            className="text-muted-foreground size-8 shrink-0"
          >
            <MenuIcon />
          </Button>
        </SheetTrigger>
        <span className="min-w-0 flex-1 truncate px-1 text-sm font-semibold">
          {t('workbench.title')}
        </span>
        <SearchButton onClick={onSearch} />
        <NewTaskButton />
      </div>
      <SheetContent
        side="left"
        aria-describedby={undefined}
        data-testid="workbench-drawer"
        className="w-72 max-w-[85vw] gap-0 p-0 [&>button]:hidden"
      >
        <SheetTitle className="sr-only">{t('workbench.title')}</SheetTitle>
        <Rail onCollapse={close} onSearch={onSearch} />
      </SheetContent>
    </Sheet>
  );
}

function NewTaskButton() {
  const { t } = useTranslation();
  return (
    <Button
      asChild
      variant="ghost"
      size="icon"
      className="text-muted-foreground size-8 shrink-0"
    >
      <Link
        to="/workbench"
        aria-label={t('workbench.nav.newTask')}
        title={t('workbench.nav.newTask')}
      >
        <SquarePenIcon />
      </Link>
    </Button>
  );
}

function SearchButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  const label = t('workbench.palette.button', { shortcut: PALETTE_SHORTCUT });
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={onClick}
      data-testid="workbench-search"
      aria-label={label}
      aria-keyshortcuts="Control+K Meta+K"
      title={label}
      className="text-muted-foreground size-8 shrink-0"
    >
      <SearchIcon />
    </Button>
  );
}

function Rail({
  onCollapse,
  onSearch,
}: {
  onCollapse: () => void;
  onSearch: () => void;
}) {
  const { t } = useTranslation();
  return (
    <aside
      data-testid="workbench-rail"
      className="bg-sidebar flex h-full min-h-0 w-full flex-col"
    >
      <div className="flex h-12 shrink-0 items-center gap-2 pr-2 pl-4">
        <span className="bg-primary text-primary-foreground flex size-6 shrink-0 items-center justify-center rounded-md">
          <BriefcaseBusinessIcon className="size-3.5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
          {t('workbench.title')}
        </span>
        <SearchButton onClick={onSearch} />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onCollapse}
          aria-label={t('workbench.rail.collapse')}
          title={t('workbench.rail.collapse')}
          className="text-muted-foreground size-8 shrink-0"
        >
          <PanelLeftCloseIcon />
        </Button>
      </div>
      <nav
        aria-label={t('workbench.title')}
        className="flex shrink-0 flex-col gap-0.5 pb-2"
      >
        <SidebarNavItem
          to="/workbench"
          end
          label={t('workbench.nav.newTask')}
          icon={SquarePenIcon}
        />
        <SidebarNavItem
          to="/workbench/bots"
          label={t('workbench.nav.bots')}
          icon={BotIcon}
        />
        <SidebarNavItem
          to="/workbench/schedules"
          label={t('workbench.nav.schedules')}
          icon={CalendarClockIcon}
        />
        <SidebarNavItem
          to="/workbench/files"
          label={t('workbench.nav.files')}
          icon={FolderIcon}
        />
      </nav>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
        <TaskList />
      </div>
      <AccountMenu />
    </aside>
  );
}

function AccountMenu() {
  const { t } = useTranslation();
  const { me } = useWorkbench();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const name = me?.user_name ?? '';
  return (
    <div className="border-border shrink-0 border-t p-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-testid="workbench-account"
            aria-label={t('workbench.account.menu')}
            className="text-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[state=open]:bg-sidebar-accent flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] font-medium transition-colors"
          >
            <Avatar className="size-6">
              <AvatarFallback className="text-[11px]">
                {Array.from(name)[0] ?? ''}
              </AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <ChevronsUpDownIcon
              className="text-muted-foreground size-3.5 shrink-0"
              aria-hidden="true"
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-56">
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
            onSelect={() => setSettingsOpen(true)}
          >
            <SettingsIcon />
            {t('workbench.account.settings')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={logout}>
            <LogOutIcon />
            {t('workbench.account.logout')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}

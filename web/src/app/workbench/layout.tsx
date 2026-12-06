// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/Layout.tsx, Sidebar.tsx and SidebarAccountMenu.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ./third_party/paperclip/LICENSE).
// Modified for AsBot: a resizable, collapsible rail with the workbench title,
// a search button for the command palette, four nav rows (new task, digital
// employees, scheduled tasks, files), the
// grouped task list and an account menu that shows the employee, opens the
// settings dialog and signs out; companies, plugins, projects, mobile drawers,
// banners and the breadcrumb bar are dropped; texts are translated.
import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, Outlet } from 'react-router-dom';
import {
  BotIcon,
  BriefcaseBusinessIcon,
  CalendarClockIcon,
  ChevronsUpDownIcon,
  FolderIcon,
  LogOutIcon,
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
  const [railOpen, setRailOpen] = useState(
    () => localStorage.getItem(RAIL_OPEN_KEY) !== '0',
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const setRail = (open: boolean) => {
    localStorage.setItem(RAIL_OPEN_KEY, open ? '1' : '0');
    setRailOpen(open);
  };
  const openPalette = () => setPaletteOpen(true);

  return (
    <div className="bg-background text-foreground flex h-dvh overflow-clip">
      <SidebarShell
        open={railOpen}
        storageKey="workbench_rail_width"
        sizes={RAIL_SIZES}
        resizeLabel={t('workbench.rail.resize')}
        className={railOpen ? 'border-border border-r' : undefined}
      >
        <Rail onCollapse={() => setRail(false)} onSearch={openPalette} />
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
          <SearchButton onClick={openPalette} />
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="text-muted-foreground size-8"
          >
            <Link
              to="/workbench"
              aria-label={t('workbench.nav.newTask')}
              title={t('workbench.nav.newTask')}
            >
              <SquarePenIcon />
            </Link>
          </Button>
        </div>
      )}
      <main className="flex min-w-0 flex-1 flex-col">
        <Outlet />
      </main>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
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

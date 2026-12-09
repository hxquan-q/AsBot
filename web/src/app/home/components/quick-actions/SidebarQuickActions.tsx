import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useSidebar } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { WorkspaceQuotaTooltip } from '@/app/home/components/workspace-quota/WorkspaceQuotaTooltip';
import type { SettingsSection } from '@/app/home/components/settings-dialog/SettingsDialog';
import GlobalSearchDialog from './GlobalSearchDialog';
import { type CreateOption, useCreateOptions } from './useCreateOptions';

const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function CreateMenuItem({
  option,
  onPick,
}: {
  option: CreateOption;
  onPick: (option: CreateOption) => void;
}) {
  const disabled = option.quota?.disabled ?? false;
  const tile = (
    <Button
      type="button"
      variant="ghost"
      disabled={disabled}
      data-create-option={option.id}
      onClick={() => onPick(option)}
      className="h-auto min-h-9 w-full justify-start gap-3 whitespace-normal px-3 py-2 text-start font-normal"
    >
      <span className="shrink-0 text-muted-foreground">{option.icon}</span>
      {option.label}
    </Button>
  );
  if (!option.quota) return tile;
  return (
    <WorkspaceQuotaTooltip
      quota={option.quota}
      resource={option.label}
      side="right"
    >
      {tile}
    </WorkspaceQuotaTooltip>
  );
}

/**
 * Sidebar row under the workspace switcher: a square search button (opens the
 * global search palette, also on ⌘K / Ctrl+K) and a wide "New" button that
 * opens a menu of everything the member can create.
 */
export default function SidebarQuickActions({
  onOpenSettings,
}: {
  onOpenSettings: (section: SettingsSection) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile, state } = useSidebar();
  const { canCreate, options } = useCreateOptions();
  const [searchOpen, setSearchOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const collapsed = state === 'collapsed' && !isMobile;
  const shortcut = isMac ? '⌘K' : 'Ctrl K';

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() === 'k' &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey
      ) {
        event.preventDefault();
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function go(route: string) {
    navigate(route);
    if (isMobile) setOpenMobile(false);
  }

  function pick(option: CreateOption) {
    setCreateOpen(false);
    go(option.route);
  }

  const primary = options.filter((option) => option.tier === 'primary');
  const advanced = options.filter((option) => option.tier === 'advanced');

  const searchButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={t('sidebar.search')}
      aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
      data-testid="sidebar-search-button"
      onClick={() => setSearchOpen(true)}
      className={cn(
        'size-8 shrink-0 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground',
        !canCreate &&
          'h-8 w-full justify-start gap-2.5 px-3 font-normal group-data-[collapsible=icon]:w-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0',
      )}
    >
      <Search className="size-4" />
      {!canCreate && (
        <>
          <span className="text-[15px] group-data-[collapsible=icon]:hidden">
            {t('sidebar.search')}
          </span>
          <kbd className="ml-auto text-[10px] font-sans text-muted-foreground group-data-[collapsible=icon]:hidden">
            {shortcut}
          </kbd>
        </>
      )}
    </Button>
  );

  return (
    <>
      <div
        className="flex items-center gap-1 px-2 pt-1 pb-0.5 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-1 group-data-[collapsible=icon]:px-0"
        data-testid="sidebar-quick-actions"
      >
        {canCreate && (
          <Popover open={createOpen} onOpenChange={setCreateOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                aria-label={t('sidebar.create')}
                data-testid="sidebar-create-button"
                className="hover:bg-sidebar-accent data-[state=open]:bg-sidebar-accent h-8 min-w-0 flex-1 justify-start gap-2.5 px-3 text-[15px] font-normal group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
              >
                <Plus className="size-4" />
                <span className="truncate group-data-[collapsible=icon]:hidden">
                  {t('sidebar.create')}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side={collapsed ? 'right' : 'bottom'}
              align="start"
              sideOffset={6}
              className="max-h-[var(--radix-popover-content-available-height)] w-64 overflow-y-auto p-1"
              data-testid="sidebar-create-menu"
            >
              <div className="grid">
                {primary.map((option) => (
                  <CreateMenuItem
                    key={option.id}
                    option={option}
                    onPick={pick}
                  />
                ))}
              </div>
              <details className="group/advanced mt-1 border-t pt-1">
                <summary className="flex min-h-9 cursor-pointer list-none items-center gap-3 rounded-md px-3 text-sm text-muted-foreground hover:bg-accent focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 group-open/advanced:rotate-90"
                  />
                  {t('adminNav.groups.advanced')}
                </summary>
                <div className="grid">
                  {advanced.map((option) => (
                    <CreateMenuItem
                      key={option.id}
                      option={option}
                      onPick={pick}
                    />
                  ))}
                </div>
              </details>
            </PopoverContent>
          </Popover>
        )}

        <Tooltip>
          <TooltipTrigger asChild>{searchButton}</TooltipTrigger>
          <TooltipContent side={collapsed ? 'right' : 'bottom'}>
            {t('sidebar.search')}
            <span className="ml-2 opacity-70">{shortcut}</span>
          </TooltipContent>
        </Tooltip>
      </div>

      <GlobalSearchDialog
        open={searchOpen}
        onOpenChange={setSearchOpen}
        createOptions={options}
        onNavigate={go}
        onOpenSettings={onOpenSettings}
      />
    </>
  );
}

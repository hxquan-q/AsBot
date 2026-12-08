import {
  useCallback,
  useEffect,
  useRef,
  useState,
  lazy,
  Suspense,
} from 'react';
import { SidebarChildVO } from '@/app/home/components/home-sidebar/HomeSidebarChild';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { sidebarConfigList } from '@/app/home/components/home-sidebar/sidbarConfigList';
import { BrandMark, PRODUCT_NAME } from '@/components/shell/brand';
import {
  ShellAccountTrigger,
  ShellBrandRow,
  ShellCollapseButton,
} from '@/components/shell/shell-sidebar';
import { systemInfo, httpClient } from '@/app/infra/http/HttpClient';
import {
  clearUserInfo,
  getCloudServiceClientSync,
  useCurrentWorkspace,
  useWorkspaceBootstrap,
} from '@/app/infra/http';
import { useTranslation } from 'react-i18next';
import {
  Moon,
  Sun,
  Monitor,
  ChevronsUpDown,
  CircleHelp,
  Lightbulb,
  LogOut,
  Star,
  ArrowUp,
  Zap,
  Sparkles,
} from 'lucide-react';
import { useTheme } from '@/components/providers/theme-provider';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { LanguageSelector } from '@/components/ui/language-selector';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import WorkspaceSwitcher, {
  OPEN_WORKSPACE_SETTINGS_EVENT,
} from '@/app/home/components/workspace-settings/WorkspaceSwitcher';
import WorkspacePlanBadge from '@/app/home/components/workspace-settings/WorkspacePlanBadge';
const CloudPlansDialog = lazy(
  () => import('@/app/home/components/workspace-settings/CloudPlansDialog'),
);
import NewVersionDialog from '@/app/home/components/new-version-dialog/NewVersionDialog';
import SettingsDialog, {
  SettingsSection,
  SETTINGS_ACTION_BY_SECTION,
  SETTINGS_SECTION_BY_ACTION,
  useSettingsNavItems,
} from '@/app/home/components/settings-dialog/SettingsDialog';
import { GitHubRelease } from '@/app/infra/http/CloudServiceClient';
import {
  type ChangelogRelease,
  fetchLangBotChangelog,
} from '@/app/infra/http/LangBotChangelog';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarMenu,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FeedbackPopoverContent } from './FeedbackPopover';
import SidebarQuickActions from '@/app/home/components/quick-actions/SidebarQuickActions';
import { SidebarDailyMessageQuota } from '@/app/home/components/workspace-quota/DailyMessageQuotaMeter';
import { useOpenCloudPlansListener } from '@/app/home/components/workspace-quota/useDailyMessageQuota';
import { SidebarGuide } from './SidebarGuide';
import { useAdminNav } from './useAdminNav';
import { NavGroup } from '@/components/layout/nav-group';
import { isCoreUpdate } from '@/app/utils/coreVersion';

// Discord brand glyph (lucide-react has no Discord icon).
function DiscordIcon({ className }: { className?: string }) {
  return (
    <svg
      role="img"
      viewBox="0 0 24 24"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z" />
    </svg>
  );
}

const SCROLL_HINT_BOTTOM_THRESHOLD = 40;

function findSidebarChildForPath(pathname: string): SidebarChildVO | undefined {
  const matchedChild =
    sidebarConfigList.find((childConfig) => childConfig.route === pathname) ||
    sidebarConfigList.find((childConfig) =>
      pathname.startsWith(childConfig.route + '/'),
    );
  if (matchedChild) return matchedChild;

  // Keep the legacy Pipeline URL usable after Pipelines and Agents were
  // unified under the Processors section.
  // The "use this prompt" page applies a prompt to a Pipeline / Agent.
  if (
    pathname === '/home/workflows' ||
    pathname === '/home/pipelines' ||
    pathname.startsWith('/home/pipelines/') ||
    pathname === '/home/use-prompt' ||
    pathname === '/home/use-workflow'
  ) {
    return sidebarConfigList.find(
      (childConfig) => childConfig.id === 'pipelines',
    );
  }

  if (
    pathname === '/home/mcp' ||
    pathname === '/home/skills' ||
    pathname === '/home/plugin-pages' ||
    pathname.startsWith('/home/mcp/') ||
    pathname.startsWith('/home/skills/') ||
    pathname.startsWith('/home/plugin-pages/')
  ) {
    return sidebarConfigList.find(
      (childConfig) => childConfig.id === 'plugins',
    );
  }

  if (
    pathname === '/home/add-extension' ||
    pathname.startsWith('/home/add-extension/')
  ) {
    return sidebarConfigList.find(
      (childConfig) => childConfig.id === 'add-extension',
    );
  }

  return undefined;
}

export default function HomeSidebar({
  onSelectedChangeAction,
}: {
  onSelectedChangeAction: (sidebarChild: SidebarChildVO) => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const pathname = location.pathname;
  const [searchParams] = useSearchParams();
  const { isMobile, state: sidebarState } = useSidebar();

  useEffect(() => {
    handleRouteChange(pathname);
  }, [pathname]);

  useEffect(() => {
    const action = searchParams.get('action');
    if (action && SETTINGS_SECTION_BY_ACTION[action]) {
      setSettingsSection(SETTINGS_SECTION_BY_ACTION[action]);
      setSettingsOpen(true);
    }
  }, [searchParams]);

  const [selectedChild, setSelectedChild] = useState<SidebarChildVO>();
  const { theme, setTheme } = useTheme();
  const { t } = useTranslation();
  const currentWorkspace = useCurrentWorkspace();
  const workspaces = useWorkspaceBootstrap();
  const showWorkspaceSwitcher =
    workspaces.length > 1 ||
    currentWorkspace?.workspace.source === 'cloud_projection';
  // The account menu lists every settings section the dialog shows, in its order.
  const { navItems: settingsNavItems } = useSettingsNavItems();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] =
    useState<SettingsSection>('models');
  const [latestRelease, setLatestRelease] = useState<GitHubRelease | null>(
    null,
  );
  const [changelogReleases, setChangelogReleases] = useState<
    ChangelogRelease[]
  >([]);
  const [hasNewVersion, setHasNewVersion] = useState(false);
  const [versionDialogOpen, setVersionDialogOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [cloudPlansOpen, setCloudPlansOpen] = useState(false);
  const openCloudPlansDialog = useCallback(() => setCloudPlansOpen(true), []);
  // Quota views elsewhere (Debug Chat, settings) open the plans dialog here.
  useOpenCloudPlansListener(openCloudPlansDialog);
  // Quota emails link to /home/monitoring?open=plans.
  useEffect(() => {
    if (searchParams.get('open') !== 'plans' || !currentWorkspace) return;
    if (currentWorkspace.workspace.source === 'cloud_projection') {
      setCloudPlansOpen(true);
    }
    const next = new URLSearchParams(searchParams);
    next.delete('open');
    const query = next.toString();
    navigate(`${location.pathname}${query ? `?${query}` : ''}`, {
      replace: true,
    });
  }, [searchParams, currentWorkspace, location.pathname, navigate]);
  const [userEmail, setUserEmail] = useState<string>('');
  const [starCount, setStarCount] = useState<number | null>(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const navigationContentRef = useRef<HTMLDivElement | null>(null);
  const [showScrollHint, setShowScrollHint] = useState(false);

  function scrollNavigationToBottom() {
    const contentEl = navigationContentRef.current;
    if (!contentEl) return;

    const maxScrollTop = contentEl.scrollHeight - contentEl.clientHeight;
    contentEl.scrollTo({
      top: maxScrollTop,
      behavior: 'smooth',
    });
    setShowScrollHint(false);

    window.setTimeout(() => {
      if (contentEl.scrollTop < maxScrollTop - 2) {
        contentEl.scrollTop = maxScrollTop;
      }
      setShowScrollHint(false);
    }, 250);
  }
  function openSettings(section: SettingsSection) {
    setSettingsSection(section);
    setSettingsOpen(true);
    const params = new URLSearchParams(searchParams.toString());
    params.set('action', SETTINGS_ACTION_BY_SECTION[section]);
    navigate(`${pathname}?${params.toString()}`, {
      preventScrollReset: true,
    });
  }

  useEffect(() => {
    const openWorkspaceSettings = () => openSettings('workspace');
    window.addEventListener(
      OPEN_WORKSPACE_SETTINGS_EVENT,
      openWorkspaceSettings,
    );
    return () =>
      window.removeEventListener(
        OPEN_WORKSPACE_SETTINGS_EVENT,
        openWorkspaceSettings,
      );
  });

  // The navigation opens settings sections as pages; ?action= links, the
  // account menu and the assistant open them over the current page.
  const navGroups = useAdminNav({ selectedId: selectedChild?.id });

  function handleSettingsSectionChange(section: SettingsSection) {
    setSettingsSection(section);
    const params = new URLSearchParams(searchParams.toString());
    params.set('action', SETTINGS_ACTION_BY_SECTION[section]);
    navigate(`${pathname}?${params.toString()}`, {
      preventScrollReset: true,
    });
  }

  function handleSettingsOpenChange(open: boolean) {
    setSettingsOpen(open);
    if (!open) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('action');
      const newUrl = params.toString()
        ? `${pathname}?${params.toString()}`
        : pathname;
      navigate(newUrl, { preventScrollReset: true });
    }
  }

  useEffect(() => {
    initSelect();

    const storedEmail = localStorage.getItem('userEmail');
    if (storedEmail) {
      setUserEmail(storedEmail);
    } else {
      httpClient
        .getUserInfo()
        .then((info) => {
          setUserEmail(info.user);
          localStorage.setItem('userEmail', info.user);
        })
        .catch(() => {});
    }

    // Cloud edition is updated centrally by the operator, so end users should
    // not see a "new version available" prompt in the sidebar. Skip the GitHub
    // release check entirely for edition=cloud.
    if (systemInfo?.edition !== 'cloud') {
      const currentVersion = systemInfo?.version;
      // Release notes come from the curated changelog on langbot.app. The
      // Space-cached GitHub releases are only a fallback when that feed is
      // unreachable, so the update prompt keeps working.
      fetchLangBotChangelog()
        .then((releases) => {
          if (releases.length === 0) throw new Error('empty changelog feed');
          setChangelogReleases(releases);
          if (currentVersion) {
            setHasNewVersion(isCoreUpdate(releases[0].version, currentVersion));
          }
        })
        .catch((changelogError) => {
          console.warn(
            'Failed to fetch langbot.app changelog, falling back to GitHub releases:',
            changelogError,
          );
          return getCloudServiceClientSync()
            .getLangBotReleases()
            .then((releases) => {
              if (releases && releases.length > 0) {
                const latestStable = releases.find(
                  (r) => !r.prerelease && !r.draft,
                );
                const latest = latestStable || releases[0];
                setLatestRelease(latest);
                if (currentVersion && latest.tag_name) {
                  setHasNewVersion(
                    isCoreUpdate(latest.tag_name, currentVersion),
                  );
                }
              }
            });
        })
        .catch((error) => {
          console.error('Failed to fetch releases:', error);
        });
    }

    getCloudServiceClientSync()
      .getGitHubRepoInfo()
      .then((info) => {
        if (info?.repo?.stargazers_count != null) {
          setStarCount(info.repo.stargazers_count);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const contentEl = navigationContentRef.current;
    if (!contentEl) return;

    let animationFrame = 0;
    const updateScrollHint = () => {
      cancelAnimationFrame(animationFrame);
      animationFrame = requestAnimationFrame(() => {
        const hasHiddenContent =
          contentEl.scrollTop + contentEl.clientHeight <
          contentEl.scrollHeight - SCROLL_HINT_BOTTOM_THRESHOLD;
        setShowScrollHint(hasHiddenContent);
      });
    };

    updateScrollHint();
    contentEl.addEventListener('scroll', updateScrollHint, { passive: true });

    const resizeObserver = new ResizeObserver(updateScrollHint);
    resizeObserver.observe(contentEl);
    if (contentEl.firstElementChild) {
      resizeObserver.observe(contentEl.firstElementChild);
    }

    const mutationObserver = new MutationObserver(updateScrollHint);
    mutationObserver.observe(contentEl, {
      childList: true,
      subtree: true,
      attributes: true,
    });

    window.addEventListener('resize', updateScrollHint);

    return () => {
      cancelAnimationFrame(animationFrame);
      contentEl.removeEventListener('scroll', updateScrollHint);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener('resize', updateScrollHint);
    };
  }, []);

  // Update selected state + notify parent without navigating
  function selectChild(child: SidebarChildVO) {
    setSelectedChild(child);
    onSelectedChangeAction(child);
  }

  // User click: update state AND navigate
  function handleChildClick(child: SidebarChildVO) {
    selectChild(child);
    navigate(child.route);
  }

  function initSelect() {
    const currentPath = pathname;
    const matchedChild = findSidebarChildForPath(currentPath);
    if (matchedChild) {
      // Route already matches — just select without navigating (preserves ?id= query params)
      selectChild(matchedChild);
    } else {
      // No match — redirect to the first route under /home
      const defaultChild =
        sidebarConfigList.find((c) => c.route.startsWith('/home')) ??
        sidebarConfigList[0];
      handleChildClick(defaultChild);
    }
  }

  function handleRouteChange(pathname: string) {
    if (!pathname.startsWith('/home')) return;
    const routeSelectChild = findSidebarChildForPath(pathname);
    if (routeSelectChild) {
      setSelectedChild(routeSelectChild);
      onSelectedChangeAction(routeSelectChild);
    }
  }

  function handleLogout() {
    clearUserInfo();
    localStorage.removeItem('token');
    localStorage.removeItem('userEmail');
    window.location.href = '/login';
  }

  // Get the initial letter for user avatar
  const userInitial = userEmail ? userEmail.charAt(0).toUpperCase() : 'U';

  return (
    <>
      <Sidebar collapsible="icon">
        {/* Header: sidebar-07 team-switcher pattern. With several Workspaces
            (or on Cloud) the logo block itself is the Workspace switcher, so
            the quick-action row below stays the only button row. */}
        {showWorkspaceSwitcher ? (
          <ShellBrandRow
            actions={<ShellCollapseButton />}
            brand={
              <WorkspaceSwitcher
                side={
                  sidebarState === 'collapsed' && !isMobile ? 'right' : 'bottom'
                }
                trigger={
                  <button
                    type="button"
                    title={currentWorkspace?.workspace.name}
                    aria-label={t('workspace.switchWorkspace')}
                    data-testid="sidebar-workspace-switcher"
                    className="hover:bg-sidebar-accent data-[state=open]:bg-sidebar-accent -ml-2 flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left outline-none focus-visible:ring-2 group-data-[collapsible=icon]:ml-0 group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0"
                  >
                    <span className="relative shrink-0">
                      <BrandMark />
                      {hasNewVersion && (
                        <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-sidebar bg-red-500" />
                      )}
                    </span>
                    <div className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-[15px] font-semibold">
                          {currentWorkspace?.workspace.name}
                        </span>
                        {currentWorkspace?.workspace.source ===
                          'cloud_projection' && (
                          <span className="shrink-0 [&>*]:h-4 [&>*]:px-1 [&>*]:py-0 [&>*]:text-[0.6rem]">
                            <WorkspacePlanBadge
                              planName={currentWorkspace.plan_name}
                            />
                          </span>
                        )}
                      </div>
                      <span className="truncate text-xs text-muted-foreground">
                        {PRODUCT_NAME}
                        {systemInfo?.version ? ` · ${systemInfo.version}` : ''}
                      </span>
                    </div>
                    <ChevronsUpDown className="ml-auto size-4 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden" />
                  </button>
                }
                footer={
                  <>
                    {currentWorkspace?.workspace.source ===
                      'cloud_projection' && (
                      <DropdownMenuItem
                        className="gap-2 px-2"
                        onClick={() => setCloudPlansOpen(true)}
                      >
                        <ArrowUp className="size-4" />
                        {t('workspace.upgradePlan')}
                      </DropdownMenuItem>
                    )}
                    {systemInfo?.edition !== 'cloud' &&
                      (changelogReleases.length > 0 || hasNewVersion) && (
                        <DropdownMenuItem
                          className="gap-2 px-2"
                          onClick={() => setVersionDialogOpen(true)}
                        >
                          <Sparkles className="size-4" />
                          <span className="flex-1">
                            {t('version.whatsNewInCurrent')}
                          </span>
                          {hasNewVersion && (
                            <Badge className="h-4 bg-red-500 px-1 py-0 text-[0.6rem] text-white">
                              {t('plugins.new')}
                            </Badge>
                          )}
                        </DropdownMenuItem>
                      )}
                  </>
                }
              />
            }
          />
        ) : (
          <ShellBrandRow
            actions={
              <>
                {systemInfo?.version ? (
                  <button
                    type="button"
                    title={`${PRODUCT_NAME} ${
                      systemInfo?.edition === 'cloud'
                        ? t('sidebar.editionCloud')
                        : t('sidebar.editionCommunity')
                    } · ${t('version.whatsNewInCurrent')}`}
                    disabled={
                      systemInfo?.edition === 'cloud' ||
                      (changelogReleases.length === 0 && !hasNewVersion)
                    }
                    onClick={() => setVersionDialogOpen(true)}
                    data-testid="sidebar-version"
                    className="text-muted-foreground hover:text-foreground relative rounded-md px-1.5 py-0.5 text-xs tabular-nums disabled:pointer-events-none"
                  >
                    {systemInfo.version}
                    {hasNewVersion && (
                      <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-red-500" />
                    )}
                  </button>
                ) : null}
                <ShellCollapseButton />
              </>
            }
          />
        )}
        <SidebarQuickActions onOpenSettings={openSettings} />

        {/* Navigation items grouped by section */}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          <SidebarContent ref={navigationContentRef} className="min-h-0 pb-8">
            {navGroups.map((group) => (
              <NavGroup key={group.title} {...group} />
            ))}
          </SidebarContent>
          <button
            type="button"
            onClick={scrollNavigationToBottom}
            disabled={!showScrollHint}
            aria-label={t('sidebar.scrollToBottom')}
            aria-hidden={!showScrollHint}
            tabIndex={showScrollHint ? 0 : -1}
            className={cn(
              'absolute inset-x-0 bottom-2 z-10 mx-auto flex w-fit justify-center rounded-full transition-opacity duration-200 group-data-[collapsible=icon]:hidden',
              showScrollHint
                ? 'pointer-events-auto opacity-100'
                : 'pointer-events-none opacity-0',
            )}
          >
            <span className="flex size-7 items-center justify-center rounded-full border border-sidebar-border bg-sidebar/95 text-sidebar-foreground/70 shadow-sm backdrop-blur transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
              <ChevronDown className="size-4" />
            </span>
          </button>
        </div>

        {/* Footer */}
        <SidebarFooter className="p-2">
          <SidebarDailyMessageQuota />
          {/* User menu using sidebar-07 nav-user DropdownMenu pattern */}
          <SidebarMenu>
            <SidebarMenuItem>
              <DropdownMenu open={userMenuOpen} onOpenChange={setUserMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <ShellAccountTrigger
                    name={userEmail || t('common.accountOptions')}
                    title={t('common.accountOptions')}
                  />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  // Scrolls on short screens without a scrollbar gutter beside the entries.
                  className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  side={isMobile ? 'bottom' : 'right'}
                  align="end"
                  sideOffset={4}
                >
                  {/* User info header */}
                  <DropdownMenuLabel className="p-0 font-normal">
                    <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                      <Avatar className="h-8 w-8 rounded-lg">
                        <AvatarFallback className="rounded-lg bg-primary text-primary-foreground text-xs">
                          {userInitial}
                        </AvatarFallback>
                      </Avatar>
                      <div className="grid flex-1 text-left text-sm leading-tight">
                        <span className="truncate font-medium">
                          {userEmail || t('common.accountOptions')}
                        </span>
                      </div>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />

                  {/* Language & Theme row */}
                  <div className="flex items-center gap-2 px-1 py-1">
                    <LanguageSelector triggerClassName="flex-1" />
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() =>
                        setTheme(
                          theme === 'light'
                            ? 'dark'
                            : theme === 'dark'
                              ? 'system'
                              : 'light',
                        )
                      }
                      className="h-9 w-9 shrink-0"
                    >
                      {theme === 'light' && (
                        <Sun className="h-[1.2rem] w-[1.2rem]" />
                      )}
                      {theme === 'dark' && (
                        <Moon className="h-[1.2rem] w-[1.2rem]" />
                      )}
                      {theme === 'system' && (
                        <Monitor className="h-[1.2rem] w-[1.2rem]" />
                      )}
                    </Button>
                  </div>
                  <DropdownMenuSeparator />

                  {/* Every settings section, in the order of the settings dialog. */}
                  {(['workspace', 'personal'] as const).map((group) => (
                    <DropdownMenuGroup key={group}>
                      <DropdownMenuLabel className="py-1 text-xs font-normal text-muted-foreground">
                        {t(`settingsDialog.groups.${group}`)}
                      </DropdownMenuLabel>
                      {settingsNavItems
                        .filter((item) => item.group === group)
                        .map((item) => (
                          <DropdownMenuItem
                            key={item.id}
                            data-settings-entry={item.id}
                            className="py-1"
                            onClick={() => {
                              setUserMenuOpen(false);
                              openSettings(item.id);
                            }}
                          >
                            {item.icon}
                            {item.label}
                          </DropdownMenuItem>
                        ))}
                    </DropdownMenuGroup>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuItem
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigate('/wizard');
                      }}
                    >
                      <Zap className="text-blue-500" />
                      {t('sidebar.quickStart')}
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />

                  {/* External links */}
                  <DropdownMenuGroup>
                    <DropdownMenuItem
                      onClick={() => {
                        const language =
                          localStorage.getItem('langbot_language');
                        if (language === 'zh-Hans' || language === 'zh-Hant') {
                          window.open(
                            'https://langbot.app/docs/zh/insight/guide',
                            '_blank',
                          );
                        } else {
                          window.open(
                            'https://langbot.app/docs/en/insight/guide',
                            '_blank',
                          );
                        }
                      }}
                    >
                      <CircleHelp />
                      {t('common.helpDocs')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        setUserMenuOpen(false);
                        setFeedbackOpen(true);
                      }}
                    >
                      <Lightbulb />
                      {t('common.featureRequest')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        window.open(
                          'https://github.com/langbot-app/LangBot',
                          '_blank',
                        );
                      }}
                    >
                      <Star
                        className={cn(
                          'text-yellow-500',
                          userMenuOpen && 'animate-twinkle',
                        )}
                      />
                      <span className="flex-1">{t('common.starOnGitHub')}</span>
                      {starCount != null && (
                        <Badge variant="secondary" className="ml-auto text-xs">
                          {starCount >= 1000
                            ? `${(starCount / 1000).toFixed(1)}k`
                            : starCount}
                        </Badge>
                      )}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        window.open('https://discord.gg/wdNEHETs87', '_blank');
                      }}
                    >
                      <DiscordIcon className="text-[#5865F2]" />
                      {t('common.joinDiscord')}
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />

                  {/* Logout */}
                  <DropdownMenuItem onClick={() => handleLogout()}>
                    <LogOut />
                    {t('common.logout')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>

      <Dialog open={feedbackOpen} onOpenChange={setFeedbackOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-[380px]">
          <DialogHeader className="sr-only">
            <DialogTitle>{t('monitoring.feedback.title')}</DialogTitle>
            <DialogDescription>
              {t('monitoring.feedback.description')}
            </DialogDescription>
          </DialogHeader>
          <FeedbackPopoverContent onSubmitted={() => setFeedbackOpen(false)} />
        </DialogContent>
      </Dialog>

      {currentWorkspace && (
        <Suspense fallback={null}>
          <CloudPlansDialog
            open={cloudPlansOpen}
            onOpenChange={setCloudPlansOpen}
            workspace={currentWorkspace}
            spaceURL={systemInfo.cloud_service_url}
          />
        </Suspense>
      )}
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={handleSettingsOpenChange}
        section={settingsSection}
        onSectionChange={handleSettingsSectionChange}
      />
      <NewVersionDialog
        open={versionDialogOpen}
        onOpenChange={setVersionDialogOpen}
        currentVersion={systemInfo?.version}
        releases={changelogReleases}
        fallbackRelease={latestRelease}
      />
      <SidebarGuide />
    </>
  );
}

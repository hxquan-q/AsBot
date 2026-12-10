import HomeSidebar from '@/app/home/components/home-sidebar/HomeSidebar';
import SurveyWidget from '@/app/home/components/survey/SurveyWidget';
import InFlightMonitor from '@/app/home/components/inflight/InFlightMonitor';
import GitHubStarPrompt from '@/app/home/components/star-prompt/GitHubStarPrompt';
import { PageHeaderContext } from '@/components/shell/shell-bar';
import AppShell from '@/components/shell/app-shell';
import WorkspaceAssistant from '@/app/home/components/assistant/WorkspaceAssistant';
import React, {
  useState,
  useCallback,
  useMemo,
  useEffect,
  Suspense,
} from 'react';
import { SidebarChildVO } from '@/app/home/components/home-sidebar/HomeSidebarChild';
import {
  settingsSectionRoute,
  useSettingsNavItems,
} from '@/app/home/components/settings-dialog/SettingsDialog';
import {
  SidebarDataProvider,
  useSidebarData,
} from '@/app/home/components/home-sidebar/SidebarDataContext';
import { I18nObject } from '@/app/infra/entities/common';
import {
  bootstrapWorkspaceSession,
  systemInfo,
  initializeSystemInfo,
  isSupportAdminSession,
  useCurrentWorkspace,
} from '@/app/infra/http';
import { useNavigate, useLocation } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { extractI18nObject } from '@/i18n/I18nProvider';
import { CircleHelp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SidebarInset } from '@/components/ui/sidebar';
import { ShellBarSlot, ShellHeader } from '@/components/shell/shell-header';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import {
  PluginInstallTaskProvider,
  PluginInstallProgressDialog,
} from '@/app/home/plugins/components/plugin-install-task';
import { cn } from '@/lib/utils';
import { setDocumentTitle } from '@/hooks/useDocumentTitle';
import {
  consumeDeepLink,
  rememberDeepLink,
} from '@/app/infra/pending-deep-link';
import { ContentLoading, PageLoading } from '@/components/RouteLoading';
import BetaBadge from '@/app/home/components/beta/BetaBadge';

// Routes that belong to the "Extensions" section
const EXTENSIONS_ROUTES = [
  '/home/extensions',
  '/home/add-extension',
  '/home/mcp',
  '/home/skills',
  '/home/plugin-pages',
];

// Map a /home route to the i18n key for its type-level title. Used as a robust
// fallback for the document title on direct page loads, before the sidebar's
// onSelectedChange has populated the local `title` state. Detail routes reuse
// the section key (prefix match), e.g. /home/mcp?id=... -> mcp.title.
const HOME_TITLE_KEYS: { match: (path: string) => boolean; key: string }[] = [
  { match: (p) => p.startsWith('/home/monitoring'), key: 'monitoring.title' },
  { match: (p) => p.startsWith('/home/schedules'), key: 'schedules.title' },
  {
    match: (p) => p.startsWith('/home/digital-employees'),
    key: 'asbot.digitalEmployees.title',
  },
  { match: (p) => p.startsWith('/home/bots'), key: 'bots.title' },
  { match: (p) => p.startsWith('/home/agents'), key: 'agents.title' },
  { match: (p) => p.startsWith('/home/pipelines'), key: 'pipelines.title' },
  { match: (p) => p.startsWith('/home/use-prompt'), key: 'usePrompt.title' },
  {
    match: (p) => p.startsWith('/home/use-workflow'),
    key: 'workflows.market.useTitle',
  },
  {
    match: (p) => p.startsWith('/home/add-extension'),
    key: 'sidebar.addExtension',
  },
  { match: (p) => p.startsWith('/home/extensions'), key: 'plugins.title' },
  { match: (p) => p.startsWith('/home/mcp'), key: 'mcp.title' },
  { match: (p) => p.startsWith('/home/knowledge'), key: 'knowledge.title' },
  { match: (p) => p.startsWith('/home/skills'), key: 'skills.title' },
  {
    match: (p) => p.startsWith('/home/plugin-pages'),
    key: 'sidebar.pluginPages',
  },
  { match: (p) => p.startsWith('/home/settings'), key: 'settingsDialog.title' },
];

function isExtensionsRoute(pathname: string): boolean {
  return EXTENSIONS_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(route + '/'),
  );
}

// The reference administration pages keep their content in one centred
// 1096px column (dev-docs/digital-employee/frontend-baseline.md, R3); list
// pages narrow it to 848px themselves (R2).
const HOME_CONTENT_MAX_WIDTH = 'max-w-[1096px]';

export default function HomeLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const navigate = useNavigate();
  const location = useLocation();
  const currentWorkspace = useCurrentWorkspace();
  const [identityReady, setIdentityReady] = useState(false);

  // Resolve the instance, Account, and Workspace before mounting any
  // Workspace-owned page. The second system-info read uses the now-stable
  // selector and therefore returns the selected Workspace's wizard metadata.
  useEffect(() => {
    let cancelled = false;
    // A "use this prompt" link from LangBot Space must survive the login
    // redirect, so remember it until a Workspace is ready (LANG-787).
    rememberDeepLink(location.pathname, location.search);
    // Links in Workspace emails carry ?workspace=<uuid> to open that Workspace.
    const linkParams = new URLSearchParams(location.search);
    const linkedWorkspaceUuid = linkParams.get('workspace')?.trim() || '';
    linkParams.delete('workspace');
    const searchWithoutWorkspace = linkParams.toString()
      ? `?${linkParams.toString()}`
      : '';
    bootstrapWorkspaceSession(
      linkedWorkspaceUuid
        ? { preferredWorkspaceUuid: linkedWorkspaceUuid }
        : {},
    )
      .then(async (result) => {
        if (result.status === 'selection-required') {
          const returnTo = `${location.pathname}${searchWithoutWorkspace}`;
          navigate(
            `/workspaces/select?returnTo=${encodeURIComponent(returnTo)}`,
            { replace: true },
          );
          return false;
        }
        // An account in no Workspace is an employee's; the workbench is its home.
        if (result.status === 'unavailable') {
          navigate('/workbench', { replace: true });
          return false;
        }
        await initializeSystemInfo({ throwOnError: true });
        if (linkedWorkspaceUuid) {
          navigate(`${location.pathname}${searchWithoutWorkspace}`, {
            replace: true,
          });
          return false;
        }
        return true;
      })
      .then((ready) => {
        if (!cancelled && ready) setIdentityReady(true);
      })
      .catch(() => {
        if (!cancelled) navigate('/login', { replace: true });
      });
    return () => {
      cancelled = true;
    };
  }, [location.pathname, location.search, navigate]);

  // A read-only member may view resources but must not enter mutation-only
  // routes. The backend remains the authoritative authorization boundary.
  useEffect(() => {
    if (!identityReady || !currentWorkspace) return;
    if (currentWorkspace.permissions.includes('resource.manage')) return;

    const params = new URLSearchParams(location.search);
    const createOnlyRoute =
      location.pathname === '/home/add-extension' ||
      params.get('id') === 'new' ||
      (location.pathname === '/home/skills' &&
        params.get('action') === 'create');
    if (createOnlyRoute) {
      const fallback =
        location.pathname === '/home/add-extension'
          ? '/home/extensions'
          : location.pathname;
      navigate(fallback, { replace: true });
    }
  }, [
    currentWorkspace,
    identityReady,
    location.pathname,
    location.search,
    navigate,
  ]);

  useEffect(() => {
    if (!identityReady || systemInfo?.wizard_status === 'none') return;
    const pending = consumeDeepLink(location.pathname);
    if (pending) navigate(pending, { replace: true });
  }, [identityReady, location.pathname, navigate]);

  // Auto-redirect only after the Workspace bootstrap above has loaded the
  // selected Workspace's wizard state.
  useEffect(() => {
    if (!identityReady) return;
    if (systemInfo?.wizard_status === 'none' && !isSupportAdminSession()) {
      navigate('/wizard', { replace: true });
    }
  }, [identityReady, navigate]);

  // Same visual as the route-level Suspense fallback, so the hand-off from
  // chunk loading to Workspace bootstrap is seamless.
  if (!identityReady) return <PageLoading />;

  return (
    <SidebarDataProvider key={currentWorkspace?.workspace.uuid}>
      <PluginInstallTaskProvider>
        <HomeLayoutInner>{children}</HomeLayoutInner>
        <PluginInstallProgressDialog />
      </PluginInstallTaskProvider>
    </SidebarDataProvider>
  );
}

function HomeLayoutInner({ children }: { children: React.ReactNode }) {
  const [title, setTitle] = useState<string>('');
  const [helpLink, setHelpLink] = useState<I18nObject>({
    en_US: '',
    zh_Hans: '',
  });
  const { detailEntityName } = useSidebarData();
  const location = useLocation();
  const pathname = location.pathname;
  const { navItems: settingsNavItems } = useSettingsNavItems();
  // A settings section opened as a page is named after the section, as in
  // the navigation, rather than after Settings as a whole.
  const pageTitle =
    settingsNavItems.find((item) => settingsSectionRoute(item.id) === pathname)
      ?.label ?? title;
  // A canvas takes the whole surface; its controls go to the top bar.
  const canvas =
    pathname === '/home/workflows' &&
    new URLSearchParams(location.search).has('id');
  // A digital employee's page lays its settings and preview side by side.
  const wide =
    pathname === '/home/digital-employees' &&
    new URLSearchParams(location.search).has('id');
  const [pageHeader, setPageHeader] = useState<HTMLElement | null>(null);
  const { t } = useTranslation();

  const onSelectedChangeAction = useCallback((child: SidebarChildVO) => {
    setTitle(child.name);
    setHelpLink(child.helpLink);
  }, []);

  // Memoize the main content area to prevent re-renders when sidebar state changes
  const mainContent = useMemo(() => children, [children]);

  const resolvedHelpLink = extractI18nObject(helpLink);

  // Determine breadcrumb section label and default link based on current route
  const isExtensions = isExtensionsRoute(pathname);
  const sectionLabel = isExtensions
    ? t('sidebar.extensions')
    : t('sidebar.home');
  const sectionLink = isExtensions ? '/home/extensions' : '/home/monitoring';

  // Drive the browser tab title for the /home section. The type-level label
  // prefers the sidebar-provided `title`, falling back to a route-derived key on
  // direct page loads. When a sub-entity (plugin / MCP / pipeline / KB / skill)
  // is open, its name is prepended: "<entity> · <type> · LangBot".
  useEffect(() => {
    const routeEntry = HOME_TITLE_KEYS.find((e) => e.match(pathname));
    const fallbackType =
      routeEntry && t(routeEntry.key) !== routeEntry.key
        ? t(routeEntry.key)
        : null;
    const typeLabel = pageTitle || fallbackType;
    setDocumentTitle(detailEntityName, typeLabel);
  }, [pathname, pageTitle, detailEntityName, t]);

  return (
    <AppShell side={<WorkspaceAssistant />}>
      <Suspense fallback={<div />}>
        <HomeSidebar onSelectedChangeAction={onSelectedChangeAction} />
      </Suspense>

      <SidebarInset>
        <ShellHeader
          className={cn(
            canvas && '@container/header px-3 @max-3xl/header:gap-1',
          )}
          actions={
            <>
              <InFlightMonitor />
              <ShellBarSlot />
            </>
          }
        >
          <Breadcrumb className="min-w-0 shrink">
            {/* One line: a long name is shortened rather than wrapped. */}
            <BreadcrumbList className="flex-nowrap text-[15px]">
              <BreadcrumbItem
                className={cn('hidden md:block', canvas && 'md:hidden')}
              >
                <BreadcrumbLink asChild>
                  <Link to={sectionLink}>{sectionLabel}</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator
                className={cn('hidden md:block', canvas && 'md:hidden')}
              />
              <BreadcrumbItem
                className={cn('shrink-0', canvas && '@max-3xl/header:hidden')}
              >
                {/* On a detail page the list name leads back to the list. */}
                {detailEntityName && pageTitle ? (
                  <BreadcrumbLink asChild>
                    <Link to={pathname}>{pageTitle}</Link>
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage>{pageTitle}</BreadcrumbPage>
                )}
                {pathname.startsWith('/home/schedules') && <BetaBadge />}
              </BreadcrumbItem>
              {detailEntityName && (
                <>
                  <BreadcrumbSeparator
                    className={cn(canvas && '@max-3xl/header:hidden')}
                  />
                  <BreadcrumbItem className="min-w-0">
                    <BreadcrumbPage
                      className={cn(
                        'block truncate',
                        canvas && 'max-w-56 font-medium',
                      )}
                    >
                      {detailEntityName}
                    </BreadcrumbPage>
                    {pathname === '/home/workflows' && <BetaBadge />}
                  </BreadcrumbItem>
                </>
              )}
              {resolvedHelpLink && !canvas && (
                <>
                  <BreadcrumbItem>
                    <a
                      href={resolvedHelpLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <CircleHelp className="size-3.5" />
                    </a>
                  </BreadcrumbItem>
                </>
              )}
            </BreadcrumbList>
          </Breadcrumb>
          {canvas && (
            <div
              ref={setPageHeader}
              className="flex shrink-0 grow items-center gap-2 @max-3xl/header:gap-1"
            />
          )}
        </ShellHeader>

        <main
          className={cn(
            'min-h-0 min-w-0 flex-1 overflow-hidden',
            !canvas && 'px-4 pt-4 pb-6 sm:px-6 sm:pt-6 lg:pt-10',
          )}
        >
          <div
            className={cn(
              'mx-auto h-full w-full min-w-0',
              !canvas && !wide && HOME_CONTENT_MAX_WIDTH,
            )}
          >
            {/* Keep the shell (sidebar/header) visible while a lazily loaded
                page chunk is still downloading. */}
            <PageHeaderContext.Provider value={pageHeader}>
              <Suspense fallback={<ContentLoading />}>{mainContent}</Suspense>
            </PageHeaderContext.Provider>
          </div>
        </main>

        {/* AsBot: surveys and the GitHub star prompt are upstream services. */}
        {systemInfo.space_enabled && (
          <>
            <SurveyWidget />
            <GitHubStarPrompt />
          </>
        )}
      </SidebarInset>
    </AppShell>
  );
}

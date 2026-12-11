import { useLocation, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  BookMarked,
  Bot,
  CalendarClock,
  LayoutDashboard,
  PlusCircle,
  Puzzle,
  ShieldCheck,
  SquareUserRound,
  Users,
  Workflow,
} from 'lucide-react';
import type {
  NavCollapsible,
  NavGroupProps,
  NavItem,
  NavLink,
} from '@/components/layout/nav-group';
import BetaBadge from '@/app/home/components/beta/BetaBadge';
import {
  type SettingsSection,
  settingsSectionRoute,
  useSettingsNavItems,
} from '@/app/home/components/settings-dialog/SettingsDialog';
import { usePeopleAccess } from '@/app/home/employees/access';
import { useCurrentWorkspace } from '@/app/infra/http';
import { useSidebarData } from './SidebarDataContext';
import { sidebarConfigList } from './sidbarConfigList';

const PLUGIN_PAGES_ROUTE = '/home/plugin-pages';

function pluginIcon(iconURL: string) {
  return (
    <img
      src={iconURL}
      alt=""
      className="size-4 shrink-0 rounded-sm object-cover"
      onError={(event) => {
        event.currentTarget.style.display = 'none';
      }}
    />
  );
}

/**
 * The administration navigation: every page and settings section the member
 * may open, in groups. Lists of bots, processors and the like are on their
 * pages, not here.
 */
export function useAdminNav({
  selectedId,
}: {
  /** The sidebar config entry the current route belongs to. */
  selectedId: string | undefined;
}): NavGroupProps[] {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const workspace = useCurrentWorkspace();
  const { pluginPages } = useSidebarData();
  const { navItems: settingsItems } = useSettingsNavItems();

  const permissions = workspace?.permissions ?? [];
  const onPluginPage = pathname === PLUGIN_PAGES_ROUTE;

  function page(
    id: string,
    icon: NavLink['icon'],
    extra: { badge?: NavLink['badge'] } = {},
  ): NavItem {
    const config = sidebarConfigList.find((entry) => entry.id === id)!;
    return {
      key: id,
      title: config.name,
      to: config.route,
      icon,
      // A plugin's page belongs to the extensions entry only for the title.
      active: selectedId === id && !(id === 'plugins' && onPluginPage),
      guideId: id,
      ...extra,
    };
  }

  /** A settings section's page, or nothing when the member may not open it. */
  function section(id: SettingsSection, guideId?: string): NavItem[] {
    const item = settingsItems.find((entry) => entry.id === id);
    if (!item) return [];
    const to = settingsSectionRoute(id);
    return [
      {
        key: `settings:${id}`,
        title: item.label,
        icon: item.icon,
        to,
        active: pathname === to,
        guideId,
      },
    ];
  }

  // Business people exist in local mode only; admin members without a single administrator.
  const peopleAccess = usePeopleAccess();
  const canSeePeople = peopleAccess.manageEmployees || peopleAccess.viewMembers;

  const groups: NavGroupProps[] = [
    {
      title: t('adminNav.groups.operations'),
      items: [
        page('monitoring', <LayoutDashboard />),
        page('digital-employees', <SquareUserRound />),
        page('schedules', <CalendarClock />, {
          badge: (
            <BetaBadge className="ml-auto group-data-[collapsible=icon]:hidden" />
          ),
        }),
        ...section('alerts'),
        ...section('operationTrace'),
      ],
    },
    {
      title: t('adminNav.groups.people'),
      items: canSeePeople
        ? [page('employees', <Users />), page('roles', <ShieldCheck />)]
        : [],
    },
    {
      title: t('adminNav.groups.capabilities'),
      items: [
        ...section('models', 'models'),
        page('knowledge', <BookMarked />),
        page('plugins', <Puzzle />),
        ...(permissions.includes('resource.manage')
          ? [page('add-extension', <PlusCircle />)]
          : []),
      ],
    },
    {
      // The bots and processors a digital employee is made of, and every
      // other channel, for setups the digital employee page does not cover;
      // folded until opened or one of its pages is open.
      title: t('adminNav.groups.advanced'),
      collapsibleKey: 'advanced',
      items: [page('bots', <Bot />), page('pipelines', <Workflow />)],
    },
    {
      title: t('adminNav.groups.system'),
      items: [
        ...section('workspace'),
        ...section('executionEnvironment'),
        ...section('assistant'),
        ...section('apiIntegration', 'api-integration'),
        ...section('storageAnalysis'),
        ...section('account'),
      ],
    },
  ];

  if (pluginPages.length > 0) {
    const currentId = onPluginPage ? searchParams.get('id') : null;
    const byPlugin = new Map<
      string,
      { label: string; iconURL: string; pages: typeof pluginPages }
    >();
    for (const pluginPage of pluginPages) {
      const key = `${pluginPage.pluginAuthor}/${pluginPage.pluginName}`;
      if (!byPlugin.has(key)) {
        byPlugin.set(key, {
          label: pluginPage.pluginLabel,
          iconURL: pluginPage.pluginIconURL,
          pages: [],
        });
      }
      byPlugin.get(key)!.pages.push(pluginPage);
    }
    const route = (id: string) =>
      `${PLUGIN_PAGES_ROUTE}?id=${encodeURIComponent(id)}`;
    groups.push({
      title: t('sidebar.pluginPages'),
      tooltip: t('sidebar.pluginPagesTooltip'),
      items: Array.from(byPlugin.entries()).map(
        ([key, { label, iconURL, pages }]): NavItem => {
          // A plugin with one page is that page; with several it unfolds.
          if (pages.length === 1) {
            return {
              key: pages[0].id,
              title: pages[0].name,
              to: route(pages[0].id),
              icon: pluginIcon(iconURL),
              active: currentId === pages[0].id,
            };
          }
          const collapsible: NavCollapsible = {
            key,
            title: label,
            icon: pluginIcon(iconURL),
            items: pages.map((pluginPage) => ({
              key: pluginPage.id,
              title: pluginPage.name,
              to: route(pluginPage.id),
              active: currentId === pluginPage.id,
            })),
          };
          return collapsible;
        },
      ),
    });
  }

  return groups.filter((group) => group.items.length > 0);
}

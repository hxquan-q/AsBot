import { SidebarChildVO } from '@/app/home/components/home-sidebar/HomeSidebarChild';
import i18n from '@/i18n';
import {
  Zap,
  LayoutDashboard,
  Bot,
  Workflow,
  BookMarked,
  Puzzle,
  PlusCircle,
  CalendarClock,
  Settings,
  ShieldCheck,
  SquareUserRound,
  Users,
} from 'lucide-react';

const t = (key: string) => {
  return i18n.t(key);
};

export const sidebarConfigList = [
  // ── Quick Start ──
  new SidebarChildVO({
    id: 'wizard',
    name: t('sidebar.quickStart'),
    icon: <Zap />,
    route: '/wizard',
    description: t('wizard.sidebarDescription'),
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'standalone',
  }),

  // ── Home section ──
  new SidebarChildVO({
    id: 'monitoring',
    name: t('monitoring.title'),
    icon: <LayoutDashboard />,
    route: '/home/monitoring',
    description: t('monitoring.description'),
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'home',
  }),
  new SidebarChildVO({
    id: 'schedules',
    name: t('schedules.title'),
    icon: <CalendarClock />,
    route: '/home/schedules',
    description: t('schedules.description'),
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'home',
  }),
  new SidebarChildVO({
    id: 'digital-employees',
    name: t('asbot.digitalEmployees.title'),
    icon: <SquareUserRound />,
    route: '/home/digital-employees',
    description: t('asbot.digitalEmployees.description'),
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'home',
  }),
  new SidebarChildVO({
    id: 'bots',
    name: t('bots.title'),
    icon: <Bot />,
    route: '/home/bots',
    description: t('bots.description'),
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'home',
  }),
  new SidebarChildVO({
    id: 'pipelines',
    name: t('agents.title'),
    icon: <Workflow />,
    route: '/home/agents',
    description: t('agents.description'),
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'home',
  }),
  new SidebarChildVO({
    id: 'knowledge',
    name: t('knowledge.title'),
    icon: <BookMarked />,
    route: '/home/knowledge',
    description: t('knowledge.description'),
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'home',
  }),
  new SidebarChildVO({
    id: 'employees',
    name: t('peopleAdmin.title'),
    icon: <Users />,
    route: '/home/employees',
    description: t('peopleAdmin.description'),
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'home',
  }),
  new SidebarChildVO({
    id: 'roles',
    name: t('peopleAdmin.roles.title'),
    icon: <ShieldCheck />,
    route: '/home/roles',
    description: t('peopleAdmin.roles.description'),
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'home',
  }),
  // ── Extensions section ──
  new SidebarChildVO({
    id: 'plugins',
    name: t('sidebar.installedPlugins'),
    icon: <Puzzle />,
    route: '/home/extensions',
    description: t('plugins.description'),
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'extensions',
  }),
  new SidebarChildVO({
    id: 'add-extension',
    name: t('sidebar.addExtension'),
    icon: <PlusCircle />,
    route: '/home/add-extension',
    description: t('plugins.description'),
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'extensions',
  }),

  // ── Settings: a page per section, each linked from the navigation ──
  new SidebarChildVO({
    id: 'settings',
    name: t('settingsDialog.title'),
    icon: <Settings />,
    route: '/home/settings',
    description: '',
    helpLink: {
      en_US: '',
      zh_Hans: '',
    },
    section: 'home',
  }),
];

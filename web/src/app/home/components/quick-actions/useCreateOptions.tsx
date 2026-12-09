import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bot,
  BookMarked,
  CalendarClock,
  Server,
  Sparkles,
  SquareUserRound,
  Store,
  Workflow,
} from 'lucide-react';
import { useCurrentWorkspace } from '@/app/infra/http';
import {
  type WorkspaceQuotaItem,
  useWorkspaceQuotaStatus,
} from '@/app/home/components/workspace-quota/useWorkspaceQuotaStatus';

export interface CreateOption {
  id:
    | 'digital-employee'
    | 'bot'
    | 'agent'
    | 'knowledge'
    | 'schedule'
    | 'extension'
    | 'mcp'
    | 'skill';
  /** Everyday tasks are shown first in the creation menu. */
  tier: 'primary' | 'advanced';
  label: string;
  icon: ReactNode;
  route: string;
  quota?: WorkspaceQuotaItem;
}

/**
 * Everything the sidebar "New" button can create, in display order. Each
 * entry routes to the page the matching sidebar "+" already opens, so there
 * is a single creation flow per object type.
 */
export function useCreateOptions(): {
  canCreate: boolean;
  options: CreateOption[];
} {
  const { t } = useTranslation();
  const workspace = useCurrentWorkspace();
  const quota = useWorkspaceQuotaStatus();
  const canCreate = workspace?.permissions.includes('resource.manage') ?? false;
  const iconClass = 'size-4';

  const options: CreateOption[] = [
    {
      id: 'digital-employee',
      tier: 'primary',
      label: t('asbot.digitalEmployees.title'),
      icon: <SquareUserRound className={iconClass} />,
      route: '/home/digital-employees?action=create',
      quota: quota.bots,
    },
    {
      id: 'bot',
      tier: 'advanced',
      label: t('bots.title'),
      icon: <Bot className={iconClass} />,
      route: '/home/bots?id=new',
      quota: quota.bots,
    },
    {
      id: 'agent',
      tier: 'advanced',
      label: t('agents.title'),
      icon: <Workflow className={iconClass} />,
      route: '/home/agents?id=new',
      // The shared form also creates workflows, which have their own quota.
      quota:
        quota.pipelines.disabled && !quota.workflows.disabled
          ? quota.workflows
          : quota.pipelines,
    },
    {
      id: 'knowledge',
      tier: 'primary',
      label: t('knowledge.title'),
      icon: <BookMarked className={iconClass} />,
      route: '/home/knowledge?id=new',
      quota: quota.knowledgeBases,
    },
    {
      id: 'schedule',
      tier: 'primary',
      label: t('schedules.title'),
      icon: <CalendarClock className={iconClass} />,
      route: '/home/schedules?action=create',
    },
    {
      id: 'extension',
      tier: 'advanced',
      label: t('sidebar.createPlugin'),
      icon: <Store className={iconClass} />,
      route: '/home/add-extension',
      quota: quota.extensions,
    },
    {
      id: 'mcp',
      tier: 'advanced',
      label: t('mcp.title'),
      icon: <Server className={iconClass} />,
      route: '/home/mcp?id=new',
      quota: quota.extensions,
    },
    {
      id: 'skill',
      tier: 'advanced',
      label: t('skills.title'),
      icon: <Sparkles className={iconClass} />,
      route: '/home/skills?action=create',
      quota: quota.extensions,
    },
  ];

  return { canCreate, options: canCreate ? options : [] };
}

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Bot, Puzzle, Workflow } from 'lucide-react';
import { RiTerminalBoxLine } from '@remixicon/react';
import LoadErrorState from '@/components/LoadErrorState';
import { Badge } from '@/components/ui/badge';
import EntityListPage, {
  type EntityListFilter,
} from '@/app/home/components/entity-list/EntityListPage';
import {
  type SidebarEntityItem,
  useSidebarData,
} from '@/app/home/components/home-sidebar/SidebarDataContext';
import { useCreateOptions } from '@/app/home/components/quick-actions/useCreateOptions';

type Kind = NonNullable<SidebarEntityItem['kind']>;

const KINDS: Kind[] = [
  'agent',
  'pipeline',
  'event_processor',
  'command_processor',
  'workflow',
];

const KIND_LABEL_KEY: Record<Kind, string> = {
  agent: 'agents.kindBadgeAgent',
  pipeline: 'agents.kindBadgePipeline',
  event_processor: 'agents.eventProcessor.type',
  command_processor: 'agents.commandProcessor.type',
  workflow: 'workflows.title',
};

function kindIcon(kind: Kind) {
  if (kind === 'command_processor') return <RiTerminalBoxLine />;
  if (kind === 'event_processor') return <Puzzle />;
  if (kind === 'pipeline' || kind === 'workflow') return <Workflow />;
  return <Bot />;
}

const kindOf = (item: SidebarEntityItem): Kind => item.kind ?? 'agent';

/** Every processor of the workspace: Agents, chats, plugin and command processors, workflows. */
export default function AgentList() {
  const { t } = useTranslation();
  const { pipelines, refreshPipelines, refreshProcessorSource, quotaSources } =
    useSidebarData();
  const { options } = useCreateOptions();

  const filters = useMemo<EntityListFilter<SidebarEntityItem>[]>(
    () =>
      KINDS.map((kind) => ({
        value: kind,
        label: t(KIND_LABEL_KEY[kind]),
        matches: (item) => kindOf(item) === kind,
      })),
    [t],
  );

  const failedSources = (['pipelines', 'workflows'] as const).filter(
    (source) => quotaSources[source] === 'failed',
  );
  const loadNotice = failedSources.length > 0 && (
    <LoadErrorState
      compact
      title={
        failedSources.length === 2
          ? t('common.loadFailedTitle')
          : t('adminNav.list.sourceUnavailable', {
              source: t(
                failedSources[0] === 'workflows'
                  ? 'workflows.title'
                  : 'agents.title',
              ),
            })
      }
      onRetry={() => Promise.all(failedSources.map(refreshProcessorSource))}
    />
  );
  return (
    <EntityListPage
      title={t('agents.title')}
      description={t('agents.description')}
      icon={Workflow}
      items={pipelines}
      refresh={refreshPipelines}
      loadNotice={loadNotice}
      itemRoute={(item) =>
        `${item.kind === 'workflow' ? '/home/workflows' : '/home/agents'}?id=${encodeURIComponent(item.id)}`
      }
      itemIcon={(item) => item.emoji || kindIcon(kindOf(item))}
      itemBadges={(item) => (
        <Badge variant="outline">{t(KIND_LABEL_KEY[kindOf(item)])}</Badge>
      )}
      create={options.find((option) => option.id === 'agent')}
      filters={filters}
    />
  );
}

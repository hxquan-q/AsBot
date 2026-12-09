import { useCurrentWorkspace } from '@/app/infra/http';
import { systemInfo } from '@/app/infra/http/HttpClient';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';

import type { QuotaLoadState } from '@/app/home/components/home-sidebar/sidebarDataStore';

export interface WorkspaceQuotaItem {
  count: number;
  max: number;
  reached: boolean;
  failed: boolean;
  loading: boolean;
  disabled: boolean;
}

export interface WorkspaceQuotaStatus {
  bots: WorkspaceQuotaItem;
  pipelines: WorkspaceQuotaItem;
  workflows: WorkspaceQuotaItem;
  knowledgeBases: WorkspaceQuotaItem;
  extensions: WorkspaceQuotaItem;
  botsReached: boolean;
  pipelinesReached: boolean;
  knowledgeBasesReached: boolean;
  extensionsReached: boolean;
}

function quotaItem(
  count: number,
  max: number | undefined,
  state: QuotaLoadState,
): WorkspaceQuotaItem {
  const normalizedMax = typeof max === 'number' ? max : -1;
  const reached =
    state === 'ready' && normalizedMax >= 0 && count >= normalizedMax;
  return {
    count,
    max: normalizedMax,
    reached,
    failed: state === 'failed',
    loading: state === 'loading',
    disabled: state !== 'ready' || reached,
  };
}

export function useWorkspaceQuotaStatus(): WorkspaceQuotaStatus {
  const {
    bots,
    pipelines,
    knowledgeBases,
    pluginCount,
    mcpServers,
    quotaSources,
  } = useSidebarData();
  const currentWorkspace = useCurrentWorkspace();
  const cloud = currentWorkspace?.workspace.source === 'cloud_projection';
  const limitation = cloud
    ? currentWorkspace.limitation
    : systemInfo.limitation;
  const stateFor = (...sources: QuotaLoadState[]): QuotaLoadState => {
    if (sources.includes('failed')) return 'failed';
    if (sources.includes('loading') || (cloud && limitation == null))
      return 'loading';
    return 'ready';
  };

  // Other creation screens still use the workspace-wide readiness check.
  const workspaceState = stateFor(...Object.values(quotaSources));
  const botQuota = quotaItem(
    bots.length,
    limitation?.max_bots,
    stateFor(quotaSources.bots),
  );
  const pipelineQuota = quotaItem(
    pipelines.filter((item) => item.kind !== 'workflow').length,
    limitation?.max_pipelines,
    workspaceState,
  );
  const workflowQuota = quotaItem(
    pipelines.filter((item) => item.kind === 'workflow').length,
    limitation?.max_workflows,
    workspaceState,
  );
  const knowledgeBaseQuota = quotaItem(
    knowledgeBases.length,
    limitation?.max_knowledge_bases,
    stateFor(quotaSources.knowledgeBases),
  );
  const extensionQuota = quotaItem(
    pluginCount + mcpServers.length,
    limitation?.max_extensions,
    stateFor(quotaSources.plugins, quotaSources.mcpServers),
  );

  return {
    bots: botQuota,
    pipelines: pipelineQuota,
    workflows: workflowQuota,
    knowledgeBases: knowledgeBaseQuota,
    extensions: extensionQuota,
    botsReached: botQuota.disabled,
    pipelinesReached: pipelineQuota.disabled,
    knowledgeBasesReached: knowledgeBaseQuota.disabled,
    extensionsReached: extensionQuota.disabled,
  };
}

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  httpClient,
  getCloudServiceClientSync,
  systemInfo,
} from '@/app/infra/http';
import { extractI18nObject } from '@/i18n/I18nProvider';
import { isNewerVersion } from '@/app/utils/versionCompare';

// Keep the context identity independent of provider dependencies during HMR.
import {
  SidebarDataContext,
  type SidebarEntityItem,
  type PluginPageItem,
  type QuotaSources,
  type QuotaLoadState,
} from './sidebarDataStore';
export { useSidebarData } from './sidebarDataStore';
export type {
  SidebarEntityItem,
  PluginPageItem,
  SidebarDataContextValue,
} from './sidebarDataStore';
import { installableVersion } from '@/app/infra/entities/plugin';

const initialQuotaSources: QuotaSources = {
  bots: 'loading',
  pipelines: 'loading',
  workflows: 'loading',
  knowledgeBases: 'loading',
  plugins: 'loading',
  mcpServers: 'loading',
  skills: 'loading',
};

export function SidebarDataProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [bots, setBots] = useState<SidebarEntityItem[]>([]);
  const [pipelines, setPipelines] = useState<SidebarEntityItem[]>([]);
  const [knowledgeBases, setKnowledgeBases] = useState<SidebarEntityItem[]>([]);
  const [plugins, setPlugins] = useState<SidebarEntityItem[]>([]);
  const [pluginCount, setPluginCount] = useState(0);
  const [mcpServers, setMCPServers] = useState<SidebarEntityItem[]>([]);
  const [skills, setSkills] = useState<SidebarEntityItem[]>([]);
  const [pluginPages, setPluginPages] = useState<PluginPageItem[]>([]);
  const [quotaSources, setQuotaSources] = useState(initialQuotaSources);
  const refreshRequestIds = useRef({
    bots: 0,
    pipelines: 0,
    workflows: 0,
    knowledgeBases: 0,
    plugins: 0,
    mcpServers: 0,
    skills: 0,
  });
  const markQuotaSource = useCallback(
    (key: keyof QuotaSources, state: QuotaLoadState) => {
      setQuotaSources((previous) =>
        previous[key] === state ||
        (previous[key] === 'ready' && state === 'loading')
          ? previous
          : { ...previous, [key]: state },
      );
    },
    [],
  );
  const [detailEntityName, setDetailEntityName] = useState<string | null>(null);
  const [extensionsGroupByType, setExtensionsGroupByTypeState] =
    useState<boolean>(() => {
      if (typeof window === 'undefined') return false;
      return localStorage.getItem('extensions_group_by_type') === 'true';
    });
  const setExtensionsGroupByType = useCallback((enabled: boolean) => {
    setExtensionsGroupByTypeState(enabled);
    try {
      localStorage.setItem('extensions_group_by_type', String(enabled));
    } catch {
      // ignore
    }
  }, []);

  const refreshBots = useCallback(async () => {
    const requestId = ++refreshRequestIds.current.bots;
    markQuotaSource('bots', 'loading');
    try {
      const [resp, adaptersResp] = await Promise.all([
        httpClient.getBots(),
        httpClient.getAdapters().catch(() => ({ adapters: [] })),
      ]);
      if (requestId !== refreshRequestIds.current.bots) return;
      markQuotaSource('bots', 'ready');
      const legacyAdapterNames = new Set(
        adaptersResp.adapters
          .filter((adapter) => adapter.spec.legacy)
          .map((adapter) => adapter.name),
      );
      setBots(
        resp.bots.map((bot) => ({
          id: bot.uuid || '',
          name: bot.name,
          description: bot.description,
          iconURL: httpClient.getAdapterIconURL(bot.adapter),
          updatedAt: bot.updated_at,
          enabled: bot.enable ?? true,
          legacyAdapter: legacyAdapterNames.has(bot.adapter),
          adapter: bot.adapter,
        })),
      );
    } catch (error) {
      if (requestId !== refreshRequestIds.current.bots) return;
      markQuotaSource('bots', 'failed');
      console.error('Failed to fetch bots for sidebar:', error);
    }
  }, [markQuotaSource]);

  const refreshProcessorSource = useCallback(
    async (source: 'pipelines' | 'workflows') => {
      const requestId = ++refreshRequestIds.current[source];
      // Keep a failed source's retry control mounted while rechecking its count.
      setQuotaSources((previous) =>
        previous[source] === 'ready'
          ? { ...previous, [source]: 'loading' }
          : previous,
      );

      try {
        const rows =
          source === 'pipelines'
            ? (await httpClient.getAgents()).agents
            : (await httpClient.getWorkflows()).workflows.map((row) => ({
                ...row,
                kind: 'workflow' as const,
              }));
        if (requestId !== refreshRequestIds.current[source]) return;
        const items = rows.map((row) => ({
          id: row.uuid || '',
          name: row.name,
          description: row.description ?? undefined,
          emoji: row.emoji ?? undefined,
          updatedAt: row.updated_at,
          kind: row.kind,
        }));
        setPipelines((previous) =>
          source === 'pipelines'
            ? [...items, ...previous.filter((item) => item.kind === 'workflow')]
            : [
                ...previous.filter((item) => item.kind !== 'workflow'),
                ...items,
              ],
        );
        markQuotaSource(source, 'ready');
      } catch (error) {
        if (requestId !== refreshRequestIds.current[source]) return;
        markQuotaSource(source, 'failed');
        console.error('Failed to fetch processor list:', source, error);
      }
    },
    [markQuotaSource],
  );

  const refreshPipelines = useCallback(async () => {
    await Promise.all([
      refreshProcessorSource('pipelines'),
      refreshProcessorSource('workflows'),
    ]);
  }, [refreshProcessorSource]);

  const refreshKnowledgeBases = useCallback(async () => {
    const requestId = ++refreshRequestIds.current.knowledgeBases;
    markQuotaSource('knowledgeBases', 'loading');
    try {
      const resp = await httpClient.getKnowledgeBases();
      if (requestId !== refreshRequestIds.current.knowledgeBases) return;
      markQuotaSource('knowledgeBases', 'ready');
      setKnowledgeBases(
        resp.bases.map((kb) => ({
          id: kb.uuid || '',
          name: kb.name,
          description: kb.description,
          emoji: kb.emoji,
          updatedAt: kb.updated_at,
        })),
      );
    } catch (error) {
      if (requestId !== refreshRequestIds.current.knowledgeBases) return;
      markQuotaSource('knowledgeBases', 'failed');
      console.error('Failed to fetch knowledge bases for sidebar:', error);
    }
  }, [markQuotaSource]);

  const refreshPlugins = useCallback(async () => {
    const requestId = ++refreshRequestIds.current.plugins;
    markQuotaSource('plugins', 'loading');
    let pluginsResp;
    try {
      pluginsResp = await httpClient.getPlugins();
      if (requestId !== refreshRequestIds.current.plugins) return;
      setPluginCount(pluginsResp.plugins.length);
      markQuotaSource('plugins', 'ready');
    } catch (error) {
      if (requestId !== refreshRequestIds.current.plugins) return;
      markQuotaSource('plugins', 'failed');
      console.error('Failed to fetch plugins for sidebar:', error);
      return;
    }
    try {
      // Quota is known before optional update metadata and icons are fetched.
      const marketplacePlugins = systemInfo.enable_marketplace
        ? await getCloudServiceClientSync()
            .getAllMarketplacePlugins()
            .catch(() => [])
        : [];
      if (requestId !== refreshRequestIds.current.plugins) return;
      // Build marketplace version lookup: "author/name" -> newest release
      // compatible with this Core (latest_version on older Space).
      const marketplaceVersions = new Map<string, string>();
      for (const mp of marketplacePlugins) {
        const candidate = installableVersion(mp);
        if (candidate) {
          marketplaceVersions.set(`${mp.author}/${mp.name}`, candidate);
        }
      }

      // Deduplicate plugins by composite key (prefer debug over installed)
      const pluginMap = new Map<string, SidebarEntityItem>();
      const pluginIconURLs = new Map<string, string>(
        await Promise.all(
          pluginsResp.plugins.map(async (plugin) => {
            const meta = plugin.manifest.manifest.metadata;
            const author = meta.author ?? '';
            const name = meta.name;
            const url = await httpClient
              .getAuthenticatedPluginIconURL(author, name)
              .catch(() => '');
            return [`${author}/${name}`, url] as const;
          }),
        ),
      );
      if (requestId !== refreshRequestIds.current.plugins) return;
      for (const plugin of pluginsResp.plugins) {
        const meta = plugin.manifest.manifest.metadata;
        const author = meta.author ?? '';
        const name = meta.name;
        const compositeKey = `${author}/${name}`;
        const installedVersion = meta.version ?? '';

        let hasUpdate = false;
        if (plugin.install_source === 'marketplace') {
          const latestVersion = marketplaceVersions.get(compositeKey);
          if (latestVersion) {
            hasUpdate = isNewerVersion(latestVersion, installedVersion);
          }
        }

        const item: SidebarEntityItem = {
          id: compositeKey,
          name: extractI18nObject(meta.label),
          iconURL: pluginIconURLs.get(compositeKey) || '',
          installSource: plugin.install_source,
          installInfo: plugin.install_info,
          hasUpdate,
          version: installedVersion,
          debug: plugin.debug,
        };

        // If duplicate, prefer debug version
        if (!pluginMap.has(compositeKey) || plugin.debug) {
          pluginMap.set(compositeKey, item);
        }
      }
      const pluginItems = Array.from(pluginMap.values()).sort((a, b) => {
        const aDebug = Boolean(a.debug);
        const bDebug = Boolean(b.debug);
        if (aDebug !== bDebug) return aDebug ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      });
      setPlugins(pluginItems);

      // Extract plugin pages from spec.pages (deduplicate by id)
      const pages: PluginPageItem[] = [];
      const seenPageIds = new Set<string>();
      for (const plugin of pluginsResp.plugins) {
        const meta = plugin.manifest.manifest.metadata;
        const author = meta.author ?? '';
        const name = meta.name;
        const label = meta.label ? extractI18nObject(meta.label) : name;
        const spec = plugin.manifest.manifest.spec;
        if (spec?.pages && Array.isArray(spec.pages)) {
          for (const page of spec.pages) {
            const pageId = `${author}/${name}/${page.id}`;
            if (page.id && page.path && !seenPageIds.has(pageId)) {
              seenPageIds.add(pageId);
              pages.push({
                id: pageId,
                name: page.label ? extractI18nObject(page.label) : page.id,
                pluginAuthor: author,
                pluginName: name,
                pluginLabel: label,
                pluginIconURL: pluginIconURLs.get(`${author}/${name}`) || '',
                pageId: page.id,
                path: page.path,
              });
            }
          }
        }
      }
      setPluginPages(pages);
    } catch (error) {
      if (requestId !== refreshRequestIds.current.plugins) return;
      console.error('Failed to build plugin sidebar entries:', error);
    }
  }, [markQuotaSource]);

  const refreshMCPServers = useCallback(async () => {
    const requestId = ++refreshRequestIds.current.mcpServers;
    markQuotaSource('mcpServers', 'loading');
    try {
      const resp = await httpClient.getMCPServers();
      if (requestId !== refreshRequestIds.current.mcpServers) return;
      markQuotaSource('mcpServers', 'ready');
      setMCPServers(
        resp.servers.map((server) => ({
          id: server.name, // Keep __ for API calls
          name: server.name.replace(/__/g, '/'), // Display with / for readability
          enabled: server.enable,
          runtimeStatus: server.runtime_info?.status,
        })),
      );
    } catch (error) {
      if (requestId !== refreshRequestIds.current.mcpServers) return;
      markQuotaSource('mcpServers', 'failed');
      console.error('Failed to fetch MCP servers for sidebar:', error);
    }
  }, [markQuotaSource]);

  const refreshSkills = useCallback(async () => {
    const requestId = ++refreshRequestIds.current.skills;
    markQuotaSource('skills', 'loading');
    try {
      const resp = await httpClient.getSkills();
      if (requestId !== refreshRequestIds.current.skills) return;
      markQuotaSource('skills', 'ready');
      setSkills(
        resp.skills.map((skill) => ({
          id: skill.name,
          name: skill.display_name || skill.name,
          description: skill.description,
          updatedAt: skill.updated_at,
        })),
      );
    } catch (error) {
      if (requestId !== refreshRequestIds.current.skills) return;
      markQuotaSource('skills', 'failed');
      console.error('Failed to fetch skills for sidebar:', error);
    }
  }, [markQuotaSource]);

  const refreshAll = useCallback(async () => {
    setQuotaSources(initialQuotaSources);
    await Promise.all([
      refreshBots(),
      refreshPipelines(),
      refreshKnowledgeBases(),
      refreshPlugins(),
      refreshMCPServers(),
      refreshSkills(),
    ]);
  }, [
    refreshBots,
    refreshPipelines,
    refreshKnowledgeBases,
    refreshPlugins,
    refreshMCPServers,
    refreshSkills,
  ]);

  // Fetch all entity lists on mount
  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  return (
    <SidebarDataContext.Provider
      value={{
        bots,
        pipelines,
        knowledgeBases,
        plugins,
        pluginCount,
        mcpServers,
        skills,
        pluginPages,
        quotaSources,
        refreshBots,
        refreshPipelines,
        refreshProcessorSource,
        refreshKnowledgeBases,
        refreshPlugins,
        refreshMCPServers,
        refreshSkills,
        refreshAll,
        detailEntityName,
        setDetailEntityName,
        extensionsGroupByType,
        setExtensionsGroupByType,
      }}
    >
      {children}
    </SidebarDataContext.Provider>
  );
}

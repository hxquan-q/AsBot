import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpCircle, Check, Download, Loader2, Package } from 'lucide-react';

import { httpClient } from '@/app/infra/http/HttpClient';
import {
  bundledPluginAsCatalogEntry,
  type PluginV4,
} from '@/app/infra/entities/plugin';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import { extractI18nObject } from '@/i18n/I18nProvider';
import { isNewerVersion } from '@/app/utils/versionCompare';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

/**
 * AsBot: the official plugins shipped with this instance, shown on the add
 * extension page while the upstream marketplace is off.
 */
export default function BundledPluginList({
  onInstall,
  installDisabled,
}: {
  /** `replacesVersion` is the older installed version an update replaces. */
  onInstall: (plugin: PluginV4, replacesVersion?: string) => void;
  installDisabled: boolean;
}) {
  const { t } = useTranslation();
  const { plugins: installed } = useSidebarData();
  const [bundled, setBundled] = useState<PluginV4[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    httpClient
      .getBundledPlugins()
      .then((result) =>
        setBundled(result.plugins.map(bundledPluginAsCatalogEntry)),
      )
      .catch(() => setLoadFailed(true));
  }, []);

  const installedById = new Map(installed.map((item) => [item.id, item]));

  return (
    <section className="space-y-3" data-testid="bundled-plugins">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">
          {t('asbot.bundledPlugins.title')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t('asbot.bundledPlugins.description')}
        </p>
      </div>
      {loadFailed ? (
        <p className="text-sm text-destructive">
          {t('asbot.bundledPlugins.loadFailed')}
        </p>
      ) : bundled === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {t('plugins.loading')}
        </p>
      ) : bundled.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t('asbot.bundledPlugins.empty')}
        </p>
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,20rem),1fr))]">
          {bundled.map((plugin) => {
            const id = `${plugin.author}/${plugin.name}`;
            const current = installedById.get(id);
            // Installing the bundled package replaces an older installed
            // version; the runtime refuses to replace a debugging plugin.
            const updatable =
              current !== undefined &&
              !current.debug &&
              isNewerVersion(plugin.latest_version, current.version ?? '');
            return (
              // On a narrow card the action moves below the text so the
              // name and description keep their width.
              <div
                key={id}
                data-bundled-plugin={id}
                className="flex flex-wrap gap-x-3 gap-y-2 rounded-lg border bg-card p-4"
              >
                <div className="flex min-w-0 flex-[1_1_16rem] gap-3">
                  {plugin.icon ? (
                    <img
                      src={plugin.icon}
                      alt=""
                      className="size-10 shrink-0 rounded-lg border object-cover"
                    />
                  ) : (
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border text-muted-foreground">
                      <Package className="size-5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">
                        {extractI18nObject(plugin.label) || plugin.name}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        v{plugin.latest_version}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      {extractI18nObject(plugin.description)}
                    </p>
                    {updatable && (
                      <p className="text-xs text-muted-foreground">
                        {t('asbot.bundledPlugins.installedVersion', {
                          version: current.version,
                        })}
                      </p>
                    )}
                  </div>
                </div>
                <div className="ml-auto shrink-0 self-center">
                  {updatable ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={installDisabled}
                      onClick={() => onInstall(plugin, current.version)}
                    >
                      <ArrowUpCircle className="size-4" />
                      {t('asbot.bundledPlugins.update', {
                        version: plugin.latest_version,
                      })}
                    </Button>
                  ) : current ? (
                    <Badge variant="secondary" className="gap-1">
                      <Check className="size-3" />
                      {t('asbot.bundledPlugins.installed')}
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={installDisabled}
                      onClick={() => onInstall(plugin)}
                    >
                      <Download className="size-4" />
                      {t('asbot.bundledPlugins.install')}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

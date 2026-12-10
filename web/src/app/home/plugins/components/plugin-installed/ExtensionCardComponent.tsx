// The row of one installed extension, laid out as the rows of the reference
// list page (dev-docs/digital-employee/frontend-baseline.md, R2) and the
// shared `EntityCard` (components/page/entity-card.tsx): a 40px bordered icon
// tile beside the name with its tags and a one-line description, with the
// row's actions at its end. The hover fill and press are the assistant-ui
// registry `pressable` (MIT).
import { ExtensionCardVO, ExtensionType } from './ExtensionCardVO';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { PluginCompatibilityBadge } from '@/app/home/plugins/components/plugin-compatibility/PluginCompatibilityNotice';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import {
  ExternalLink,
  Ellipsis,
  Trash,
  ArrowUp,
  Server,
  Sparkles,
  Puzzle,
  Upload,
  ShieldAlert,
} from 'lucide-react';
import { getCloudServiceClientSync, systemInfo } from '@/app/infra/http';
import { useInstalledPluginIcon } from '@/app/infra/hooks/useInstalledPluginIcon';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

type ExtensionCardComponentProps = {
  cardVO: ExtensionCardVO;
  onCardClick: () => void;
  onDeleteClick: (cardVO: ExtensionCardVO) => void;
  onUpgradeClick?: (cardVO: ExtensionCardVO) => void;
  /** Upload a debug-connected plugin to LangBot Space. */
  onUploadToSpace?: (cardVO: ExtensionCardVO) => void;
};

/** The reference's small grey tag after a name. */
const TAG_CLASS = 'h-5 shrink-0 rounded-md px-1.5 text-xs font-normal';

export default function ExtensionCardComponent({
  cardVO,
  onCardClick,
  onDeleteClick,
  onUpgradeClick,
  onUploadToSpace,
}: ExtensionCardComponentProps) {
  const { t } = useTranslation();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [iconFailed, setIconFailed] = useState(false);
  const pluginIconURL = useInstalledPluginIcon(
    cardVO.type === 'plugin' ? cardVO.author : null,
    cardVO.type === 'plugin' ? cardVO.name : null,
  );

  const FallbackIcon =
    cardVO.type === 'mcp'
      ? Server
      : cardVO.type === 'skill'
        ? Sparkles
        : Puzzle;
  const iconSrc = cardVO.type === 'plugin' ? pluginIconURL : cardVO.iconURL;
  const showFallback = iconFailed || !iconSrc;

  useEffect(() => {
    setIconFailed(false);
  }, [iconSrc]);
  // Debug plugins can always be uploaded to LangBot Space; surface the same
  // persistent red-dot reminder as an available plugin update.
  // AsBot: Space uploads and marketplace links follow the upstream services switch.
  const spaceOn = systemInfo.space_enabled;
  const hasSpaceUpload = spaceOn && cardVO.type === 'plugin' && !!cardVO.debug;

  const getTypeLabel = (type: ExtensionType) => {
    switch (type) {
      case 'mcp':
        return 'MCP';
      case 'skill':
        return t('common.skill');
      default:
        return t('market.typePlugin');
    }
  };

  const renderTags = () => {
    if (cardVO.type === 'mcp') {
      // Reflect the real runtime status, not just the enabled flag. A server
      // can be enabled but still CONNECTING or in ERROR — showing "Connected"
      // in those cases is misleading.
      const runtime = cardVO.enabled
        ? (cardVO.runtimeStatus ?? 'connecting')
        : 'disabled';
      const statusClass: Record<string, string> = {
        connected: 'text-green-700 dark:text-green-400',
        connecting: 'text-amber-700 dark:text-amber-400',
        error: 'text-red-700 dark:text-red-400',
        disabled: 'text-muted-foreground',
      };
      const statusLabel: Record<string, string> = {
        connected: t('mcp.statusConnected'),
        connecting: t('mcp.connecting'),
        error: t('mcp.statusError'),
        disabled: t('mcp.statusDisabled'),
      };
      return (
        <>
          <Badge variant="secondary" className={TAG_CLASS}>
            {getTypeLabel('mcp')}
          </Badge>
          {cardVO.mode && (
            <Badge variant="secondary" className={TAG_CLASS}>
              {cardVO.mode.toUpperCase()}
            </Badge>
          )}
          <Badge
            variant="secondary"
            className={cn(
              TAG_CLASS,
              statusClass[runtime] ?? statusClass.disabled,
            )}
          >
            {statusLabel[runtime] ?? statusLabel.disabled}
          </Badge>
        </>
      );
    }
    if (cardVO.type === 'skill') {
      return (
        <Badge variant="secondary" className={TAG_CLASS}>
          {getTypeLabel('skill')}
        </Badge>
      );
    }
    const source =
      cardVO.install_source === 'github'
        ? t('plugins.fromGithub')
        : cardVO.install_source === 'local'
          ? t('plugins.fromLocal')
          : cardVO.install_source === 'marketplace'
            ? t('plugins.fromMarketplace')
            : null;
    return (
      <>
        <Badge variant="secondary" className={TAG_CLASS}>
          v{cardVO.version}
        </Badge>
        <PluginCompatibilityBadge compatibility={cardVO.compatibility} />
        {cardVO.debug ? (
          <Badge
            variant="secondary"
            className={cn(
              TAG_CLASS,
              'gap-1.5 bg-amber-500/10 text-amber-800 dark:text-amber-200',
            )}
          >
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex size-1.5 rounded-full bg-amber-500" />
            </span>
            {t('plugins.debugging')}
          </Badge>
        ) : source ? (
          <Badge variant="secondary" className={TAG_CLASS}>
            {source}
          </Badge>
        ) : null}
      </>
    );
  };

  const description =
    cardVO.type === 'mcp'
      ? cardVO.description ||
        (cardVO.tools !== undefined && cardVO.tools > 0
          ? t('mcp.toolCount', { count: cardVO.tools })
          : t('mcp.noToolsFound'))
      : cardVO.description;
  // Plugins are known by author and name as well as by label.
  const identity =
    cardVO.type === 'plugin' ? `${cardVO.author} / ${cardVO.name}` : undefined;

  return (
    <div
      data-slot="extension-card"
      data-debug={cardVO.debug ? '' : undefined}
      className="flex h-full min-w-0 cursor-pointer items-start gap-3 rounded-xl p-2 transition-[background-color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-foreground/[0.03] active:scale-[0.99] motion-reduce:transition-none"
      onClick={() => onCardClick()}
    >
      <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-card text-muted-foreground">
        {showFallback ? (
          <FallbackIcon className="size-5" aria-hidden="true" />
        ) : (
          <img
            src={iconSrc}
            alt=""
            className="size-6 rounded"
            onError={() => setIconFailed(true)}
          />
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-px">
        {/* On a narrow card the tags move below the name before it is cut. */}
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <h2
            className="max-w-full truncate text-[15px] font-medium"
            title={identity}
          >
            {cardVO.label}
          </h2>
          <div className="flex flex-wrap items-center gap-1">
            {renderTags()}
          </div>
        </div>
        <p
          className="min-h-5 truncate text-sm text-muted-foreground"
          title={description || identity}
        >
          {description || identity}
        </p>
      </div>

      <div
        className="flex shrink-0 items-center gap-0.5"
        onClick={(e) => e.stopPropagation()}
      >
        {cardVO.type === 'plugin' &&
          cardVO.permission_status?.pending_confirmation && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="flex size-8 items-center justify-center rounded-md text-amber-600 transition-colors hover:bg-amber-500/10 dark:text-amber-400"
                  aria-label={t('pluginPermissions.pending')}
                  data-testid="plugin-permission-pending"
                  onClick={() => onCardClick()}
                >
                  <ShieldAlert className="size-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="left">
                {t('pluginPermissions.pending')}
              </TooltipContent>
            </Tooltip>
          )}
        <DropdownMenu open={dropdownOpen} onOpenChange={setDropdownOpen}>
          <DropdownMenuTrigger asChild>
            <div className="relative">
              <Button
                variant="ghost"
                size="icon"
                className="size-8 text-muted-foreground hover:text-foreground"
                aria-label={t('plugins.moreActions', { name: cardVO.label })}
              >
                <Ellipsis className="size-4" />
              </Button>
              {(cardVO.hasUpdate || hasSpaceUpload) && (
                <div className="absolute top-0.5 right-0.5 size-2 rounded-full border border-background bg-destructive"></div>
              )}
            </div>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {cardVO.type === 'plugin' && cardVO.debug && spaceOn && (
              <DropdownMenuItem
                className="relative flex cursor-pointer flex-row items-center justify-start gap-[0.4rem]"
                onClick={(e) => {
                  e.stopPropagation();
                  onUploadToSpace?.(cardVO);
                  setDropdownOpen(false);
                }}
              >
                <Upload className="h-4 w-4" />
                <span>{t('plugins.spaceUpload.menuAction')}</span>
                {/* Persistent red-dot reminder, matching the update dot. */}
                <span className="ml-auto h-2 w-2 flex-shrink-0 rounded-full bg-destructive" />
              </DropdownMenuItem>
            )}
            {cardVO.type === 'plugin' &&
              spaceOn &&
              !cardVO.debug &&
              (cardVO.install_source === 'local' ||
                cardVO.install_source === 'github') &&
              onUploadToSpace && (
                <DropdownMenuItem
                  className="flex cursor-pointer flex-row items-center justify-start gap-[0.4rem]"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUploadToSpace(cardVO);
                    setDropdownOpen(false);
                  }}
                >
                  <Upload className="h-4 w-4" />
                  <span>{t('plugins.spaceUpload.shareInstalledAction')}</span>
                </DropdownMenuItem>
              )}
            {cardVO.type === 'plugin' &&
              (cardVO.hasUpdate ||
                (cardVO.install_source === 'marketplace' &&
                  systemInfo.enable_marketplace)) && (
                <DropdownMenuItem
                  className="flex cursor-pointer flex-row items-center justify-start gap-[0.4rem]"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onUpgradeClick) {
                      onUpgradeClick(cardVO);
                    }
                    setDropdownOpen(false);
                  }}
                >
                  <ArrowUp className="h-4 w-4" />
                  <span>{t('plugins.update')}</span>
                  {cardVO.hasUpdate && (
                    <Badge className="ml-auto h-4 bg-red-600 px-1.5 py-0 text-[0.6rem] text-white hover:bg-red-600">
                      {t('plugins.new')}
                    </Badge>
                  )}
                </DropdownMenuItem>
              )}
            {cardVO.type === 'plugin' &&
              (cardVO.install_source === 'github' ||
                (cardVO.install_source === 'marketplace' && spaceOn)) && (
                <DropdownMenuItem
                  className="flex cursor-pointer flex-row items-center justify-start gap-[0.4rem]"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (cardVO.install_source === 'github') {
                      window.open(
                        cardVO.install_info?.github_url as string,
                        '_blank',
                      );
                    } else if (cardVO.install_source === 'marketplace') {
                      window.open(
                        getCloudServiceClientSync().getPluginMarketplaceURL(
                          systemInfo.cloud_service_url,
                          cardVO.author,
                          cardVO.name,
                        ),
                        '_blank',
                      );
                    }
                    setDropdownOpen(false);
                  }}
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>{t('plugins.viewSource')}</span>
                </DropdownMenuItem>
              )}
            <DropdownMenuItem
              className="flex cursor-pointer flex-row items-center justify-start gap-[0.4rem] text-red-600 focus:text-red-600"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteClick(cardVO);
                setDropdownOpen(false);
              }}
            >
              <Trash className="h-4 w-4" />
              <span>
                {cardVO.type === 'mcp'
                  ? t('mcp.deleteServer')
                  : cardVO.type === 'skill'
                    ? t('skills.delete')
                    : t('plugins.delete')}
              </span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

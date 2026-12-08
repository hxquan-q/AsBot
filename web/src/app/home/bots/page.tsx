import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bot } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import BotDetailContent from './BotDetailContent';
import UpgradeChecksBanner from '@/app/home/components/upgrade-checks/UpgradeChecks';
import EntityListPage from '@/app/home/components/entity-list/EntityListPage';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import { useCreateOptions } from '@/app/home/components/quick-actions/useCreateOptions';

export default function BotConfigPage() {
  const [searchParams] = useSearchParams();
  const detailId = searchParams.get('id');

  if (detailId) {
    return <BotDetailContent key={detailId} id={detailId} />;
  }

  return <BotList />;
}

function BotList() {
  const { t } = useTranslation();
  const { bots, refreshBots } = useSidebarData();
  const { options } = useCreateOptions();

  return (
    <EntityListPage
      title={t('bots.title')}
      description={t('bots.description')}
      icon={Bot}
      items={bots}
      refresh={refreshBots}
      itemRoute={(bot) => `/home/bots?id=${encodeURIComponent(bot.id)}`}
      itemIcon={(bot) =>
        bot.iconURL ? <img src={bot.iconURL} alt="" /> : undefined
      }
      itemMuted={(bot) => bot.enabled === false}
      itemBadges={(bot) => (
        <>
          {bot.legacyAdapter && (
            <Badge
              variant="outline"
              className="border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300"
            >
              {t('bots.legacyAdapterBadge')}
            </Badge>
          )}
          {bot.enabled === false && (
            <Badge variant="secondary">{t('sidebar.searchDisabled')}</Badge>
          )}
        </>
      )}
      create={options.find((option) => option.id === 'bot')}
      banner={<UpgradeChecksBanner />}
    />
  );
}

import { Navigate, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/page/page-header';
import {
  SettingsSectionPanel,
  settingsSectionRoute,
  useSettingsNavItems,
} from '@/app/home/components/settings-dialog/SettingsDialog';

/** One settings section as a page of the administration navigation. */
export default function SettingsPage() {
  const { section } = useParams();
  const { navItems } = useSettingsNavItems();
  const item = navItems.find((entry) => entry.id === section);

  // A section the member may not open, or none, goes to the first they may.
  if (!item) {
    return <Navigate to={settingsSectionRoute(navItems[0].id)} replace />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <PageHeader title={item.title} description={item.description} />
      <div className="flex min-h-0 flex-1 flex-col">
        <SettingsSectionPanel key={item.id} section={item.id} active />
      </div>
    </div>
  );
}

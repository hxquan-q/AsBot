import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { systemInfo, useCurrentWorkspace } from '@/app/infra/http';
import { PageHeader } from '@/components/page/page-header';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import ActivityTab from './ActivityTab';
import DepartmentsTab from './DepartmentsTab';
import EmployeeTasksSheet, { type EmployeeRef } from './EmployeeTasksSheet';
import EmployeesTab from './EmployeesTab';
import RolesTab from './RolesTab';
import UsageTab from './UsageTab';

const VIEWS = [
  'employees',
  'roles',
  'departments',
  'usage',
  'activity',
] as const;
type View = (typeof VIEWS)[number];

/** Employee workbench administration: accounts, roles, departments, usage and runs, one tab each. */
export default function EmployeesPage() {
  const { t } = useTranslation();
  const workspace = useCurrentWorkspace();
  const canManage = workspace?.permissions.includes('member.invite') ?? false;
  // The tab lives in `?tab=` so other pages can link to it.
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab');
  const view: View = VIEWS.includes(requested as View)
    ? (requested as View)
    : 'employees';
  const setView = (tab: string) =>
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set('tab', tab);
        return next;
      },
      { replace: true },
    );
  const [viewing, setViewing] = useState<EmployeeRef | null>(null);

  if (!canManage || systemInfo.deployment_mode === 'cloud') {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        {t(
          canManage
            ? 'employeesAdmin.localOnly'
            : 'employeesAdmin.noPermission',
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <PageHeader
        title={t('employeesAdmin.title')}
        description={t('employeesAdmin.description')}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={view} onValueChange={setView} className="max-w-full">
          <TabsList
            variant="line"
            className="max-w-full justify-start overflow-x-auto"
          >
            {VIEWS.map((tab) => (
              <TabsTrigger key={tab} value={tab}>
                {t(`employeesAdmin.tabs.${tab}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {view === 'employees' ? (
          <EmployeesTab onViewTasks={setViewing} />
        ) : view === 'roles' ? (
          <RolesTab />
        ) : view === 'departments' ? (
          <DepartmentsTab />
        ) : view === 'usage' ? (
          <UsageTab onViewTasks={setViewing} />
        ) : (
          <ActivityTab onViewTask={setViewing} />
        )}
      </div>
      <EmployeeTasksSheet employee={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}

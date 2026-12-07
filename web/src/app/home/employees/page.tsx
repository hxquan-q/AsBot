import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';
import { systemInfo, useCurrentWorkspace } from '@/app/infra/http';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import ActivityTab from './ActivityTab';
import DepartmentsTab from './DepartmentsTab';
import EmployeeTasksSheet, { type EmployeeRef } from './EmployeeTasksSheet';
import EmployeesTab from './EmployeesTab';
import UsageTab from './UsageTab';

type View = 'employees' | 'departments' | 'usage' | 'activity';

/** Employee workbench administration: accounts, departments, usage and runs, one tab each. */
export default function EmployeesPage() {
  const { t } = useTranslation();
  const workspace = useCurrentWorkspace();
  const canManage = workspace?.permissions.includes('member.invite') ?? false;
  const [view, setView] = useState<View>('employees');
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
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={view} onValueChange={(value) => setView(value as View)}>
          <TabsList>
            <TabsTrigger value="employees">
              {t('employeesAdmin.tabs.employees')}
            </TabsTrigger>
            <TabsTrigger value="departments">
              {t('employeesAdmin.tabs.departments')}
            </TabsTrigger>
            <TabsTrigger value="usage">
              {t('employeesAdmin.tabs.usage')}
            </TabsTrigger>
            <TabsTrigger value="activity">
              {t('employeesAdmin.tabs.activity')}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Button asChild variant="outline" size="sm" className="ml-auto">
          <a href="/workbench" target="_blank" rel="noreferrer">
            <ExternalLink />
            {t('employeesAdmin.openWorkbench')}
          </a>
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {view === 'employees' ? (
          <EmployeesTab onViewTasks={setViewing} />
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

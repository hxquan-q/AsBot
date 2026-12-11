import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { useWorkspaceRoleGrants } from '@/app/home/roles/permissions';
import { PageHeader } from '@/components/page/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import ActivityTab from './ActivityTab';
import EmployeeTasksSheet, { type EmployeeRef } from './EmployeeTasksSheet';
import { MemberDetail, MembersView } from './MembersView';
import PeopleView, { ALL_DEPARTMENTS } from './PeopleView';
import PersonDetail from './PersonDetail';
import UsageTab from './UsageTab';
import { useListDetail, usePeopleAccess } from './access';
import { useWorkbenchDirectory, useWorkspaceMembers } from './data';

const VIEWS = ['people', 'members', 'usage', 'activity'] as const;
type View = (typeof VIEWS)[number];

// The URL parameters that open a business person's or an admin member's detail.
const DETAIL_PARAMS = ['person', 'member'] as const;

/**
 * Members and people: the business people by department, the admin members,
 * and the people's usage and runs. The tab, the department, the search and
 * an open detail all live in the URL, so coming back from a detail returns
 * to the same place in the list.
 */
export default function PeoplePage() {
  const { t } = useTranslation();
  const access = usePeopleAccess();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  // A detail opened from a role's holders goes back to that role.
  const backLabel = t(
    (location.state as { backTo?: string } | null)?.backTo === 'roles'
      ? 'peopleAdmin.roles.back'
      : 'peopleAdmin.person.back',
  );
  const available = VIEWS.filter((item) =>
    item === 'members' ? access.viewMembers : access.manageEmployees,
  );
  const requested = searchParams.get('tab');
  // Earlier links named the people tab `employees`, and departments had a tab.
  const aliased =
    requested === 'employees' || requested === 'departments'
      ? 'people'
      : requested;
  const view: View | undefined = available.includes(aliased as View)
    ? (aliased as View)
    : available[0];
  const personId = view === 'people' ? searchParams.get('person') : null;
  const memberId = view === 'members' ? searchParams.get('member') : null;

  const directory = useWorkbenchDirectory(access.manageEmployees);
  const members = useWorkspaceMembers(access.viewMembers);
  const grants = useWorkspaceRoleGrants(access.viewMembers);
  const [viewingTasks, setViewingTasks] = useState<EmployeeRef | null>(null);
  const list = useListDetail({
    params: DETAIL_PARAMS,
    detailOpen: personId !== null || memberId !== null,
    ready:
      view === 'members'
        ? members.members !== null
        : directory.employees !== null,
  });

  if (requested === 'roles') return <Navigate to="/home/roles" replace />;
  if (!view) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        {t('peopleAdmin.noPermission')}
      </div>
    );
  }

  function setParam(key: string, value: string, fallback = '') {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === fallback) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  }

  function setView(tab: string) {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set('tab', tab);
        // Each tab searches its own records.
        next.delete('q');
        for (const param of DETAIL_PARAMS) next.delete(param);
        return next;
      },
      { replace: true },
    );
  }

  const tasksSheet = (
    <EmployeeTasksSheet
      employee={viewingTasks}
      onClose={() => setViewingTasks(null)}
    />
  );

  if (personId !== null || memberId !== null) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {personId !== null ? (
            <PersonDetail
              employee={directory.employees?.find(
                (employee) => employee.user_id === personId,
              )}
              loaded={directory.employees !== null}
              departments={directory.departments}
              roles={directory.roles}
              rolesFailed={directory.rolesFailed}
              backLabel={backLabel}
              onBack={list.close}
              onSaved={(employee) => {
                if (employee) directory.updateEmployee(employee);
                return directory.reload();
              }}
              onViewTasks={setViewingTasks}
            />
          ) : (
            <MemberDetail
              member={members.members?.find(
                (member) => member.account_uuid === memberId,
              )}
              loaded={members.members !== null}
              grants={grants.grants}
              grantsFailed={grants.failed}
              backLabel={backLabel}
              onBack={list.close}
              onSaved={members.reload}
              onRemoved={() => {
                members.reload();
                list.close();
              }}
            />
          )}
        </div>
        {tasksSheet}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <PageHeader
        title={t('peopleAdmin.title')}
        description={t('peopleAdmin.description')}
      />
      <Tabs
        value={view}
        onValueChange={setView}
        className="min-h-0 flex-1 gap-4"
      >
        <TabsList
          variant="line"
          aria-label={t('peopleAdmin.title')}
          className="max-w-full shrink-0 justify-start overflow-x-auto"
        >
          {available.map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {t(`peopleAdmin.tabs.${tab}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        {available.map((tab) => (
          <TabsContent
            key={tab}
            value={tab}
            ref={tab === view ? list.scroller : undefined}
            className="min-h-0 flex-1 overflow-y-auto"
          >
            {tab === 'people' ? (
              <PeopleView
                employees={directory.employees}
                departments={directory.departments}
                roles={directory.roles}
                department={searchParams.get('dept') ?? ALL_DEPARTMENTS}
                query={searchParams.get('q') ?? ''}
                onDepartmentChange={(value) =>
                  setParam('dept', value, ALL_DEPARTMENTS)
                }
                onQueryChange={(value) => setParam('q', value)}
                onOpen={(userId) => list.open('person', userId)}
                onChanged={directory.reload}
              />
            ) : tab === 'members' ? (
              <MembersView
                members={members.members}
                failed={members.failed}
                query={searchParams.get('q') ?? ''}
                onQueryChange={(value) => setParam('q', value)}
                onRetry={members.reload}
                onOpen={(accountUuid) => list.open('member', accountUuid)}
              />
            ) : tab === 'usage' ? (
              <UsageTab onViewTasks={setViewingTasks} />
            ) : (
              <ActivityTab onViewTask={setViewingTasks} />
            )}
          </TabsContent>
        ))}
      </Tabs>
      {tasksSheet}
    </div>
  );
}

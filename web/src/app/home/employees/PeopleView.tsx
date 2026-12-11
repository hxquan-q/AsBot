import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Settings2, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import type {
  WorkbenchAdminEmployee,
  WorkbenchDepartment,
  WorkbenchRole,
} from '@/app/infra/http/BackendClient';
import EntityLoadState from '@/components/EntityLoadState';
import { EmptyState } from '@/components/page/empty-state';
import { PageSearch } from '@/components/page/page-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { PasswordRevealDialog, type RevealedPassword } from './AccountDialogs';
import { BulkAccountsDialog } from './BulkAccountsDialog';
import DepartmentsTab from './DepartmentsTab';
import { NewEmployeeDialog, type NewEmployeeResult } from './NewEmployeeDialog';
import { AccountBadge, displayName } from './PersonDetail';
import { returnKey } from './access';

// The department filter's values besides a department's ID: every person,
// and the people without a department. IDs are numbers, so neither collides.
export const ALL_DEPARTMENTS = 'all';
export const NO_DEPARTMENT = 'none';

/**
 * The business people the member may see, filtered by department on the left
 * and by name on top; a row opens the person's detail.
 */
export default function PeopleView({
  employees,
  departments,
  roles,
  department,
  query,
  onDepartmentChange,
  onQueryChange,
  onOpen,
  onChanged,
}: {
  employees: WorkbenchAdminEmployee[] | null;
  departments: WorkbenchDepartment[] | null;
  roles: WorkbenchRole[] | null;
  /** The chosen filter: a department ID, `all` or `none`. */
  department: string;
  query: string;
  onDepartmentChange: (department: string) => void;
  onQueryChange: (query: string) => void;
  onOpen: (userId: string) => void;
  /** People, departments or roles changed here; read them again. */
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [newOpen, setNewOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [managing, setManaging] = useState(false);
  const [revealed, setRevealed] = useState<RevealedPassword | null>(null);

  // A department deleted meanwhile no longer filters the list.
  const active =
    department === NO_DEPARTMENT ||
    (departments ?? []).some((item) => String(item.id) === department)
      ? department
      : ALL_DEPARTMENTS;

  // Counted over the people the list holds, so a filter never shows more.
  const counts = useMemo(() => {
    const byDepartment = new Map<string, number>();
    for (const employee of employees ?? []) {
      const key = employee.department
        ? String(employee.department.id)
        : NO_DEPARTMENT;
      byDepartment.set(key, (byDepartment.get(key) ?? 0) + 1);
    }
    return byDepartment;
  }, [employees]);

  const filters = [
    {
      value: ALL_DEPARTMENTS,
      label: t('peopleAdmin.departments.all'),
      count: employees?.length ?? 0,
    },
    ...(departments ?? []).map((item) => ({
      value: String(item.id),
      label: item.name,
      count: counts.get(String(item.id)) ?? 0,
    })),
    {
      value: NO_DEPARTMENT,
      label: t('peopleAdmin.departments.unassigned'),
      count: counts.get(NO_DEPARTMENT) ?? 0,
    },
  ];

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (employees ?? []).filter(
      (employee) =>
        (active === ALL_DEPARTMENTS ||
          String(employee.department?.id ?? NO_DEPARTMENT) === active) &&
        (!needle ||
          employee.user_name.toLowerCase().includes(needle) ||
          employee.user_id.toLowerCase().includes(needle)),
    );
  }, [employees, query, active]);

  function created(result: NewEmployeeResult) {
    setNewOpen(false);
    if (result.password) {
      setRevealed({
        name: result.userName,
        userId: result.userId,
        password: result.password,
      });
    } else {
      toast.success(t('employeesAdmin.created'));
    }
    onChanged();
  }

  return (
    <div className="grid min-w-0 gap-4 pb-4 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <aside className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-0 lg:self-start">
        <h2 className="px-1 text-sm font-medium">
          {t('peopleAdmin.departments.heading')}
        </h2>
        <nav
          aria-label={t('peopleAdmin.departments.filterLabel')}
          className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0"
        >
          {filters.map((filter) => (
            <Button
              key={filter.value}
              type="button"
              variant="ghost"
              aria-pressed={filter.value === active}
              onClick={() => onDepartmentChange(filter.value)}
              className="h-8 shrink-0 justify-between gap-3 rounded-lg px-3 font-normal aria-pressed:bg-accent aria-pressed:font-medium aria-pressed:text-accent-foreground lg:w-full"
            >
              <span className="truncate">{filter.label}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {filter.count}
              </span>
            </Button>
          ))}
        </nav>
        <Button
          variant="ghost"
          size="sm"
          className="justify-start self-start text-muted-foreground"
          onClick={() => setManaging(true)}
        >
          <Settings2 />
          {t('peopleAdmin.departments.manage')}
        </Button>
      </aside>

      <section className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <PageSearch
            className="basis-full sm:max-w-sm sm:basis-0"
            value={query}
            onChange={onQueryChange}
            label={t('employeesAdmin.search')}
          />
          <Button
            size="sm"
            className="ml-auto rounded-lg"
            onClick={() => setNewOpen(true)}
          >
            <Users />
            {t('employeesAdmin.newEmployee')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-lg"
            onClick={() => setBulkOpen(true)}
          >
            <UserPlus />
            {t('employeesAdmin.bulk.title')}
          </Button>
        </div>
        {employees === null ? (
          <EntityLoadState />
        ) : shown.length === 0 ? (
          <EmptyState
            compact
            description={t(
              employees.length === 0
                ? 'employeesAdmin.empty'
                : 'employeesAdmin.noMatch',
            )}
          />
        ) : (
          <Table containerClassName="rounded-xl border">
            <TableHeader>
              <TableRow>
                <TableHead>{t('employeesAdmin.name')}</TableHead>
                <TableHead className="max-md:hidden">
                  {t('employeesAdmin.department')}
                </TableHead>
                <TableHead>{t('peopleAdmin.list.roles')}</TableHead>
                <TableHead className="max-lg:hidden">
                  {t('peopleAdmin.list.bots')}
                </TableHead>
                <TableHead className="max-sm:hidden">
                  {t('employeesAdmin.account')}
                </TableHead>
                <TableHead className="w-8">
                  <span className="sr-only">{t('employeesAdmin.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((employee) => (
                <TableRow
                  key={employee.user_id}
                  className="cursor-pointer"
                  onClick={() => onOpen(employee.user_id)}
                >
                  <TableCell className="max-w-56">
                    <button
                      type="button"
                      data-return-key={returnKey('person', employee.user_id)}
                      aria-label={t('peopleAdmin.list.open', {
                        name: displayName(employee),
                      })}
                      className="block max-w-full truncate rounded-sm text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpen(employee.user_id);
                      }}
                    >
                      {displayName(employee)}
                    </button>
                    <span className="block truncate font-mono text-xs text-muted-foreground">
                      {employee.user_id}
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground max-md:hidden">
                    {employee.department?.name ??
                      t('peopleAdmin.departments.unassigned')}
                  </TableCell>
                  <TableCell className="max-w-64 whitespace-normal">
                    {employee.roles.length === 0 ? (
                      <span className="text-muted-foreground">
                        {t('employeesAdmin.noRoles')}
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {employee.roles.map((role) => (
                          <Badge key={role.id} variant="secondary">
                            {role.name}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="max-w-64 truncate text-muted-foreground max-lg:hidden">
                    {employee.bots.length === 0
                      ? t('employeesAdmin.noBots')
                      : employee.bots.map((bot) => bot.name).join(', ')}
                  </TableCell>
                  <TableCell className="max-sm:hidden">
                    <AccountBadge employee={employee} />
                  </TableCell>
                  <TableCell className="w-8 text-muted-foreground">
                    <ChevronRight className="size-4" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <NewEmployeeDialog
        open={newOpen}
        departments={departments ?? []}
        roles={roles ?? []}
        onClose={() => setNewOpen(false)}
        onDone={created}
      />
      <BulkAccountsDialog
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        onDone={onChanged}
      />
      <PasswordRevealDialog
        revealed={revealed}
        onClose={() => setRevealed(null)}
      />
      <Sheet
        open={managing}
        onOpenChange={(open) => {
          setManaging(open);
          if (!open) onChanged();
        }}
      >
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 p-0 sm:max-w-lg"
        >
          <SheetHeader className="border-b p-5">
            <SheetTitle>{t('peopleAdmin.departments.manage')}</SheetTitle>
            <SheetDescription className="sr-only">
              {t('employeesAdmin.departments.intro')}
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            <DepartmentsTab />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { UsersRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCreateOptions } from '@/app/home/components/quick-actions/useCreateOptions';
import { WorkspaceQuotaTooltip } from '@/app/home/components/workspace-quota/WorkspaceQuotaTooltip';
import { useCanSeeRoles } from '@/app/home/digital-employees/hooks';

const labels: Record<string, string> = {
  'digital-employee': 'asbot.digitalEmployees.create',
  schedule: 'schedules.create',
  knowledge: 'knowledge.createKnowledgeBase',
};

const actionClass =
  'h-full min-h-11 w-full justify-start gap-2 whitespace-normal px-3 py-2 text-start';

export default function DashboardActions() {
  const { t } = useTranslation();
  const { options } = useCreateOptions();
  const canSeeRoles = useCanSeeRoles();
  const actions = options.filter((option) => Object.hasOwn(labels, option.id));
  if (!actions.length && !canSeeRoles) return null;

  return (
    <section aria-labelledby="dashboard-actions-heading" className="mb-5">
      <h2 id="dashboard-actions-heading" className="mb-2 text-sm font-semibold">
        {t('adminNav.dashboard.actions')}
      </h2>
      <ul className="grid grid-cols-2 gap-2 @3xl/monitoring:grid-cols-4">
        {actions.map((option) => {
          const content = (
            <>
              {option.icon}
              <span>{t(labels[option.id])}</span>
            </>
          );
          return (
            <li key={option.id} className="grid min-w-0">
              {option.quota?.disabled ? (
                <WorkspaceQuotaTooltip
                  quota={option.quota}
                  resource={option.label}
                >
                  <Button disabled variant="outline" className={actionClass}>
                    {content}
                  </Button>
                </WorkspaceQuotaTooltip>
              ) : (
                <Button asChild variant="outline" className={actionClass}>
                  <Link to={option.route}>{content}</Link>
                </Button>
              )}
            </li>
          );
        })}
        {canSeeRoles && (
          <li className="grid min-w-0">
            <Button asChild variant="outline" className={actionClass}>
              <Link to="/home/employees?tab=roles">
                <UsersRound />
                <span>{t('adminNav.dashboard.employeeAccess')}</span>
              </Link>
            </Button>
          </li>
        )}
      </ul>
    </section>
  );
}

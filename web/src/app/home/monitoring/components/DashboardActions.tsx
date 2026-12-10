import { useCallback, useLayoutEffect, useRef } from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ContactRound, UsersRound } from 'lucide-react';
import { useCurrentWorkspace } from '@/app/infra/http';
import { Button } from '@/components/ui/button';
import { useCreateOptions } from '@/app/home/components/quick-actions/useCreateOptions';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import { useCanSeeRoles } from '@/app/home/digital-employees/hooks';

const labels: Record<string, string> = {
  'digital-employee': 'asbot.digitalEmployees.create',
  schedule: 'schedules.create',
  knowledge: 'knowledge.createKnowledgeBase',
};

const actionClass =
  'h-auto min-h-11 w-full justify-start gap-2 whitespace-normal px-3 py-2 text-start';

export default function DashboardActions() {
  const { t } = useTranslation();
  const { options } = useCreateOptions();
  const { refreshBots, refreshKnowledgeBases } = useSidebarData();
  const current = useCurrentWorkspace();
  const canViewEmployees = current?.permissions.includes('resource.view');
  const workspace = current?.workspace.uuid;
  const account = current?.membership.account_uuid;
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const list = useRef<HTMLUListElement>(null);
  const origin = location.state?.dashboardAction;
  const saveOrigin = useCallback(
    (route: string | null) => {
      void navigate(location.pathname + location.search + location.hash, {
        replace: true,
        flushSync: route !== null,
        preventScrollReset: true,
        state: {
          ...location.state,
          dashboardAction:
            route === null ? null : { workspace, account, route },
        },
      });
    },
    [navigate, location, workspace, account],
  );
  useLayoutEffect(() => {
    if (navigationType !== 'POP' || !workspace || !account || !origin) return;
    saveOrigin(null);
    if (
      origin.workspace !== workspace ||
      origin.account !== account ||
      location.state?.dashboardChecks ||
      document.activeElement !== document.body
    )
      return;
    const target = Array.from(
      list.current?.querySelectorAll<HTMLElement>(
        'a[href], [data-disabled-route]',
      ) ?? [],
    ).find(
      (node) =>
        (node.getAttribute('href') ?? node.dataset.disabledRoute) ===
        origin.route,
    );
    target?.focus();
  }, [navigationType, workspace, account, origin, saveOrigin, location.state]);
  const canSeeRoles = useCanSeeRoles();
  const actions = options.filter((option) => Object.hasOwn(labels, option.id));
  if (!actions.length && !canSeeRoles && !canViewEmployees) return null;

  return (
    <section aria-labelledby="dashboard-actions-heading" className="mb-5">
      <h2 id="dashboard-actions-heading" className="mb-2 text-sm font-semibold">
        {t('adminNav.dashboard.actions')}
      </h2>
      <ul
        ref={list}
        onClickCapture={(event) => {
          if (
            event.button ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey
          )
            return;
          const link =
            event.target instanceof Element && event.target.closest('a[href]');
          if (!link) return;
          saveOrigin(link.getAttribute('href'));
        }}
        className="grid grid-cols-2 gap-2 @lg/monitoring:grid-cols-3 @4xl/monitoring:grid-cols-5"
      >
        {canViewEmployees && (
          <li className="grid min-w-0 content-start">
            <Button asChild variant="outline" className={actionClass}>
              <Link to="/home/digital-employees">
                <ContactRound aria-hidden="true" />
                <span>{t('asbot.digitalEmployees.title')}</span>
              </Link>
            </Button>
          </li>
        )}
        {actions.map((option) => {
          const content = (
            <>
              {option.icon}
              <span
                id={`dashboard-action-${option.id}`}
                className="min-w-0 [overflow-wrap:anywhere]"
              >
                {t(labels[option.id])}
              </span>
            </>
          );
          return (
            <li
              key={option.id}
              data-disabled-route={
                option.quota?.disabled ? option.route : undefined
              }
              tabIndex={-1}
              className="grid min-w-0 content-start rounded-md focus-visible:outline-2 focus-visible:outline-ring"
            >
              {option.quota?.disabled ? (
                <div className="min-w-0 space-y-1.5">
                  <Button
                    disabled
                    aria-describedby={`dashboard-quota-${option.id}`}
                    variant="outline"
                    className={actionClass}
                  >
                    {content}
                  </Button>
                  <p
                    role="status"
                    id={`dashboard-quota-${option.id}`}
                    className="text-xs text-muted-foreground [overflow-wrap:anywhere]"
                  >
                    {option.quota.failed
                      ? t('limitation.quotaCheckFailed')
                      : option.quota.loading
                        ? t('limitation.quotaLoadingTooltip')
                        : t('adminNav.dashboard.quotaReached', {
                            resource:
                              option.id === 'digital-employee'
                                ? t('bots.title')
                                : option.label,
                            count: option.quota.count,
                            max: option.quota.max,
                          })}
                  </p>
                  {option.quota.failed && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-describedby={`dashboard-action-${option.id}`}
                      onClick={(event) => {
                        event.currentTarget
                          .closest('li')
                          ?.focus({ preventScroll: true });
                        void (option.id === 'digital-employee'
                          ? refreshBots()
                          : refreshKnowledgeBases());
                      }}
                    >
                      {t('common.retry')}
                    </Button>
                  )}
                </div>
              ) : (
                <Button asChild variant="outline" className={actionClass}>
                  <Link to={option.route}>{content}</Link>
                </Button>
              )}
            </li>
          );
        })}
        {canSeeRoles && (
          <li className="grid min-w-0 content-start">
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

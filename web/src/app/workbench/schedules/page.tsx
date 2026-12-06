import { useTranslation } from 'react-i18next';
import { ScheduleList } from '../components/schedule-list';

/** The employee's scheduled tasks across all digital employees. */
export default function WorkbenchSchedulesPage() {
  const { t } = useTranslation();
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div
        data-testid="workbench-schedules"
        className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pt-8 pb-10"
      >
        <ScheduleList
          emptyText={t('workbench.schedules.empty')}
          header={
            <>
              <h1 className="text-xl font-semibold">
                {t('workbench.schedules.title')}
              </h1>
              <p className="text-muted-foreground mt-1 text-sm">
                {t('workbench.schedules.description')}
              </p>
            </>
          }
        />
      </div>
    </div>
  );
}

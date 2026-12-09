import { useTranslation } from 'react-i18next';
import LoadErrorState from '@/components/LoadErrorState';
import { Skeleton } from '@/components/ui/skeleton';
import { useWorkbench } from '../context';
import { errorText } from '../errors';

/** Loading and recovery for surfaces backed by the same task list. */
export function TaskListState({ onRetryStart }: { onRetryStart?: () => void }) {
  const { t } = useTranslation();
  const { tasksError, refreshTasks } = useWorkbench();
  if (tasksError)
    return (
      <LoadErrorState
        compact
        title={t('workbench.tasks.loadFailed')}
        description={errorText(t, tasksError)}
        onRetry={() => {
          onRetryStart?.();
          return refreshTasks();
        }}
      />
    );
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t('workbench.tasks.loading')}
      className="flex flex-col gap-2 px-4 py-2"
    >
      {[0, 1, 2].map((index) => (
        <Skeleton key={index} className="h-6 rounded-md" />
      ))}
    </div>
  );
}

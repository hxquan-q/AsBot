import { useCallback, useEffect, useState } from 'react';
import { listSchedules, type WorkbenchSchedule } from '../api';
import { useWorkbench } from '../context';

export interface Schedules {
  /** null until the first list arrives. */
  schedules: WorkbenchSchedule[] | null;
  /** The last list failed; the page offers to try again. */
  failed: boolean;
  reload: () => Promise<void>;
  /** Put a created or changed schedule in the list. */
  upsert: (schedule: WorkbenchSchedule) => void;
  remove: (scheduleUuid: string) => void;
}

/** The employee's schedules, newest first, as the server lists them. */
export function useSchedules(): Schedules {
  const { showError } = useWorkbench();
  const [schedules, setSchedules] = useState<WorkbenchSchedule[] | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      setSchedules(await listSchedules());
      setFailed(false);
    } catch (error) {
      // A lost connection or an expired sign-in: say so and offer a retry
      // instead of showing an empty list.
      showError(error);
      setFailed(true);
    }
  }, [showError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const upsert = useCallback((schedule: WorkbenchSchedule) => {
    setSchedules((list) =>
      list?.some((item) => item.uuid === schedule.uuid)
        ? list.map((item) => (item.uuid === schedule.uuid ? schedule : item))
        : [schedule, ...(list ?? [])],
    );
  }, []);

  const remove = useCallback((scheduleUuid: string) => {
    setSchedules(
      (list) => list?.filter((item) => item.uuid !== scheduleUuid) ?? null,
    );
  }, []);

  return { schedules, failed, reload, upsert, remove };
}

import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  clearPendingRunnerInstall,
  lookupRegisteredRunner,
  readRunnerInstallIntent,
  runnerInstallErrorMessage,
  type InstalledRunner,
  type RunnerInstallIntent,
} from '../runner-marketplace';

export default function DelayedRunnerRegistration({
  pending,
  onAvailable,
  focusSelector,
}: {
  pending: RunnerInstallIntent;
  onAvailable: (runner: InstalledRunner) => void;
  focusSelector: () => void;
}) {
  const { t } = useTranslation();
  const panel = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  useLayoutEffect(() => () => request.current?.abort(), []);

  function finish() {
    if (panel.current?.contains(document.activeElement)) focusSelector();
    clearPendingRunnerInstall(
      pending.scope,
      pending.taskId,
      pending.submissionId,
    );
  }

  async function check() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFeedback('');
    try {
      const result = await lookupRegisteredRunner(pending, controller.signal);
      const current = readRunnerInstallIntent(pending.scope);
      if (
        controller.signal.aborted ||
        current?.taskId !== pending.taskId ||
        current.submissionId !== pending.submissionId
      )
        return;
      if (result) {
        onAvailable(result);
        toast.success(
          t('agents.runnerInstallSuccess', { runner: pending.pluginLabel }),
        );
        finish();
      } else setFeedback(t('agents.runnerStillUnavailable'));
    } catch (error) {
      if (!controller.signal.aborted)
        setFeedback(runnerInstallErrorMessage(error, t));
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <div ref={panel} className="space-y-2 rounded-md border p-3 text-sm">
      <p>
        {t(
          pending.taskId === null
            ? 'agents.runnerSubmissionUnconfirmed'
            : 'agents.runnerRegistrationDelayed',
          { runner: pending.pluginLabel },
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-disabled={busy}
          aria-busy={busy}
          onClick={() => void check()}
        >
          {busy ? t('common.loading') : t('common.retry')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            request.current?.abort();
            finish();
          }}
        >
          {t('agents.stopCheckingRunner')}
        </Button>
      </div>
      <p role="status" className="text-muted-foreground empty:hidden">
        {feedback}
      </p>
    </div>
  );
}

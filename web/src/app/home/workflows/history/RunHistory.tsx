import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, History, RefreshCw } from 'lucide-react';
import { backendClient } from '@/app/infra/http';
import type { WorkflowExecution } from '@/app/infra/entities/api';
import LoadErrorState from '@/components/LoadErrorState';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  ExecutionDetail,
  StatusDot,
  formatDuration,
  formatStartedAt,
  triggerLabel,
} from './ExecutionDetail';

const PAGE_SIZE = 20;

export default function RunHistory({ workflowId }: { workflowId: string }) {
  const [params] = useSearchParams();
  const wanted = params.get('run');
  return (
    <HistoryView
      key={JSON.stringify([workflowId, wanted])}
      workflowId={workflowId}
      wanted={wanted}
    />
  );
}

function HistoryView({
  workflowId,
  wanted,
}: {
  workflowId: string;
  wanted: string | null;
}) {
  const { t } = useTranslation();
  const [reading, setReading] = useState(Boolean(wanted));
  const [chosen, setChosen] = useState<string | null>(wanted);
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [detailRevision, setDetailRevision] = useState(0);
  const [executions, setExecutions] = useState<WorkflowExecution[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const backButton = useRef<HTMLButtonElement>(null);
  const selectedRow = useRef<HTMLButtonElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const focusAfterToggle = useRef(false);
  useLayoutEffect(() => {
    if (!focusAfterToggle.current) return;
    focusAfterToggle.current = false;
    if (reading) backButton.current?.focus();
    else (selectedRow.current ?? listHeading.current)?.focus();
  }, [reading]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    backendClient
      .getWorkflowExecutions(workflowId, PAGE_SIZE, offset)
      .then(
        (result) => {
          if (!active) return;
          const lastPage =
            Math.max(0, Math.ceil(result.total / PAGE_SIZE) - 1) * PAGE_SIZE;
          if (offset > lastPage) {
            setChosen(null);
            setExecutions([]);
            setOffset(lastPage);
            return;
          }
          setExecutions(result.executions);
          setTotal(result.total);
          setError('');
        },
        (err) => {
          if (active) setError(String(err));
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workflowId, offset, revision]);

  const selectedId = chosen ?? executions[0]?.uuid;
  function changePage(next: number) {
    setLoading(true);
    setExecutions([]);
    setChosen(null);
    setOffset(next);
  }

  if (
    !chosen &&
    !loading &&
    !error &&
    executions.length === 0 &&
    offset === 0
  ) {
    return (
      <div className="flex h-full min-h-80 flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-8 text-center">
        <History className="size-8 text-muted-foreground" />
        <p className="text-sm font-medium">{t('workflows.run.noExecutions')}</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          {t('workflows.run.noExecutionsHint')}
        </p>
      </div>
    );
  }

  return (
    <div className="grid h-full min-h-0 gap-4 lg:grid-cols-[minmax(260px,340px)_1fr]">
      <div
        className={cn(
          'flex min-h-0 flex-col rounded-xl border',
          reading && 'max-lg:hidden',
        )}
      >
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
          <h3 ref={listHeading} tabIndex={-1} className="text-sm font-medium">
            {loading && !executions.length
              ? t('common.loading')
              : t('workflows.run.total', { count: total })}
          </h3>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={t('common.refresh')}
            disabled={loading}
            onClick={() => setRevision((value) => value + 1)}
          >
            <RefreshCw className={cn('size-4', loading && 'animate-spin')} />
          </Button>
        </div>
        {error && (
          <p role="alert" className="px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {executions.map((execution) => {
            const active = selectedId === execution.uuid;
            return (
              <Button
                key={execution.uuid}
                ref={active ? selectedRow : undefined}
                type="button"
                variant="ghost"
                aria-pressed={active}
                data-testid="workflow-execution-row"
                className={cn(
                  'h-auto w-full justify-start gap-3 rounded-lg px-2.5 py-2 text-left font-normal whitespace-normal',
                  active && 'bg-muted',
                )}
                onClick={() => {
                  focusAfterToggle.current = !reading;
                  setReading(true);
                  setChosen(execution.uuid);
                  setDetailRevision((value) => value + 1);
                }}
              >
                <StatusDot status={execution.status} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium tabular-nums">
                    {formatStartedAt(execution.started_at)}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {triggerLabel(execution.trigger, t)} ·{' '}
                    {execution.input_text ||
                      t(`workflows.run.status.${execution.status}`)}
                  </span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {formatDuration(execution.duration_ms)}
                </span>
              </Button>
            );
          })}
        </div>
        {total > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={t('common.previous')}
              disabled={offset === 0}
              onClick={() => changePage(Math.max(0, offset - PAGE_SIZE))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="tabular-nums">
              {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} / {total}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={t('common.next')}
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => changePage(offset + PAGE_SIZE)}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        )}
      </div>
      <div
        className={cn('min-h-0 overflow-y-auto', !reading && 'max-lg:hidden')}
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mb-2 lg:hidden"
          ref={backButton}
          onClick={() => {
            focusAfterToggle.current = true;
            setReading(false);
          }}
        >
          <ChevronLeft className="size-4" />
          {t('workflows.runsTab')}
        </Button>
        {selectedId ? (
          <RunDetails
            key={selectedId}
            workflowId={workflowId}
            runId={selectedId}
            revision={revision + detailRevision}
          />
        ) : (
          <div className="flex h-full min-h-60 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">
            {t('workflows.run.selectExecution')}
          </div>
        )}
      </div>
    </div>
  );
}

function RunDetails({
  workflowId,
  runId,
  revision,
}: {
  workflowId: string;
  runId: string;
  revision: number;
}) {
  const { t } = useTranslation();
  const [execution, setExecution] = useState<WorkflowExecution>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    backendClient
      .getWorkflowExecution(workflowId, runId)
      .then(
        (result) => {
          if (!active) return;
          setExecution(result.execution);
          setError('');
        },
        (err) => {
          if (active) setError(String(err));
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workflowId, runId, revision, attempt]);
  if (error)
    return (
      <LoadErrorState
        compact
        description={error}
        busy={loading}
        onRetry={() => setAttempt((value) => value + 1)}
      />
    );
  if (!execution)
    return (
      <p role="status" className="p-3 text-sm text-muted-foreground">
        {t('common.loading')}
      </p>
    );
  return <ExecutionDetail execution={execution} />;
}

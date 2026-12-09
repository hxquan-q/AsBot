import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Plus, Settings2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import ProcessorCommand from '@/app/home/components/entity-select/ProcessorCommand';
import { eventPatternLabel } from '@/app/home/components/event-patterns/event-pattern-groups';
import { backendClient } from '@/app/infra/http';
import type {
  PluginProcessorBinding,
  WorkflowSummary,
} from '@/app/infra/entities/api';

export const isListener = (binding: PluginProcessorBinding) =>
  binding.kind === 'workflow';

/** Workflows that also get this bot's events, next to whatever answers them. */
export default function WorkflowListeners({
  value,
  onChange,
  onEdit,
  readOnly = false,
  routed = [],
}: {
  /** All subscriptions of the bot; only workflows are shown here. */
  value: PluginProcessorBinding[];
  onChange: (value: PluginProcessorBinding[]) => void;
  onEdit?: (uuid: string) => void;
  readOnly?: boolean;
  routed?: string[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [workflows, setWorkflows] = useState<WorkflowSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    backendClient
      .getWorkflows()
      .then((result) => {
        if (active) {
          setWorkflows(result.workflows);
          setFailed(false);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  const listeners = value.filter(isListener);
  const free = (workflows ?? []).filter(
    (item) => !listeners.some((entry) => entry.processor_uuid === item.uuid),
  );
  const replace = (uuid: string, next?: PluginProcessorBinding) =>
    onChange(
      value.flatMap((item) =>
        isListener(item) && item.processor_uuid === uuid
          ? next
            ? [next]
            : []
          : [item],
      ),
    );
  const workflowNames = new Map(
    workflows?.map((workflow) => [workflow.uuid, workflow]),
  );
  const nameOf = (uuid: string) =>
    workflowNames.get(uuid)?.name ??
    (workflows ? t('workflows.listeners.missing') + ' · ' + uuid : uuid);
  return (
    <div className="space-y-3" data-testid="workflow-listeners">
      {workflows === null && !failed && (
        <p role="status" className="py-2 text-sm text-muted-foreground">
          {t('common.loading')}
        </p>
      )}
      {listeners.map((binding) => {
        const workflow = workflowNames.get(binding.processor_uuid);
        const name = nameOf(binding.processor_uuid);
        return (
          <Card
            key={binding.processor_uuid}
            className="gap-0 rounded-lg py-0 shadow-none"
          >
            <CardContent className="flex items-center gap-3 p-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted text-lg">
                {workflow?.emoji || '🔄'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium" title={name}>
                  {name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {(workflow?.event_patterns ?? [])
                    .map((pattern) => eventPatternLabel(pattern, t))
                    .join(' · ')}
                </span>
              </span>
              {onEdit ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label={t('workflows.listeners.edit', { name })}
                  onClick={() => onEdit(binding.processor_uuid)}
                >
                  <Settings2 className="size-4" />
                </Button>
              ) : (
                <Button asChild variant="ghost" size="icon" className="size-8">
                  <Link
                    to={`/home/workflows?id=${binding.processor_uuid}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('workflows.listeners.edit', { name })}
                  >
                    <Settings2 className="size-4" />
                  </Link>
                </Button>
              )}
              <Switch
                disabled={readOnly}
                aria-label={t('workflows.listeners.enable', { name })}
                checked={binding.enabled}
                onCheckedChange={(enabled) =>
                  replace(binding.processor_uuid, { ...binding, enabled })
                }
              />
              <Button
                disabled={readOnly}
                type="button"
                size="icon"
                variant="ghost"
                className="size-8"
                aria-label={t('workflows.listeners.remove', { name })}
                onClick={() => replace(binding.processor_uuid)}
              >
                <X className="size-4" />
              </Button>
            </CardContent>
          </Card>
        );
      })}
      {onEdit &&
        routed
          .filter(
            (uuid) => !listeners.some((item) => item.processor_uuid === uuid),
          )
          .map((uuid) => (
            <Button
              key={uuid}
              variant="outline"
              type="button"
              size="sm"
              onClick={() => onEdit(uuid)}
            >
              {nameOf(uuid)}
            </Button>
          ))}
      {failed && (
        <div role="alert" className="flex items-center gap-2 text-sm">
          {t('adminNav.list.sourceUnavailable', {
            source: t('workflows.title'),
          })}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      )}
      {workflows !== null &&
        !failed &&
        !listeners.length &&
        !routed.length &&
        (readOnly || !free.length) && (
          <p className="text-sm text-muted-foreground">
            {t('asbot.digitalEmployees.noWorkflowSubscriptions')}
          </p>
        )}
      {!readOnly && !failed && free.length > 0 && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full border-dashed"
            >
              <Plus className="size-4" />
              {t('workflows.listeners.add')}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-0" align="start">
            <ProcessorCommand
              value=""
              groups={[
                {
                  heading: t('workflows.title'),
                  items: free
                    .filter((item) => item.uuid)
                    .map((item) => ({
                      value: item.uuid!,
                      kind: 'workflow' as const,
                      name: item.name,
                      emoji: item.emoji,
                    })),
                },
              ]}
              onSelect={(uuid) => {
                setOpen(false);
                onChange([
                  ...value,
                  { processor_uuid: uuid, kind: 'workflow', enabled: true },
                ]);
              }}
            />
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

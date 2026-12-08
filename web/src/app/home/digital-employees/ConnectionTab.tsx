import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ExternalLink } from 'lucide-react';
import type { Agent, Bot, EventBinding } from '@/app/infra/entities/api';
import type { IDynamicFormItemSchema } from '@/app/infra/entities/form/dynamic';
import { SubsetForm } from '@/app/home/components/runner-layout/RunnerConfigLayout';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { Values } from './model';

/**
 * How the business system reaches the digital employee: the chat address and
 * the token settings, edited with the page's Save, and a read-only summary of
 * where its events go.
 */
export default function ConnectionTab({
  bot,
  fields,
  read,
  write,
  processors,
  canManage,
}: {
  bot: Bot;
  fields: IDynamicFormItemSchema[];
  read: () => Values;
  write: (next: Values) => void;
  /** Processor names for the route summary. */
  processors: Agent[];
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const runtime = (bot.adapter_runtime_values ?? {}) as Values;
  const routes = bot.event_bindings ?? [];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 pb-6">
      <section className="space-y-3 rounded-lg border bg-card p-4">
        <div>
          <h2 className="text-sm font-semibold">
            {t('asbot.digitalEmployees.connectionTitle')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t('asbot.digitalEmployees.connectionHint')}
          </p>
        </div>
        {/* The settings are masked for members without manage rights. */}
        {canManage ? (
          <SubsetForm
            items={fields}
            read={read}
            write={write}
            systemContext={{
              bot_uuid: bot.uuid,
              webhook_url: String(runtime.webhook_full_url ?? ''),
              extra_webhook_url: String(runtime.extra_webhook_full_url ?? ''),
            }}
          />
        ) : (
          <p
            className="text-sm text-muted-foreground"
            data-testid="digital-employee-masked"
          >
            {t('asbot.digitalEmployees.needsManage')}
          </p>
        )}
      </section>

      <section className="space-y-3 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">
              {t('asbot.digitalEmployees.routesTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t('asbot.digitalEmployees.routesHint')}
            </p>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link
              to={`/home/bots?id=${encodeURIComponent(bot.uuid!)}&tab=config`}
            >
              <ExternalLink />
              {t('asbot.digitalEmployees.editRoutes')}
            </Link>
          </Button>
        </div>
        {routes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('asbot.digitalEmployees.noRoutes')}
          </p>
        ) : (
          <ul
            className="divide-y rounded-md border"
            data-testid="digital-employee-routes"
          >
            {routes.map((route, index) => (
              <RouteRow
                key={route.id ?? index}
                route={route}
                processors={processors}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function RouteRow({
  route,
  processors,
}: {
  route: EventBinding;
  processors: Agent[];
}) {
  const { t } = useTranslation();
  const conditions = (route.filters ?? []).map((filter) => {
    const { field, value } = filter as { field?: string; value?: unknown };
    if (field === 'chat_type' && value === 'person')
      return t('asbot.digitalEmployees.routePrivate');
    if (field === 'chat_type' && value === 'group')
      return t('asbot.digitalEmployees.routeGroup');
    if (field === 'is_at_bot' && value === true)
      return t('asbot.digitalEmployees.routeMentioned');
    return `${field} ${String((filter as Values).operator ?? '')} ${JSON.stringify(value)}`;
  });
  const target =
    route.target_type === 'discard'
      ? t('asbot.digitalEmployees.routeDiscard')
      : (processors.find((item) => item.uuid === route.target_uuid)?.name ??
        route.target_uuid);
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
      <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
        {route.event_pattern}
      </code>
      {conditions.map((condition) => (
        <Badge key={condition} variant="secondary" className="font-normal">
          {condition}
        </Badge>
      ))}
      <ArrowRight className="size-3.5 text-muted-foreground" />
      <span className="min-w-0 truncate font-medium">{target}</span>
      {!route.enabled && (
        <Badge variant="outline" className="font-normal">
          {t('asbot.digitalEmployees.routeOff')}
        </Badge>
      )}
    </li>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  AssistantClient,
  type AssistantOverview,
  type AssistantUsage,
} from './client';
import { ERROR_TEXT, Section, errorCode } from './section';
import SettingsSection from './settings-section';
import WechatSection from './wechat-section';
import McpSection from './mcp-section';

type Phase =
  | { name: 'connecting' }
  | { name: 'ready'; overview: AssistantOverview }
  | { name: 'blocked'; reason: string };

const BLOCKED_TEXT: Record<string, string> = {
  ...ERROR_TEXT,
  not_embedded: 'embedAssistant.notEmbedded',
};

function phaseOf(overview: AssistantOverview): Phase {
  return overview.enabled
    ? { name: 'ready', overview }
    : { name: 'blocked', reason: 'assistant_disabled' };
}

function UsageSection({ usage }: { usage: AssistantUsage }) {
  const { t } = useTranslation();
  const used = usage.used.toLocaleString();
  return (
    <Section
      title={t('embedAssistant.usage.title')}
      description={t('embedAssistant.usage.month', { month: usage.month })}
    >
      {usage.limit > 0 ? (
        <>
          <Progress value={Math.min(100, (usage.used / usage.limit) * 100)} />
          <p className="text-sm">
            {t('embedAssistant.usage.ofLimit', {
              used,
              limit: usage.limit.toLocaleString(),
            })}
          </p>
          {usage.used >= usage.limit && (
            <p className="text-sm text-destructive">
              {t('embedAssistant.usage.exhausted')}
            </p>
          )}
        </>
      ) : (
        <p className="text-sm">{t('embedAssistant.usage.noLimit', { used })}</p>
      )}
    </Section>
  );
}

/**
 * Page a business system embeds in an iframe: `/embed/assistant/<bot_uuid>`.
 * There the signed-in employee sets up a personal assistant: its model,
 * instructions and skills, a WeChat account to chat with it, and their own
 * MCP servers.
 *
 * Like the embedded chat it signs nobody in: the embedding page answers token
 * requests (see `../chat/protocol.ts`), and `main.tsx` applies `?theme=dark`.
 */
export default function EmbedAssistantPage() {
  const { botUuid } = useParams();
  const { t } = useTranslation();
  const embedded = window.parent !== window;

  const [client, setClient] = useState<AssistantClient | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>(
    embedded
      ? { name: 'connecting' }
      : { name: 'blocked', reason: 'not_embedded' },
  );

  useEffect(() => {
    if (!embedded || !botUuid) return;
    const created = new AssistantClient(botUuid, window.parent);
    setClient(created);
    return () => created.close();
  }, [botUuid, embedded]);

  useEffect(() => {
    if (!client) return;
    let current = true;
    setPhase({ name: 'connecting' });
    client.overview().then(
      (overview) => {
        if (current) setPhase(phaseOf(overview));
      },
      (error) => {
        if (current) setPhase({ name: 'blocked', reason: errorCode(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [client, attempt]);

  /** Show the assistant as it is after a change. */
  const reload = useCallback(async () => {
    if (!client) return;
    try {
      setPhase(phaseOf(await client.overview()));
    } catch (error) {
      setPhase({ name: 'blocked', reason: errorCode(error) });
    }
  }, [client]);

  if (phase.name !== 'ready' || !client) {
    const blocked = phase.name === 'blocked';
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-background px-6 text-center text-sm text-muted-foreground">
        <p className="max-w-sm">
          {t(
            blocked
              ? (BLOCKED_TEXT[phase.reason] ?? 'embedAssistant.loadFailed')
              : 'embedAssistant.connecting',
          )}
        </p>
        {blocked && phase.reason !== 'not_embedded' && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAttempt((count) => count + 1)}
          >
            {t('embedAssistant.retry')}
          </Button>
        )}
      </div>
    );
  }

  const { overview } = phase;
  return (
    <div className="h-dvh overflow-y-auto bg-background text-foreground">
      <header className="sticky top-0 z-10 flex h-12 items-center border-b bg-background px-4">
        <h1 className="truncate text-sm font-medium">
          {t('embedAssistant.title')}
        </h1>
      </header>
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-5">
        {overview.usage && <UsageSection usage={overview.usage} />}
        <SettingsSection
          client={client}
          overview={overview}
          onChanged={reload}
        />
        <WechatSection
          client={client}
          assistant={overview.assistant}
          onChanged={reload}
        />
        <McpSection
          client={client}
          assistant={overview.assistant}
          onChanged={reload}
        />
      </main>
    </div>
  );
}

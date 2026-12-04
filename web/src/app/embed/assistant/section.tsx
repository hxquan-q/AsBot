import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { AssistantError } from './client';

/** The outcome of the last action in a section; `text` is a message key. */
export type Notice = { text: string; error?: boolean };

/** Messages for the error codes a request can end with. */
export const ERROR_TEXT: Record<string, string> = {
  no_token: 'embedAssistant.noToken',
  unauthorized: 'embedAssistant.signedOut',
  not_assigned: 'embedAssistant.notAssigned',
  assistant_disabled: 'embedAssistant.disabled',
  unavailable: 'embedAssistant.unavailable',
  network: 'embedAssistant.network',
  no_assistant: 'embedAssistant.saveFirst',
  busy: 'embedAssistant.wechat.busy',
  too_many: 'embedAssistant.mcp.tooMany',
  not_found: 'embedAssistant.mcp.gone',
};

export const errorCode = (error: unknown) =>
  error instanceof AssistantError ? error.code : 'failed';

/**
 * The notice for a failed action. The backend's `bad_request` message is not
 * localized, so each action names its own message for it.
 */
export function errorNotice(error: unknown, badRequest?: string): Notice {
  const code = errorCode(error);
  return {
    text:
      code === 'bad_request' && badRequest
        ? badRequest
        : (ERROR_TEXT[code] ?? 'embedAssistant.requestFailed'),
    error: true,
  };
}

export function NoticeLine({ notice }: { notice: Notice | null }) {
  const { t } = useTranslation();
  if (!notice) return null;
  return notice.error ? (
    <p
      className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
      role="alert"
    >
      {t(notice.text)}
    </p>
  ) : (
    <p
      className="flex items-center gap-1.5 text-sm text-muted-foreground"
      role="status"
    >
      <Check className="size-4 shrink-0" />
      {t(notice.text)}
    </p>
  );
}

export function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">{title}</h2>
          {description && (
            <p className="mt-1 text-xs text-muted-foreground">{description}</p>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

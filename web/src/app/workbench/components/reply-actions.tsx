// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/AgentBubbleActionRow.tsx, ui/src/components/OutputFeedbackButtons.tsx,
// ui/src/components/CopyText.tsx and ui/src/lib/use-copy-action.ts
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: the row under a finished reply holds copy, like, dislike
// and retry; a second click on the active vote takes it back; the vote is
// saved by the caller and the buttons wait for it; the downvote reason,
// data-sharing prompt, timestamp, overflow menu and copy toasts are dropped;
// the copy uses the app's clipboard helper; labels are translated.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckIcon,
  CopyIcon,
  RotateCcwIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  XIcon,
} from 'lucide-react';
import { copyToClipboard } from '@/app/utils/clipboard';
import { cn } from '@/lib/utils';
import type { WorkbenchFeedback } from '../turns';

type CopyStatus = 'idle' | 'copied' | 'failed';

/** How long "Copied" or "Couldn't copy" stays before the button rests. */
const RESET_MS = 1500;

const BUTTON_CLASS =
  'inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors disabled:cursor-wait';
const IDLE_CLASS =
  'text-muted-foreground hover:bg-accent hover:text-foreground';

/**
 * The status of a copy button. It turns `copied` only once the clipboard took
 * the text; the latest click owns the status, since writes can resolve out of
 * order.
 */
function useCopyAction() {
  const [status, setStatus] = useState<CopyStatus>('idle');
  const timerRef = useRef<number | undefined>(undefined);
  const latestRef = useRef(0);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const copy = useCallback(async (text: string) => {
    const token = ++latestRef.current;
    const copied = await copyToClipboard(text);
    if (latestRef.current !== token) return;
    setStatus(copied ? 'copied' : 'failed');
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setStatus('idle'), RESET_MS);
  }, []);

  return { status, copy };
}

/** Copy · like · dislike · retry, under a reply whose run has ended. */
export function ReplyActions({
  text,
  feedback,
  onFeedback,
  onRetry,
}: {
  /** The reply's Markdown, copied as is; without it there is no copy button. */
  text: string;
  feedback: WorkbenchFeedback | null;
  /** Saves the vote, null taking it back; absent while the run has no id. */
  onFeedback?: (value: WorkbenchFeedback | null) => Promise<void>;
  /** Sends the message again; absent where a retry is not offered. */
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  const { status, copy } = useCopyAction();
  const [saving, setSaving] = useState(false);

  const vote = (value: WorkbenchFeedback) => {
    if (!onFeedback) return;
    setSaving(true);
    void onFeedback(feedback === value ? null : value).finally(() =>
      setSaving(false),
    );
  };

  const copyLabel = t(
    status === 'copied'
      ? 'workbench.reply.copied'
      : status === 'failed'
        ? 'workbench.reply.copyFailed'
        : 'workbench.reply.copy',
  );

  if (!text && !onFeedback && !onRetry) return null;
  return (
    <div
      data-testid="workbench-reply-actions"
      className="-ml-1.5 flex items-center gap-0.5"
    >
      {text ? (
        <button
          type="button"
          data-testid="workbench-reply-copy"
          onClick={() => void copy(text)}
          aria-label={copyLabel}
          title={copyLabel}
          className={cn(BUTTON_CLASS, IDLE_CLASS)}
        >
          {status === 'copied' ? (
            <CheckIcon className="h-3.5 w-3.5" />
          ) : status === 'failed' ? (
            <XIcon className="text-destructive h-3.5 w-3.5" />
          ) : (
            <CopyIcon className="h-3.5 w-3.5" />
          )}
        </button>
      ) : null}
      {onFeedback ? (
        <>
          <button
            type="button"
            data-testid="workbench-reply-like"
            onClick={() => vote('like')}
            disabled={saving}
            aria-pressed={feedback === 'like'}
            aria-label={t('workbench.reply.like')}
            title={t('workbench.reply.like')}
            className={cn(
              BUTTON_CLASS,
              feedback === 'like'
                ? 'text-green-600 dark:text-green-400'
                : IDLE_CLASS,
            )}
          >
            <ThumbsUpIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="workbench-reply-dislike"
            onClick={() => vote('dislike')}
            disabled={saving}
            aria-pressed={feedback === 'dislike'}
            aria-label={t('workbench.reply.dislike')}
            title={t('workbench.reply.dislike')}
            className={cn(
              BUTTON_CLASS,
              feedback === 'dislike'
                ? 'text-amber-600 dark:text-amber-400'
                : IDLE_CLASS,
            )}
          >
            <ThumbsDownIcon className="h-3.5 w-3.5" />
          </button>
        </>
      ) : null}
      {onRetry ? (
        <button
          type="button"
          data-testid="workbench-reply-retry"
          onClick={onRetry}
          aria-label={t('workbench.reply.retry')}
          title={t('workbench.reply.retry')}
          className={cn(BUTTON_CLASS, IDLE_CLASS)}
        >
          <RotateCcwIcon className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

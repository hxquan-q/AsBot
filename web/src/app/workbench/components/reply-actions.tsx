// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/AgentBubbleActionRow.tsx, ui/src/components/OutputFeedbackButtons.tsx,
// ui/src/components/CopyText.tsx and ui/src/lib/use-copy-action.ts
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// The bar, its buttons, icons and animations are the assistant-ui registry
// thread's `AssistantActionBar` (https://github.com/assistant-ui/assistant-ui,
// MIT License, see ../../../components/assistant-ui/LICENSE).
// The button size, radius and hover and active fills are the StaffDeck chat
// feedback buttons (https://github.com/OpenBMB/StaffDeck,
// frontend-enterprise/src/pages/chat/chatPageStyles.ts CHAT_FEEDBACK_*
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0, see
// ../third_party/staffdeck/LICENSE), in theme colours.
// Modified for AsBot: the bar under a finished reply holds copy, like, dislike
// and retry; a second click on the active vote takes it back; the vote is
// saved by the caller and the buttons wait for it; the downvote reason,
// data-sharing prompt, timestamp, overflow menu and copy toasts are dropped;
// the copy uses the app's clipboard helper; labels are translated; the
// entrances take the WebUI's `ease-standard` curve and stop under reduced
// motion.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionBarPrimitive } from '@assistant-ui/react';
import {
  CheckIcon,
  CopyIcon,
  RefreshCwIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  XIcon,
} from 'lucide-react';
import { TooltipIconButton } from '@/components/assistant-ui/elements/tooltip-icon-button';
import { copyToClipboard } from '@/app/utils/clipboard';
import { cn } from '@/lib/utils';
import type { WorkbenchFeedback } from '../turns';

type CopyStatus = 'idle' | 'copied' | 'failed';

/** How long "Copied" or "Couldn't copy" stays before the button rests. */
const RESET_MS = 1500;

/** StaffDeck's 28px feedback button: a quiet icon that fills on hover. */
const BUTTON_CLASS =
  'text-muted-foreground/80 hover:bg-muted hover:text-foreground size-7 rounded-lg p-0 [&_svg]:size-4';
const SUBMITTED_CLASS = cn(
  BUTTON_CLASS,
  'data-[submitted=true]:bg-muted data-[submitted=true]:text-foreground',
);
const DISLIKED_CLASS = cn(
  BUTTON_CLASS,
  'data-[submitted=true]:bg-destructive/10 data-[submitted=true]:text-destructive',
);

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

/**
 * Copy · like · dislike · retry, under every reply whose run has ended, also
 * while a newer run goes, so earlier answers can be copied and rated.
 */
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
    <ActionBarPrimitive.Root
      data-testid="workbench-reply-actions"
      className="aui-assistant-action-bar-root animate-in fade-in ease-standard -ms-1.5 flex gap-0.5 duration-200 motion-reduce:animate-none"
    >
      {text ? (
        <TooltipIconButton
          tooltip={copyLabel}
          data-testid="workbench-reply-copy"
          onClick={() => void copy(text)}
          className={BUTTON_CLASS}
        >
          {status === 'copied' ? (
            <CheckIcon className="animate-in zoom-in-50 fade-in ease-standard duration-200 motion-reduce:animate-none" />
          ) : status === 'failed' ? (
            <XIcon className="text-destructive animate-in zoom-in-50 fade-in ease-standard duration-200 motion-reduce:animate-none" />
          ) : (
            <CopyIcon className="animate-in zoom-in-75 fade-in ease-standard duration-150 motion-reduce:animate-none" />
          )}
        </TooltipIconButton>
      ) : null}
      {onFeedback ? (
        <>
          <TooltipIconButton
            tooltip={t('workbench.reply.like')}
            data-testid="workbench-reply-like"
            data-submitted={feedback === 'like'}
            aria-pressed={feedback === 'like'}
            disabled={saving}
            onClick={() => vote('like')}
            className={SUBMITTED_CLASS}
          >
            <ThumbsUpIcon />
          </TooltipIconButton>
          <TooltipIconButton
            tooltip={t('workbench.reply.dislike')}
            data-testid="workbench-reply-dislike"
            data-submitted={feedback === 'dislike'}
            aria-pressed={feedback === 'dislike'}
            disabled={saving}
            onClick={() => vote('dislike')}
            className={DISLIKED_CLASS}
          >
            <ThumbsDownIcon />
          </TooltipIconButton>
        </>
      ) : null}
      {onRetry ? (
        <TooltipIconButton
          tooltip={t('workbench.reply.retry')}
          data-testid="workbench-reply-retry"
          onClick={onRetry}
          className={BUTTON_CLASS}
        >
          <RefreshCwIcon />
        </TooltipIconButton>
      ) : null}
    </ActionBarPrimitive.Root>
  );
}

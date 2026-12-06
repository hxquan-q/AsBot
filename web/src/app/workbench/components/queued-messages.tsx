// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/task-chat/TaskChatQueuedMessages.tsx and
// TaskChatComposerBar.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: messages typed during a run wait in the store and go out
// one by one when it ends, so a row only shows its text (or, without text, its
// file names), the number of its files and a withdraw button; drag-and-drop
// ordering, steering, interrupting, editing, images and the server-side queue
// mutations are dropped; texts are translated.
import { useTranslation } from 'react-i18next';
import { CornerDownRightIcon, PaperclipIcon, Undo2Icon } from 'lucide-react';
import type { QueuedMessage } from '../store';

const names = (item: QueuedMessage) =>
  item.files.map((file) => file.name).join(', ');

/** The messages waiting for the run to end, in a strip on top of the composer. */
export function QueuedMessages({
  queue,
  onWithdraw,
}: {
  queue: QueuedMessage[];
  onWithdraw: (id: number) => void;
}) {
  const { t } = useTranslation();
  if (!queue.length) return null;
  return (
    <div
      data-testid="workbench-queue"
      aria-label={t('workbench.queue.title')}
      className="border-border/75 bg-card relative z-0 mx-3 -mb-px overflow-hidden rounded-t-xl rounded-b-none border border-b-0 shadow-sm"
    >
      <div className="max-h-40 overflow-y-auto overscroll-contain">
        {queue.map((item) => (
          <div
            key={item.id}
            data-testid="workbench-queued-message"
            className="border-border/55 flex min-h-10 min-w-0 items-center gap-2 border-b px-3 py-1 text-sm last:border-b-0"
          >
            <CornerDownRightIcon
              className="text-muted-foreground size-3.5 shrink-0"
              aria-hidden="true"
            />
            <span className="text-muted-foreground shrink-0 text-xs">
              {t('workbench.queue.queued')}
            </span>
            <span
              className="min-w-0 flex-1 truncate"
              title={item.text || names(item)}
            >
              {item.text || names(item)}
            </span>
            {item.files.length ? (
              <span
                className="text-muted-foreground flex shrink-0 items-center gap-1 text-xs"
                title={names(item)}
                aria-label={t('workbench.queue.files', {
                  count: item.files.length,
                })}
              >
                <PaperclipIcon className="size-3.5" aria-hidden="true" />
                {item.files.length}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => onWithdraw(item.id)}
              className="text-muted-foreground hover:bg-accent hover:text-foreground flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors"
            >
              <Undo2Icon className="size-3.5" aria-hidden="true" />
              {t('workbench.queue.withdraw')}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

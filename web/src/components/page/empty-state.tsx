// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/EmptyState.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: the section icon in a muted tile replaces paperclip's
// brand artwork, which is not copied; the placement option is dropped; the
// action is a node, so a page can wrap its button (a quota tooltip, a link).
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** What a list shows in place of its rows when it has none. */
export function EmptyState({
  icon: Icon,
  title,
  message,
  action,
}: {
  icon?: LucideIcon;
  /** Optional bold heading above the message. */
  title?: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div
      data-slot="empty-state"
      className="flex w-full flex-1 flex-col items-center justify-center gap-4 px-6 py-12 text-center"
    >
      {Icon ? (
        <div
          aria-hidden="true"
          className="flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground"
        >
          <Icon className="size-6" />
        </div>
      ) : null}
      <div className="max-w-md space-y-1.5">
        {title ? (
          <p className="text-base font-semibold text-foreground">{title}</p>
        ) : null}
        <p className="text-sm whitespace-pre-line text-muted-foreground">
          {message}
        </p>
      </div>
      {action}
    </div>
  );
}

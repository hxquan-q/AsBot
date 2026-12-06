// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/scheduled-tasks/StatusBadge.tsx and the badge
// tones of frontend-enterprise/src/pages/scheduled-tasks/shared.ts
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot: the tones use theme and palette classes with dark-mode
// variants instead of fixed hex colours; the preset text maps are dropped,
// since callers pass translated text and a tone from `schedule-format.ts`.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { BadgeTone } from '../schedule-format';

const TONE_CLASS: Record<BadgeTone, string> = {
  blue: 'bg-blue-500/10 text-blue-700 dark:text-blue-300',
  green: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  orange: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  red: 'bg-destructive/10 text-destructive',
  gray: 'bg-muted text-muted-foreground',
};

export function StatusBadge({
  tone,
  children,
  className,
}: {
  tone: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      data-tone={tone}
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-1 text-[11px] leading-none whitespace-nowrap',
        TONE_CLASS[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

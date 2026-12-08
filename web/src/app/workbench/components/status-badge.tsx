// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/scheduled-tasks/StatusBadge.tsx and the badge
// tones of frontend-enterprise/src/pages/scheduled-tasks/shared.ts
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot: the tones use theme and palette classes with dark-mode
// variants instead of fixed hex colours, in the cobalt palette's tokens without green; the preset text maps are dropped,
// since callers pass translated text and a tone from `schedule-format.ts`.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { BadgeTone } from '../schedule-format';

// The text of each tone is dark enough (light theme) or light enough (dark
// theme) for 4.5:1 on its tint at the badge's 11px.
const TONE_CLASS: Record<BadgeTone, string> = {
  blue: 'bg-primary/10 text-primary-strong',
  sky: 'bg-chart-2/10 text-info-foreground',
  orange: 'bg-chart-4/15 text-warning-foreground',
  red: 'bg-destructive/10 text-red-700 dark:text-destructive',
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
        'inline-flex items-center rounded-full px-2.5 py-1 text-caption leading-none whitespace-nowrap',
        TONE_CLASS[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

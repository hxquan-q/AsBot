// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/QuotaBar.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: the bar takes the used and limit amounts and works out
// the share itself; the fill colours come from the theme (primary, the amber
// chart colour over 70%, destructive over 90%) and the track is rounded; the
// deficit notch is
// dropped.
import { cn } from '@/lib/utils';

function fillColor(percent: number): string {
  if (percent > 90) return 'bg-destructive';
  if (percent > 70) return 'bg-chart-4';
  return 'bg-primary';
}

/** A labelled bar of how much of a limit is used; `limit` must be above 0. */
export function QuotaBar({
  label,
  used,
  limit,
  valueLabel,
  className,
}: {
  label: string;
  used: number;
  limit: number;
  /** The amounts as shown at the right of the label. */
  valueLabel: string;
  className?: string;
}) {
  const percent = Math.min(100, Math.max(0, (used / limit) * 100));

  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs">{label}</span>
        <span className="shrink-0 text-xs font-medium tabular-nums">
          {valueLabel}
        </span>
      </div>
      <div className="bg-muted relative h-2 w-full overflow-hidden rounded-full">
        <div
          role="progressbar"
          aria-valuenow={Math.round(percent)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${label}: ${Math.round(percent)}%`}
          className={cn(
            'absolute inset-y-0 left-0 rounded-full transition-[width] duration-150',
            fillColor(percent),
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

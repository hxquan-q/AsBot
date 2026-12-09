// Adapted from shadcn-admin (https://github.com/satnaing/shadcn-admin)
// the card grid of src/features/apps/index.tsx
// @ de00d9aecf83d50a2aba9770fdf25c4811b39281, MIT License
// (see ../third_party/shadcn-admin/LICENSE).
// Modified for AsBot: the whole card is a link to the item; status badges sit
// after the name instead of a connect button; the icon tile takes an image,
// an emoji or an icon; a muted variant marks items that are switched off; the
// card is a row of the reference list page
// (dev-docs/digital-employee/frontend-baseline.md, R2): a 40px bordered icon
// tile beside a 15px name and a one-line description, two rows to a line,
// with a hover fill and the assistant-ui registry `pressable` press (MIT);
// text colours come from the theme.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** The grid a list page lays its cards in. */
export function EntityGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <ul
      data-slot="entity-grid"
      className={cn('grid gap-x-6 gap-y-1 pb-4 md:grid-cols-2', className)}
    >
      {children}
    </ul>
  );
}

/** One item of a list page: where it leads, what it is and its state. */
export function EntityCard({
  to,
  icon,
  name,
  description,
  badges,
  muted = false,
  stackedBadges = false,
  actions,
}: {
  to: string;
  icon: ReactNode;
  name: string;
  description?: string;
  /** Status shown after the name. */
  badges?: ReactNode;
  /** The item is switched off. */
  muted?: boolean;
  stackedBadges?: boolean;
  actions?: ReactNode;
}) {
  return (
    <li data-slot="entity-card" className="min-w-0">
      <Link
        to={to}
        className={cn(
          !actions && 'h-full',
          'flex min-w-0 items-start gap-3 rounded-xl p-2 transition-[background-color,scale] duration-150 ease-standard outline-none hover:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-ring/50 active:scale-[0.99] motion-reduce:transition-none',
        )}
      >
        <div
          className={cn(
            'flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-card text-lg text-muted-foreground [&_img]:size-6 [&_img]:rounded [&_svg]:size-5',
            muted && 'opacity-60',
          )}
        >
          {icon}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-px">
          <div className="flex min-w-0 items-center gap-2">
            <h2
              className={cn(
                'text-lead truncate font-medium',
                muted && 'text-muted-foreground',
              )}
              title={name}
            >
              {name}
            </h2>
            {badges && !stackedBadges ? (
              <div className="flex shrink-0 items-center gap-1">{badges}</div>
            ) : null}
          </div>
          {(description || !stackedBadges) && (
            <p
              className="min-h-5 truncate text-sm text-muted-foreground"
              title={description}
            >
              {description}
            </p>
          )}
          {stackedBadges && badges && (
            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1">
              {badges}
            </div>
          )}
        </div>
      </Link>
      {actions && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pb-2 pl-[3.75rem] pr-2">
          {actions}
        </div>
      )}
    </li>
  );
}

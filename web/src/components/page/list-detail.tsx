// A list of records on the left and the chosen record on the right: the layout
// of the run logs. Written for AsBot on the shadcn `Button` (MIT); it replaces
// the copies of this layout that the Agent run log and the conversation turn
// list each carried. On wide screens both columns fill the height the layout
// is given and scroll on their own; below `lg` the list is a short scrolling
// box above the detail and the page scrolls.
import type { ComponentProps, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * The two columns. It takes the height of its parent whether that is a flex
 * column or a box of a set height, so a host needs no layout of its own.
 */
export function ListDetail({
  empty,
  className,
  ...props
}: ComponentProps<'div'> & {
  /**
   * Takes the place of both columns while there is no record to list, such as
   * a loading or an empty state. Leave it undefined to show the columns.
   */
  empty?: ReactNode;
}) {
  if (empty !== undefined) return empty;
  return (
    <div
      data-slot="list-detail"
      className={cn(
        'grid min-w-0 gap-6 lg:h-full lg:min-h-0 lg:flex-1 lg:grid-cols-[18rem_minmax(0,1fr)]',
        className,
      )}
      {...props}
    />
  );
}

/** The left column: a heading and the bordered, scrolling list. */
export function ListDetailList({
  title,
  count,
  className,
  children,
  ...props
}: Omit<ComponentProps<'section'>, 'title'> & {
  title: ReactNode;
  /** Shown muted after the title, such as the number of records. */
  count?: ReactNode;
}) {
  return (
    <section
      data-slot="list-detail-list"
      className={cn('flex min-w-0 flex-col gap-2 lg:min-h-0', className)}
      {...props}
    >
      <p className="text-sm font-medium">
        {title}
        {count != null && (
          <span className="ml-2 text-muted-foreground">{count}</span>
        )}
      </p>
      <ListDetailRows>{children}</ListDetailRows>
    </section>
  );
}

/** The scrolling list, also used below a toolbar shared by both columns. */
export function ListDetailRows({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'max-h-72 min-h-0 min-w-0 overflow-y-auto rounded-xl border lg:max-h-none lg:flex-1',
        className,
      )}
      {...props}
    />
  );
}

/** One record of the list; the chosen one carries the primary edge. */
export function ListDetailItem({
  selected,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, 'variant' | 'size'> & {
  selected: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      aria-pressed={selected}
      data-slot="list-detail-item"
      className={cn(
        // The focus ring is drawn inside: the scrolling list clips an outer one.
        'h-auto w-full flex-col items-stretch gap-2 rounded-none border-b border-l-2 border-l-transparent p-4 text-left font-normal whitespace-normal last:border-b-0 focus-visible:ring-inset aria-pressed:border-l-primary aria-pressed:bg-primary/5',
        className,
      )}
      {...props}
    />
  );
}

/** The right column: the chosen record, as a section or an article. */
export function ListDetailPane({
  as: Comp = 'section',
  className,
  ...props
}: ComponentProps<'section'> & { as?: 'section' | 'article' }) {
  return (
    <Comp
      data-slot="list-detail-pane"
      className={cn(
        'min-w-0 space-y-4 lg:min-h-0 lg:overflow-y-auto lg:pr-2',
        className,
      )}
      {...props}
    />
  );
}

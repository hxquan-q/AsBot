// The frame of the employee's list pages, laid out as the WorkBuddy reference
// list pages (dev-docs/digital-employee/frontend-baseline.md, R5) with the
// approved cobalt drafts' bold title (wb4): no bar over the page, but one
// title row at the top of the page panel with the title (or a path back) on
// the left and a search with the page's actions on the right; the content
// follows in a column of up to 1120px.
import type { ReactNode } from 'react';
import { SearchIcon } from 'lucide-react';
import { ShellSidebarTrigger } from '@/components/shell/shell-header';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * The look of a view's main action, a filled primary button: send, start a
 * task with an employee, new scheduled task. It rests on the cobalt glow,
 * darkens on hover and gives a little under the pointer. Outlined buttons
 * (the sidebar's new task, secondary actions) rest on the card shadow, and
 * ghost buttons have none.
 */
export const PRIMARY_ACTION_CLASS =
  'hover:bg-primary-strong rounded-xl shadow-cta transition-[background-color,box-shadow,scale] duration-150 ease-standard motion-safe:active:scale-[0.97] motion-reduce:transition-none disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100 disabled:shadow-none';

export function WorkbenchPage({
  title,
  heading,
  actions,
  busy,
  testId,
  children,
}: {
  title: string;
  /** The title row's left side instead of the title, e.g. section tabs or a path back. */
  heading?: ReactNode;
  /** The title row's right side: a compact search and the page's buttons. */
  actions?: ReactNode;
  busy?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div
        data-testid={testId}
        aria-busy={busy}
        className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 px-4 pt-4 pb-12 sm:px-8 sm:pt-7"
      >
        <header className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-3">
          {/* As wide as the title, the sidebar button on its line; the actions take the rest of the row. */}
          <div className="flex max-w-full min-w-0 flex-none items-center gap-3">
            <ShellSidebarTrigger />
            {heading ?? (
              <h1 className="text-title truncate font-bold">{title}</h1>
            )}
          </div>
          {actions ? (
            // A row of its own on a phone, the rest of the title row from 640px.
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-1 sm:justify-end">
              {actions}
            </div>
          ) : null}
        </header>
        {children}
      </div>
    </div>
  );
}

/** The reference's compact search at the end of a title row. */
export function TitleSearch({
  value,
  onChange,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <label
      className={cn(
        'relative block min-w-0 flex-1 sm:w-72 sm:flex-none',
        className,
      )}
    >
      <SearchIcon
        aria-hidden="true"
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2"
      />
      <Input
        type="search"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        aria-label={label}
        className="bg-card focus-visible:border-primary/60 h-10 rounded-xl pl-10 shadow-none"
      />
    </label>
  );
}

// Adapted from shadcn-admin (https://github.com/satnaing/shadcn-admin)
// the page heading of src/features/apps/index.tsx and
// src/features/settings/components/content-section.tsx
// @ de00d9aecf83d50a2aba9770fdf25c4811b39281, MIT License
// (see ../third_party/shadcn-admin/LICENSE).
// Modified for AsBot: one component with a slot for the page's actions beside
// the title; the heading is 18px and the description 14px, as on the
// reference list pages (dev-docs/digital-employee/frontend-baseline.md, R2),
// since the shell's bar above it already names the page.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** The title of a page, what the page is for, and the actions that apply to all of it. */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="page-header"
      className={cn(
        'flex shrink-0 flex-wrap items-start justify-between gap-x-4 gap-y-2',
        className,
      )}
    >
      <div className="min-w-0 flex-1 basis-64 space-y-1">
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {description ? (
          <p className="text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

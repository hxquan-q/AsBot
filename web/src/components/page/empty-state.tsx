// The WebUI's empty, nothing-found and failed states, one look on every page
// after the approved cobalt drafts (dev-docs/digital-employee/
// frontend-baseline.md, wb4): an icon tile, a title, a line on what happens
// next and the action that helps, on the shadcn `empty` component (MIT).
import type { ComponentType, ReactNode } from 'react';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { cn } from '@/lib/utils';

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  failed = false,
  compact = false,
  testId,
  className,
}: {
  icon?: ComponentType<{ className?: string }>;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  /** A load that failed: a red tile, announced as an alert. */
  failed?: boolean;
  /** Inside a dialog or a tab: less padding. */
  compact?: boolean;
  testId?: string;
  className?: string;
}) {
  return (
    <Empty
      data-slot="empty-state"
      data-testid={testId}
      role={failed ? 'alert' : 'status'}
      className={cn(compact && 'gap-4 p-6 md:p-6', className)}
    >
      <EmptyHeader>
        {Icon ? (
          <EmptyMedia
            variant="icon"
            className={cn(failed && 'bg-destructive/10 text-destructive')}
          >
            <Icon aria-hidden="true" />
          </EmptyMedia>
        ) : null}
        {title ? (
          <EmptyTitle className={cn(failed && 'text-destructive')}>
            {title}
          </EmptyTitle>
        ) : null}
        {description ? (
          <EmptyDescription>{description}</EmptyDescription>
        ) : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}

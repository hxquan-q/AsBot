import { useTranslation } from 'react-i18next';
import { ExternalLinkIcon, FileCheck2Icon } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { DraftLink } from '../drafts';
import { StatusBadge } from './status-badge';

/**
 * A draft form a tool created in the business system: its number and status,
 * and a link that opens it there, where the employee checks and submits it.
 */
export function DraftCard({ draft }: { draft: DraftLink }) {
  const { t } = useTranslation();
  return (
    <div
      data-testid="workbench-draft-card"
      className="border-border bg-muted/40 grid w-full max-w-[420px] grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-[9px] rounded-[10px] border px-2 py-1.5"
    >
      <span className="bg-muted text-muted-foreground inline-grid size-8 place-items-center rounded-lg">
        <FileCheck2Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="grid min-w-0 gap-1">
        <span className="text-muted-foreground text-caption leading-none">
          {t('workbench.draft.title')}
        </span>
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            data-testid="workbench-draft-number"
            className="text-foreground truncate font-mono text-xs font-medium"
            title={draft.draftNo}
          >
            {draft.draftNo ?? t('workbench.draft.noNumber')}
          </span>
          {draft.status ? (
            <StatusBadge tone="gray" className="px-2 py-0.5">
              <span className="sr-only">{t('workbench.draft.status')}</span>
              <span data-testid="workbench-draft-status">{draft.status}</span>
            </StatusBadge>
          ) : null}
        </span>
      </span>
      <a
        data-testid="workbench-draft-open"
        href={draft.formUrl}
        target="_blank"
        rel="noopener"
        className={cn(
          buttonVariants({ variant: 'outline', size: 'sm' }),
          'h-7 px-2.5 text-xs',
        )}
      >
        <ExternalLinkIcon aria-hidden="true" />
        {t('workbench.draft.open')}
      </a>
    </div>
  );
}

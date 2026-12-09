// The controls above a list on every list page, employee or administration,
// as on the reference list pages (dev-docs/digital-employee/frontend-baseline.md,
// R2 and R5): a filled search row and filter pills. Built on the shadcn
// `Input` (MIT); the pills' press feedback is the assistant-ui registry
// `pressable` (MIT).
import { type ReactNode, useId } from 'react';
import { SearchIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** The reference's search field: a filled 32px row with a leading icon. */
export function PageSearch({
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
    <label className={cn('relative block min-w-0 flex-1', className)}>
      <SearchIcon
        aria-hidden="true"
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
      />
      <Input
        type="search"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        aria-label={label}
        className="bg-muted focus-visible:bg-background h-8 rounded-lg border-transparent pl-9 shadow-none"
      />
    </label>
  );
}

/**
 * Filter pills above a list, as the approved cobalt drafts' pill rows
 * (frontend-baseline.md, wb4): outlined round pills, the chosen one on the
 * light cobalt fill.
 */
export function PageFilters<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  label: string;
}) {
  const groupName = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex min-w-0 flex-wrap items-center gap-2"
    >
      {options.map((option) => (
        <label key={option.value} className="relative min-w-0 max-w-full">
          <input
            type="radio"
            name={groupName}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="peer absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0"
          />
          <span className="block min-h-8 rounded-full border border-border bg-card px-4 py-1 text-sm text-foreground/75 [overflow-wrap:anywhere] transition-colors peer-hover:border-primary/40 peer-checked:border-transparent peer-checked:bg-accent peer-checked:font-medium peer-checked:text-accent-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring motion-reduce:transition-none">
            {option.label}
          </span>
        </label>
      ))}
    </div>
  );
}

export function ResetListFilters({ onReset }: { onReset: () => void }) {
  const { t } = useTranslation();
  return (
    <Button type="button" size="sm" variant="outline" onClick={onReset}>
      {t('adminNav.list.reset')}
    </Button>
  );
}

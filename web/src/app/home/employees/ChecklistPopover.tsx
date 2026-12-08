import type { ComponentProps, ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface ChecklistOption {
  value: string;
  label: string;
}

/** An outline button showing the current selection, for a `ChecklistPopover` trigger. */
export function ChecklistButton({
  label,
  summary,
  className,
  ...props
}: {
  label: string;
  summary: string;
} & ComponentProps<typeof Button>) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={label}
      title={summary}
      className={cn('w-44 justify-between font-normal', className)}
      {...props}
    >
      <span className="truncate">{summary}</span>
      <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
    </Button>
  );
}

/**
 * A trigger that opens a list of checkboxes. Every toggle reports the whole new
 * selection at once; the caller saves it and passes the result back.
 */
export function ChecklistPopover({
  label,
  trigger,
  options,
  selected,
  disabled,
  empty,
  onChange,
}: {
  /** The accessible name of the list. */
  label: string;
  trigger: ReactNode;
  options: ChecklistOption[];
  selected: string[];
  /** Disables the checkboxes, e.g. while a change is being saved. */
  disabled?: boolean;
  /** Shown instead of the list when there is nothing to choose from. */
  empty: string;
  onChange: (selected: string[]) => void;
}) {
  function toggle(value: string, checked: boolean) {
    onChange(
      checked
        ? [...selected, value]
        : selected.filter((current) => current !== value),
    );
  }

  return (
    <Popover>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={label}
        className="max-h-80 w-64 overflow-y-auto p-1"
      >
        {options.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">{empty}</p>
        ) : (
          options.map((option) => (
            <label
              key={option.value}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm hover:bg-muted"
            >
              <Checkbox
                checked={selected.includes(option.value)}
                disabled={disabled}
                onCheckedChange={(checked) =>
                  toggle(option.value, checked === true)
                }
              />
              <span className="truncate">{option.label}</span>
            </label>
          ))
        )}
      </PopoverContent>
    </Popover>
  );
}

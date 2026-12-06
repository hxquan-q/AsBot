import { BotIcon, UserRoundIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { WorkbenchBot } from '../api';

/** A digital employee's tile: a robot for digital employees, a person for personal assistants. */
export function EmployeeIcon({
  kind,
  className,
}: {
  kind: WorkbenchBot['kind'];
  className?: string;
}) {
  const Icon = kind === 'assistant' ? UserRoundIcon : BotIcon;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'bg-primary/10 text-primary grid shrink-0 place-items-center rounded-[10px]',
        className,
      )}
    >
      <Icon className="size-1/2" />
    </span>
  );
}

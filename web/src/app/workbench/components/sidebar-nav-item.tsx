// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/SidebarNavItem.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: React Router's NavLink without prefetch handlers or the
// mobile sidebar context; the count badges are dropped; the run status is a
// quiet mark at the row's end, as in the reference task list, told apart by
// shape as well as colour (a spinner while it runs, a red alert after a failed
// run, a grey stop square after a stopped one), named in the row for screen
// readers and in a tooltip on hover; rows take the shell's sizes and close the
// drawer on a phone.
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import {
  CircleAlertIcon,
  LoaderCircleIcon,
  SquareIcon,
  type LucideIcon,
} from 'lucide-react';
import { useSidebar } from '@/components/ui/sidebar';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export type NavItemStatus = 'running' | 'failed' | 'stopped';

interface SidebarNavItemProps {
  to: string;
  label: string;
  icon?: LucideIcon;
  end?: boolean;
  className?: string;
  /** Overrides NavLink's own route matching. */
  active?: boolean;
  /** The latest run's state and its name. */
  status?: { kind: NavItemStatus; label: string };
  /** Rendered after the label, before the right-aligned status. */
  trailing?: ReactNode;
}

export function SidebarNavItem({
  to,
  label,
  icon: Icon,
  end,
  className,
  active,
  status,
  trailing,
}: SidebarNavItemProps) {
  const { setOpenMobile } = useSidebar();
  return (
    <NavLink
      to={to}
      end={end}
      title={label}
      onClick={() => setOpenMobile(false)}
      className={({ isActive }) =>
        cn(
          // Focus and press feedback of shadcn's `SidebarMenuButton`.
          'ring-sidebar-ring active:bg-sidebar-accent active:text-sidebar-accent-foreground mx-2 flex h-8 min-w-0 items-center gap-2.5 rounded-lg px-3 text-left text-sm outline-hidden transition-colors duration-150 ease-standard focus-visible:ring-2',
          (active ?? isActive)
            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
            : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
          className,
        )
      }
    >
      {Icon ? (
        <span className="relative flex size-4 shrink-0 items-center justify-center">
          <Icon className="h-4 w-4" />
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
      {status ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              data-status={status.kind}
              className="ml-auto flex size-4 shrink-0 items-center justify-center"
            >
              {status.kind === 'running' ? (
                <LoaderCircleIcon
                  aria-hidden="true"
                  className="text-primary size-3.5 animate-spin motion-reduce:animate-none"
                />
              ) : status.kind === 'failed' ? (
                <CircleAlertIcon
                  aria-hidden="true"
                  className="text-destructive size-3.5"
                />
              ) : (
                <SquareIcon
                  aria-hidden="true"
                  className="text-muted-foreground/70 fill-muted-foreground/30 size-2.5"
                />
              )}
              <span className="sr-only">{status.label}</span>
            </span>
          </TooltipTrigger>
          <TooltipContent side="right">{status.label}</TooltipContent>
        </Tooltip>
      ) : null}
    </NavLink>
  );
}

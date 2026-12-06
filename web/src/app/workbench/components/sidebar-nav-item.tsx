// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/SidebarNavItem.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: React Router's NavLink without prefetch handlers or the
// mobile sidebar context; the count badges and alert dot are dropped; the text
// badge has a destructive tone and the live dot carries its own label.
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SidebarNavItemProps {
  to: string;
  label: string;
  icon?: LucideIcon;
  end?: boolean;
  className?: string;
  /** Overrides NavLink's own route matching. */
  active?: boolean;
  textBadge?: string;
  textBadgeTone?: 'default' | 'danger';
  /** Shows a pulsing dot with this label, for a running task. */
  liveLabel?: string;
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
  textBadge,
  textBadgeTone = 'default',
  liveLabel,
  trailing,
}: SidebarNavItemProps) {
  return (
    <NavLink
      to={to}
      end={end}
      title={label}
      className={({ isActive }) =>
        cn(
          'mx-2 flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] font-medium transition-colors',
          (active ?? isActive)
            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
            : 'text-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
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
      {textBadge && (
        <span
          className={cn(
            'ml-auto shrink-0 rounded-md px-1.5 py-0.5 text-[10px] leading-none font-medium whitespace-nowrap',
            textBadgeTone === 'danger'
              ? 'bg-destructive/10 text-destructive'
              : 'bg-muted text-muted-foreground',
          )}
        >
          {textBadge}
        </span>
      )}
      {liveLabel && (
        <span className="ml-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-pulse rounded-full bg-blue-600 opacity-75 dark:bg-blue-400" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400" />
          </span>
          <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
            {liveLabel}
          </span>
        </span>
      )}
    </NavLink>
  );
}

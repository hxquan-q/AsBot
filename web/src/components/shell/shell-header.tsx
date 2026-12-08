import { useContext, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SidebarTrigger, useSidebar } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { ShellBarSlotContext } from './shell-bar';

/**
 * The bar at the top of every page: 53px with a bottom border and a 15px
 * title, as measured on the reference. While the sidebar is folded or on a
 * phone it starts with the button that opens the sidebar.
 */
export function ShellHeader({
  children,
  actions,
  className,
}: {
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      data-slot="shell-header"
      className={cn(
        'flex h-[53px] shrink-0 items-center gap-2 border-b px-4',
        className,
      )}
    >
      <ShellSidebarTrigger />
      <div className="text-lead flex min-w-0 flex-1 items-center gap-2">
        {children}
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-1">{actions}</div>
      ) : null}
    </header>
  );
}

/** The button that opens the sidebar, shown while it is folded or on a phone. */
export function ShellSidebarTrigger({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { isMobile, state } = useSidebar();
  if (!isMobile && state !== 'collapsed') return null;
  return (
    <SidebarTrigger
      data-testid="shell-sidebar-trigger"
      aria-label={t('workbench.rail.expand')}
      title={t('workbench.rail.expand')}
      className={cn('text-muted-foreground -ml-1 size-8', className)}
    />
  );
}

/** The element at the end of the header where shell-wide controls (the assistant) put their button. */
export function ShellBarSlot() {
  const setSlot = useContext(ShellBarSlotContext);
  return <div ref={setSlot} className="flex shrink-0 items-center" />;
}

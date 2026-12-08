import { forwardRef, type ComponentProps, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronsUpDownIcon, PanelLeftCloseIcon } from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { SidebarHeader, useSidebar } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { BrandLogo, BrandMark } from './brand';

// The reference sidebar's rhythm for Chinese text (frontend-baseline.md, the
// WorkBuddy sidebar): 14px text, 16px icons, 32px rows 3px apart and 12px grey
// group labels.
export const SHELL_MENU = 'gap-[3px]';
// Text starts 20px from the sidebar's edge: 8px group padding + 12px.
export const SHELL_ROW = 'h-8 gap-2.5 rounded-lg px-3 text-sm [&>svg]:size-4';
export const SHELL_GROUP_LABEL =
  'h-7 px-3 text-xs font-medium text-muted-foreground';

/**
 * The top of the sidebar: the product name and a row of icon buttons. Folded
 * to icons, only the mark remains.
 */
export function ShellBrandRow({
  brand,
  actions,
  className,
}: {
  /** Replaces the product name, e.g. with the Workspace switcher. */
  brand?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <SidebarHeader
      className={cn(
        'h-16 shrink-0 flex-row items-center gap-1 py-0 pr-3 pl-4 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0',
        className,
      )}
    >
      {brand ?? (
        <>
          <BrandLogo className="flex-1 group-data-[collapsible=icon]:hidden" />
          <BrandMark className="hidden group-data-[collapsible=icon]:flex" />
        </>
      )}
      <div className="flex shrink-0 items-center gap-0.5 group-data-[collapsible=icon]:hidden">
        {actions}
      </div>
    </SidebarHeader>
  );
}

/** A 28px icon button for the brand row and the page header. */
export const ShellIconButton = forwardRef<
  HTMLButtonElement,
  ComponentProps<typeof Button> & { label: string }
>(function ShellIconButton({ label, className, children, ...props }, ref) {
  return (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      className={cn(
        'text-muted-foreground hover:text-foreground size-7 [&_svg]:size-4',
        className,
      )}
      {...props}
    >
      {children}
    </Button>
  );
});

/** Folds the sidebar to icons (or closes the drawer on a phone). */
export function ShellCollapseButton() {
  const { t } = useTranslation();
  const { isMobile, setOpenMobile, setOpen } = useSidebar();
  return (
    <ShellIconButton
      label={t('workbench.rail.collapse')}
      onClick={() => (isMobile ? setOpenMobile(false) : setOpen(false))}
    >
      <PanelLeftCloseIcon />
    </ShellIconButton>
  );
}

/**
 * The account row at the bottom of the sidebar: avatar, name and a chevron.
 * It is the trigger of each identity's account menu.
 */
export const ShellAccountTrigger = forwardRef<
  HTMLButtonElement,
  ComponentProps<'button'> & { name: string; detail?: string }
>(function ShellAccountTrigger({ name, detail, className, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        'text-sidebar-foreground hover:bg-sidebar-accent data-[state=open]:bg-sidebar-accent flex h-10 w-full min-w-0 items-center gap-2.5 rounded-lg px-2 text-left text-sm outline-none focus-visible:ring-2 group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0',
        className,
      )}
      {...props}
    >
      <Avatar className="size-7 shrink-0">
        <AvatarFallback className="bg-primary text-primary-foreground text-caption">
          {Array.from(name)[0]?.toUpperCase() ?? ''}
        </AvatarFallback>
      </Avatar>
      <span className="grid min-w-0 flex-1 leading-tight group-data-[collapsible=icon]:hidden">
        <span className="truncate">{name}</span>
        {detail ? (
          <span className="text-muted-foreground truncate text-xs">
            {detail}
          </span>
        ) : null}
      </span>
      <ChevronsUpDownIcon
        className="text-muted-foreground size-3.5 shrink-0 group-data-[collapsible=icon]:hidden"
        aria-hidden="true"
      />
    </button>
  );
});

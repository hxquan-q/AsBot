// Adapted from shadcn-admin (https://github.com/satnaing/shadcn-admin)
// src/components/layout/nav-group.tsx and src/components/layout/types.ts
// @ de00d9aecf83d50a2aba9770fdf25c4811b39281, MIT License
// (see ../third_party/shadcn-admin/LICENSE).
// Modified for AsBot: React Router links instead of TanStack Router; the
// caller marks the active entry, since several routes can belong to one;
// entries carry an icon node, an optional badge node and an optional guide id;
// the group label can have a tooltip or be left out, and can fold the group;
// rows take the shell's measured sizes.
import { type ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import {
  SHELL_GROUP_LABEL,
  SHELL_MENU,
  SHELL_ROW,
} from '@/components/shell/shell-sidebar';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';

interface BaseNavItem {
  key: string;
  title: string;
  icon?: ReactNode;
  badge?: ReactNode;
  active?: boolean;
  /** Marks the entry for the first-run guide. */
  guideId?: string;
}

/** An entry that opens a route. */
export type NavLink = BaseNavItem & { to: string; items?: never };

/** An entry that unfolds into route entries. */
export type NavCollapsible = BaseNavItem & {
  items: (BaseNavItem & { to: string })[];
  to?: never;
};

export type NavItem = NavLink | NavCollapsible;

export interface NavGroupProps {
  /** Left out for the group at the top, which has no label. */
  title?: string;
  tooltip?: string;
  items: NavItem[];
  /**
   * The label folds the group; the choice is remembered under this key. It
   * starts folded and opens while one of its entries is the current page.
   */
  collapsibleKey?: string;
}

const GROUP_STORAGE_PREFIX = 'sidebar_group_open:';

function readGroupOpen(key: string): boolean | null {
  try {
    const stored = localStorage.getItem(GROUP_STORAGE_PREFIX + key);
    return stored === null ? null : stored === 'true';
  } catch {
    return null;
  }
}

export function NavGroup({
  title,
  tooltip,
  items,
  collapsibleKey,
}: NavGroupProps) {
  const { state, isMobile } = useSidebar();
  const menu = (
    <SidebarMenu className={SHELL_MENU}>
      {items.map((item) => {
        if (!item.items) return <SidebarMenuLink key={item.key} item={item} />;
        if (state === 'collapsed' && !isMobile)
          return <SidebarMenuCollapsedDropdown key={item.key} item={item} />;
        return <SidebarMenuCollapsible key={item.key} item={item} />;
      })}
    </SidebarMenu>
  );
  // Icon mode shows no labels, so its entries are always listed.
  if (title && collapsibleKey && (state === 'expanded' || isMobile))
    return (
      <CollapsibleNavGroup
        title={title}
        tooltip={tooltip}
        storageKey={collapsibleKey}
        active={items.some(
          (item) => item.active || (item.items ?? []).some((sub) => sub.active),
        )}
      >
        {menu}
      </CollapsibleNavGroup>
    );
  return (
    <SidebarGroup className="py-1">
      {title ? (
        <SidebarGroupLabel title={tooltip} className={SHELL_GROUP_LABEL}>
          {title}
        </SidebarGroupLabel>
      ) : null}
      {menu}
    </SidebarGroup>
  );
}

function CollapsibleNavGroup({
  title,
  tooltip,
  storageKey,
  active,
  children,
}: {
  title: string;
  tooltip?: string;
  storageKey: string;
  active: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(
    () => active || (readGroupOpen(storageKey) ?? false),
  );
  // Opening one of its pages from elsewhere shows where it is.
  useEffect(() => {
    if (active) setOpen(true);
  }, [active]);
  function change(next: boolean) {
    setOpen(next);
    try {
      localStorage.setItem(GROUP_STORAGE_PREFIX + storageKey, String(next));
    } catch {
      // The group still folds when browser storage is unavailable.
    }
  }
  return (
    <Collapsible
      open={open}
      onOpenChange={change}
      className="group/nav-group"
      asChild
    >
      <SidebarGroup className="py-1">
        <SidebarGroupLabel
          asChild
          title={tooltip}
          className={cn(
            SHELL_GROUP_LABEL,
            'hover:text-foreground w-full cursor-pointer justify-between',
          )}
        >
          <CollapsibleTrigger>
            {title}
            <ChevronRight className="transition-transform duration-200 group-data-[state=open]/nav-group:rotate-90" />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>{children}</CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

function SidebarMenuLink({ item }: { item: NavLink }) {
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuItem data-sidebar-guide={item.guideId}>
      <SidebarMenuButton
        asChild
        isActive={item.active}
        tooltip={item.title}
        className={SHELL_ROW}
      >
        <Link to={item.to} onClick={() => setOpenMobile(false)}>
          {item.icon}
          <span>{item.title}</span>
          {item.badge}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function SidebarMenuCollapsible({ item }: { item: NavCollapsible }) {
  const { setOpenMobile } = useSidebar();
  return (
    <Collapsible
      asChild
      defaultOpen={item.items.some((subItem) => subItem.active)}
      className="group/collapsible"
    >
      <SidebarMenuItem data-sidebar-guide={item.guideId}>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton tooltip={item.title} className={SHELL_ROW}>
            {item.icon}
            <span>{item.title}</span>
            {item.badge}
            <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            {item.items.map((subItem) => (
              <SidebarMenuSubItem key={subItem.key}>
                <SidebarMenuSubButton asChild isActive={subItem.active}>
                  <Link to={subItem.to} onClick={() => setOpenMobile(false)}>
                    {subItem.icon}
                    <span>{subItem.title}</span>
                    {subItem.badge}
                  </Link>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

function SidebarMenuCollapsedDropdown({ item }: { item: NavCollapsible }) {
  return (
    <SidebarMenuItem data-sidebar-guide={item.guideId}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton
            tooltip={item.title}
            isActive={item.items.some((subItem) => subItem.active)}
            className={SHELL_ROW}
          >
            {item.icon}
            <span>{item.title}</span>
            {item.badge}
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" sideOffset={4}>
          <DropdownMenuLabel>{item.title}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {item.items.map((subItem) => (
            <DropdownMenuItem key={subItem.key} asChild>
              <Link
                to={subItem.to}
                className={subItem.active ? 'bg-secondary' : undefined}
              >
                {subItem.icon}
                <span className="max-w-52 text-wrap">{subItem.title}</span>
                {subItem.badge}
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

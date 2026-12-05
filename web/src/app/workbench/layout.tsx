// Shell from the shadcn/ui sidebar-07 block (https://ui.shadcn.com/blocks, MIT):
// an icon-collapsible sidebar with a header, nav and user menu, beside an inset
// with a breadcrumb header. AsBot: the team switcher is a fixed title, the nav is
// flat, and the user menu only shows the employee and logs out.
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Link,
  Navigate,
  Outlet,
  useLocation,
  useMatch,
} from 'react-router-dom';
import {
  BotIcon,
  BriefcaseBusinessIcon,
  ChevronsUpDownIcon,
  HouseIcon,
  LogOutIcon,
  MessagesSquareIcon,
} from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { getToken, logout, subscribeToken } from './api';
import { WorkbenchProvider, useWorkbench } from './context';

const NAV = [
  { path: '/workbench', key: 'home', icon: HouseIcon },
  { path: '/workbench/tasks', key: 'tasks', icon: MessagesSquareIcon },
  { path: '/workbench/bots', key: 'bots', icon: BotIcon },
] as const;

function activeNav(pathname: string) {
  return NAV.slice(1).find((item) => pathname.startsWith(item.path)) ?? NAV[0];
}

export default function WorkbenchLayout() {
  const token = useSyncExternalStore(subscribeToken, getToken);
  if (!token) return <Navigate to="/workbench/login" replace />;
  return (
    <WorkbenchProvider>
      <SidebarProvider>
        <WorkbenchSidebar />
        <SidebarInset>
          <WorkbenchHeader />
          <div className="flex min-h-0 flex-1 flex-col">
            <Outlet />
          </div>
        </SidebarInset>
      </SidebarProvider>
    </WorkbenchProvider>
  );
}

function WorkbenchSidebar() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const active = activeNav(pathname);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link to="/workbench">
                <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                  <BriefcaseBusinessIcon className="size-4" />
                </div>
                <span className="truncate font-medium">
                  {t('workbench.title')}
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            {NAV.map((item) => (
              <SidebarMenuItem key={item.key}>
                <SidebarMenuButton
                  asChild
                  isActive={item === active}
                  tooltip={t(`workbench.nav.${item.key}`)}
                >
                  <Link to={item.path}>
                    <item.icon />
                    <span>{t(`workbench.nav.${item.key}`)}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function NavUser() {
  const { t } = useTranslation();
  const { isMobile } = useSidebar();
  const { me } = useWorkbench();
  const name = me?.user_name ?? '';
  const userId = me ? t('workbench.account.userId', { id: me.user_id }) : '';
  const avatar = (
    <Avatar className="h-8 w-8 rounded-lg">
      <AvatarFallback className="rounded-lg">{name.slice(0, 1)}</AvatarFallback>
    </Avatar>
  );
  const identity = (
    <div className="grid flex-1 text-left text-sm leading-tight">
      <span className="truncate font-medium">{name}</span>
      <span className="truncate text-xs">{userId}</span>
    </div>
  );

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              {avatar}
              {identity}
              <ChevronsUpDownIcon className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={isMobile ? 'bottom' : 'right'}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                {avatar}
                {identity}
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={logout}>
              <LogOutIcon />
              {t('workbench.account.logout')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function WorkbenchHeader() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const taskUuid = useMatch('/workbench/tasks/:taskUuid')?.params.taskUuid;
  const { tasks } = useWorkbench();
  const active = activeNav(pathname);
  const task = taskUuid && tasks?.find((item) => item.uuid === taskUuid);

  return (
    <header className="flex h-16 shrink-0 items-center gap-2 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12">
      <div className="flex min-w-0 items-center gap-2 px-4">
        <SidebarTrigger className="-ml-1" />
        <Separator
          orientation="vertical"
          className="mr-2 data-[orientation=vertical]:h-4"
        />
        <Breadcrumb className="min-w-0">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbPage>
                {t(`workbench.nav.${active.key}`)}
              </BreadcrumbPage>
            </BreadcrumbItem>
            {task && (
              <>
                <BreadcrumbSeparator />
                <BreadcrumbItem className="min-w-0">
                  <BreadcrumbPage className="truncate">
                    {task.title || t('workbench.tasks.untitled')}
                  </BreadcrumbPage>
                </BreadcrumbItem>
              </>
            )}
          </BreadcrumbList>
        </Breadcrumb>
      </div>
    </header>
  );
}
